import React, { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Capacitor } from "@capacitor/core";
import { APP_VERSION } from "./version";
const LazyQRCode = lazy(() => import("qrcode.react").then((m) => ({ default: m.QRCodeSVG })));
const LazyDocumentTools = lazy(() => import("./DocumentTools"));
const LazyCVBuilder = lazy(() => import("./CVBuilder"));
const LazyPersonalLibrary = lazy(() => import("./PersonalLibrary"));
import "./styles.css";
import "./nexo-polish.css";
import FreemiumPlans from "./FreemiumPlans";
import { DocumentToolShortcutIcon } from "./DocumentTools";
import { sb, signIn, signUp, me as loadMe, savePushToken, removePushToken, hasWebPushSubscription, registerWebPush, unregisterWebPush, getSettings, downloadUrl, checkFile, SUPABASE_URL, SUPABASE_ANON_KEY } from "./supabase";
import { useCyber, act, hashPin, verifyPin, applyBrand, brand, type Status, type Pay, type Order, type Profile, type Store, type Service, type AssistantMessage, type SupportMessage } from "./store";

/* ============================================================================
   NEXO : App.tsx (fichier unique) : Nexo Client + Nexo Gestion
   1. Composants communs  2. Fil d'actualités et paramètres Client
   3. Nexo Gestion       4. Connexion, PIN, Nexo Client, application
   ========================================================================== */

/* ================= 1. COMPOSANTS COMMUNS ================= */
const LABEL: Record<Status, string> = {
  nouvelle_demande: "Nouvelle demande", en_cours: "En cours", terminee: "Terminée", annulee: "Annulée",
};
const PAYLABEL: Record<Pay, string> = {
  aucun: "Aucun paiement", non_confirme: "En attente", confirme: "Paiement confirmé", refuse: "Paiement refusé",
};
const fcfa = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " FCFA";
const servicePriceLabel = (service: Service) => service.name.trim().toLocaleLowerCase("fr") === "reliure" ? "À partir de " + fcfa(service.price) : service.pricingType === "per_page" ? fcfa(service.price) + " / page" : fcfa(service.price);
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const configured = !!import.meta.env.VITE_SUPABASE_URL;
const whatsappHref = (phone: string, message: string) => {
  const digits = (phone || "").replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : "";
};
const SERVICE_CATEGORIES = [
  { value: "secretariat_documents", label: "Secrétariat et documents" },
  { value: "graphic_communication", label: "Graphisme et communication" },
  { value: "printing_reprography", label: "Impression et reprographie" },
  { value: "it_assistance", label: "Assistance informatique" },
  { value: "materiel_informatique", label: "Matériels informatiques" },
] as const;
const serviceCategoryLabel = (value?: string) => SERVICE_CATEGORIES.find((item) => item.value === value)?.label || "Autres services";
const normalizeSearchText = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const androidApkUrl = (import.meta.env.VITE_ANDROID_APK_URL as string | undefined) || "";

/* Choisir un fichier sur le téléphone, le valider (10 Mo, formats listés), puis l'envoyer */
const pick = (cb: (f: File) => Promise<unknown> | void, toast: (t: string) => void, ok = "Fichier envoyé", accept = "*/*") => {
  const i = document.createElement("input");
  i.type = "file"; i.accept = accept;
  i.onchange = async () => {
    const f = i.files?.[0]; if (!f) return;
    try { checkFile(f); await cb(f); toast(ok); } catch (e: any) { toast(e.message || "Erreur"); }
  };
  i.click();
};
const openFile = async (path: string, bucket = "order-files") => {
  // Ouvrir la fenêtre pendant le clic utilisateur pour éviter le blocage des pop-ups sur Safari/iPhone.
  const tab = window.open("about:blank", "_blank");
  try {
    const url = await downloadUrl(path, bucket);
    if (!url) throw new Error("Lien du fichier indisponible.");
    if (tab) tab.location.assign(url);
    else window.location.assign(url);
  } catch (error) {
    tab?.close();
    throw error;
  }
};
const downloadOrderDocument = async (path: string, name: string) => {
  const url = await downloadUrl(path);
  const link = document.createElement("a");
  link.href = url; link.download = name || "document-cyber"; link.rel = "noopener";
  document.body.appendChild(link); link.click(); link.remove();
};
const downloadReceipt = async (orderId: string) => {
  const { data: { session }, error: sessionError } = await sb.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session?.access_token) throw new Error("Connexion requise. Reconnectez-vous puis réessayez.");
  const response = await fetch(SUPABASE_URL + "/functions/v1/receipt-pdf", {
    method: "POST",
    headers: { Authorization: "Bearer " + session.access_token, apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ order_id: orderId }),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.error || "Impossible de générer le reçu PDF.");
  }
  const blob = await response.blob();
  if (!blob.size || (blob.type && !blob.type.includes("pdf"))) throw new Error("Le serveur n'a pas renvoyé un reçu PDF valide.");
  const url = URL.createObjectURL(blob);
  const isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (isAppleMobile) {
    const tab = window.open(url, "_blank");
    if (!tab) window.location.assign(url);
    window.setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
    return;
  }
  const link = document.createElement("a");
  link.href = url; link.download = "recu-cyber-" + orderId.slice(0, 8) + ".pdf"; link.rel = "noopener";
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2 * 60 * 1000);
};
const downloadProduct = async (orderId: string, serviceId: number, name: string) => {
  const { data, error } = await sb.functions.invoke("product-download", { body: { order_id: orderId, service_id: serviceId } });
  if (error) throw error;
  const blob = data instanceof Blob ? data : new Blob([data], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = name.replace(/[^a-zA-Z0-9._ -]/g, "_"); link.click();
  URL.revokeObjectURL(url);
};
const AttachmentCard = ({ name, onOpen, label = "Document joint" }: { name: string; onOpen: () => void; label?: string }) => {
  const ext = (name.split(".").pop() || "FILE").toUpperCase().slice(0, 5);
  const type = /pdf/i.test(ext) ? "PDF" : /doc|docx|odt/i.test(ext) ? "WORD" : /xls|xlsx|csv/i.test(ext) ? "EXCEL" : /png|jpe?g|webp|gif/i.test(ext) ? "IMAGE" : "FILE";
  const icon = type === "PDF" ? "pdf" : type === "WORD" ? "word" : type === "EXCEL" ? "excel" : type === "IMAGE" ? "image" : "file";
  return <button type="button" className={"wa-file-card wa-file-" + icon} onClick={onOpen} aria-label={"Ouvrir " + name}>
    <span className="wa-file-icon" aria-hidden="true">
      {icon === "pdf" ? <svg viewBox="0 0 32 36"><path d="M7 2h12l7 7v25H7z" /><path d="M19 2v8h7" /><path d="M9 23h16" /><text x="16" y="20" textAnchor="middle">PDF</text></svg>
        : icon === "word" ? <svg viewBox="0 0 32 36"><path d="M7 2h12l7 7v25H7z" /><path d="M19 2v8h7" /><text x="16" y="25" textAnchor="middle">W</text></svg>
        : icon === "excel" ? <svg viewBox="0 0 32 36"><path d="M7 2h12l7 7v25H7z" /><path d="M19 2v8h7" /><text x="16" y="25" textAnchor="middle">X</text></svg>
        : icon === "image" ? <svg viewBox="0 0 32 36"><rect x="4" y="5" width="24" height="26" rx="3" /><circle cx="12" cy="13" r="3" /><path d="m6 27 8-8 5 5 4-4 4 5" /></svg>
        : <svg viewBox="0 0 32 36"><path d="M7 2h12l7 7v25H7z" /><path d="M19 2v8h7" /><path d="M11 19h10M11 24h10" /></svg>}
    </span>
    <span className="wa-file-info"><b>{name || "Fichier joint"}</b><small>{label} · {type}</small></span>
    <span className="wa-file-open" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6" /></svg></span>
  </button>;
};

const ManagedClientIcon = ({ src, children, className = "" }: { src?: string; children: ReactNode; className?: string }) => (
  src ? <img className={"managed-client-icon " + className} src={src} alt="" loading="lazy" decoding="async" /> : <>{children}</>
);

const ServiceIcon = ({ value }: { value?: string }) => {
  const raw = (value || "📄").trim();
  const isImage = /^(https?:\/\/|data:image\/)/i.test(raw);
  const isShortSymbol = raw.length <= 4 && !/^[a-z0-9\s]+$/i.test(raw);
  return <div className="ico service-icon">{isImage
    ? <img src={raw} alt="" loading="lazy" decoding="async" />
    : isShortSymbol ? raw : "📄"}</div>;
};

const TechIcon = ({ name }: { name: string }) => {
  const paths: Record<string, ReactNode> = {
    spark: <><path d="m12 2 1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2Z"/><path d="m19 15 .9 3.1L23 19l-3.1.9L19 23l-.9-3.1L15 19l3.1-.9L19 15Z"/></>,
    social: <><path d="M20.5 11.5a7.5 7.5 0 0 1-11.2 6.6L4 20l1.9-4.3A7.5 7.5 0 1 1 20.5 11.5Z"/><path d="M9 10.5c1.5 2 3 3 5.5 3.5"/></>,
    video: <><rect x="3" y="6" width="13" height="12" rx="3"/><path d="m16 10 5-3v10l-5-3"/><path d="m8 10 4 2-4 2z"/></>,
    star: <><path d="m12 2 3 6.2 6.8 1-4.9 4.8 1.2 6.8-6.1-3.2-6.1 3.2 1.2-6.8-4.9-4.8 6.8-1L12 2Z"/></>,
    print: <><path d="M6 9V3h12v6"/><rect x="4" y="9" width="16" height="9" rx="2"/><path d="M7 15h10v6H7zM17 12h.01"/></>,
    doc: <><path d="M6 2h8l5 5v15H6z"/><path d="M14 2v6h5M9 13h7M9 17h7"/></>,
    instagram: <><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.5 6.5h.01"/></>,
    plus: <><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></>,
    laptop: <><rect x="4" y="4" width="16" height="12" rx="1.5"/><path d="M2 20h20l-2-4H4z"/></>,
    messages: <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.8-3A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8 10h8M8 14h5"/></>,
    catalog: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 4v16M3 10h18"/></>,
    account: <><circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2Z"/></>,
    printer: <><path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="9" rx="2"/><path d="M6 15h12v6H6zM17 12h.01"/></>,
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name] || paths.spark}</svg>;
};
const TechTemplateArt = ({ name }: { name: string }) => {
  if (name === "doc") return <svg viewBox="0 0 120 90" aria-hidden="true"><rect x="24" y="7" width="56" height="74" rx="6" fill="#fff" stroke="#b9c9e8" strokeWidth="2"/><rect x="34" y="18" width="35" height="6" rx="2" fill="#1554e8"/><rect x="34" y="31" width="36" height="3" rx="1.5" fill="#aab8d5"/><rect x="34" y="39" width="30" height="3" rx="1.5" fill="#aab8d5"/><rect x="34" y="47" width="35" height="3" rx="1.5" fill="#aab8d5"/><rect x="34" y="55" width="23" height="3" rx="1.5" fill="#aab8d5"/><rect x="72" y="47" width="34" height="29" rx="5" fill="#dce9ff" stroke="#9db9f5"/><path d="M78 68l8-9 6 6 5-5 5 8" fill="none" stroke="#1554e8" strokeWidth="2"/></svg>;
  if (name === "letter") return <svg viewBox="0 0 120 90" aria-hidden="true"><rect x="22" y="10" width="76" height="70" rx="7" fill="#fff" stroke="#c6cfe3" strokeWidth="2"/><path d="M34 28h50M34 38h42M34 48h50M34 58h32" stroke="#aab8d5" strokeWidth="3" strokeLinecap="round"/><path d="m69 67 8-8 9 9" fill="none" stroke="#1554e8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/><path d="M73 63v12" stroke="#1554e8" strokeWidth="3" strokeLinecap="round"/></svg>;
  if (name === "typing") return <svg viewBox="0 0 120 90" aria-hidden="true"><rect x="12" y="18" width="96" height="55" rx="8" fill="#fff" stroke="#c6cfe3" strokeWidth="2"/><g fill="#dce6fb" stroke="#aab8d5"><rect x="22" y="28" width="12" height="9" rx="2"/><rect x="38" y="28" width="12" height="9" rx="2"/><rect x="54" y="28" width="12" height="9" rx="2"/><rect x="70" y="28" width="12" height="9" rx="2"/><rect x="86" y="28" width="12" height="9" rx="2"/><rect x="22" y="42" width="12" height="9" rx="2"/><rect x="38" y="42" width="12" height="9" rx="2"/><rect x="54" y="42" width="12" height="9" rx="2"/><rect x="70" y="42" width="12" height="9" rx="2"/><rect x="86" y="42" width="12" height="9" rx="2"/><rect x="38" y="56" width="44" height="8" rx="3"/></g></svg>;
  if (name === "print") return <svg viewBox="0 0 120 90" aria-hidden="true"><rect x="34" y="7" width="52" height="25" rx="4" fill="#fff" stroke="#c6cfe3" strokeWidth="2"/><rect x="23" y="31" width="74" height="38" rx="8" fill="#dce6fb" stroke="#aab8d5" strokeWidth="2"/><rect x="37" y="52" width="46" height="29" rx="3" fill="#fff" stroke="#aab8d5" strokeWidth="2"/><path d="M45 61h30M45 68h30" stroke="#1554e8" strokeWidth="2.5" strokeLinecap="round"/><circle cx="84" cy="42" r="3" fill="#1554e8"/></svg>;
  return <svg viewBox="0 0 120 90" aria-hidden="true"><rect x="35" y="13" width="50" height="64" rx="12" fill="#fff" stroke="#c6d2ee" strokeWidth="2"/><path d="M60 32v26M47 45h26" stroke="#1554e8" strokeWidth="5" strokeLinecap="round"/></svg>;
};
const Photo = ({ url, h }: { url: string | null; h?: number }) => (
  <div className="photo" style={{ ...(h ? { height: h } : {}), ...(url ? { backgroundImage: `url(${url})`, backgroundSize: "cover", backgroundPosition: "center", fontSize: 0 } : {}) }}>👩🏾‍💼</div>
);

/* ================= Composants communs (style.css) ================= */
const Logo = ({ url, size = 52 }: { url?: string | null; size?: number }) => (
  <div className="nexo-logo-mark" role="img" aria-label="Logo officiel NEXO" style={{ width: size, height: size, backgroundImage: `url("${url || "/nexo-icon.svg"}")` }} />
);
const Header = ({ sub, right, centered = false }: { sub: string; right?: ReactNode; centered?: boolean }) => (
  <div className={`header ${centered ? "header-centered" : ""}`}>
    <Logo url="/nexo-icon.svg" />
    <div className="header-brand"><div className="brand">{brand.name}</div><div className="muted small">{sub}</div></div>
    <div className="icons">{right}</div>
  </div>
);
const Steps = () => (
  <div className="steps">
    <div className="step"><b>Choisissez</b>une prestation</div><div className="step"><b>Envoyez</b>vos informations</div>
    <div className="step"><b>Échangez</b>avec l'équipe</div><div className="step"><b>Récupérez</b>votre document</div>
  </div>
);
const Badge = ({ k }: { k: Status | Pay }) => (
  <span className={`badge ${k}`}>{k in LABEL ? LABEL[k as Status] : PAYLABEL[k as Pay]}</span>
);
const ClientOrderBadge = ({ order }: { order: Order }) => order.status === "annulee"
  ? <Badge k="annulee" />
  : order.pay === "confirme"
    ? <span className="badge confirme">Payée · {order.hasDeliverable ? "Terminée" : "En cours"}</span>
    : <Badge k={order.status} />;
const TabIcon = ({ label }: { label: string }) => {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const key = label.toLowerCase();
  if (key.includes("notification")) return <svg viewBox="0 0 24 24" aria-hidden="true" {...common}><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>;
  if (key.includes("panier")) return <svg viewBox="0 0 24 24" aria-hidden="true" {...common}><path d="M3 4h2l2.2 11.2a2 2 0 0 0 2 1.6h8.5a2 2 0 0 0 1.9-1.5L21 8H6"/><circle cx="10" cy="20" r="1"/><circle cx="18" cy="20" r="1"/></svg>;
  if (key.includes("catégorie")) return <svg viewBox="0 0 24 24" aria-hidden="true" {...common}><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>;
  if (key.includes("accueil") || key.includes("tableau")) return <svg viewBox="0 0 24 24" aria-hidden="true" {...common}><path d="m3 10 9-7 9 7"/><path d="M5 9v12h14V9M9 21v-7h6v7"/></svg>;
  if (key.includes("commande")) return <svg viewBox="0 0 24 24" aria-hidden="true" {...common}><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>;
  if (key.includes("message")) return <svg viewBox="0 0 24 24" aria-hidden="true" {...common}><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.8-3A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8 11h8M8 14h5"/></svg>;
  if (key.includes("service")) return <svg viewBox="0 0 24 24" aria-hidden="true" {...common}><rect x="3" y="6" width="18" height="14" rx="2"/><path d="M8 6V4h8v2M3 11h18M10 11v2h4v-2"/></svg>;
  if (key.includes("vitrine")) return <svg viewBox="0 0 24 24" aria-hidden="true" {...common}><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m21 15-5-5L5 20"/></svg>;
  if (key.includes("finance")) return <svg viewBox="0 0 24 24" aria-hidden="true" {...common}><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/></svg>;
  if (key.includes("plus")) return <svg viewBox="0 0 24 24" aria-hidden="true" {...common}><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true" {...common}><circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2Z"/></svg>;
};
const TabBar = ({ tabs, on, set }: { tabs: [string, string][]; on: number; set: (i: number) => void }) => (
  <nav className="tabbar">
    {tabs.map(([, lb], i) => (
      <button key={lb} className={`tab ${on === i ? "on" : ""}`} onClick={() => set(i)} aria-current={on === i ? "page" : undefined}>
        <TabIcon label={lb} /><span>{lb}</span>
      </button>
    ))}
  </nav>
);
const Field = ({ label, children, required = false }: { label: string; children: ReactNode; required?: boolean }) => (
  <div className="field"><label>{label}{required && <span className="required-star" aria-hidden="true"> *</span>}</label>{children}</div>
);
const Switch = ({ on, set }: { on: boolean; set: (v: boolean) => void }) => (
  <button className={`switch ${on ? "on" : ""}`} onClick={() => set(!on)} aria-pressed={on} />
);
const Empty = ({ text }: { text: string }) => <div className="empty"><span>📭</span>{text}</div>;
const Sheet = ({ title, close, children }: { title: string; close: () => void; children: ReactNode }) => (
  <div className="scrim" onClick={close}>
    <div className="sheet" onClick={(e) => e.stopPropagation()}>
      <div className="handle" /><h2>{title}</h2>{children}
    </div>
  </div>
);
const Offline = ({ retry }: { retry: () => void }) => (
  <div className="offline">
    <div className="circle">📡</div><h1>Impossible de charger les données</h1>
    <p>NEXO n'arrive pas à joindre son service de données. Cela ne signifie pas forcément que votre téléphone est hors ligne.</p>
    <button className="btn" onClick={retry}>Réessayer</button>
  </div>
);

/* ================= 2. ACTUALITÉS ET PARAMÈTRES (CLIENT) ================= */
/* C07 : fil d'actualités (recherche, filtres Tout / Offres / Services / Infos, j'aime) */
function NewsFeed({ s, user, toast, reload }: { s: Store; user: Profile; toast: (t: string) => void; reload: () => void }) {
  const [cat, setCat] = useState("tout");
  const [q, setQ] = useState("");
  const list = s.news.filter((n) => n.status === "publiee" && (cat === "tout" || n.cat === cat) && `${n.t} ${n.b}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="screen">
      <h1>Fil d'actualités</h1>
      <div className="row"><div className="field grow"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher…" /></div><span className="icon-btn" style={{ display: "grid", placeItems: "center" }}>⚙</span></div>
      <div className="chips">{[["tout", "Tout"], ["offres", "Offres"], ["services", "Services"], ["infos", "Infos"]].map(([k, l]) =>
        <button key={k} className={`chip ${cat === k ? "on" : ""}`} onClick={() => setCat(k)}>{l}</button>)}</div>
      {list.length === 0 && <Empty text="Aucune actualité" />}
      {list.map((n) => (
        <div key={n.id} className="card">
          <div className="row"><Logo url={brand.logo} size={40} /><div><b>{brand.name}</b></div></div>
          {n.img ? <img className="post-img news-poster" src={n.img} alt={"Affiche : " + n.t} loading="lazy" decoding="async" /> : <div className="news-poster news-poster-empty"><span>NEXO</span><b>{n.t}</b></div>}
          <h2>{n.t}</h2><p>{n.b}</p>
          <div className="row"><button className="chip" onClick={() => act.like(n.id, user.id, n.liked).then(reload)}>{n.liked ? "♥" : "♡"} {n.likes}</button><span className="muted small">💬 0</span></div>
        </div>))}
    </div>
  );
}

/* Bandeau horizontal des actualités : défilement fini, puis retour à la première actualité. */
function HomeNewsCarousel({ news }: { news: Store["news"] }) {
  const track = useRef<HTMLDivElement>(null);
  const [selectedNews, setSelectedNews] = useState<Store["news"][number] | null>(null);
  const [manualPause, setManualPause] = useState(false);
  const resumeTimer = useRef<number | null>(null);
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const publishedNews = news.filter((item) => item.status === "publiee");

  const pauseForManualControl = () => {
    if (resumeTimer.current !== null) window.clearTimeout(resumeTimer.current);
    setManualPause(true);
  };
  const resumeAfterManualControl = () => {
    if (resumeTimer.current !== null) window.clearTimeout(resumeTimer.current);
    // Laisser le temps de terminer le geste et de lire la carte choisie.
    resumeTimer.current = window.setTimeout(() => {
      setManualPause(false);
      dragged.current = false;
      dragStart.current = null;
      resumeTimer.current = null;
    }, 5000);
  };

  useEffect(() => {
    if (publishedNews.length < 2 || selectedNews || manualPause) return;
    const timer = window.setInterval(() => {
      const el = track.current;
      if (!el) return;
      const maxScroll = el.scrollWidth - el.clientWidth;
      // À la dernière actualité, revenir au début au lieu de dupliquer les cartes à l'infini.
      if (el.scrollLeft >= maxScroll - 12) {
        el.scrollTo({ left: 0, behavior: "smooth" });
      } else {
        el.scrollBy({ left: el.clientWidth + 12, behavior: "smooth" });
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [publishedNews.length, selectedNews, manualPause]);

  useEffect(() => () => {
    if (resumeTimer.current !== null) window.clearTimeout(resumeTimer.current);
  }, []);

  const closePoster = () => {
    if (window.history.state?.cyberNewsPoster) window.history.back();
    else setSelectedNews(null);
  };
  useEffect(() => {
    if (!selectedNews) return;
    window.history.pushState({ ...window.history.state, cyberNewsPoster: true }, "", window.location.href);
    const onPopState = () => setSelectedNews(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePoster();
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [selectedNews]);

  return <>
    <div className="home-news-carousel" ref={track}
      onPointerDown={(event) => {
        pauseForManualControl();
        dragStart.current = { x: event.clientX, y: event.clientY };
        dragged.current = false;
        try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* capture non disponible */ }
      }}
      onPointerMove={(event) => {
        if (!dragStart.current) return;
        if (Math.abs(event.clientX - dragStart.current.x) > 8 || Math.abs(event.clientY - dragStart.current.y) > 8) dragged.current = true;
      }}
      onPointerUp={resumeAfterManualControl}
      onPointerCancel={resumeAfterManualControl}
      onWheel={() => { pauseForManualControl(); resumeAfterManualControl(); }}
      aria-label="Actualités à faire défiler vers la gauche ou la droite">
      {publishedNews.length === 0 ? <div className="home-news-empty">Aucune actualité pour le moment</div> :
        publishedNews.map((n) => <button type="button" className="home-news-slide" key={n.id} onClick={(event) => {
          if (dragged.current) { event.preventDefault(); event.stopPropagation(); return; }
          setSelectedNews(n);
        }} aria-label={`Ouvrir l’affiche : ${n.t}`}>
          {n.img ? <img className="home-news-banner-image" src={n.img} alt="" loading="lazy" decoding="async" /> : <div className="home-news-banner-mark">NEXO</div>}
          <div className="home-news-banner-copy"><div className="home-news-banner-meta">ACTUALITÉ</div><h3>{n.t}</h3><p>{n.b}</p><span className="home-news-open-hint">Toucher pour voir l’affiche complète ↗</span></div>
        </button>)}
    </div>
    {selectedNews && <div className="news-poster-overlay" role="presentation" onClick={closePoster}>
      <section className="news-poster-dialog" role="dialog" aria-modal="true" aria-label={selectedNews.t} onClick={(event) => event.stopPropagation()}>
        <div className="news-poster-dialog-head"><div><b>{selectedNews.t}</b></div><button type="button" className="news-poster-close" onClick={closePoster} aria-label="Retour">← Retour</button></div>
        {selectedNews.img
          ? <img className="news-poster-full" src={selectedNews.img} alt={`Affiche complète : ${selectedNews.t}`} decoding="async" />
          : <div className="news-poster-full news-poster-full-empty"><b>NEXO</b><h2>{selectedNews.t}</h2></div>}
        {selectedNews.b && <p className="news-poster-description">{selectedNews.b}</p>}
      </section>
    </div>}
  </>;
}

/* C08 : paramètres et sous-écrans */
function ClientSettings({ s, user, me, ini, toast, reload }: { s: Store; user: Profile; me: string; ini: string; toast: (t: string) => void; reload: () => void }) {
  const [sub, setSub] = useState<string | null>(null);
  const [edit, setEdit] = useState(false);
  const [av, setAv] = useState<File | null>(null);
  const [pf, setPf] = useState({ last: user.last_name ?? "", first: user.first_name ?? "", birth: user.birth_date ?? "", sex: user.sex ?? "", idDoc: user.id_document ?? "", email: user.email ?? "" });
  const [pw, setPw] = useState({ a: "", b: "" });
  const [eye, setEye] = useState(false);
  const [pin, setPin] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [pinEnabled, setPinEnabled] = useState(() => !!localStorage.getItem("cyber_pin_" + user.id));
  const [wall, setWall] = useState(localStorage.getItem("cyber_wall") || "#F4F7FC");
  const [pushStatus, setPushStatus] = useState<"idle" | "loading" | "registered" | "denied" | "error" | "unsupported">("idle");
  const [pushEnabled, setPushEnabled] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(() => localStorage.getItem("cyber_notifications_sound_" + user.id) !== "false");
  const [loyaltyInfo,setLoyaltyInfo]=useState<{enabled:boolean;balance:number;rewards:{id:string;title:string;description:string|null;points_cost:number}[];entries:{id:string;entry_type:string;points_delta:number;note:string|null;created_at:string}[];requests:{reward_id:string;status:string}[]}>({enabled:false,balance:0,rewards:[],entries:[],requests:[]});
  const [loyaltyLoading,setLoyaltyLoading]=useState(false);
  const [referralInfo,setReferralInfo]=useState<{code:string;total_referrals:number;rewarded_referrals:number;points_earned:number}|null>(null);
  const [referralLoading,setReferralLoading]=useState(false);
  useEffect(()=>{if(sub!=="Mes points et récompenses")return;let alive=true;setLoyaltyLoading(true);void (async()=>{const [cfg,balance,rewards,entries,requests]=await Promise.all([sb.from("cyber_loyalty_settings").select("enabled").eq("singleton",true).maybeSingle(),sb.from("cyber_loyalty_balances").select("points_balance").eq("client_id",user.id).maybeSingle(),sb.from("cyber_loyalty_rewards").select("id,title,description,points_cost").eq("active",true).order("points_cost"),sb.from("cyber_loyalty_ledger").select("id,entry_type,points_delta,note,created_at").eq("client_id",user.id).order("created_at",{ascending:false}).limit(30),sb.from("cyber_loyalty_redemption_requests").select("reward_id,status").eq("client_id",user.id).eq("status","pending")]);if(!alive)return;const err=cfg.error||balance.error||rewards.error||entries.error||requests.error;if(err)toast(err.message);setLoyaltyInfo({enabled:!!cfg.data?.enabled,balance:Number(balance.data?.points_balance||0),rewards:rewards.data||[],entries:entries.data||[],requests:requests.data||[]});setLoyaltyLoading(false);})();return()=>{alive=false;};},[sub,user.id]);
  useEffect(()=>{if(sub!=="Mon parrainage")return;let alive=true;setReferralLoading(true);void sb.rpc("get_my_cyber_referral_summary").then(({data,error})=>{if(!alive)return;if(error)toast(error.message||"Impossible de charger votre parrainage.");setReferralInfo(data||null);setReferralLoading(false);});return()=>{alive=false;};},[sub,user.id]);

  useEffect(() => {
    let active = true;
    if (Capacitor.isNativePlatform()) {
      setPushStatus(import.meta.env.VITE_FCM_ENABLED === "true" ? "idle" : "unsupported");
      return () => { active = false; };
    }
    hasWebPushSubscription(user.id, "client").then((enabled) => {
      if (!active) return;
      setPushEnabled(enabled);
      setPushStatus(enabled ? "registered" : "idle");
    }).catch(() => {
      if (active) setPushStatus("idle");
    });
    return () => { active = false; };
  }, [user.id]);

  const enablePush = async () => {
    setPushStatus("loading");
    try {
      if (Capacitor.isNativePlatform()) {
        if (import.meta.env.VITE_FCM_ENABLED !== "true") {
          setPushStatus("unsupported");
          throw new Error("Les notifications de l’APK Android attendent encore la configuration Firebase sécurisée. Les notifications PWA peuvent être activées sur un navigateur compatible.");
        }
        const { PushNotifications } = await import("@capacitor/push-notifications");
        const permission = await PushNotifications.requestPermissions();
        if (permission.receive !== "granted") {
          setPushStatus("denied");
          return;
        }
        await PushNotifications.addListener("registration", async (token) => {
          try {
            await savePushToken(token.value, user.id);
            localStorage.setItem("cyber_push_token_" + user.id, token.value);
            setPushEnabled(true);
            setPushStatus("registered");
            toast("Notifications Android activées.");
          } catch {
            setPushStatus("error");
            toast("Impossible d’enregistrer cet appareil auprès du service de notifications.");
          }
        });
        await PushNotifications.addListener("registrationError", () => {
          setPushStatus("error");
          toast("L’enregistrement des notifications Android a échoué.");
        });
        await PushNotifications.register();
        return;
      }
      await registerWebPush(user.id, "client");
      setPushEnabled(true);
      setPushStatus("registered");
      toast("Notifications NEXO activées sur cet appareil.");
    } catch (error: any) {
      if (error?.message?.includes("Autorisation refusée")) setPushStatus("denied");
      else if (error?.message?.includes("attendent encore")) setPushStatus("unsupported");
      else setPushStatus("error");
      toast(error?.message || "Impossible d’activer les notifications.");
    }
  };

  const disablePush = async () => {
    setPushStatus("loading");
    try {
      if (Capacitor.isNativePlatform()) {
        const { PushNotifications } = await import("@capacitor/push-notifications");
        await PushNotifications.unregister();
        const token = localStorage.getItem("cyber_push_token_" + user.id);
        if (token) await removePushToken(token, user.id);
        localStorage.removeItem("cyber_push_token_" + user.id);
      } else {
        await unregisterWebPush(user.id, "client");
      }
      setPushEnabled(false);
      setPushStatus("idle");
      window.dispatchEvent(new CustomEvent("cyber-push-state-change", { detail: { enabled: false } }));
      toast("Notifications push désactivées sur cet appareil.");
    } catch (error: any) {
      setPushStatus("error");
      toast(error?.message || "Impossible de désactiver les notifications.");
    }
  };
  const [updateStatus, setUpdateStatus] = useState<"idle" | "checking" | "current" | "available" | "error">("idle");
  const [latestVersion, setLatestVersion] = useState(APP_VERSION);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const checkForUpdate = async () => {
    setUpdateStatus("checking");
    try {
      // Une APK Capacitor utilise capacitor://localhost : elle doit vérifier la version publiée sur le site CLIENT, pas son fichier local embarqué.
      const versionUrl = Capacitor.isNativePlatform()
        ? "https://cyber-client-live.konetahir10.workers.dev/version.json"
        : "/version.json";
      const response = await fetch(versionUrl + "?check=" + Date.now(), { cache: "no-store" });
      if (!response.ok) throw new Error("Impossible de vérifier la version.");
      const info = await response.json() as { version?: string };
      if (!info.version) throw new Error("Version distante invalide.");
      setLatestVersion(info.version);
      const available = info.version !== APP_VERSION;
      setUpdateAvailable(available);
      setUpdateStatus(available ? "available" : "current");
      const registration = await navigator.serviceWorker?.getRegistration();
      await registration?.update();
    } catch {
      setUpdateStatus("error");
    }
  };
  useEffect(() => {
    void checkForUpdate();
    const timer = window.setInterval(() => void checkForUpdate(), 30 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);
  const guard = (fn: () => Promise<unknown>, ok: string) => async () => { try { await fn(); toast(ok); reload(); } catch (e: any) { toast(e.message || "Erreur"); } };

  const groups: [string, string[]][] = [
    ["Compte", ["Photo de profil", "Informations personnelles", "Changer mon mot de passe"]],
    ["Sécurité", ["Code PIN"]],
    ["Préférences", ["Notifications"]],
    ["À propos", ["Mise à jour de l'application"]],
  ];

  if (sub) {
    let content;
    if (sub === "Photo de profil") content = <>
      <div className="big-avatar" style={user.avatar_url ? { backgroundImage: `url(${user.avatar_url})` } : undefined}>{user.avatar_url ? "" : ini}</div>
      <button className="btn second" onClick={() => pick(async (x) => setAv(x), toast, "Photo choisie", "image/*")}>Changer l'avatar</button>
      <button className="btn" disabled={!av} onClick={guard(async () => { await act.setAvatar(user.id, av!); setAv(null); }, "Photo enregistrée")}>Enregistrer</button></>;
    else if (sub === "Informations personnelles") content = <>
      <div className="notice">Vos informations restent privées : seul l'administrateur Nexo peut les voir.</div>
      <h2>Identité</h2>
      <Field label="Nom"><input disabled={!edit} value={pf.last} onChange={(e) => setPf({ ...pf, last: e.target.value })} /></Field>
      <Field label="Prénom"><input disabled={!edit} value={pf.first} onChange={(e) => setPf({ ...pf, first: e.target.value })} /></Field>
      <Field label="Date de naissance"><input type="date" disabled={!edit} value={pf.birth} onChange={(e) => setPf({ ...pf, birth: e.target.value })} /></Field>
      <Field label="Sexe"><select disabled={!edit} value={pf.sex} onChange={(e) => setPf({ ...pf, sex: e.target.value })}><option value="">Choisir</option><option>Homme</option><option>Femme</option></select></Field>
      <Field label="Pièce d'identité"><input disabled={!edit} value={pf.idDoc} onChange={(e) => setPf({ ...pf, idDoc: e.target.value })} /></Field>
      <h2>Contact</h2>
      <Field label="Téléphone"><input disabled value={user.phone ?? ""} /></Field>
      <Field label="E-mail"><input disabled={!edit} value={pf.email} onChange={(e) => setPf({ ...pf, email: e.target.value })} /></Field>
      <button className="btn second" onClick={() => setEdit(true)}>Modifier</button>
      <button className="btn" disabled={!edit} onClick={guard(async () => { await act.saveProfile(user.id, { last_name: pf.last, first_name: pf.first, birth_date: pf.birth || null, sex: pf.sex || null, id_document: pf.idDoc || null, email: pf.email || null }); setEdit(false); }, "Informations enregistrées")}>Enregistrer</button></>;
    else if (sub === "Mes points et récompenses") content = <>
      <h2>Mes points et récompenses</h2>
      {loyaltyLoading ? <p className="muted">Chargement de vos points…</p> : <>
        {!loyaltyInfo.enabled && <div className="notice">Les points ne sont plus attribués sur les commandes ordinaires. Les bonus de parrainage déjà reçus restent consultables et peuvent être utilisés pour les récompenses ci-dessous.</div>}
        <div className="card">
          <div className="muted small">Votre solde disponible</div>
          <div className="price" style={{fontSize:30}}>{loyaltyInfo.balance} points</div>
          <p className="small muted">{loyaltyInfo.enabled ? "Les points sont ajoutés après confirmation du paiement intégral d’une commande éligible." : "Votre solde conserve les points déjà acquis, notamment les bonus de parrainage."}</p>
        </div>
        <h3>Récompenses disponibles</h3>
        {loyaltyInfo.rewards.length===0 ? <Empty text="Aucune récompense disponible pour le moment."/> : loyaltyInfo.rewards.map(r=><div className="card" key={r.id}>
          <b>{r.title}</b>
          <div className="row between"><span className="muted small">{r.description||"Avantage NEXO"}</span><b>{r.points_cost} points</b></div>
          {loyaltyInfo.balance>=r.points_cost ? (loyaltyInfo.requests.some(x=>x.reward_id===r.id) ? <span className="badge">Demande en attente</span> : <button className="btn small" onClick={async()=>{const {error}=await sb.from("cyber_loyalty_redemption_requests").insert({client_id:user.id,reward_id:r.id,points_cost:r.points_cost});if(error)toast(error.message);else{toast("Demande de récompense envoyée à NEXO.");setLoyaltyInfo(v=>({...v,requests:[...v.requests,{reward_id:r.id,status:"pending"}]}));}}}>Demander cette récompense</button>) : <span className="muted small">Il vous manque {r.points_cost-loyaltyInfo.balance} points</span>}
        </div>)}
        <h3>Historique des points</h3>
        {loyaltyInfo.entries.length===0 ? <Empty text="Aucun mouvement de points."/> : loyaltyInfo.entries.map(e=><div className="list-row" key={e.id}><div className="grow"><b>{e.points_delta>0?"+":""}{e.points_delta} points</b><div className="muted small">{e.note||e.entry_type}</div></div><span className="small muted">{new Date(e.created_at).toLocaleDateString("fr-FR")}</span></div>)}
      </>}
    </>;
    else if (sub === "Mon parrainage") content = <>
      <h2>Invitez vos proches</h2>
      <p className="muted">Partagez votre code personnel. Si le programme est activé, lorsqu’un proche crée son compte avec ce code, puis termine et paie intégralement sa première commande, les bonus prévus sont ajoutés automatiquement. Retrouvez vos bonus dans « Mes points et récompenses ».</p>
      {referralLoading ? <p className="muted">Chargement de votre code…</p> : referralInfo ? <>
        <div className="card">
          <div className="small muted">Votre code de parrainage</div>
          <div className="price" style={{fontSize:28,letterSpacing:2}}>{referralInfo.code}</div>
          <button className="btn" onClick={async () => {
            const url = window.location.origin + "/?parrain=" + encodeURIComponent(referralInfo.code);
            try {
              if (navigator.share) await navigator.share({title:"Invitation NEXO",text:"Rejoignez NEXO avec mon code de parrainage :",url});
              else { await navigator.clipboard.writeText(url); toast("Lien de parrainage copié."); }
            } catch (error: any) { if (error?.name !== "AbortError") { try { await navigator.clipboard.writeText(url); toast("Lien de parrainage copié."); } catch { toast("Copiez ce lien : " + url); } } }
          }}>Partager mon lien d’invitation</button>
        </div>
        <div className="money">
          <div className="stat"><span className="small">Invitations</span><b>{referralInfo.total_referrals}</b></div>
          <div className="stat"><span className="small">Commandes récompensées</span><b>{referralInfo.rewarded_referrals}</b></div>
        </div>
        <p className="small muted">Bonus de parrainage reçus : {referralInfo.points_earned} points.</p>
      </> : <div className="notice">Le programme de parrainage est momentanément indisponible.</div>}
    </>;
    else if (sub === "Changer mon mot de passe") content = <>
      <Field label="Nouveau mot de passe"><div className="row"><input type={eye ? "text" : "password"} value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} /><button className="icon-btn" onClick={() => setEye(!eye)}>👁</button></div></Field>
      <Field label="Confirmation"><input type={eye ? "text" : "password"} value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} /></Field>
      <button className="btn" disabled={pw.a.length < 6 || pw.a !== pw.b} onClick={guard(async () => { await act.changePassword(pw.a); setPw({ a: "", b: "" }); }, "Mot de passe modifié")}>Enregistrer</button></>;
    else if (sub === "Code PIN") content = <>
      <div className="notice">{pinEnabled ? "Le code PIN est activé sur cet appareil." : "Le code PIN est désactivé. Vous pouvez l'activer quand vous le souhaitez."}</div>
      <p className="muted">Le code PIN est facultatif. Choisissez 4 chiffres et confirmez-les. Il sera demandé uniquement sur cet appareil.</p>
      <Field label="Nouveau code PIN"><input inputMode="numeric" type="password" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="4 chiffres" /></Field>
      <Field label="Confirmer le code PIN"><input inputMode="numeric" type="password" maxLength={4} value={pinConfirm} onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="Répétez le code" /></Field>
      <button className="btn" disabled={pin.length !== 4 || pinConfirm.length !== 4 || pin !== pinConfirm} onClick={async () => {
        try {
          localStorage.setItem("cyber_pin_" + user.id, await hashPin(user.id, pin));
          setPinEnabled(true); setPin(""); setPinConfirm(""); toast("Code PIN activé");
        } catch (e: any) { toast(e.message || "Impossible d'enregistrer le PIN"); }
      }}> {pinEnabled ? "Modifier le code PIN" : "Activer le code PIN"} </button>
      {pinEnabled && <button className="btn second" onClick={() => {
        if (!window.confirm("Désactiver le code PIN sur cet appareil ?")) return;
        localStorage.removeItem("cyber_pin_" + user.id);
        setPinEnabled(false); setPin(""); setPinConfirm(""); toast("Code PIN désactivé");
      }}>Désactiver le code PIN</button>}
      <p className="small muted">Important : ce PIN est enregistré localement dans ce navigateur ou cette application. Il ne suit pas votre compte sur un autre téléphone.</p>
    </>;
    else if (sub === "Notifications") content = <>
      <div className="row between"><span className="bold">Son des notifications</span><Switch on={soundEnabled} set={(value) => { setSoundEnabled(value); localStorage.setItem("cyber_notifications_sound_" + user.id, String(value)); }} /></div>
      <button className="btn" disabled={pushStatus === "loading" || pushEnabled || (Capacitor.isNativePlatform() && import.meta.env.VITE_FCM_ENABLED !== "true")} onClick={() => void enablePush()}>{pushStatus === "loading" ? "Activation…" : pushEnabled ? "Notifications activées" : Capacitor.isNativePlatform() && import.meta.env.VITE_FCM_ENABLED !== "true" ? "Configuration Firebase requise" : "Activer les notifications"}</button>
      {pushEnabled && <button className="btn second" disabled={pushStatus === "loading"} onClick={() => void disablePush()}>Désactiver les notifications</button>}
      {pushStatus === "registered" && <div className="notice">Notifications activées sur cet appareil.</div>}
      {pushStatus === "denied" && <div className="notice">Autorisation refusée. Vérifiez les réglages de votre appareil.</div>}
      {pushStatus === "unsupported" && <div className="notice">{Capacitor.isNativePlatform() ? "Notifications indisponibles dans cette version." : "Notifications non prises en charge par ce navigateur."}</div>}
      {pushStatus === "error" && <div className="notice">Échec de l’activation. Réessayez.</div>}
    </>;
    else if (sub === "Fond d'écran de l'accueil") content = <>
      <div className="hero" style={{ background: wall || "#F4F7FC" }}><b>{me}</b><div className="small">{user.phone}</div></div>
      <p className="muted">Choisissez une couleur pour le fond de votre accueil.</p>
      <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>
        {["#F4F7FC","#E8F1FF","#FFF1E6","#F3EAFE","#FFF7D6","#EDEDED"].map((color) => <button key={color} aria-label={"Choisir la couleur "+color} title={color} onClick={() => { localStorage.setItem("cyber_wall", color); setWall(color); }} style={{ width: 42, height: 42, borderRadius: 999, background: color, border: wall === color ? "3px solid var(--primary)" : "1px solid #bbb" }} />)}
      </div>
    </>;
    else if (sub === "Mise à jour de l'application") content = <>
      <div className="card">
        <div className="row between"><span>Version installée</span><b>{APP_VERSION}</b></div>
        <div className="row between"><span>Dernière version publiée</span><b>{latestVersion}</b></div>
      </div>
      <button className="btn" disabled={updateStatus === "checking"} onClick={() => void checkForUpdate()}>{updateStatus === "checking" ? "Vérification…" : updateAvailable ? "Vérifier à nouveau" : "Vérifier les mises à jour"}</button>
      {updateStatus === "available" && <div className="notice">Une nouvelle version ({latestVersion}) est disponible. Sur la version web installée (PWA), NEXO applique les fichiers mis à jour après actualisation. Sur Android (APK), cette alerte signale la nouvelle version : son installation nécessite le téléchargement puis la validation de l'installation Android.</div>}
      {updateStatus === "current" && <div className="uptodate">Votre application est à jour.</div>}
      {updateStatus === "error" && <div className="notice">Vérification impossible. Vérifiez votre connexion puis réessayez.</div>}
    </>;
    else content = <p className="muted">Écrivez-nous depuis la conversation d'une commande : l'équipe {brand.name} vous répond directement.</p>;
    return (
      <div className="screen client-account-detail-screen">
        <div className="sub-head"><button className="back" onClick={() => setSub(null)}>‹</button><h2>{sub}</h2><span /></div>
        {content}
      </div>);
  }

  return (
    <div className="screen client-account-screen">
      <div className="account-page-heading"><h1>Mon compte</h1></div>
      <div className="hero account-profile-card"><div className="row"><div className="avatar" style={user.avatar_url ? { backgroundImage: `url(${user.avatar_url})`, backgroundSize: "cover", color: "transparent" } : undefined}>{ini}</div><div><b>{me}</b><div className="small">{user.phone}</div></div></div></div>
      {groups.map(([g, rows]) => (
        <section key={g} className="account-group"><h2 className="account-group-title">{g}</h2>
          {rows.map((r) => <button key={r} className="list-row account-option-row" onClick={() => setSub(r)}><span className="grow bold">{r}</span><span className="chev">›</span></button>)}
        </section>))}
      <button type="button" className="btn second account-logout nexo-back-action" onClick={async () => { try { await act.logout(); window.location.replace("/"); } catch (error: any) { toast(error?.message || "La déconnexion a échoué. Réessayez."); } }}>Se déconnecter</button>
    </div>
  );
}

/* ================= 3. NEXO GESTION ================= */
type R = PromiseLike<{ error: { message: string } | null }>;
const today = () => new Date().toISOString().slice(0, 10);
const PERIODS = ["Aujourd'hui", "7 jours", "Ce mois", "6 mois"];
const since = (p: string) => {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  if (p === "7 jours") d.setDate(d.getDate() - 6);
  else if (p === "Ce mois") d.setDate(1);
  else if (p === "6 mois") { d.setMonth(d.getMonth() - 5); d.setDate(1); }
  return d.getTime();
};
const short = (n: string) => n.slice(0, 8) + "…" + n.slice(-5);


/* Actions de message façon WhatsApp : appui long ou glissement vers la droite. */
function MessageActionIcon({ name }: { name: "reply" | "copy" | "delete" }) {
  const common = { width: 19, height: 19, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  if (name === "reply") return <svg {...common}><path d="m9 17-5-5 5-5" /><path d="M4 12h9a7 7 0 0 1 7 7v1" /></svg>;
  if (name === "copy") return <svg {...common}><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" /></svg>;
  return <svg {...common}><path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>;
}
function MessageActions({ children, text, canDelete, alignRight, onReply, onDelete, toast }: {
  children: ReactNode; text: string; canDelete: boolean; alignRight?: boolean; onReply: () => void;
  onDelete: () => void; toast: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const hold = useRef<number | null>(null);
  const clearHold = () => { if (hold.current !== null) window.clearTimeout(hold.current); hold.current = null; };
  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside, true);
    return () => document.removeEventListener("pointerdown", closeOutside, true);
  }, [open]);
  const copy = async () => {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
      else {
        const area = document.createElement("textarea"); area.value = text;
        area.style.position = "fixed"; area.style.opacity = "0";
        document.body.appendChild(area); area.select(); document.execCommand("copy"); area.remove();
      }
      toast("Texte copié");
    } catch { toast("Copie impossible sur cet appareil."); }
    setOpen(false);
  };
  const reply = () => { setOpen(false); onReply(); };
  return <div ref={wrapRef} className={"message-actions-wrap " + (alignRight ? "mine" : "theirs") + (open ? " menu-open" : "")}
    onPointerDown={(e) => {
      if ((e.target as HTMLElement).closest(".message-action-menu")) return;
      start.current = { x: e.clientX, y: e.clientY };
      clearHold();
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
      hold.current = window.setTimeout(() => { setOpen(true); start.current = null; }, 650);
    }}
    onPointerMove={(e) => {
      if (!start.current) return;
      const dx = e.clientX - start.current.x, dy = e.clientY - start.current.y;
      if (dx > 48 && Math.abs(dy) < 42) { clearHold(); start.current = null; reply(); }
      else if (Math.abs(dx) > 10 || Math.abs(dy) > 10) clearHold();
    }}
    onPointerUp={() => { clearHold(); start.current = null; }}
    onPointerCancel={() => { clearHold(); start.current = null; }}
    onContextMenu={(e) => { e.preventDefault(); clearHold(); setOpen(true); }}>
    {children}
    {open && <div className={"message-action-menu " + (alignRight ? "align-mine" : "align-theirs")} role="menu">
      <button type="button" role="menuitem" onClick={reply}><MessageActionIcon name="reply" /><span>Répondre</span></button>
      <button type="button" role="menuitem" onClick={copy} disabled={!text.trim()}><MessageActionIcon name="copy" /><span>Copier</span></button>
      {canDelete && <button type="button" role="menuitem" className="danger" onClick={() => { setOpen(false); onDelete(); }}><MessageActionIcon name="delete" /><span>Supprimer</span></button>}
    </div>}
  </div>;
}
function MessageBody({ text }: { text: string }) {
  const match = text.match(/^↪ ([^:\n]+) : ([\s\S]*?)\n\n([\s\S]+)$/);
  if (!match) return <span className="message-text">{text}</span>;
  return <div className="message-body-with-reply">
    <div className="message-quoted">
      <b>Réponse à {match[1]}</b>
      <span>{match[2]}</span>
    </div>
    <div className="message-reply-body">{match[3]}</div>
  </div>;
}
function SupportChat({ user, toast, onBack }: { user: Profile; toast: (message: string) => void; onBack: () => void }) {
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [replyTo, setReplyTo] = useState<{ author: string; text: string } | null>(null);
  const chatEnd = useRef<HTMLDivElement>(null);
  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages.length]);
  const refresh = async () => { try { setMessages(await act.loadSupportMessages(user.id)); } catch (error: any) { toast(error?.message || "Impossible de charger le support."); } };
  useEffect(() => { let active = true; act.loadSupportMessages(user.id).then((rows) => { if (active) setMessages(rows); }).catch((error: any) => { if (active) toast(error?.message || "Impossible de charger le support."); }); return () => { active = false; }; }, [user.id]);
  const lastMessage = messages[messages.length - 1];
  const canAskAssistant = lastMessage?.sender_role === "client" && (lastMessage.kind === "text" || lastMessage.kind === "voice");
  const askAssistant = async () => {
    if (!canAskAssistant || assistantBusy) return;
    setAssistantBusy(true);
    try {
      const event = lastMessage.kind === "voice" ? "support_voice_received" : "message";
      const { data, error } = await sb.functions.invoke("assistant", { body: { thread: "support", event } });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      await refresh();
    } catch (error: any) {
      toast(error?.message || "L’assistant IA est indisponible pour le moment.");
    } finally {
      setAssistantBusy(false);
    }
  };
  const send = async () => {
    if (!draft.trim() || busy) return;
    const value = (replyTo ? "↪ " + replyTo.author + " : " + replyTo.text.slice(0, 180) + "\n\n" : "") + draft.trim();
    setDraft(""); setReplyTo(null); setBusy(true);
    try { await act.sendSupportMessage(user.id, value, "client", user.id); }
    catch (error: any) { toast(error?.message || "Le message n'a pas pu être envoyé."); }
    finally { await refresh(); setBusy(false); }
  };
  return <section className="messages-screen messages-fullscreen support-chat-fullscreen">
    <div className="wa-header"><button className="back" aria-label="Retour aux discussions" onClick={onBack}>‹</button><div className="wa-avatar">C</div><div className="grow"><b>Équipe NEXO</b><div className="small muted">Assistance</div></div><button className="icon-btn" aria-label="Actualiser les messages" onClick={refresh}>↻</button></div>
    <div className="chat wa-chat">{messages.map((m) => {
      const author = m.sender_role === "client" ? "Vous" : m.sender_role === "ai" ? "Assistant NEXO" : "Équipe NEXO";
      const content = m.kind === "voice" ? "Message vocal" : m.kind === "file" ? (m.file_name || "Fichier joint") : (m.body || "");
      return <div key={m.id} className="message-line"><MessageActions text={content} canDelete={m.sender_role === "client"} alignRight={m.sender_role === "client"} toast={toast}
        onReply={() => setReplyTo({ author, text: content })} onDelete={async () => {
          if (!window.confirm("Supprimer ce message ?")) return;
          try { await act.deleteOwnMessage(m.id); await refresh(); } catch (e: any) { toast(e.message || "Suppression impossible."); }
        }}>
        <div className={"bubble " + (m.sender_role === "client" ? "client" : "admin")}><span className="message-author">{author}</span>
          {m.kind === "voice" && m.audio_path ? <><b className="small">🎤 Message vocal</b><VoicePlayer path={m.audio_path} /></>
            : m.kind === "file" && m.attachment_path ? <AttachmentCard name={m.file_name || "Fichier joint"} onOpen={() => openFile(m.attachment_path!).catch((e: any) => toast(e.message || "Ouverture impossible."))} />
            : <MessageBody text={m.body || ""} />}
          <span className="message-time">{new Date(m.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
        </div></MessageActions></div>;
    })}<div ref={chatEnd} /></div>
    {replyTo && <div className="reply-preview"><div><b>Réponse à {replyTo.author}</b><span>{replyTo.text}</span></div><button type="button" aria-label="Annuler la réponse" onClick={() => setReplyTo(null)}>×</button></div>}
    <div className="row wa-composer"><div className="field grow"><input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Écrire un message…" /></div>
      <button className="icon-btn" aria-label="Joindre un fichier" onClick={() => pick(async (file) => { await act.sendSupportFile(user.id, file, "client", user.id); await refresh(); }, toast, "Fichier envoyé")}><ComposerIcon name="paperclip" /></button>
      <VoiceRecorder toast={toast} onSend={async (file) => { await act.sendSupportVoice(user.id, file, "client", user.id); await refresh(); }} />
      <button className="icon-btn" disabled={busy || !draft.trim()} onClick={send}><ComposerIcon name="send" /></button></div>
    {canAskAssistant && <button className="assistant-inline-action" disabled={assistantBusy} onClick={askAssistant}>{assistantBusy ? "L’assistant prépare une réponse…" : lastMessage.kind === "voice" ? "Demander à l’assistant de prendre en compte mon vocal" : "Demander une réponse à l’assistant IA"}</button>}
    </section>;
}
function SupportInbox({ s, user, toast }: { s: Store; user: Profile; toast: (message: string) => void }) {
  const [rows, setRows] = useState<SupportMessage[]>([]); const [selected, setSelected] = useState(""); const [draft, setDraft] = useState(""); const [busy, setBusy] = useState(false);
  const refresh = async () => { try { const data = await act.loadSupportInbox(); setRows(data); if (!selected && data.length) setSelected(data[0].client_id); } catch (error: any) { toast(error?.message || "Impossible de charger les demandes de support."); } };
  useEffect(() => { let active = true; act.loadSupportInbox().then((data) => { if (active) { setRows(data); if (data.length) setSelected(data[0].client_id); } }).catch((error: any) => { if (active) toast(error?.message || "Impossible de charger les demandes de support."); }); return () => { active = false; }; }, []);
  const clients = Array.from(new Set(rows.map((m) => m.client_id))); const thread = rows.filter((m) => m.client_id === selected).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const send = async () => { if (!draft.trim() || !selected || busy) return; const value = draft; setDraft(""); setBusy(true); try { await act.sendSupportMessage(selected, value, "admin", user.id); await refresh(); } catch (error: any) { toast(error?.message || "Réponse non envoyée."); } finally { setBusy(false); } };
  return <div className="card"><div className="row between"><h2>Support général</h2><button className="btn small second" onClick={refresh}>Actualiser</button></div>
    <p className="muted small">Conversations client-administration indépendantes des commandes.</p>
    {clients.length === 0 ? <p className="muted small">Aucune demande pour le moment.</p> : <div className="row" style={{ alignItems: "flex-start", gap: 8 }}>
      <div style={{ minWidth: 105, maxWidth: 125 }}>{clients.map((id) => { const c = s.clients.find((x) => x.id === id); const last = rows.find((m) => m.client_id === id); return <button key={id} className={"list-row " + (selected === id ? "active" : "")} style={{ width: "100%", fontSize: 12 }} onClick={() => setSelected(id)}>{c?.name || c?.phone || "Client"}<div className="small muted">{last?.body || "Message vocal"}</div></button>; })}</div>
      <div className="grow"><div className="chat">{thread.map((m) => <div key={m.id} className={"bubble " + (m.sender_role === "client" ? "client" : "admin")}>{m.sender_role === "ai" && <b className="small">Assistant IA · </b>}{m.kind === "voice" && m.audio_path ? <><b className="small">🎤 Message vocal</b><VoicePlayer path={m.audio_path} /></> : m.kind === "file" && m.attachment_path ? <AttachmentCard name={m.file_name || "Fichier joint"} onOpen={() => openFile(m.attachment_path!).catch((e: any) => toast(e.message || "Ouverture impossible."))} /> : m.body}</div>)}</div>
        <div className="row"><div className="field grow"><input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Répondre au client…" /></div>
          <button className="icon-btn" aria-label="Joindre un fichier" onClick={() => pick(async (file) => { if (selected) { await act.sendSupportFile(selected, file, "admin", user.id); await refresh(); } }, toast, "Fichier envoyé")}><ComposerIcon name="paperclip" /></button>
          <VoiceRecorder toast={toast} onSend={async (file) => { if (selected) { await act.sendSupportVoice(selected, file, "admin", user.id); await refresh(); } }} />
          <button className="icon-btn" disabled={busy || !draft.trim()} onClick={send}><ComposerIcon name="send" /></button></div></div>
    </div>}</div>;
}

function Gestion({ s, user, toast, reload, openClient }: { s: Store; user: Profile; toast: (t: string) => void; reload: () => void; openClient: () => void }) {
  const [tab, setTab] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [more, setMore] = useState<string | null>(null);
  const [fin, setFin] = useState<"p" | "d">("p");
  const [period, setPeriod] = useState("Ce mois");
  const [bar, setBar] = useState<number | null>(null);
  const [exp, setExp] = useState({ label: "", amount: "", date: today() });
  const [f, setF] = useState({ q: "", st: "tous", from: "", to: "" });
  const [gmsg, setGmsg] = useState("");
  const [cr, setCr] = useState({ client: "", desc: "", ids: [] as number[], total: "" });
  const [cq, setCq] = useState("");
  const [cs, setCs] = useState<string | null>(null);
  const [nw, setNw] = useState({ t: "", b: "", cat: "infos", file: null as File | null });
  const [prev, setPrev] = useState(false);
  const [sv, setSv] = useState({ name: "", desc: "", price: "", pricingType: "fixed" as NonNullable<Service["pricingType"]>, kind: "prestation" as "prestation" | "produit", file: null as File | null });
  const [promo, setPromo] = useState({ label: "", percent: "100" });
  const [withdrawal, setWithdrawal] = useState({ amount: "", note: "" });

  const svc = (x: Parameters<typeof act.saveService>[0], m: string) => act.saveService(x).then(() => { toast(m); reload(); }).catch((e) => toast(e.message));
  const go = (t: number, m: string | null = null) => { setTab(t); setOpen(null); setMore(m); };
  const ok = (p: R, msg: string) => p.then((r) => { toast(r.error ? r.error.message : msg); if (!r.error) reload(); });
  const t0 = since(period);
  const rec = sum(s.pays.filter((p) => +new Date(p.iso) >= t0).map((p) => p.amount));
  const dep = sum(s.exps.filter((p) => +new Date(p.iso) >= t0).map((p) => p.amount));
  const unpaid = s.orders.filter((o) => o.status !== "annulee" && o.pay !== "confirme").length;
  const waiting = s.orders.filter((o) => o.pay === "non_confirme").length;
  const running = s.orders.filter((o) => o.status === "en_cours").length;
  const detail = s.orders.find((o) => o.id === open);
  const decide = async (o: Order, v: "confirme" | "refuse") => { if (o.payId) ok(act.decide(o.payId, v, user.id), v === "confirme" ? "Paiement confirmé" : "Paiement refusé"); };
  const name = user.first_name || "Admin";

  const body = () => {
    if (more === "settings") return <AppSettings s={s} user={user} toast={toast} reload={reload} back={() => setMore(null)} />;

    if (more === "create") {
      const picked = s.services.filter((x) => cr.ids.includes(x.id));
      const auto = sum(picked.map((x) => x.price));
      return (
        <div className="screen">
          <button className="back" onClick={() => setMore(null)}>‹ Retour</button>
          <h1>Créer une commande</h1>
          <Field label="Client"><select value={cr.client} onChange={(e) => setCr({ ...cr, client: e.target.value })}><option value="">Choisir un client</option>{s.clients.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.phone}</option>)}</select></Field>
          <Field label="Message ou consigne (facultatif)"><textarea value={cr.desc} onChange={(e) => setCr({ ...cr, desc: e.target.value })} /></Field>
          <div>{s.services.filter((x) => x.active).map((x) => (
            <button key={x.id} className="list-row" onClick={() => setCr({ ...cr, ids: cr.ids.includes(x.id) ? cr.ids.filter((i) => i !== x.id) : [...cr.ids, x.id], total: "" })}>
              <span style={{ fontSize: 22 }}>{cr.ids.includes(x.id) ? "☑️" : "⬜"}</span><span className="grow bold">{x.name}</span><span className="price">{fcfa(x.price)}</span></button>))}</div>
          <Field label="Total (FCFA, ajustable)"><input type="number" value={cr.total || String(auto)} onChange={(e) => setCr({ ...cr, total: e.target.value })} /></Field>
          <button className="btn" disabled={!cr.client || picked.length === 0} onClick={async () => {
            try { await act.createOrder(cr.client, picked, cr.desc, Number(cr.total || auto)); setCr({ client: "", desc: "", ids: [], total: "" }); toast("Commande créée"); reload(); setMore(null); } catch (e: any) { toast(e.message); }
          }}>Créer la commande</button>
        </div>);
    }

    if (detail) return (
      <div className="screen">
        <button className="back" onClick={() => setOpen(null)}>‹ Retour</button>
        <h2>{detail.num}</h2><p className="muted">Client : {detail.client} · {detail.phone}</p>
        <div className="row between"><span className="muted">{detail.date}</span><Badge k={detail.status} /></div>
        {detail.status === "annulee" && <button className="btn danger" onClick={async () => { if (!window.confirm("Retirer cette commande annulée de votre liste ? Elle restera conservée par NEXO.")) return; try { await act.hideCancelledOrder(detail.id); setOpen(null); await reload(); toast("Commande retirée de votre liste."); } catch (e: any) { toast(e.message || "Impossible de retirer cette commande."); } }}>Retirer cette commande de ma liste</button>}

        <div className="card"><h2>Changer le statut</h2><div className="chips">{(["nouvelle_demande", "en_cours", "terminee"] as Status[]).map((st) =>
          <button key={st} className={`chip ${detail.status === st ? "on" : ""}`} onClick={() => ok(act.setStatus(detail.id, st), "Statut mis à jour · client notifié")}>{LABEL[st]}</button>)}</div></div>
        <div className="card order-detail-card order-detail-summary"><h2>Votre demande</h2><div>{detail.item}</div>
          <div className="row between"><b>Prix total</b><strong className="price">{fcfa(detail.total)}</strong></div>
          <p className="small muted">Prix calculé automatiquement à partir des tarifs enregistrés dans le catalogue.</p>
          {detail.desc && <p className="muted">« {detail.desc} »</p>}</div>
        <div className="card"><div className="row between"><h2>Documents et fichiers</h2><button className="btn small second" onClick={() => pick(async (x) => { await act.sendFile(detail.id, x, "admin", user.id); await reload(); }, toast, "Document envoyé dans Messages")}>Ajouter</button></div>
          {detail.files.length === 0 && <p className="muted small">Aucun fichier</p>}
          {detail.files.map((x) => <AttachmentCard key={x.id} name={x.name} label="Fichier de la commande" onOpen={() => openFile(x.path).catch((e: any) => toast(e.message || "Ouverture impossible."))} />)}</div>
        <div className="card"><h2>Conversation avec le client</h2>
          <div className="chat">{detail.msgs.map((m, i) => <div key={m.id || i} className={`bubble ${m.from === "client" ? "client" : "admin"}`}>
            {m.from === "ai" && <b className="small">Assistant IA · </b>}
            {m.kind === "voice" && m.audioPath ? <><b className="small">🎤 Message vocal</b><VoicePlayer path={m.audioPath} /></>
              : m.kind === "file" && m.filePath ? <AttachmentCard name={m.fileName || "Fichier joint"} onOpen={() => openFile(m.filePath!).catch((e: any) => toast(e.message || "Ouverture impossible."))} />
              : m.text}
          </div>)}</div>
          <div className="row"><div className="field grow"><input value={gmsg} onChange={(e) => setGmsg(e.target.value)} placeholder="Votre réponse…" /></div>
            <button className="icon-btn" aria-label="Joindre un fichier" onClick={() => pick(async (x) => { await act.sendFile(detail.id, x, "admin", user.id); await reload(); }, toast, "Fichier envoyé dans Messages")}><ComposerIcon name="paperclip" /></button>
            <VoiceRecorder toast={toast} onSend={async (file) => { await act.sendVoice(detail.id, file, "admin", user.id); await reload(); }} />
            <button className="icon-btn" aria-label="Envoyer le message" disabled={!gmsg.trim()} onClick={async () => { const value = gmsg.trim(); if (!value) return; try { const result = await act.sendMsg(detail.id, value, "admin", user.id); if (result.error) throw result.error; setGmsg(""); await reload(); } catch (e: any) { toast(e.message || "Envoi du message impossible."); } }}><ComposerIcon name="send" /></button></div></div>
        {(detail.pay === "confirme" || (detail.priceFinalized && detail.total === 0)) && <button className="btn second" onClick={async () => { try { await downloadReceipt(detail.id); } catch (e: any) { toast(e.message || "Reçu indisponible."); } }}>Télécharger le reçu PDF</button>}
        <div className="card"><div className="row between"><h2>Paiement</h2><Badge k={detail.pay} /></div>
          <div>{fcfa(detail.total)} · {detail.method}</div>
          <button className="btn" disabled={detail.pay !== "non_confirme"} onClick={() => decide(detail, "confirme")}>Confirmer le paiement</button>
          <button className="btn danger" disabled={detail.pay !== "non_confirme"} onClick={() => decide(detail, "refuse")}>Refuser</button>
          {detail.proof && <button className="btn second" onClick={() => openFile(detail.proof!, "proofs")}>Voir la preuve</button>}</div>
      </div>);

    if (tab === 0) {
      const max = Math.max(...s.months.flatMap((x) => [x.r, x.d]), 1);
      return (
        <div className="screen">
          <div className="hero"><span className="pill-btn">Espace administrateur</span><h1>Bonjour, {name}</h1><p>Voici l'état de votre activité aujourd'hui.</p>
            <button className="pill-btn" onClick={() => go(2)}>Voir ma vitrine ›</button></div>
          <h2>Actions rapides</h2>
          <div className="actions">
            {([["📋", "Commandes", () => go(1)], ["💳", "Paiement", () => { setFin("p"); go(3); }], ["💸", "Dépense", () => { setFin("d"); go(3); }], ["🛠️", "Services", () => go(4, "services")]] as [string, string, () => void][]).map(([ic, lb, fn]) =>
              <button key={lb} style={{ color: "var(--text)" }} onClick={fn}><i style={{ background: "var(--soft)" }}>{ic}</i>{lb}</button>)}
          </div>
          <SupportInbox s={s} user={user} toast={toast} />
          <div className="row between"><h2>Mon argent</h2>
            <div className="field"><select value={period} onChange={(e) => setPeriod(e.target.value)}>{PERIODS.map((p) => <option key={p}>{p}</option>)}</select></div></div>
          <div className="money">
            <div className="stat in"><span className="small">Recettes encaissées</span><b>{fcfa(rec)}</b></div>
            <div className="stat out"><span className="small">Dépenses</span><b>{fcfa(dep)}</b></div>
            <div className="stat sold full"><span className="small">Solde</span><b>{fcfa(rec - dep)}</b></div>
          </div>
          <div className="card"><h2>Évolution financière</h2><p className="muted small">Recettes (bleu) et dépenses (or), 6 derniers mois</p>
            <div className="bars">{s.months.map((x, i) => <div key={x.m} onClick={() => setBar(bar === i ? null : i)}>
              {bar === i && <span className="bold" style={{ color: "var(--text)" }}>{fcfa(x.r)}<br />{fcfa(x.d)}</span>}
              <div className="pair"><i style={{ height: `${(x.r / max) * 100}%` }} /><i style={{ height: `${(x.d / max) * 100}%` }} /></div>{x.m}</div>)}</div></div>
          <h2>Mon activité</h2>
          <div className="mini">
            <button className="card" onClick={() => go(1)}><b>{s.orders.length}</b>Commandes</button>
            <button className="card" onClick={() => go(4, "clients")}><b>{s.clients.length}</b>Clients</button>
            <button className="card" onClick={() => go(4, "services")}><b>{s.services.filter((x) => x.active).length}</b>Services actifs</button>
            <button className="card" onClick={() => { setFin("p"); go(3); }}><b>{s.orders.filter((o) => o.pay === "confirme").length}</b>Paiements confirmés</button>
          </div>
          <h2>À surveiller</h2>
          {unpaid + waiting + running === 0 ? <div className="notice">Tout est à jour</div> : <>
            <button className={`watch ${unpaid ? "alert" : ""}`} onClick={() => { setF({ ...f, st: "tous" }); go(1); }}>Commandes non payées<span className="n">{unpaid}</span></button>
            <button className={`watch ${waiting ? "alert" : ""}`} onClick={() => { setFin("p"); go(3); }}>Paiements en attente<span className="n">{waiting}</span></button>
            <button className="watch" onClick={() => { setF({ ...f, st: "en_cours" }); go(1); }}>Commandes en cours<span className="n">{running}</span></button></>}
        </div>);
    }


    if (tab === 1) {
      const list = s.orders.filter((o) => (f.st === "tous" || o.status === f.st) && (!f.from || o.iso.slice(0, 10) >= f.from) && (!f.to || o.iso.slice(0, 10) <= f.to)
        && `${o.client} ${o.phone} ${o.num}`.toLowerCase().includes(f.q.toLowerCase()));
      return (
        <div className="screen">
          <h1>Mes commandes</h1><p className="muted">Retrouvez ici vos demandes et leur avancement.</p>
          <button className="btn" onClick={() => setMore("create")}>+ Créer une commande</button>
          <div className="filters">
            <div className="field full"><select value={f.st} onChange={(e) => setF({ ...f, st: e.target.value })}><option value="tous">Tous statuts</option>{(["nouvelle_demande", "en_cours", "terminee", "annulee"] as Status[]).map((k) => <option key={k} value={k}>{LABEL[k]}</option>)}</select></div>
            <div className="field"><label>Du</label><input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></div>
            <div className="field"><label>Au</label><input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></div>
          </div>
          <div className="field"><input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Rechercher client, téléphone, n°…" /></div>
          <div>{list.length === 0 ? <Empty text="Aucune commande pour cette période" /> : list.map((o) => (
            <button key={o.id} className="list-row" onClick={() => setOpen(o.id)}>
              <div className="grow"><div className="bold">{short(o.num)}</div><div className="muted small">{o.client} · {o.date}</div></div>
              <div><div className="price">{fcfa(o.total)}</div><Badge k={o.status} /></div><span className="chev">›</span></button>))}</div>
        </div>);
    }

    if (tab === 2) return (
      <div className="screen">
        <h1>Vitrine</h1><p className="muted">Ce que vos clients voient à l'accueil.</p>
        <div className="card"><h2>Photo d'accueil</h2><Photo url={s.homePhoto} h={100} /><button className="btn second" onClick={() => pick(act.setPhoto, toast, "Photo changée", "image/*")}>Changer</button></div>
        <div className="card"><h2>Message de bienvenue</h2>
          <Field label="Titre"><input defaultValue={s.welcomeTitle} onBlur={(e) => ok(act.saveSettings({ welcome_title: e.target.value }), "Enregistré")} /></Field>
          <Field label="Texte"><input defaultValue={s.welcomeText} onBlur={(e) => ok(act.saveSettings({ welcome_text: e.target.value }), "Enregistré")} /></Field>
          <Field label="Bouton"><input defaultValue={s.welcomeButton} onBlur={(e) => ok(act.saveSettings({ welcome_button_label: e.target.value }), "Enregistré")} /></Field>
          <p className="small muted">Visible tout de suite dans Nexo Client.</p></div>
        <div className="card"><h2>Textes de la page Services & produits</h2>
          <Field label="Petit titre au-dessus"><input defaultValue={s.catalogEyebrow} onBlur={(e) => ok(act.saveSettings({ catalog_eyebrow: e.target.value }), "Enregistré")} /></Field>
          <Field label="Titre principal"><input defaultValue={s.catalogTitle} onBlur={(e) => ok(act.saveSettings({ catalog_title: e.target.value }), "Enregistré")} /></Field>
          <Field label="Texte de présentation"><textarea rows={3} defaultValue={s.catalogDescription} onBlur={(e) => ok(act.saveSettings({ catalog_description: e.target.value }), "Enregistré")} /></Field>
          <Field label="Phrase de confirmation"><input defaultValue={s.catalogTrustText} onBlur={(e) => ok(act.saveSettings({ catalog_trust_text: e.target.value }), "Enregistré")} /></Field>
          <p className="small muted">Ces textes s’affichent dans NEXO CLIENT. Modifiez-les puis touchez en dehors du champ pour enregistrer.</p></div>
        <div className="card"><h2>Publicités (ordre d'affichage)</h2>
          {s.ads.map((a, i) => <div key={a.id} className="row between"><span className="grow">{i + 1}. {a.title}</span>
            <button className="icon-btn" disabled={i === 0} onClick={() => { const ids = s.ads.map((x) => x.id); [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; act.saveAdOrder(ids).then(reload); }}>↑</button>
            <button className="icon-btn" disabled={i === s.ads.length - 1} onClick={() => { const ids = s.ads.map((x) => x.id); [ids[i + 1], ids[i]] = [ids[i], ids[i + 1]]; act.saveAdOrder(ids).then(reload); }}>↓</button>
            <button className="icon-btn" onClick={() => ok(act.delAd(a.id), "Pub supprimée")}>🗑️</button></div>)}
          <button className="btn second" onClick={() => { const t = window.prompt("Titre court de la pub"); if (t) pick((x) => act.addAd(t, x).then(reload), toast, "Pub ajoutée", "image/*"); }}>+ Ajouter une pub</button>
          <div className="row between"><span className="bold">Défilement automatique</span><Switch on={s.autoplay} set={(v) => ok(act.saveSettings({ ads_autoplay: v }), "Enregistré")} /></div>
          <Field label="Délai (secondes)"><select value={s.interval} onChange={(e) => ok(act.saveSettings({ ads_interval_seconds: Number(e.target.value) }), "Enregistré")}>{[3, 4, 6, 8].map((n) => <option key={n}>{n}</option>)}</select></Field></div>
        <div className="card"><h2>Publier une actualité</h2>
          <Field label="Titre court"><input value={nw.t} onChange={(e) => setNw({ ...nw, t: e.target.value })} /></Field>
          <Field label="Texte"><textarea value={nw.b} onChange={(e) => setNw({ ...nw, b: e.target.value })} /></Field>
          <Field label="Catégorie"><select value={nw.cat} onChange={(e) => setNw({ ...nw, cat: e.target.value })}><option value="offres">Offres</option><option value="services">Services</option><option value="infos">Infos</option></select></Field>
          <button className="btn second" onClick={() => pick(async (x) => setNw({ ...nw, file: x }), toast, "Image prête", "image/*")}>{nw.file ? "Image : " + nw.file.name : "Grande image"}</button>
          <button className="btn" disabled={!nw.t} onClick={async () => { try { await act.publish(nw.t, nw.b, nw.cat, nw.file); setNw({ t: "", b: "", cat: "infos", file: null }); toast("Actualité publiée"); reload(); } catch (e: any) { toast(e.message); } }}>Publier</button></div>
        <h2>Actualités publiées</h2>
        {s.news.length === 0 && <Empty text="Aucune actualité" />}
        {s.news.map((n) => <div key={n.id} className="card"><div className="row between"><b>{n.t}</b><span className={`badge ${n.status === "publiee" ? "terminee" : "annulee"}`}>{n.status === "publiee" ? "Publiée" : "Masquée"}</span></div>
          <div className="row">
            <button className="btn small second" onClick={() => { const t = window.prompt("Nouveau titre", n.t); if (t) ok(act.editNews(n.id, t), "Modifiée"); }}>Modifier</button>
            <button className="btn small second" onClick={() => ok(act.setNewsStatus(n.id, n.status === "publiee" ? "masquee" : "publiee"), "Mis à jour")}>{n.status === "publiee" ? "Masquer" : "Afficher"}</button>
            <button className="btn small danger" onClick={() => ok(act.delNews(n.id), "Supprimée")}>Supprimer</button></div></div>)}
        <button className="btn" onClick={() => setPrev(true)}>Aperçu Client</button>
      </div>);

    if (tab === 3) return (
      <div className="screen">
        <h1>Finances</h1><p className="muted">Paiements reçus et dépenses.</p>
        <div className="chips"><button className={`chip ${fin === "p" ? "on" : ""}`} onClick={() => setFin("p")}>Paiements</button>
          <button className={`chip ${fin === "d" ? "on" : ""}`} onClick={() => setFin("d")}>Dépenses</button></div>
        <div className="stat sold"><span className="small">Solde actuel</span><b>{fcfa(s.recettes - s.depenses)}</b></div>
        {fin === "p" ? <>
          <h2>Paiements à confirmer ({waiting})</h2>
          {waiting === 0 && <Empty text="Aucun paiement en attente" />}
          {s.orders.filter((o) => o.pay === "non_confirme").map((o) => (
            <div key={o.id} className="list-row"><div className="grow"><div className="bold">{o.client} · {short(o.num)}</div><div className="muted small">{fcfa(o.total)} · {o.method}</div></div>
              <button className="btn small" onClick={() => decide(o, "confirme")}>Confirmer</button></div>))}</> : <>
          <div className="card"><h2>Ajouter une dépense</h2>
            <Field label="Description"><input value={exp.label} onChange={(e) => setExp({ ...exp, label: e.target.value })} /></Field>
            <Field label="Montant (FCFA)"><input type="number" value={exp.amount} onChange={(e) => setExp({ ...exp, amount: e.target.value })} /></Field>
            <Field label="Date"><input type="date" value={exp.date} onChange={(e) => setExp({ ...exp, date: e.target.value })} /></Field>
            <button className="btn" disabled={!exp.label || !Number(exp.amount)} onClick={() => ok(act.addExpense(exp.label, Number(exp.amount), exp.date), "Dépense enregistrée").then(() => setExp({ label: "", amount: "", date: today() }))}>Enregistrer la dépense</button></div>
          <h2>Historique des dépenses</h2>
          <div>{s.expenses.map((e) => <div key={e.id} className="list-row"><div className="grow"><div className="bold">{e.label}</div><div className="muted small">{e.date}</div></div><span className="neg">− {fcfa(e.amount)}</span></div>)}</div></>}
      </div>);

    return (
      <div className="screen">
        <h1>Plus</h1>
        <div className="hero"><div className="row"><div className="avatar">{name[0].toUpperCase()}</div><div><b>{name}</b><div className="small">Administrateur · {brand.name}</div></div></div></div>
        {([["Messages", () => setMore("msgs")], ["Clients", () => setMore("clients")], ["Services, produits et prix", () => setMore("services")], ["Promotions", () => setMore("promotions")], ["Portefeuille NEXO", () => setMore("wallet")], ["Paramètres de l'app", () => setMore("settings")], ["Ouvrir l'App Client", openClient]] as [string, () => void][]).map(([r, fn]) =>
          <button key={r} className="list-row" onClick={fn}><span className="grow bold">{r}</span><span className="chev">›</span></button>)}
        <button className="btn second" onClick={() => act.logout()}>Se déconnecter</button>
      </div>);
  };

  const withMsgs = s.orders.filter((o) => o.msgs.length > 0);
  const cl = s.clients.find((c) => c.id === cs);
  return (
    <>
      {tab !== 5 && <Header sub="Espace de gestion" right={<><button className="icon-btn" aria-label="Notifications" onClick={() => { setTab(4); setMore("notifications"); }}>🔔{s.unread > 0 && <b className="count">{s.unread}</b>}</button>
        <button className="icon-btn" onClick={() => { reload(); toast("Données actualisées"); }}>⟳</button></>} />}
      {body()}
      <TabBar on={tab} set={(i) => go(i)} tabs={[["📊", "Tableau"], ["📋", "Commandes"], ["🖼️", "Vitrine"], ["💰", "Finances"], ["⋯", "Plus"]]} />

      {tab === 4 && more === "notifications" && <Sheet title="Notifications" close={() => setMore(null)}>
        {s.notifications.length === 0 ? <Empty text="Aucune notification" /> : s.notifications.map((n) => <button key={n.id} className="list-row" style={{ width: "100%", textAlign: "left", opacity: n.read_at ? .7 : 1 }} onClick={async () => {
          try { if (!n.read_at) await act.markNotificationRead(n.id); await reload(); } catch (e: any) { toast(e.message || "Impossible de mettre à jour la notification."); }
          setMore(null);
          const order = n.order_id ? s.orders.find((o) => o.id === n.order_id) : undefined;
          if (order) { setTab(1); setOpen(order.id); }
        }}>
          <div className="grow"><b>{n.title}</b><div className="small muted">{n.body}</div><div className="small muted">{new Date(n.created_at).toLocaleString("fr-FR")}</div></div>
          {!n.read_at && <span className="badge">Nouveau</span>}
        </button>)}
      </Sheet>}

      {tab === 4 && more === "msgs" && <Sheet title="Messages" close={() => setMore(null)}>
        {withMsgs.length === 0 ? <Empty text="Aucune conversation" /> : [...withMsgs].reverse().map((o) => <button key={o.id} className="list-row" onClick={() => { go(1); setOpen(o.id); }}>
          <div className="grow"><div className="bold">{o.client}</div><div className="muted small">{o.msgs[o.msgs.length - 1].text}</div></div><span className="chev">›</span></button>)}</Sheet>}

      {tab === 4 && more === "clients" && <Sheet title={cl ? cl.name : "Clients"} close={() => { setMore(null); setCs(null); }}>
        {!cl ? <><div className="field"><input value={cq} onChange={(e) => setCq(e.target.value)} placeholder="Rechercher un client…" /></div>
          {s.clients.filter((c) => `${c.name} ${c.phone}`.toLowerCase().includes(cq.toLowerCase())).map((c) => <button key={c.id} className="list-row" onClick={() => setCs(c.id)}>
            <div className="ico">{c.name[0]}</div><div className="grow"><div className="bold">{c.name}</div><div className="muted small">{c.phone}</div></div><span className="chev">›</span></button>)}
          {s.clients.length === 0 && <Empty text="Aucun client" />}</> : <>
          <p className="muted">Téléphone : {cl.phone}</p>
          <h2>Commandes</h2>
          {s.orders.filter((o) => o.clientId === cl.id).map((o) => <button key={o.id} className="list-row" onClick={() => { setCs(null); go(1); setOpen(o.id); }}>
            <div className="grow bold">{short(o.num)}</div><Badge k={o.status} /></button>)}
          <button className="btn" onClick={() => { const o = s.orders.filter((x) => x.clientId === cl.id)[0]; if (o) { setCs(null); go(1); setOpen(o.id); } else toast("Aucune commande : créez-en une d'abord"); }}>Écrire</button></>}
      </Sheet>}

      {tab === 4 && more === "promotions" && <Sheet title="Promotions" close={() => setMore(null)}>
        <p className="muted small">La promotion active la plus élevée est appliquée automatiquement par le serveur au moment de la commande.</p>
        {s.promotions.map((p) => <div key={p.id} className="list-row"><div className="grow"><b>{p.label}</b><div className="small muted">Réduction : {p.percent}%</div></div><Switch on={p.active} set={(active) => ok(act.setPromotion(p.id, active), "Promotion mise à jour")} /></div>)}
        <div className="card"><h2>Créer une promotion</h2>
          <Field label="Nom"><input value={promo.label} onChange={(e) => setPromo({ ...promo, label: e.target.value })} placeholder="Ex. Lancement NEXO" /></Field>
          <Field label="Réduction (%)"><input type="number" min="1" max="100" value={promo.percent} onChange={(e) => setPromo({ ...promo, percent: e.target.value })} /></Field>
          <button className="btn" disabled={!promo.label.trim() || Number(promo.percent) < 1 || Number(promo.percent) > 100} onClick={() => ok(act.addPromotion(promo.label.trim(), Number(promo.percent)), "Promotion créée").then(() => setPromo({ label: "", percent: "100" }))}>Créer la promotion</button>
        </div>
      </Sheet>}

      {tab === 4 && more === "wallet" && <Sheet title="Portefeuille NEXO" close={() => setMore(null)}>
        <div className="stat sold"><span className="small">Solde enregistré</span><b>{fcfa(sum(s.wallet.map((w) => w.kind === "credit" ? w.amount : -w.amount)))}</b></div>
        <div className="card"><h2>Enregistrer un retrait</h2>
          <Field label="Montant (FCFA)"><input type="number" min="1" value={withdrawal.amount} onChange={(e) => setWithdrawal({ ...withdrawal, amount: e.target.value })} /></Field>
          <Field label="Motif"><input value={withdrawal.note} onChange={(e) => setWithdrawal({ ...withdrawal, note: e.target.value })} placeholder="Motif du retrait" /></Field>
          <button className="btn" disabled={!Number(withdrawal.amount) || Number(withdrawal.amount) <= 0 || Number(withdrawal.amount) > sum(s.wallet.map((w) => w.kind === "credit" ? w.amount : -w.amount)) || !withdrawal.note.trim()} onClick={() => ok(act.addWalletWithdrawal(Number(withdrawal.amount), withdrawal.note.trim()), "Retrait enregistré").then(() => setWithdrawal({ amount: "", note: "" }))}>Enregistrer le retrait</button>
        </div>
        <h2>Historique</h2>
        {s.wallet.length === 0 ? <Empty text="Aucune opération enregistrée" /> : s.wallet.map((w) => <div key={w.id} className="list-row"><div className="grow"><b>{w.kind === "credit" ? "Entrée" : "Retrait"}</b><div className="small muted">{w.note} · {new Date(w.created_at).toLocaleDateString("fr-FR")}</div></div><span className={w.kind === "credit" ? "price" : "neg"}>{w.kind === "credit" ? "+" : "−"} {fcfa(w.amount)}</span></div>)}
      </Sheet>}

      {tab === 4 && more === "services" && <Sheet title="Services, produits et prix" close={() => setMore(null)}>
        {s.services.map((x) => <div key={x.id} className="card">
          <Field label="Nom"><input key={x.name} defaultValue={x.name} onBlur={(e) => svc({ ...x, name: e.target.value }, "Enregistré")} /></Field>
          <Field label="Description courte"><input key={x.desc} defaultValue={x.desc} onBlur={(e) => svc({ ...x, desc: e.target.value }, "Enregistré")} /></Field>
          <Field label="Mode de tarification"><select value={x.pricingType === "per_page" ? "per_page" : "fixed"} onChange={(e) => svc({ ...x, pricingType: e.target.value as Service["pricingType"], startingPrice: null }, "Mode de tarification enregistré")}>
            <option value="fixed">Prix fixe — automatique</option>
            <option value="per_page">Prix par page — automatique</option>
          </select></Field>
          <Field label={x.pricingType === "per_page" ? "Prix par page (FCFA)" : "Prix fixe (FCFA)"}>
            <input key={x.id + "-" + x.price + "-" + x.pricingType} type="number" min="0" defaultValue={x.price} onBlur={(e) => svc({ ...x, price: Number(e.target.value) || 0, pricingType: x.pricingType === "per_page" ? "per_page" : "fixed", startingPrice: null }, "Prix enregistré")} />
          </Field>
          {x.pricingType === "per_page" && <p className="small muted">Le client indique le nombre de pages. Le total est calculé automatiquement : prix × nombre de pages.</p>}
          {x.pricingType === "fixed" && <p className="small muted">Le montant est affiché au client et ajouté automatiquement à sa commande.</p>}
          <div className="row between"><span className="bold">Actif</span><Switch on={x.active} set={(v) => svc({ ...x, active: v }, "Enregistré")} /></div></div>)}
        <div className="card"><h2>Ajouter une prestation</h2>
          <Field label="Nom"><input value={sv.name} onChange={(e) => setSv({ ...sv, name: e.target.value })} /></Field>
          <Field label="Description courte"><input value={sv.desc} onChange={(e) => setSv({ ...sv, desc: e.target.value })} /></Field>
          <Field label="Mode de tarification"><select value={sv.pricingType === "per_page" ? "per_page" : "fixed"} onChange={(e) => setSv({ ...sv, pricingType: e.target.value as NonNullable<Service["pricingType"]> })}>
            <option value="fixed">Prix fixe — automatique</option><option value="per_page">Prix par page — automatique</option>
          </select></Field>
          <Field label={sv.pricingType === "per_page" ? "Prix par page (FCFA)" : "Prix fixe (FCFA)"}><input type="number" min="0" value={sv.price} onChange={(e) => setSv({ ...sv, price: e.target.value })} /></Field>
          <Field label="Type"><select value={sv.kind} onChange={(e) => setSv({ ...sv, kind: e.target.value as "prestation" | "produit" })}><option value="prestation">Prestation</option><option value="produit">Produit numérique</option></select></Field>
          {sv.kind === "produit" && <button className="btn second" onClick={() => pick(async (file) => setSv({ ...sv, file }), toast, "Fichier prêt")}>{sv.file ? sv.file.name : "Choisir le fichier numérique"}</button>}
          <button className="btn" disabled={!sv.name.trim() || (sv.kind === "produit" && !sv.file)} onClick={async () => {
            try {
              if (sv.kind === "produit") await act.saveProduct({ name: sv.name.trim(), desc: sv.desc, price: Number(sv.price) || 0, file: sv.file! });
              else await act.saveService({ name: sv.name.trim(), desc: sv.desc, price: Number(sv.price) || 0, pricingType: sv.pricingType === "per_page" ? "per_page" : "fixed", startingPrice: null, active: true, kind: "prestation" });
              toast(sv.kind === "produit" ? "Produit numérique ajouté" : "Prestation ajoutée");
              setSv({ name: "", desc: "", price: "", pricingType: "fixed", kind: "prestation", file: null }); await reload();
            } catch (e: any) { toast(e.message || "Enregistrement impossible"); }
          }}>Ajouter</button></div>
      </Sheet>}

      {prev && <Sheet title="Aperçu de l'accueil Client" close={() => setPrev(false)}>
        <Photo url={s.homePhoto} h={100} />
        <div className="hero blue"><h2>{s.welcomeTitle}</h2><p>{s.welcomeText}</p><span className="pill-btn">{s.welcomeButton}</span></div>
        <h2>Publicités</h2>{s.ads.map((a) => <div key={a.id} className="list-row">{a.title}</div>)}
        {s.news.filter((n) => n.status === "publiee").map((n) => <div key={n.id} className="list-row">📰 {n.t}</div>)}
      </Sheet>}
    </>
  );
}

/* G08 : paramètres de l'application (marque, couleurs, sections visibles, sécurité, mise à jour) */
function AppSettings({ s, user, toast, reload, back }: { s: Store; user: Profile; toast: (t: string) => void; reload: () => void; back: () => void }) {
  const [v, setV] = useState({ name: s.brand, slogan: s.slogan, p: s.colors.primary, d: s.colors.dark, a: s.colors.accent, sv: s.showServices, hw: s.showHow, ct: s.showContact, shape: s.cardShape });
  const [logo, setLogo] = useState<File | null>(null);
  const [payPhone, setPayPhone] = useState(s.payPhone);
  const [appDownloadUrl, setAppDownloadUrl] = useState(s.appDownloadUrl);
  const [push, setPush] = useState(true);
  const [upd, setUpd] = useState(false);
  const save = async () => {
    try {
      await act.saveBrand({ brand_name: v.name, slogan: v.slogan, color_primary: v.p, color_dark: v.d, color_accent: v.a, show_services: v.sv, show_how_it_works: v.hw, show_contact: v.ct, card_shape: v.shape }, logo);
      const { error } = await act.saveSettings({ pay_phone: payPhone.trim() || null, app_download_url: appDownloadUrl.trim() || null });
      if (error) throw error;
      toast("Modifications enregistrées"); reload();
    } catch (e: any) { toast(e.message); }
  };
  return (
    <div className="screen">
      <button className="back" onClick={back}>‹ Retour</button>
      <div className="card"><h2>Identité de la marque</h2>
        <Field label="Nom de la marque"><input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Field label="Slogan"><input value={v.slogan} onChange={(e) => setV({ ...v, slogan: e.target.value })} /></Field>
        <div className="row"><Logo url={logo ? URL.createObjectURL(logo) : s.logoUrl} /><button className="btn small second" onClick={() => pick(async (x) => setLogo(x), toast, "Logo prêt", "image/*")}>Changer le logo</button></div>
        <p className="small muted">Le même logo et le même nom s'affichent dans Nexo Client et Nexo Gestion.</p></div>
      <div className="card"><h2>Couleurs (partagées avec le Client)</h2>
        <div className="filters">
          <Field label="Principal"><input className="color-in" type="color" value={v.p} onChange={(e) => setV({ ...v, p: e.target.value })} /></Field>
          <Field label="Foncé"><input className="color-in" type="color" value={v.d} onChange={(e) => setV({ ...v, d: e.target.value })} /></Field>
          <Field label="Accent"><input className="color-in" type="color" value={v.a} onChange={(e) => setV({ ...v, a: e.target.value })} /></Field></div></div>
      <div className="card"><h2>Paiement et téléchargement</h2>
        <Field label="Numéro Orange Money (paiement manuel non intégré)"><input inputMode="tel" value={payPhone} onChange={(e) => setPayPhone(e.target.value)} placeholder="Numéro de paiement" /></Field>
        <p className="small muted">Ce numéro est enregistré dans les paramètres, mais il n'est pas utilisé par le paiement en ligne SebPay ni affiché dans le parcours de commande actuel.</p>
        <Field label="Lien de téléchargement de l'application"><input type="url" value={appDownloadUrl} onChange={(e) => setAppDownloadUrl(e.target.value)} placeholder="https://…" /></Field>
        <p className="small muted">Le numéro et le lien seront affichés dans NEXO CLIENT après enregistrement.</p>
      </div>
      <div className="card"><h2>Disposition de l'accueil</h2>
        <Field label="Forme des cartes"><select value={v.shape} onChange={(e) => setV({ ...v, shape: e.target.value })}><option value="arrondie">Arrondies</option><option value="carree">Carrées</option></select></Field></div>
      <div className="card"><h2>Sections visibles côté Client</h2>
        <div className="row between"><span className="bold">Afficher les services</span><Switch on={v.sv} set={(x) => setV({ ...v, sv: x })} /></div>
        <div className="row between"><span className="bold">Afficher « Comment ça marche ? »</span><Switch on={v.hw} set={(x) => setV({ ...v, hw: x })} /></div>
        <div className="row between"><span className="bold">Afficher le contact</span><Switch on={v.ct} set={(x) => setV({ ...v, ct: x })} /></div></div>
      <div className="card"><h2>Sécurité</h2>
        <button className="btn second" onClick={() => { localStorage.removeItem("cyber_pin_" + user.id); toast("Vous créerez un nouveau PIN au prochain lancement"); }}>Changer le PIN</button>
        <div className="row between"><span className="bold">Notifications push</span><Switch on={push} set={setPush} /></div></div>
      <div className="card"><h2>Mise à jour</h2><p className="muted">Version 1.0.0</p>
        <button className="btn second" onClick={() => setUpd(true)}>Vérifier les mises à jour</button>{upd && <div className="uptodate">Votre application est à jour</div>}</div>
      <button className="btn" onClick={save}>Enregistrer les modifications</button>
    </div>
  );
}

/* ================= 4. CONNEXION, PIN, NEXO CLIENT ET APPLICATION ================= */
function Pin({ title, heading, sub, err, ini, onCode, forgot }: {
  title: string; ini: string; heading: string; sub: string; err: string; onCode: (c: string) => Promise<void>; forgot: () => void;
}) {
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const press = (d: string) => {
    if (checking) return;
    const next = d === "<" ? code.slice(0, -1) : (code + d).slice(0, 4);
    setCode(next);
    if (next.length === 4) {
      setChecking(true);
      window.setTimeout(() => {
        void (async () => {
          try {
            await onCode(next);
          } catch (error) {
            console.error("NEXO: erreur inattendue pendant la vérification du PIN", error);
          } finally {
            setCode("");
            setChecking(false);
          }
        })();
      }, 150);
    }
  };
  return (
    <div className="pin">
      <Logo url={brand.logo} />
      <h2>{title}</h2>
      <div className="avatar">{ini}</div>
      <h1>{heading}</h1>
      <p className="muted">{sub}</p>
      <div className="dots-pin">{[0, 1, 2, 3].map((i) => <i key={i} className={i < code.length ? "on" : ""} />)}</div>
      {err && <p style={{ color: "var(--danger)", fontWeight: 700 }}>{err}</p>}
      <div className="pad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "<"].map((d, i) =>
          d ? <button key={i} onClick={() => press(d)}>{d === "<" ? "⌫" : d}</button> : <span key={i} />)}
      </div>
      <button className="back" onClick={forgot}>PIN oublié ?</button>
    </div>
  );
}

function PinGate({ user, title, ok, logout }: { user: Profile; title: string; ok: () => void; logout: () => void }) {
  const key = "cyber_pin_" + user.id;
  const [stored] = useState(localStorage.getItem(key));
  const [err, setErr] = useState("");
  const name = user.first_name || "";
  const onCode = async (code: string) => {
    if (!stored) { setErr("Aucun code PIN enregistré. Reconnectez-vous pour en créer un nouveau."); return; }
    const valid = await verifyPin(user.id, code, stored);
    if (!valid) { setErr("Code incorrect"); return; }
    if (!stored.startsWith("pbkdf2$")) {
      const upgraded = await hashPin(user.id, code);
      localStorage.setItem(key, upgraded);
    }
    ok();
  };
  return (
    <Pin title={title} err={err} onCode={onCode} ini={(user.first_name || user.phone || "C")[0].toUpperCase()}
      heading={`Bon retour, ${name} 👋`}
      sub="Saisissez votre code PIN pour continuer"
      forgot={() => { localStorage.removeItem(key); logout(); }} />
  );
}

type PhoneCountry = { code: string; name: string; dialCode: string; flag: string };
const FALLBACK_PHONE_COUNTRIES: PhoneCountry[] = [
  { code: "BF", name: "Burkina Faso", dialCode: "+226", flag: "🇧🇫" },
  { code: "CI", name: "Côte d’Ivoire", dialCode: "+225", flag: "🇨🇮" },
  { code: "ML", name: "Mali", dialCode: "+223", flag: "🇲🇱" },
  { code: "SN", name: "Sénégal", dialCode: "+221", flag: "🇸🇳" },
  { code: "TG", name: "Togo", dialCode: "+228", flag: "🇹🇬" },
  { code: "BJ", name: "Bénin", dialCode: "+229", flag: "🇧🇯" },
  { code: "NE", name: "Niger", dialCode: "+227", flag: "🇳🇪" },
  { code: "GH", name: "Ghana", dialCode: "+233", flag: "🇬🇭" },
  { code: "NG", name: "Nigeria", dialCode: "+234", flag: "🇳🇬" },
  { code: "FR", name: "France", dialCode: "+33", flag: "🇫🇷" },
  { code: "US", name: "États-Unis", dialCode: "+1", flag: "🇺🇸" },
  { code: "GB", name: "Royaume-Uni", dialCode: "+44", flag: "🇬🇧" },
];
function PublicHome({ onAuth }: { onAuth: () => void }) {
  const { s, err } = useCyber("client", "public-home", true);
  const services = s.services.filter((item) => item.active);
  return <div className="screen">
    <header className="row between" style={{ alignItems: "center", marginBottom: 18 }}>
      <div className="row" style={{ alignItems: "center", gap: 10 }}>
        <Logo url={s.logoUrl || brand.logo} />
        <div><b>{s.brand}</b><div className="small muted">{s.slogan}</div></div>
      </div>
      <button className="btn small second" onClick={onAuth}>Connexion</button>
    </header>
    <section className="hero">
      <h1>{s.welcomeTitle || "Bienvenue chez NEXO"}</h1>
      <p>{s.welcomeText || "Services et produits"}</p>
      <button className="btn" onClick={onAuth}>Créer un compte / Se connecter</button>
    </section>
    <section style={{ marginTop: 24 }}>
      <h2>{s.catalogTitle || "Nos services et produits"}</h2>
      <p className="small muted">{s.catalogDescription || "Nos services et produits"}</p>
      {err && <p className="small muted">Catalogue momentanément indisponible. Réessayez dans un instant.</p>}
      {services.length === 0 ? <p className="muted small">Nos services seront bientôt disponibles.</p> :
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))", gap: 12 }}>
          {services.map((item) => <article className="card" key={item.id}>
            <div style={{ fontSize: 28, marginBottom: 8 }}>{item.icon || "✦"}</div>
            <b>{item.name}</b>
            {item.desc && <p className="small muted">{item.desc}</p>}
            <span className="small muted">{item.kind === "produit" ? "Produit" : "Prestation"}</span>
            <button className="btn small second" style={{ marginTop: 10 }} onClick={onAuth}>Commander</button>
          </article>)}
        </div>}
    </section>
    <section className="home-news-secondary" style={{ marginTop: 18 }}>
      <div className="tech-section-title"><h2>Actualités</h2><span>À la une</span></div>
      <HomeNewsCarousel news={s.news} />
    </section>
    <section className="card" style={{ marginTop: 18 }}>
      <h2>Un compte pour profiter de NEXO</h2>
      <p className="small muted">Créez votre compte pour commander, échanger avec notre équipe, suivre vos commandes et retrouver vos documents.</p>
      <button className="btn" onClick={onAuth}>Créer mon compte</button>
    </section>
  </div>;
}

function Login({ toast, allowSignup, onBack, initialSignup = false }: { toast: (t: string) => void; allowSignup: boolean; onBack?: () => void; initialSignup?: boolean }) {
  const [up, setUp] = useState(initialSignup);
  const [f, setF] = useState({ phone: "", password: "", first: "", last: "" });
  const [referralCode, setReferralCode] = useState(() => new URLSearchParams(window.location.search).get("parrain")?.trim().toUpperCase() || "");
  const [countries, setCountries] = useState<PhoneCountry[]>(FALLBACK_PHONE_COUNTRIES);
  const [countryCode, setCountryCode] = useState("BF");
  const [eye, setEye] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  useEffect(() => {
    let active = true;
    const loadCountries = async () => {
      try {
        const cached = localStorage.getItem("cyber_phone_countries_v1");
        if (cached) {
          const parsed = JSON.parse(cached) as PhoneCountry[];
          if (Array.isArray(parsed) && parsed.length > 150 && active) setCountries(parsed);
        }
        const response = await fetch("https://restcountries.com/v3.1/all?fields=name,cca2,idd,flag");
        if (!response.ok) throw new Error("Liste des pays indisponible");
        const data = await response.json() as Array<{ name?: { common?: string }; cca2?: string; idd?: { root?: string; suffixes?: string[] }; flag?: string }>;
        const list = data.flatMap((item) => {
          const root = item.idd?.root || "";
          const suffix = item.idd?.suffixes?.[0] || "";
          const dialCode = root + suffix;
          if (!item.cca2 || !item.name?.common || !/^\\+\\d{1,4}$/.test(dialCode)) return [];
          return [{ code: item.cca2, name: item.name.common, dialCode, flag: item.flag || "🌐" }];
        }).sort((a, b) => a.name.localeCompare(b.name, "fr"));
        if (active && list.length > 150) {
          setCountries(list);
          try { localStorage.setItem("cyber_phone_countries_v1", JSON.stringify(list)); } catch { /* Cache facultatif. */ }
        }
      } catch {
        // Garder la liste de secours : l'inscription reste possible même sans accès à la liste mondiale.
      }
    };
    void loadCountries();
    return () => { active = false; };
  }, []);
  const selectedCountry = countries.find((country) => country.code === countryCode) || FALLBACK_PHONE_COUNTRIES[0];
  const digits = f.phone.replace(/\\D/g, "");
  const fullPhone = selectedCountry.dialCode + digits;
  const fullDigits = fullPhone.replace(/\\D/g, "");
  const valid = fullDigits.length >= 6 && fullDigits.length <= 15 && f.password.length >= 6
    && (!up || (f.first.trim().length > 0 && f.last.trim().length > 0));
  const go = async () => {
    setFormError("");
    if (!valid) {
      setFormError(up ? "Remplissez le prénom, le nom, un numéro international valide et un mot de passe d'au moins 6 caractères." : "Vérifiez le pays, le numéro et le mot de passe.");
      return;
    }
    setBusy(true);
    try {
      if (up && referralCode.trim()) localStorage.setItem("cyber_pending_referral_code", referralCode.trim().toUpperCase());
      const r = up ? await signUp(fullPhone, f.password, f.first, f.last, referralCode.trim().toUpperCase()) : await signIn(fullPhone, f.password);
      if (r.error) { if (up) localStorage.removeItem("cyber_pending_referral_code"); throw r.error; }
      if (up && r.data.user?.identities?.length === 0) {
        throw new Error("Un compte existe déjà avec ce numéro. Revenez à Connexion.");
      }
      if (up && !r.data.session) {
        setFormError("Le compte a été créé, mais aucune session n'a été ouverte. Revenez à Connexion et essayez de vous connecter.");
      } else if (up) {
        toast("Compte créé avec succès.");
      }
    } catch (e: any) {
      const message = String(e?.message || "Une erreur est survenue pendant la création du compte.");
      setFormError(message.includes("Invalid login") ? "Numéro ou mot de passe incorrect."
        : message.includes("User already registered") ? "Un compte existe déjà avec ce numéro. Connectez-vous."
        : message.includes("Database error saving new user") ? "La création du compte a été bloquée par la base de données. L'administrateur doit vérifier la configuration des profils."
        : message);
    } finally {
      setBusy(false);
    }
  };
  const on = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setF({ ...f, [k]: e.target.value });
    setFormError("");
  };
  return (
    <div className="screen login-screen">
      <div className="login-heading"><Logo url="/nexo-icon.svg" /><div><div className="brand">{brand.name}</div><div className="muted small">{allowSignup ? "Espace client" : "Espace privé d'administration"}</div></div></div>
      {allowSignup && onBack && <button className="back" onClick={onBack}>‹ Retour à l’accueil</button>}
      <h1>{up ? "Créer mon compte" : "Connexion"}</h1>
      {!configured && <div className="notice">Le service de connexion n'est pas configuré. Réessayez plus tard.</div>}
      {!allowSignup && <div className="notice">Accès privé : les comptes administrateurs sont créés par le responsable. Il n'y a pas d'inscription publique dans Gestion.</div>}
      {up && <><Field label="Prénom"><input autoComplete="given-name" value={f.first} onChange={on("first")} placeholder="Votre prénom" /></Field><Field label="Nom"><input autoComplete="family-name" value={f.last} onChange={on("last")} placeholder="Votre nom" /></Field></>}
      {up && <Field label="Code de parrainage (facultatif)"><input autoCapitalize="characters" value={referralCode} onChange={(event) => setReferralCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12))} placeholder="Code reçu d’un proche" /></Field>}
      <Field label="Pays et indicatif téléphonique">
        <select value={countryCode} onChange={(e) => { setCountryCode(e.target.value); setFormError(""); }} aria-label="Choisir le pays et l'indicatif" style={{ width: "100%" }}>
          {countries.map((country) => <option key={country.code} value={country.code}>{country.flag} {country.name} ({country.dialCode})</option>)}
        </select>
      </Field>
      <Field label="Numéro de téléphone">
        <div className="row"><span className="chip" style={{ whiteSpace: "nowrap", flex: "0 0 auto" }}>{selectedCountry.dialCode}</span><input style={{ minWidth: 0, flex: 1 }} inputMode="numeric" autoComplete="tel-national" value={f.phone} onChange={on("phone")} placeholder="Votre numéro sans indicatif" /></div>
      </Field>
      <Field label="Mot de passe"><div className="row"><input autoComplete={up ? "new-password" : "current-password"} type={eye ? "text" : "password"} value={f.password} onChange={on("password")} placeholder="6 caractères minimum" />
        <button type="button" className="icon-btn" aria-label="Afficher ou masquer le mot de passe" onClick={() => setEye(!eye)}>👁</button></div></Field>
      {formError && <div className="form-error" role="alert">{formError}</div>}
      <button className="btn" disabled={busy || !valid} onClick={go}>{busy ? "Veuillez patienter…" : up ? "Créer mon compte" : "Se connecter"}</button>
      {allowSignup && <button type="button" className="back" onClick={() => { setUp(!up); setFormError(""); }}>{up ? "J'ai déjà un compte" : "Créer un compte"}</button>}
      {allowSignup && <p className="muted small" style={{ textAlign: "center" }}>Inscription ouverte aux numéros de téléphone du monde entier.</p>}
    </div>
  );
}

/* ================= NEXO CLIENT ================= */
function ComposerIcon({ name }: { name: "mic" | "paperclip" | "send" | "stop" }) {
  const common = { width: 21, height: 21, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  if (name === "mic") return <svg {...common}><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3m-4 0h8" /></svg>;
  if (name === "paperclip") return <svg {...common}><path d="m8 12.5 7.1-7.1a3.2 3.2 0 0 1 4.5 4.5l-9.2 9.2a5 5 0 0 1-7.1-7.1l9.2-9.2" /></svg>;
  if (name === "stop") return <svg {...common}><rect x="6" y="6" width="12" height="12" rx="2" /></svg>;
  return <svg {...common}><path d="M12 19V5m-6 6 6-6 6 6" /></svg>;
}
function VoiceRecorder({ onSend, toast, successMessage = "Message vocal envoyé." }: { onSend: (file: File) => Promise<void>; toast: (message: string) => void; successMessage?: string }) {
  const [recording, setRecording] = useState(false); const [busy, setBusy] = useState(false);
  const recorderRef = React.useRef<MediaRecorder | null>(null); const chunksRef = React.useRef<Blob[]>([]);
  const streamRef = React.useRef<MediaStream | null>(null); const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { toast("Enregistrement vocal non pris en charge par ce navigateur."); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); streamRef.current = stream;
      const preferred = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, preferred ? { mimeType: preferred } : undefined); chunksRef.current = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = async () => {
        if (timerRef.current) clearTimeout(timerRef.current); stream.getTracks().forEach((track) => track.stop()); streamRef.current = null;
        const rawType = recorder.mimeType || chunksRef.current[0]?.type || "audio/webm";
        const type = rawType.startsWith("audio/mp4") ? "audio/mp4" : rawType.startsWith("audio/mpeg") ? "audio/mpeg" : "audio/webm";
        const blob = new Blob(chunksRef.current, { type }); const extension = type === "audio/mp4" ? "mp4" : type === "audio/mpeg" ? "mp3" : "webm";
        const file = new File([blob], "message-vocal-" + Date.now() + "." + extension, { type });
        if (!file.size) { toast("Enregistrement vide. Réessayez."); setRecording(false); return; }
        setBusy(true); try { await onSend(file); toast(successMessage); } catch (error: any) { toast(error?.message || "Impossible d'envoyer le message vocal."); } finally { setBusy(false); setRecording(false); }
      };
      recorderRef.current = recorder; recorder.start(); setRecording(true); timerRef.current = setTimeout(() => recorder.state === "recording" && recorder.stop(), 60000);
    } catch (error: any) { streamRef.current?.getTracks().forEach((track) => track.stop()); streamRef.current = null; toast(error?.name === "NotAllowedError" ? "Autorisez le micro dans les réglages du navigateur." : "Accès au microphone impossible."); }
  };
  const stop = () => { if (recorderRef.current?.state === "recording") recorderRef.current.stop(); };
  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); if (recorderRef.current?.state === "recording") recorderRef.current.stop(); streamRef.current?.getTracks().forEach((track) => track.stop()); }, []);
  return <button className="icon-btn" disabled={busy} aria-label={recording ? "Arrêter l'enregistrement" : "Enregistrer un message vocal"} title={recording ? "Arrêter et envoyer" : "Enregistrer un message vocal"} onClick={recording ? stop : start}>{busy ? "…" : recording ? <ComposerIcon name="stop" /> : <ComposerIcon name="mic" />}</button>;
}
function VoicePlayer({ path }: { path: string }) {
  const [url, setUrl] = useState(""); const [error, setError] = useState(false);
  useEffect(() => { let active = true; downloadUrl(path).then((value) => { if (active) setUrl(value); }).catch(() => { if (active) setError(true); }); return () => { active = false; }; }, [path]);
  if (error) return <span className="small muted">Audio indisponible</span>;
  return url ? <audio controls preload="none" src={url} style={{ maxWidth: "100%", width: "240px" }}>Votre navigateur ne peut pas lire cet audio.</audio> : <span className="small muted">Chargement du vocal…</span>;
}

function Client({ s, user, toast, reload, guest = false, onAuth }: { s: Store; user: Profile; toast: (t: string) => void; reload: () => void; guest?: boolean; onAuth?: (signup?: boolean) => void }) {
  const [tab, setTab] = useState(() => {
    const pendingCheckout = localStorage.getItem("cyber_checkout_after_auth") === "1";
    if (pendingCheckout) {
      localStorage.removeItem("cyber_checkout_after_auth");
      sessionStorage.setItem("cyber_checkout_after_auth", "1");
      return 3;
    }
    if (guest) return 0;
    const fromPayment = sessionStorage.getItem("cyber_open_orders_after_payment") === "1";
    if (fromPayment) sessionStorage.removeItem("cyber_open_orders_after_payment");
    return fromPayment ? 1 : 0;
  });
  const [loyaltyCard, setLoyaltyCard] = useState<{id:string;cycle_number:number;stamp_count:number;status:string}|null>(null);
  const [loyaltyCardLoading, setLoyaltyCardLoading] = useState(true);
  const [loyaltyGiftBusy, setLoyaltyGiftBusy] = useState(false);
  const [homePushEnabled, setHomePushEnabled] = useState(false);
  const [homePushChecked, setHomePushChecked] = useState(false);
  const [homePushBusy, setHomePushBusy] = useState(false);
  useEffect(() => {
    if (guest) { setHomePushChecked(false); return; }
    if (Capacitor.isNativePlatform()) { setHomePushEnabled(!!localStorage.getItem("cyber_push_token_" + user.id)); setHomePushChecked(true); return; }
    let active = true;
    void hasWebPushSubscription(user.id, "client").then((enabled) => {
      if (active) { setHomePushEnabled(enabled); setHomePushChecked(true); }
    }).catch(() => { if (active) setHomePushChecked(true); });
    return () => { active = false; };
  }, [guest, user.id]);
  const activateHomePush = async () => {
    if (homePushBusy || homePushEnabled) return;
    setHomePushBusy(true);
    try {
      if (Capacitor.isNativePlatform()) {
        if (import.meta.env.VITE_FCM_ENABLED !== "true") throw new Error("Les notifications Android ne sont pas encore configurées.");
        const { PushNotifications } = await import("@capacitor/push-notifications");
        const permission = await PushNotifications.requestPermissions();
        if (permission.receive !== "granted") throw new Error("Autorisation des notifications refusée.");
        await PushNotifications.addListener("registration", async (token) => {
          try {
            await savePushToken(token.value, user.id);
            localStorage.setItem("cyber_push_token_" + user.id, token.value);
            setHomePushEnabled(true);
            toast("Notifications NEXO activées.");
          } catch { toast("Impossible d’enregistrer cet appareil."); }
        });
        await PushNotifications.register();
        return;
      }
      await registerWebPush(user.id, "client");
      setHomePushEnabled(true);
      window.dispatchEvent(new CustomEvent("cyber-push-state-change", { detail: { enabled: true } }));
      toast("Notifications NEXO activées sur cet appareil.");
    } catch (error: any) {
      toast(error?.message || "Impossible d’activer les notifications.");
    } finally {
      setHomePushBusy(false);
    }
  };

  useEffect(() => {
    const syncPushState = (event: Event) => {
      const detail = (event as CustomEvent<{ enabled?: boolean }>).detail;
      if (typeof detail?.enabled === "boolean") setHomePushEnabled(detail.enabled);
    };
    window.addEventListener("cyber-push-state-change", syncPushState);
    return () => window.removeEventListener("cyber-push-state-change", syncPushState);
  }, []);
  useEffect(() => {
    if (guest) { setLoyaltyCard(null); setLoyaltyCardLoading(false); return; }
    let alive = true;
    setLoyaltyCardLoading(true);
    void sb.from("cyber_loyalty_cards")
      .select("id,cycle_number,stamp_count,status")
      .eq("client_id", user.id)
      .in("status", ["collecting","reward_available","gift_requested"])
      .order("cycle_number", { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) console.warn("Carte de fidélité NEXO:", error.message);
        setLoyaltyCard(data || null);
        setLoyaltyCardLoading(false);
      });
    return () => { alive = false; };
  }, [guest, user.id, tab, s.orders, s.notifications]);
  const requestLoyaltyGift = async (rewardType: "letter" | "cv" | "typing") => {
    if (loyaltyGiftBusy) return;
    setLoyaltyGiftBusy(true);
    try {
      const { data, error } = await sb.rpc("request_cyber_loyalty_gift", { p_reward_type: rewardType });
      if (error) throw error;
      const created = Array.isArray(data) ? data[0] : data;
      toast("Votre cadeau est enregistré dans vos commandes : " + (created?.order_number || ""));
      await reload();
      setTab(1);
      if (created?.order_number) setOpen(created.order_number);
    } catch (error: any) {
      toast(error?.message || "Impossible d’enregistrer votre cadeau.");
    } finally {
      setLoyaltyGiftBusy(false);
    }
  };
  const discussionReturnTab = useRef(0);
  const previousTab = useRef(tab);
  useEffect(() => {
    if (tab === 2 && previousTab.current !== 2) discussionReturnTab.current = previousTab.current;
    previousTab.current = tab;
  }, [tab]);
  const [open, setOpen] = useState<string | null>(() => {
    const orderId = sessionStorage.getItem("cyber_payment_order_id");
    if (orderId) sessionStorage.removeItem("cyber_payment_order_id");
    return orderId || null;
  });
  const [deleteMenuOrder, setDeleteMenuOrder] = useState<string | null>(null);
  const [deleteConfirmOrder, setDeleteConfirmOrder] = useState<{ id: string; number: string; status: Status } | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggered = useRef(false);
  const beginCancelledLongPress = (orderId: string) => {
    longPressTriggered.current = false;
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
    longPressTimer.current = setTimeout(() => {
      longPressTriggered.current = true;
      setDeleteMenuOrder(orderId);
    }, 550);
  };
  const endCancelledLongPress = () => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
    longPressTimer.current = null;
  };
  const removeCancelledOrder = async (orderId: string, number: string) => {
    try {
      await act.hideCancelledOrder(orderId);
      if (open === number) setOpen(null);
      if (messageOrderNum === number) setMessageOrderNum(null);
      setDeleteMenuOrder(null);
      await reload();
      toast("Commande et discussion supprimées de votre liste.");
    } catch (error: any) {
      toast(error?.message || "Impossible de supprimer cette commande.");
    }
  };
  const [cart, setCart] = useState<number[]>(() => {
    try { const saved = JSON.parse(localStorage.getItem("cyber_cart_v1") || "[]"); return Array.isArray(saved) ? saved.filter((id) => Number.isInteger(id)) : []; } catch { return []; }
  });
  const [cartQty, setCartQty] = useState<Record<number, number>>(() => {
    try { const saved = JSON.parse(localStorage.getItem("cyber_cart_qty_v1") || "{}"); return saved && typeof saved === "object" ? saved : {}; } catch { return {}; }
  });
  const [quantityDraft, setQuantityDraft] = useState<Record<number, string>>({});
  const [checkout, setCheckout] = useState(() => {
    const pending = sessionStorage.getItem("cyber_checkout_after_auth") === "1";
    if (pending) sessionStorage.removeItem("cyber_checkout_after_auth");
    return pending;
  });
  useEffect(() => {
    try {
      localStorage.setItem("cyber_cart_v1", JSON.stringify(cart));
      localStorage.setItem("cyber_cart_qty_v1", JSON.stringify(cartQty));
    } catch { /* Le panier reste utilisable même si le stockage local est indisponible. */ }
  }, [cart, cartQty]);
  const [sheet, setSheet] = useState<string | false>(false);
  const [hidden, setHidden] = useState(true);
  const [ad, setAd] = useState(0);
  const adTouchStart = useRef<number | null>(null);
  const [sentOrderNum, setSentOrderNum] = useState<string | null>(null);
  const [filter, setFilter] = useState<"tous" | Status>("tous");
  const [msg, setMsg] = useState("");
  const [orderReplyTo, setOrderReplyTo] = useState<{ author: string; text: string } | null>(null);
  const [messageOrderNum, setMessageOrderNum] = useState<string | null>(null);
  const [supportOpen, setSupportOpen] = useState(false);
  const [orderAssistantBusy, setOrderAssistantBusy] = useState(false);

  useEffect(() => {
    if (guest || !Capacitor.isNativePlatform() || import.meta.env.VITE_FCM_ENABLED !== "true") return;
    let active = true;
    let handles: { remove: () => Promise<void> }[] = [];
    void import("@capacitor/push-notifications").then(async ({ PushNotifications }) => {
      const received = await PushNotifications.addListener("pushNotificationReceived", () => {
        if (active) void reload();
      });
      const opened = await PushNotifications.addListener("pushNotificationActionPerformed", () => {
        if (!active) return;
        void reload();
        setSheet("notifications");
      });
      if (!active) {
        void received.remove();
        void opened.remove();
        return;
      }
      handles = [received, opened];
    }).catch((error) => console.error("NEXO Android notification listeners:", error));
    return () => {
      active = false;
      handles.forEach((handle) => { void handle.remove(); });
    };
  }, [user.id, reload]);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelRequest, setCancelRequest] = useState<{ id: string; status: string; reason: string } | null>(null);
  const [orderReview, setOrderReview] = useState<{ rating: number; comment: string; created_at: string } | null>(null);
  const [reviewDraft, setReviewDraft] = useState({ rating: 5, comment: "" });
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewSaving, setReviewSaving] = useState(false);
  const [reviewConsent, setReviewConsent] = useState(false);
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null);
  const paymentReturnHandled = useRef(false);
  useEffect(() => {
    const handlePaymentReturn = () => {
      if (paymentReturnHandled.current) return;
      const url = new URL(window.location.href);
      const paymentResult = url.searchParams.get("payment");
      if (paymentResult !== "return" && paymentResult !== "cancel") return;
      paymentReturnHandled.current = true;
      const orderId = url.searchParams.get("order_id") || "";
      const sessionId = url.searchParams.get("checkout_session_id") || "";
      const returnToken = url.searchParams.get("return_token") || "";
      url.searchParams.delete("payment");
      url.searchParams.delete("order_id");
      url.searchParams.delete("checkout_session_id");
      url.searchParams.delete("return_token");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
      if (orderId) { setTab(1); setOpen(orderId); }
      if (!orderId && !returnToken) {
        void reload();
        toast("Retour du paiement incomplet. Vérifiez votre commande.");
        return;
      }
      // Le justificatif signé permet de vérifier le retour même si le navigateur a perdu la session.
      // Sur une session encore active, il ouvre aussi la commande directement dans NEXO.
      void (async () => {
        try {
          const result = await act.verifySebpayPayment(orderId, sessionId || undefined, returnToken || undefined, paymentResult);
          await reload();
          toast(result.paid
            ? "Paiement confirmé. Votre commande est ouverte."
            : paymentResult === "cancel"
              ? "Paiement non terminé. Votre commande est ouverte, vous pouvez reprendre plus tard."
              : "Paiement en vérification. Ne payez pas une deuxième fois.");
        } catch (error: any) {
          await reload();
          toast(error?.message || "Vérification impossible. Réessayez depuis votre commande.");
        }
      })();
    };
    handlePaymentReturn();
    // Reprendre aussi le retour lorsque le navigateur restaure l'application depuis son cache.
    window.addEventListener("pageshow", handlePaymentReturn);
    return () => window.removeEventListener("pageshow", handlePaymentReturn);
  }, []);

  const me = `${user.first_name ?? ""} ${user.last_name ?? ""}`.trim() || user.phone || "Client";
  const ini = me.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const mine = s.orders;
  // Les discussions des commandes annulées restent visibles afin que le client puisse les supprimer par appui long.
  const messageOrders = mine;
  const wall = localStorage.getItem("cyber_wall");
  const notificationInit = useRef(false);
  const seenNotificationIds = useRef(new Set<string>());
  useEffect(() => {
    const badgeApi = navigator as any;
    if (s.unread > 0 && typeof badgeApi.setAppBadge === "function") {
      void badgeApi.setAppBadge(s.unread).catch(() => undefined);
    } else if (s.unread === 0 && typeof badgeApi.clearAppBadge === "function") {
      void badgeApi.clearAppBadge().catch(() => undefined);
    }
    if (!notificationInit.current) {
      s.notifications.forEach((n) => seenNotificationIds.current.add(n.id));
      notificationInit.current = true;
      return;
    }
    const ready = s.notifications.filter((n) => !seenNotificationIds.current.has(n.id));
    ready.forEach((n) => seenNotificationIds.current.add(n.id));
    const soundEnabled = localStorage.getItem("cyber_notifications_sound_" + user.id) !== "false";
    if (ready.length && soundEnabled) {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const audio = new AudioCtx();
          void audio.resume().then(() => {
            const oscillator = audio.createOscillator();
            const gain = audio.createGain();
            oscillator.type = "sine"; oscillator.frequency.value = 880;
            gain.gain.value = 0.08;
            oscillator.connect(gain); gain.connect(audio.destination);
            oscillator.onended = () => { void audio.close(); };
            oscillator.start(); oscillator.stop(audio.currentTime + 0.18);
          }).catch(() => undefined);
        }
      } catch { /* Son désactivé ou non pris en charge par le navigateur. */ }
    }
  }, [s.notifications, s.unread]);
  const [q, setQ] = useState("");
  const [catalogCategory, setCatalogCategory] = useState("tout");
  const [homeSearch, setHomeSearch] = useState("");
  const [dates, setDates] = useState({ from: "", to: "" });
  const adList = [
    ...s.ads.filter((a) => a.active).map((a) => ({ title: a.title, image: a.image })),
    ...s.news.filter((n) => n.status === "publiee").map((n) => ({ title: n.t, image: n.img })),
  ];
  useEffect(() => { const t = setInterval(() => s.autoplay && setAd((a) => (a + 1) % (adList.length || 1)), (s.interval || 4) * 1000); return () => clearInterval(t); }, [adList.length]);

  const cartItems = s.services.filter((x) => cart.includes(x.id));
  // La recherche Catégories reprend exactement la logique de l'accueil : correspondance partielle dans nom + description.
  // Le CV autonome se crée dans l'outil dédié et ne doit jamais apparaître comme prestation du catalogue.
  const isAutonomousCvService = (item: Service) => /^(cv autonome|cv en ligne|cv créé par le client)$/.test(normalizeSearchText(item.name).trim());
  const catalogSearchResults = q.trim()
    ? s.services.filter((item) => item.active && !isAutonomousCvService(item) && normalizeSearchText(`${item.name} ${item.desc}`).includes(normalizeSearchText(q))).slice(0, 8)
    : [];
  const catalogServices = s.services.filter((item) => {
    const categoryMatch = catalogCategory === "tout" || item.category === catalogCategory || (catalogCategory === "materiel_informatique" && item.kind === "materiel");
    const searchMatch = !q.trim() || normalizeSearchText(`${item.name} ${item.desc}`).includes(normalizeSearchText(q));
    return item.active && !s.hiddenCatalogCategories.includes(item.category || "secretariat_documents") && !isAutonomousCvService(item) && (q.trim() ? searchMatch : categoryMatch);
  });
  const discountedPrice = (price: number) => Math.floor(price * (100 - s.discountPercent) / 100);
  const toggleCart = (id: number) => {
    // Une prestation = une commande et une discussion dédiées.
    // Un second clic sur la prestation sélectionnée la retire, sans relancer le formulaire.
    if (cart.includes(id)) {
      setCart([]);
      setCartQty({});
      setQuantityDraft({});
      setCheckout(false);
      try {
        localStorage.setItem("cyber_cart_v1", "[]");
        localStorage.setItem("cyber_cart_qty_v1", "{}");
      } catch { /* stockage local facultatif */ }
      toast("Prestation retirée.");
      return;
    }
    setCart([id]);
    setCartQty({ [id]: 1 });
    setQuantityDraft({});
    try {
      localStorage.setItem("cyber_cart_v1", JSON.stringify([id]));
      localStorage.setItem("cyber_cart_qty_v1", JSON.stringify({ [id]: 1 }));
    } catch { /* stockage local facultatif */ }
    if (guest) {
      try { sessionStorage.setItem("cyber_checkout_after_auth", "1"); } catch { /* stockage indisponible */ }
      setSheet(false);
      onAuth?.(false);
      return;
    }
    setCheckout(true);
  };

  // Ancien accès au panier : il ne doit jamais fusionner plusieurs prestations.
  const startCheckout = () => {
    if (cart.length === 0) { toast("Votre panier est vide."); return; }
    if (cart.length > 1) { toast("Une commande distincte est nécessaire pour chaque prestation."); return; }
    if (guest) {
      try { sessionStorage.setItem("cyber_checkout_after_auth", "1"); } catch { /* stockage indisponible */ }
      setSheet(false);
      onAuth?.(false);
      return;
    }
    setCheckout(true);
  };

  const send = async () => {
    try {
      const orderNum = await act.placeOrder(cartItems, "", user.id, cartQty, { method: "digital" });
      setCart([]); setCartQty({}); setCheckout(false); setSentOrderNum(orderNum); setMessageOrderNum(orderNum); setTab(2);
      await reload();
      toast("Commande créée. Ajoutez vos explications et vos fichiers dans la messagerie de cette commande.");
    } catch (e: any) { toast(e.message || "Erreur"); }
  };

  const detail = mine.find((o) => o.num === open || o.id === open);
  useEffect(() => {
    let active = true;
    setCancelRequest(null);
    if (detail?.id) {
      void sb.from("cyber_order_cancellation_requests").select("id,status,reason").eq("order_id", detail.id).maybeSingle()
        .then(({ data, error }) => {
          if (!active) return;
          if (error) { console.warn("NEXO cancellation request:", error.message); return; }
          setCancelRequest(data || null);
        });
    }
    return () => { active = false; };
  }, [detail?.id]);
  useEffect(() => {
    if (!detail || detail.status !== "terminee") { setOrderReview(null); return; }
    let active = true;
    setReviewLoading(true);
    void sb.from("cyber_order_reviews").select("rating,comment,created_at").eq("order_id", detail.id).maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) toast(error.message || "Impossible de charger votre avis.");
        setOrderReview(data ? { rating: Number(data.rating), comment: data.comment || "", created_at: data.created_at } : null);
        setReviewLoading(false);
      });
    return () => { active = false; };
  }, [detail?.id, detail?.status]);
  const pendingOrders = mine.filter((o) => o.status !== "terminee" && o.status !== "annulee");
  const pendingTotal = sum(pendingOrders.filter((o) => o.priceFinalized).map((o) => o.total));
  const recentOrder = [...mine].sort((x, y) => +new Date(y.iso) - +new Date(x.iso))[0];

  const body = () => {
    if (tab === 6) return <FreemiumPlans userId={guest ? "" : user.id} guest={guest} onAuth={() => onAuth?.(true)} onBack={() => setTab(0)} />;
    if (tab === 7) return <Suspense fallback={<div className="messages-fullscreen">Chargement du générateur de CV…</div>}><LazyCVBuilder userId={guest ? "" : user.id} guest={guest} services={s.services} onAuth={() => onAuth?.(true)} onBack={() => setTab(0)} onAdminRequest={() => { const adminCv = s.services.find((service) => service.active && service.kind === "prestation" && /cv.*administration|administration.*cv/i.test(service.name)); if (!adminCv) { toast("La prestation « CV réalisé par l’administration » doit être créée et tarifée dans NEXO GESTION."); setTab(3); return; } setCart((items) => items.includes(adminCv.id) ? items : [...items, adminCv.id]); setCartQty((current) => ({ ...current, [adminCv.id]: 1 })); setTab(3); if (guest) { try { sessionStorage.setItem("cyber_checkout_after_auth", "1"); } catch { /* stockage indisponible */ } onAuth?.(false); } else { setCheckout(true); } }} onOpenOrder={async (number) => { await reload(); setTab(1); setOpen(number); }} /></Suspense>;
    if (tab === 8) return <Suspense fallback={<div className="screen">Chargement de votre bibliothèque…</div>}><LazyPersonalLibrary userId={guest ? "" : user.id} guest={guest} onAuth={() => onAuth?.(false)} toast={toast} onBack={() => setTab(0)} onOpenOrder={(orderId) => { setTab(1); setOpen(orderId); void reload(); }} /></Suspense>;
    if (tab === 5) return <div className="screen document-tools-screen"><Suspense fallback={<div>Chargement des outils documents…</div>}><LazyDocumentTools onBack={() => setTab(0)} toast={toast} logo={brand.logo} brandName={brand.name} slogan={s.slogan} onAuth={() => onAuth?.(false)} /></Suspense></div>;
    if (detail) return (
      <div className="screen client-order-detail-screen">
        <button className="back order-detail-back" onClick={() => setOpen(null)}>‹ Mes commandes</button>
        <div className="order-detail-heading">
          <div><span className="order-detail-eyebrow">SUIVI DE COMMANDE</span><h1>{detail.num}</h1><span className="muted">{detail.date}</span></div>
          <ClientOrderBadge order={detail} />
        </div>
        {whatsappHref(s.whatsappPhone, `Bonjour NEXO, je souhaite des informations concernant ma commande ${detail.num}.`) && <a className="btn second" href={whatsappHref(s.whatsappPhone, `Bonjour NEXO, je souhaite des informations concernant ma commande ${detail.num}.`)} target="_blank" rel="noopener noreferrer" style={{display:"inline-flex",alignItems:"center",justifyContent:"center",textDecoration:"none"}}>Question sur cette commande · WhatsApp</a>}
        {cancelRequest?.status === "pending" && <div className="notice"><b>Demande d’annulation envoyée</b><p className="small">Votre motif : {cancelRequest.reason}</p><p className="small">NEXO doit encore accepter ou refuser votre demande. La commande reste active jusque-là.</p></div>}
        {cancelRequest?.status === "rejected" && <div className="notice"><b>Demande d’annulation refusée</b><p className="small">Votre commande reste active. Vous pouvez contacter NEXO pour en discuter.</p></div>}
        {(["nouvelle_demande", "en_cours"] as Status[]).includes(detail.status) && detail.pay !== "confirme" && detail.pay !== "non_confirme" && !cancelRequest?.status?.match(/pending|approved/) && (
          /création automatique de cv|cv créé par le client|créé automatiquement par le client/i.test(`${detail.item} ${detail.desc}`)
            ? <button className="btn danger order-cancel-direct" onClick={async () => { if (!window.confirm("Confirmer l’annulation de cette commande ? Elle ne pourra plus être payée.")) return; try { await act.cancelOrder(detail.id, "Annulation directe : document réalisé par le client lui-même."); setOpen(null); toast("Commande annulée. Aucun paiement ne sera désormais accepté."); await reload(); } catch (error: any) { toast(error?.message || "Impossible d’annuler cette commande."); } }}>✕ Annuler ma commande</button>
            : <details className="order-cancel-details"><summary>Demander l’annulation</summary><p className="muted small">Expliquez pourquoi vous souhaitez annuler. NEXO examinera votre demande.</p><textarea value={cancelReason} maxLength={500} onChange={(e) => setCancelReason(e.target.value)} placeholder="Votre motif d’annulation…" /><button className="btn danger" disabled={cancelReason.trim().length < 3} onClick={async () => { try { await act.requestOrderCancellation(detail.id, cancelReason); setCancelReason(""); const { data } = await sb.from("cyber_order_cancellation_requests").select("id,status,reason").eq("order_id", detail.id).maybeSingle(); setCancelRequest(data || null); toast("Demande envoyée à NEXO pour validation."); await reload(); } catch (error: any) { toast(error?.message || "Impossible d’envoyer la demande."); } }}>Envoyer la demande</button></details>
        )}
        <div className="card order-detail-card order-detail-summary"><h2>Demande</h2>
          <div className="row between"><span>{detail.item}</span><span className="price">{fcfa(detail.total)}</span></div>
          {detail.desc && <p className="muted">« {detail.desc} »</p>}
        </div>
        {detail.deliveryMethod !== "digital" && <div className="card order-detail-card order-detail-physical-delivery"><h2>Livraison</h2>
          <p><b>{detail.deliveryMethod === "home" ? "Livraison à domicile" : detail.deliveryMethod === "pickup" ? "Retrait dans un point officiel NEXO" : "Livraison numérique"}</b></p>
            <div className="row between"><span className="muted small">État</span><b>{({ a_preparer: "À préparer", en_preparation: "En préparation", prete: "Prête", en_livraison: "En livraison", livree: "Livrée", disponible_retrait: "Disponible au retrait", retiree: "Retirée", echec: "Incident de livraison" } as Record<string,string>)[detail.deliveryStatus] || "En attente de prise en charge"}</b></div>
            {detail.deliveryCity && <p className="small">Ville : {detail.deliveryCity}</p>}
            {detail.deliveryAddress && <p className="small">Adresse / point de retrait : {detail.deliveryAddress}</p>}
            {detail.deliveryFee > 0 && <p className="small">Frais de livraison enregistrés : {fcfa(detail.deliveryFee)}</p>}
            {detail.deliveryInstructions && <p className="small muted">Consignes : {detail.deliveryInstructions}</p>}
        </div>}
        {(detail.pay === "confirme" || (detail.priceFinalized && detail.total === 0)) && detail.files.filter((file) => file.kind === "deliverable").map((file) => <button key={file.id} className="btn order-download-primary" onClick={async () => { try { await downloadOrderDocument(file.path, file.name); } catch (e: any) { toast(e.message || "Téléchargement indisponible."); } }}>↓ Télécharger mon document</button>)}
        {detail.products.length > 0 && <div className="card order-detail-card"><h2>Produits numériques</h2>
          {detail.pay === "confirme" || (detail.priceFinalized && detail.total === 0) ? detail.products.map((product) => <button key={product.id} className="list-row" onClick={async () => { try { await downloadProduct(detail.id, product.id, product.name); } catch (e: any) { toast(e.message || "Téléchargement indisponible."); } }}><span className="grow">{product.name}</span><span className="price small">Télécharger</span></button>)
            : <p className="muted small">Vos produits seront disponibles après confirmation du paiement.</p>}
        </div>}
        {detail.status === "terminee" && <div className="card order-detail-card order-detail-review">
          <h2>Votre avis</h2>
          {reviewLoading ? <p className="muted small">Chargement…</p> : orderReview ? <>
            <div className="price">{"★".repeat(orderReview.rating)}{"☆".repeat(5 - orderReview.rating)} · {orderReview.rating}/5</div>
            {orderReview.comment && <p>{orderReview.comment}</p>}
            <p className="small muted">Merci d’avoir partagé votre avis.</p>
          </> : <>
            <p className="small muted">Votre commande est terminée. Donnez une note à votre expérience.</p>
            <Field label="Votre note"><select value={reviewDraft.rating} onChange={(event) => setReviewDraft((current) => ({ ...current, rating: Number(event.target.value) }))}>
              <option value={5}>5 étoiles · Excellent</option><option value={4}>4 étoiles · Très bien</option><option value={3}>3 étoiles · Bien</option><option value={2}>2 étoiles · Moyen</option><option value={1}>1 étoile · À améliorer</option>
            </select></Field>
            <Field label="Commentaire (facultatif)"><textarea rows={3} maxLength={1200} value={reviewDraft.comment} onChange={(event) => setReviewDraft((current) => ({ ...current, comment: event.target.value }))} placeholder="Partagez votre expérience avec NEXO…" /></Field>
            <label className="small" style={{display:"flex",alignItems:"flex-start",gap:8,margin:"10px 0"}}><input type="checkbox" checked={reviewConsent} onChange={(event)=>setReviewConsent(event.target.checked)} /><span>J’autorise NEXO Group à afficher publiquement ma note et mon commentaire, après vérification. Cette autorisation est facultative.</span></label>
            <button className="btn" disabled={reviewSaving || reviewLoading} onClick={async () => {
              setReviewSaving(true);
              try {
                const { error } = await sb.rpc("submit_cyber_order_review", { p_order_id: detail.id, p_rating: reviewDraft.rating, p_comment: reviewDraft.comment.trim() || null, p_consent_to_publish: reviewConsent });
                if (error) throw error;
                setOrderReview({ rating: reviewDraft.rating, comment: reviewDraft.comment.trim(), created_at: new Date().toISOString() });
                toast("Merci pour votre avis !");
              } catch (error: any) { toast(error?.message || "Impossible d’enregistrer votre avis."); }
              finally { setReviewSaving(false); }
            }}>{reviewSaving ? "Envoi…" : "Envoyer mon avis"}</button>
          </>}
        </div>}
        <button className="btn second order-discuss-button" onClick={() => {
          setOpen(null);
          setSupportOpen(false);
          setMsg("");
          setOrderReplyTo(null);
          setMessageOrderNum(detail.num);
          setTab(2);
        }}>Discuter avec l'équipe <span aria-hidden="true">→</span></button>
        {(detail.pay === "confirme" || (detail.priceFinalized && detail.total === 0)) && <button className="btn second" onClick={async () => { try { await downloadReceipt(detail.id); } catch (e: any) { toast(e.message || "Reçu indisponible."); } }}>Télécharger mon reçu PDF</button>}
        <div className="card order-detail-card order-detail-payment"><div className="row between"><h2>Paiement</h2><Badge k={detail.pay} /></div>
          {detail.priceFinalized && <div className="price">{fcfa(detail.total)}</div>}
          {detail.priceFinalized && detail.total === 0 && <div className="notice">Commande gratuite. Aucun paiement nécessaire.</div>}
          {detail.priceFinalized && detail.total > 1000000 && <div className="notice">Le paiement SebPay est limité à 1 000 000 FCFA par transaction. Contactez NEXO pour organiser le règlement de ce montant.</div>}
          {detail.pay === "confirme" && <div className="notice">Paiement confirmé. Votre commande est prise en charge.</div>}
          {detail.pay === "non_confirme" && <p className="small muted">Un paiement est déjà en attente. Reprenez-le ici.</p>}
          {detail.priceFinalized && detail.total > 0 && detail.total <= 1000000 && detail.pay !== "confirme" && detail.status !== "annulee" && <p className="muted">Payez en toute sécurité pour démarrer votre commande.</p>}
          <button className="btn" disabled={!detail.priceFinalized || detail.total <= 0 || detail.total > 1000000 || detail.pay === "confirme" || detail.status === "annulee" || payingOrderId === detail.id} onClick={async () => {
                setPayingOrderId(detail.id);
                try {
                  // Rester dans la même fenêtre évite les onglets bloqués ou perdus
                  // au retour du prestataire dans la PWA et l'APK.
                  const result: any = await act.createSebpayCheckout(detail.id);
                  if (result.paid) { toast("Paiement déjà confirmé."); await reload(); return; }
                  if (!result.checkout_url || !/^https:\/\//i.test(result.checkout_url)) throw new Error("Lien de paiement indisponible. Réessayez.");
                  const { Capacitor } = await import("@capacitor/core");
                  if (Capacitor.isNativePlatform()) {
                    const { InAppBrowser } = await import("@capacitor/inappbrowser");
                    // Garder l'application native ouverte derrière le paiement. À la fermeture
                    // du navigateur SebPay, vérifier le statut et rouvrir directement Commandes.
                    const browserClosed = await InAppBrowser.addListener("browserClosed", () => {
                      setPayingOrderId(null);
                      setTab(1);
                      setOpen(detail.id);
                      void (async () => {
                        try {
                          const paymentStatus = await act.verifySebpayPayment(detail.id);
                          await reload();
                          setTab(1);
                          setOpen(detail.id);
                          toast(paymentStatus.paid
                            ? "Paiement confirmé. Votre commande est ouverte dans NEXO."
                            : "Retour du paiement reçu. Votre commande a été actualisée.");
                        } catch (verifyError: any) {
                          await reload();
                          setTab(1);
                          setOpen(detail.id);
                          toast(verifyError?.message || "Commande actualisée. Vérifiez le statut du paiement.");
                        }
                      })();
                      void browserClosed.remove();
                    });
                    try {
                      await InAppBrowser.openInWebView({
                        url: result.checkout_url,
                        options: {
                          showURL: true,
                          showToolbar: true,
                          clearCache: false,
                          clearSessionCache: false,
                          mediaPlaybackRequiresUserAction: true,
                          closeButtonText: "Fermer",
                          showNavigationButtons: false,
                          leftToRight: true,
                          customWebViewUserAgent: null,
                          toolbarPosition: "TOP" as any,
                          android: { hardwareBack: true, allowZoom: false, pauseMedia: false },
                          iOS: {
                            allowOverScroll: false,
                            enableViewportScale: false,
                            allowInLineMediaPlayback: false,
                            surpressIncrementalRendering: false,
                            viewStyle: 2 as any,
                            animationEffect: 2 as any,
                            allowsBackForwardNavigationGestures: true,
                          },
                        },
                      });
                    } catch (browserError) {
                      await browserClosed.remove();
                      throw browserError;
                    }
                    return;
                  } else {
                    window.location.assign(result.checkout_url);
                  }
                } catch (e: any) {
                  toast(e.message || "Paiement indisponible. Réessayez dans un instant.");
                  setPayingOrderId(null);
                }

          }}>{payingOrderId === detail.id ? "Ouverture du paiement…" : detail.pay === "non_confirme" ? "Reprendre le paiement" : detail.pay === "confirme" ? "Paiement confirmé" : detail.status === "annulee" ? "Commande annulée" : !detail.priceFinalized ? "En attente du prix" : detail.total === 0 ? "Aucun paiement nécessaire" : "Payer maintenant"}</button>
          {detail.priceFinalized && detail.total >= 200 && detail.total <= 1000000 && detail.pay !== "confirme" && detail.status !== "annulee" && <p className="small muted">Votre commande démarre après confirmation. Vos documents sont livrés ensuite.</p>}
        </div>
      </div>);

    if (tab === 0) {
      const homeSearchResults = homeSearch.trim() ? s.services.filter((item) => item.active && normalizeSearchText(`${item.name} ${item.desc}`).includes(normalizeSearchText(homeSearch))).slice(0, 8) : [];
      const hardware = s.services.filter((item) => item.active && item.kind === "materiel" && normalizeSearchText(`${item.name} ${item.desc}`).includes(normalizeSearchText(homeSearch))).slice(0, 3);
      // Les rubriques reprennent exactement les familles de prestations configurées dans NEXO GESTION.
      const categories = [
        { label: "Pour vous", icon: "spark", iconKey: "category_you", category: "tout" },
        { label: "Secrétariat", icon: "doc", iconKey: "category_secretariat", category: "secretariat_documents" },
        { label: "Graphisme", icon: "social", iconKey: "category_graphics", category: "graphic_communication" },
        { label: "Impression", icon: "print", iconKey: "category_printing", category: "printing_reprography" },
        { label: "Assistance informatique", icon: "laptop", iconKey: "category_it", category: "it_assistance" },
      ];
      const visibleCategories = categories.filter((item) => item.category === "tout" || !s.hiddenCatalogCategories.includes(item.category));
      const popularTemplates = (s.popularServicesMode === "manual"
        ? s.popularServiceIds.map((id) => ({ service: s.services.find((item) => item.id === id && item.active && item.kind === "prestation"), orderCount: 0 }))
        : s.popularServices.map((popular) => ({ service: s.services.find((item) => item.id === popular.serviceId && item.active && item.kind === "prestation"), orderCount: popular.orderCount })))
        .filter((item): item is { service: Service; orderCount: number } => item.service !== undefined)
        .slice(0, 4);
      const openCategory = (category: string) => { setCatalogCategory(category); setTab(3); setOpen(null); };
      return <div className="screen tech-home">

        <div className="client-cv-create-row">
          <button type="button" onClick={() => setTab(7)} aria-label="Créer mon CV">
            <span className="client-cv-create-copy"><strong>Créer mon CV</strong><small>Créer et télécharger</small></span>
            <span className="client-cv-create-arrow" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M5 12h13m-5-5 5 5-5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
          </button>
        </div>
        <button type="button" onClick={() => setTab(6)} aria-label="Découvrir les abonnements NEXO" style={{width:"100%",display:"flex",alignItems:"center",gap:12,padding:"13px 15px",margin:"-4px 0 2px",border:"1px solid #d9e6f8",borderRadius:16,background:"linear-gradient(110deg,#eef5ff,#ffffff)",textAlign:"left",boxShadow:"0 5px 15px rgba(25,75,145,.06)"}}>
          <span style={{width:40,height:40,flex:"0 0 40px",display:"grid",placeItems:"center",borderRadius:13,background:"#1764c0",color:"#fff",fontSize:20}}>✦</span>
          <span style={{flex:1,minWidth:0}}><strong style={{display:"block",color:"#173b66",fontSize:14}}>Découvrir les abonnements</strong><small style={{display:"block",marginTop:3,color:"#64748b",fontSize:11}}>Basic et Premium</small></span>
          <span aria-hidden="true" style={{fontSize:23,color:"#1764c0"}}>›</span>
        </button>
        <section className="client-tools-shortcuts" aria-label="Outils gratuits pour les documents">
          <div className="client-tools-shortcuts-heading"><div><h2>Outils gratuits</h2></div><button type="button" onClick={() => setTab(5)}>Tout voir <span>›</span></button></div>
          <div className="client-tools-shortcuts-grid">
            <button type="button" onClick={() => setTab(5)}><span className="client-shortcut-icon shortcut-pdf"><DocumentToolShortcutIcon id="pdf-word" /></span><b>PDF</b><small>Modifier</small></button>
            <button type="button" onClick={() => setTab(5)}><span className="client-shortcut-icon shortcut-merge"><DocumentToolShortcutIcon id="merge" /></span><b>Fusionner</b><small>PDF</small></button>
            <button type="button" onClick={() => setTab(5)}><span className="client-shortcut-icon shortcut-split"><DocumentToolShortcutIcon id="split" /></span><b>Découper</b><small>PDF</small></button>
            <button type="button" onClick={() => setTab(5)}><span className="client-shortcut-icon shortcut-convert"><DocumentToolShortcutIcon id="word-pdf" /></span><b>Convertir</b><small>Fichiers</small></button>
          </div>
          <button type="button" className="client-tools-all-link" onClick={() => setTab(5)}>Ouvrir tous les outils documents <span>→</span></button>
        </section>
        <div className="tech-search-row">
          <label className="tech-search"><span>⌕</span><input value={homeSearch} onChange={(e) => setHomeSearch(e.target.value)} placeholder="Rechercher des services et du matériel…" /><button aria-label="Effacer la recherche" onClick={() => setHomeSearch("")}>×</button></label>
          <button className="tech-filter" aria-label="Voir les catégories" onClick={() => { setCatalogCategory("tout"); setTab(3); }}><ManagedClientIcon src={s.clientIconConfig.search_filter}><TabIcon label="Catégories"/></ManagedClientIcon></button>
        </div>
        {homeSearch.trim() && <div className="home-search-results" aria-live="polite"><div className="home-search-results-title">{homeSearchResults.length} résultat(s)</div>{homeSearchResults.length ? homeSearchResults.map((item) => <button key={item.id} className="home-search-result" onClick={() => { setCatalogCategory("tout"); setQ(homeSearch); setTab(3); }}>{<ServiceIcon value={item.icon}/>}<span><b>{item.name}</b><small>{item.desc || serviceCategoryLabel(item.category)}</small></span><i>›</i></button>) : <div className="home-search-no-result">Aucun résultat pour « {homeSearch} ».</div>}<button className="home-search-see-all" onClick={() => { setCatalogCategory("tout"); setQ(homeSearch); setTab(3); }}>Voir dans tout le catalogue →</button></div>}
        <div className="tech-categories">
          {visibleCategories.map((item) => <button key={item.label} onClick={() => openCategory(item.category)}>
            <span><ManagedClientIcon src={s.clientIconConfig[item.iconKey]}><TechIcon name={item.icon}/></ManagedClientIcon></span><b>{item.label}</b>
          </button>)}
        </div>
        <div className="home-news-primary" aria-label="Actualités NEXO"><HomeNewsCarousel news={s.news} /></div>
        {s.showPopularServices && <>
        <div className="tech-section-title"><h2>Prestations populaires</h2><button onClick={() => openCategory("tout")}>Toutes les prestations →</button></div>
        <div className="tech-template-grid">
          {popularTemplates.length ? popularTemplates.map(({ service: item, orderCount }) => <button className="tech-template" key={item.id} onClick={() => { setCatalogCategory("tout"); setQ(item.name); setTab(3); setOpen(null); }}>
            <span className="tech-template-art"><ServiceIcon value={item.icon}/></span><b>{item.name}</b>
          </button>) : <div className="tech-popular-empty">{s.popularServicesMode === "manual" ? "Les prestations choisies dans NEXO GESTION apparaîtront ici." : "Les prestations les plus demandées apparaîtront ici automatiquement après plusieurs commandes."}</div>}
        </div>
        </>}
        {s.showHardwareSection && !s.hiddenCatalogCategories.includes("materiel_informatique") && <>
        <div className="tech-section-title"><h2>Matériels informatiques</h2><button onClick={() => openCategory("materiel_informatique")}>Voir tout →</button></div>
        <div className="tech-product-grid">
          {hardware.length ? hardware.map((item) => <article className="tech-product" key={item.id}>
            <div className="tech-product-image"><ServiceIcon value={item.icon}/></div>
            <b>{item.name}</b><p>{item.condition === "occasion" ? "Occasion" : item.condition === "neuf" ? "Neuf" : "Matériel informatique"}{item.stockQuantity != null ? " · Stock : " + item.stockQuantity : ""}</p>
            <div className="tech-product-bottom"><strong>{servicePriceLabel(item)}</strong><button aria-label={"Ajouter " + item.name + " au panier"} onClick={() => { if (!cart.includes(item.id)) { setCart((items) => [...items, item.id]); setCartQty((current) => ({...current,[item.id]:1})); toast("Ajouté au panier"); } else setSheet("panier"); }}>🛒</button></div>
          </article>) : <div className="tech-empty-hardware">Les matériels disponibles apparaîtront ici.</div>}
        </div>
        </>}
        <section className="home-news-secondary"><div className="tech-section-title"><h2>À la une chez NEXO</h2><span>Actualités</span></div><HomeNewsCarousel news={s.news} /></section>
      </div>;
    }

    if (tab === 1) {
      const list = mine.filter((o) => (filter === "tous" || o.status === filter) && (!dates.from || o.iso.slice(0, 10) >= dates.from) && (!dates.to || o.iso.slice(0, 10) <= dates.to));
      const countNew = mine.filter((o) => o.status === "nouvelle_demande").length;
      const countRunning = mine.filter((o) => o.status === "en_cours").length;
      const countDone = mine.filter((o) => o.status === "terminee").length;
      return (
        <div className="screen client-orders-screen">
          <div className="client-orders-heading">
            <div><span className="client-orders-eyebrow">ESPACE CLIENT</span><h1>Mes commandes</h1><p>Suivez vos demandes et leur avancement.</p></div>
            <button className="client-new-order" aria-label="Nouvelle demande" onClick={() => setTab(3)}><span>＋</span><small>Nouvelle</small></button>
          </div>
        {!guest && <section className="card" aria-label="Carte de fidélité NEXO" style={{ margin: "10px 0 14px", padding: 10, border: "1px solid var(--accent)", background: "linear-gradient(135deg,var(--soft),#fff)" }}>
          <div className="row between" style={{ alignItems: "center", gap: 10 }}>
            <div><span className="small" style={{ color: "var(--primary)", fontWeight: 800, letterSpacing: 1 }}>FIDÉLITÉ</span></div>
            <span aria-hidden="true" style={{ fontSize: 23 }}>🎁</span>
          </div>
          {loyaltyCardLoading ? <p className="small muted">Chargement de votre carte…</p> : <>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(5,minmax(0,1fr))", gap: 5, margin: "8px 0 7px" }}>
              {[1,2,3,4].map((n) => <div key={n} style={{ minWidth: 0, borderRadius: 10, padding: "6px 2px", textAlign: "center", border: "1px solid var(--primary)", background: n <= (loyaltyCard?.stamp_count || 0) ? "var(--primary)" : "#fff", color: n <= (loyaltyCard?.stamp_count || 0) ? "#fff" : "var(--primary)", fontWeight: 800 }}>
                <div style={{ fontSize: 16 }}>{n}</div>{n <= (loyaltyCard?.stamp_count || 0) && <div style={{ fontSize: 12, lineHeight: "12px" }}>✓</div>}<div style={{ fontSize: 10 }}>ACHAT</div>
              </div>)}
              <div style={{ minWidth: 0, borderRadius: 10, padding: "8px 2px", textAlign: "center", border: "1px dashed var(--accent)", background: loyaltyCard?.status === "reward_available" || loyaltyCard?.status === "gift_requested" ? "#fff4d6" : "#fff", color: "#8a5a00", fontWeight: 800 }}>
                <div style={{ fontSize: 17 }}>🎁</div><div style={{ fontSize: 9 }}>GRATUIT</div>
              </div>
            </div>
            <div className="row between"><b>{loyaltyCard?.stamp_count || 0}/4 achats</b></div>
            {loyaltyCard?.status === "reward_available" ? <>
              <p className="small" style={{ margin: "8px 0" }}>Bravo ! Choisissez votre cadeau gratuit :</p>
              <div style={{ display: "grid", gap: 7 }}>
                <button className="btn small" disabled={loyaltyGiftBusy} onClick={() => void requestLoyaltyGift("letter")}>Une lettre gratuite · 3 pages maximum</button>
                <button className="btn small" disabled={loyaltyGiftBusy} onClick={() => void requestLoyaltyGift("cv")}>Un CV professionnel gratuit</button>
                <button className="btn small" disabled={loyaltyGiftBusy} onClick={() => void requestLoyaltyGift("typing")}>Une saisie gratuite · 3 pages maximum</button>
              </div>
            </> : loyaltyCard?.status === "gift_requested" ? <p className="small" style={{ marginTop: 8 }}>🎉 Votre cadeau est demandé. Retrouvez sa commande gratuite dans « Mes commandes ». Une nouvelle carte commencera après la réalisation du cadeau.</p>
              : null}
          </>}
        </section>}
          <div className="client-order-summary">
            <button className={filter === "tous" ? "active" : ""} onClick={() => setFilter("tous")}><b>{mine.length}</b><span>Total</span></button>
            <button className={filter === "nouvelle_demande" ? "active" : ""} onClick={() => setFilter("nouvelle_demande")}><b>{countNew}</b><span>Nouvelles</span></button>
            <button className={filter === "en_cours" ? "active" : ""} onClick={() => setFilter("en_cours")}><b>{countRunning}</b><span>En cours</span></button>
            <button className={filter === "terminee" ? "active" : ""} onClick={() => setFilter("terminee")}><b>{countDone}</b><span>Terminées</span></button>
          </div>
          {sentOrderNum && <div className="card order-sent"><b>Votre commande a bien été envoyée.</b><button className="btn" onClick={() => { setMessageOrderNum(sentOrderNum); setTab(2); setSentOrderNum(null); }}>Aller à la conversation</button></div>}
          <div className="client-orders-filters">
            <div className="client-orders-filter-status"><label>Filtrer par statut</label><select value={filter} onChange={(e) => setFilter(e.target.value as "tous" | Status)}><option value="tous">Tous les statuts</option>{(["nouvelle_demande", "en_cours", "terminee", "annulee"] as Status[]).map((k) => <option key={k} value={k}>{LABEL[k]}</option>)}</select></div>
            <div className="client-orders-dates">
              <div className="field"><label>Du</label><input type="date" value={dates.from} onChange={(e) => setDates({ ...dates, from: e.target.value })} /></div>
              <div className="field"><label>Au</label><input type="date" value={dates.to} onChange={(e) => setDates({ ...dates, to: e.target.value })} /></div>
            </div>
          </div>
          <div className="client-order-list">
            {list.length === 0 ? <div className="client-orders-empty"><span>⌕</span><b>Aucune commande trouvée</b><small>Essayez un autre statut ou une autre période.</small><button onClick={() => { setFilter("tous"); setDates({ from: "", to: "" }); }}>Réinitialiser les filtres</button></div> : list.map((o) => (
              <React.Fragment key={o.num}>
                <button className="client-order-card"
                  onTouchStart={(["annulee", "terminee"] as Status[]).includes(o.status) ? () => beginCancelledLongPress(o.id) : undefined}
                  onTouchEnd={(["annulee", "terminee"] as Status[]).includes(o.status) ? endCancelledLongPress : undefined}
                  onTouchMove={(["annulee", "terminee"] as Status[]).includes(o.status) ? endCancelledLongPress : undefined}
                  onContextMenu={(["annulee", "terminee"] as Status[]).includes(o.status) ? (event) => { event.preventDefault(); setDeleteMenuOrder(o.id); } : undefined}
                  onClick={() => { if (longPressTriggered.current) { longPressTriggered.current = false; return; } setOpen(o.num); }}>
                  <span className="client-order-document-icon"><TabIcon label="Commande" /></span>
                  <span className="client-order-main"><b>Commande {o.num.slice(0, 8)}…{o.num.slice(-5)}</b><small>{o.date}</small><span className="client-order-price">{fcfa(o.total)}</span></span>
                  <span className="client-order-meta"><ClientOrderBadge order={o} /><i>›</i></span>
                </button>
                {deleteMenuOrder === o.id && (["annulee", "terminee"] as Status[]).includes(o.status) && <div className="terminal-order-actions">
                  <button type="button" className="btn small danger" onClick={() => setDeleteConfirmOrder({ id: o.id, number: o.num, status: o.status })}>Supprimer</button>
                  <button type="button" className="btn small second" onClick={() => setDeleteMenuOrder(null)}>Fermer</button>
                </div>}
              </React.Fragment>))}
          </div>
        </div>);
    }

    if (tab === 3) {
      if (checkout) return (
        <div className="screen">
          <button className="back" onClick={() => setCheckout(false)}>‹ Retour</button>
          <h1>Finaliser ma commande</h1>
          <div className="card">
            <h2>Prestation choisie</h2>
            <p className="small muted">Indiquez la quantité ou le nombre de pages selon la prestation.</p>
            {cartItems.map((c) => {
              const qty = Math.max(1, Math.min(999, Math.floor(Number(cartQty[c.id]) || 1)));
              return <div key={c.id} className="list-row checkout-quantity-row">
                <div className="grow"><b>{c.name}</b><div className="small muted">{servicePriceLabel(c)}{c.pricingType === "per_page" ? " · Saisissez le nombre de pages" : " · Prix unitaire"}</div></div>
                <div className="checkout-quantity-control" aria-label={(c.pricingType === "per_page" ? "Nombre de pages pour " : "Quantité pour ")+c.name}>
                  <button type="button" className="btn small second" aria-label={"Diminuer la quantité de "+c.name} disabled={qty<=1} onClick={()=>{const next=Math.max(1,qty-1);setCartQty(current=>({...current,[c.id]:next}));setQuantityDraft(current=>({...current,[c.id]:String(next)}));}}>−</button>
                  <input aria-label={(c.pricingType === "per_page" ? "Nombre de pages de " : "Quantité de ")+c.name} type="number" inputMode="numeric" min="1" max="999" step="1" value={quantityDraft[c.id] ?? String(qty)} onChange={event=>{const raw=event.currentTarget.value;setQuantityDraft(current=>({...current,[c.id]:raw}));const value=Number(raw);if(raw!=="" && Number.isFinite(value) && value>=1)setCartQty(current=>({...current,[c.id]:Math.min(999,Math.floor(value))}));}} onBlur={()=>{const value=Number(quantityDraft[c.id]);const next=Number.isFinite(value)?Math.max(1,Math.min(999,Math.floor(value))):qty;setCartQty(current=>({...current,[c.id]:next}));setQuantityDraft(current=>({...current,[c.id]:String(next)}));}} />
                  <button type="button" className="btn small second" aria-label={"Augmenter la quantité de "+c.name} disabled={qty>=999} onClick={()=>{const next=Math.min(999,qty+1);setCartQty(current=>({...current,[c.id]:next}));setQuantityDraft(current=>({...current,[c.id]:String(next)}));}}>＋</button>
                </div>
                <b className="price checkout-line-total">{fcfa(discountedPrice(c.price)*qty)}</b>
                <button type="button" className="btn small danger checkout-remove-service" aria-label={"Retirer "+c.name+" du panier"} onClick={() => {
                  setCart(items => items.filter(id => id !== c.id));
                  setCartQty(current => { const next = { ...current }; delete next[c.id]; return next; });
                  setQuantityDraft(current => { const next = { ...current }; delete next[c.id]; return next; });
                  toast(c.name + " retiré du panier.");
                  if (cartItems.length <= 1) setCheckout(false);
                }}>✕ Retirer</button>
              </div>;
            })}
          </div>
          <div className="row between"><span className="small muted">Total de la commande</span><b>{fcfa(sum(cartItems.map((x) => discountedPrice(x.price) * (cartQty[x.id] ?? 1))))}</b></div>
          <button className="btn" onClick={send}>Créer la commande et ouvrir la messagerie</button>
        </div>);
      return (
        <div className="screen client-catalog-screen">
          {guest && <div className="guest-catalog-back-wrap"><button type="button" className="guest-catalog-back nexo-back-button" onClick={() => { setTab(0); setQ(""); setCatalogCategory("tout"); }}><span aria-hidden="true">‹</span> Retour à l’accueil</button></div>}
          <section className="catalog-hero">
            <div className="catalog-hero-orb" aria-hidden="true">✦</div>
            <span className="catalog-eyebrow"><i /> {s.catalogEyebrow}</span>
            <h1>{s.catalogTitle}</h1>
            <p>{s.catalogDescription}</p>
            <div className="catalog-trust"><span>✓</span> {s.catalogTrustText}</div>{guest && <button type="button" className="btn small second" style={{ marginTop: 12 }} onClick={() => setTab(9)}>Comment NEXO protège votre commande ?</button>}
          </section>
          {s.discountPercent > 0 && <div className="notice">Offre active : −{s.discountPercent}% sur les articles éligibles</div>}
          <div className="catalog-search-wrap"><div className="service-search"><span>⌕</span><div className="field"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Que recherchez-vous ?" /></div>{q.trim() && <button className="catalog-search-clear" aria-label="Effacer la recherche" onClick={() => setQ("")}>×</button>}</div></div>
          {q.trim() && <div className="home-search-results catalog-live-search-results" aria-live="polite">
            <div className="home-search-results-title">{catalogSearchResults.length} résultat(s)</div>
            {catalogSearchResults.length ? catalogSearchResults.map((item) => <button key={item.id} className="home-search-result" onClick={() => { setCatalogCategory("tout"); setQ(item.name); }}>
              <ServiceIcon value={item.icon}/><span><b>{item.name}</b><small>{item.desc || serviceCategoryLabel(item.category)}</small></span><i>›</i>
            </button>) : <div className="home-search-no-result">Aucun résultat pour « {q} ».</div>}
            <button className="home-search-see-all" onClick={() => setCatalogCategory("tout")}>Voir dans tout le catalogue →</button>
          </div>}
          <div className="catalog-filter-heading"><div><b>Explorer le catalogue</b><small>Parcourez nos catégories</small></div><span className="catalog-filter-spark">✧</span></div>
          <div className="service-category-filters" role="group" aria-label="Filtrer le catalogue par catégorie">
            <button type="button" className={catalogCategory === "tout" ? "chip on" : "chip"} onClick={() => setCatalogCategory("tout")}>Tout</button>
            {SERVICE_CATEGORIES.filter((category) => !s.hiddenCatalogCategories.includes(category.value)).map((category) => <button type="button" key={category.value} className={catalogCategory === category.value ? "chip on" : "chip"} onClick={() => setCatalogCategory(category.value)}>{category.label}</button>)}
          </div>
          <div className="catalog-service-list">{catalogServices.map((x) => (
            <div key={x.id} className="list-row service-select-row" role="button" tabIndex={0} aria-pressed={cart.includes(x.id)} onClick={() => toggleCart(x.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggleCart(x.id); } }}>
              <ServiceIcon value={x.icon} />
              <div className="grow"><div className="bold">{x.name}</div><div className="muted small">{x.desc}</div><div className="small muted">{serviceCategoryLabel(x.category)} · {x.kind === "produit" ? "Produit numérique" : x.kind === "materiel" ? "Matériel informatique" : "Prestation"}{x.kind === "materiel" && x.condition ? " · " + (x.condition === "neuf" ? "Neuf" : "Occasion") : ""}{x.kind === "materiel" && x.stockQuantity != null ? " · Stock : " + x.stockQuantity : ""}</div></div>
              <span className="price">{servicePriceLabel(x)}</span>
              <button className="icon-btn" aria-label={cart.includes(x.id) ? `Retirer ${x.name} du panier` : `Ajouter ${x.name} au panier`} onClick={(event) => { event.stopPropagation(); toggleCart(x.id); }}>{cart.includes(x.id) ? "✓" : "＋"}</button></div>))}
            {catalogServices.length === 0 && <div className="catalog-empty"><span>📭</span><b>Aucun service ou article ici</b><small>Essayez une autre catégorie ou une recherche différente.</small></div>}</div>

</div>);
    }

    if (tab === 9) return <TrustCenter onBack={() => setTab(0)} onSupport={() => { setTab(2); setMessageOrderNum(null); setSupportOpen(true); }} />;

    if (tab === 2) {
      const selected = messageOrders.find((o) => o.num === messageOrderNum);
      if (supportOpen) return <SupportChat user={user} toast={toast} onBack={() => setSupportOpen(false)} />;
      if (!selected) return <div className="screen messages-inbox-full">
        <button type="button" className="messages-thread-row" onClick={() => setSupportOpen(true)}>
          <div className="wa-avatar">C</div><div className="messages-thread-copy"><b>Équipe NEXO</b><span>Assistance et renseignements</span></div><span className="messages-thread-arrow">›</span>
        </button>
        <div className="messages-inbox-section">Discussions de commandes</div>
        {messageOrders.length === 0 ? <Empty text="Aucune discussion de commande" /> : messageOrders.map((o) => <React.Fragment key={o.num}>
          <div className="messages-thread-wrap">
            <button type="button" className="messages-thread-row"
              onTouchStart={(["annulee", "terminee"] as Status[]).includes(o.status) ? () => beginCancelledLongPress(o.id) : undefined}
              onTouchEnd={(["annulee", "terminee"] as Status[]).includes(o.status) ? endCancelledLongPress : undefined}
              onTouchMove={(["annulee", "terminee"] as Status[]).includes(o.status) ? endCancelledLongPress : undefined}
              onPointerDown={(["annulee", "terminee"] as Status[]).includes(o.status) ? () => beginCancelledLongPress(o.id) : undefined}
              onPointerUp={(["annulee", "terminee"] as Status[]).includes(o.status) ? endCancelledLongPress : undefined}
              onPointerCancel={(["annulee", "terminee"] as Status[]).includes(o.status) ? endCancelledLongPress : undefined}
              onContextMenu={(["annulee", "terminee"] as Status[]).includes(o.status) ? (event) => { event.preventDefault(); longPressTriggered.current = true; setDeleteMenuOrder(o.id); } : undefined}
              onClick={() => { if (longPressTriggered.current) { longPressTriggered.current = false; return; } setMessageOrderNum(o.num); }}>
              <div className="wa-avatar">📄</div><div className="messages-thread-copy"><b>{o.num}</b><span>{o.msgs.length ? (o.msgs[o.msgs.length - 1].kind === "file" ? "📎 " + (o.msgs[o.msgs.length - 1].fileName || "Document joint") : o.msgs[o.msgs.length - 1].kind === "voice" ? "🎤 Message vocal" : o.msgs[o.msgs.length - 1].text || "Message") : "Démarrer la discussion"}</span><small className="messages-thread-status">{o.status === "annulee" ? "Annulée" : o.status === "terminee" ? "Terminée" : ""}</small></div><span className="messages-thread-arrow">›</span>
            </button>
            {deleteMenuOrder === o.id && (["annulee", "terminee"] as Status[]).includes(o.status) && <div className="terminal-order-actions messages-delete-popover"><button type="button" className="btn small danger" onClick={() => setDeleteConfirmOrder({ id: o.id, number: o.num, status: o.status })}>Supprimer</button><button type="button" className="btn small second" onClick={() => setDeleteMenuOrder(null)}>Fermer</button></div>}
          </div>
        </React.Fragment>)}
      </div>;
      return <div className="screen messages-screen messages-fullscreen">
        <div className="wa-header"><button className="back" onClick={() => { setMessageOrderNum(null); setMsg(""); setOrderReplyTo(null); }}>‹</button><div className="wa-avatar">C</div><div className="grow"><b>Commande {selected.num}</b><div className="small muted">Détails et conversation au même endroit</div></div></div>
        <div className="order-chat-summary">
          <div className="order-chat-summary-title"><b>Récapitulatif de la commande</b><span className="order-chat-status">{LABEL[selected.status]}</span></div>
          <div className="order-chat-service"><b>{selected.item}</b><strong>{fcfa(selected.total)}</strong></div>
          {selected.desc && <p className="order-chat-description">{selected.desc}</p>}
          <div className="order-chat-meta"><span>Livraison</span><b>{selected.deliveryMethod === "home" ? "À domicile" : selected.deliveryMethod === "pickup" ? "Retrait en point NEXO" : "Numérique"}</b></div>
          {selected.deliveryMethod === "home" && (selected.deliveryCity || selected.deliveryAddress) && <div className="order-chat-meta"><span>Adresse</span><b>{[selected.deliveryCity,selected.deliveryAddress].filter(Boolean).join(" · ")}</b></div>}
          {selected.deliveryMethod === "pickup" && selected.pickupPointId && <div className="order-chat-meta"><span>Point de retrait</span><b>{s.pickupPoints.find(point=>point.id===selected.pickupPointId)?.name || "Point NEXO sélectionné"}</b></div>}
          {selected.deliveryInstructions && <div className="order-chat-meta"><span>Consignes</span><b>{selected.deliveryInstructions}</b></div>}
          {selected.files.some(file=>file.kind==="client_upload") && <div className="order-chat-attachments"><span>Documents transmis</span>{selected.files.filter(file=>file.kind==="client_upload").map(file=><button type="button" key={file.id} onClick={()=>openFile(file.path).catch((e:any)=>toast(e.message || "Ouverture du fichier impossible."))}>📎 {file.name}</button>)}</div>}
        </div>
        <div className="chat wa-chat">{selected.msgs.map((m, i) => {
          const author = m.from === "client" ? "Vous" : m.from === "ai" ? "Assistant NEXO" : "Équipe NEXO";
          const content = m.kind === "voice" ? "Message vocal" : m.kind === "file" ? (m.fileName || "Fichier joint") : (m.text || "");
          return <div key={m.id || i} className="message-line"><MessageActions text={content} canDelete={m.from === "client" && !!m.id} alignRight={m.from === "client"} toast={toast}
            onReply={() => setOrderReplyTo({ author, text: content })} onDelete={async () => {
              if (!m.id || !window.confirm("Supprimer ce message ?")) return;
              try { await act.deleteOwnMessage(m.id); await reload(); }
              catch (e: any) { toast(e.message || "Suppression impossible."); }
            }}>
            <div className={"bubble " + (m.from === "client" ? "client" : "admin")}>
              <span className="message-author">{author}</span>
              {m.kind === "voice" && m.audioPath ? <><b className="small">🎤 Message vocal</b><VoicePlayer path={m.audioPath} /></>
                : m.kind === "file" && m.filePath ? (() => {
                  const file = selected.files.find((f) => f.path === m.filePath);
                  if (!file) return <span className="small muted">Fichier indisponible</span>;
                  if (file.kind !== "deliverable") return <AttachmentCard name={m.fileName || file.name || "Fichier joint"} label="Pièce jointe" onOpen={() => openFile(m.filePath!).catch((e: any) => toast(e.message || "Ouverture du fichier impossible."))} />;
                  return selected.pay === "confirme" || selected.total === 0
                    ? <AttachmentCard name={m.fileName || file.name || "Document livré"} label="Document livré" onOpen={() => openFile(m.filePath!).catch((e: any) => toast(e.message || "Ouverture du document impossible."))} />
                    : <AttachmentCard name={m.fileName || file.name || "Document livré"} label="Document prêt · paiement requis pour l'ouvrir" onOpen={async () => {
                        const previewWindow = window.open("about:blank", "_blank");
                        try {
                          const { data, error } = await sb.functions.invoke("document-preview", { body: { file_id: file.id } });
                          if (error) throw error;
                          const blob = data instanceof Blob ? data : new Blob([data], { type: "application/pdf" });
                          const url = URL.createObjectURL(blob);
                          if (previewWindow) previewWindow.location.href = url; else window.location.href = url;
                        } catch (e: any) { previewWindow?.close(); toast(e.message || "Aperçu indisponible."); }
                      }} />;
                })()
                : <MessageBody text={m.text} />}
              <span className="message-time">{new Date(m.iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
            </div></MessageActions></div>;
        })}</div>
        {orderReplyTo && <div className="reply-preview"><div><b>Réponse à {orderReplyTo.author}</b><span>{orderReplyTo.text}</span></div><button type="button" aria-label="Annuler la réponse" onClick={() => setOrderReplyTo(null)}>×</button></div>}
        <div className="row wa-composer"><div className="field grow"><input value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Écrire un message…" /></div>
          <button className="icon-btn" aria-label="Joindre un fichier" onClick={() => pick(async (file) => { await act.sendFile(selected.id, file, "client", user.id); await reload(); }, toast, "Fichier envoyé")}><ComposerIcon name="paperclip" /></button>
          <VoiceRecorder toast={toast} onSend={async (file) => { await act.sendVoice(selected.id, file, "client", user.id); await reload(); }} />
          <button className="icon-btn" disabled={!msg.trim()} onClick={async () => {
            const value = (orderReplyTo ? "↪ " + orderReplyTo.author + " : " + orderReplyTo.text.slice(0, 180) + "\n\n" : "") + msg.trim();
            if (!msg.trim()) return;
            try { const result = await act.sendMsg(selected.id, value, "client", user.id); if (result.error) throw result.error; setMsg(""); setOrderReplyTo(null); await reload(); }
            catch (e: any) { toast(e.message || "Envoi du message impossible. Réessayez."); }
          }}><ComposerIcon name="send" /></button>
        </div>
        {(() => {
          const last = selected.msgs[selected.msgs.length - 1];
          const canAsk = last?.from === "client" && (last.kind === "text" || last.kind === "voice");
          return canAsk ? <button type="button" className="assistant-inline-action" disabled={orderAssistantBusy} onClick={async () => {
            if (orderAssistantBusy) return;
            setOrderAssistantBusy(true);
            try {
              const event = last.kind === "voice" ? "order_voice_received" : "order_message";
              const { data, error } = await sb.functions.invoke("assistant", { body: { order_id: selected.id, event } });
              if (error) throw error;
              if (data?.error) throw new Error(data.error);
              await reload();
              toast("Réponse de l’assistant NEXO reçue.");
            } catch (error: any) {
              toast(error?.message || "L’assistant IA est indisponible pour le moment.");
            } finally {
              setOrderAssistantBusy(false);
            }
          }}>{orderAssistantBusy ? "L’assistant prépare une réponse…" : last.kind === "voice" ? "Demander à l’assistant de prendre en compte mon vocal" : "Demander une réponse à l’assistant IA"}</button> : null;
        })()}
      </div>;
    }
    return <ClientSettings s={s} user={user} me={me} ini={ini} toast={toast} reload={reload} />;
  };

  const isDiscussionInbox = tab === 2 && !messageOrderNum && !supportOpen;
  const headerContext = detail ? "Détails de commande" : checkout ? "Finaliser ma commande" : ({0:"Accueil",1:"Mes commandes",2:"Messagerie",3:"Commander",4:"Mon compte",5:"Outils documents",6:"Formules et abonnements",7:"Créer un CV",8:"Mes documents",9:"Confiance et assistance"} as Record<number,string>)[tab] || "NEXO";
  const returnFromDiscussionInbox = () => {
    const target = discussionReturnTab.current === 2 ? 0 : discussionReturnTab.current;
    setTab(target);
    setMessageOrderNum(null);
    setSupportOpen(false);
    setMsg("");
    setOrderReplyTo(null);
    setOpen(null);
  };

  return (
    <>
      <div className={`tech-topbar client-shared-topbar ${tab === 2 ? "client-messages-topbar" : ""}`}>
        {(!guest || tab === 5 || tab === 8) && <button className={`tech-menu ${tab === 5 || tab === 8 || isDiscussionInbox ? "tech-menu-return" : ""}`} aria-label={tab === 5 || tab === 8 ? "Retour à l’accueil" : isDiscussionInbox ? "Retour à l’écran précédent" : "Ouvrir le menu"} onClick={() => tab === 5 || tab === 8 ? setTab(0) : isDiscussionInbox ? returnFromDiscussionInbox() : setSheet("menu")}>
          {tab === 5 || tab === 8 || isDiscussionInbox ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg> : <ManagedClientIcon src={s.clientIconConfig.menu_hamburger}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18"/></svg></ManagedClientIcon>}
        </button>}
        <div className="tech-brand"><Logo url="/nexo-icon.svg" size={39}/><div><b>{isDiscussionInbox ? "Discussions" : brand.name || "NEXO"}</b><small>{isDiscussionInbox ? "Vos conversations avec NEXO" : headerContext}</small></div></div>
        {guest
          ? <div className="guest-auth-actions">
              <button className="btn small second" onClick={() => onAuth?.(false)}>Se connecter</button>
              <button className="btn small" onClick={() => onAuth?.(true)}>Créer un compte</button>
              <button className="icon-btn guest-cart-icon" aria-label="Mon panier" onClick={() => setSheet("panier")}><TabIcon label="Panier"/>{cart.length > 0 && <b className="count">{cart.length}</b>}</button>
            </div>
          : <div className="tech-top-actions">
              <button aria-label="Notifications" onClick={() => setSheet("notifications")}><ManagedClientIcon src={s.clientIconConfig.top_notifications}><TabIcon label="Notifications"/></ManagedClientIcon>{s.unread > 0 && <i>{s.unread}</i>}</button>
              <button aria-label="Panier" onClick={() => setSheet("panier")}><ManagedClientIcon src={s.clientIconConfig.top_cart}><TabIcon label="Panier"/></ManagedClientIcon>{cart.length > 0 && <i>{cart.length}</i>}</button>
            </div>}
      </div>
      {body()}
      {!guest && <nav className="tech-tabbar" aria-label="Navigation principale"><button className={tab === 0 ? "active" : ""} onClick={() => {setTab(0);setOpen(null);}}><span><ManagedClientIcon src={s.clientIconConfig.nav_home}><TabIcon label="Accueil"/></ManagedClientIcon></span>Accueil</button><button className={tab === 3 ? "active" : ""} onClick={() => {setTab(3);setOpen(null);setCheckout(false);}}><span><ManagedClientIcon src={s.clientIconConfig.nav_categories}><TabIcon label="Catégories"/></ManagedClientIcon></span>Commander</button><button aria-label="Mes commandes" className={tab === 1 ? "active" : ""} onClick={() => {setTab(1);setOpen(null);}}><span><ManagedClientIcon src={s.clientIconConfig.menu_orders}><TabIcon label="Mes commandes"/></ManagedClientIcon></span>Commandes</button><button className={tab === 2 ? "active" : ""} onClick={() => {setTab(2);setOpen(null);setMessageOrderNum(null);setSupportOpen(false);}}><span><ManagedClientIcon src={s.clientIconConfig.nav_messages}><TabIcon label="Messagerie"/></ManagedClientIcon></span>Messages</button><button className={tab === 4 ? "active" : ""} onClick={() => {setTab(4);setOpen(null);}}><span><ManagedClientIcon src={s.clientIconConfig.nav_account}><TabIcon label="Compte"/></ManagedClientIcon></span>Compte</button></nav>}
      {sheet && (!guest || sheet === "panier") && <Sheet title={({ menu: "Menu NEXO", prest: "Prestations", panier: "Mon panier", aide: "Assistance NEXO", msgs: "Messages", news: "Actualités et offres", promotions: "Promotions NEXO", pay: "Moyens de paiement" } as Record<string, string>)[sheet]} close={() => setSheet(false)}>
        {sheet === "menu" && <div className="tech-menu-list"><button onClick={() => {setSheet(false);setTab(1);}}><span className="tech-menu-icon"><ManagedClientIcon src={s.clientIconConfig.menu_orders}><TechIcon name="doc"/></ManagedClientIcon></span><b>Mes commandes</b><span className="tech-menu-chevron">›</span></button><button onClick={() => {setSheet(false);setTab(2);}}><span className="tech-menu-icon"><ManagedClientIcon src={s.clientIconConfig.menu_messages}><TechIcon name="messages"/></ManagedClientIcon></span><b>Mes discussions</b><span className="tech-menu-chevron">›</span></button><button onClick={() => {setSheet(false);setTab(3);}}><span className="tech-menu-icon"><ManagedClientIcon src={s.clientIconConfig.menu_services}><TechIcon name="catalog"/></ManagedClientIcon></span><b>Services et matériels</b><span className="tech-menu-chevron">›</span></button><button onClick={() => {setSheet(false);setTab(5);}}><span className="tech-menu-icon"><TechIcon name="doc"/></span><b>Outils documents</b><span className="tech-menu-chevron">›</span></button><button onClick={() => {setSheet(false);setTab(7);}}><span className="tech-menu-icon"><TechIcon name="doc"/></span><b>Créer un CV</b><span className="tech-menu-chevron">›</span></button><button onClick={() => {setSheet(false);setTab(8);}}><span className="tech-menu-icon"><TechIcon name="doc"/></span><b>Ma bibliothèque de documents</b><span className="tech-menu-chevron">›</span></button><button onClick={() => {setSheet(false);setTab(6);}}><span className="tech-menu-icon"><TechIcon name="catalog"/></span><b>Formules et abonnements</b><span className="tech-menu-chevron">›</span></button><button onClick={() => {setSheet(false);setTab(4);}}><span className="tech-menu-icon"><ManagedClientIcon src={s.clientIconConfig.menu_account}><TechIcon name="account"/></ManagedClientIcon></span><b>Mon compte</b><span className="tech-menu-chevron">›</span></button><button onClick={() => {setSheet(false);setTab(9);}}><span className="tech-menu-icon"><TechIcon name="doc"/></span><b>Confiance et assistance</b><span className="tech-menu-chevron">›</span></button></div>}
        {sheet === "notifications" && <div className="notifications-list">
          {s.notifications.length === 0 ? <Empty text="Aucune notification" /> : s.notifications.map((n) => {
            const order = n.order_id ? s.orders.find((o) => o.id === n.order_id) : undefined;
            return <button key={n.id} className="list-row" style={{ width: "100%", textAlign: "left", opacity: n.read_at ? .7 : 1 }} onClick={async () => {
              try { if (!n.read_at) await act.markNotificationRead(n.id); await reload(); } catch (e: any) { toast(e.message || "Impossible de mettre à jour la notification."); }
              setSheet(false);
              if (n.type === "message") {
                setTab(2);
                setMessageOrderNum(order?.num ?? null);
                setOpen(null);
              } else if (order) {
                setTab(1);
                setOpen(order.num);
              }
            }}>
              <span className="ico" aria-hidden="true">{n.type === "paiement" ? "💳" : n.type === "message" ? "💬" : n.type === "commande" ? "🧾" : n.type === "statut" ? "🔄" : n.type === "document" ? "📄" : n.type === "actualite" ? "📰" : "🔔"}</span>
              <div className="grow"><b>{n.title}</b><div className="small muted">{n.body}</div><div className="small muted">{new Date(n.created_at).toLocaleString("fr-FR")}</div></div>
              {!n.read_at && <span className="badge">Nouveau</span>}
            </button>;
          })}
        </div>}
        {sheet === "prest" && <><div className="field"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher…" /></div>
          {s.services.filter((x) => x.active && normalizeSearchText(x.name).includes(normalizeSearchText(q))).map((x) => <button key={x.id} className="list-row service-row" onClick={() => { setCart((c) => c.includes(x.id) ? c : [...c, x.id]); setCartQty((q) => ({ ...q, [x.id]: q[x.id] ?? 1 })); setSheet(false); toast("Ajouté au panier"); }}>
            <ServiceIcon value={x.icon} /><div className="grow"><div className="bold service-name">{x.name}</div></div><span className="service-price">{servicePriceLabel(x)}　›</span></button>)}</>}
        {sheet === "panier" && (cartItems.length === 0 ? <Empty text="Votre panier est vide" /> : <>{cartItems.map((c) => <div key={c.id} className="list-row"><span className="grow bold">{c.name}<div className="row" style={{alignItems:"center",gap:8,marginTop:5}}><button className="btn small second" aria-label={"Diminuer "+c.name} onClick={() => setCartQty((q) => ({...q,[c.id]:Math.max(1,(q[c.id]??1)-1)}))}>−</button><b>{cartQty[c.id] ?? 1}</b><button className="btn small second" aria-label={"Augmenter "+c.name} onClick={() => setCartQty((q) => ({...q,[c.id]:Math.min(99,(q[c.id]??1)+1)}))}>＋</button></div></span><span className="price">{fcfa(discountedPrice(c.price) * (cartQty[c.id] ?? 1))}</span><button className="btn small second" onClick={() => { setCart((items) => items.filter((id) => id !== c.id)); setCartQty((q) => { const next = { ...q }; delete next[c.id]; return next; }); }}>Retirer</button></div>)}
          <div className="row between"><b>Total</b><b className="price">{fcfa(sum(cartItems.map((x) => discountedPrice(x.price) * (cartQty[x.id] ?? 1))))}</b></div>
          <button className="btn" onClick={startCheckout}>{guest ? "Se connecter pour finaliser" : "Continuer"}</button></>)}
        {sheet === "promotions" && <div className="news-panel">
          <p className="muted small">Les réductions actives sont calculées automatiquement lors de votre commande. Une seule promotion, la plus avantageuse, est appliquée par le système.</p>
          {s.promotions.filter((promotion) => promotion.active && (!promotion.starts_at || new Date(promotion.starts_at).getTime() <= Date.now()) && (!promotion.ends_at || new Date(promotion.ends_at).getTime() >= Date.now())).length === 0
            ? <Empty text="Aucune promotion active pour le moment." />
            : s.promotions.filter((promotion) => promotion.active && (!promotion.starts_at || new Date(promotion.starts_at).getTime() <= Date.now()) && (!promotion.ends_at || new Date(promotion.ends_at).getTime() >= Date.now())).map((promotion) => <article className="card" key={promotion.id}>
              <div className="row between"><b>{promotion.label}</b><span className="badge">{promotion.percent}% de réduction</span></div>
              {promotion.starts_at && <p className="small muted">Depuis le {new Date(promotion.starts_at).toLocaleDateString("fr-FR")}.</p>}
              {promotion.ends_at && <p className="small muted">Offre valable jusqu’au {new Date(promotion.ends_at).toLocaleDateString("fr-FR")}.</p>}
            </article>)}
        </div>}
        {sheet === "news" && <div className="news-panel">{s.news.filter((n) => n.status === "publiee").length === 0 ? <Empty text="Aucune actualité pour le moment" /> : s.news.filter((n) => n.status === "publiee").map((n) => <article className="news-ad" key={n.id}><h2>{n.t}</h2>{n.img && <img src={n.img} alt="" loading="lazy" decoding="async" /> }<p>{n.b}</p></article>)}</div>}
        {sheet === "msgs" && (() => {
          const selected = mine.find((o) => o.num === messageOrderNum);
          if (!selected) return <div>
            <p className="muted small">Vos conversations par commande. Les fichiers et messages vocaux restent ici.</p>
            {messageOrders.length === 0 ? <Empty text="Aucune discussion de commande" /> : messageOrders.map((o) => <React.Fragment key={o.num}>
              <button className="list-row" style={{ width: "100%", textAlign: "left" }}
                onTouchStart={(["annulee", "terminee"] as Status[]).includes(o.status) ? () => beginCancelledLongPress(o.id) : undefined}
                onTouchEnd={(["annulee", "terminee"] as Status[]).includes(o.status) ? endCancelledLongPress : undefined}
                onTouchMove={(["annulee", "terminee"] as Status[]).includes(o.status) ? endCancelledLongPress : undefined}
                onContextMenu={(["annulee", "terminee"] as Status[]).includes(o.status) ? (event) => { event.preventDefault(); setDeleteMenuOrder(o.id); } : undefined}
                onClick={() => { if (longPressTriggered.current) { longPressTriggered.current = false; return; } setMessageOrderNum(o.num); }}>
                <div className="grow"><div className="bold">{o.num}</div><div className="muted small">{o.msgs.length ? (o.msgs[o.msgs.length - 1].text || "Pièce jointe") : "Démarrer la conversation"}</div></div><span className="chev">›</span>
              </button>
              {deleteMenuOrder === o.id && (["annulee", "terminee"] as Status[]).includes(o.status) && <div className="terminal-order-actions">
                <button type="button" className="btn small danger" onClick={() => setDeleteConfirmOrder({ id: o.id, number: o.num, status: o.status })}>Supprimer</button>
                <button type="button" className="btn small second" onClick={() => setDeleteMenuOrder(null)}>Fermer</button>
              </div>}
            </React.Fragment>)}
          </div>;
          return <div>
            <button className="back" onClick={() => { setMessageOrderNum(null); setMsg(""); }}>‹ Toutes les conversations</button>
            <h3>{selected.num}</h3>
            <div className="chat">{selected.msgs.map((m, i) => <div key={m.id || i} className="message-line">
              <div className={"bubble " + m.from}>
                {m.kind === "voice" && m.audioPath ? <><b className="small">🎤 Message vocal</b><VoicePlayer path={m.audioPath} /></>
                  : m.kind === "file" && m.filePath ? <AttachmentCard name={m.fileName || "Fichier joint"} label="Pièce jointe" onOpen={() => openFile(m.filePath!).catch((e: any) => toast(e.message || "Ouverture du fichier impossible."))} />
                  : m.text}
              </div>
              {m.from === "client" && m.id && <button className="message-delete" onClick={async () => {
                if (!window.confirm("Supprimer ce message ?")) return;
                try { await act.deleteOwnMessage(m.id!); await reload(); }
                catch (e: any) { toast(e.message || "Suppression impossible."); }
              }}>Supprimer</button>}
            </div>)}</div>
            <div className="row"><div className="field grow"><input value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Votre message…" /></div>
              <button className="icon-btn" aria-label="Joindre un fichier" onClick={() => pick(async (file) => { await act.sendFile(selected.id, file, "client", user.id); await reload(); }, toast, "Fichier envoyé")}><ComposerIcon name="paperclip" /></button>
              <VoiceRecorder toast={toast} onSend={async (file) => { await act.sendVoice(selected.id, file, "client", user.id); await reload(); }} />
              <button className="icon-btn" disabled={!msg.trim()} onClick={async () => { const value = msg.trim(); if (!value) return; try { const result = await act.sendMsg(selected.id, value, "client", user.id); if (result.error) throw result.error; setMsg(""); await reload(); } catch (e: any) { toast(e.message || "Envoi du message impossible. Réessayez."); } }}><ComposerIcon name="send" /></button>
            </div>
          </div>;
        })()}
        {sheet === "pay" && <div className="notice">Le paiement d’une commande se fait depuis ses détails, après confirmation du prix par NEXO. Le règlement en ligne passe par SebPay ; les moyens proposés s’affichent sur sa page sécurisée. Pour un montant inférieur à 200 FCFA ou supérieur à 1 000 000 FCFA, contactez NEXO avant de payer.</div>}
      </Sheet>}
      {deleteConfirmOrder && <div className="nexo-confirm-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDeleteConfirmOrder(null); }}>
        <section className="nexo-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="nexo-confirm-title" aria-describedby="nexo-confirm-description">
          <div className="nexo-confirm-heading"><span className="nexo-confirm-icon" aria-hidden="true">!</span><div><span className="nexo-confirm-brand">NEXO</span><h2 id="nexo-confirm-title">Supprimer cette commande ?</h2></div></div>
          <p id="nexo-confirm-description">Cette commande {deleteConfirmOrder.status === "annulee" ? "annulée" : "terminée"} et sa discussion seront retirées de votre liste. Cette action ne peut pas être annulée.</p>
          <div className="nexo-confirm-actions"><button type="button" className="btn second" onClick={() => setDeleteConfirmOrder(null)}>Garder</button><button type="button" className="btn danger" onClick={() => void removeCancelledOrder(deleteConfirmOrder.id, deleteConfirmOrder.number)}>Supprimer</button></div>
        </section>
      </div>}
    </>
  );
}


function TrustCenter({ onSupport, onBack }: { onSupport: () => void; onBack: () => void }) {
  const [page, setPage] = useState<"home" | "terms" | "privacy" | "reviews">("home");
  const [publicReviews, setPublicReviews] = useState<{id:string;rating:number;comment:string|null;published_at:string}[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  useEffect(() => {
    if (page !== "reviews") return;
    let active = true;
    setReviewsLoading(true);
    void sb.from("cyber_public_order_reviews").select("id,rating,comment,published_at").order("published_at", { ascending: false }).limit(30)
      .then(({data,error}) => {
        if (!active) return;
        if (error) console.warn("NEXO public reviews:", error.message);
        setPublicReviews(data || []);
        setReviewsLoading(false);
      });
    return () => { active = false; };
  }, [page]);
  const whatsapp = "https://wa.me/22645478207?text=" + encodeURIComponent("Bonjour NEXO Group, j’ai besoin d’une information.");
  const email = "mailto:contact.nexogroup1@gmail.com?subject=" + encodeURIComponent("Demande d'information - NEXO");
  const title = page === "terms" ? "Conditions d’utilisation" : page === "privacy" ? "Politique de confidentialité" : page === "reviews" ? "Avis clients" : "Confiance et assistance";
  const sections = [
    { icon: "①", title: "Une commande suivie", body: "Chaque prestation possède sa propre commande et sa discussion. Vous retrouvez au même endroit les explications, les fichiers transmis, les réponses de l’équipe et l’évolution du traitement." },
    { icon: "②", title: "Un prix expliqué avant le règlement", body: "Le montant définitif doit être confirmé dans les détails de la commande avant tout paiement. Un tarif indicatif ou « à partir de » n’est pas une confirmation du montant final." },
    { icon: "③", title: "Paiement et confirmation", body: "Le paiement en ligne proposé dans le parcours de commande utilise la page du prestataire de paiement. NEXO vérifie le retour de paiement avant d’afficher une confirmation. En cas de doute, vérifiez le statut de la commande et contactez l’équipe avant de payer une seconde fois." },
    { icon: "④", title: "Annulation et réclamation", body: "Envoyez une demande d’annulation depuis les détails de la commande en précisant le motif. L’équipe l’examine. La commande reste dans l’historique ; certaines situations de paiement peuvent empêcher une annulation immédiate." },
    { icon: "⑤", title: "Vos informations et documents", body: "Les informations de compte, les détails de commande et les pièces jointes sont utilisés pour traiter vos demandes et assurer leur suivi. Transmettez uniquement les informations nécessaires. N’envoyez jamais vos mots de passe, codes PIN ou données bancaires confidentielles dans une discussion." },
    { icon: "⑥", title: "Délais et qualité", body: "Le délai dépend de la prestation et des informations reçues. Seul le délai confirmé par l’équipe dans la discussion de votre commande doit être considéré comme convenu." },
  ];
  return <main className="screen" style={{ paddingBottom: 28 }}>
    <button className="back" onClick={() => page === "home" ? onBack() : setPage("home")}>‹ {page === "home" ? "Retour" : "Confiance et assistance"}</button>
    <section className="card" style={{ border: "1px solid var(--line, #e5eaf2)", padding: 18 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10 }}><Logo url="/nexo-icon.svg" size={44}/><div><h1 style={{ margin: 0, fontSize: 22 }}>{title}</h1><div className="small muted">NEXO Group · Burkina Faso</div></div></div>
      {page === "home" && <>
        <p className="muted">Les informations utiles avant et après votre commande.</p>
        <div style={{ display: "grid", gap: 8 }}>
          <button className="list-row" onClick={() => setPage("terms")}>Conditions d’utilisation <span className="chev">›</span></button>
          <button className="list-row" onClick={() => setPage("privacy")}>Politique de confidentialité <span className="chev">›</span></button>
          <button className="list-row" onClick={() => setPage("reviews")}>Avis clients <span className="chev">›</span></button>
        </div>
        <button className="btn" style={{ width: "100%", marginTop: 12 }} onClick={onSupport}>Écrire à l’équipe NEXO</button>
      </>}
      {page === "terms" && <div style={{ lineHeight: 1.65 }}>
        <p><b>Exploitant indiqué :</b> NEXO Group. Contact : +226 45 47 82 07 · contact.nexogroup1@gmail.com.</p>
        <h2>1. Objet du service</h2><p>NEXO permet aux particuliers, étudiants et professionnels de consulter des prestations, transmettre une demande, échanger avec l’équipe et suivre le traitement de chaque commande.</p>
        <h2>2. Demande et informations</h2><p>Le client doit fournir des informations exactes, les éléments utiles à la prestation et vérifier les documents reçus. Une commande distincte est créée pour chaque prestation sélectionnée ; les échanges et pièces jointes correspondants restent associés à cette commande.</p>
        <h2>3. Prix et paiement</h2><p>Les prix affichés comme indicatifs, « à partir de » ou « à confirmer » ne constituent pas un prix final. Le montant définitif doit être communiqué dans la commande avant règlement. Un paiement n’est considéré comme confirmé qu’après vérification par le système ou l’équipe NEXO.</p>
        <h2>4. Traitement et livraison</h2><p>Le traitement commence lorsque les informations nécessaires sont disponibles et que les conditions de paiement convenues sont remplies. Le délai est celui confirmé par l’équipe dans la discussion de la commande. Le client doit vérifier le livrable et signaler rapidement toute difficulté dans cette discussion.</p>
        <h2>5. Annulation et réclamation</h2><p>Le client peut envoyer une demande d’annulation depuis les détails de la commande. L’équipe examine la demande et tient compte de l’état d’avancement et du statut du paiement. Les commandes et leurs historiques ne sont pas effacés par une simple demande d’annulation. Aucun remboursement automatique n’est promis par cette page : les modalités applicables doivent être confirmées par NEXO selon le cas.</p>
        <h2>6. Usage responsable</h2><p>Le client s’engage à transmettre des contenus qu’il est autorisé à utiliser et à ne pas demander de prestation illicite. Il doit protéger ses identifiants et ne jamais communiquer son code PIN ou son mot de passe à l’équipe.</p>
        <h2>7. Identification et informations à compléter</h2><p>NEXO Group est le nom commercial utilisé par l’équipe qui exploite le service ; il ne désigne pas, à ce jour, une société officiellement immatriculée sous ce nom. Les coordonnées de contact sont celles affichées dans l’application. L’identité juridique de la personne ou de la structure responsable, son adresse, les éventuels identifiants d’immatriculation, la juridiction compétente et les clauses définitives de remboursement doivent être précisés avant de considérer ces conditions comme une validation juridique complète.</p>
      </div>}
      {page === "privacy" && <div style={{ lineHeight: 1.65 }}>
        <p><b>Contact du service :</b> NEXO Group est le nom commercial utilisé par l’équipe qui exploite NEXO ; il ne correspond pas, à ce jour, à une société officiellement immatriculée sous ce nom. Contact : contact.nexogroup1@gmail.com · +226 45 47 82 07. L’identité juridique et l’adresse de la personne ou structure responsable restent à préciser.</p>
        <h2>1. Données concernées</h2><p>Selon les fonctions utilisées, NEXO traite les informations du compte (par exemple nom, téléphone et adresse e-mail), les informations fournies dans une commande, les messages, les fichiers joints, les informations de paiement et les données techniques nécessaires au fonctionnement et à la sécurité du service.</p>
        <h2>2. Utilisation</h2><p>Ces informations servent à créer et sécuriser le compte, recevoir et traiter les commandes, communiquer avec le client, suivre les paiements, remettre les livrables, gérer les demandes d’assistance et prévenir les usages abusifs.</p>
        <h2>3. Accès et partage</h2><p>Les données de commande et les fichiers sont accessibles aux personnes autorisées qui en ont besoin pour traiter la demande. Les paiements en ligne passent par le prestataire affiché au moment du règlement, selon son propre parcours. NEXO ne demande pas au client de transmettre ses codes secrets de paiement dans les messages.</p>
        <h2>4. Conservation et sécurité</h2><p>NEXO applique des contrôles d’accès et conserve l’historique des commandes pour assurer le suivi. La durée exacte de conservation, les procédures de suppression et la liste complète des prestataires techniques doivent encore être précisées et validées par l’exploitant ; cette page ne fixe donc pas de durée inventée.</p>
        <h2>5. Vos demandes</h2><p>Pour demander une information, signaler une erreur ou exercer une demande relative à vos données, contactez NEXO Group à contact.nexogroup1@gmail.com ou au +226 45 47 82 07. Pour une demande liée à une commande, utilisez de préférence sa discussion dédiée.</p>
        <h2>6. Version et transparence</h2><p>Cette notice résume les traitements visibles dans l’application. Elle devra être complétée après validation des durées de conservation, des prestataires, de l’adresse de l’exploitant et des procédures applicables.</p>
      </div>}
      {page === "reviews" && <><h2>Avis clients</h2>{reviewsLoading ? <p className="muted">Chargement des avis…</p> : publicReviews.map((review)=><article className="list-row" key={review.id} style={{display:"block",padding:"12px 0"}}><b style={{color:"var(--primary)"}}>{"★".repeat(review.rating)}{"☆".repeat(5-review.rating)}</b>{review.comment && <p style={{margin:"6px 0"}}>{review.comment}</p>}<div className="small muted">{new Date(review.published_at).toLocaleDateString("fr-FR")}</div></article>)}</>}
      
    </section>
    {page === "home" && <>
      {sections.map((item) => <section className="card" key={item.title} style={{ padding: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}><span aria-hidden="true" style={{ color: "var(--primary)", fontWeight: 800, fontSize: 20 }}>{item.icon}</span><h2 style={{ margin: 0, fontSize: 17 }}>{item.title}</h2></div>
        <p style={{ marginBottom: 0, lineHeight: 1.65 }}>{item.body}</p>
      </section>)}
      <section className="card" style={{ padding: 16 }}>
        <h2 style={{ marginTop: 0 }}>Contacter NEXO Group</h2>
        <p className="small muted">WhatsApp : +226 45 47 82 07</p><p className="small muted">E-mail : contact.nexogroup1@gmail.com</p>
        <a className="btn second" style={{ width: "100%", display: "flex", justifyContent: "center", textDecoration: "none" }} href={whatsapp} target="_blank" rel="noopener noreferrer">Contacter sur WhatsApp</a>
        <a className="btn second" style={{ width: "100%", display: "flex", justifyContent: "center", textDecoration: "none", marginTop: 8 }} href={email}>Envoyer un e-mail</a>
        <button className="btn" style={{ width: "100%", marginTop: 8 }} onClick={onSupport}>Ouvrir l’assistance dans NEXO</button>
      </section>
    </>}
    <p className="small muted" style={{ textAlign: "center", padding: "0 10px" }}>Les informations juridiques qui dépendent de données administratives non communiquées sont signalées comme restant à valider.</p>
  </main>;
}

/* ================= Application (connexion Supabase, PIN, un seul backend) ================= */
function GuestPaymentReturn({ token, paymentResult }: { token: string; paymentResult: string }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [order, setOrder] = useState<{ number: string; status: string; total_fcfa: number } | null>(null);
  const [paid, setPaid] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState("");
  useEffect(() => {
    let active = true;
    const url = new URL(window.location.href);
    const returnedOrderId = url.searchParams.get("order_id") || "";
    if (returnedOrderId) {
      try { sessionStorage.setItem("cyber_payment_order_id", returnedOrderId); } catch { /* stockage indisponible */ }
    }
    url.searchParams.delete("payment");
    url.searchParams.delete("order_id");
    url.searchParams.delete("return_token");
    url.searchParams.delete("checkout_session_id");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    if (!token) {
      setError("Ce retour de paiement ne contient pas le justificatif sécurisé nécessaire. Ne payez pas une deuxième fois. Ouvrez NEXO et vérifiez le statut de votre commande.");
      setLoading(false);
      return () => { active = false; };
    }
    void (async () => {
      try {
        const response = await fetch(SUPABASE_URL + "/functions/v1/verify-sebpay-payment", {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY },
          body: JSON.stringify({ return_token: token, payment_result: paymentResult }),
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || "La vérification du paiement est momentanément indisponible.");
        if (!active) return;
        setOrder(payload.order || null);
        setPaid(payload.paid === true);
        if (paymentResult === "cancel" && typeof payload.checkout_url === "string" && /^https:\/\//i.test(payload.checkout_url)) {
          setCheckoutUrl(payload.checkout_url);
        }
        // Une fois le retour vérifié, reprendre l'application directement sur Commandes.
        const { data: { session } } = await sb.auth.getSession();
        if (session?.user && active) {
          try { sessionStorage.setItem("cyber_open_orders_after_payment", "1"); } catch { /* stockage indisponible */ }
          window.location.replace(url.pathname + url.hash);
          return;
        }
      } catch (e: any) {
        if (active) setError(e?.message || "Impossible de vérifier le paiement.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [token, paymentResult]);
  return <div className="pin" role="status" aria-live="polite" style={{ minHeight: "100dvh", display: "grid", alignContent: "center", justifyItems: "center", gap: 14, padding: 24, textAlign: "center" }}>
    <Logo url={brand.logo} />
    <h1>{loading ? "Vérification du paiement…" : paid ? "Paiement confirmé" : paymentResult === "cancel" ? "Paiement non terminé" : "Votre commande"}</h1>
    {loading ? <p>NEXO vérifie le règlement auprès de SebPay. Ne relancez pas le paiement.</p>
      : error ? <p>{error}</p>
      : order ? <div className="card" style={{ width: "100%", maxWidth: 360, textAlign: "left" }}>
        <h2>Commande {order.number}</h2>
        <p>Montant : <strong>{fcfa(Number(order.total_fcfa) || 0)}</strong></p>
        <p>État : <strong>{paid ? "Paiement confirmé" : "Paiement en attente de vérification"}</strong></p>
        <p className="muted small">{paid ? "Votre commande est bien enregistrée. Fermez cette fenêtre de paiement avec « Fermer » pour revenir dans NEXO ; la commande sera actualisée automatiquement." : paymentResult === "cancel" ? "Le paiement a été interrompu. Vous pouvez reprendre le règlement depuis ce bouton." : "Ne payez pas une deuxième fois. Le statut sera actualisé après confirmation de SebPay."}</p>
        {!paid && checkoutUrl && <button className="btn" style={{ width: "100%", marginTop: 12 }} onClick={() => window.location.assign(checkoutUrl)}>Reprendre le paiement</button>}
        {!paid && !checkoutUrl && paymentResult === "cancel" && <p className="small muted">Pour relancer le règlement, ouvrez votre espace NEXO et retrouvez cette commande.</p>}
      </div>
      : null}
  </div>;
}

function Main({ mode, user, toast, openClient, guest = false, onAuth }: { mode: "client" | "gestion"; user: Profile; toast: (t: string) => void; openClient: () => void; guest?: boolean; onAuth?: (signup?: boolean) => void }) {
  const { s, reload, err } = useCyber(user.role, user.id, guest);
  useEffect(() => {
    const urlCode = new URLSearchParams(window.location.search).get("parrain");
    if (urlCode && !localStorage.getItem("cyber_pending_referral_code")) localStorage.setItem("cyber_pending_referral_code", urlCode.trim().toUpperCase());
    const code = localStorage.getItem("cyber_pending_referral_code");
    if (guest || !code || mode !== "client") return;
    let active = true;
    void sb.rpc("apply_cyber_referral_code", { p_code: code }).then(({ error }) => {
      if (!active) return;
      localStorage.removeItem("cyber_pending_referral_code");
      if (error) toast(error.message || "Le code de parrainage n’a pas pu être appliqué.");
      else { toast("Code de parrainage appliqué. Bienvenue chez NEXO !"); void reload(); }
    });
    return () => { active = false; };
  }, [user.id, mode]);
  // Le logo partagé devient aussi l'icône web installable (PWA) de cette application.
  useEffect(() => {
    const iconUrl = "/nexo-icon.svg";
    if (!iconUrl) return;
    const extension = (iconUrl.split("?")[0].split(".").pop() || "").toLowerCase();
    const mime = extension === "png" ? "image/png" : extension === "jpg" || extension === "jpeg" ? "image/jpeg" : extension === "svg" ? "image/svg+xml" : "image/webp";
    const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]') ?? document.createElement("link");
    iconLink.rel = "icon"; iconLink.type = mime; iconLink.href = iconUrl;
    if (!iconLink.parentNode) document.head.appendChild(iconLink);
    const appleLink = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]') ?? document.createElement("link");
    appleLink.rel = "apple-touch-icon"; appleLink.type = mime; appleLink.href = iconUrl;
    if (!appleLink.parentNode) document.head.appendChild(appleLink);
    const appName = mode === "client" ? "NEXO" : "NEXO GESTION";
    const manifest = {
      name: appName, short_name: mode === "client" ? "NEXO" : "NEXO",
      description: appName, lang: "fr", start_url: "/", scope: "/", display: "standalone",
      background_color: "#ffffff", theme_color: "#1769E8",
      icons: [{ src: iconUrl, sizes: "any", type: mime, purpose: "any maskable" }]
    };
    const manifestUrl = URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: "application/manifest+json" }));
    const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]') ?? document.createElement("link");
    manifestLink.rel = "manifest"; manifestLink.href = manifestUrl;
    if (!manifestLink.parentNode) document.head.appendChild(manifestLink);
    return () => URL.revokeObjectURL(manifestUrl);
  }, [mode]);
  if (err) return <Offline retry={reload} />;
  return mode === "client" ? <Client s={s} user={user} toast={toast} reload={reload} guest={guest} onAuth={onAuth} /> : <Gestion s={s} user={user} toast={toast} reload={reload} openClient={openClient} />;
}

export default function App() {
  // Garder la hauteur initiale de l'application : le clavier doit se superposer,
  // pas réduire la coque et faire remonter la barre des onglets.
  useEffect(() => {
    const setStableHeight = () => document.documentElement.style.setProperty("--cyber-stable-height", window.innerHeight + "px");
    setStableHeight();
    window.addEventListener("orientationchange", setStableHeight);
    return () => window.removeEventListener("orientationchange", setStableHeight);
  }, []);
  // VITE_APP=client|gestion verrouille l'APK sur une seule application ; sans valeur : sélecteur de test.
  const lock = "client" as const;
  const [mode, setMode] = useState<"client" | "gestion">(lock ?? "client");
  const [user, setUser] = useState<Profile | null | undefined>(undefined);
  const [unlocked, setUnlocked] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authSignup, setAuthSignup] = useState(false);
  const [msg, setMsg] = useState("");
  const [offline, setOffline] = useState(false);
  const [, setTick] = useState(0);
  const toast = (t: string) => { setMsg(t); setTimeout(() => setMsg(""), 2600); };


  useEffect(() => {
    if (!configured) { setUser(null); return; }
    let active = true;
    const refresh = async () => {
      try {
        const profile = (await loadMe()) as Profile | null;
        if (!active || !profile) return;
        setUser(profile);
        // Garder un profil minimal sur l'appareil pour accélérer les prochaines ouvertures.
        try {
          localStorage.setItem("cyber_profile_cache_" + profile.id, JSON.stringify({
            id: profile.id, role: profile.role, phone: profile.phone ?? null,
            first_name: profile.first_name ?? null, last_name: profile.last_name ?? null,
            avatar_url: profile.avatar_url ?? null,
          }));
        } catch { /* Le stockage local peut être indisponible en navigation privée. */ }
      } catch (error) {
        console.error("NEXO session refresh:", error);
        // Ne pas déconnecter l'utilisateur si le réseau est temporairement lent ou indisponible.
      }
    };
    const { data } = sb.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || !session) {
        setUser(null);
        setUnlocked(false);
      } else if (event === "SIGNED_IN" || event === "USER_UPDATED") {
        void refresh();
      }
      // INITIAL_SESSION et TOKEN_REFRESHED ne doivent pas bloquer l'affichage.
    });
    // Ne jamais laisser l'écran d'ouverture bloqué si Safari ou le stockage local
    // tarde à répondre. Après 10 secondes, afficher l'accueil public sans effacer
    // la session ; si elle arrive ensuite, elle sera restaurée normalement.
    const restoreWatchdog = window.setTimeout(() => {
      if (active) {
        console.warn("NEXO session restore timed out; opening public client view.");
        setUser(null);
      }
    }, 10000);
    // Restaurer d'abord la session enregistrée localement, sans attendre la lecture du profil distant.
    void sb.auth.getSession().then(({ data: { session }, error }) => {
      window.clearTimeout(restoreWatchdog);
      if (!active) return;
      if (error || !session?.user) { setUser(null); return; }
      const authUser = session.user;
      const fallback: Profile = {
        id: authUser.id,
        role: authUser.app_metadata?.role === "admin" ? "admin" : "client",
        phone: authUser.user_metadata?.phone ?? null,
        first_name: authUser.user_metadata?.first_name ?? null,
        last_name: authUser.user_metadata?.last_name ?? null,
      } as Profile;
      try {
        const saved = localStorage.getItem("cyber_profile_cache_" + authUser.id);
        const cached = saved ? JSON.parse(saved) as Partial<Profile> : null;
        setUser(cached?.id === authUser.id ? { ...fallback, ...cached, id: authUser.id } as Profile : fallback);
      } catch { setUser(fallback); }
      // Actualiser discrètement le profil depuis Supabase après l'affichage immédiat.
      void refresh();
    }).catch((error) => {
      window.clearTimeout(restoreWatchdog);
      console.error("NEXO local session restore:", error);
      if (active) setUser(null);
    });
    return () => { active = false; window.clearTimeout(restoreWatchdog); data.subscription.unsubscribe(); };
  }, []);
  useEffect(() => {
    const off = () => setOffline(true), on = () => setOffline(false);
    window.addEventListener("offline", off); window.addEventListener("online", on);
    return () => { window.removeEventListener("offline", off); window.removeEventListener("online", on); };
  }, []);

  const denied = user && mode === "gestion" && user.role !== "admin";
  // Le retour SebPay doit être traité avant toute vérification de session : le client
  // peut revenir depuis le navigateur du prestataire sans session Supabase restaurée.
  const paymentParams = new URLSearchParams(window.location.search);
  const paymentValue = paymentParams.get("payment") || "";
  const paymentReturnToken = paymentParams.get("return_token") || "";
  const isPaymentReturn = ["return", "cancel", "cancelled", "success", "failed"].includes(paymentValue)
    || !!paymentReturnToken;
  const paymentResult = /cancel/i.test(paymentValue) ? "cancel" : "return";
  return (
    <div className={`app ${mode === "client" ? "app-client" : "app-gestion"}`}>

      {isPaymentReturn ? <GuestPaymentReturn token={paymentReturnToken} paymentResult={paymentResult} />
        : user === undefined ? <div className="pin" role="status" aria-live="polite" style={{ minHeight: "100dvh", display: "grid", alignContent: "center", justifyItems: "center", gap: 12 }}><Logo url={brand.logo} /><b>Ouverture de NEXO…</b><span className="muted small">Restauration de votre session</span></div>
        : user === null ? (mode === "client" && !authOpen ? <Main mode="client" user={{ id: "public-home", role: "client", phone: null, first_name: null, last_name: null } as Profile} toast={toast} openClient={() => undefined} guest onAuth={(signup) => { setAuthSignup(!!signup); setAuthOpen(true); }} /> : <Login toast={toast} allowSignup={mode === "client"} initialSignup={authSignup} onBack={mode === "client" ? () => setAuthOpen(false) : undefined} />)
        : denied ? <div className="pin"><Logo url={brand.logo} /><h1>Accès réservé</h1><p className="muted">Ce compte n'est pas administrateur.</p><button className="btn" onClick={() => sb.auth.signOut()}>Se déconnecter</button></div>
        : (!unlocked && !["return", "cancel"].includes(new URLSearchParams(window.location.search).get("payment") || "") && (mode === "gestion" || !!localStorage.getItem("cyber_pin_" + user.id))) ? <PinGate user={user} title={mode === "client" ? "Nexo" : "Nexo Gestion"} ok={() => setUnlocked(true)} logout={() => sb.auth.signOut()} />
        : <Main mode={mode} user={user} toast={toast} openClient={() => (lock ? (window.location.href = "intent://#Intent;package=com.cyber.client;end") : setMode("client"))} />}
      {msg && <div className="toast" role="status" aria-live="polite"><span className="toast-icon" aria-hidden="true">{/créée|envoyé|enregistré|activé|réussi/i.test(msg) ? "✓" : "i"}</span><span className="toast-message">{msg}</span></div>}
      {offline && <Offline retry={() => setOffline(!navigator.onLine)} />}
    </div>
  );
}