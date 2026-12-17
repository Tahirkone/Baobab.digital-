import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./cyber-theme.css";

type BoundaryState = { failed: boolean; detail: string };
class StartupBoundary extends React.Component<React.PropsWithChildren, BoundaryState> {
  state: BoundaryState = { failed: false, detail: "" };
  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { failed: true, detail: error instanceof Error ? error.message : String(error) };
  }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("CYBER CLIENT render failure:", error, info.componentStack);
  }
  render() {
    if (this.state.failed) {
      return (
        <main style={{ minHeight: "100dvh", display: "grid", placeContent: "center", gap: 14, padding: 24, background: "#f3f7ff", color: "#17243a", fontFamily: "system-ui,sans-serif", textAlign: "center" }}>
          <div style={{ fontSize: 42 }}>⚠️</div>
          <h1 style={{ margin: 0, fontSize: 23 }}>CYBER CLIENT n'a pas pu s'ouvrir</h1>
          <p style={{ margin: 0, lineHeight: 1.6 }}>Une erreur a empêché l'affichage. Rechargez la page. Si le problème continue, communiquez le détail technique ci-dessous.</p>
          <button onClick={() => window.location.reload()} style={{ minHeight: 48, border: 0, borderRadius: 12, padding: "0 20px", background: "#1769e8", color: "white", fontWeight: 700 }}>Recharger CYBER</button>
          <details style={{ maxWidth: 520, margin: "0 auto", textAlign: "left", fontSize: 12 }}>
            <summary>Détail technique</summary>
            <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{this.state.detail}</pre>
          </details>
        </main>
      );
    }
    return this.props.children;
  }
}

const rootElement = document.getElementById("root");
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode><StartupBoundary><App /></StartupBoundary></React.StrictMode>
  );
}

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    let refreshing = false;

    // Quand une nouvelle version prend le contrôle, recharge une seule fois
    // pour afficher immédiatement les nouveaux fichiers dans la PWA.
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" })
      .then((registration) => {
        // Vérifie la version en ligne dès l'ouverture, puis à chaque retour dans l'app.
        const checkForUpdate = () => registration.update().catch((error) => {
          console.warn("CYBER PWA update check failed:", error);
        });
        checkForUpdate();
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") checkForUpdate();
        });
        window.addEventListener("pageshow", checkForUpdate);
      })
      .catch((error) => {
        console.error("Service worker registration failed:", error);
      });
  });
}
