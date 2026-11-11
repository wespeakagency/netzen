// Links de WhatsApp con mensaje precargado según la sección del sitio.
// El mensaje se decide por núcleo (Plataforma, Academy, Consulting) y no por subpágina:
// cubre la intención del visitante sin multiplicar textos que el cliente tenga que mantener.
import { WHATSAPP_URL } from "./env.js";

const buildMessage = (topic) =>
  `¡Hola! Vengo de su página web y me interesa recibir información sobre ${topic}. ¿Me podrían ayudar, por favor?`;

const SECTION_MESSAGES = [
  { prefix: "/plataforma", message: buildMessage("su software") },
  { prefix: "/academy", message: buildMessage("la formación de Academy") },
  { prefix: "/consulting", message: buildMessage("su consultoría") }
];

// Mensaje "General" aprobado por el cliente, para páginas sin núcleo (home, contacto, recursos...).
export const WHATSAPP_GENERIC_MESSAGE =
  "¡Hola! Vengo de su página web y me interesa recibir información sobre: [software / formación (Academy) / consultoría]. ¿Me podrían ayudar, por favor?";

const matchesSection = (pathname, prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`);

export const getWhatsappMessage = (pathname = "") =>
  SECTION_MESSAGES.find(({ prefix }) => matchesSection(pathname, prefix))?.message ?? WHATSAPP_GENERIC_MESSAGE;

export const getWhatsappUrl = (pathname = "") => {
  if (!WHATSAPP_URL) return "";
  // encodeURIComponent (no URLSearchParams) para que los espacios queden como %20 y no como "+".
  const [base] = WHATSAPP_URL.split("?");
  return `${base}?text=${encodeURIComponent(getWhatsappMessage(pathname))}`;
};
