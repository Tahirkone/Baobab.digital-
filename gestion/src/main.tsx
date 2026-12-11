import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./style.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    let refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });
    navigator.serviceWorker.register("/sw.js").then((registration) => {
      const update = () => registration.update().catch(() => undefined);
      const updateWhenVisible = () => { if (document.visibilityState === "visible") update(); };
      document.addEventListener("visibilitychange", updateWhenVisible);
      window.addEventListener("focus", update);
      window.addEventListener("pageshow", update);
      window.setInterval(update, 60 * 1000);
    }).catch((error) => {
      console.error("Service worker registration failed:", error);
    });
  });
}
