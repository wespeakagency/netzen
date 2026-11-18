import { useEffect } from "react";
import { useLocation } from "react-router-dom";

// Redirige a una página fuera de la SPA (p. ej. una landing independiente) conservando los
// parámetros de campaña de la URL actual, para que GTM en el destino vea utm_* / gclid / fbclid.
// Con HashRouter pueden venir antes del # (?utm_source=x#/ruta) o dentro de la ruta
// (#/ruta?utm_source=x); se copian ambos, sin pisar los que ya traiga el destino.
export default function ExternalRedirect({ to }) {
  const { search } = useLocation();
  useEffect(() => {
    const target = new URL(to, window.location.href);
    for (const query of [window.location.search, search]) {
      new URLSearchParams(query).forEach((value, key) => {
        if (!target.searchParams.has(key)) target.searchParams.set(key, value);
      });
    }
    window.location.replace(target.toString());
  }, [to, search]);
  return null;
}
