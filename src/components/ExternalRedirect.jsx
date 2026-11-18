import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { caminoBLandingUrl } from "../lib/caminoB.js";

// Respaldo para llegar a la ruta del camino B por navegación programática o historial: main.jsx y el
// clic de App.jsx cubren los casos comunes antes de que se renderice esto. Sin header ni footer.
export default function ExternalRedirect() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    window.location.replace(caminoBLandingUrl(`#${pathname}${search}`));
  }, [pathname, search]);
  return null;
}
