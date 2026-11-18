// Links de WhatsApp con mensaje precargado. Un solo mensaje "General" aprobado por el cliente para todo
// el sitio: el visitante elige el tema dentro del texto. La landing del camino B maneja el suyo aparte.
import { WHATSAPP_URL } from "./env.js";

export const WHATSAPP_GENERIC_MESSAGE =
  "¡Hola! Vengo de su página web y me interesa recibir información sobre: [software / formación–Academy / consultoría]. ¿Me podrían ayudar, por favor?";

export const getWhatsappUrl = () => {
  if (!WHATSAPP_URL) return "";
  // encodeURIComponent (no URLSearchParams) para que los espacios queden como %20 y no como "+".
  const [base] = WHATSAPP_URL.split("?");
  return `${base}?text=${encodeURIComponent(WHATSAPP_GENERIC_MESSAGE)}`;
};
