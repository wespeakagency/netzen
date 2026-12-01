import React, { useEffect, useRef, useState } from "react";
import {
  X, Mail, MessageCircle, ChevronDown, ChevronRight, Copy, Check, Edit3, Activity,
  Users, Wallet, CalendarClock, Wrench, BarChart3, Sparkles, HelpCircle,
  Archive, ArchiveRestore, Save, ShieldAlert, ArrowRight, ExternalLink, Eye, PenLine,
} from "lucide-react";
import { fetchTouchEvents, logContactFromDashboard, peekTouchEvents, sendLeadEmail, sendProposal } from "../api.js";
import { BUSINESS_MODELS } from "../../lib/leadCatalogs.js";
import { PAISES, detectCountryFromPhone, replaceLadaInPhone, getLada } from "../../lib/paisesLadas.js";
import {
  computeScoringBreakdown,
  buildScoringNarrative,
  tierLabelForScore,
  AXIS_LABELS,
  DIMENSION_ICONS,
  getFormType,
} from "../scoring.js";

const DIMENSION_ICON_MAP = {
  Users, Wallet, CalendarClock, Wrench, BarChart3, Sparkles,
};

const SITUACION_LABELS = {
  A: "Apenas empieza / explorando",
  B: "Empresa establecida que busca escalar",
  C: "Profesionalizar red de distribuidores",
  D: "Ya tiene software propio / modernizar",
};

export const STAGE_LABELS = {
  nuevo: "Nuevo",
  contactado: "Contactado",
  calificado: "Calificado",
  propuesta: "Propuesta",
  cerrado_ganado: "Cerrado, ganado",
  cerrado_perdido: "Cerrado, perdido",
  // nurture queda como fallback de display para leads legacy pero no se ofrece como opción
  // seleccionable (el label confunde y el pipeline lineal es más claro).
  nurture: "Interés futuro",
};

// Stages que aparecen como <option> en el dropdown de edición. Excluye "nurture" a propósito.
const SELECTABLE_STAGES = ["nuevo", "contactado", "calificado", "propuesta", "cerrado_ganado", "cerrado_perdido"];

const EDIT_FIELDS = [
  ["full_name", "Nombre"], ["job_title", "Cargo"], ["work_email", "Email"],
  ["whatsapp", "WhatsApp"], ["country_code", "País", "countries"], ["company_name", "Empresa"],
  ["route_code", "Ruta", "routes"], ["business_model", "Modelo", "business_models"], ["owner", "Propietario"],
  ["next_action", "Próxima acción"], ["notes", "Notas"],
  // Proceso Irving
  ["contacto_whatsapp", "WhatsApp", null, "bool"],
  ["contacto_llamada", "Llamada", null, "bool"],
  ["contacto_demo", "Demo", null, "bool"],
  ["contacto_propuesta", "Propuesta", null, "bool"],
  ["observaciones_seguimiento", "Observaciones de seguimiento"],
];

const IRVING_PREREQS = {
  contacto_llamada: "contacto_whatsapp",
  contacto_demo: "contacto_llamada",
  contacto_propuesta: "contacto_demo",
};

const EDIT_FIELD_SPANS = {
  full_name: "half", company_name: "half",
  job_title: "half", owner: "half",
  work_email: "half", whatsapp: "half",
  country_code: "third", business_model: "third", route_code: "third",
  next_action: "wide", notes: "wide",
  // Proceso Irving
  contacto_whatsapp: "quarter", contacto_llamada: "quarter",
  contacto_demo: "quarter", contacto_propuesta: "quarter",
  observaciones_seguimiento: "wide",
};

const NOTES_DRAFT_TOAST = "Borrador guardado. Presiona Guardar en historial para registrarlo";

const isArchived = (lead) => /\[\[CRM_ARCHIVE:v1\|/.test(String(lead?.flags || ""));

export function LeadDrawer({ lead, catalogs = {}, onClose, onUpdateLead, onPatchLead, onEditLead, onLogNote, onArchiveLead, onRestoreLead }) {
  const closeBtnRef = useRef(null);
  const drawerRef = useRef(null);
  const previousFocusRef = useRef(null);
  const [showAttribution, setShowAttribution] = useState(false);
  const [showTimeline, setShowTimeline] = useState(false);
  const [showScoreExplain, setShowScoreExplain] = useState(true);
  const [explainTab, setExplainTab] = useState("why"); // "why" | "answers" | "bars"
  const [phoneCopied, setPhoneCopied] = useState(false);
  const [showStageEdit, setShowStageEdit] = useState(false);
  const [stageStatus, setStageStatus] = useState("idle"); // idle | saving | error
  const [stageError, setStageError] = useState("");
  const [irvingStatus, setIrvingStatus] = useState("idle");
  const [irvingError, setIrvingError] = useState("");
  const [irvingNotes, setIrvingNotes] = useState("");
  const [notesStatus, setNotesStatus] = useState("idle"); // idle | saving | draft | logged | error
  const [touchEvents, setTouchEvents] = useState([]);
  const [touchStatus, setTouchStatus] = useState("idle"); // idle | loading | ok | error
  // De qué lead son touchEvents: al cambiar de lead, el primer render todavía trae los del anterior.
  const [touchLeadId, setTouchLeadId] = useState(null);
  const [scoringPopoverOpen, setScoringPopoverOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const [editValues, setEditValues] = useState({});
  const [confirmAction, setConfirmAction] = useState(null);
  const [sensitiveStatus, setSensitiveStatus] = useState("idle");
  const [sensitiveError, setSensitiveError] = useState("");
  const scoringPopoverRef = useRef(null);
  const scoringHoverTimerRef = useRef(null);
  const scoringScrollTimerRef = useRef(null);
  const phoneCopiedTimerRef = useRef(null);
  const stageScrollTimerRef = useRef(null);
  const notesStatusTimerRef = useRef(null);
  const notesInFlightRef = useRef(new Set());
  const notesLeadIdRef = useRef(lead?.lead_id);
  const notesTextRef = useRef(lead?.observaciones_seguimiento || "");
  const notesSavedValueRef = useRef(lead?.observaciones_seguimiento || "");
  const notesLoggedValueRef = useRef(lead?.observaciones_seguimiento || "");
  const editBaseRef = useRef({});
  const onEditLeadRef = useRef(onEditLead);
  const isMountedRef = useRef(false);
  onEditLeadRef.current = onEditLead;

  const clearNotesStatusTimer = () => {
    if (notesStatusTimerRef.current) {
      clearTimeout(notesStatusTimerRef.current);
      notesStatusTimerRef.current = null;
    }
  };

  const scheduleNotesStatusReset = () => {
    clearNotesStatusTimer();
    if (!isMountedRef.current) return;
    notesStatusTimerRef.current = setTimeout(() => {
      notesStatusTimerRef.current = null;
      if (isMountedRef.current) setNotesStatus("idle");
    }, 2000);
  };

  const flushDirtyIrvingNotes = () => {
    const leadId = notesLeadIdRef.current;
    const trimmed = notesTextRef.current.trim();
    const savedValue = notesSavedValueRef.current.trim();
    if (!leadId || !onEditLeadRef.current || notesInFlightRef.current.has(leadId) || !trimmed || trimmed === savedValue) return;
    Promise.resolve(onEditLeadRef.current({
      leadId,
      changes: { observaciones_seguimiento: trimmed },
      reason: "Observaciones de seguimiento actualizadas",
      toastMessage: NOTES_DRAFT_TOAST,
    })).catch(() => {});
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearNotesStatusTimer();
      [scoringHoverTimerRef, scoringScrollTimerRef, phoneCopiedTimerRef, stageScrollTimerRef]
        .forEach((timerRef) => {
          if (timerRef.current) clearTimeout(timerRef.current);
          timerRef.current = null;
        });
    };
  }, []);

  // Cerrar popover con Escape (para accesibilidad por teclado).
  useEffect(() => {
    if (!scoringPopoverOpen) return;
    const handleKey = (e) => {
      if (e.key === "Escape") setScoringPopoverOpen(false);
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [scoringPopoverOpen]);

  const openScoringPopover = () => {
    if (scoringHoverTimerRef.current) {
      clearTimeout(scoringHoverTimerRef.current);
      scoringHoverTimerRef.current = null;
    }
    setScoringPopoverOpen(true);
  };
  const scheduleCloseScoringPopover = () => {
    if (scoringHoverTimerRef.current) clearTimeout(scoringHoverTimerRef.current);
    scoringHoverTimerRef.current = setTimeout(() => setScoringPopoverOpen(false), 120);
  };

  const openScoringDetail = () => {
    setScoringPopoverOpen(false);
    setShowScoreExplain(true);
    setExplainTab("bars");
    if (scoringScrollTimerRef.current) clearTimeout(scoringScrollTimerRef.current);
    scoringScrollTimerRef.current = setTimeout(() => {
      scoringScrollTimerRef.current = null;
      document.getElementById("scoring-anchor")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
  };

  const scrollToAnchor = (id) => {
    setScoringPopoverOpen(false);
    if (scoringScrollTimerRef.current) clearTimeout(scoringScrollTimerRef.current);
    scoringScrollTimerRef.current = setTimeout(() => {
      scoringScrollTimerRef.current = null;
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
  };

  const saveIrvingField = async (field, value) => {
    if (!lead || !onEditLead) return;
    if (String(lead[field] || "").trim() === String(value).trim()) return;
    setIrvingStatus("saving");
    setIrvingError("");
    try {
      await onEditLead({ leadId: lead.lead_id, changes: { [field]: value }, reason: "Seguimiento actualizado desde drawer" });
      setIrvingStatus("idle");
      if (value === "Sí") {
        const stageMap = { contacto_whatsapp: "contactado", contacto_propuesta: "propuesta" };
        const targetStage = stageMap[field];
        if (targetStage) {
          const currentIdx = STAGE_ORDER.indexOf(lead.lifecycle_stage || "nuevo");
          const targetIdx = STAGE_ORDER.indexOf(targetStage);
          if (currentIdx < targetIdx) changeStage(targetStage);
        }
      }
    } catch (err) {
      setIrvingStatus("error");
      setIrvingError(err.message || "No se pudo guardar");
    }
  };

  // Recarga el historial y lo pinta solo si el drawer sigue en el mismo lead.
  const refreshTouchEvents = (leadId) =>
    fetchTouchEvents(leadId, { force: true })
      .then((data) => {
        if (!isMountedRef.current || notesLeadIdRef.current !== leadId) return;
        if (Array.isArray(data?.events)) setTouchEvents(data.events);
      })
      .catch(() => {});

  const saveIrvingNotes = async () => {
    if (!lead || !onEditLead || notesInFlightRef.current.has(lead.lead_id) || notesStatus === "saving") return;
    const leadId = lead.lead_id;
    const trimmed = notesTextRef.current.trim();
    if (trimmed === (lead.observaciones_seguimiento || "").trim() || trimmed === notesSavedValueRef.current.trim()) return;
    clearNotesStatusTimer();
    notesInFlightRef.current.add(leadId);
    setNotesStatus("saving");
    try {
      await onEditLead({ leadId, changes: { observaciones_seguimiento: trimmed }, reason: "Observaciones de seguimiento actualizadas", toastMessage: NOTES_DRAFT_TOAST });
      if (notesLeadIdRef.current !== leadId || !isMountedRef.current) return;
      notesSavedValueRef.current = trimmed;
      setNotesStatus("draft");
      scheduleNotesStatusReset();
      refreshTouchEvents(leadId);
    } catch {
      if (notesLeadIdRef.current !== leadId || !isMountedRef.current) return;
      setNotesStatus("error");
    } finally {
      notesInFlightRef.current.delete(leadId);
    }
  };

  const saveIrvingNotesWithLog = async () => {
    if (!lead || !onLogNote || notesInFlightRef.current.has(lead.lead_id) || notesStatus === "saving") return;
    const leadId = lead.lead_id;
    const trimmed = notesTextRef.current.trim();
    if (!trimmed || trimmed === notesLoggedValueRef.current.trim()) return;
    clearNotesStatusTimer();
    notesInFlightRef.current.add(leadId);
    setNotesStatus("saving");
    try {
      // App.handleLogNote escribe la nota, parchea el lead en memoria y muestra el toast.
      await onLogNote({ leadId, note: trimmed });
      if (notesLeadIdRef.current !== leadId || !isMountedRef.current) return;
      notesSavedValueRef.current = trimmed;
      notesLoggedValueRef.current = trimmed;
      setNotesStatus("logged");
      scheduleNotesStatusReset();
      refreshTouchEvents(leadId);
    } catch {
      if (notesLeadIdRef.current !== leadId || !isMountedRef.current) return;
      setNotesStatus("error");
    } finally {
      notesInFlightRef.current.delete(leadId);
    }
  };

  const toggleIrving = async (field) => {
    if (!lead || !onEditLead || irvingStatus === "saving") return;
    const newValue = lead[field] === "Sí" ? "" : "Sí";
    setIrvingStatus("saving");
    setIrvingError("");
    try {
      await onEditLead({ leadId: lead.lead_id, changes: { [field]: newValue }, reason: "Seguimiento actualizado desde drawer" });
      setIrvingStatus("idle");
      if (field === "contacto_propuesta" && newValue === "Sí") {
        changeStage("propuesta");
      }
    } catch (err) {
      setIrvingStatus("error");
      setIrvingError(err.message || "No se pudo guardar");
    }
  };

  const changeStage = async (newStage) => {
    if (!lead || !onUpdateLead || newStage === lead.lifecycle_stage) return;
    const leadId = lead.lead_id;
    setStageStatus("saving");
    setStageError("");
    try {
      await onUpdateLead({ leadId, field: "lifecycle_stage", value: newStage });
      setStageStatus("idle");
      if (leadId) {
        fetchTouchEvents(leadId, { force: true })
          .then((data) => {
            if (!isMountedRef.current || notesLeadIdRef.current !== leadId) return;
            setTouchEvents(Array.isArray(data?.events) ? data.events : []);
          })
          .catch(() => {});
      }
    } catch (err) {
      setStageStatus("error");
      setStageError(err.message || "No se pudo guardar");
    }
  };
  const handleStageChange = (e) => changeStage(e.target.value);

  const handleContactClick = (channel) => {
    const leadId = lead?.lead_id;
    if (!leadId) return;
    // Fire-and-forget: no bloqueamos el click del <a>. El href se abre igual.
    logContactFromDashboard(leadId, channel)
      .then((data) => {
        if (data?.stageAdvanced && onPatchLead) {
          onPatchLead({
            leadId,
            patch: {
              lifecycle_stage: "contactado",
              last_touch_at: new Date().toISOString(),
            },
          });
        }
        return fetchTouchEvents(leadId, { force: true });
      })
      .then((data) => {
        if (!isMountedRef.current || notesLeadIdRef.current !== leadId) return;
        if (data && Array.isArray(data.events)) setTouchEvents(data.events);
      })
      .catch(() => {
        // Silencioso: fallar el logeo no debe interrumpir el flujo de contacto.
      });
  };

  const handleCopyPhone = async () => {
    if (!lead?.whatsapp) return;
    try {
      await navigator.clipboard.writeText(String(lead.whatsapp));
      setPhoneCopied(true);
      if (phoneCopiedTimerRef.current) clearTimeout(phoneCopiedTimerRef.current);
      phoneCopiedTimerRef.current = setTimeout(() => {
        phoneCopiedTimerRef.current = null;
        if (isMountedRef.current) setPhoneCopied(false);
      }, 1500);
    } catch {
      // ignorar
    }
  };

  const openEdit = () => {
    const nextEditValues = Object.fromEntries(EDIT_FIELDS.map(([key]) => [key, String(lead?.[key] || "")]));
    editBaseRef.current = nextEditValues;
    setEditValues(nextEditValues);
    setSensitiveError("");
    setEditOpen(true);
  };

  const saveEdit = async (e) => {
    e.preventDefault();
    const changes = Object.fromEntries(
      EDIT_FIELDS.map(([key]) => [key, String(editValues[key] || "").trim()])
        .filter(([key, value]) => value !== String(editBaseRef.current[key] || "").trim())
    );
    if (!Object.keys(changes).length) { setEditOpen(false); return; }
    setSensitiveStatus("saving");
    setSensitiveError("");
    try {
      await onEditLead({ leadId: lead.lead_id, changes, reason: "Edición confirmada desde dashboard" });
      setEditOpen(false);
    } catch (err) {
      setSensitiveError(err.message || "No se pudieron guardar los cambios");
    } finally { setSensitiveStatus("idle"); }
  };

  const submitArchiveAction = async ({ reason, confirmation }) => {
    setSensitiveStatus("saving");
    setSensitiveError("");
    try {
      if (confirmAction === "archive") {
        await onArchiveLead({ leadId: lead.lead_id, reason, confirmation });
      } else {
        await onRestoreLead({ leadId: lead.lead_id, reason, confirmation });
      }
      setConfirmAction(null);
      onClose();
    } catch (err) {
      setSensitiveError(err.message || "No se pudo completar la operación");
    } finally { setSensitiveStatus("idle"); }
  };

  useEffect(() => {
    clearNotesStatusTimer();
    notesLeadIdRef.current = lead?.lead_id;
    const savedValue = lead?.observaciones_seguimiento || "";
    notesSavedValueRef.current = savedValue;
    notesLoggedValueRef.current = savedValue;
    notesTextRef.current = savedValue;
    setIrvingNotes(lead?.observaciones_seguimiento || "");
    setNotesStatus("idle");
    setIrvingStatus("idle");
    setIrvingError("");
    setStageStatus("idle");
    setStageError("");
    setShowStageEdit(false);
    return () => {
      clearNotesStatusTimer();
      flushDirtyIrvingNotes();
    };
  }, [lead?.lead_id]);

  useEffect(() => {
    const remote = lead?.observaciones_seguimiento || "";
    if (!lead || notesLeadIdRef.current !== lead.lead_id || notesInFlightRef.current.has(lead.lead_id)) return;
    if (remote.trim() === notesSavedValueRef.current.trim()) return;
    const dirty = notesTextRef.current.trim() !== notesSavedValueRef.current.trim();
    if (!dirty) {
      notesSavedValueRef.current = remote;
      notesTextRef.current = remote;
      setIrvingNotes(remote);
    } else if (remote.trim() === notesTextRef.current.trim()) {
      notesSavedValueRef.current = remote;
    }
  }, [lead?.lead_id, lead?.observaciones_seguimiento]);

  const handleNotesChange = (value) => {
    notesTextRef.current = value;
    setIrvingNotes(value);
  };

  const isOpen = Boolean(lead);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e) => {
      if (e.key === "Escape") {
        const hasSensitiveModal = document.querySelector(".sensitive-modal");
        const hasScoringPopover = document.querySelector(".lead-drawer-scoring-popover");
        if (hasSensitiveModal || hasScoringPopover || isEditableTarget(e.target)) return;
        onClose();
        return;
      }

      if (e.key !== "Tab") return;
      if (document.querySelector(".sensitive-modal")) return;
      const drawer = drawerRef.current;
      if (!drawer) return;
      const focusable = getFocusableElements(drawer);
      if (!focusable.length) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const activeElement = document.activeElement;
      if (e.shiftKey) {
        if (activeElement === first || !drawer.contains(activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (activeElement === last || !drawer.contains(activeElement)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) {
      const previousFocus = previousFocusRef.current;
      if (previousFocus?.isConnected) previousFocus.focus();
      previousFocusRef.current = null;
      return undefined;
    }

    previousFocusRef.current = document.activeElement;
    return () => {
      if (drawerRef.current?.isConnected) return;
      const previousFocus = previousFocusRef.current;
      if (previousFocus?.isConnected) previousFocus.focus();
      previousFocusRef.current = null;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!editOpen && !confirmAction) return;
    const handleKey = (e) => {
      if (e.key !== "Escape" || sensitiveStatus === "saving") return;
      if (editOpen) setEditOpen(false);
      else setConfirmAction(null);
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [confirmAction, editOpen, sensitiveStatus]);

  // Foco inicial solo al abrir o cambiar de lead. Depender del objeto `lead` roba el foco
  // en cada refresh/patch (polling, guardado de notas) y los atajos globales (e, w, j, k)
  // se disparan mientras se escribe.
  useEffect(() => {
    if (lead?.lead_id) closeBtnRef.current?.focus();
  }, [lead?.lead_id]);

  // Carga touch events cuando cambia el lead. Si el endpoint no existe aun (deploy pendiente),
  // fallback a array vacio en vez de romper el drawer.
  useEffect(() => {
    if (!lead?.lead_id) {
      setTouchEvents([]);
      setTouchLeadId(null);
      setTouchStatus("idle");
      return;
    }
    let cancelled = false;
    const leadId = lead.lead_id;
    // Con historial previo (aunque vencido) se pinta de inmediato y se refresca detrás.
    const cached = peekTouchEvents(leadId);
    setTouchEvents(cached ? cached.events : []);
    setTouchLeadId(leadId);
    setTouchStatus(cached ? "ok" : "loading");
    fetchTouchEvents(leadId)
      .then((data) => {
        if (cancelled) return;
        setTouchEvents(Array.isArray(data?.events) ? data.events : []);
        setTouchStatus("ok");
      })
      .catch(() => {
        if (cancelled) return;
        if (cached) return; // se queda con el último historial conocido
        setTouchEvents([]);
        setTouchStatus("error");
      });
    return () => { cancelled = true; };
  }, [lead?.lead_id]);

  if (!lead) return null;

  const title = lead.full_name || lead.work_email || "Lead sin nombre";
  const subtitle = lead.company_name || "";
  const scoreTier = getScoreTier(lead.score_priority);
  const aging = timeSince(lead.created_at, lead.lifecycle_stage);
  // En el primer render tras cambiar de lead el estado todavía es del anterior: se usa el caché
  // del lead nuevo (o "cargando") para no mostrar etapa de correo ni canales de otro lead.
  const touchIsCurrent = touchLeadId === lead.lead_id;
  const cachedTouch = touchIsCurrent ? null : peekTouchEvents(lead.lead_id);
  const leadEvents = touchIsCurrent ? touchEvents : (cachedTouch?.events || []);
  const leadTouchStatus = touchIsCurrent ? touchStatus : (cachedTouch ? "ok" : "loading");
  const contactedChannels = deriveContactedChannels(leadEvents);
  const sentEmails = leadEvents.filter((evt) => evt.channel === "email_dashboard" && evt.template);
  const whatsappTouches = getWhatsappTouches(leadEvents);
  // Las notas antiguas (antes de guardar el texto en el historial) no traen note y no se listan.
  const noteHistory = leadEvents.filter((evt) => evt.channel === "nota_interna" && evt.note);
  // Sin historial cargado no se sabe en qué toque va: no sugerir para no mostrar "primer correo" de más.
  const emailNext = leadTouchStatus === "ok" ? getSequenceNextStep(sentEmails, lead.lifecycle_stage) : null;
  const emailLoading = leadTouchStatus === "loading";
  // WhatsApp lleva su propio contador de toques, independiente del de correo.
  const whatsappNext = leadTouchStatus === "ok" ? getSequenceNextStep(whatsappTouches, lead.lifecycle_stage) : null;
  const whatsappKey = getWhatsappMessageKey(whatsappNext);

  return (
    <div
      className="lead-drawer-overlay"
      onClick={onClose}
      role="presentation"
    >
      <aside
        ref={drawerRef}
        className="lead-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lead-drawer-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="lead-drawer-header">
          <div className="lead-drawer-header-glow" aria-hidden="true" />
          <div className="lead-drawer-header-controls">
            {!isArchived(lead) && onEditLead && (
              <button type="button" className="lead-drawer-ctrl-btn" onClick={openEdit} title="Editar datos">
                <Edit3 size={14} />
              </button>
            )}
            {!isArchived(lead) && onArchiveLead && (
              <button type="button" className="lead-drawer-ctrl-btn lead-drawer-ctrl-btn--danger" onClick={() => { setSensitiveError(""); setConfirmAction("archive"); }} title="Archivar lead">
                <Archive size={14} />
              </button>
            )}
            {isArchived(lead) && onRestoreLead && (
              <button type="button" className="lead-drawer-ctrl-btn" onClick={() => { setSensitiveError(""); setConfirmAction("restore"); }} title="Restaurar lead">
                <ArchiveRestore size={14} />
              </button>
            )}
            <button
              ref={closeBtnRef}
              className="lead-drawer-ctrl-btn"
              onClick={onClose}
              aria-label="Cerrar detalle del lead"
              title="Cerrar"
            >
              <X size={15} />
            </button>
          </div>

          <div className="lead-drawer-header-top">
            <div className="lead-drawer-title-block">
              <p className="lead-drawer-kicker">
                <span>Lead</span>
                {lead.category && <span className="lead-drawer-kicker-dot" aria-hidden="true" />}
                {lead.category && <span className={`lead-drawer-kicker-cat lead-drawer-kicker-cat--${String(lead.category).toLowerCase()}`}>{lead.category}</span>}
              </p>
              <h2 id="lead-drawer-title" className="lead-drawer-title">
                {title}<span className="lead-drawer-title-dot" aria-hidden="true">.</span>
              </h2>
              {(subtitle || lead.business_model || lead.job_title || lead.country_code) && (
                <p className="lead-drawer-subtitle">
                  {subtitle && <span>{subtitle}</span>}
                  {lead.job_title && (
                    <><span className="lead-drawer-subtitle-sep">·</span><span className="lead-drawer-subtitle-highlight">{lead.job_title}</span></>
                  )}
                  {lead.business_model && (
                    <><span className="lead-drawer-subtitle-sep">·</span><span>{lead.business_model}</span></>
                  )}
                  {lead.country_code && (
                    <><span className="lead-drawer-subtitle-sep">·</span><span className="lead-drawer-subtitle-country">{lead.country_code}</span></>
                  )}
                </p>
              )}
            </div>

            {lead.score_priority != null && lead.score_priority !== "" && (
              <div className="lead-drawer-score-medallion">
                <button
                  type="button"
                  className={`lead-drawer-score-medallion-btn lead-drawer-score-medallion-btn--${scoreTier}`}
                  onClick={openScoringDetail}
                  aria-label={`Score ${lead.score_priority} sobre 100. Ver desglose completo.`}
                  title="Ver desglose del score"
                >
                  <span className="lead-drawer-score-medallion-label">Score</span>
                  <span className="lead-drawer-score-medallion-num">{lead.score_priority}</span>
                </button>
              </div>
            )}
          </div>

          <div className="lead-drawer-meta-row">
            {lead.lifecycle_stage && (
              <button
                type="button"
                className={`lead-drawer-stage-pill lead-drawer-stage-pill--${lead.lifecycle_stage} lead-drawer-stage-pill--interactive`}
                onClick={() => {
                  setShowStageEdit((v) => {
                    if (!v) {
                      if (stageScrollTimerRef.current) clearTimeout(stageScrollTimerRef.current);
                      stageScrollTimerRef.current = setTimeout(() => {
                        stageScrollTimerRef.current = null;
                        if (isMountedRef.current) document.getElementById("stage-edit-anchor")?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }, 50);
                    }
                    return !v;
                  });
                }}
                title={showStageEdit ? "Ocultar estado del lead" : "Ver estado del lead →"}
              >
                {STAGE_LABELS[lead.lifecycle_stage] || lead.lifecycle_stage}
              </button>
            )}
            {(aging || lead.route_code) && (
              <span className="lead-drawer-meta-line">
                {aging && (
                  <span
                    className={`lead-drawer-meta-line-aging lead-drawer-meta-line-aging--${aging.tier}`}
                    title={`Creado ${formatDate(lead.created_at)}`}
                  >
                    {aging.label}
                  </span>
                )}
                {aging && lead.route_code && <span className="lead-drawer-meta-line-dot" aria-hidden="true" />}
                {lead.route_code && (
                  <span className="lead-drawer-meta-line-route">Ruta {lead.route_code}</span>
                )}
              </span>
            )}
            {contactedChannels.length > 0 && (
              <span className="lead-drawer-contacted-pill" title="Canales usados para contactar al lead">
                <span className="lead-drawer-contacted-label">Contactado por:</span>
                {contactedChannels.map((ch, i) => (
                  <React.Fragment key={ch.key}>
                    {i > 0 && <span className="lead-drawer-contacted-sep" aria-hidden="true">·</span>}
                    <span className={`lead-drawer-contacted-channel lead-drawer-contacted-channel--${ch.key}`}>
                      <ch.icon size={12} aria-hidden="true" />
                      {ch.label}
                    </span>
                  </React.Fragment>
                ))}
              </span>
            )}
          </div>

          {(lead.whatsapp || lead.work_email) && (
            <div className="lead-drawer-actions lead-drawer-actions--header">
              {lead.whatsapp && (
                <a
                  href={`https://wa.me/${cleanPhone(lead.whatsapp)}?text=${encodeURIComponent(WHATSAPP_PRESETS[whatsappKey].message(lead.full_name?.split(" ")[0] ?? lead.full_name ?? ""))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="lead-drawer-action lead-drawer-action--whatsapp"
                  onClick={() => handleContactClick("whatsapp_dashboard")}
                  title={whatsappNext?.count > 0 ? `${whatsappNext.count} ${whatsappNext.count === 1 ? "WhatsApp abierto" : "WhatsApp abiertos"} desde el panel o el aviso` : undefined}
                >
                  <span className="lead-drawer-action-icon" aria-hidden="true">
                    <MessageCircle size={16} />
                    {whatsappNext?.due && whatsappNext.count > 0 && <span className="lead-drawer-action-due" />}
                  </span>
                  <span className="lead-drawer-action-label">
                    <span className={emailLoading ? "lead-drawer-skeleton-text" : undefined}>
                      {whatsappNext?.inSequence && whatsappKey === whatsappNext.key ? WHATSAPP_PRESETS[whatsappKey].action : "Abrir WhatsApp"}
                    </span>
                    <span className="lead-drawer-action-sub">{lead.whatsapp}</span>
                  </span>
                </a>
              )}
              {lead.work_email && (
                <button
                  type="button"
                  className="lead-drawer-action lead-drawer-action--email"
                  onClick={() => setEmailOpen(true)}
                  title={emailNext?.count > 0 ? `${emailNext.count} ${emailNext.count === 1 ? "correo enviado" : "correos enviados"} con plantilla` : undefined}
                >
                  <span className="lead-drawer-action-icon" aria-hidden="true">
                    <Mail size={16} />
                    {emailNext?.due && emailNext.count > 0 && <span className="lead-drawer-action-due" />}
                  </span>
                  <span className="lead-drawer-action-label">
                    {/* Mientras carga el historial no se adivina el toque: se muestra un bloque gris. */}
                    <span className={emailLoading ? "lead-drawer-skeleton-text" : undefined}>
                      {emailNext?.inSequence ? EMAIL_PRESETS[emailNext.key].action : "Enviar email"}
                    </span>
                    <span className="lead-drawer-action-sub">{lead.work_email}</span>
                  </span>
                </button>
              )}
              {lead.whatsapp && (
                <button
                  type="button"
                  onClick={handleCopyPhone}
                  className="lead-drawer-action lead-drawer-action--ghost"
                  title="Copiar teléfono"
                >
                  <span className="lead-drawer-action-icon" aria-hidden="true">{phoneCopied ? <Check size={16} /> : <Copy size={16} />}</span>
                  <span className="lead-drawer-action-label">
                    <span>{phoneCopied ? "Copiado" : "Copiar teléfono"}</span>
                  </span>
                </button>
              )}
            </div>
          )}

        </header>

        <div className="lead-drawer-body">
          {/* ── Seguimiento — protagonista ── */}
          {!isArchived(lead) && onEditLead && (
            <IrvingTracker
              key={lead.lead_id}
              lead={lead}
              status={irvingStatus}
              error={irvingError}
              notes={irvingNotes}
              onNotesChange={handleNotesChange}
              onNotesSave={saveIrvingNotes}
              onNotesSaveLog={saveIrvingNotesWithLog}
              notesStatus={notesStatus}
              loggedValue={notesLoggedValueRef.current}
              currentStage={lead.lifecycle_stage || "nuevo"}
              onStageAdvance={changeStage}
              onSaveField={saveIrvingField}
              emailNext={lead.work_email ? emailNext : null}
              onOpenEmail={() => setEmailOpen(true)}
              noteHistory={leadTouchStatus === "ok" ? noteHistory : null}
              emailLoading={Boolean(lead.work_email) && emailLoading}
            />
          )}

          {/* ── Estado del lead — oculto por defecto, se abre desde el pill del header ── */}
          {onUpdateLead && showStageEdit && (
            <div className="lead-drawer-stage-edit-block lead-drawer-stage-edit-block--compact" id="stage-edit-anchor">
              <div className="lead-drawer-stage-edit-head">
                <span className="lead-drawer-stage-edit-label">Estado del lead</span>
                {stageStatus === "saving" && (
                  <span className="lead-drawer-stage-hint">Guardando…</span>
                )}
                {stageStatus === "error" && (
                  <span className="lead-drawer-stage-hint lead-drawer-stage-hint--error">
                    {stageError}
                  </span>
                )}
              </div>
              <PipelineStepper
                current={lead.lifecycle_stage || "nuevo"}
                onSelect={changeStage}
                disabled={stageStatus === "saving"}
              />
              <details className="lead-drawer-stage-manual">
                <summary>Cambiar manualmente</summary>
                <select
                  className={`lead-drawer-stage-select lead-drawer-stage-select--wide lead-drawer-stage-select--${lead.lifecycle_stage || "nuevo"}`}
                  value={lead.lifecycle_stage || "nuevo"}
                  onChange={handleStageChange}
                  disabled={stageStatus === "saving"}
                  aria-label="Cambiar estado del lead"
                >
                  {SELECTABLE_STAGES.map((k) => (
                    <option key={k} value={k}>{STAGE_LABELS[k]}</option>
                  ))}
                </select>
              </details>
            </div>
          )}

          {lead.user_message && (
            <Section title="Mensaje del prospecto">
              <p className="lead-drawer-message">{lead.user_message}</p>
            </Section>
          )}

          <Section title="Datos del prospecto">
            <div className="lead-drawer-datacards">
              {lead.business_model && (
                <div className="lead-drawer-datacard">
                  <span className="lead-drawer-datacard-label">Modelo</span>
                  <span className="lead-drawer-datacard-value">{lead.business_model}</span>
                </div>
              )}
              {lead.network_size && (
                <div className="lead-drawer-datacard">
                  <span className="lead-drawer-datacard-label">Tamaño de la red</span>
                  <span className="lead-drawer-datacard-value">{lead.network_size}</span>
                </div>
              )}
              {(SITUACION_LABELS[lead.situacion] || lead.situacion) && (
                <div className="lead-drawer-datacard">
                  <span className="lead-drawer-datacard-label">Situación</span>
                  <span className="lead-drawer-datacard-value">
                    {SITUACION_LABELS[lead.situacion] || lead.situacion}
                  </span>
                </div>
              )}
            </div>
          </Section>
          {/* Rol, presupuesto, ventana y recursos ya viven en la tab "Respuestas" del "¿Por qué este score?"
              con más contexto (score 0-3 + eje al que aportan). Eliminados de acá para evitar duplicación. */}

          <div id="scoring-anchor">
            <ScoreExplain
              lead={lead}
              open={showScoreExplain}
              onToggle={() => setShowScoreExplain((v) => !v)}
              tab={explainTab}
              onTabChange={setExplainTab}
            />
          </div>

          <section className="lead-drawer-section">
            <button
              type="button"
              className="lead-drawer-collapsible"
              onClick={() => setShowTimeline((v) => !v)}
              aria-expanded={showTimeline}
            >
              {showTimeline ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              <span>Historial de actividad</span>
              {leadEvents.length > 0 && (
                <span className="lead-drawer-collapsible-count">{groupEventsByChannel(leadEvents).length}</span>
              )}
            </button>
            {showTimeline && (
              <div className="lead-drawer-section-body">
                <TouchTimeline
                  events={leadEvents}
                  status={leadTouchStatus}
                />
              </div>
            )}
          </section>

          <div className="lead-drawer-meta-zone">
            <p className="lead-drawer-meta-zone-eyebrow">Antecedentes y registro</p>

            <Section title="Metadata">
              <Field label="Creado" value={formatDate(lead.created_at)} />
            </Section>

            {hasAttribution(lead) && (
              <section className="lead-drawer-section">
                <button
                  type="button"
                  className="lead-drawer-collapsible"
                  onClick={() => setShowAttribution((v) => !v)}
                  aria-expanded={showAttribution}
                >
                  {showAttribution ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  <span>Origen (atribución)</span>
                </button>
                {showAttribution && (
                  <div className="lead-drawer-section-body">
                    <Field label="UTM source" value={lead.utm_source} />
                    <Field label="UTM medium" value={lead.utm_medium} />
                    <Field label="UTM campaign" value={lead.utm_campaign} />
                    <Field label="UTM content" value={lead.utm_content} />
                    <Field label="UTM term" value={lead.utm_term} />
                    <Field label="gclid" value={lead.gclid} />
                    <Field label="fbclid" value={lead.fbclid} />
                    <Field
                      label="Landing page"
                      value={toDomain(lead.landing_page)}
                      tooltip={lead.landing_page}
                    />
                    <Field
                      label="Landing referrer"
                      value={toDomain(lead.landing_referrer)}
                      tooltip={lead.landing_referrer}
                    />
                    <Field label="Primer contacto" value={formatDate(lead.first_seen)} />
                    <Field label="Ruta previa" value={lead.previous_route} />
                  </div>
                )}
              </section>
            )}
          </div>

          <footer className="lead-drawer-footer">
            <span className="lead-drawer-footer-id">Lead <strong>{lead.lead_id ? `#${lead.lead_id}` : "Sin ID"}</strong></span>
            <span className="lead-drawer-footer-dot" aria-hidden="true" />
            <span>Actualizado {formatDate(lead.last_touch_at || lead.updated_at || lead.created_at)}</span>
            {lead.sheet_url && (
              <>
                <span className="lead-drawer-footer-dot" aria-hidden="true" />
                <a
                  href={lead.sheet_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="lead-drawer-footer-link"
                >
                  Ver en Sheet <ExternalLink size={11} />
                </a>
              </>
            )}
          </footer>
        </div>
      </aside>
      {emailOpen && (
        <EmailModal
          lead={lead}
          sentEmails={sentEmails}
          onClose={() => setEmailOpen(false)}
          onSent={(data) => {
            setEmailOpen(false);
            // sendEmail ya avanzó la etapa y registró el toque en el backend; aquí solo se refleja.
            const leadId = lead?.lead_id;
            if (!leadId) return;
            if (data?.stageAdvanced && onPatchLead) {
              onPatchLead({
                leadId,
                patch: { lifecycle_stage: "contactado", last_touch_at: new Date().toISOString() },
              });
            }
            fetchTouchEvents(leadId, { force: true })
              .then((res) => {
                if (!isMountedRef.current || notesLeadIdRef.current !== leadId) return;
                if (res && Array.isArray(res.events)) setTouchEvents(res.events);
              })
              .catch(() => {});
          }}
        />
      )}
      {editOpen && (
        <div className="sensitive-modal-overlay" onClick={(e) => { e.stopPropagation(); if (sensitiveStatus !== "saving") setEditOpen(false); }}>
          <form className="sensitive-modal" onSubmit={saveEdit} onClick={(e) => e.stopPropagation()}>
            <div className="sensitive-modal-head"><div><h3>Editar datos sensibles</h3><p>Solo se guardarán los campos modificados y quedarán auditados.</p></div></div>
            <div className="lead-edit-grid">
              {EDIT_FIELDS.map(([key, label, catalogName, fieldType]) => (
                <label key={key} className={`lead-edit-field lead-edit-field--${EDIT_FIELD_SPANS[key] || "half"}`}>
                  <span>{label}</span>
                  {catalogName ? (
                    <select value={editValues[key] || ""} onChange={(e) => setEditValues((v) => syncCountryPhone(v, key, e.target.value))}>
                      {buildEditOptions(key, lead?.[key], catalogs, catalogName).map((option) => (
                        <option key={`${key}-${option.value}`} value={option.value} disabled={option.disabled}>{option.label}</option>
                      ))}
                    </select>
                  ) : fieldType === "bool" ? (
                    <select
                      value={editValues[key] || ""}
                      disabled={IRVING_PREREQS[key] && editValues[IRVING_PREREQS[key]] !== "Sí"}
                      title={IRVING_PREREQS[key] && editValues[IRVING_PREREQS[key]] !== "Sí" ? `Primero completa "${IRVING_PREREQS[key].replace("contacto_", "")}"` : undefined}
                      onChange={(e) => setEditValues((v) => ({ ...v, [key]: e.target.value }))}
                    >
                      <option value="">Sin marcar</option>
                      <option value="Sí">Sí</option>
                    </select>
                  ) : key === "notes" || key === "next_action" || key === "observaciones_seguimiento" ? (
                    <textarea value={editValues[key] || ""} maxLength={2000} onChange={(e) => setEditValues((v) => ({ ...v, [key]: e.target.value }))} />
                  ) : (
                    <input type={key === "work_email" ? "email" : "text"} value={editValues[key] || ""} maxLength={key === "whatsapp" ? 40 : 320} required={key === "full_name"} onChange={(e) => setEditValues((v) => syncCountryPhone(v, key, e.target.value))} />
                  )}
                </label>
              ))}
            </div>
            {sensitiveError && <p className="sensitive-modal-error">{sensitiveError}</p>}
            <div className="sensitive-modal-actions">
              <button type="button" className="btn btn-ghost" disabled={sensitiveStatus === "saving"} onClick={() => setEditOpen(false)}>Cancelar</button>
              <button type="submit" className="btn btn-primary" disabled={sensitiveStatus === "saving"}><Save size={15} /> {sensitiveStatus === "saving" ? "Guardando…" : "Confirmar cambios"}</button>
            </div>
          </form>
        </div>
      )}
      {confirmAction && (
        <SensitiveConfirmation
          action={confirmAction}
          lead={lead}
          busy={sensitiveStatus === "saving"}
          error={sensitiveError}
          onCancel={() => setConfirmAction(null)}
          onConfirm={submitArchiveAction}
        />
      )}
    </div>
  );
}

// Sincroniza país <-> WhatsApp en el form de edición. Cuando el usuario cambia
// el número, si el prefijo mapea a un país conocido lo actualiza. Cuando cambia
// el país, si el número tiene una lada distinta la reemplaza. Evita pisar
// selecciones válidas cuando el prefijo es ambiguo (ej: +1).
function syncCountryPhone(prev, key, value) {
  if (key === "whatsapp") {
    const detected = detectCountryFromPhone(value, prev.country_code);
    if (detected && detected !== prev.country_code) {
      return { ...prev, whatsapp: value, country_code: detected };
    }
    return { ...prev, whatsapp: value };
  }
  if (key === "country_code") {
    const newLada = getLada(value);
    if (newLada && prev.whatsapp) {
      return { ...prev, country_code: value, whatsapp: replaceLadaInPhone(prev.whatsapp, newLada) };
    }
    return { ...prev, country_code: value };
  }
  return { ...prev, [key]: value };
}

function buildEditOptions(field, currentValue, catalogs, catalogName) {
  const current = String(currentValue || "").trim();
  const catalogItems = Array.isArray(catalogs?.[catalogName]) ? catalogs[catalogName] : [];
  const canonical = field === "country_code"
    ? PAISES.map(({ name }) => ({ value: name, label: name }))
    : catalogItems.length
      ? catalogItems.map((item) => ({ value: String(item.code), label: String(item.label || item.code) }))
    : field === "business_model"
      ? BUSINESS_MODELS.map((value) => ({ value, label: value }))
      : [];
  const placeholder = field === "country_code" ? "Selecciona un país" : "Selecciona una opción";
  const options = [{ value: "", label: placeholder, disabled: true }, ...canonical];
  if (current && !options.some((option) => option.value === current)) {
    options.splice(1, 0, { value: current, label: `${current} (valor histórico)` });
  }
  return options;
}

function SensitiveConfirmation({ action, lead, busy, error, onCancel, onConfirm }) {
  const [reason, setReason] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const archive = action === "archive";
  const valid = confirmation === String(lead.lead_id) && (!archive || reason.trim().length >= 5);
  return (
    <div className="sensitive-modal-overlay" onClick={(e) => { e.stopPropagation(); if (!busy) onCancel(); }}>
      <form className="sensitive-modal sensitive-modal--confirm" onSubmit={(e) => { e.preventDefault(); if (valid) onConfirm({ reason: reason.trim(), confirmation }); }} onClick={(e) => e.stopPropagation()}>
        <ShieldAlert size={30} className="sensitive-modal-warning" />
        <h3>{archive ? "Archivar lead" : "Restaurar lead"}</h3>
        <p>{archive ? "El lead se ocultará del dashboard activo, pero NO se eliminará. La acción quedará registrada." : "El lead volverá al listado activo. La restauración quedará registrada."}</p>
        <label className="lead-edit-field"><span>Motivo {archive ? "(obligatorio)" : "(opcional)"}</span><textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} required={archive} /></label>
        <label className="lead-edit-field"><span>Escribe el ID para confirmar: <strong>{lead.lead_id}</strong></span><input value={confirmation} onChange={(e) => setConfirmation(e.target.value)} autoComplete="off" /></label>
        {error && <p className="sensitive-modal-error">{error}</p>}
        <div className="sensitive-modal-actions">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onCancel}>Cancelar</button>
          <button type="submit" className={archive ? "btn btn-danger" : "btn btn-primary"} disabled={!valid || busy}>{busy ? "Procesando…" : archive ? "Archivar sin eliminar" : "Restaurar"}</button>
        </div>
      </form>
    </div>
  );
}

function Section({ title, children }) {
  const rendered = React.Children.toArray(children).filter(Boolean);
  if (rendered.length === 0) return null;

  return (
    <section className="lead-drawer-section">
      <h3 className="lead-drawer-section-title">{title}</h3>
      <div className="lead-drawer-section-body">{rendered}</div>
    </section>
  );
}

function Field({ label, value, children, tooltip }) {
  if (value == null || value === "") return null;
  return (
    <div className="lead-drawer-field">
      <span className="lead-drawer-field-label">{label}</span>
      <span className="lead-drawer-field-value" title={tooltip || undefined}>
        {String(value)}
        {children}
      </span>
    </div>
  );
}

function toDomain(url) {
  if (!url) return "";
  const raw = String(url).trim();
  try {
    const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    return new URL(withProtocol).hostname.replace(/^www\./, "");
  } catch {
    return raw.length > 40 ? raw.slice(0, 37) + "…" : raw;
  }
}

function cleanPhone(phone) {
  return String(phone).replace(/[^\d+]/g, "");
}

function isEditableTarget(target) {
  const tag = target?.tagName?.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable;
}

function getFocusableElements(container) {
  const selector = [
    "a[href]",
    "button:not(:disabled)",
    "input:not(:disabled)",
    "select:not(:disabled)",
    "textarea:not(:disabled)",
    "[tabindex]:not([tabindex=\"-1\"])",
  ].join(",");

  return Array.from(container.querySelectorAll(selector)).filter((element) => {
    const style = window.getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden" && element.getClientRects().length > 0;
  });
}

function formatDate(value) {
  if (!value) return "";
  try {
    const d = new Date(value);
    if (isNaN(d)) return String(value);
    return d.toLocaleString("es-MX", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(value);
  }
}

function getScoreTier(score) {
  const n = Number(score);
  if (!Number.isFinite(n)) return "none";
  if (n >= 80) return "high";
  if (n >= 60) return "mid";
  if (n >= 40) return "low";
  return "cold";
}

function hasAttribution(lead) {
  const keys = [
    "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term",
    "gclid", "fbclid", "landing_page", "landing_referrer", "first_seen", "previous_route",
  ];
  return keys.some((k) => lead[k]);
}

// Retorna label relativo ("hace 2 horas") + tier de color segun edad y estado.
// tier "cold" solo si es viejo Y el lead sigue en estado inicial (nuevo/vacio).
export function timeSince(dateValue, lifecycleStage) {
  if (!dateValue) return null;
  const d = new Date(dateValue);
  if (isNaN(d.getTime())) return null;
  const diffMs = Date.now() - d.getTime();
  if (diffMs < 0) return { label: "recién creado", tier: "recent" };

  const diffMin = Math.floor(diffMs / 60000);
  const diffHr = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHr / 24);

  let label;
  if (diffMin < 1) label = "hace unos segundos";
  else if (diffMin < 60) label = `hace ${diffMin} min`;
  else if (diffHr < 24) label = `hace ${diffHr} h`;
  else if (diffDay === 1) label = "hace 1 día";
  else label = `hace ${diffDay} días`;

  const untouched = !lifecycleStage || lifecycleStage === "nuevo";
  let tier = "recent";
  if (diffDay >= 7 && untouched) tier = "cold";
  else if (diffHr >= 24) tier = "warm";

  return { label, tier };
}

function ScoringPeekPopover({ lead, onSeeMore }) {
  const dims = [
    { key: "alignment", label: "Alineamiento", value: lead.score_alignment },
    { key: "potential", label: "Potencial", value: lead.score_potential },
    { key: "intent", label: "Intención", value: lead.score_intent },
    { key: "confidence", label: "Confianza", value: lead.score_confidence },
  ].filter((d) => d.value != null && d.value !== "" && Number.isFinite(Number(d.value)));

  return (
    <div className="lead-drawer-scoring-popover" role="dialog" aria-label="Desglose del score">
      <div className="lead-drawer-scoring-popover-title">Desglose del score</div>
      {dims.length === 0 ? (
        <p className="lead-drawer-scoring-popover-empty">Sin datos de scoring por dimensión.</p>
      ) : (
        <div className="lead-drawer-scoring-bars lead-drawer-scoring-bars--compact">
          {dims.map((d) => {
            const num = Number(d.value);
            const tier = getScoreTier(num);
            const tierMeta = tierLabelForScore(num, d.key);
            const width = Math.max(0, Math.min(100, num));
            return (
              <div key={d.key} className="lead-drawer-score-bar">
                <div className="lead-drawer-score-bar-head">
                  <span className="lead-drawer-score-bar-label">{d.label}</span>
                  <span className={`lead-drawer-score-bar-tier lead-drawer-score-bar-tier--${tierMeta.tier}`}>
                    {tierMeta.label}
                  </span>
                  <span className={`lead-drawer-score-bar-num lead-drawer-score-bar-num--${tier}`}>{num}</span>
                </div>
                <div className="lead-drawer-score-bar-track">
                  <div
                    className={`lead-drawer-score-bar-fill lead-drawer-score-bar-fill--${tier}`}
                    style={{ width: `${width}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
      <button
        type="button"
        className="lead-drawer-scoring-popover-cta"
        onClick={onSeeMore}
      >
        Ver detalle
      </button>
    </div>
  );
}

// Agrupa eventos por lo que significan (kind), no por color (tone): agrupar por tone mezclaba
// "correo enviado" con "aviso leído" y una apertura posterior escondía el envío. Cada grupo
// guarda su evento más reciente completo (con template) y cuántas veces pasó. El backend sigue
// guardando cada evento individualmente en 02_TOUCH_EVENTS.
function groupEventsByChannel(events) {
  const map = new Map();
  for (const e of events || []) {
    const key = describeTouchEvent(e).kind;
    if (!map.has(key)) map.set(key, { latest: null, latestAt: "", latestId: "", count: 0 });
    const g = map.get(key);
    g.count += 1;
    const at = String(e.event_at || "");
    if (!g.latest || at.localeCompare(g.latestAt) > 0) {
      g.latest = e;
      g.latestAt = at;
      g.latestId = e.event_id || `${at}-${key}`;
    }
  }
  return Array.from(map.values()).sort((a, b) => (b.latestAt || "").localeCompare(a.latestAt || ""));
}

function TouchTimeline({ events, status }) {
  if (status === "loading") {
    return <p className="lead-drawer-timeline-empty">Cargando historial…</p>;
  }
  if (status === "error") {
    return (
      <p className="lead-drawer-timeline-empty">
        No se pudo cargar el historial. Inténtalo de nuevo.
      </p>
    );
  }
  if (!events || events.length === 0) {
    return <p className="lead-drawer-timeline-empty">Sin actividad registrada aún.</p>;
  }

  const grouped = groupEventsByChannel(events);

  return (
    <ul className="lead-drawer-timeline">
      {grouped.map((g) => {
        const meta = describeTouchEvent(g.latest);
        const Icon = meta.icon;
        const timeMeta = timeSince(g.latestAt);
        return (
          <li key={g.latestId} className="lead-drawer-timeline-item">
            <span className={`lead-drawer-timeline-icon lead-drawer-timeline-icon--${meta.tone}`}>
              <Icon size={16} strokeWidth={2} />
            </span>
            <div className="lead-drawer-timeline-body">
              <div className="lead-drawer-timeline-title">
                {meta.title}
                {g.count > 1 && <span className="lead-drawer-timeline-count"> ×{g.count}</span>}
              </div>
              <div className="lead-drawer-timeline-time">
                {timeMeta ? timeMeta.label : formatDate(g.latestAt)}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function ScoreExplain({ lead, open, onToggle, tab, onTabChange }) {
  const items = computeScoringBreakdown(lead);
  const intent = Number(lead.score_intent);
  const hasIntent = Number.isFinite(intent) && intent !== 0;
  const formType = getFormType(lead);
  const narrative = buildScoringNarrative(lead, items);

  const bars = [
    { key: "alignment", label: "Alineamiento", value: lead.score_alignment },
    { key: "potential", label: "Potencial", value: lead.score_potential },
    { key: "intent", label: "Intención", value: lead.score_intent },
    { key: "confidence", label: "Confianza", value: lead.score_confidence },
  ].filter((d) => d.value != null && d.value !== "" && Number.isFinite(Number(d.value)));

  if (items.length === 0 && !hasIntent && !narrative && bars.length === 0) return null;

  const hasWhy = !!narrative;
  const hasAnswers = items.length > 0 || hasIntent;
  const hasBars = bars.length > 0;
  const availableTabs = [
    hasWhy && "why",
    hasAnswers && "answers",
    hasBars && "bars",
  ].filter(Boolean);
  const showTabs = availableTabs.length > 1;
  const activeTab = availableTabs.includes(tab) ? tab : availableTabs[0];
  const setTab = (t) => onTabChange?.(t);

  const confidence = Number(lead.score_confidence);
  const lowConfidence = Number.isFinite(confidence) && confidence < 60;

  return (
    <section className="lead-drawer-section">
      <button
        type="button"
        className="lead-drawer-collapsible"
        onClick={onToggle}
        aria-expanded={open}
      >
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <span>¿Por qué este score?</span>
      </button>
      {open && (
        <div className="lead-drawer-section-body">
          {showTabs && (
            <div className="lead-drawer-explain-tabs" role="tablist">
              {hasWhy && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "why"}
                  className={`lead-drawer-explain-tab ${activeTab === "why" ? "is-active" : ""}`}
                  onClick={() => setTab("why")}
                >
                  Por qué
                </button>
              )}
              {hasAnswers && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "answers"}
                  className={`lead-drawer-explain-tab ${activeTab === "answers" ? "is-active" : ""}`}
                  onClick={() => setTab("answers")}
                >
                  Respuestas
                </button>
              )}
              {hasBars && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "bars"}
                  className={`lead-drawer-explain-tab ${activeTab === "bars" ? "is-active" : ""}`}
                  onClick={() => setTab("bars")}
                >
                  Barras
                </button>
              )}
            </div>
          )}

          {activeTab === "bars" && hasBars && (
            <>
              <div className="lead-drawer-scoring-bars">
                {bars.map((d) => {
                  const num = Number(d.value);
                  const tier = getScoreTier(num);
                  const tierMeta = tierLabelForScore(num, d.key);
                  const width = Math.max(0, Math.min(100, num));
                  return (
                    <div key={d.key} className="lead-drawer-score-bar">
                      <div className="lead-drawer-score-bar-head">
                        <span className="lead-drawer-score-bar-label">{d.label}</span>
                        <div className="lead-drawer-score-bar-value">
                          <span className={`lead-drawer-score-bar-tier lead-drawer-score-bar-tier--${tierMeta.tier}`}>
                            {tierMeta.label}
                          </span>
                          <span className={`lead-drawer-score-bar-num lead-drawer-score-bar-num--${tier}`}>{num}</span>
                        </div>
                      </div>
                      <div className="lead-drawer-score-bar-track">
                        <div
                          className={`lead-drawer-score-bar-fill lead-drawer-score-bar-fill--${tier}`}
                          style={{ width: `${width}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              {lowConfidence && (
                <p className="lead-drawer-scoring-note">
                  Score preliminar, confianza baja ({confidence}%)
                </p>
              )}
            </>
          )}

          {activeTab === "why" && narrative && (
            <div className={`lead-drawer-narrative lead-drawer-narrative--${narrative.tier}`}>
              <p className="lead-drawer-narrative-opening">
                {narrative.openingLead && <strong>{narrative.openingLead}</strong>}
                {narrative.openingRest}
              </p>

              {narrative.strengths && narrative.strengths.length > 0 && (
                <div className="lead-drawer-narrative-list lead-drawer-narrative-list--pos">
                  <div className="lead-drawer-narrative-list-title">Fortalezas</div>
                  <ul>
                    {narrative.strengths.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}

              {narrative.weaknesses && narrative.weaknesses.length > 0 && (
                <div className="lead-drawer-narrative-list lead-drawer-narrative-list--neg">
                  <div className="lead-drawer-narrative-list-title">A resolver</div>
                  <ul>
                    {narrative.weaknesses.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {narrative.action && (
                <div className="lead-drawer-narrative-action">
                  <span className="lead-drawer-narrative-action-icon" aria-hidden="true">
                    <ArrowRight size={16} />
                  </span>
                  <div className="lead-drawer-narrative-action-body">
                    <span className="lead-drawer-narrative-action-label">Próximo paso</span>
                    <p className="lead-drawer-narrative-action-text">{narrative.action}</p>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === "answers" && (
            <>
              <ul className="lead-drawer-explain">
                {items.map((it) => {
                  const Icon = DIMENSION_ICON_MAP[DIMENSION_ICONS[it.dimension]] || HelpCircle;
                  return (
                    <li
                      key={it.dimension}
                      className={`lead-drawer-explain-item lead-drawer-explain-item--${it.axis}`}
                    >
                      <div className="lead-drawer-explain-head">
                        <span className={`lead-drawer-explain-icon lead-drawer-explain-icon--${it.axis}`}>
                          <Icon size={14} />
                        </span>
                        <span className="lead-drawer-explain-label">{it.label}</span>
                        <span className={`lead-drawer-explain-axis-pill lead-drawer-explain-axis-pill--${it.axis}`}>
                          {AXIS_LABELS[it.axis] || it.axis}
                        </span>
                      </div>
                      <div className="lead-drawer-explain-answer">"{it.answer}"</div>
                      <ScoreDots score={it.score} />
                    </li>
                  );
                })}
                {hasIntent && (
                  <li className="lead-drawer-explain-item lead-drawer-explain-item--intent">
                    <div className="lead-drawer-explain-head">
                      <span className="lead-drawer-explain-icon lead-drawer-explain-icon--intent">
                        <Sparkles size={14} />
                      </span>
                      <span className="lead-drawer-explain-label">Tipo de formulario</span>
                      <span className="lead-drawer-explain-axis-pill lead-drawer-explain-axis-pill--intent">
                        {AXIS_LABELS.intent}
                      </span>
                    </div>
                    {formType && (
                      <div className="lead-drawer-explain-answer">"{formType}"</div>
                    )}
                    <div className="lead-drawer-explain-intent-value">
                      <span className="lead-drawer-explain-intent-num">{intent}</span>
                      <span className="lead-drawer-explain-intent-unit">/ 100</span>
                    </div>
                  </li>
                )}
              </ul>
              <p className="lead-drawer-explain-note">
                Cada eje se calcula como promedio ponderado de sus dimensiones,
                según los pesos configurados por ruta.
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}

function ScoreDots({ score }) {
  if (score == null) {
    return (
      <div className="lead-drawer-explain-dots lead-drawer-explain-dots--none">
        <span className="lead-drawer-explain-dot-label">Sin clasificar</span>
      </div>
    );
  }
  const dots = [0, 1, 2].map((i) => i < score);
  const tier = scoreClass(score);
  return (
    <div className={`lead-drawer-explain-dots lead-drawer-explain-dots--${tier}`}>
      {dots.map((filled, i) => (
        <span
          key={i}
          className={`lead-drawer-explain-dot ${filled ? "lead-drawer-explain-dot--filled" : ""}`}
          aria-hidden="true"
        />
      ))}
      <span className="lead-drawer-explain-dot-label">{score}/3</span>
    </div>
  );
}

function scoreClass(score) {
  if (score == null) return "none";
  if (score >= 3) return "high";
  if (score >= 2) return "mid";
  if (score >= 1) return "low";
  return "cold";
}

const PROPOSAL_OFFERINGS = [
  { key: "esencial", label: "CRM Esencial", price: "$10,000 MXN" },
  { key: "avanzado", label: "CRM Avanzado", price: "$15,000 MXN" },
  { key: "kapso",    label: "Módulo Kapso", price: "$12,000 MXN" },
];

const IRVING_STEPS = [
  { key: "contacto_whatsapp",  label: "WhatsApp",  emptyLabel: "Sin contactar" },
  { key: "contacto_llamada",   label: "Llamada",   emptyLabel: "Sin marcar" },
  { key: "contacto_demo",      label: "Demo",      emptyLabel: "No" },
  { key: "contacto_propuesta", label: "Propuesta", emptyLabel: "No" },
];

// Textos precargados del modal de email. El saludo ("Hola {nombre},") lo pone la plantilla del backend.
// Las claves deben coincidir con EMAIL_TEMPLATE_KEYS en apps-script/Code.gs.
// Ningún preset trae enlace: el equipo pega su agenda real para que el botón aparezca.
const EMAIL_PRESETS = {
  // La clave sigue siendo "libre" porque el backend (EMAIL_TEMPLATE_KEYS) y el historial la usan.
  libre: {
    label: "1er toque · Primer contacto",
    short: "Primer contacto",
    action: "Enviar 1er correo",
    subject: "Recibimos tu solicitud · Netzen",
    message:
      "Gracias por escribirnos. Recibimos tu solicitud en el sitio de Netzen y quiero darle seguimiento personal.\n\n" +
      "Me gustaría entender cómo opera hoy tu empresa y qué te gustaría mejorar, para mostrarte solo lo que te sirve.\n\n" +
      "Si te parece, platicamos 15 minutos esta semana.",
    ctaText: "Agendar 15 minutos",
  },
  seguimiento: {
    label: "2º toque · Seguimiento sin respuesta",
    short: "Seguimiento",
    action: "Enviar 2º toque",
    subject: "¿Pudiste ver mi mensaje anterior?",
    message:
      "Hace unos días te escribí sobre cómo Netzen puede ayudarte a ordenar tu operación y escalar, y no quise dejar el tema en el aire.\n\n" +
      "Sé que tu agenda está llena, así que te lo hago fácil: en 15 minutos te muestro cómo lo están resolviendo otras empresas parecidas a la tuya, sin compromiso.\n\n" +
      "Si hoy no es el momento, avísame y lo retomamos cuando te convenga.",
    ctaText: "Agendar 15 minutos",
  },
  valor: {
    label: "3er toque · Aporte de valor",
    short: "Aporte de valor",
    action: "Enviar 3er toque",
    subject: "Una idea para tu operación",
    message:
      "Muchas empresas que nos contactan tienen el mismo reto: la información vive repartida entre hojas de cálculo, WhatsApp y correos, y nadie ve el panorama completo.\n\n" +
      "Con Netzen la concentran en un solo lugar y toman decisiones con datos al día.\n\n" +
      "Si te sirve, en una llamada corta te muestro cómo se vería con tus propios procesos.",
    ctaText: "Ver cómo funciona",
  },
  cierre: {
    label: "4º toque · Cierre de ciclo",
    short: "Cierre",
    action: "Enviar cierre",
    subject: "¿Dejamos esto en pausa?",
    message:
      "Te he escrito un par de veces y no he tenido respuesta, así que imagino que no es buen momento. No quiero llenarte la bandeja.\n\n" +
      "Voy a dejar tu solicitud en pausa por ahora. Si más adelante quieres retomarlo, solo responde este correo y lo reactivamos.\n\n" +
      "Gracias por tu tiempo.",
    ctaText: "",
  },
};

// Siguiente paso sugerido según cuántos correos con plantilla lleva el lead.
const EMAIL_SEQUENCE = ["libre", "seguimiento", "valor", "cierre"];
// Días que se esperan entre toques antes de marcar el siguiente correo como pendiente.
const EMAIL_FOLLOWUP_DAYS = 3;
// Etapas en las que la secuencia de correos aplica; en propuesta o cerrado ya no se sugiere.
const EMAIL_SEQUENCE_STAGES = ["nuevo", "contactado", "calificado"];
const DAY_MS = 24 * 60 * 60 * 1000;

// Mensajes precargados del botón de WhatsApp. Mismas 4 fases y claves que EMAIL_SEQUENCE, pero con
// contador propio. Se envían a mano desde el teléfono del equipo, así que no requieren plantilla de Meta.
const WHATSAPP_PRESETS = {
  libre: {
    action: "Enviar 1er WhatsApp",
    message: (nombre) =>
      `Hola ${nombre}, soy del equipo de Netzen. Recibimos tu solicitud en el sitio y me gustaría conocer cómo opera hoy tu empresa. ¿Agendamos 15 minutos esta semana? Dime qué día y hora te acomodan.`,
  },
  seguimiento: {
    action: "Enviar 2º WhatsApp",
    message: (nombre) =>
      `Hola ${nombre}, te escribí hace unos días sobre tu solicitud en Netzen. Sé que tu agenda está llena: en 15 minutos te muestro cómo lo resuelven empresas parecidas a la tuya, sin compromiso. ¿Qué día te queda bien?`,
  },
  valor: {
    action: "Enviar 3er WhatsApp",
    message: (nombre) =>
      `Hola ${nombre}, una idea rápida: muchas empresas que nos contactan tienen la información repartida entre hojas de cálculo, WhatsApp y correos. Con Netzen la concentran en un solo lugar. Si te sirve, en una llamada de 15 minutos te muestro cómo se vería con tus procesos.`,
  },
  cierre: {
    action: "Enviar cierre por WhatsApp",
    message: (nombre) =>
      `Hola ${nombre}, te he escrito un par de veces y entiendo que no es buen momento. Dejo tu solicitud en pausa por ahora. Si más adelante quieres retomarlo, escríbeme por aquí y lo reactivamos. ¡Gracias!`,
  },
  // Fuera de la secuencia (propuesta, cerrado o secuencia terminada): saludo sin pedir llamada.
  general: {
    action: "Abrir WhatsApp",
    message: (nombre) => `Hola ${nombre}, soy del equipo de Netzen.`,
  },
};

const WHATSAPP_CHANNELS = new Set(["whatsapp", "whatsapp_dashboard", "whatsapp_email"]);
// Un clic en wa.me no confirma el envío: dos clics seguidos (doble clic, reabrir el chat) cuentan
// como un solo toque si caen dentro de esta ventana.
const WHATSAPP_DEDUPE_MS = 12 * 60 * 60 * 1000;

// touchEvents viene del más reciente al más antiguo; el resultado conserva ese orden.
function getWhatsappTouches(events = []) {
  const touches = [];
  for (const evt of events) {
    if (!WHATSAPP_CHANNELS.has(evt.channel)) continue;
    const at = new Date(evt.event_at).getTime();
    const prev = touches[touches.length - 1];
    const prevAt = prev ? new Date(prev.event_at).getTime() : NaN;
    if (!Number.isNaN(at) && !Number.isNaN(prevAt) && prevAt - at < WHATSAPP_DEDUPE_MS) continue;
    touches.push(evt);
  }
  return touches;
}

// Qué mensaje precarga el botón. Si el último toque cae dentro de la ventana de deduplicación,
// reabrir el chat repite ese mismo mensaje en vez de saltar al siguiente toque.
function getWhatsappMessageKey(next) {
  if (!next) return "libre"; // historial cargando: el primer toque es lo más probable
  const lastAt = next.lastSent ? new Date(next.lastSent.event_at).getTime() : NaN;
  if (!Number.isNaN(lastAt) && Date.now() - lastAt < WHATSAPP_DEDUPE_MS) {
    return EMAIL_SEQUENCE[Math.min(next.count, EMAIL_SEQUENCE.length) - 1];
  }
  return next.inSequence ? next.key : "general";
}

// Siguiente toque de una secuencia (correo o WhatsApp) según los toques ya hechos.
// sent viene ordenado del más reciente al más antiguo (igual que touchEvents).
function getSequenceNextStep(sent = [], stage) {
  const count = sent.length;
  const lastSent = sent[0] || null;
  const complete = count >= EMAIL_SEQUENCE.length;
  const key = EMAIL_SEQUENCE[Math.min(count, EMAIL_SEQUENCE.length - 1)];
  const lastAt = lastSent ? new Date(lastSent.event_at).getTime() : NaN;
  const daysSince = Number.isNaN(lastAt) ? null : Math.max(0, Math.floor((Date.now() - lastAt) / DAY_MS));
  const inSequence = !complete && EMAIL_SEQUENCE_STAGES.includes(stage || "nuevo");
  const due = inSequence && (count === 0 || (daysSince !== null && daysSince >= EMAIL_FOLLOWUP_DAYS));
  const daysLeft = daysSince === null ? null : Math.max(0, EMAIL_FOLLOWUP_DAYS - daysSince);
  return { key, count, lastSent, daysSince, daysLeft, complete, inSequence, due };
}

function pluralDays(n) {
  return `${n} ${n === 1 ? "día" : "días"}`;
}

function formatEmailDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("es-MX", { day: "numeric", month: "short" });
}

const EMAIL_ASSETS_BASE = "https://netzen.global/assets/email";

// Réplica en React de apps-script/emailBase.html para ver el correo mientras se escribe, sin
// llamar al backend. Si cambia la plantilla del backend, hay que cambiar esto también.
// La firma real sale de las Script Properties (EMAIL_SIGNER_*), que el panel no conoce: aquí se
// muestran los valores por defecto del backend. React escapa el texto, igual que escapeHtml_.
function EmailPreview({ to, firstName, subject, message, ctaText, ctaUrl }) {
  const canvasRef = useRef(null);
  const cardRef = useRef(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const canvas = canvasRef.current;
    const card = cardRef.current;
    if (!canvas || !card) return undefined;

    const fitPreview = () => {
      // The card keeps its natural layout dimensions; only the visual transform
      // changes, so editing a long message cannot create a scrollbar in preview.
      const availableHeight = canvas.clientHeight - 32;
      const naturalHeight = card.offsetHeight;
      const nextScale = naturalHeight > 0 && availableHeight > 0
        ? Math.min(1, availableHeight / naturalHeight)
        : 1;
      setScale((current) => Math.abs(current - nextScale) < 0.01 ? current : nextScale);
    };

    const observer = new ResizeObserver(fitPreview);
    observer.observe(canvas);
    observer.observe(card);
    fitPreview();
    return () => observer.disconnect();
  }, [subject, message, ctaText, ctaUrl]);

  return (
    <div className="email-preview" style={{ "--email-preview-scale": scale }}>
      <div className="email-preview-meta">
        <p><span>Para</span> {to || "sin email"}</p>
        <p className="email-preview-subject">{subject.trim() || "(sin asunto)"}</p>
      </div>
      <div ref={canvasRef} className="email-preview-canvas" aria-label="Vista previa del correo">
        <div ref={cardRef} className="email-preview-card">
          <img
            className="email-preview-header"
            src={`${EMAIL_ASSETS_BASE}/netzen-email-header.png`}
            width="600"
            height="200"
            alt="NETZEN"
          />
          <div className="email-preview-content">
            <p className="email-preview-title">Hola {firstName},</p>
            <p className={`email-preview-message${message.trim() ? "" : " is-empty"}`}>
              {message.trim() || "Aquí aparecerá el cuerpo del mensaje."}
            </p>
            <p className="email-preview-muted">Quedamos atentos a tu respuesta.</p>
            {ctaUrl && (
              <span className="email-preview-btn" title={ctaUrl}>{ctaText.trim() || "Ver más"}</span>
            )}
            <div className="email-preview-signature">
              <p className="email-preview-signer">Equipo Netzen</p>
              <p>Ventas · Netzen</p>
            </div>
          </div>
          <div className="email-preview-footer">
            <img src={`${EMAIL_ASSETS_BASE}/netzen-email-logo.png`} width="100" height="32" alt="NETZEN" />
            <p>Software para escalar tu empresa</p>
            <p className="email-preview-footer-link">netzen.global</p>
          </div>
        </div>
      </div>
      <p className="email-modal-hint">La firma real usa el nombre, puesto y teléfono configurados en Apps Script.</p>
    </div>
  );
}

function EmailModal({ lead, sentEmails = [], onClose, onSent }) {
  const suggested = getSequenceNextStep(sentEmails).key;
  const [preset, setPreset] = useState(suggested);
  const [subject, setSubject] = useState(EMAIL_PRESETS[suggested].subject);
  const [message, setMessage] = useState(EMAIL_PRESETS[suggested].message);
  const [ctaText, setCtaText] = useState(EMAIL_PRESETS[suggested].ctaText);
  const [ctaUrl, setCtaUrl] = useState("");
  const [sentData, setSentData] = useState(null);
  const lastSent = sentEmails[0];
  // Un id por apertura del modal: si se reintenta tras un error de red, el backend no reenvía.
  const requestIdRef = useRef(
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );

  const applyPreset = (key) => {
    const p = EMAIL_PRESETS[key];
    if (!p) return;
    setPreset(key);
    setSubject(p.subject);
    setMessage(p.message);
    setCtaText(p.ctaText);
  };
  const [status, setStatus] = useState("idle"); // idle | saving | error | sent_untracked
  const [error, setError] = useState("");
  const formRef = useRef(null);
  // En pantalla ancha redactar y vista previa se ven juntas; view solo decide cuál se muestra
  // en pantallas angostas, donde aparecen las pestañas.
  const [view, setView] = useState("compose"); // compose | preview

  useEffect(() => {
    const trigger = document.activeElement;
    return () => {
      if (trigger?.isConnected) trigger.focus();
    };
  }, []);

  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === "Escape" && status !== "saving") {
        // Con el correo ya enviado, cerrar debe refrescar el historial igual que "Entendido".
        if (status === "sent_untracked") onSent(sentData);
        else onClose();
        return;
      }
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && (status === "idle" || status === "error")) {
        e.preventDefault();
        formRef.current?.requestSubmit();
        return;
      }
      // El drawer suspende su trampa de foco mientras hay un modal, así que el modal usa la suya.
      if (e.key === "Tab" && formRef.current) {
        const focusable = getFocusableElements(formRef.current);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || !formRef.current.contains(active))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (active === last || !formRef.current.contains(active))) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose, onSent, sentData, status]);

  const handleSend = async (e) => {
    e.preventDefault();
    if (!lead?.lead_id) return;
    // Desde la vista previa los campos no están montados y ⌘/Ctrl+Enter no pasa por la validación del form.
    if (!subject.trim() || !message.trim() || (ctaUrl.trim() && !/^https:\/\//i.test(ctaUrl.trim()))) {
      setView("compose");
      return;
    }
    setStatus("saving");
    setError("");
    try {
      const data = await sendLeadEmail({
        leadId: lead.lead_id,
        requestId: requestIdRef.current,
        template: preset,
        subject,
        message,
        ctaText,
        ctaUrl,
      });
      if (data?.tracking_ok === false) {
        // El correo salió pero no quedó en el historial: avisar antes de cerrar para que no se reenvíe.
        setSentData(data);
        setStatus("sent_untracked");
        return;
      }
      onSent(data);
    } catch (err) {
      setStatus("error");
      setError(err.message || "No se pudo enviar el correo");
    }
  };

  const firstName = (lead?.full_name || "").split(" ")[0] || "cliente";

  const locked = status === "saving" || status === "sent_untracked";
  const ctaUrlInvalid = ctaUrl.trim() !== "" && !/^https:\/\//i.test(ctaUrl.trim());
  const historyLine =
    sentEmails.length === 0
      ? "Aún no se le ha enviado ningún correo con plantilla."
      : `Lleva ${sentEmails.length} ${sentEmails.length === 1 ? "correo" : "correos"} con plantilla. Último: ${EMAIL_PRESETS[lastSent.template]?.label || lastSent.template}${formatEmailDate(lastSent.event_at) ? `, el ${formatEmailDate(lastSent.event_at)}` : ""}.`;

  return (
    <div className="sensitive-modal-overlay" onClick={(e) => { e.stopPropagation(); if (!locked) onClose(); }}>
      <form
        ref={formRef}
        className="sensitive-modal sensitive-modal--email"
        role="dialog"
        aria-modal="true"
        aria-labelledby="email-modal-title"
        onSubmit={handleSend}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="email-modal-header">
          <span className="email-modal-header-icon" aria-hidden="true"><Mail size={18} /></span>
          <div className="email-modal-header-text">
            <h3 id="email-modal-title">Enviar email</h3>
            <p className="email-modal-recipient">
              Para <strong>{lead?.full_name || "el prospecto"}</strong>
              <span aria-hidden="true"> · </span>
              <span className="email-modal-address">{lead?.work_email || "sin email"}</span>
            </p>
          </div>
          <button type="button" className="email-modal-close" aria-label="Cerrar" disabled={locked} onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="email-modal-tabs" role="tablist" aria-label="Modo del correo">
          <button
            type="button"
            role="tab"
            id="email-modal-tab-compose"
            aria-selected={view === "compose"}
            aria-controls="email-modal-panel"
            className={`email-modal-tab${view === "compose" ? " is-active" : ""}`}
            onClick={() => setView("compose")}
          >
            <PenLine size={14} aria-hidden="true" /> Redactar
          </button>
          <button
            type="button"
            role="tab"
            id="email-modal-tab-preview"
            aria-selected={view === "preview"}
            aria-controls="email-modal-panel"
            className={`email-modal-tab${view === "preview" ? " is-active" : ""}`}
            onClick={() => setView("preview")}
          >
            <Eye size={14} aria-hidden="true" /> Vista previa
          </button>
        </div>

        <div className="email-modal-body email-modal-body--split" id="email-modal-panel">
          <div
            className={`email-modal-pane email-modal-pane--compose${view === "compose" ? "" : " is-inactive"}`}
            role="tabpanel"
            aria-labelledby="email-modal-tab-compose"
          >
          <fieldset className="email-modal-fieldset" disabled={locked}>
            <div className="email-modal-section">
              <span className="email-modal-label" id="email-modal-steps-label">Plantilla</span>
              <div className="email-modal-steps" role="radiogroup" aria-labelledby="email-modal-steps-label">
                {EMAIL_SEQUENCE.map((key, i) => {
                  const done = i < sentEmails.length;
                  const selected = preset === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`email-modal-step${selected ? " is-selected" : ""}${done ? " is-done" : ""}`}
                      onClick={() => applyPreset(key)}
                    >
                      <span className="email-modal-step-num" aria-hidden="true">
                        {done ? <Check size={12} /> : i + 1}
                      </span>
                      <span className="email-modal-step-text">
                        {EMAIL_PRESETS[key].short}
                        {key === suggested && <em>Sugerida</em>}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="email-modal-hint">
                {historyLine} Al cambiar de plantilla se reemplaza el texto de abajo.
              </p>
            </div>

            <div className="email-modal-section">
              <label className="email-modal-label" htmlFor="email-modal-subject">Asunto</label>
              <input
                id="email-modal-subject"
                className="email-modal-input"
                type="text"
                value={subject}
                maxLength={150}
                required
                autoFocus={Boolean(EMAIL_PRESETS[suggested].message)}
                onChange={(e) => setSubject(e.target.value)}
              />
            </div>

            <div className="email-modal-section">
              <label className="email-modal-label" htmlFor="email-modal-message">Mensaje</label>
              <div className="email-modal-compose">
                <p className="email-modal-compose-auto">Hola {firstName},</p>
                <textarea
                  id="email-modal-message"
                  value={message}
                  maxLength={5000}
                  rows={8}
                  required
                  autoFocus={!EMAIL_PRESETS[suggested].message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Escribe aquí el cuerpo del mensaje…"
                />
                <p className="email-modal-compose-auto">Tu firma de Netzen se agrega sola al final.</p>
              </div>
              <p className="email-modal-hint email-modal-hint--end">{message.length} / 5000</p>
            </div>

            <div className="email-modal-section email-modal-cta">
              <span className="email-modal-label">
                Botón de acción <span className="email-modal-optional">(opcional)</span>
              </span>
              <div className="email-modal-cta-row">
                <input
                  className="email-modal-input"
                  type="text"
                  value={ctaText}
                  maxLength={60}
                  placeholder="Texto, por ejemplo: Agendar una demo"
                  aria-label="Texto del botón"
                  onChange={(e) => setCtaText(e.target.value)}
                />
                <input
                  className={`email-modal-input${ctaUrlInvalid ? " is-invalid" : ""}`}
                  type="url"
                  value={ctaUrl}
                  maxLength={500}
                  placeholder="Enlace: https://"
                  aria-label="Enlace del botón"
                  aria-invalid={ctaUrlInvalid}
                  pattern="https://.*"
                  title="El enlace debe empezar con https://"
                  onChange={(e) => setCtaUrl(e.target.value)}
                />
              </div>
              <p className={`email-modal-hint${ctaUrlInvalid ? " email-modal-hint--error" : ""}`}>
                {ctaUrlInvalid
                  ? "El enlace debe empezar con https://"
                  : "El botón solo aparece si pones un enlace."}
              </p>
            </div>
          </fieldset>
          </div>

          <div
            className={`email-modal-pane email-modal-pane--preview${view === "preview" ? "" : " is-inactive"}`}
            role="tabpanel"
            aria-labelledby="email-modal-tab-preview"
          >
            <EmailPreview
              to={lead?.work_email || ""}
              firstName={firstName}
              subject={subject}
              message={message}
              ctaText={ctaText}
              ctaUrl={ctaUrlInvalid ? "" : ctaUrl.trim()}
            />
          </div>
        </div>

        <footer className="email-modal-footer">
          {error && <p className="sensitive-modal-error email-modal-error" role="alert">{error}</p>}
          {status === "sent_untracked" ? (
            <>
              <p className="sensitive-modal-error email-modal-error" role="alert">
                El correo se envió, pero no quedó registrado en el historial. No lo vuelvas a enviar; anótalo a mano si hace falta.
              </p>
              <div className="email-modal-actions">
                <button type="button" className="btn btn-primary" autoFocus onClick={() => onSent(sentData)}>Entendido</button>
              </div>
            </>
          ) : (
            <div className="email-modal-actions">
              <span className="email-modal-shortcut" aria-hidden="true">⌘/Ctrl + Enter para enviar</span>
              <button type="button" className="btn btn-ghost" disabled={locked} onClick={onClose}>Cancelar</button>
              <button type="submit" className="btn btn-primary" disabled={locked || !lead?.work_email || !message.trim() || !subject.trim() || ctaUrlInvalid}>
                {status === "saving" ? "Enviando…" : "Enviar email"}
              </button>
            </div>
          )}
        </footer>
      </form>
    </div>
  );
}

function ProposalModal({ lead, onClose, onSent }) {
  const [offering, setOffering] = useState("esencial");
  const [customPrice, setCustomPrice] = useState("");
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState("idle"); // idle | saving | error
  const [error, setError] = useState("");

  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === "Escape" && status !== "saving") onClose();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose, status]);

  const handleSend = async (e) => {
    e.preventDefault();
    if (!lead?.lead_id) return;
    setStatus("saving");
    setError("");
    try {
      const data = await sendProposal({
        leadId: lead.lead_id,
        offering,
        customPrice: customPrice ? Number(customPrice) : null,
        notes,
      });
      onSent(data);
    } catch (err) {
      setStatus("error");
      setError(err.message || "No se pudo enviar la propuesta");
    }
  };

  const selected = PROPOSAL_OFFERINGS.find((o) => o.key === offering);

  return (
    <div className="sensitive-modal-overlay" onClick={(e) => { e.stopPropagation(); if (status !== "saving") onClose(); }}>
      <form className="sensitive-modal" onSubmit={handleSend} onClick={(e) => e.stopPropagation()}>
        <div className="sensitive-modal-head">
          <div>
            <h3>Enviar propuesta</h3>
            <p>Se enviará por correo a <strong>{lead?.work_email || "sin email"}</strong>.</p>
          </div>
        </div>
        <div className="proposal-offerings">
          {PROPOSAL_OFFERINGS.map((o) => (
            <label key={o.key} className={`proposal-offering ${offering === o.key ? "proposal-offering--selected" : ""}`}>
              <input type="radio" name="offering" value={o.key} checked={offering === o.key} onChange={() => setOffering(o.key)} />
              <span className="proposal-offering-label">{o.label}</span>
              <span className="proposal-offering-price">{o.price}</span>
            </label>
          ))}
        </div>
        <label className="lead-edit-field lead-edit-field--wide">
          <span>Precio personalizado (opcional, MXN)</span>
          <input
            type="number"
            min="0"
            placeholder={selected ? selected.price : ""}
            value={customPrice}
            onChange={(e) => setCustomPrice(e.target.value)}
          />
        </label>
        <label className="lead-edit-field lead-edit-field--wide">
          <span>Notas adicionales (opcional)</span>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} rows={3} placeholder="Condiciones especiales, contexto…" />
        </label>
        {error && <p className="sensitive-modal-error">{error}</p>}
        <div className="sensitive-modal-actions">
          <button type="button" className="btn btn-ghost" disabled={status === "saving"} onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={status === "saving" || !lead?.work_email}>
            {status === "saving" ? "Enviando…" : "Enviar propuesta"}
          </button>
        </div>
      </form>
    </div>
  );
}

const STAGE_ORDER = ["nuevo", "contactado", "calificado", "propuesta", "cerrado_ganado", "cerrado_perdido"];

const IRVING_STAGE_PROMPTS = {
  contacto_llamada: {
    targetStage: "contactado",
    message: "¿Avanzar el lead a Contactado?",
  },
  contacto_demo: {
    targetStage: "calificado",
    message: "¿El lead está calificado? Avanzar a Calificado",
  },
};

function EmailNextStep({ next, onOpen }) {
  const preset = EMAIL_PRESETS[next.key];
  let title;
  let sub;
  if (next.count === 0) {
    title = "Siguiente paso: primer correo";
    sub = "Aún no le has escrito con una plantilla de Netzen.";
  } else if (next.due) {
    title = `Siguiente paso: ${preset.short.toLowerCase()}`;
    sub = next.daysSince !== null
      ? `Han pasado ${pluralDays(next.daysSince)} desde el último correo (${EMAIL_PRESETS[next.lastSent.template]?.short || next.lastSent.template}).`
      : "Ya toca el siguiente correo de la secuencia.";
  } else {
    title = `Próximo correo: ${preset.short.toLowerCase()}`;
    sub = next.daysLeft !== null
      ? `Sugerido en ${pluralDays(next.daysLeft)}. Dale tiempo para responder.`
      : "Dale tiempo para responder.";
  }

  return (
    <div className={`irving-email-next${next.due ? " irving-email-next--due" : ""}`}>
      <span className="irving-email-next-icon" aria-hidden="true"><Mail size={15} /></span>
      <div className="irving-email-next-text">
        <span className="irving-email-next-title">{title}</span>
        <span className="irving-email-next-sub">{sub}</span>
      </div>
      {next.due && (
        <button type="button" className="irving-email-next-btn" onClick={onOpen}>
          {preset.action}
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

const NOTE_HISTORY_PREVIEW = 3;

function formatNoteDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("es-MX", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

// Notas registradas con "Guardar en historial", de la más reciente a la más antigua.
// observaciones_seguimiento solo guarda la vigente; esta lista sale de 02_TOUCH_EVENTS.
function NoteHistory({ notes }) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? notes : notes.slice(0, NOTE_HISTORY_PREVIEW);
  return (
    <div className="irving-note-history">
      <span className="irving-notes-label">Historial de notas ({notes.length})</span>
      <ul className="irving-note-history-list">
        {visible.map((evt) => (
          <li key={evt.event_id || evt.event_at} className="irving-note-history-item">
            <time className="irving-note-history-date" dateTime={evt.event_at}>{formatNoteDate(evt.event_at)}</time>
            <p className="irving-note-history-text">{evt.note}</p>
          </li>
        ))}
      </ul>
      {notes.length > NOTE_HISTORY_PREVIEW && (
        <button type="button" className="irving-note-history-toggle" onClick={() => setExpanded((v) => !v)}>
          {expanded ? "Ver menos" : `Ver todas (${notes.length})`}
        </button>
      )}
    </div>
  );
}

function IrvingTracker({ lead, status, error, notes, onNotesChange, onNotesSave, onNotesSaveLog, notesStatus, loggedValue, currentStage, onStageAdvance, onSaveField, emailNext, onOpenEmail, noteHistory, emailLoading }) {
  const [pendingPrompt, setPendingPrompt] = useState(null);

  const handleStepChange = (step, newValue) => {
    onSaveField(step.key, newValue);
    if (newValue === "Sí" && IRVING_STAGE_PROMPTS[step.key]) {
      const { targetStage } = IRVING_STAGE_PROMPTS[step.key];
      if (STAGE_ORDER.indexOf(currentStage) < STAGE_ORDER.indexOf(targetStage)) {
        setPendingPrompt(step.key);
      }
    } else {
      setPendingPrompt(null);
    }
  };

  const handleConfirmPrompt = () => {
    if (pendingPrompt && onStageAdvance) onStageAdvance(IRVING_STAGE_PROMPTS[pendingPrompt].targetStage);
    setPendingPrompt(null);
  };

  return (
    <div className="irving-tracker">
      <h3 className="lead-drawer-section-title">Seguimiento</h3>
      <div className="irving-grid">
        {IRVING_STEPS.map((step, idx) => {
          const currentValue = lead?.[step.key] || "";
          const isDone = currentValue === "Sí";
          const prereqKey = IRVING_PREREQS[step.key];
          const prereqDone = !prereqKey || lead?.[prereqKey] === "Sí";
          return (
            <div key={step.key} className={`irving-cell ${isDone ? "irving-cell--done" : ""}`}>
              <span className="irving-cell-label">{step.label}</span>
              <select
                className="irving-cell-select"
                value={currentValue}
                onChange={(e) => handleStepChange(step, e.target.value)}
                disabled={status === "saving" || !prereqDone}
                title={!prereqDone ? `Primero completa ${IRVING_STEPS[idx - 1]?.label}` : undefined}
              >
                <option value="">{step.emptyLabel}</option>
                <option value="Sí">Sí</option>
              </select>
            </div>
          );
        })}
      </div>

      {status === "error" && (
        <p className="irving-tracker-hint irving-tracker-hint--error">{error}</p>
      )}

      {pendingPrompt && (
        <div className="irving-stage-prompt">
          <span className="irving-stage-prompt-text">{IRVING_STAGE_PROMPTS[pendingPrompt].message}</span>
          <button type="button" className="irving-stage-prompt-confirm" onClick={handleConfirmPrompt}>Sí →</button>
          <button type="button" className="irving-stage-prompt-dismiss" onClick={() => setPendingPrompt(null)} aria-label="Descartar">×</button>
        </div>
      )}

      {emailLoading && (
        <div className="irving-email-next irving-email-next--loading" role="status" aria-label="Cargando siguiente paso">
          <span className="irving-email-next-icon" aria-hidden="true"><Mail size={15} /></span>
          <div className="irving-email-next-text" aria-hidden="true">
            <span className="lead-drawer-skeleton-line" />
            <span className="lead-drawer-skeleton-line lead-drawer-skeleton-line--short" />
          </div>
        </div>
      )}
      {!emailLoading && emailNext?.inSequence && onOpenEmail && (
        <EmailNextStep next={emailNext} onOpen={onOpenEmail} />
      )}

      <div className="irving-notes">
        <span className="irving-notes-label">Observaciones de seguimiento</span>
        <textarea
          className="irving-notes-input"
          placeholder="Escribe aquí las observaciones…"
          value={notes}
          onChange={(e) => onNotesChange(e.target.value)}
          onBlur={onNotesSave}
          maxLength={2000}
          rows={3}
        />
        <div className="irving-notes-footer">
          {notesStatus === "saving" && <span className="irving-notes-status">Guardando…</span>}
          {notesStatus === "draft"  && <span className="irving-notes-status irving-notes-status--draft">Borrador guardado, sin registrar</span>}
          {notesStatus === "logged" && <span className="irving-notes-status irving-notes-status--ok">Registrada en el historial</span>}
          {notesStatus === "error"  && <span className="irving-notes-status irving-notes-status--err">Error al guardar</span>}
          {notesStatus === "idle"   && <span className="irving-notes-status irving-notes-status--hint">{notes?.trim() && notes.trim() === loggedValue?.trim() ? "Ya registrada" : "Presiona Guardar en historial para registrarla"}</span>}
          {onNotesSaveLog && (
            <button
              type="button"
              className="irving-notes-save-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onNotesSaveLog}
              disabled={notesStatus === "saving" || !notes?.trim() || notes.trim() === loggedValue?.trim()}
            >
              <Save size={13} />
              Guardar en historial
            </button>
          )}
        </div>
      </div>

      {noteHistory?.length > 0 && <NoteHistory notes={noteHistory} />}
    </div>
  );
}

// Etapas abiertas del pipeline lineal. Cerrado se maneja aparte como outcome.
const PIPELINE_STAGES = [
  { key: "nuevo", label: "Nuevo" },
  { key: "contactado", label: "Contactado" },
  { key: "calificado", label: "Calificado" },
  { key: "propuesta", label: "Propuesta" },
];

function pipelineIndex(stage) {
  if (stage === "cerrado_ganado" || stage === "cerrado_perdido") return PIPELINE_STAGES.length;
  const found = PIPELINE_STAGES.findIndex((s) => s.key === stage);
  return found === -1 ? -1 : found;
}

function PipelineStepper({ current, onSelect, disabled }) {
  if (current === "nurture") {
    return (
      <div className="pipeline-stepper pipeline-stepper--offtrack">
        <span className="pipeline-offtrack-dot" />
        <span className="pipeline-offtrack-label">
          Este lead está en <strong>Interés futuro</strong>, fuera del pipeline lineal.
        </span>
      </div>
    );
  }

  const currentIdx = pipelineIndex(current);
  const isClosed = current === "cerrado_ganado" || current === "cerrado_perdido";
  const outcome = current === "cerrado_ganado" ? "ganado"
    : current === "cerrado_perdido" ? "perdido"
    : null;

  // El outcome selector solo aparece si el lead llegó a Propuesta o ya está Cerrado.
  // Antes de eso, cerrar el lead sin haber presentado propuesta no tiene sentido operativo.
  const propuestaIdx = PIPELINE_STAGES.findIndex((s) => s.key === "propuesta");
  const showOutcome = isClosed || currentIdx >= propuestaIdx;

  const handleClick = (stageKey) => {
    if (disabled || !onSelect) return;
    onSelect(stageKey);
  };

  return (
    <div className="pipeline-stepper-wrap">
      <div className="pipeline-stepper" role="list" aria-label="Progreso en el pipeline">
        {PIPELINE_STAGES.map((stage, idx) => {
          const isPast = idx < currentIdx;
          const isCurrent = idx === currentIdx;
          const state = isPast ? "past" : isCurrent ? "current" : "future";

          return (
            <React.Fragment key={stage.key}>
              <button
                type="button"
                className={`pipeline-step pipeline-step--${state}`}
                onClick={() => handleClick(stage.key)}
                disabled={disabled || isCurrent}
                role="listitem"
                aria-current={isCurrent ? "step" : undefined}
                data-current-stage={isCurrent ? current : undefined}
                title={isCurrent ? stage.label : `Mover a ${stage.label}`}
              >
                <span className="pipeline-step-dot" />
                <span className="pipeline-step-label">{stage.label}</span>
              </button>
              {idx < PIPELINE_STAGES.length - 1 && (
                <span
                  className={`pipeline-connector ${idx < currentIdx ? "pipeline-connector--past" : ""}`}
                  aria-hidden="true"
                />
              )}
            </React.Fragment>
          );
        })}
      </div>

      {showOutcome && (
        <div className={`pipeline-outcome ${isClosed ? "pipeline-outcome--closed" : ""}`}>
          <span className="pipeline-outcome-label">
            {isClosed ? "Cerrado como" : "Cerrar como"}
          </span>
          <div className="pipeline-outcome-choices" role="group" aria-label="Outcome de cierre">
            <button
              type="button"
              className={`pipeline-outcome-btn pipeline-outcome-btn--ganado ${outcome === "ganado" ? "is-active" : ""}`}
              onClick={() => handleClick("cerrado_ganado")}
              disabled={disabled || outcome === "ganado"}
              aria-pressed={outcome === "ganado"}
            >
              <span className="pipeline-outcome-dot" aria-hidden="true" />
              <span>Ganado</span>
            </button>
            <button
              type="button"
              className={`pipeline-outcome-btn pipeline-outcome-btn--perdido ${outcome === "perdido" ? "is-active" : ""}`}
              onClick={() => handleClick("cerrado_perdido")}
              disabled={disabled || outcome === "perdido"}
              aria-pressed={outcome === "perdido"}
            >
              <span className="pipeline-outcome-dot" aria-hidden="true" />
              <span>Perdido</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Canales que cuentan como contacto con el lead, con la misma regla que el backend para avanzar
// a "contactado": WhatsApp (clic desde panel o aviso) y correos enviados con plantilla.
// Quedan fuera email_opened (el equipo leyó el aviso), email_email y el email_dashboard sin
// plantilla (solo abrieron el cliente de correo con mailto, no confirman un envío).
const CONTACT_CHANNEL_MAP = {
  whatsapp:           { key: "whatsapp", label: "WhatsApp", icon: MessageCircle },
  whatsapp_dashboard: { key: "whatsapp", label: "WhatsApp", icon: MessageCircle },
  whatsapp_email:     { key: "whatsapp", label: "WhatsApp", icon: MessageCircle },
  email_dashboard:    { key: "email",    label: "Correo",   icon: Mail },
};

function deriveContactedChannels(touchEvents) {
  const seen = new Map();
  for (const evt of touchEvents || []) {
    const channel = String(evt.channel || "").toLowerCase();
    if (channel === "email_dashboard" && !evt.template) continue;
    const def = CONTACT_CHANNEL_MAP[channel];
    if (def && !seen.has(def.key)) seen.set(def.key, def);
  }
  return Array.from(seen.values());
}

// Los títulos dicen lo que el sistema sabe: un clic en wa.me o mailto abre la app, no confirma
// que el mensaje salió. Solo sendEmail confirma un envío.
function describeTouchEvent(evt) {
  const channel = String(evt?.channel || "").toLowerCase();
  if (channel === "email_opened") {
    return { kind: "notice_read", icon: Mail, tone: "neutral", title: "El equipo abrió el aviso del lead" };
  }
  if (channel === "whatsapp_dashboard") {
    return { kind: "wa_panel", icon: MessageCircle, tone: "whatsapp", title: "WhatsApp abierto desde el panel" };
  }
  if (channel === "whatsapp_email" || channel === "whatsapp") {
    return { kind: "wa_notice", icon: MessageCircle, tone: "whatsapp", title: "WhatsApp abierto desde el aviso" };
  }
  if (channel === "email_dashboard") {
    if (evt.template) {
      const preset = EMAIL_PRESETS[evt.template];
      return { kind: "email_sent", icon: Mail, tone: "email", title: `Correo enviado: ${preset?.label || evt.template}` };
    }
    return { kind: "email_mailto", icon: Mail, tone: "neutral", title: "Correo abierto desde el panel (sin confirmar envío)" };
  }
  if (channel === "email_email") {
    return { kind: "email_notice", icon: Mail, tone: "neutral", title: "Correo abierto desde el aviso (sin confirmar envío)" };
  }
  if (channel === "proposal_email") {
    return { kind: "proposal", icon: Mail, tone: "email", title: "Propuesta enviada" };
  }
  if (channel === "manual" || channel === "dashboard") {
    return { kind: "stage_manual", icon: Edit3, tone: "manual", title: "Etapa actualizada manualmente" };
  }
  if (channel === "nota_interna") {
    return { kind: "note", icon: Save, tone: "manual", title: "Nota interna guardada" };
  }
  return { kind: `other:${channel}`, icon: Activity, tone: "neutral", title: channel || "Evento" };
}
