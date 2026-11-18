// El camino B (Empresa establecida) vive en una landing independiente cuando VITE_CAMINO_B_LANDING_URL
// está definida. La ruta del sitio #/soluciones/empresa-establecida lleva ahí sin pintar el sitio:
// - visita directa (anuncio, link guardado): main.jsx redirige antes de montar React;
// - clic en un link interno: App.jsx hace una navegación real, así el navegador conserva la página
//   actual hasta que pinta la landing (sin el header y el footer vacíos de por medio).
import { CAMINO_B_LANDING_URL } from "./env.js";

export const CAMINO_B_PATH = "/soluciones/empresa-establecida";
export const caminoBIsExternal = CAMINO_B_LANDING_URL.length > 0;

// "#/ruta/?utm_source=x" → { path: "/ruta", query: "?utm_source=x" }
function parseHashRoute(hash) {
  const route = hash.replace(/^#/, "") || "/";
  const queryStart = route.indexOf("?");
  const path = queryStart >= 0 ? route.slice(0, queryStart) : route;
  return { path: path.replace(/\/+$/, "") || "/", query: queryStart >= 0 ? route.slice(queryStart) : "" };
}

export const isCaminoBHash = (hash) => caminoBIsExternal && parseHashRoute(hash).path === CAMINO_B_PATH;

// URL de la landing con los parámetros de campaña de la URL actual, para que GTM en el destino vea
// utm_* / gclid / fbclid. Con HashRouter pueden venir antes del # (?utm_source=x#/ruta) o dentro de la
// ruta (#/ruta?utm_source=x); se copian ambos, sin pisar los que ya traiga el destino.
export function caminoBLandingUrl(hash = window.location.hash) {
  const target = new URL(CAMINO_B_LANDING_URL, window.location.href);
  for (const query of [window.location.search, parseHashRoute(hash).query]) {
    new URLSearchParams(query).forEach((value, key) => {
      if (!target.searchParams.has(key)) target.searchParams.set(key, value);
    });
  }
  return target.toString();
}
