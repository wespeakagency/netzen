import { useEffect } from "react";

// Redirige a una página fuera de la SPA (p. ej. una landing independiente) conservando los
// parámetros de campaña de la URL actual, para que GTM en el destino vea utm_* / gclid / fbclid.
export default function ExternalRedirect({ to }) {
  useEffect(() => {
    const target = new URL(to, window.location.href);
    new URLSearchParams(window.location.search).forEach((value, key) => {
      if (!target.searchParams.has(key)) target.searchParams.set(key, value);
    });
    window.location.replace(target.toString());
  }, [to]);
  return null;
}
