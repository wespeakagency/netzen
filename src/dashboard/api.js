import { SHEETS_ENDPOINT } from "../lib/env.js";
import { getSessionToken } from "./components/PasswordGate.jsx";

const EDITABLE_FIELDS = ["lifecycle_stage"];
export const LEAD_EDIT_FIELDS = [
  "full_name", "job_title", "work_email", "whatsapp", "country_code",
  "company_name", "route_code", "business_model", "owner", "next_action", "notes",
  // Proceso Irving
  "contacto_whatsapp", "contacto_llamada", "contacto_demo", "contacto_propuesta",
  "observaciones_seguimiento", "tomador_decision", "referido_por"
];
const TOUCH_EVENTS_CACHE_TTL_MS = 30_000;

export const touchEventsCache = new Map();

function authToken() {
  return getSessionToken();
}

async function postDashboardAction(action, params = {}) {
  const res = await fetch(SHEETS_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action, token: authToken(), ...params })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function handleUnauthorized(data) {
  if (data?.error === "unauthorized") {
    import("./components/PasswordGate.jsx").then(({ clearAuth }) => clearAuth());
    window.location.reload();
  }
}

function dashboardErrorMessage(error, fallback) {
  if (error === "internal_error" || error === "server_misconfig") {
    return "No se pudo completar la operación. Inténtalo de nuevo.";
  }
  if (error === "too_many_attempts") {
    return "Demasiados intentos fallidos. Espera 15 minutos.";
  }
  return error || fallback;
}

function throwDashboardError(data, fallback) {
  if (data?.ok === false) {
    throw new Error(dashboardErrorMessage(data.error, fallback));
  }
}

export async function fetchLeads() {
  if (!SHEETS_ENDPOINT) throw new Error("VITE_SHEETS_ENDPOINT no configurado");
  const data = await postDashboardAction("leads");
  handleUnauthorized(data);
  throwDashboardError(data, "No se pudieron cargar los leads");
  return data;
}

export async function fetchMetrics() {
  if (!SHEETS_ENDPOINT) throw new Error("VITE_SHEETS_ENDPOINT no configurado");
  const data = await postDashboardAction("metrics");
  handleUnauthorized(data);
  throwDashboardError(data, "No se pudieron cargar las métricas");
  return data;
}

export async function fetchCatalogs() {
  if (!SHEETS_ENDPOINT) throw new Error("VITE_SHEETS_ENDPOINT no configurado");
  const url = `${SHEETS_ENDPOINT}?action=catalogs`;
  const res = await fetch(url, { method: "GET" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// Peticiones en vuelo por lead: el prefetch del hover y la apertura del drawer comparten la
// misma respuesta en vez de pedir dos veces a Apps Script (cada viaje tarda alrededor de 1 s).
const touchEventsInFlight = new Map();

export async function fetchTouchEvents(leadId, { force = false } = {}) {
  if (!SHEETS_ENDPOINT) throw new Error("VITE_SHEETS_ENDPOINT no configurado");
  if (!leadId) throw new Error("leadId requerido");
  const cached = touchEventsCache.get(leadId);
  if (!force && cached && Date.now() - cached.fetchedAt < TOUCH_EVENTS_CACHE_TTL_MS) {
    return { events: cached.events };
  }
  if (!force && touchEventsInFlight.has(leadId)) return touchEventsInFlight.get(leadId);
  const request = (async () => {
    const data = await postDashboardAction("touchEvents", { lead_id: leadId });
    handleUnauthorized(data);
    throwDashboardError(data, "No se pudo cargar el historial");
    touchEventsCache.set(leadId, {
      events: Array.isArray(data?.events) ? data.events : [],
      fetchedAt: Date.now()
    });
    return data;
  })();
  touchEventsInFlight.set(leadId, request);
  try {
    return await request;
  } finally {
    if (touchEventsInFlight.get(leadId) === request) touchEventsInFlight.delete(leadId);
  }
}

// Último historial conocido del lead aunque ya esté vencido, para pintar algo real al abrir
// el drawer mientras se refresca en segundo plano. null si nunca se cargó.
export function peekTouchEvents(leadId) {
  return touchEventsCache.get(leadId) || null;
}

export function prefetchTouchEvents(leadId) {
  void fetchTouchEvents(leadId).catch(() => {});
}

const LOG_CONTACT_CHANNELS = new Set(["whatsapp_dashboard", "email_dashboard"]);

export async function logContactFromDashboard(leadId, channel) {
  if (!SHEETS_ENDPOINT) throw new Error("VITE_SHEETS_ENDPOINT no configurado");
  if (!leadId) throw new Error("leadId requerido");
  if (!LOG_CONTACT_CHANNELS.has(channel)) throw new Error(`channel no soportado: ${channel}`);

  const data = await postDashboardAction("logContact", { lead_id: leadId, channel });
  handleUnauthorized(data);
  throwDashboardError(data, "No se pudo registrar el contacto");
  touchEventsCache.delete(leadId);
  return data;
}

export async function updateLead({ leadId, field, value }) {
  if (!SHEETS_ENDPOINT) throw new Error("VITE_SHEETS_ENDPOINT no configurado");
  if (!leadId) throw new Error("leadId requerido");
  if (!EDITABLE_FIELDS.includes(field)) throw new Error(`Campo no editable: ${field}`);

  const body = {
    action: "updateLead",
    token: authToken(),
    lead_id: leadId,
    field,
    value
  };
  const res = await fetch(SHEETS_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  throwDashboardError(data, "Error desconocido al actualizar");
  return data;
}

async function mutateLead(action, payload) {
  if (!SHEETS_ENDPOINT) throw new Error("VITE_SHEETS_ENDPOINT no configurado");
  const res = await fetch(SHEETS_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action, token: authToken(), actor: "dashboard-internal", ...payload })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  throwDashboardError(data, "No se pudo completar la operación");
  return data;
}

export function editLead({ leadId, changes, reason = "" }) {
  if (!leadId) throw new Error("leadId requerido");
  const safeChanges = Object.fromEntries(
    Object.entries(changes || {}).filter(([key]) => LEAD_EDIT_FIELDS.includes(key))
  );
  if (!Object.keys(safeChanges).length) throw new Error("No hay cambios permitidos");
  return mutateLead("editLead", { lead_id: leadId, changes: safeChanges, reason });
}

export function archiveLead({ leadId, reason, confirmation }) {
  return mutateLead("archiveLead", { lead_id: leadId, reason, confirmation });
}

export function restoreLead({ leadId, reason = "Restaurado desde dashboard", confirmation }) {
  return mutateLead("restoreLead", { lead_id: leadId, reason, confirmation });
}

export function logNote({ leadId, note }) {
  if (!leadId) throw new Error("leadId requerido");
  return mutateLead("logNote", { lead_id: leadId, note: String(note || "").trim() });
}

export function sendProposal({ leadId, offering, customPrice, notes = "" }) {
  const payload = { lead_id: leadId, offering };
  if (customPrice != null && customPrice > 0) payload.custom_price = customPrice;
  if (notes.trim()) payload.notes = notes.trim();
  return mutateLead("sendProposal", payload);
}

export function sendLeadEmail({ leadId, requestId = "", template = "libre", subject, message, ctaText = "", ctaUrl = "" }) {
  if (!leadId) throw new Error("leadId requerido");
  return mutateLead("sendEmail", {
    lead_id: leadId,
    request_id: requestId,
    template,
    subject: String(subject || "").trim(),
    message: String(message || "").trim(),
    cta_text: String(ctaText || "").trim(),
    cta_url: String(ctaUrl || "").trim(),
  });
}
