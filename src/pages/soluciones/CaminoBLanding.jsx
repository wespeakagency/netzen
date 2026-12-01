import React, { useEffect, useInsertionEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SiteFooter } from "../../components/chrome.jsx";
import { submitLead, FormSubmitError } from "../../lib/forms.js";
import { trackEvent } from "../../lib/analytics.js";
import { validateFields, hasErrors } from "../../lib/formValidation.js";
import { PAISES, getLada, buildWhatsappE164 } from "../../lib/paisesLadas.js";
import { BUSINESS_MODELS } from "../../lib/leadCatalogs.js";
import { CAMINO_B_PATH } from "../../lib/caminoB.js";
import markup from "./caminoBMarkup.html?raw";
import landingCss from "./caminoB.css?raw";

function ArrowIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 7h10v10" /><path d="M7 17 17 7" />
    </svg>
  );
}

const CAMINO_B_INITIAL = {
  nombre: "",
  empresa: "",
  email: "",
  pais: "",
  whatsapp: "",
  ladaCustom: "",
  modelo: "",
  tamanio: "",
  decision_role: "",
  budget_readiness: "",
  timeline: "",
  implementation_readiness: "",
  mensaje: "",
  website: "",
  consent: false
};

const CAMINO_B_TAMANIOS = ["Menos de 100 distribuidores", "100 – 1,000", "1,000 – 10,000", "Más de 10,000"];
const CAMINO_B_DECISION_ROLES = ["Tomo la decisión final", "Decido con mi equipo", "Recomiendo, otro decide", "Investigo para el equipo"];
const CAMINO_B_BUDGET_STAGES = ["Ya asignado", "Evaluando este año", "Sin presupuesto aún"];
const CAMINO_B_TIMELINES = ["0-3 meses", "3-6 meses", "6-12 meses", "Sin urgencia"];
const CAMINO_B_IMPLEMENTATION = ["Equipo interno", "Partner tecnológico", "Acompañamiento completo"];

const selectStyle = {
  width: "100%",
  minHeight: 51,
  border: "1px solid #bdc2c8",
  background: "#fafafa",
  borderRadius: 2,
  padding: "13px 15px",
  color: "var(--ink)",
  fontSize: 16,
  lineHeight: 1.5
};

function CaminoBForm() {
  const renderedAt = useMemo(() => Date.now(), []);
  // form_start se registra una vez por intento, no en cada campo que recibe foco.
  const startedRef = useRef(false);
  const trackFormStart = () => {
    if (startedRef.current) return;
    startedRef.current = true;
    trackEvent("form_start", { form_type: "demo" });
  };
  const [values, setValues] = useState(CAMINO_B_INITIAL);
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});

  const update = (key) => (event) => {
    const value = event.target.type === "checkbox" ? event.target.checked : event.target.value;
    setValues((previous) => ({ ...previous, [key]: value }));
    if (fieldErrors[key]) setFieldErrors((previous) => {
      const next = { ...previous };
      delete next[key];
      return next;
    });
  };

  const lada = values.pais === "Otro" ? values.ladaCustom.trim() : getLada(values.pais);
  const sending = status === "sending";

  async function handleSubmit(event) {
    event.preventDefault();
    const errors = validateFields(values, {
      nombre: { required: true },
      empresa: { required: true },
      email: { required: true, email: true },
      pais: { required: true, message: "Selecciona tu país." },
      whatsapp: { required: true, digitsMin: 6, digitsMax: 15, digitsMessage: "Número inválido. Solo dígitos, entre 6 y 15." }
    });
    if (values.pais === "Otro" && !values.ladaCustom.replace(/\D/g, "")) errors.ladaCustom = "Ingresa la lada de tu país (ej. +49).";
    if (!values.consent) errors.consent = "Debes aceptar el aviso de privacidad y los términos.";
    if (hasErrors(errors)) {
      setFieldErrors(errors);
      setStatus("error");
      setError("Revisa los campos marcados antes de enviar.");
      return;
    }

    setFieldErrors({});
    setStatus("sending");
    setError("");
    try {
      await submitLead({
        formType: "demo",
        honeypot: values.website,
        renderedAt,
        fields: {
          nombre: values.nombre.trim(),
          empresa: values.empresa.trim(),
          email: values.email.trim(),
          pais: values.pais,
          whatsapp: buildWhatsappE164(lada, values.whatsapp),
          modelo: values.modelo,
          tamanio: values.tamanio,
          situacion: "B",
          decision_role: values.decision_role,
          budget_readiness: values.budget_readiness,
          timeline: values.timeline,
          implementation_readiness: values.implementation_readiness,
          mensaje: values.mensaje.trim()
        }
      });
      // Solo cuenta como conversión cuando el backend confirmó el envío.
      trackEvent("form_submit", { form_type: "demo", route: "B" });
      setStatus("sent");
    } catch (submissionError) {
      setStatus("error");
      setError(submissionError instanceof FormSubmitError ? submissionError.message : "Hubo un problema al enviar. Inténtalo de nuevo.");
    }
  }

  if (status === "sent") {
    return (
      <div className="form-success" role="status" tabIndex="-1">
        <div className="success-icon" aria-hidden="true">✓</div>
        <p className="eyebrow">EL PRIMER PASO ESTÁ DADO</p>
        <h3>Recibimos tu solicitud<br />de demo guiado.</h3>
        <p>Gracias por compartirnos el contexto de tu empresa. El equipo revisará la información y se pondrá en contacto contigo.</p>
        <button className="text-button" type="button" onClick={() => { startedRef.current = false; setValues(CAMINO_B_INITIAL); setFieldErrors({}); setError(""); setStatus("idle"); }}>Enviar otra solicitud</button>
      </div>
    );
  }

  const errorMessage = (key) => fieldErrors[key] && <span className="field-error" role="alert">{fieldErrors[key]}</span>;
  const fieldClass = (key) => `field${fieldErrors[key] ? " has-error" : ""}`;

  return (
    <form className="lead-form" aria-labelledby="form-heading" onSubmit={handleSubmit} onFocusCapture={trackFormStart} noValidate>
      <div className="form-title"><span className="form-step">TU DEMO GUIADO</span><span aria-hidden="true">⌑</span></div>
      <h3 id="form-heading">Agenda tu demo guiado.</h3>
      <p className="form-intro">Déjanos tus datos y cuéntanos qué te gustaría resolver en tu operación.</p>

      <div className={fieldClass("nombre")}><label htmlFor="cb-nombre">Nombre y cargo <span>*</span></label><input id="cb-nombre" name="nombre" value={values.nombre} onChange={update("nombre")} autoComplete="name" placeholder="Nombre · Dirección / Operaciones" maxLength="180" required aria-invalid={fieldErrors.nombre ? "true" : undefined} />{errorMessage("nombre")}</div>
      <div className={fieldClass("empresa")}><label htmlFor="cb-empresa">Empresa <span>*</span></label><input id="cb-empresa" name="empresa" value={values.empresa} onChange={update("empresa")} autoComplete="organization" placeholder="Razón social o marca" maxLength="180" required aria-invalid={fieldErrors.empresa ? "true" : undefined} />{errorMessage("empresa")}</div>
      <div className={fieldClass("email")}><label htmlFor="cb-email">Correo corporativo <span>*</span></label><input id="cb-email" name="email" type="email" value={values.email} onChange={update("email")} autoComplete="email" placeholder="nombre@empresa.com" maxLength="254" required aria-invalid={fieldErrors.email ? "true" : undefined} />{errorMessage("email")}</div>

      <div className={fieldClass("pais")}><label htmlFor="cb-pais">País <span>*</span></label><select id="cb-pais" name="pais" value={values.pais} onChange={update("pais")} style={selectStyle} required aria-invalid={fieldErrors.pais ? "true" : undefined}><option value="" disabled>Elige tu país</option>{PAISES.map((country) => <option key={country.name} value={country.name}>{country.name}</option>)}</select>{errorMessage("pais")}</div>
      <div className={`${fieldClass("whatsapp")} ${fieldErrors.ladaCustom ? "has-error" : ""}`}><label htmlFor="cb-whatsapp">WhatsApp <span>*</span></label><div className="phone-input">{values.pais === "Otro" ? <input id="cb-lada" name="ladaCustom" type="tel" className="phone-input__lada phone-input__lada--editable" value={values.ladaCustom} onChange={update("ladaCustom")} placeholder="+00" aria-label="Lada del país" /> : <span className="phone-input__lada" aria-hidden="true">{lada || "+--"}</span>}<input id="cb-whatsapp" name="whatsapp" type="tel" className="phone-input__number" value={values.whatsapp} onChange={update("whatsapp")} placeholder={values.pais === "México" ? "33 1234 5678" : "Número local"} autoComplete="tel-national" required disabled={!values.pais} aria-invalid={fieldErrors.whatsapp ? "true" : undefined} /></div><span className="hint">{values.pais ? "Solo el número local, sin lada" : "Selecciona tu país primero"}</span>{errorMessage("ladaCustom")}{errorMessage("whatsapp")}</div>

      <div className="field"><label htmlFor="cb-modelo">Modelo de negocio</label><select id="cb-modelo" name="modelo" value={values.modelo} onChange={update("modelo")} style={selectStyle}><option value="">Sin especificar</option>{BUSINESS_MODELS.map((model) => <option key={model} value={model}>{model}</option>)}</select></div>
      <div className="field"><label htmlFor="cb-tamanio">Tamaño de la red / operación</label><select id="cb-tamanio" name="tamanio" value={values.tamanio} onChange={update("tamanio")} style={selectStyle}><option value="">Sin especificar</option>{CAMINO_B_TAMANIOS.map((size) => <option key={size} value={size}>{size}</option>)}</select></div>

      <div className="field"><label htmlFor="cb-role">Tu rol en la decisión</label><select id="cb-role" name="decision_role" value={values.decision_role} onChange={update("decision_role")} style={selectStyle}><option value="">Sin especificar</option>{CAMINO_B_DECISION_ROLES.map((role) => <option key={role} value={role}>{role}</option>)}</select></div>
      <div className="field"><label htmlFor="cb-budget">Presupuesto</label><select id="cb-budget" name="budget_readiness" value={values.budget_readiness} onChange={update("budget_readiness")} style={selectStyle}><option value="">Sin especificar</option>{CAMINO_B_BUDGET_STAGES.map((stage) => <option key={stage} value={stage}>{stage}</option>)}</select></div>
      <div className="field"><label htmlFor="cb-timeline">Ventana de decisión</label><select id="cb-timeline" name="timeline" value={values.timeline} onChange={update("timeline")} style={selectStyle}><option value="">Sin especificar</option>{CAMINO_B_TIMELINES.map((timeline) => <option key={timeline} value={timeline}>{timeline}</option>)}</select></div>
      <div className="field"><label htmlFor="cb-implementation">Recursos de implementación</label><select id="cb-implementation" name="implementation_readiness" value={values.implementation_readiness} onChange={update("implementation_readiness")} style={selectStyle}><option value="">Sin especificar</option>{CAMINO_B_IMPLEMENTATION.map((resource) => <option key={resource} value={resource}>{resource}</option>)}</select></div>

      <div className="field"><label htmlFor="cb-mensaje">¿Qué necesitas resolver?</label><textarea id="cb-mensaje" name="mensaje" value={values.mensaje} onChange={update("mensaje")} rows="4" maxLength="3000" placeholder="Sistema actual, reportes que necesitas, comisiones, inventario…" /></div>
      <div className="honey" aria-hidden="true"><label htmlFor="cb-website">Sitio web adicional</label><input id="cb-website" name="website" value={values.website} onChange={update("website")} autoComplete="off" tabIndex="-1" /></div>
      <label className={`consent${fieldErrors.consent ? " has-error" : ""}`}><input type="checkbox" name="consent" checked={values.consent} onChange={update("consent")} required /><span>Acepto el tratamiento de mis datos conforme al <a href="#/legal/privacidad">aviso de privacidad</a> y los <a href="#/legal/terminos">términos y condiciones</a>.</span></label>
      {fieldErrors.consent && errorMessage("consent")}
      {status === "error" && <p className="form-error" role="alert">{error}</p>}
      <button className="button form-submit" type="submit" disabled={sending}>{sending ? "Guardando tu solicitud…" : "Solicita un demo guiado"}<ArrowIcon /></button>
      <p className="form-footnote">⌑ Revisamos tu operación antes de definir la propuesta.</p>
    </form>
  );
}

export default function CaminoBLanding() {
  const rootRef = useRef(null);
  const [formRoot, setFormRoot] = useState(null);
  const [contextRoot, setContextRoot] = useState(null);
  const [footerRoot, setFooterRoot] = useState(null);
  const [motionPaused, setMotionPaused] = useState(false);
  const [contextVisible, setContextVisible] = useState(false);
  const [contextText, setContextText] = useState("Conoce cómo funcionaría en tu empresa.");

  // Insertar el CSS antes del primer paint evita que los estilos globales del sitio viejo
  // alcancen a pintar la landing durante un frame al entrar o refrescar Camino B.
  useInsertionEffect(() => {
    const style = document.createElement("style");
    style.dataset.caminoB = "true";
    style.textContent = landingCss;
    document.head.appendChild(style);
    document.documentElement.dataset.caminoB = "true";
    return () => {
      style.remove();
      delete document.documentElement.dataset.caminoB;
      document.documentElement.style.removeProperty("--page-progress");
    };
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    setFormRoot(root?.querySelector("#camino-b-form-root") || null);
    setContextRoot(root?.querySelector("#camino-b-context-root") || null);
    setFooterRoot(root?.querySelector("#camino-b-footer-root") || null);

    const onScroll = () => {
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      doc.style.setProperty("--page-progress", max > 0 ? String(window.scrollY / max) : "0");
      const section = [...root.querySelectorAll("section[data-demo-context]")].find((item) => {
        const rect = item.getBoundingClientRect();
        return rect.top < window.innerHeight * 0.55 && rect.bottom > window.innerHeight * 0.55;
      });
      if (section) setContextText(section.dataset.demoContext);
      const form = root.querySelector("#diagnostico");
      const footer = root.querySelector(".site-footer");
      const cta = [...root.querySelectorAll(".section-demo .button")].some((item) => {
        const rect = item.getBoundingClientRect();
        return rect.top < window.innerHeight && rect.bottom > 0;
      });
      setContextVisible(window.scrollY > 650 && form?.getBoundingClientRect().top > window.innerHeight && footer?.getBoundingClientRect().top > window.innerHeight && !cta);
    };
    const observer = new IntersectionObserver((entries) => entries.forEach((entry) => entry.isIntersecting && entry.target.classList.add("is-visible")), { threshold: 0.08 });
    root.querySelectorAll(".reveal").forEach((node) => observer.observe(node));
    const onClick = (event) => {
      const link = event.target.closest?.('a[href^="#"]');
      if (!link || link.getAttribute("href").startsWith("#/")) return;
      const target = root.querySelector(link.getAttribute("href"));
      if (!target) return;
      event.preventDefault();
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    root.addEventListener("click", onClick);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    onScroll();
    return () => {
      observer.disconnect();
      root?.removeEventListener("click", onClick);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      document.documentElement.style.removeProperty("--page-progress");
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.motionPaused = String(motionPaused);
    return () => delete document.documentElement.dataset.motionPaused;
  }, [motionPaused]);

  useEffect(() => {
    const toggle = rootRef.current?.querySelector(".motion-toggle");
    if (!toggle) return undefined;
    const handler = () => setMotionPaused((value) => !value);
    toggle.addEventListener("click", handler);
    return () => toggle.removeEventListener("click", handler);
  }, [formRoot]);

  return (
    <>
      <div ref={rootRef} className="camino-b-landing" dangerouslySetInnerHTML={{ __html: markup }} />
      {formRoot && createPortal(<CaminoBForm />, formRoot)}
      {footerRoot && createPortal(<SiteFooter />, footerRoot)}
      {contextRoot && contextVisible && createPortal(
        <aside className="context-cta context-cta-visible" aria-label="Agenda tu demo guiado">
          <span>{contextText}</span><a className="button button-small" href="#diagnostico">Agenda tu demo guiado<ArrowIcon /></a>
        </aside>,
        contextRoot
      )}
    </>
  );
}
