import React from "react";
import ReactDOM from "react-dom/client";
import { HashRouter } from "react-router-dom";
import App from "./App.jsx";
import { initAttribution } from "./lib/attribution.js";
import { caminoBLandingUrl, isCaminoBHash } from "./lib/caminoB.js";
import "./styles.css";

// Visita directa a la ruta del camino B: se va a la landing sin montar (ni pintar) el sitio.
if (isCaminoBHash(window.location.hash)) {
  window.location.replace(caminoBLandingUrl());
} else {
  initAttribution();

  ReactDOM.createRoot(document.getElementById("root")).render(
    <React.StrictMode>
      <HashRouter>
        <App />
      </HashRouter>
    </React.StrictMode>
  );
}
