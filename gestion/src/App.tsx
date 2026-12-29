import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { Capacitor } from "@capacitor/core";
import { APP_VERSION } from "./version";
import { LayoutDashboard, ClipboardList, Image as ImageIcon, Wallet, Settings, CreditCard, Receipt, Wrench, Bell, Home, ShoppingBag, UsersRound, BriefcaseBusiness, Store as StoreIcon, MoreHorizontal, Headset, ShoppingCart, Clock3, CircleCheck, Star, FileText, Send, History, LayoutGrid, Search, UserCircle, CalendarDays, Coins, Scale, ArrowRight, ChartNoAxesColumnIncreasing, BellRing, Plus } from "lucide-react";
import "./style.css";
import ManagementHub from "./ManagementHub";
import CollaboratorPortal from "./CollaboratorPortal";
import AgencyPortal from "./AgencyPortal";
import SubscriptionAdmin from "./SubscriptionAdmin";
import { sb, SUPABASE_URL, SUPABASE_ANON_KEY, signIn, signUp, signUpWithEmail, me as loadMe, savePushToken, removePushToken, registerWebPush, hasWebPushSubscription, unregisterWebPush, getSettings, downloadUrl, checkFile } from "./supabase";
import { useCyber, act, hashPin, verifyPin, applyBrand, brand, type Status, type Pay, type Order, type Profile, type Store, type SupportMessage } from "./store";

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
  aucun: "Aucun paiement", non_confirme: "Paiement non confirmé", confirme: "Payée", refuse: "Paiement refusé",
};
const OrderBadge = ({ order }: { order: Order }) => order.pay === "confirme"
  ? <span className="badge confirme">Payée · {order.hasDeliverable ? "Terminée" : "En cours"}</span>
  : <Badge k={order.status} />;
const fcfa = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " FCFA";
const normalizeGlobalSearch = (value: unknown) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().trim();
const expandGlobalSearch = (query: string) => {
  const normalized = normalizeGlobalSearch(query);
  const terms = [normalized];
  if (/(^|\s)cv($|\s)|curriculum|vitae/.test(normalized)) {
    terms.push("cv", "curriculum vitae", "curriculum", "vitae", "lettre de motivation", "lettre de candidature", "demande d'emploi", "demande de stage", "profil professionnel", "candidature", "emploi", "stage");
  }
  return Array.from(new Set(terms.map(normalizeGlobalSearch).filter(Boolean)));
};
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const configured = !!import.meta.env.VITE_SUPABASE_URL;
const whatsappHref = (phone: string, message: string) => {
  const digits = (phone || "").replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : "";
};
const SERVICE_CATEGORIES = [
  { value: "secretariat_documents", label: "Secrétariat et documents", description: "CV, lettres, saisie, correction, transcription, rapports et mise en page." },
  { value: "graphic_communication", label: "Graphisme et communication", description: "Logos, affiches, flyers, cartes de visite, étiquettes, menus et catalogues." },
  { value: "printing_reprography", label: "Impression et reprographie", description: "Impression, photocopie, reliure, plastification et prestations physiques." },
  { value: "it_assistance", label: "Assistance informatique", description: "Installation de logiciels sous licence, configuration, maintenance, assistance à distance et conseils." },
  { value: "materiel_informatique", label: "Matériels informatiques", description: "Ordinateurs, photocopieurs, imprimantes et accessoires à vendre." },
] as const;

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
const AttachmentCard = ({ name, onOpen, label = "Document joint" }: { name: string; onOpen: () => void; label?: string }) => {
  const ext = (name.split(".").pop() || "FILE").toUpperCase().slice(0, 5);
  const type = /pdf/i.test(ext) ? "PDF" : /doc|docx|odt/i.test(ext) ? "WORD" : /xls|xlsx|csv/i.test(ext) ? "TABLEUR" : /png|jpe?g|webp|gif/i.test(ext) ? "IMAGE" : "FICHIER";
  return <button type="button" onClick={onOpen} aria-label={"Ouvrir " + name}
    style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", maxWidth: 320, padding: 12, marginTop: 6, border: "1px solid var(--line, #e5e7eb)", borderRadius: 14, background: "var(--card, #fff)", color: "var(--text, #18212f)", textAlign: "left" }}>
    <span style={{ display: "grid", placeItems: "center", flex: "0 0 44px", height: 48, borderRadius: 10, background: "var(--soft, #f1f5f9)", fontSize: 10, fontWeight: 900 }}>{type}</span>
    <span style={{ minWidth: 0, flex: 1 }}><b style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 13 }}>{name || "Fichier joint"}</b><small style={{ opacity: .7 }}>{label}</small></span>
    <span aria-hidden="true">↗</span>
  </button>;
};

const ServiceIcon = ({ value }: { value?: string }) => {
  const raw = (value || "📄").trim();
  const isImage = /^(https?:\/\/|data:image\/)/i.test(raw);
  const isShortSymbol = raw.length <= 4 && !/^[a-z0-9\s]+$/i.test(raw);
  return <div className="ico service-icon">{isImage
    ? <img src={raw} alt="" loading="lazy" decoding="async" />
    : isShortSymbol ? raw : "📄"}</div>;
};

const Photo = ({ url, h }: { url: string | null; h?: number }) => (
  <div className="photo" style={{ ...(h ? { height: h } : {}), ...(url ? { backgroundImage: `url(${url})`, backgroundSize: "cover", backgroundPosition: "center", fontSize: 0 } : {}) }}>👩🏾‍💼</div>
);

/* ================= Composants communs (style.css) ================= */
const Logo = ({ url, size = 52 }: { url?: string | null; size?: number }) => (
  <div className="nexo-logo-mark" role="img" aria-label="Logo officiel NEXO" style={{ width: size, height: size, backgroundImage: `url("${url || "/nexo-icon.svg"}")` }} />
);
const Header = ({ sub, right }: { sub: string; right?: ReactNode }) => (
  <div className="header">
    <Logo url="/nexo-icon.svg" size={44} />
    <div><div className="brand">{brand.name}</div><div className="muted small">{sub}</div></div>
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
const TabBar = ({ tabs, on, set }: { tabs: [ReactNode, string][]; on: number; set: (i: number) => void }) => (
  <nav className="tabbar">
    {tabs.map(([ic, lb], i) => (
      <button key={lb} className={`tab ${on === i ? "on" : ""}`} onClick={() => set(i)}>
        <span className="tab-icon">{ic}</span><span>{lb}</span>
      </button>
    ))}
  </nav>
);
const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="field"><label>{label}</label>{children}</div>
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

/* ================= 2. ACTUALITÉS ET PARAMÈTRES (CLIENT) ================= */
const ago = (iso: string) => {
  const m = Math.floor((Date.now() - +new Date(iso)) / 60000);
  if (m < 60) return `il y a ${Math.max(m, 1)} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `il y a ${h} h`;
  const d = Math.floor(h / 24);
  return `il y a ${d} jour${d > 1 ? "s" : ""}`;
};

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
          <div className="row"><Logo url={brand.logo} size={40} /><div><b>{brand.name}</b><div className="muted small">{ago(n.iso)}</div></div></div>
          <h2>{n.t}</h2><p>{n.b}</p>
          {n.img ? <img className="post-img" src={n.img} alt="" /> : <div className="photo" style={{ height: 120 }}>🖼️</div>}
          <div className="row"><button className="chip" onClick={() => act.like(n.id, user.id, n.liked).then(reload)}>{n.liked ? "♥" : "♡"} {n.likes}</button><span className="muted small">💬 0</span></div>
        </div>))}
    </div>
  );
}

/* C08 : paramètres et sous-écrans */
function ClientSettings({ s, user, me, ini, toast, reload }: { s: Store; user: Profile; me: string; ini: string; toast: (t: string) => void; reload: () => void }) {
  const [sub, setSub] = useState<string | null>(null);
  const [push, setPush] = useState(true);
  const [edit, setEdit] = useState(false);
  const [av, setAv] = useState<File | null>(null);
  const [pf, setPf] = useState({ last: user.last_name ?? "", first: user.first_name ?? "", birth: user.birth_date ?? "", sex: user.sex ?? "", idDoc: user.id_document ?? "", email: user.email ?? "" });
  const [pw, setPw] = useState({ a: "", b: "" });
  const [eye, setEye] = useState(false);
  const [pin, setPin] = useState("");
  const [wall, setWall] = useState(localStorage.getItem("cyber_wall"));
  const [upd, setUpd] = useState(false);
  const [loyaltyInfo,setLoyaltyInfo]=useState<{enabled:boolean;balance:number;rewards:{id:string;title:string;description:string|null;points_cost:number}[];entries:{id:string;entry_type:string;points_delta:number;note:string|null;created_at:string}[];requests:{reward_id:string;status:string}[]}>({enabled:false,balance:0,rewards:[],entries:[],requests:[]});
  const [loyaltyLoading,setLoyaltyLoading]=useState(false);
  useEffect(()=>{if(sub!=="Mes points et récompenses")return;let alive=true;setLoyaltyLoading(true);void (async()=>{const [cfg,balance,rewards,entries,requests]=await Promise.all([sb.from("cyber_loyalty_settings").select("enabled").eq("singleton",true).maybeSingle(),sb.from("cyber_loyalty_balances").select("points_balance").eq("client_id",user.id).maybeSingle(),sb.from("cyber_loyalty_rewards").select("id,title,description,points_cost").eq("active",true).order("points_cost"),sb.from("cyber_loyalty_ledger").select("id,entry_type,points_delta,note,created_at").eq("client_id",user.id).order("created_at",{ascending:false}).limit(30),sb.from("cyber_loyalty_redemption_requests").select("reward_id,status").eq("client_id",user.id).eq("status","pending")]);if(!alive)return;const err=cfg.error||balance.error||rewards.error||entries.error||requests.error;if(err)toast(err.message);setLoyaltyInfo({enabled:!!cfg.data?.enabled,balance:Number(balance.data?.points_balance||0),rewards:rewards.data||[],entries:entries.data||[],requests:requests.data||[]});setLoyaltyLoading(false);})();return()=>{alive=false;};},[sub,user.id]);
  const guard = (fn: () => Promise<unknown>, ok: string) => async () => { try { await fn(); toast(ok); reload(); } catch (e: any) { toast(e.message || "Erreur"); } };

  const groups: [string, string[]][] = [
    ["Compte", ["Photo de profil", "Informations personnelles", "Changer mon mot de passe"]],
    ["Sécurité", ["Changer mon code PIN"]],
    ["Fidélité", ["Mes points et récompenses"]],
    ["Préférences", ["Notifications", "Fond d'écran de l'accueil"]],
    ["Aide", ["Contacter l'assistance"]],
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
    else if (sub === "Mes points et récompenses") content = <><h2>Mes points de fidélité</h2>{loyaltyLoading?<p className="muted">Chargement de vos points…</p>:!loyaltyInfo.enabled?<div className="notice">Le programme de fidélité n’est pas encore activé par NEXO.</div>:<><div className="card"><div className="muted small">Votre solde disponible</div><div className="price" style={{fontSize:30}}>{loyaltyInfo.balance} points</div><p className="small muted">Les points sont ajoutés après confirmation du paiement intégral d’une commande éligible.</p></div><h3>Récompenses disponibles</h3>{loyaltyInfo.rewards.length===0?<Empty text="Aucune récompense disponible pour le moment."/>:loyaltyInfo.rewards.map(r=><div className="card" key={r.id}><b>{r.title}</b><div className="row between"><span className="muted small">{r.description||"Avantage NEXO"}</span><b>{r.points_cost} points</b></div>{loyaltyInfo.balance>=r.points_cost?(loyaltyInfo.requests.some(x=>x.reward_id===r.id)?<span className="badge">Demande en attente</span>:<button className="btn small" onClick={async()=>{const {error}=await sb.from("cyber_loyalty_redemption_requests").insert({client_id:user.id,reward_id:r.id,points_cost:r.points_cost});if(error)toast(error.message);else{toast("Demande de récompense envoyée à NEXO.");setLoyaltyInfo(v=>({...v,requests:[...v.requests,{reward_id:r.id,status:"pending"}]}));}}}>Demander cette récompense</button>):<span className="muted small">Il vous manque {r.points_cost-loyaltyInfo.balance} points</span>}</div>)}<h3>Historique des points</h3>{loyaltyInfo.entries.length===0?<Empty text="Aucun mouvement de points."/>:loyaltyInfo.entries.map(e=><div className="list-row" key={e.id}><div className="grow"><b>{e.points_delta>0?"+":""}{e.points_delta} points</b><div className="muted small">{e.note||e.entry_type}</div></div><span className="small muted">{new Date(e.created_at).toLocaleDateString("fr-FR")}</span></div>)}</>}</>;
    else if (sub === "Changer mon mot de passe") content = <>
      <Field label="Nouveau mot de passe"><div className="row"><input type={eye ? "text" : "password"} value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} /><button className="icon-btn" onClick={() => setEye(!eye)}>👁</button></div></Field>
      <Field label="Confirmation"><input type={eye ? "text" : "password"} value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} /></Field>
      <button className="btn" disabled={pw.a.length < 6 || pw.a !== pw.b} onClick={guard(async () => { await act.changePassword(pw.a); setPw({ a: "", b: "" }); }, "Mot de passe modifié")}>Enregistrer</button></>;
    else if (sub === "Changer mon code PIN") content = <>
      <p className="muted">Choisissez 4 chiffres.</p>
      <div className="row" style={{ justifyContent: "center" }}>{[0, 1, 2, 3].map((i) => <div key={i} className="pad-cell">{pin[i] ? "●" : ""}</div>)}</div>
      <div className="field"><input inputMode="numeric" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} placeholder="0000" /></div>
      <button className="btn" disabled={pin.length !== 4} onClick={guard(async () => { localStorage.setItem("cyber_pin_" + user.id, await hashPin(user.id, pin)); setPin(""); }, "Code PIN modifié")}>Enregistrer</button></>;
    else if (sub === "Notifications") content = <>
      <p className="muted">Recevez une alerte quand votre commande change de statut, quand l'équipe vous écrit ou qu'un paiement est confirmé.</p>
      <div className="list-row"><span className="grow bold">Activer les notifications push</span><Switch on={push} set={setPush} /></div></>;
    else if (sub === "Fond d'écran de l'accueil") content = <>
      <div className="hero" style={wall ? { backgroundImage: `linear-gradient(rgba(11,42,111,.6),rgba(11,42,111,.6)), url(${wall})`, backgroundSize: "cover" } : undefined}><b>{me}</b><div className="small">{user.phone}</div></div>
      <button className="btn" onClick={() => pick(async (x) => new Promise<void>((res, rej) => { const r = new FileReader(); r.onload = () => { try { localStorage.setItem("cyber_wall", String(r.result)); setWall(String(r.result)); res(); } catch { rej(new Error("Image trop lourde, choisissez-en une plus petite")); } }; r.readAsDataURL(x); }), toast, "Fond d'écran changé", "image/*")}>Choisir une image</button></>;
    else if (sub === "Mise à jour de l'application") content = <>
      <div className="card"><div className="row between"><span>Version</span><b>1.0.0</b></div><div className="row between"><span>Version d'exécution</span><b>1.0.0</b></div><div className="row between"><span>Numéro de build</span><b>1</b></div></div>
      <button className="btn" onClick={() => setUpd(true)}>Vérifier les mises à jour</button>{upd && <div className="uptodate">Votre application est à jour</div>}</>;
    else content = <p className="muted">Écrivez-nous depuis la conversation d'une commande : l'équipe {brand.name} vous répond directement.</p>;
    return (
      <div className="screen">
        <div className="sub-head"><button className="back" onClick={() => setSub(null)}>‹</button><h2>{sub}</h2><span /></div>
        {content}
      </div>);
  }

  return (
    <div className="screen">
      <h1>Paramètres</h1>
      <div className="hero"><div className="row"><div className="avatar" style={user.avatar_url ? { backgroundImage: `url(${user.avatar_url})`, backgroundSize: "cover", color: "transparent" } : undefined}>{ini}</div><div><b>{me}</b><div className="small">{user.phone}</div></div></div></div>
      {/* Les paramètres de sécurité restent limités au code PIN : aucune biométrie. */}
      {groups.map(([g, rows]) => (
        <div key={g}><h2 style={{ margin: "4px 0 8px" }}>{g}</h2>
          {rows.map((r) => <button key={r} className="list-row" onClick={() => setSub(r)}><span className="grow bold">{r}</span><span className="chev">›</span></button>)}
          </div>))}
      <button className="btn second" onClick={() => act.logout()}>Se déconnecter</button>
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

function ComposerIcon({ name }: { name: "mic" | "paperclip" | "send" | "stop" }) {
  const common = { width: 21, height: 21, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  if (name === "mic") return <svg {...common}><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3m-4 0h8" /></svg>;
  if (name === "paperclip") return <svg {...common}><path d="m8 12.5 7.1-7.1a3.2 3.2 0 0 1 4.5 4.5l-9.2 9.2a5 5 0 0 1-7.1-7.1l9.2-9.2" /></svg>;
  if (name === "stop") return <svg {...common}><rect x="6" y="6" width="12" height="12" rx="2" /></svg>;
  return <svg {...common}><path d="M12 19V5m-6 6 6-6 6 6" /></svg>;
}
function VoiceRecorder({ onSend, toast }: { onSend: (file: File) => Promise<void>; toast: (message: string) => void }) {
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
        setBusy(true); try { await onSend(file); toast("Message vocal envoyé."); } catch (error: any) { toast(error?.message || "Impossible d'envoyer le message vocal."); } finally { setBusy(false); setRecording(false); }
      };
      recorderRef.current = recorder; recorder.start(); setRecording(true); timerRef.current = setTimeout(() => recorder.state === "recording" && recorder.stop(), 60000);
    } catch (error: any) { streamRef.current?.getTracks().forEach((track) => track.stop()); streamRef.current = null; toast(error?.name === "NotAllowedError" ? "Autorisez le micro dans les réglages du navigateur." : "Accès au microphone impossible."); }
  };
  const stop = () => { if (recorderRef.current?.state === "recording") recorderRef.current.stop(); };
  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); if (recorderRef.current?.state === "recording") recorderRef.current.stop(); streamRef.current?.getTracks().forEach((track) => track.stop()); }, []);
  return <button className="icon-btn" disabled={busy} aria-label={recording ? "Arrêter l'enregistrement" : "Enregistrer un message vocal"} title={recording ? "Arrêter et envoyer" : "Enregistrer un message vocal"} onClick={recording ? stop : start}>{busy ? "…" : recording ? "⏹️" : "🎤"}</button>;
}
function VoicePlayer({ path }: { path: string }) {
  const [url, setUrl] = useState(""); const [error, setError] = useState(false);
  useEffect(() => { let active = true; downloadUrl(path).then((value) => { if (active) setUrl(value); }).catch(() => { if (active) setError(true); }); return () => { active = false; }; }, [path]);
  if (error) return <span className="small muted">Audio indisponible</span>;
  return url ? <audio controls preload="none" src={url} style={{ maxWidth: "100%", width: "240px" }}>Votre navigateur ne peut pas lire cet audio.</audio> : <span className="small muted">Chargement du vocal…</span>;
}

function SupportChat({ user, toast }: { user: Profile; toast: (message: string) => void }) {
  const [messages, setMessages] = useState<SupportMessage[]>([]); const [draft, setDraft] = useState(""); const [busy, setBusy] = useState(false);
  const refresh = async () => { try { setMessages(await act.loadSupportMessages(user.id)); } catch (error: any) { toast(error?.message || "Impossible de charger le support."); } };
  useEffect(() => { let active = true; act.loadSupportMessages(user.id).then((rows) => { if (active) setMessages(rows); }).catch((error: any) => { if (active) toast(error?.message || "Impossible de charger le support."); }); return () => { active = false; }; }, [user.id]);
  const send = async () => { if (!draft.trim() || busy) return; const value = draft; setDraft(""); setBusy(true); try { await act.sendSupportMessage(user.id, value, "client", user.id); } catch (error: any) { toast(error?.message || "Le message n'a pas pu être envoyé."); } finally { await refresh(); setBusy(false); } };
  return <div className="card support-chat-card"><div className="row between"><h2>Écrire à NEXO</h2><button className="btn small second" onClick={refresh}>Actualiser</button></div>
    <p className="muted small">Cette conversation est indépendante de vos commandes. L’assistant IA peut vous orienter et l’administration peut reprendre la discussion.</p>
    <div className="chat wa-chat">{messages.map((m) => <div key={m.id} className={"bubble " + (m.sender_role === "client" ? "client" : "admin")}>{m.sender_role === "ai" && <b className="small">Assistant IA · </b>}{m.kind === "voice" && m.audio_path ? <><b className="small">🎤 Message vocal</b><VoicePlayer path={m.audio_path} /></> : m.kind === "file" && m.attachment_path ? <AttachmentCard name={m.file_name || "Fichier joint"} onOpen={() => openFile(m.attachment_path!).catch((e: any) => toast(e.message || "Ouverture impossible."))} /> : m.body}</div>)}</div>
    <div className="row"><div className="field grow"><input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Votre message…" /></div><button className="icon-btn" aria-label="Joindre un fichier" onClick={() => pick(async (file) => { await act.sendSupportFile(user.id, file, "client", user.id); await refresh(); }, toast, "Fichier envoyé")}>📎</button><VoiceRecorder toast={toast} onSend={async (file) => { await act.sendSupportVoice(user.id, file, "client", user.id); await refresh(); }} /><button className="icon-btn" disabled={busy || !draft.trim()} onClick={send}>➤</button></div></div>;
}
function GestionMessageActions({ text, canDelete, toast, onReply, onDelete, children }: {
  text: string; canDelete: boolean; toast: (message: string) => void;
  onReply: () => void; onDelete: () => void; children: ReactNode;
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
  return <div ref={wrapRef} className="message-actions-wrap" onPointerDown={(e) => {
    if ((e.target as HTMLElement).closest(".message-action-menu")) return;
    start.current = { x: e.clientX, y: e.clientY }; clearHold();
    hold.current = window.setTimeout(() => { setOpen(true); start.current = null; }, 650);
  }} onPointerMove={(e) => {
    if (!start.current) return;
    const dx = e.clientX - start.current.x, dy = e.clientY - start.current.y;
    // Un balayage horizontal vers la gauche répond au message sur téléphone.
    if (dx < -36 && Math.abs(dy) < 38) { clearHold(); start.current = null; reply(); }
    else if (Math.abs(dx) > 9 || Math.abs(dy) > 9) clearHold();
  }} onPointerUp={() => { clearHold(); start.current = null; }}
    onPointerCancel={() => { clearHold(); start.current = null; }}
    onContextMenu={(e) => { e.preventDefault(); clearHold(); setOpen(true); }}>
    {children}
    {open && <div className="message-action-menu" role="menu">
      <button type="button" role="menuitem" onClick={reply}><span aria-hidden="true">↩</span>Répondre</button>
      <button type="button" role="menuitem" onClick={copy}><span aria-hidden="true">▢</span>Copier</button>
      {canDelete && <button type="button" role="menuitem" className="danger" onClick={() => { setOpen(false); onDelete(); }}><span aria-hidden="true">⌫</span>Supprimer</button>}
    </div>}
  </div>;
}
function GestionMessageBody({ text }: { text: string }) {
  const match = text.match(/^↪ ([^:\n]+) : ([\s\S]*?)\n\n([\s\S]+)$/);
  if (!match) return <span>{text}</span>;
  return <div className="message-body-with-reply">
    <div className="message-quoted"><b>Réponse à {match[1]}</b><span>{match[2]}</span></div>
    <div className="message-reply-body">{match[3]}</div>
  </div>;
}

function SupportInbox({ s, user, toast, onUnreadCountChange }: { s: Store; user: Profile; toast: (message: string) => void; onUnreadCountChange?: (count: number) => void }) {
  const [rows, setRows] = useState<SupportMessage[]>([]);
  const [threadRows, setThreadRows] = useState<SupportMessage[]>([]);
  const [selected, setSelected] = useState("");
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<{ author: string; text: string } | null>(null);
  const [search, setSearch] = useState("");
  const [mobileThreadOpen, setMobileThreadOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const refresh = async () => {
    try {
      const data = await act.loadSupportInbox();
      setRows(data);
      if (selected) setThreadRows(await act.loadSupportMessages(selected));
    } catch (error: any) { toast(error?.message || "Impossible de charger les demandes de support."); }
  };
  useEffect(() => {
    let active = true;
    act.loadSupportInbox().then((data) => {
      if (active) {
        setRows(data);
      }
    }).catch((error: any) => { if (active) toast(error?.message || "Impossible de charger les demandes de support."); });
    return () => { active = false; };
  }, [s.clients, toast]);
  useEffect(() => {
    if (!selected) { setThreadRows([]); return; }
    let active = true;
    const loadThread = async () => {
      try {
        const data = await act.loadSupportMessages(selected);
        if (!active) return;
        setThreadRows(data);
        const unreadIds = data.filter((message) => message.sender_role === "client" && !message.read_at).map((message) => message.id);
        if (unreadIds.length) {
          const readAt = new Date().toISOString();
          const { error } = await sb.from("messages").update({ read_at: readAt }).in("id", unreadIds);
          if (error) throw error;
          if (!active) return;
          setThreadRows((current) => current.map((message) => unreadIds.includes(message.id) ? { ...message, read_at: readAt } : message));
          setRows((current) => current.map((message) => unreadIds.includes(message.id) ? { ...message, read_at: readAt } : message));
        }
      } catch (error: any) {
        if (active) toast(error?.message || "Impossible de charger cette conversation.");
      }
    };
    void loadThread();
    return () => { active = false; };
  }, [selected, toast]);
  useEffect(() => {
    let active = true;
    const syncInbox = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const data = await act.loadSupportInbox();
        if (!active) return;
        setRows(data);
        if (selected) {
          const messages = await act.loadSupportMessages(selected);
          if (active) setThreadRows(messages);
        }
      } catch { /* La prochaine synchronisation réessaiera sans interrompre la conversation. */ }
    };
    const timer = window.setInterval(() => { void syncInbox(); }, 12000);
    document.addEventListener("visibilitychange", syncInbox);
    return () => { active = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", syncInbox); };
  }, [selected]);

  const clientRef = (id: string) => id.slice(-8).toUpperCase();
  const clients = Array.from(new Set([...s.clients.map((c) => c.id), ...rows.map((m) => m.client_id)])).filter((id) => {
    const c = s.clients.find((x) => x.id === id);
    const q = search.trim().toLocaleLowerCase();
    const identity = [c?.name || "", c?.phone || "", id, clientRef(id)].join(" ").toLocaleLowerCase();
    return !q || identity.includes(q);
  }).sort((a, b) => {
    const aLast = rows.filter((m) => m.client_id === a).reduce((latest, m) => m.created_at > latest ? m.created_at : latest, "");
    const bLast = rows.filter((m) => m.client_id === b).reduce((latest, m) => m.created_at > latest ? m.created_at : latest, "");
    if (aLast !== bLast) return bLast.localeCompare(aLast);
    const aName = s.clients.find((c) => c.id === a)?.name || "";
    const bName = s.clients.find((c) => c.id === b)?.name || "";
    return aName.localeCompare(bName, "fr");
  });
  const unreadTotal = rows.filter((message) => message.sender_role === "client" && !message.read_at).length;
  const unreadForClient = (id: string) => rows.filter((message) => message.client_id === id && message.sender_role === "client" && !message.read_at).length;
  useEffect(() => { onUnreadCountChange?.(unreadTotal); }, [unreadTotal, onUnreadCountChange]);
  const thread = threadRows.filter((m) => m.client_id === selected).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const client = s.clients.find((c) => c.id === selected);
  useEffect(() => { threadEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [thread.length, selected]);
  const lastMessage = (id: string) => rows.filter((m) => m.client_id === id).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const preview = (m?: SupportMessage) => !m ? "Aucun message" : m.kind === "voice" ? "🎤 Message vocal" : m.kind === "file" ? "📎 " + (m.file_name || "Fichier joint") : m.body;
  const stamp = (value?: string) => value ? new Date(value).toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  const send = async () => {
    if (!draft.trim() || !selected || busy) return;
    const value = (replyTo ? "↪ " + replyTo.author + " : " + replyTo.text.slice(0, 180) + "\n\n" : "") + draft.trim(); setDraft(""); setReplyTo(null); setBusy(true);
    try { await act.sendSupportMessage(selected, value, "admin", user.id); await refresh(); }
    catch (error: any) { setDraft(value); toast(error?.message || "Réponse non envoyée."); }
    finally { setBusy(false); }
  };
  return <section className={"support-inbox-page " + (mobileThreadOpen ? "mobile-thread-open" : "mobile-inbox-open")}>
    <div className="support-inbox-heading">
      <div><h2>Messages clients</h2>{unreadTotal > 0 && <p>{unreadTotal} non lu(s)</p>}</div>
      <button className="btn small second support-refresh" onClick={refresh}>↻ Actualiser</button>
    </div>
    <div className="support-inbox-layout">
      <aside className="support-client-panel">
        <div className="support-list-heading"><b>Conversations</b><span>{clients.length} · {unreadTotal} non lu(s)</span></div>
        <div className="field support-search"><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher un client…" aria-label="Rechercher un client" /></div>
        <div className="support-client-list">
          {clients.length === 0 ? <div className="support-list-empty">{rows.length ? "Aucun client trouvé." : "Aucune conversation pour le moment."}</div> :
            clients.map((id) => {
              const c = s.clients.find((x) => x.id === id);
              const last = lastMessage(id);
              const name = c?.name || c?.phone || "Client";
              return <button key={id} className={"support-client-item " + (selected === id ? "active" : "")} onClick={() => { setSelected(id); setDraft(""); setReplyTo(null); setMobileThreadOpen(true); }} aria-pressed={selected === id} aria-label={"Ouvrir la conversation de " + name + ", téléphone " + (c?.phone || "non renseigné") + ", référence " + clientRef(id)}>
                <span className="support-avatar">{name.trim().charAt(0).toUpperCase()}</span>
                <span className="support-client-copy"><b>{name}</b><small>{c?.phone || "Téléphone non renseigné"}</small><small className="support-client-reference">Réf. client : {clientRef(id)}</small><span className="support-client-preview">{preview(last)}</span></span>
                {unreadForClient(id) > 0 && <span className="support-unread-count" aria-label={unreadForClient(id) + " messages non lus"}>{unreadForClient(id)}</span>}
                <time>{stamp(last?.created_at)}</time>
              </button>;
            })}
        </div>
      </aside>
      <section className="support-conversation-panel">
        {!selected ? <div className="support-no-selection"><span>👤</span><b>Sélectionne un client</b></div> : <>
          <header className="support-conversation-header">
            <button type="button" className="support-mobile-back" aria-label="Retour aux conversations" onClick={() => setMobileThreadOpen(false)}>‹</button>
            <span className="support-avatar large">{(client?.name || client?.phone || "C").trim().charAt(0).toUpperCase()}</span>
            <div className="grow"><b>{client?.name || "Client sans nom"}</b><small>{client?.phone || "Téléphone non renseigné"} · Réf. client : {clientRef(selected)}</small></div>
            {whatsappHref(client?.phone || "", `Bonjour ${client?.name || ""}, nous vous contactons au sujet de votre espace NEXO (réf. ${clientRef(selected)}).`) && <a className="btn small second" href={whatsappHref(client?.phone || "", `Bonjour ${client?.name || ""}, nous vous contactons au sujet de votre espace NEXO (réf. ${clientRef(selected)}).`)} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
            <span className="support-status"><i /> Conversation</span>
          </header>
          <div className="support-thread">
            <div className="support-date-label">Conversation avec {client?.name || "le client"}</div>
            {thread.map((m) => {
              const author = m.sender_role === "client" ? "Client" : m.sender_role === "ai" ? "Assistant NEXO" : "Vous · Gestion";
              const content = m.kind === "voice" ? "Message vocal" : m.kind === "file" ? (m.file_name || "Fichier joint") : (m.body || "");
              return <div key={m.id} className={"support-message-row " + (m.sender_role === "client" ? "from-client" : "from-team")}>
                <GestionMessageActions text={content} canDelete={m.sender_role === "admin"} toast={toast}
                  onReply={() => setReplyTo({ author, text: content })}
                  onDelete={async () => {
                    if (!window.confirm("Supprimer ce message envoyé ? Il ne sera plus visible dans la conversation.")) return;
                    try { await act.deleteOwnMessage(m.id, user.id); await refresh(); }
                    catch (e: any) { toast(e?.message || "Suppression impossible."); }
                  }}>
                  <div className="support-message">
                    <b className="support-sender">{author}</b>
                    {m.kind === "voice" && m.audio_path ? <><span className="support-sender">🎤 Message vocal</span><VoicePlayer path={m.audio_path} /></> :
                      m.kind === "file" && m.attachment_path ? <AttachmentCard name={m.file_name || "Fichier joint"} label="Pièce jointe" onOpen={() => openFile(m.attachment_path!).catch((e: any) => toast(e.message || "Ouverture impossible."))} /> : <GestionMessageBody text={m.body || ""} />}
                    <time>{stamp(m.created_at)}</time>
                  </div>
                </GestionMessageActions>
              </div>;
            })}
            <div ref={threadEndRef} />
          </div>
          <footer className="support-composer">
            <div className="support-compose-target">Destinataire : <b>{client?.name || "Client sans nom"}</b> · {client?.phone || "Téléphone non renseigné"} · Réf. {clientRef(selected)}</div>
            {replyTo && <div className="reply-preview"><div><b>Réponse à {replyTo.author}</b><span>{replyTo.text}</span></div><button type="button" aria-label="Annuler la réponse" onClick={() => setReplyTo(null)}>×</button></div>}
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={"Écrire à " + (client?.name || "ce client") + " (" + clientRef(selected) + ")…"} rows={2} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }} />
            <div className="support-composer-actions">
              <div className="row"><button className="icon-btn" aria-label="Joindre un fichier" title="Joindre un fichier" onClick={() => pick(async (file) => { await act.sendSupportFile(selected, file, "admin", user.id); await refresh(); }, toast, "Fichier envoyé")}>📎</button><VoiceRecorder toast={toast} onSend={async (file) => { await act.sendSupportVoice(selected, file, "admin", user.id); await refresh(); }} /></div>
              <button className="btn small support-send" disabled={busy || !draft.trim()} onClick={send}>{busy ? "Envoi…" : "Envoyer ➤"}</button>
            </div>
            <small>Entrée pour envoyer · Maj + Entrée pour aller à la ligne</small>
          </footer>
        </>}
      </section>
    </div>
  </section>;
}


function ComplaintsInbox({ s, user, toast }: { s: Store; user: Profile; toast: (message: string) => void }) {
  type Complaint = { id: string; order_id: string | null; client_id: string | null; subject: string; details: string; priority: string; status: string; resolution: string | null; created_at: string; updated_at: string };
  type Draft = { status: string; priority: string; resolution: string };
  const [rows, setRows] = useState<Complaint[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [filter, setFilter] = useState("open");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState("");
  const load = async () => {
    setLoading(true);
    try {
      const { data, error } = await sb.from("cyber_complaints")
        .select("id,order_id,client_id,subject,details,priority,status,resolution,created_at,updated_at")
        .order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      const next = (data || []) as Complaint[];
      setRows(next);
      setDrafts(Object.fromEntries(next.map((item) => [item.id, {
        status: item.status, priority: item.priority, resolution: item.resolution || ""
      }])));
    } catch (error: any) {
      toast(error?.message || "Impossible de charger les réclamations.");
    } finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  const visible = rows.filter((item) => filter === "all" || (filter === "open" ? !["resolved", "closed"].includes(item.status) : ["resolved", "closed"].includes(item.status)));
  const statusLabel = (value: string) => ({ open: "Nouvelle", investigating: "En cours", resolved: "Résolue", closed: "Clôturée" } as Record<string, string>)[value] || value;
  const priorityLabel = (value: string) => ({ low: "Faible", normal: "Normale", high: "Élevée", urgent: "Urgente" } as Record<string, string>)[value] || value;
  const save = async (item: Complaint) => {
    const draft = drafts[item.id] || { status: item.status, priority: item.priority, resolution: item.resolution || "" };
    setSaving(item.id);
    try {
      const closed = ["resolved", "closed"].includes(draft.status);
      const { error } = await sb.from("cyber_complaints").update({
        status: draft.status, priority: draft.priority, resolution: draft.resolution.trim() || null,
        resolved_by: closed ? user.id : null, resolved_at: closed ? new Date().toISOString() : null,
        updated_at: new Date().toISOString()
      }).eq("id", item.id);
      if (error) throw error;
      toast("Réclamation mise à jour.");
      await load();
    } catch (error: any) { toast(error?.message || "Impossible d’enregistrer cette réclamation."); }
    finally { setSaving(""); }
  };
  return <section className="screen">
    <div className="row between"><div><h1>Réclamations clients</h1><p className="muted small">Consultez les demandes reçues dans NEXO CLIENT et enregistrez leur traitement.</p></div><button className="btn small second" onClick={() => void load()}>↻ Actualiser</button></div>
    <div className="row" style={{gap:8,flexWrap:"wrap",margin:"12px 0 18px"}}>
      <button className={filter === "open" ? "chip on" : "chip"} onClick={() => setFilter("open")}>À traiter</button>
      <button className={filter === "closed" ? "chip on" : "chip"} onClick={() => setFilter("closed")}>Traitées</button>
      <button className={filter === "all" ? "chip on" : "chip"} onClick={() => setFilter("all")}>Toutes ({rows.length})</button>
    </div>
    {loading ? <p className="muted">Chargement des réclamations…</p> : visible.length === 0 ? <Empty text={filter === "open" ? "Aucune réclamation à traiter." : "Aucune réclamation dans cette liste."} /> : visible.map((item) => {
      const client = s.clients.find((entry) => entry.id === item.client_id);
      const order = item.order_id ? s.orders.find((entry) => entry.id === item.order_id) : undefined;
      const draft = drafts[item.id] || { status: item.status, priority: item.priority, resolution: item.resolution || "" };
      return <article className="card" key={item.id} style={{marginBottom:14}}>
        <div className="row between"><span className="badge">{statusLabel(item.status)}</span><span className="small muted">{new Date(item.created_at).toLocaleString("fr-FR")}</span></div>
        <h2 style={{margin:"10px 0 4px"}}>{item.subject}</h2>
        <p className="small muted">{client?.name || "Client"} · {client?.phone || "Téléphone non renseigné"}{order ? " · Commande " + order.num : " · Demande générale"}</p>
        <p style={{whiteSpace:"pre-wrap"}}>{item.details}</p>
        <div className="row" style={{gap:10,flexWrap:"wrap"}}>
          <div className="field grow"><label>Priorité</label><select value={draft.priority} onChange={(e) => setDrafts((all) => ({...all,[item.id]:{...draft,priority:e.target.value}}))}><option value="low">Faible</option><option value="normal">Normale</option><option value="high">Élevée</option><option value="urgent">Urgente</option></select></div>
          <div className="field grow"><label>État</label><select value={draft.status} onChange={(e) => setDrafts((all) => ({...all,[item.id]:{...draft,status:e.target.value}}))}><option value="open">Nouvelle</option><option value="investigating">En cours</option><option value="resolved">Résolue</option><option value="closed">Clôturée</option></select></div>
        </div>
        <div className="field"><label>Réponse / résolution à communiquer</label><textarea rows={3} value={draft.resolution} onChange={(e) => setDrafts((all) => ({...all,[item.id]:{...draft,resolution:e.target.value}}))} placeholder="Notez la solution ou les suites données à cette réclamation." /></div>
        <div className="row between"><span className="small muted">Priorité actuelle : {priorityLabel(item.priority)}</span><button className="btn small" disabled={saving === item.id} onClick={() => void save(item)}>{saving === item.id ? "Enregistrement…" : "Enregistrer le traitement"}</button></div>
      </article>;
    })}
  </section>;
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
  const [globalSearch, setGlobalSearch] = useState("");
  const globalSearchResults: { id: string; kind: string; title: string; subtitle: string; target: string }[] = [];
  const searchTerms = expandGlobalSearch(globalSearch);
  const addGlobalResult = (id: string, kind: string, title: string, subtitle: string, content: unknown, target: string) => {
    const haystack = normalizeGlobalSearch([title, subtitle, content].join(" "));
    if (searchTerms.some((term) => haystack.includes(term))) globalSearchResults.push({ id, kind, title, subtitle, target });
  };
  if (searchTerms.length) {
    s.clients.forEach((client) => addGlobalResult("client:" + client.id, "Client", client.name || "Client", client.phone || "Téléphone non renseigné", [client.id, client.archivedAt], "client:" + client.id));
    s.services.forEach((service) => addGlobalResult("service:" + service.id, "Service / produit", service.name, service.desc + " · " + (service.category || ""), [service.price, service.kind, service.active ? "actif" : "inactif"], "service:" + service.id));
    s.orders.forEach((order) => addGlobalResult("order:" + order.id, "Commande", "Commande " + order.num + " · " + order.client, order.item + " · " + order.date, [order.phone, order.desc, order.total, order.pay, order.method, order.deliveryMethod, order.deliveryStatus, order.deliveryCity, order.deliveryAddress, order.files.map((file) => file.name).join(" "), order.msgs.map((message) => message.text).join(" "), order.products.map((product) => product.name).join(" ")], "order:" + order.id));
    s.expenses.forEach((expense) => addGlobalResult("expense:" + expense.id, "Dépense", expense.label, expense.date + " · " + fcfa(expense.amount), expense.amount, "expense:" + expense.id));
    s.expenseRequests.forEach((expense) => addGlobalResult("expense-request:" + expense.id, "Validation de dépense", expense.description, expense.expense_date + " · " + fcfa(expense.amount), expense.status, "expense:" + expense.id));
    s.withdrawalRequests.forEach((request) => addGlobalResult("withdrawal:" + request.id, "Retrait du portefeuille", request.note || "Demande de retrait", fcfa(request.amount) + " · " + request.status, request.created_at, "wallet"));
    s.wallet.forEach((entry) => addGlobalResult("wallet:" + entry.id, "Mouvement portefeuille", entry.note || (entry.kind === "credit" ? "Crédit" : "Retrait"), fcfa(entry.amount), entry.created_at, "wallet"));
    s.promotions.forEach((promotion) => addGlobalResult("promotion:" + promotion.id, "Promotion", promotion.label, promotion.percent + " % · " + (promotion.active ? "Active" : "Inactive"), [promotion.starts_at, promotion.ends_at], "promotions"));
    s.news.forEach((news) => addGlobalResult("news:" + news.id, "Actualité", news.t, news.b, [news.cat, news.status], "news"));
    s.ads.forEach((ad) => addGlobalResult("ad:" + ad.id, "Publicité", ad.title, ad.active ? "Active" : "Inactive", "", "news"));
    s.notifications.forEach((notification) => addGlobalResult("notification:" + notification.id, "Notification", notification.title, notification.body, notification.created_at, "notifications"));
  }
  const openGlobalSearchResult = (target: string) => {
    setGlobalSearch("");
    if (target.startsWith("order:")) { setTab(1); setMore(null); setOpen(target.slice(6)); return; }
    if (target.startsWith("client:")) { setTab(4); setMore("clients"); setCs(target.slice(7)); return; }
    if (target.startsWith("service:")) { setTab(4); setMore("services"); return; }
    if (target.startsWith("expense:")) { setTab(3); setFin("d"); setMore(null); return; }
    if (target === "wallet") { setTab(4); setMore("wallet"); return; }
    if (target === "promotions") { setTab(4); setMore("promotions"); return; }
    if (target === "news") { setTab(2); setMore(null); return; }
    if (target === "notifications") { setTab(4); setMore("notifications"); }
  };
  const [gmsg, setGmsg] = useState("");
  const [cr, setCr] = useState({ client: "", desc: "", ids: [] as number[], total: "" });
  const [cq, setCq] = useState("");
  const [catalogQuery, setCatalogQuery] = useState("");
  const [catalogCategory, setCatalogCategory] = useState("all");
  const [cs, setCs] = useState<string | null>(null);
  const [showArchivedClients, setShowArchivedClients] = useState(false);
  const [nw, setNw] = useState({ t: "", b: "", cat: "infos", file: null as File | null });
  const [prev, setPrev] = useState(false);
  const [sv, setSv] = useState({ name: "", desc: "", price: "", pricingType: "fixed" as "fixed" | "from" | "admin" | "per_page", category: "secretariat_documents", kind: "prestation" as "prestation" | "produit" | "materiel", stock: "", condition: "", icon: "", file: null as File | null });
  const [promo, setPromo] = useState({ label: "", percent: "100" });
  const [withdrawal, setWithdrawal] = useState({ amount: "", note: "" });
  const notificationInit = useRef(false);
  const seenNotificationIds = useRef(new Set<string>());
  const [liveAlert, setLiveAlert] = useState<{ id: string; kind: string; title: string; body: string; orderId?: string | null } | null>(null);
  const [unreadSupportCount, setUnreadSupportCount] = useState(0);
  const [liveAlertsEnabled, setLiveAlertsEnabled] = useState(() => localStorage.getItem("cyber_live_alerts_" + user.id) === "true");

  useEffect(() => {
    if (!notificationInit.current) {
      s.notifications.forEach((notification) => seenNotificationIds.current.add(notification.id));
      notificationInit.current = true;
      return;
    }
    const ready = s.notifications.filter((notification) => !seenNotificationIds.current.has(notification.id));
    ready.forEach((notification) => seenNotificationIds.current.add(notification.id));
    const pushSoundEnabled = localStorage.getItem("cyber_notifications_sound_" + user.id) !== "false";
    if (ready.length && pushSoundEnabled) {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const audio = new AudioCtx();
          void audio.resume().then(() => {
            const oscillator = audio.createOscillator();
            const gain = audio.createGain();
            oscillator.type = "sine";
            oscillator.frequency.value = 880;
            gain.gain.value = 0.08;
            oscillator.connect(gain);
            gain.connect(audio.destination);
            oscillator.onended = () => { void audio.close(); };
            oscillator.start();
            oscillator.stop(audio.currentTime + 0.18);
          }).catch(() => undefined);
        }
      } catch { /* Son désactivé ou non pris en charge par le navigateur. */ }
    }
  }, [s.notifications, user.id]);

  useEffect(() => {
    let active = true;
    act.loadSupportInbox().then((data) => { if (active) setUnreadSupportCount(data.filter((message) => message.sender_role === "client" && !message.read_at).length); }).catch(() => undefined);
    return () => { active = false; };
  }, [user.id]);

  const enableLiveAlerts = async () => {
    localStorage.setItem("cyber_live_alerts_" + user.id, "true");
    setLiveAlertsEnabled(true);
    let pushMessage = "";
    try {
      if (Capacitor.isNativePlatform()) {
        if (import.meta.env.VITE_FCM_ENABLED !== "true") throw new Error("Les notifications push de cette version Android ne sont pas configurées.");
        if (!localStorage.getItem("cyber_push_token_" + user.id)) {
          const { PushNotifications } = await import("@capacitor/push-notifications");
          const permission = await PushNotifications.requestPermissions();
          if (permission.receive !== "granted") throw new Error("Autorisation des notifications refusée.");
          await PushNotifications.addListener("registration", async (token) => {
            try {
              await savePushToken(token.value, user.id);
              localStorage.setItem("cyber_push_token_" + user.id, token.value);
              toast("Notifications push activées.");
            } catch { toast("Impossible d’enregistrer cet appareil pour les notifications push."); }
          });
          await PushNotifications.addListener("registrationError", () => toast("L’enregistrement des notifications push a échoué."));
          await PushNotifications.register();
        }
      } else {
        await registerWebPush(user.id, "gestion");
      }
    } catch (error: any) {
      pushMessage = error?.message || "Notifications push indisponibles.";
    }
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        const audio = new AudioCtx();
        await audio.resume();
        const oscillator = audio.createOscillator();
        const gain = audio.createGain();
        oscillator.type = "sine"; oscillator.frequency.value = 880; gain.gain.value = 0.07;
        oscillator.connect(gain); gain.connect(audio.destination);
        oscillator.start(); oscillator.stop(audio.currentTime + 0.16);
        oscillator.onended = () => { void audio.close(); };
      }
      toast(pushMessage ? "Alertes à l’écran et son activés. " + pushMessage : "Alertes et notifications push activées sur cet appareil.");
    } catch { toast("Alertes visuelles activées. Le navigateur bloque le son. " + pushMessage); }
  };

  useEffect(() => {
    let active = true;
    const channel = sb.channel("nexo-gestion-live-alerts-" + user.id);
    let dismissTimer: ReturnType<typeof setTimeout> | null = null;
    const notify = (kind: string, title: string, body: string, orderId?: string | null) => {
      if (!active) return;
      const id = kind + "-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7);
      setLiveAlert({ id, kind, title, body, orderId });
      if (dismissTimer) clearTimeout(dismissTimer);
      dismissTimer = setTimeout(() => { if (active) setLiveAlert((current) => current?.id === id ? null : current); }, 12000);
      if (liveAlertsEnabled) {
        try {
          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
          if (AudioCtx) {
            const audio = new AudioCtx();
            void audio.resume().then(() => {
              const oscillator = audio.createOscillator(); const gain = audio.createGain();
              oscillator.type = "sine"; oscillator.frequency.value = kind === "message" ? 1046 : 880;
              gain.gain.value = 0.075; oscillator.connect(gain); gain.connect(audio.destination);
              oscillator.start(); oscillator.stop(audio.currentTime + 0.2);
              oscillator.onended = () => { void audio.close(); };
            }).catch(() => undefined);
          }
        } catch { /* Le navigateur peut bloquer le son tant qu'un geste utilisateur n'a pas autorisé l'audio. */ }
      }
      if ("Notification" in window && Notification.permission === "granted" && document.visibilityState !== "visible") {
        try { new Notification(title, { body, tag: "nexo-" + kind }); } catch { /* Notification non disponible dans ce contexte. */ }
      }
    };
    channel.on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: "sender_role=eq.client" }, (payload: any) => {
      const message = payload.new || {};
      if (!message.order_id && message.thread === "support") setUnreadSupportCount((count) => count + 1);
      notify("message", "Nouveau message client", String(message.body || (message.kind === "voice" ? "Message vocal reçu" : "Un client vous a écrit.")), message.order_id || null);
    });
    channel.on("postgres_changes", { event: "INSERT", schema: "public", table: "orders" }, (payload: any) => {
      const order = payload.new || {};
      notify("order", "Nouvelle commande", "Une nouvelle commande vient d’être reçue" + (order.number ? " · " + order.number : "") + ".", order.id || null);
    });
    channel.on("postgres_changes", { event: "*", schema: "public", table: "payments" }, (payload: any) => {
      const payment = payload.new || {};
      const status = String(payment.status || "").toLowerCase();
      if (payload.eventType === "INSERT" || ["confirme", "confirmed", "paid"].includes(status)) {
        notify("payment", "Mise à jour de paiement", "Un paiement vient d’être enregistré ou confirmé.", payment.order_id || null);
      }
    });
    channel.on("postgres_changes", { event: "INSERT", schema: "public", table: "cyber_complaints" }, (payload: any) => {
      const complaint = payload.new || {};
      notify("complaint", "Nouvelle réclamation", String(complaint.subject || "Une réclamation client vient d’être reçue."), complaint.order_id || null);
    });
    channel.subscribe();
    return () => {
      active = false;
      if (dismissTimer) clearTimeout(dismissTimer);
      void sb.removeChannel(channel);
    };
  }, [user.id, liveAlertsEnabled]);

  useEffect(() => {
    const openNotifications = () => { localStorage.removeItem("cyber_pending_notification"); setTab(4); setMore("notifications"); };
    const refreshData = () => { void reload(); };
    window.addEventListener("cyber-open-notifications", openNotifications);
    window.addEventListener("cyber-refresh-data", refreshData);
    return () => {
      window.removeEventListener("cyber-open-notifications", openNotifications);
      window.removeEventListener("cyber-refresh-data", refreshData);
    };
  }, [reload]);

  const svc = (x: Parameters<typeof act.saveService>[0], m: string) => act.saveService(x).then(() => { toast(m); reload(); }).catch((e) => toast(e.message));
  const updateHomeSections = async (values: Record<string, unknown>, message = "Rubriques de l'accueil mises à jour") => {
    const { error } = await sb.from("app_settings").update(values).eq("id", 1);
    if (error) { toast(error.message); return; }
    toast(message);
    await reload();
  };
  const go = (t: number, m: string | null = null) => { setTab(t); setOpen(null); setMore(m); };
  const ok = (p: R, msg: string) => p.then((r) => { toast(r.error ? r.error.message : msg); if (!r.error) reload(); });
  const t0 = since(period);
  const rec = sum(s.pays.filter((p) => +new Date(p.iso) >= t0).map((p) => p.amount));
  const dep = sum(s.exps.filter((p) => +new Date(p.iso) >= t0).map((p) => p.amount));
  const unpaid = s.orders.filter((o) => o.status !== "annulee" && o.pay !== "confirme").length;
  const waiting = s.orders.filter((o) => o.priceFinalized && o.pay === "non_confirme").length;
  const running = s.orders.filter((o) => o.status === "en_cours").length;
  const toProcess = s.orders.filter((o) => o.pay === "confirme" && !o.hasDeliverable && o.status !== "annulee").length;
  const [adminCancelRequest, setAdminCancelRequest] = useState<{id:string;reason:string;status:string;admin_note:string|null;created_at:string}|null>(null);
  const detail = s.orders.find((o) => o.id === open);
  useEffect(() => {
    let active = true;
    setAdminCancelRequest(null);
    if (detail?.id) void sb.from("cyber_order_cancellation_requests").select("id,reason,status,admin_note,created_at").eq("order_id", detail.id).maybeSingle()
      .then(({data,error}) => { if (!active) return; if (error) { console.warn("NEXO cancellation request:",error.message); return; } setAdminCancelRequest(data || null); });
    return () => { active = false; };
  }, [detail?.id]);
  const decideCancellation = async (decision:"approved"|"rejected") => {
    if (!adminCancelRequest) return;
    const note = window.prompt(decision === "approved" ? "Note pour le client (facultatif) :" : "Pourquoi refusez-vous l’annulation ? (facultatif) :", adminCancelRequest.admin_note || "") || "";
    try {
      const { error } = await sb.rpc("review_order_cancellation", { p_request_id: adminCancelRequest.id, p_decision: decision, p_admin_note: note.trim() || null });
      if (error) throw error;
      toast(decision === "approved" ? "Annulation acceptée. La commande est annulée et ne peut plus être payée." : "Annulation refusée. La commande reste active.");
      await reload();
      const { data } = await sb.from("cyber_order_cancellation_requests").select("id,reason,status,admin_note,created_at").eq("order_id", detail!.id).maybeSingle();
      setAdminCancelRequest(data || null);
    } catch (error:any) { toast(error?.message || "Impossible de traiter cette demande."); }
  };
  const isRevisionOrder = Boolean(detail?.desc.includes("DEMANDE DE MODIFICATION DU DOCUMENT"));
  const revisionDocumentId = detail?.desc.match(/Référence du document\s*:\s*([0-9a-f-]{36})/i)?.[1] || null;
  const revisionReason = detail?.desc.match(/Motif demandé\s*:\s*([\s\S]*?)(?:$)/i)?.[1]?.trim() || "";
  const updateOrderStatus = async (orderId: string, st: Status) => {
    const result = await act.setStatus(orderId, st);
    if (result.error) { toast(result.error.message); return; }
    if (isRevisionOrder && (st === "en_cours" || st === "nouvelle_demande")) {
      const { error } = await sb.from("cyber_document_revision_requests")
        .update({ status: st === "en_cours" ? "in_progress" : "requested" })
        .eq("order_id", orderId);
      if (error) { toast("Commande mise à jour, mais le suivi de modification n’a pas été synchronisé : " + error.message); await reload(); return; }
    }
    toast("Statut mis à jour · client notifié");
    await reload();
  };
  const decide = async (o: Order, v: "confirme" | "refuse") => { if (o.payId) ok(act.decide(o.payId, v, user.id), v === "confirme" ? "Paiement confirmé" : "Paiement refusé"); };
  const name = user.first_name || "Admin";

  const body = () => {
    if (more === "inbox") return <SupportInbox s={s} user={user} toast={toast} onUnreadCountChange={setUnreadSupportCount} />;
    if (more === "organization") return <ManagementHub userId={user.id} />;
    if (more === "guest-orders") return <GuestOrdersAdmin toast={toast} back={() => setMore(null)} />;
    if (more === "client-programs") return <ClientProgramsAdmin s={s} user={user} toast={toast} reload={reload} back={() => setMore(null)} />;
    if (more === "subscriptions") return <SubscriptionAdmin clients={s.clients} toast={toast} back={() => setMore(null)} />;
    if (more === "settings") return <AppSettings s={s} user={user} toast={toast} reload={reload} back={() => setMore(null)} />;

    if (more === "create") {
      const picked = s.services.filter((x) => cr.ids.includes(x.id));
      const auto = sum(picked.map((x) => x.price));
      return (
        <div className="screen gestion-create-order-screen">
          <button className="back" onClick={() => setMore(null)}>‹ Retour</button>
          <h1>Créer une commande</h1>
          <Field label="Client"><select value={cr.client} onChange={(e) => setCr({ ...cr, client: e.target.value })}><option value="">Choisir un client</option>{s.clients.filter((c) => !c.archivedAt).map((c) => <option key={c.id} value={c.id}>{c.name} · {c.phone}</option>)}</select></Field>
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
      <div className="screen gestion-order-detail-screen">
        <button className="back" onClick={() => setOpen(null)}>‹ Retour</button>
        <h2>Commande {detail.num}</h2>
        <div className="card">
          <div className="row between"><b>Client</b><span className="muted small">Réf. {detail.clientId.slice(-8).toUpperCase()}</span></div>
          <div className="bold">{detail.client}</div>
          {detail.phone ? <a href={`tel:${detail.phone}`} className="btn second">☎ Appeler {detail.phone}</a> : <p className="muted small">Aucun numéro de téléphone renseigné</p>}
          <div className="row between"><span className="muted small">{detail.date}</span><Badge k={detail.status} /></div>
        </div>
        {adminCancelRequest && <div className="card">
          <h2>Demande d’annulation du client</h2>
          <div className="row between"><b>{adminCancelRequest.status === "pending" ? "En attente de décision" : adminCancelRequest.status === "approved" ? "Acceptée" : "Refusée"}</b><span className="muted small">{new Date(adminCancelRequest.created_at).toLocaleString("fr-FR")}</span></div>
          <div className="notice"><b>Motif du client</b><p>{adminCancelRequest.reason}</p></div>
          {adminCancelRequest.admin_note && <p className="small muted">Note : {adminCancelRequest.admin_note}</p>}
          {adminCancelRequest.status === "pending" && <div className="row" style={{flexWrap:"wrap"}}>
            <button className="btn" onClick={() => void decideCancellation("approved")}>Accepter l’annulation</button>
            <button className="btn danger" onClick={() => void decideCancellation("rejected")}>Refuser l’annulation</button>
          </div>}
          {adminCancelRequest.status === "pending" && <p className="small muted">Si vous acceptez, la commande sera immédiatement annulée. Si vous refusez, elle restera active.</p>}
        </div>}
        <div className="card">
          <h2>Résumé de la commande</h2>
          <div className="row between"><span>Paiement</span><span className={`badge ${detail.pay}`}>{PAYLABEL[detail.pay]}</span></div>
          <div className="row between"><span>Livraison</span><b>{detail.hasDeliverable ? "Document final envoyé" : "Document final non envoyé"}</b></div>
          <div className="row between"><span>Montant</span><b>{detail.priceFinalized ? fcfa(detail.total) : "Prix à confirmer"}</b></div>
        </div>
        <div className="card"><h2>Livraison et suivi</h2>
          <div className="row between"><span>Mode</span><b>{detail.deliveryMethod === "home" ? "À domicile" : detail.deliveryMethod === "pickup" ? "Retrait officiel" : "Numérique"}</b></div>
          {detail.deliveryMethod !== "digital" && <>
            {detail.deliveryCity && <p className="small">Ville : {detail.deliveryCity}</p>}
            {detail.deliveryAddress && <p className="small">Adresse / point : {detail.deliveryAddress}</p>}
            {detail.deliveryFee > 0 && <p className="small">Frais enregistrés : {fcfa(detail.deliveryFee)}</p>}
            {detail.deliveryInstructions && <p className="small muted">Consignes : {detail.deliveryInstructions}</p>}
            <Field label="État de la livraison"><select value={detail.deliveryStatus} onChange={e=>ok(act.setDeliveryStatus(detail.id,e.target.value),"Suivi de livraison mis à jour")}>
              <option value="a_preparer">À préparer</option><option value="en_preparation">En préparation</option><option value="prete">Prête</option><option value="en_livraison">En livraison</option><option value="livree">Livrée</option><option value="disponible_retrait">Disponible au retrait</option><option value="retiree">Retirée</option><option value="echec">Incident de livraison</option>
            </select></Field>
          </>}
          
        </div>
        {detail.status === "annulee" && <button className="btn danger" onClick={async () => { if (!window.confirm("Retirer cette commande annulée de votre liste ? Elle restera conservée par NEXO.")) return; try { await act.hideCancelledOrder(detail.id); setOpen(null); await reload(); toast("Commande retirée de votre liste."); } catch (e: any) { toast(e.message || "Impossible de retirer cette commande."); } }}>Retirer cette commande de ma liste</button>}

        <div className="card"><h2>Changer le statut</h2><div className="chips">{(["nouvelle_demande", "en_cours", "terminee"] as Status[]).map((st) =>
          <button key={st} className={`chip ${detail.status === st ? "on" : ""}`} onClick={() => void updateOrderStatus(detail.id, st)}>{LABEL[st]}</button>)}</div></div>
        <div className="card"><h2>{isRevisionOrder ? "Demande de modification du document" : "Détails de la demande"}</h2>
          {isRevisionOrder && <div className="notice"><b>Correction demandée par le client</b><p className="small">{revisionReason || "Aucun motif indiqué."}</p><p className="small muted">Le prix définitif doit être confirmé ici. Le client devra régler ce montant avant de télécharger la nouvelle version.</p></div>}
          <div>{detail.item}</div>
          {!detail.priceFinalized && <div className="notice">Prix à confirmer.</div>}
          {(detail.pay === "non_confirme" || detail.pay === "confirme") && <div className="notice">Le montant est verrouillé car un paiement est en attente ou déjà confirmé.</div>}
          <Field label={detail.priceFinalized ? "Prix définitif (FCFA)" : "Confirmer le prix définitif (FCFA)"}><input type="number" min="0" disabled={detail.pay === "non_confirme" || detail.pay === "confirme"} key={detail.id + detail.total} defaultValue={detail.total} onBlur={(e) => ok(act.setPrice(detail.id, Number(e.target.value) || 0), "Prix définitif enregistré")} /></Field>
          
          {detail.desc && <p className="muted">« {detail.desc} »</p>}
          {revisionDocumentId && <button className="btn second" onClick={async () => {
            try {
              const { data, error } = await sb.from("cyber_personal_documents").select("storage_path").eq("id", revisionDocumentId).maybeSingle();
              if (error || !data?.storage_path) throw error ?? new Error("Document original introuvable dans la bibliothèque.");
              const url = await downloadUrl(data.storage_path);
              window.open(url, "_blank", "noopener,noreferrer");
            } catch (error: any) { toast(error?.message || "Ouverture du document original impossible."); }
          }}>Ouvrir le document original à corriger</button>}</div>
        <div className="card"><div className="row between"><h2>Documents et fichiers</h2><button className="btn small second" onClick={() => pick(async (x) => { await act.sendFile(detail.id, x, "admin", user.id); await reload(); }, toast, "Document envoyé dans Messages")}>Ajouter</button></div>
          <b className="small">Documents envoyés par le client ({detail.files.filter((x) => x.kind === "client_upload").length})</b>
          {detail.files.filter((x) => x.kind === "client_upload").length === 0 ? <p className="muted small">Aucun fichier</p> : detail.files.filter((x) => x.kind === "client_upload").map((x) => <AttachmentCard key={x.id} name={x.name} label="Document reçu du client" onOpen={() => openFile(x.path).catch((e: any) => toast(e.message || "Ouverture impossible."))} />)}
          <div style={{ height: 12 }} />
          <b className="small">Documents finaux livrés ({detail.files.filter((x) => x.kind === "deliverable").length})</b>
          {detail.files.filter((x) => x.kind === "deliverable").length === 0 ? <p className="muted small">Aucun fichier livré</p> : detail.files.filter((x) => x.kind === "deliverable").map((x) => <AttachmentCard key={x.id} name={x.name} label="Document final livré" onOpen={() => openFile(x.path).catch((e: any) => toast(e.message || "Ouverture impossible."))} />)}</div>
        <div className="card"><h2>Conversation avec le client</h2>
          <div className="chat wa-chat">{detail.msgs.map((m, i) => {
            const author = m.from === "client" ? "Client" : m.from === "ai" ? "Assistant NEXO" : "Équipe NEXO";
            const content = m.kind === "voice" ? "Message vocal" : m.kind === "file" ? (m.fileName || "Fichier joint") : (m.text || "");
            return <div key={m.id || i} className="message-line">
              <div className={`bubble ${m.from === "client" ? "client" : "admin"}`}>
                <span className="message-author">{author}</span>
                {m.kind === "voice" && m.audioPath ? <><b className="small">🎤 Message vocal</b><VoicePlayer path={m.audioPath} /></>
                  : m.kind === "file" && m.filePath ? <AttachmentCard name={m.fileName || "Fichier joint"} onOpen={() => openFile(m.filePath!).catch((e: any) => toast(e.message || "Ouverture impossible."))} />
                  : m.text}
                <span className="message-time">{new Date(m.iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
              </div>
            </div>;
          })}</div>
          <div className="row wa-composer"><div className="field grow"><input value={gmsg} onChange={(e) => setGmsg(e.target.value)} placeholder="Écrire un message…" /></div>
            <button className="icon-btn" aria-label="Joindre un fichier" onClick={() => pick(async (x) => { await act.sendFile(detail.id, x, "admin", user.id); await reload(); }, toast, "Fichier envoyé dans Messages")}><ComposerIcon name="paperclip" /></button>
            <VoiceRecorder toast={toast} onSend={async (file) => { await act.sendVoice(detail.id, file, "admin", user.id); await reload(); }} />
            <button className="icon-btn" aria-label="Envoyer le message" disabled={!gmsg.trim()} onClick={async () => { const value = gmsg.trim(); if (!value) return; try { const result = await act.sendMsg(detail.id, value, "admin", user.id); if (result.error) throw result.error; setGmsg(""); await reload(); } catch (e: any) { toast(e.message || "Envoi du message impossible."); } }}><ComposerIcon name="send" /></button></div></div>
        {(detail.pay === "confirme" || (detail.priceFinalized && detail.total === 0)) && <button className="btn second" onClick={async () => { try { await downloadReceipt(detail.id); } catch (e: any) { toast(e.message || "Reçu indisponible."); } }}>Télécharger le reçu PDF</button>}
        <div className="card"><div className="row between"><h2>Paiement</h2><Badge k={detail.pay} /></div>
          <div>{detail.priceFinalized ? fcfa(detail.total) : "Prix à confirmer"} · {detail.method}</div>
          <p className="small muted">Le statut est actualisé automatiquement après vérification sécurisée auprès du prestataire de paiement. La gestion ne confirme ni ne refuse manuellement les paiements.</p>
          {detail.proof && <button className="btn second" onClick={() => openFile(detail.proof!, "proofs")}>Voir la preuve</button>}</div>
      </div>);

    if (tab === 0) {
      const completed = s.orders.filter((o) => o.status === "terminee").length;
      const activeServices = s.services.filter((x) => x.active);
      const serviceCounts = activeServices.map((service) => ({
        name: service.name,
        icon: service.icon,
        count: s.orders.filter((o) => o.item.toLowerCase().includes(service.name.toLowerCase())).length,
      })).sort((a, b) => b.count - a.count).slice(0, 3);
      const recentOrders = [...s.orders].sort((a, b) => +new Date(b.iso) - +new Date(a.iso)).slice(0, 6);
      const chartMonths = s.months.slice(-6);
      const maxOrders = Math.max(1, ...chartMonths.map((m) => s.orders.filter((o) => {
        const d = new Date(o.iso); return d.toLocaleDateString("fr-FR", { month: "short" }).replace(".", "").toLowerCase().startsWith(m.m.slice(0,3).toLowerCase());
      }).length));
      const monthOrders = chartMonths.map((m) => {
        const count = s.orders.filter((o) => {
          const d = new Date(o.iso);
          return d.toLocaleDateString("fr-FR", { month: "short" }).replace(".", "").toLowerCase().startsWith(m.m.slice(0,3).toLowerCase());
        });
        return { label: m.m, all: count.length, done: count.filter((o) => o.status === "terminee").length };
      });
      const points = (key: "all" | "done") => monthOrders.map((m, i) => {
        const x = 38 + i * (590 / Math.max(1, monthOrders.length - 1));
        const y = 154 - (m[key] / maxOrders) * 125;
        return x + "," + y;
      }).join(" ");
      const popularMax = Math.max(1, ...serviceCounts.map((x) => x.count));
      return (
        <div className="screen cyber-dashboard">
          <div className="dashboard-heading">
            <div className="dashboard-title-wrap"><span className="dashboard-title-icon"><LayoutDashboard size={30}/></span><div><h1>Tableau de bord</h1></div></div>
            <label className="dashboard-period"><CalendarDays size={19}/><select aria-label="Période du tableau de bord" value={period} onChange={(e)=>setPeriod(e.target.value)}><option value="Ce mois">Ce mois-ci</option><option value="Aujourd’hui">Aujourd’hui</option><option value="7 jours">7 derniers jours</option><option value="6 mois">6 derniers mois</option></select></label>
          </div>
          <section className="nexo-urgent-panel">
            <div className="nexo-urgent-head">
              <div><h2>À traiter</h2><span>Les éléments qui demandent ton attention</span></div>
              <button type="button" className="nexo-notification-link" onClick={() => { setTab(4); setMore("notifications"); }}>Toutes les notifications <Bell size={16}/></button>
            </div>
            <div className="nexo-urgent-grid">
              <button type="button" onClick={() => { setF({ ...f, st: "nouvelle_demande" }); go(1); }}>
                <span className="nexo-urgent-number">{s.orders.filter(o => o.status === "nouvelle_demande").length}</span><span>Nouvelles commandes</span><small>À examiner</small>
              </button>
              <button type="button" onClick={() => { setF({ ...f, st: "paiement_attente" }); go(1); }}>
                <span className="nexo-urgent-number">{s.orders.filter(o => o.pay === "non_confirme").length}</span><span>Paiements à vérifier</span><small>À confirmer</small>
              </button>
              <button type="button" onClick={() => { setTab(4); setMore("msgs"); }}>
                <span className="nexo-urgent-number">{withMsgs.length}</span><span>Commandes avec messages</span><small>Ouvrir les échanges</small>
              </button>
              <button type="button" onClick={() => { setTab(4); setMore("notifications"); }}>
                <span className="nexo-urgent-number">{s.unread}</span><span>Alertes non lues</span><small>À consulter</small>
              </button>
            </div>
            {s.notifications.length > 0 && <div className="nexo-latest-alerts">
              <div className="nexo-latest-title">Dernières alertes</div>
              {s.notifications.slice(0,3).map(n => <button type="button" key={n.id} onClick={() => { setTab(4); setMore("notifications"); }}>
                <span className={n.read_at ? "nexo-alert-dot read" : "nexo-alert-dot"} />
                <span className="nexo-alert-copy"><b>{n.title}</b><small>{n.body}</small></span>
                <time>{new Date(n.created_at).toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"})}</time>
              </button>)}
            </div>}
          </section>
          <div className="dashboard-kpis">
            <button className="dashboard-kpi kpi-orders" onClick={() => { setF({ ...f, st: "tous" }); go(1); }}><span className="kpi-icon blue"><ShoppingCart size={42}/></span><span className="kpi-number">{s.orders.length}</span><span className="kpi-label">Commandes</span><span className="kpi-trend positive">Total enregistré</span></button>
            <button className="dashboard-kpi kpi-revenue" onClick={() => { setFin("p"); go(3); }}><span className="kpi-icon blue"><Wallet size={42}/></span><span className="kpi-number kpi-money">{fcfa(rec)}</span><span className="kpi-label">Recettes</span><span className="kpi-trend positive">Paiements confirmés</span></button>
            <button className="dashboard-kpi kpi-waiting" onClick={() => { setF({ ...f, st: "paiement_attente" }); go(1); }}><span className="kpi-icon amber"><Clock3 size={42}/></span><span className="kpi-number">{waiting}</span><span className="kpi-label">En attente</span><span className="kpi-trend negative">À vérifier</span></button>
            <button className="dashboard-kpi kpi-completed" onClick={() => { setF({ ...f, st: "terminee" }); go(1); }}><span className="kpi-icon teal"><CircleCheck size={42}/></span><span className="kpi-number">{completed}</span><span className="kpi-label">Terminées</span><span className="kpi-trend positive">Travaux terminés</span></button>
          </div>
          <div className="dashboard-middle">
            <section className="dashboard-panel dashboard-activity">
              <div className="dashboard-panel-title"><h2><span className="panel-title-icon"><ChartNoAxesColumnIncreasing size={25}/></span> Activité des commandes</h2><button className="dashboard-select" onClick={() => toast("Période affichée : les 6 derniers mois")}>6 derniers mois⌄</button></div>
              <div className="dashboard-chart-legend"><span><i className="legend-orders" /> Commandes</span><span><i className="legend-completed" /> Terminées</span></div>
              <svg className="orders-line-chart" viewBox="0 0 660 205" role="img" aria-label="Évolution mensuelle des commandes et commandes terminées">
                {[25,67,109,151].map((y,i)=><g key={y}><line x1="38" y1={y} x2="630" y2={y} className="chart-grid"/><text x="24" y={y+4} textAnchor="end" className="chart-axis">{Math.round(maxOrders*(3-i)/3)}</text></g>)}
                {monthOrders.map((m,i)=>{const x=38+i*(590/Math.max(1,monthOrders.length-1));return <g key={m.label}><line x1={x} y1="25" x2={x} y2="154" className="chart-grid vertical"/><text x={x} y="180" textAnchor="middle" className="chart-month">{m.label}</text></g>;})}
                <polyline points={points("all")} className="chart-line chart-line-orders"/>
                <polyline points={points("done")} className="chart-line chart-line-done"/>
                {monthOrders.map((m,i)=>{const x=38+i*(590/Math.max(1,monthOrders.length-1));return <g key={m.label}><circle cx={x} cy={154-(m.all/maxOrders)*125} r="5.5" className="chart-dot-orders"/><circle cx={x} cy={154-(m.done/maxOrders)*125} r="5.5" className="chart-dot-done"/></g>;})}
              </svg>
            </section>
            <section className="dashboard-finance-card">
              <h2><Wallet size={27}/> Résumé financier</h2>
              <div className="finance-total">{fcfa(rec)}</div><div className="finance-caption">Total des recettes</div>
              <div className="finance-line"><span><Coins size={20}/> &nbsp; Dépenses</span><b>{fcfa(dep)}</b></div>
              <div className="finance-line"><span><Scale size={20}/> &nbsp; Solde actuel</span><b className="finance-balance">{fcfa(rec-dep)}</b></div>
              <button onClick={() => go(3)}><ChartNoAxesColumnIncreasing size={18}/> &nbsp; Voir les détails <ArrowRight size={17}/></button>
            </section>
          </div>
          <div className="dashboard-bottom">
            <section className="dashboard-panel dashboard-popular">
              <div className="dashboard-panel-title"><h2><Star size={24} fill="currentColor"/> &nbsp; Services les plus demandés</h2></div>
              {serviceCounts.length===0 ? <p className="dashboard-empty">Aucun service actif enregistré.</p> : serviceCounts.map((x,i)=><div className="popular-service" key={x.name}><span className="popular-service-icon">{x.icon && /^(https?:\/\/|data:image\/)/i.test(x.icon) ? <img src={x.icon} alt="" loading="lazy"/> : x.icon && x.icon.length <= 4 ? x.icon : i===0?<FileText size={29}/>:i===1?<BriefcaseBusiness size={29}/>:<Send size={29}/>}</span><div className="popular-service-info"><span>{x.name}</span><div className="popular-track"><i style={{width:(x.count/popularMax*100)+"%"}}/></div></div><b>{Math.round(x.count/Math.max(1,s.orders.length)*100)}%</b></div>)}
            </section>
            <section className="dashboard-panel dashboard-orders nexo-home-orders">
              <div className="dashboard-panel-title"><h2>Dernières commandes</h2><button className="dashboard-link" onClick={() => go(1)}>Tout voir</button></div>
              <div className="nexo-order-list">{recentOrders.length===0 ? <Empty text="Aucune commande pour le moment."/> : recentOrders.map(o=><button type="button" className="nexo-order-row" key={o.id} onClick={()=>setOpen(o.id)}>
                <span className="nexo-order-symbol"><ShoppingBag size={25}/></span><span className="nexo-order-description"><b>{short(o.num)}</b><small>{o.client} · {o.date}</small></span>
                <span className="nexo-order-value"><b>{o.priceFinalized ? fcfa(o.total) : "Prix à confirmer"}</b><Badge k={o.status}/></span>
              </button>)}</div>
            </section>
            <section className="dashboard-panel dashboard-quick">
              <div className="dashboard-panel-title"><h2><LayoutGrid size={23}/> &nbsp; Raccourcis</h2></div>
              <div className="quick-grid">
                <button onClick={() => go(1)}><ShoppingCart size={29}/><span>Nouvelle commande</span></button>
                <button onClick={() => {setTab(4);setMore("clients");}}><UsersRound size={29}/><span>Gérer clients</span></button>
                <button onClick={() => {setFin("p");go(3);}}><Coins size={29}/><span>Voir finances</span></button>
                <button onClick={() => go(2)}><ImageIcon size={29}/><span>Modifier vitrine</span></button>
              </div>
            </section>
          </div>
        </div>);
    }

    if (tab === 1) {
      const list = [...s.orders].filter((o) => {
        const statusMatches = f.st === "tous"
          || (f.st === "a_payer" ? o.status !== "annulee" && o.pay !== "confirme"
            : f.st === "a_traiter" ? o.pay === "confirme" && !o.hasDeliverable && o.status !== "annulee"
            : f.st === "payees" ? o.pay === "confirme"
            : f.st === "paiement_attente" ? o.pay === "non_confirme"
            : f.st === "paiement_refuse" ? o.pay === "refuse"
            : o.status === f.st);
        return statusMatches
          && (!f.from || o.iso.slice(0, 10) >= f.from)
          && (!f.to || o.iso.slice(0, 10) <= f.to)
          && `${o.client} ${o.phone} ${o.num}`.toLowerCase().includes(f.q.toLowerCase());
      }).sort((a, b) => +new Date(b.iso) - +new Date(a.iso));
      return (
        <div className="screen gestion-orders-screen">
          <div className="nexo-page-heading"><div><span>NEXO GROUP</span><h1>Commandes</h1></div><button type="button" aria-label="Actualiser" onClick={() => { reload(); toast("Commandes actualisées"); }}><History size={24}/></button></div>
          <section className="nexo-list-card"><div className="nexo-list-title"><h2>Commandes</h2><span>{s.orders.length} au total</span></div>
            <label className="nexo-search-field"><Search size={22}/><input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Rechercher une commande ou un client"/></label>
            <div className="filters gestion-orders-filters"><div className="field full"><select value={f.st} onChange={(e) => setF({ ...f, st: e.target.value })}>
              <option value="tous">Toutes les commandes ({s.orders.length})</option><option value="a_traiter">À traiter ({toProcess})</option><option value="a_payer">À payer ({s.orders.filter((o) => o.status !== "annulee" && o.pay !== "confirme").length})</option><option value="payees">Payées ({s.orders.filter((o) => o.pay === "confirme").length})</option>
              <option value="paiement_attente">Paiement à vérifier ({s.orders.filter((o) => o.priceFinalized && o.pay === "non_confirme").length})</option><option value="paiement_refuse">Paiement refusé ({s.orders.filter((o) => o.pay === "refuse").length})</option>
              <option value="nouvelle_demande">Nouvelles ({s.orders.filter((o) => o.status === "nouvelle_demande").length})</option><option value="en_cours">En cours ({s.orders.filter((o) => o.status === "en_cours").length})</option><option value="terminee">Terminées ({s.orders.filter((o) => o.status === "terminee").length})</option><option value="annulee">Annulées ({s.orders.filter((o) => o.status === "annulee").length})</option>
            </select></div><div className="field"><label>Du</label><input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })}/></div><div className="field"><label>Au</label><input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })}/></div></div>
            <button className="btn" onClick={() => setMore("create")}>+ Créer une commande</button>
            <div className="nexo-order-list">{list.length===0 ? <Empty text="Aucune commande pour cette période"/> : list.map(o=><button type="button" className="nexo-order-row" key={o.id} onClick={()=>setOpen(o.id)}>
              <span className="nexo-order-symbol"><ShoppingBag size={25}/></span><span className="nexo-order-description"><b>{short(o.num)}</b><small>{o.client} · {o.date}</small></span><span className="nexo-order-value"><b>{o.priceFinalized ? fcfa(o.total) : "Prix à confirmer"}</b><Badge k={o.status}/></span>
            </button>)}</div>
          </section></div>);
    }

    if (tab === 5) {
      const clients=s.clients.filter(c=>(c.name+" "+c.phone).toLowerCase().includes(cq.toLowerCase())).sort((a,b)=>a.name.localeCompare(b.name,"fr"));
      return <div className="screen nexo-clients-screen"><div className="nexo-page-heading"><div><span>NEXO GROUP</span><h1>Clients</h1></div><button type="button" aria-label="Actualiser les clients" onClick={()=>{reload();toast("Clients actualisés");}}><History size={24}/></button></div>
        <section className="nexo-list-card"><div className="nexo-list-title"><h2>Clients</h2><span>{clients.length}</span></div><label className="nexo-search-field"><Search size={22}/><input value={cq} onChange={e=>setCq(e.target.value)} placeholder="Rechercher un client"/></label>
          <div className="nexo-client-list">{clients.length===0?<Empty text="Aucun client trouvé"/>:clients.map(c=><button type="button" className="nexo-client-row" key={c.id} onClick={()=>{setCs(c.id);setTab(4);setMore("clients");}}>
            <span className="nexo-client-avatar">{(c.name||"?").trim().charAt(0).toLowerCase()}</span><span className="nexo-client-copy"><b>{c.name}</b><small>{c.phone||"Téléphone non renseigné"}</small></span><span className="chev">›</span></button>)}</div>
        </section><p className="nexo-sync-note">© NEXO GESTION · Données synchronisées</p></div>;
    }
    if (tab === 6) {
      const catalogItems = s.services.filter((item) => {
        const matchesText = (item.name + " " + (item.desc || "")).toLocaleLowerCase().includes(catalogQuery.toLocaleLowerCase());
        const matchesCategory = catalogCategory === "all" || (item.category || "secretariat_documents") === catalogCategory;
        return matchesText && matchesCategory;
      });
      const categories = [{ value: "all", label: "Tout" }, ...SERVICE_CATEGORIES.map((category) => ({ value: category.value, label: category.label }))];
      return <div className="screen nexo-catalog-screen">
        <div className="nexo-page-heading"><div><span>NEXO GROUP · ESPACE CATALOGUE</span><h1>Services & produits</h1><p>Gérez les prestations proposées aux clients.</p></div><button type="button" aria-label="Gérer le catalogue" onClick={()=>{setTab(4);setMore("services");}}><Plus size={24}/></button></div>
        <section className="nexo-catalog-hero"><span className="nexo-catalog-eyebrow">CATALOGUE NEXO</span><h2>Tout votre catalogue, au même endroit.</h2><p>Retrouvez les prestations et produits, leurs tarifs et leur disponibilité.</p><div className="nexo-catalog-hero-stats"><span><b>{s.services.length}</b> éléments</span><span><b>{s.services.filter(x=>x.active).length}</b> actifs</span><span><b>{s.services.filter(x=>!x.active).length}</b> désactivés</span></div></section>
        <label className="nexo-search-field nexo-catalog-search"><Search size={22}/><input value={catalogQuery} onChange={e=>setCatalogQuery(e.target.value)} placeholder="Rechercher un service ou produit…"/></label>
        <div className="nexo-catalog-categories">{categories.map(category=><button type="button" key={category.value} className={catalogCategory===category.value?"active":""} onClick={()=>setCatalogCategory(category.value)}>{category.label}</button>)}</div>
        <section className="nexo-catalog-items">
          <div className="nexo-list-title"><h2>Explorer le catalogue</h2><span>{catalogItems.length} élément(s)</span></div>
          {catalogItems.length===0 ? <Empty text="Aucun élément ne correspond à votre recherche."/> : catalogItems.map((x,i)=><article className="nexo-catalog-card" key={x.id}>
            <span className={"nexo-catalog-icon nexo-catalog-icon-gradient tone-"+(i%4)}>{x.icon&&/^(https?:\/\/|data:image\/)/i.test(x.icon)?<img src={x.icon} alt=""/>:x.icon||<FileText size={25}/>}</span>
            <span className="nexo-catalog-copy"><b>{x.name}</b><small>{x.desc||"Une prestation proposée par NEXO."}</small><span className="nexo-catalog-meta">{x.kind==="produit"?"Produit numérique":x.kind==="materiel"?"Matériel informatique":"Prestation"} · {(x.category||"secretariat_documents").replaceAll("_"," ")}</span></span>
            <span className="nexo-catalog-card-side"><b>{x.price?fcfa(x.price):"Sur devis"}</b><small className={x.active?"is-active":"is-disabled"}>{x.active?"Disponible":"Désactivé"}</small></span>
          </article>)}
        </section>
        <button className="nexo-catalog-manage" onClick={()=>{setTab(4);setMore("services");}}><Plus size={19}/> Ajouter ou gérer les prestations</button>
        <p className="nexo-sync-note">© NEXO GESTION · Données synchronisées</p>
      </div>;
    }

    if (tab === 2) return (
      <div className="screen gestion-vitrine-screen">
        <h1>Vitrine</h1>
        <div className="card gestion-vitrine-card"><h2>Accueil</h2>
          <Field label="Titre"><input defaultValue={s.welcomeTitle} onBlur={(e) => ok(act.saveSettings({ welcome_title: e.target.value }), "Enregistré")} /></Field>
          <Field label="Texte"><input defaultValue={s.welcomeText} onBlur={(e) => ok(act.saveSettings({ welcome_text: e.target.value }), "Enregistré")} /></Field>
          <Field label="Bouton"><input defaultValue={s.welcomeButton} onBlur={(e) => ok(act.saveSettings({ welcome_button_label: e.target.value }), "Enregistré")} /></Field>
          </div>
        <div className="card gestion-vitrine-card"><h2>Page Services & produits</h2>
          <Field label="Petit titre"><input defaultValue={s.catalogEyebrow} onBlur={(e) => ok(act.saveSettings({ catalog_eyebrow: e.target.value }), "Enregistré")} /></Field>
          <Field label="Titre principal"><input defaultValue={s.catalogTitle} onBlur={(e) => ok(act.saveSettings({ catalog_title: e.target.value }), "Enregistré")} /></Field>
          <Field label="Description"><textarea rows={4} defaultValue={s.catalogDescription} onBlur={(e) => ok(act.saveSettings({ catalog_description: e.target.value }), "Enregistré")} /></Field>
          <Field label="Message de confirmation"><input defaultValue={s.catalogTrustText} onBlur={(e) => ok(act.saveSettings({ catalog_trust_text: e.target.value }), "Enregistré")} /></Field>
          </div>
        <div className="card gestion-vitrine-card"><h2>Publier une actualité</h2>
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
        <h1>Finances</h1>
        <div className="chips"><button className={`chip ${fin === "p" ? "on" : ""}`} onClick={() => setFin("p")}>Paiements</button>
          <button className={`chip ${fin === "d" ? "on" : ""}`} onClick={() => setFin("d")}>Dépenses</button></div>
        <div className="stat sold"><span className="small">Solde actuel</span><b>{fcfa(s.recettes - s.depenses)}</b></div>
        {fin === "p" ? <>
          <h2>Suivi automatique des paiements ({waiting})</h2>
          {waiting === 0 ? <Empty text="Aucun paiement en attente" /> : <>
            <p className="small muted">Les paiements SebPay sont confirmés automatiquement après vérification auprès du prestataire. Aucune confirmation manuelle n’est nécessaire.</p>
            {s.orders.filter((o) => o.priceFinalized && o.pay === "non_confirme").map((o) => (
              <div key={o.id} className="list-row"><div className="grow"><div className="bold">{o.client} · {short(o.num)}</div><div className="muted small">{fcfa(o.total)} · {o.method}</div><div className="muted small">En attente du retour sécurisé du prestataire de paiement</div></div><span className="badge non_confirme">En attente</span></div>))}
          </>}</> : <>
          <div className="card"><h2>Ajouter une dépense</h2>
            <Field label="Description"><input value={exp.label} onChange={(e) => setExp({ ...exp, label: e.target.value })} /></Field>
            <Field label="Montant (FCFA)"><input type="number" value={exp.amount} onChange={(e) => setExp({ ...exp, amount: e.target.value })} /></Field>
            <Field label="Date"><input type="date" value={exp.date} onChange={(e) => setExp({ ...exp, date: e.target.value })} /></Field>
            <button className="btn" disabled={!exp.label.trim() || !Number(exp.amount) || Number(exp.amount) <= 0} onClick={() => ok(act.addExpense(exp.label.trim(), Number(exp.amount), exp.date), Number(exp.amount) >= 25000 ? "Demande envoyée : les deux PDG doivent valider cette dépense." : "Dépense enregistrée").then(() => setExp({ label: "", amount: "", date: today() }))}>{Number(exp.amount) >= 25000 ? "Demander les validations" : "Enregistrer la dépense"}</button>
            <p className="muted small">À partir de 25 000 FCFA, deux validations distinctes des PDG sont obligatoires avant l'enregistrement.</p></div>
          <h2>Dépenses en attente de validation</h2>
          {s.expenseRequests.filter((r) => r.status === "pending").length === 0 ? <Empty text="Aucune dépense en attente" /> : s.expenseRequests.filter((r) => r.status === "pending").map((r) => <div key={r.id} className="list-row"><div className="grow"><div className="bold">{r.description} · {fcfa(r.amount)}</div><div className="muted small">{r.expense_date} · {r.first_approved_by ? "1re validation reçue, attente du second PDG" : "En attente des deux PDG"}</div></div><button className="btn small" onClick={() => ok(act.approveExpense(r.id), "Demande validée.")}>Valider</button></div>)}
          <h2>Historique des dépenses</h2>
          <div>{s.expenses.map((e) => <div key={e.id} className="list-row"><div className="grow"><div className="bold">{e.label}</div><div className="muted small">{e.date} · {fcfa(e.amount)}</div></div><button className="btn small second" onClick={() => { if (window.confirm(`Supprimer définitivement la dépense « ${e.label} » de ${fcfa(e.amount)} ? Cette action sera inscrite au journal d’audit.`)) void ok(act.delExpense(e.id), "Dépense supprimée."); }}>Supprimer</button></div>)}</div></>}
      </div>);

    return (
      <div className="screen">
        <h1>Plus</h1>
        <div className="hero"><div className="row"><div className="avatar">{name[0].toUpperCase()}</div><div><b>{name}</b><div className="small">Administrateur · {brand.name}</div></div></div></div>
        {([["Organisation, équipes et suivi", () => setMore("organization")], ["Messages", () => setMore("msgs")], ["Réclamations clients", () => setMore("complaints")], ["Fidélité, parrainage et avis", () => setMore("client-programs")], ["Abonnements", () => setMore("subscriptions")], ["Clients", () => setMore("clients")], ["Services, produits et prix", () => setMore("services")], ["Promotions", () => setMore("promotions")], ["Portefeuille NEXO", () => setMore("wallet")], ["Paramètres de l'app", () => setMore("settings")], ["Ouvrir l'App Client", openClient]] as [string, () => void][]).map(([r, fn]) =>
          <button key={r} className="list-row" onClick={fn}><span className="grow bold">{r}</span><span className="chev">›</span></button>)}
        <button className="btn second" onClick={() => act.logout()}>Se déconnecter</button>
      </div>);
  };

  const withMsgs = s.orders.filter((o) => o.msgs.length > 0);
  const cl = s.clients.find((c) => c.id === cs);
  const navTabs: [ReactNode, string][] = [[<Home size={22}/>, "Accueil"], [<ShoppingBag size={22}/>, "Commandes"], [<UsersRound size={22}/>, "Clients"], [<LayoutGrid size={22}/>, "Catalogue"], [<MoreHorizontal size={22}/>, "Plus"]];
  const mobileNavActive = tab === 5 ? 2 : tab === 6 ? 3 : tab;
  return (
    <>
      <div className="gestion-layout">
        <aside className="gestion-sidebar">
          <div className="gestion-sidebar-brand"><Logo url={brand.logo} size={42} /><div><b>NEXO</b><small>GESTION</small></div></div>
          <nav className="gestion-side-nav" aria-label="Navigation principale">
            <button className={tab===0?"active":""} onClick={()=>go(0)}><span><Home size={25} fill="currentColor"/></span>Accueil</button>
            <button className={tab===1?"active":""} onClick={()=>go(1)}><span><ShoppingBag size={24}/></span>Commandes</button>
            <button className={tab===2?"active":""} onClick={()=>go(2)}><span><StoreIcon size={25}/></span>Vitrine</button>
            <button className={tab===3?"active":""} onClick={()=>go(3)}><span><Wallet size={25}/></span>Finances</button>
            <button className={tab===4?"active":""} onClick={()=>{setTab(4);setMore("msgs");}}><span><MoreHorizontal size={25}/></span>Plus</button>
          </nav>
          <button className="gestion-sidebar-support" onClick={()=>{setTab(4);setMore("inbox");}}><Headset size={36}/><b>Messages<br/>clients</b></button>
        </aside>
        <main className="gestion-main">
          <Header sub="" right={<><div className="gestion-search-wrap"><div className="gestion-search"><Search size={23}/><input aria-label="Rechercher dans NEXO GESTION" placeholder="Rechercher partout : nom, CV, commande..." value={globalSearch} onChange={(e)=>setGlobalSearch(e.target.value)} /></div>{globalSearch.trim() && <div className="gestion-search-results" role="listbox" aria-label="Résultats de recherche">{globalSearchResults.length === 0 ? <div className="gestion-search-empty">Aucun résultat correspondant.</div> : <><div className="gestion-search-count">{globalSearchResults.length} résultat(s) trouvé(s)</div>{globalSearchResults.slice(0,40).map((result)=><button type="button" key={result.id} className="gestion-search-result" role="option" onClick={()=>openGlobalSearchResult(result.target)}><span className="gestion-search-kind">{result.kind}</span><b>{result.title}</b><small>{result.subtitle}</small></button>)}</> }</div>}</div><button className="icon-btn" aria-label="Boîte de réception" title="Messages clients" onClick={() => { setTab(4); setMore("inbox"); }}><Headset size={23}/>{unreadSupportCount > 0 && <b className="count">{unreadSupportCount > 99 ? "99+" : unreadSupportCount}</b>}</button><button className={"icon-btn " + (liveAlertsEnabled ? "alerts-enabled" : "")} aria-label="Activer les alertes" title="Activer le son et les notifications sur cet appareil" onClick={() => void enableLiveAlerts()}><BellRing size={21}/></button><button className="icon-btn" aria-label="Notifications" onClick={() => { setTab(4); setMore("notifications"); }}><Bell size={25}/>{s.unread > 0 && <b className="count">{s.unread}</b>}</button><span className="header-separator"/><button className="gestion-admin-menu" onClick={()=>{setTab(4);setMore("settings");}}><span className="gestion-header-avatar"><UserCircle size={34}/></span><b>Admin</b><span>⌄</span></button></>} />
          {liveAlert && <div className="gestion-live-alert" role="alert">
            <span className="gestion-live-alert-icon">{liveAlert.kind === "message" ? "✉" : liveAlert.kind === "order" ? "▣" : liveAlert.kind === "payment" ? "₣" : "!"}</span>
            <span className="gestion-live-alert-copy"><b>{liveAlert.title}</b><small>{liveAlert.body}</small></span>
            <button type="button" onClick={() => { const alert = liveAlert; setLiveAlert(null); if (alert.kind === "message" && alert.orderId) { setTab(1); setMore(null); setOpen(alert.orderId); } else if (alert.kind === "message") { setTab(4); setMore("inbox"); } else if (alert.kind === "complaint") { setTab(4); setMore("complaints"); } else if (alert.orderId) { setTab(1); setMore(null); setOpen(alert.orderId); } }}>Ouvrir</button>
            <button type="button" className="gestion-live-alert-close" aria-label="Fermer l’alerte" onClick={() => setLiveAlert(null)}>×</button>
          </div>}
          {!(tab === 4 && more === "msgs") && body()}
          <TabBar on={mobileNavActive} set={(i) => { if(i===2) go(5); else if(i===3) go(6); else go(i); }} tabs={navTabs} />
        </main>
      </div>

      {tab === 4 && more === "notifications" && <Sheet title={`Notifications · ${s.unread} non lue(s)`} close={() => setMore(null)}>
        {s.unread > 0 && <button className="btn second" style={{width:"100%",marginBottom:10}} onClick={async()=>{try{await Promise.all(s.notifications.filter(n=>!n.read_at).map(n=>act.markNotificationRead(n.id)));await reload();toast("Notifications lues");}catch(e:any){toast(e.message||"Mise à jour impossible");}}}>Tout marquer comme lu</button>}
        {s.notifications.length === 0 ? <Empty text="Aucune notification" /> : s.notifications.map((n) => <button key={n.id} className="list-row nexo-notification-row" style={{ width: "100%", textAlign: "left", opacity: n.read_at ? .7 : 1 }} onClick={async () => {
          try { if (!n.read_at) await act.markNotificationRead(n.id); await reload(); } catch (e: any) { toast(e.message || "Impossible de mettre à jour la notification."); }
          setMore(null);
          const order = n.order_id ? s.orders.find((o) => o.id === n.order_id) : undefined;
          if (order) { setTab(1); setOpen(order.id); }
        }}>
          <div className="grow"><b>{n.title}</b><div className="small muted">{n.body}</div><div className="small muted">{new Date(n.created_at).toLocaleString("fr-FR")}</div></div>
          {!n.read_at && <span className="badge">Nouveau</span>}
        </button>)}
      </Sheet>}

      {tab === 4 && more === "msgs" && <section className="screen nexo-messages-screen">
        <div className="nexo-page-heading"><div><span>NEXO GROUP · MESSAGERIE</span><h1>Discussions</h1><p>Vos conversations avec les clients.</p></div><button type="button" aria-label="Actualiser les messages" onClick={()=>{void reload();toast("Messagerie actualisée");}}><History size={23}/></button></div>
        <button type="button" className="nexo-support-card" onClick={()=>setMore("inbox")}><span className="nexo-message-avatar support">C</span><span className="nexo-message-copy"><b>Équipe NEXO</b><small>Assistance et renseignements</small></span><span className="nexo-message-chevron">›</span></button>
        <div className="nexo-messages-section-title">DISCUSSIONS DE COMMANDES <span>{withMsgs.length}</span></div>
        {withMsgs.length===0 ? <Empty text="Aucune discussion de commande pour le moment."/> : [...withMsgs].reverse().map((o,i)=><button type="button" key={o.id} className="nexo-order-message-card" onClick={()=>{go(1);setOpen(o.id);}}>
          <span className={"nexo-message-avatar tone-"+(i%4)}><FileText size={24}/></span><span className="nexo-message-copy"><b>{short(o.num)}</b><small>{o.msgs[o.msgs.length-1]?.text || "Ouvrir la discussion"}</small></span><span className="nexo-message-chevron">›</span>
        </button>)}
        <p className="nexo-sync-note">© NEXO GESTION · Discussions synchronisées</p>
      </section>}

      {tab === 4 && more === "clients" && <Sheet title={cl ? cl.name : "Clients"} close={() => { setMore(null); setCs(null); }}>
        {!cl ? <><div className="row" style={{alignItems:"end",gap:8}}><div className="field grow"><input value={cq} onChange={(e) => setCq(e.target.value)} placeholder="Rechercher un client…" /></div>
          <button className="btn small second" onClick={() => setShowArchivedClients(v => !v)}>{showArchivedClients ? "Voir actifs" : "Voir archivés"}</button></div>
          {s.clients.filter((c) => (!!c.archivedAt) === showArchivedClients && `${c.name} ${c.phone}`.toLowerCase().includes(cq.toLowerCase())).map((c) => <div key={c.id} className="list-row">
            <button className="grow row" style={{textAlign:"left",background:"transparent",border:0,padding:0}} onClick={() => setCs(c.id)}>
              <div className="ico">{c.name[0]}</div><div className="grow"><div className="bold">{c.name}</div><div className="muted small">{c.phone}</div></div><span className="chev">›</span></button>
            <button className="btn small second" onClick={async () => {const action=c.archivedAt?"réactiver":"archiver";if(!window.confirm(`Voulez-vous ${action} ce client ? Son historique de commandes sera conservé.`))return;const {error}=await sb.from("profiles").update({archived_at:c.archivedAt?null:new Date().toISOString()}).eq("id",c.id);if(error)toast(error.message||"Modification impossible.");else{toast(c.archivedAt?"Client réactivé.":"Client archivé.");void reload();}}}>{c.archivedAt?"Réactiver":"Archiver"}</button>
          </div>)}
          {s.clients.filter((c) => (!!c.archivedAt) === showArchivedClients).length === 0 && <Empty text={showArchivedClients?"Aucun client archivé":"Aucun client actif"} />}</> : <>
          <p className="muted">Téléphone : {cl.phone}</p>
          <h2>Commandes</h2>
          {s.orders.filter((o) => o.clientId === cl.id).map((o) => <button key={o.id} className="list-row" onClick={() => { setCs(null); go(1); setOpen(o.id); }}>
            <div className="grow bold">{short(o.num)}</div><Badge k={o.status} /></button>)}
          <button className="btn" onClick={() => { const o = s.orders.filter((x) => x.clientId === cl.id)[0]; if (o) { setCs(null); go(1); setOpen(o.id); } else toast("Aucune commande : créez-en une d'abord"); }}>Écrire</button></>}
      </Sheet>}

      {tab === 4 && more === "complaints" && <Sheet title="Réclamations clients" close={() => setMore(null)}><ComplaintsInbox s={s} user={user} toast={toast} /></Sheet>}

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
          <button className="btn" disabled={!Number(withdrawal.amount) || Number(withdrawal.amount) <= 0 || Number(withdrawal.amount) > (sum(s.wallet.map((w) => w.kind === "credit" ? w.amount : -w.amount)) - s.withdrawalRequests.filter((r) => r.status === "pending").reduce((total, r) => total + r.amount, 0)) || !withdrawal.note.trim()} onClick={() => ok(act.requestWalletWithdrawal(Number(withdrawal.amount), withdrawal.note.trim()), "Demande de retrait envoyée. Les deux PDG doivent la valider.").then(() => setWithdrawal({ amount: "", note: "" }))}>Demander un retrait</button>
          <p className="small muted">Un retrait n'est effectué qu'après deux validations distinctes des PDG.</p>
        </div>
        <h2>Demandes de retrait en attente</h2>
        {s.withdrawalRequests.filter((r) => r.status === "pending").length === 0 ? <Empty text="Aucune demande en attente" /> : s.withdrawalRequests.filter((r) => r.status === "pending").map((r) => <div key={r.id} className="list-row"><div className="grow"><b>{fcfa(r.amount)}</b><div className="small muted">{r.note} · {r.first_approved_by ? "1re validation reçue, attente du second PDG" : "En attente des deux PDG"}</div></div><button className="btn small" onClick={() => ok(act.approveWalletWithdrawal(r.id), "Validation enregistrée. Actualisez pour voir l'état définitif.")}>Valider</button></div>)}
        <h2>Historique</h2>
        {s.wallet.length === 0 ? <Empty text="Aucune opération enregistrée" /> : s.wallet.map((w) => <div key={w.id} className="list-row"><div className="grow"><b>{w.kind === "credit" ? "Entrée" : "Retrait"}</b><div className="small muted">{w.note} · {new Date(w.created_at).toLocaleDateString("fr-FR")}</div></div><span className={w.kind === "credit" ? "price" : "neg"}>{w.kind === "credit" ? "+" : "−"} {fcfa(w.amount)}</span></div>)}
      </Sheet>}

      {tab === 4 && more === "services" && <Sheet title="Services, produits et prix" close={() => setMore(null)}>
        <section className="card">
          <h2>Rubriques de l'accueil NEXO CLIENT</h2>
          <p className="small muted">Choisissez les rubriques visibles et la façon de sélectionner les prestations mises en avant.</p>
          <div className="row between"><b>Afficher « Prestations populaires »</b><Switch on={s.showPopularServices} set={(v) => void updateHomeSections({ show_popular_services: v })} /></div>
          {s.showPopularServices && <>
            <Field label="Sélection des prestations populaires">
              <select value={s.popularServicesMode} onChange={(e) => void updateHomeSections({ popular_services_mode: e.target.value })}>
                <option value="automatic">Automatique selon les commandes</option>
                <option value="manual">Choisir manuellement</option>
              </select>
            </Field>
            {s.popularServicesMode === "automatic"
              ? <p className="small muted">NEXO CLIENT affichera automatiquement les prestations actives les plus commandées par les clients au cours des 30 derniers jours. Les commandes annulées ne comptent pas.</p>
              : <div>
                  <p className="small muted">Cochez les prestations à afficher. Elles apparaîtront dans l'ordre de sélection et jusqu'à quatre seront visibles.</p>
                  {s.services.filter((x) => x.kind === "prestation" && x.active).map((x) => <label key={x.id} className="row" style={{alignItems:"center",gap:10,padding:"8px 0"}}>
                    <input type="checkbox" checked={s.popularServiceIds.includes(x.id)} onChange={(e) => {
                      const ids = e.target.checked ? [...s.popularServiceIds, x.id] : s.popularServiceIds.filter((id) => id !== x.id);
                      void updateHomeSections({ popular_service_ids: ids });
                    }} />
                    <span className="grow">{x.name}</span>
                  </label>)}
                  {s.services.filter((x) => x.kind === "prestation" && x.active).length === 0 && <p className="small muted">Aucune prestation active à sélectionner.</p>}
                </div>}
          </>}
          <div className="divider" />
          <h3>Catégories du catalogue</h3>
          <p className="small muted">Activez ou masquez chaque catégorie dans NEXO Client. Les services et articles restent enregistrés dans Gestion.</p>
          {SERVICE_CATEGORIES.map((category) => <div className="row between" key={category.value}><div className="grow"><b>{category.label}</b><div className="small muted">{s.services.filter((item) => (item.category || "secretariat_documents") === category.value).length} service(s) ou article(s)</div></div><Switch on={!s.hiddenCatalogCategories.includes(category.value)} set={(visible) => { const hidden = visible ? s.hiddenCatalogCategories.filter((value) => value !== category.value) : [...s.hiddenCatalogCategories, category.value]; void updateHomeSections({ hidden_catalog_categories: hidden }, "Visibilité de la catégorie mise à jour"); }} /></div>)}
          <div className="divider" />
          <div className="row between"><b>Afficher « Matériels informatiques »</b><Switch on={s.showHardwareSection} set={(v) => void updateHomeSections({ show_hardware_section: v })} /></div>
          <p className="small muted">Les matériels affichés sont ceux que vous ajoutez dans cette page avec le type « Matériel informatique à vendre » et qui sont actifs. Les modifications du stock, du prix et de la disponibilité sont reprises automatiquement.</p>
        </section>
        <section className="card" style={{border:"1px solid var(--line, #dbe4f0)"}}>
          <h2>Formules de création de CV</h2>
          <p className="small muted">Préparez les deux prestations séparées. Les nouveaux tarifs sont créés désactivés pour éviter toute commande gratuite avant votre réglage.</p>
          <button className="btn" onClick={async () => {
            try {
              const autonomous = s.services.find((x) => x.kind === "prestation" && /^cv\s*(autonome|en ligne|créé par le client)$/i.test(x.name.trim()));
              const legacy = s.services.find((x) => x.kind === "prestation" && /^(cv professionnel|création de cv|cv)$/i.test(x.name.trim()));
              if (!autonomous && legacy) {
                await act.saveService({ ...legacy, name: "CV autonome", desc: "Le client crée et personnalise lui-même son CV dans NEXO." });
              } else if (!autonomous) {
                await act.saveService({ name: "CV autonome", desc: "Le client crée et personnalise lui-même son CV dans NEXO.", price: 0, pricingType: "fixed", active: false, kind: "prestation", category: "secretariat_documents" });
              }
              const adminCv = s.services.find((x) => x.kind === "prestation" && /cv.*administration|administration.*cv/i.test(x.name));
              if (!adminCv) {
                await act.saveService({ name: "CV réalisé par l’administration", desc: "Réalisation du CV par l'équipe NEXO à partir des informations du client.", price: 0, pricingType: "fixed", active: false, kind: "prestation", category: "secretariat_documents" });
              }
              toast("Les deux formules CV sont préparées. Définissez leurs prix puis activez-les.");
              await reload();
            } catch (error: any) {
              toast(error?.message || "Impossible de préparer les formules CV.");
            }
          }}>Préparer les deux formules CV</button>
          <p className="small muted">Après préparation, vous pouvez saisir ici les deux tarifs séparément. Enregistrez chaque prix : l'activation reste indépendante dans la liste des prestations.</p>
          {[
            { key: "autonome", label: "CV autonome", match: (name: string) => /^cv\s*(autonome|en ligne|créé par le client)$/i.test(name.trim()) },
            { key: "admin", label: "CV réalisé par l’administration", match: (name: string) => /cv.*administration|administration.*cv/i.test(name) },
          ].map((formula) => {
            const service = s.services.find((x) => x.kind === "prestation" && formula.match(x.name));
            return <form key={formula.key} className="card" style={{marginTop:12}} onSubmit={async (event) => {
              event.preventDefault();
              if (!service) { toast("Préparez d'abord les deux formules CV."); return; }
              const form = event.currentTarget;
              const price = Math.max(0, Number(new FormData(form).get("cv_price")) || 0);
              try {
                await act.saveService({ ...service, price, pricingType: "fixed" });
                toast("Prix de " + formula.label + " enregistré : " + price.toLocaleString("fr-FR") + " FCFA");
                await reload();
              } catch (error: any) { toast(error?.message || "Impossible d'enregistrer ce prix."); }
            }}>
              <b>{formula.label}</b>
              {service ? <>
                <Field label="Prix (FCFA)"><input name="cv_price" type="number" min="0" step="1" required defaultValue={service.price} /></Field>
                <button className="btn" type="submit">Enregistrer ce prix</button>
              </> : <p className="small muted">Formule non préparée. Appuyez d'abord sur « Préparer les deux formules CV ».</p>}
            </form>;
          })}
        </section>
        {SERVICE_CATEGORIES.map((category) => {
          const categoryServices = s.services.filter((x) => (x.category || "secretariat_documents") === category.value);
          return <section className="card" key={category.value}>
            <div className="row between"><h2>{category.label}</h2><span className="pill">{categoryServices.length}</span></div>
            <p className="small muted">{category.description}</p>
            {categoryServices.length === 0 ? <p className="small muted">Aucun service ou produit dans cette catégorie.</p> : categoryServices.map((x) => <div className="card" key={x.id}>
              <Field label="Nom"><input key={x.name} defaultValue={x.name} onBlur={(e) => svc({ ...x, name: e.target.value }, "Enregistré")} /></Field>
              <Field label="Description courte"><input key={x.desc} defaultValue={x.desc} onBlur={(e) => svc({ ...x, desc: e.target.value }, "Enregistré")} /></Field>
              <Field label="Catégorie"><select value={x.category || "secretariat_documents"} onChange={async (e) => { try { const { error } = await sb.from("services").update({ category: e.target.value }).eq("id", x.id); if (error) throw error; toast("Catégorie mise à jour"); await reload(); } catch (error: any) { toast(error?.message || "Impossible de modifier la catégorie."); } }}>{SERVICE_CATEGORIES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field>
              <Field label="Mode de tarification"><select value={x.pricingType ?? "fixed"} onChange={(e) => svc({ ...x, pricingType: e.target.value as "fixed" | "from" | "admin" | "per_page" }, "Mode de prix enregistré")}><option value="fixed">Prix fixe</option><option value="per_page">Prix par page</option><option value="from">À partir de</option><option value="admin">Confirmé par l’administration</option></select></Field>{x.pricingType !== "admin" && <Field label={x.pricingType === "from" ? "Prix de départ (FCFA)" : x.pricingType === "per_page" ? "Prix par page (FCFA)" : "Prix fixe (FCFA)"}><input key={x.price} type="number" min="0" defaultValue={x.pricingType === "from" ? (x.startingPrice ?? x.price) : x.price} onBlur={(e) => svc({ ...x, price: Math.max(0, Number(e.target.value) || 0), startingPrice: x.pricingType === "from" ? Math.max(0, Number(e.target.value) || 0) : null }, "Tarif enregistré")} /></Field>}
              {x.kind === "materiel" && <><Field label="Quantité en stock (facultatif)"><input type="number" min="0" placeholder="Non renseignée" defaultValue={x.stockQuantity ?? ""} onBlur={async (e) => { const value = e.target.value === "" ? null : Math.max(0, Number(e.target.value)); try { const { error } = await sb.from("services").update({ stock_quantity: value }).eq("id", x.id); if (error) throw error; await reload(); } catch (error: any) { toast(error?.message || "Stock non enregistré"); } }} /></Field><Field label="État (facultatif)"><select value={x.condition || ""} onChange={async (e) => { try { const { error } = await sb.from("services").update({ condition: e.target.value || null }).eq("id", x.id); if (error) throw error; await reload(); } catch (error: any) { toast(error?.message || "État non enregistré"); } }}><option value="">Non précisé</option><option value="neuf">Neuf</option><option value="occasion">Occasion</option></select></Field></>}
              <button className="btn second" onClick={() => pick(async (file) => { const icon = await act.uploadServiceIcon(file); await act.saveService({ ...x, icon }); toast("Image / icône mise à jour"); await reload(); }, toast, "Image prête", "image/*")}>{x.icon?.startsWith("http") ? "Changer l’image / icône" : "Ajouter une image / icône"}</button>
              <div className="row between"><span className="bold">Actif</span><Switch on={x.active} set={(v) => svc({ ...x, active: v }, "Enregistré")} /></div>
            </div>)}
          </section>;
        })}
        <div className="card"><h2>Ajouter un service ou produit</h2>
          <Field label="Nom"><input value={sv.name} onChange={(e) => setSv({ ...sv, name: e.target.value })} /></Field>
          <Field label="Description courte"><input value={sv.desc} onChange={(e) => setSv({ ...sv, desc: e.target.value })} /></Field>
          <Field label="Mode de tarification"><select value={sv.pricingType} onChange={(e) => setSv({ ...sv, pricingType: e.target.value as "fixed" | "from" | "admin" | "per_page" })}><option value="fixed">Prix fixe</option><option value="per_page">Prix par page</option><option value="from">À partir de</option><option value="admin">Confirmé par l’administration</option></select></Field>{sv.pricingType !== "admin" && <Field label={sv.pricingType === "from" ? "Prix de départ (FCFA)" : sv.pricingType === "per_page" ? "Prix par page (FCFA)" : "Prix fixe (FCFA)"}><input type="number" min="0" value={sv.price} onChange={(e) => setSv({ ...sv, price: e.target.value })} /></Field>}
          <Field label="Catégorie"><select value={sv.category} onChange={(e) => setSv({ ...sv, category: e.target.value })}>{SERVICE_CATEGORIES.map((category) => <option key={category.value} value={category.value}>{category.label}</option>)}</select></Field>
          <Field label="Type"><select value={sv.kind} onChange={(e) => setSv({ ...sv, kind: e.target.value as "prestation" | "produit" | "materiel", category: e.target.value === "materiel" ? "materiel_informatique" : sv.category === "materiel_informatique" ? "secretariat_documents" : sv.category })}><option value="prestation">Prestation</option><option value="produit">Produit numérique</option><option value="materiel">Matériel informatique à vendre</option></select></Field>
          {sv.kind === "produit" && <button className="btn second" onClick={() => pick(async (file) => setSv({ ...sv, file }), toast, "Fichier prêt")}>{sv.file ? sv.file.name : "Choisir le fichier numérique"}</button>}
          {sv.kind === "materiel" && <><Field label="Quantité disponible en stock (facultatif)"><input type="number" min="0" placeholder="Laisser vide si non renseignée" value={sv.stock} onChange={(e) => setSv({ ...sv, stock: e.target.value })} /></Field><Field label="État (facultatif)"><select value={sv.condition} onChange={(e) => setSv({ ...sv, condition: e.target.value })}><option value="">Ne pas préciser</option><option value="neuf">Neuf</option><option value="occasion">Occasion</option></select></Field></>}
          <button className="btn second" onClick={() => pick(async (file) => { const icon = await act.uploadServiceIcon(file); setSv((old) => ({ ...old, icon })); }, toast, "Image prête", "image/*")}>{sv.icon ? "Image / icône sélectionnée" : "Ajouter une image / icône depuis le téléphone"}</button>
          <button className="btn" disabled={!sv.name.trim() || (sv.kind === "produit" && !sv.file)} onClick={async () => {
            try {
              if (sv.kind === "produit") await act.saveProduct({ name: sv.name.trim(), desc: sv.desc, price: Math.max(0, Number(sv.price) || 0), file: sv.file!, category: sv.category, icon: sv.icon || "📦" });
              else await act.saveService({ name: sv.name.trim(), desc: sv.desc, price: Math.max(0, Number(sv.price) || 0), pricingType: sv.pricingType, startingPrice: sv.pricingType === "from" ? Math.max(0, Number(sv.price) || 0) : null, active: true, kind: sv.kind, category: sv.category, stockQuantity: sv.stock === "" ? null : Math.max(0, Number(sv.stock)), condition: (sv.condition || null) as "neuf" | "occasion" | null, icon: sv.icon || (sv.kind === "materiel" ? "💻" : "📄") });
              toast(sv.kind === "produit" ? "Produit numérique ajouté" : sv.kind === "materiel" ? "Matériel ajouté" : "Prestation ajoutée");
              setSv({ name: "", desc: "", price: "", pricingType: "fixed", category: "secretariat_documents", kind: "prestation", stock: "", condition: "", icon: "", file: null }); await reload();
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
  const [deliveryConfig, setDeliveryConfig] = useState({ digital: true, home: false, cities: "", fee: "0", pickup: false });
  const [deliveryPoints, setDeliveryPoints] = useState<{id:string;name:string;city:string;address:string;instructions:string|null;active:boolean;sort_order:number}[]>([]);
  const [deliveryPointForm, setDeliveryPointForm] = useState({ name: "", city: "", address: "", instructions: "" });
  const [deliveryBusy, setDeliveryBusy] = useState(false);
  const [whatsappPhone, setWhatsappPhone] = useState(s.whatsappPhone);
  const [whatsappBusinessName, setWhatsappBusinessName] = useState(s.whatsappBusinessName);
  const [whatsappGreeting, setWhatsappGreeting] = useState(s.whatsappGreeting);
  const [whatsappHours, setWhatsappHours] = useState(s.whatsappHours);
  const [whatsappAbsenceMessage, setWhatsappAbsenceMessage] = useState(s.whatsappAbsenceMessage);
  const [clientIcon, setClientIcon] = useState<File | null>(null);
  const [clientIcons, setClientIcons] = useState<Record<string, string>>(s.clientIconConfig ?? {});
  const [savingClientIcons, setSavingClientIcons] = useState(false);
  const [iconBusy, setIconBusy] = useState(false);
  const [pinChangeOpen, setPinChangeOpen] = useState(false);
  const [pinCurrent, setPinCurrent] = useState("");
  const [pinNew, setPinNew] = useState("");
  const [updateStatus, setUpdateStatus] = useState<"idle" | "checking" | "current" | "available" | "error">("idle");
  const [latestVersion, setLatestVersion] = useState(APP_VERSION);
  const [pushStatus, setPushStatus] = useState<"idle" | "loading" | "registered" | "denied" | "error" | "unsupported">("idle");
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushSoundEnabled, setPushSoundEnabled] = useState(() => localStorage.getItem("cyber_notifications_sound_" + user.id) !== "false");

  useEffect(() => {
    let active = true;
    void Promise.all([
      sb.from("app_settings").select("delivery_digital_enabled,delivery_home_enabled,delivery_home_cities,delivery_home_fee_fcfa,delivery_pickup_enabled").eq("id", 1).maybeSingle(),
      sb.from("cyber_pickup_points").select("id,name,city,address,instructions,active,sort_order").order("sort_order").order("city")
    ]).then(([settingsResult, pointsResult]) => {
      if (!active) return;
      if (settingsResult.error) throw settingsResult.error;
      if (pointsResult.error) throw pointsResult.error;
      const settings = settingsResult.data;
      if (settings) setDeliveryConfig({
        digital: settings.delivery_digital_enabled !== false,
        home: settings.delivery_home_enabled === true,
        cities: (settings.delivery_home_cities || []).join(", "),
        fee: String(settings.delivery_home_fee_fcfa ?? 0),
        pickup: settings.delivery_pickup_enabled === true
      });
      setDeliveryPoints(pointsResult.data || []);
    }).catch((error: any) => toast(error?.message || "Impossible de charger les options de livraison."));
    return () => { active = false; };
  }, []);
  const saveDeliveryConfig = async () => {
    const cities = deliveryConfig.cities.split(/[;,\n]/).map((city) => city.trim()).filter(Boolean);
    const fee = Number(deliveryConfig.fee);
    if (!deliveryConfig.digital && !deliveryConfig.home && !deliveryConfig.pickup) { toast("Activez au moins un mode de livraison."); return; }
    if (deliveryConfig.home && cities.length === 0) { toast("Ajoutez au moins une ville avant d’activer la livraison à domicile."); return; }
    if (!Number.isInteger(fee) || fee < 0 || fee > 2000000000) { toast("Les frais de livraison sont invalides."); return; }
    if (deliveryConfig.pickup && !deliveryPoints.some((point) => point.active)) { toast("Ajoutez et activez au moins un point de retrait."); return; }
    setDeliveryBusy(true);
    try {
      const { error } = await sb.from("app_settings").update({
        delivery_digital_enabled: deliveryConfig.digital,
        delivery_home_enabled: deliveryConfig.home,
        delivery_home_cities: cities,
        delivery_home_fee_fcfa: fee,
        delivery_pickup_enabled: deliveryConfig.pickup
      }).eq("id", 1);
      if (error) throw error;
      toast("Options de livraison enregistrées.");
      reload();
    } catch (error: any) { toast(error?.message || "Impossible d’enregistrer la livraison."); }
    finally { setDeliveryBusy(false); }
  };
  const addDeliveryPoint = async () => {
    if (deliveryPointForm.name.trim().length < 2 || deliveryPointForm.city.trim().length < 2 || deliveryPointForm.address.trim().length < 3) { toast("Renseignez le nom, la ville et l’adresse du point."); return; }
    setDeliveryBusy(true);
    try {
      const { data, error } = await sb.from("cyber_pickup_points").insert({
        name: deliveryPointForm.name.trim(), city: deliveryPointForm.city.trim(),
        address: deliveryPointForm.address.trim(), instructions: deliveryPointForm.instructions.trim() || null,
        active: true, sort_order: deliveryPoints.length
      }).select("id,name,city,address,instructions,active,sort_order").single();
      if (error) throw error;
      setDeliveryPoints((current) => [...current, data]);
      setDeliveryPointForm({ name: "", city: "", address: "", instructions: "" });
      toast("Point de retrait ajouté.");
    } catch (error: any) { toast(error?.message || "Impossible d’ajouter le point de retrait."); }
    finally { setDeliveryBusy(false); }
  };
  const toggleDeliveryPoint = async (point: typeof deliveryPoints[number], active: boolean) => {
    try {
      const { error } = await sb.from("cyber_pickup_points").update({ active }).eq("id", point.id);
      if (error) throw error;
      setDeliveryPoints((current) => current.map((item) => item.id === point.id ? { ...item, active } : item));
    } catch (error: any) { toast(error?.message || "Impossible de modifier ce point."); }
  };
  useEffect(() => {
    let active = true;
    if (Capacitor.isNativePlatform()) {
      const registered = !!localStorage.getItem("cyber_push_token_" + user.id);
      setPushEnabled(registered);
      setPushStatus(registered ? "registered" : import.meta.env.VITE_FCM_ENABLED === "true" ? "idle" : "unsupported");
      return () => { active = false; };
    }
    hasWebPushSubscription(user.id, "gestion").then((enabled) => {
      if (!active) return;
      setPushEnabled(enabled);
      setPushStatus(enabled ? "registered" : "idle");
    }).catch(() => { if (active) setPushStatus("idle"); });
    return () => { active = false; };
  }, [user.id]);

  const enablePush = async () => {
    setPushStatus("loading");
    try {
      if (Capacitor.isNativePlatform()) {
        if (import.meta.env.VITE_FCM_ENABLED !== "true") {
          setPushStatus("unsupported");
          throw new Error("Les notifications de l’APK Android nécessitent encore la configuration Firebase sécurisée.");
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
            toast("Notifications Android de NEXO GESTION activées.");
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
      await registerWebPush(user.id, "gestion");
      setPushEnabled(true);
      setPushStatus("registered");
      toast("Notifications NEXO GESTION activées sur cet appareil.");
    } catch (error: any) {
      if (error?.message?.includes("Autorisation refusée")) setPushStatus("denied");
      else if (error?.message?.includes("nécessitent encore")) setPushStatus("unsupported");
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
        await unregisterWebPush(user.id, "gestion");
      }
      setPushEnabled(false);
      setPushStatus("idle");
      toast("Notifications push désactivées sur cet appareil.");
    } catch (error: any) {
      setPushStatus("error");
      toast(error?.message || "Impossible de désactiver les notifications.");
    }
  };

  const checkForUpdate = async () => {
    setUpdateStatus("checking");
    try {
      const response = await fetch("/version.json?check=" + Date.now(), { cache: "no-store" });
      if (!response.ok) throw new Error("Impossible de vérifier la version.");
      const info = await response.json() as { version?: string };
      if (!info.version) throw new Error("Version distante invalide.");
      setLatestVersion(info.version);
      const available = info.version !== APP_VERSION;
      setUpdateStatus(available ? "available" : "current");
      const registration = await navigator.serviceWorker?.getRegistration();
      await registration?.update();
    } catch { setUpdateStatus("error"); }
  };
  const clientIconSlots = [
    ["menu_hamburger", "Menu principal (3 traits)"],
    ["top_notifications", "Notifications"],
    ["top_cart", "Panier"],
    ["search_filter", "Filtre des catégories"],
    ["category_you", "Catégorie Pour vous"],
    ["category_secretariat", "Catégorie Secrétariat"],
    ["category_graphics", "Catégorie Graphisme"],
    ["category_printing", "Catégorie Impression"],
    ["category_it", "Catégorie Assistance informatique"],
    ["shortcut_cv", "Raccourci CV professionnel"],
    ["shortcut_letters", "Raccourci Lettres"],
    ["shortcut_typing", "Raccourci Saisie et mise en page"],
    ["shortcut_printing", "Raccourci Impression"],
    ["menu_orders", "Menu Mes commandes"],
    ["menu_messages", "Menu Mes discussions"],
    ["menu_services", "Menu Services et matériels"],
    ["menu_account", "Menu Mon compte"],
    ["nav_home", "Navigation Accueil"],
    ["nav_categories", "Navigation Catégories"],
    ["nav_messages", "Navigation Messagerie"],
    ["nav_account", "Navigation Compte"],
  ] as const;
  const chooseClientIcon = (key: string) => pick(async (file) => {
    const url = await act.uploadServiceIcon(file);
    setClientIcons((current) => ({ ...current, [key]: url }));
  }, toast, "Icône chargée. Pense à enregistrer les icônes Client.", "image/*");
  const saveClientIcons = async () => {
    setSavingClientIcons(true);
    try {
      const { error } = await act.saveClientIconConfig(clientIcons);
      if (error) throw error;
      toast("Toutes les icônes de NEXO CLIENT ont été enregistrées.");
      reload();
    } catch (error: any) { toast(error?.message || "Impossible d'enregistrer les icônes."); }
    finally { setSavingClientIcons(false); }
  };
  const save = async () => {
    try {
      await act.saveBrand({ brand_name: v.name, slogan: v.slogan, color_primary: v.p, color_dark: v.d, color_accent: v.a, show_services: v.sv, show_how_it_works: v.hw, show_contact: v.ct, card_shape: v.shape }, logo);
      toast("Modifications enregistrées"); reload();
    } catch (e: any) { toast(e.message); }
  };
  return (
    <div className="screen">
      <button className="back" onClick={back}>‹ Retour</button>
      <div className="card"><h2>Notifications NEXO GESTION</h2>
        
        <div className="row between"><span className="bold">Son des nouvelles notifications</span><Switch on={pushSoundEnabled} set={(value) => { setPushSoundEnabled(value); localStorage.setItem("cyber_notifications_sound_" + user.id, String(value)); }} /></div>
        <button className="btn" disabled={pushStatus === "loading" || pushEnabled || (Capacitor.isNativePlatform() && import.meta.env.VITE_FCM_ENABLED !== "true")} onClick={() => void enablePush()}>{pushStatus === "loading" ? "Activation…" : pushEnabled ? "Notifications activées" : Capacitor.isNativePlatform() && import.meta.env.VITE_FCM_ENABLED !== "true" ? "Configuration Firebase requise" : "Activer les notifications push"}</button>
        {pushEnabled && <button className="btn second" disabled={pushStatus === "loading"} onClick={() => void disablePush()}>Désactiver les notifications push</button>}
        {pushStatus === "registered" && <div className="notice">Cet appareil est enregistré pour les alertes administrateur.</div>}
        {pushStatus === "denied" && <div className="notice">Autorisation refusée. Autorisez les notifications NEXO dans les réglages de votre appareil.</div>}
        {pushStatus === "unsupported" && <div className="notice">{Capacitor.isNativePlatform() ? "Les notifications Android nécessitent les identifiants Firebase sécurisés, qui ne sont pas encore configurés dans la compilation actuelle." : "Ce navigateur ne prend pas en charge les notifications push."}</div>}
        {pushStatus === "error" && <div className="notice">L’activation a échoué. Vérifiez l’autorisation et votre connexion, puis réessayez.</div>}
        
      </div>
      <div className="card"><h2>Mise à jour de l’application</h2>
        <div className="row between"><span>Version installée</span><b>{APP_VERSION}</b></div>
        <div className="row between"><span>Dernière version publiée</span><b>{latestVersion}</b></div>
        <button className="btn second" disabled={updateStatus === "checking"} onClick={() => void checkForUpdate()}>{updateStatus === "checking" ? "Vérification…" : "Vérifier les mises à jour"}</button>
        {updateStatus === "available" && <div className="notice">Une mise à jour WEB est disponible. Actualisez l’application pour charger la nouvelle version. Pour les applications Android et iOS installées nativement, la mise à jour doit passer par Google Play ou l’App Store, ou par une installation autorisée.</div>}
        {updateStatus === "current" && <div className="uptodate">Votre application WEB est à jour.</div>}
        {updateStatus === "error" && <div className="notice">Vérification impossible. Vérifiez votre connexion puis réessayez.</div>}
        <button className="btn" disabled={updateStatus !== "available"} onClick={async () => { try { const registration = await navigator.serviceWorker?.getRegistration(); await registration?.update(); window.location.reload(); } catch { window.location.reload(); } }}>Actualiser NEXO WEB</button>
        <p className="small muted">WEB/PWA : vérification et actualisation en direct. Android/iOS : cette version utilise les fichiers intégrés à l’application native ; pour les mises à jour automatiques natives, il faut publier via Google Play/App Store ou configurer un service Live Updates dédié.</p>
        {Capacitor.isNativePlatform() && <div className="notice">Application native détectée ({Capacitor.getPlatform().toUpperCase()}). Le bouton ci-dessus actualise le contenu WEB si disponible ; il ne remplace pas une mise à jour native signée.</div>}
      </div>
 
      <div className="card"><h2>Identité de la marque</h2>
        <Field label="Nom de la marque"><input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Field label="Slogan"><input value={v.slogan} onChange={(e) => setV({ ...v, slogan: e.target.value })} /></Field>
        <div className="row"><Logo url={logo ? URL.createObjectURL(logo) : s.logoUrl} /><button className="btn small second" onClick={() => pick(async (x) => setLogo(x), toast, "Logo prêt", "image/*")}>Changer le logo</button></div>
        </div>
      <div className="card client-icon-settings">
        <div className="row between"><div><h2>Icônes de NEXO CLIENT</h2></div><span className="badge">Personnalisable</span></div>
        <div className="client-icon-settings-grid">
          {clientIconSlots.map(([key, label]) => <div className="client-icon-setting" key={key}>
            <div className="client-icon-preview">{clientIcons[key] ? <img src={clientIcons[key]} alt="" /> : <span>◇</span>}</div>
            <b>{label}</b>
            <button type="button" className="btn small second" onClick={() => chooseClientIcon(key)}>{clientIcons[key] ? "Remplacer" : "Choisir une icône"}</button>
            {clientIcons[key] && <button type="button" className="client-icon-remove" onClick={() => setClientIcons((current) => { const next = { ...current }; delete next[key]; return next; })}>Rétablir l’icône par défaut</button>}
          </div>)}
        </div>
        <button type="button" className="btn" disabled={savingClientIcons} onClick={saveClientIcons}>{savingClientIcons ? "Enregistrement…" : "Enregistrer toutes les icônes Client"}</button>
      </div>
      <div className="card"><h2>Paiement et téléchargement</h2>
        <p className="small muted">Ce numéro sera affiché aux clients dans Nexo Client. Il ne confirme jamais un paiement automatiquement.</p>
        <Field label="Numéro Orange Money (paiement manuel non intégré)"><input inputMode="tel" value={payPhone} onChange={(e) => setPayPhone(e.target.value)} placeholder="Ex. 70 00 00 00" /></Field>
        <p className="small muted">Ce numéro est enregistré dans les paramètres, mais il n'est pas utilisé par le paiement en ligne SebPay ni affiché dans le parcours de commande actuel.</p>
        <Field label="Lien de téléchargement de NEXO CLIENT"><input type="url" value={appDownloadUrl} onChange={(e) => setAppDownloadUrl(e.target.value)} placeholder="https://…" /></Field>
        <button className="btn" onClick={async () => { try { const { error } = await act.saveSettings({ pay_phone: payPhone.trim() || null, app_download_url: appDownloadUrl.trim() || null }); if (error) throw error; toast("Paramètres de paiement et téléchargement enregistrés"); reload(); } catch (e: any) { toast(e?.message || "Impossible d'enregistrer les paramètres."); } }}>Enregistrer</button>
      </div>
      <div className="card">
        <h2>Options de livraison NEXO CLIENT</h2>
        <p className="small muted">Activez uniquement les modes que NEXO peut réellement assurer. Les villes, frais et points actifs seront proposés aux clients au moment de la commande.</p>
        <div className="row between"><b>Livraison numérique</b><Switch on={deliveryConfig.digital} set={(value) => setDeliveryConfig((current) => ({ ...current, digital: value }))} /></div>
        <div className="row between"><b>Livraison à domicile</b><Switch on={deliveryConfig.home} set={(value) => setDeliveryConfig((current) => ({ ...current, home: value }))} /></div>
        {deliveryConfig.home && <>
          <Field label="Villes desservies (séparez par des virgules)"><textarea rows={2} value={deliveryConfig.cities} onChange={(event) => setDeliveryConfig((current) => ({ ...current, cities: event.target.value }))} placeholder="Ex. Bobo-Dioulasso, Ouagadougou" /></Field>
          <Field label="Frais de livraison (FCFA)"><input type="number" min="0" step="1" value={deliveryConfig.fee} onChange={(event) => setDeliveryConfig((current) => ({ ...current, fee: event.target.value }))} /></Field>
        </>}
        <div className="row between"><b>Retrait dans un point NEXO</b><Switch on={deliveryConfig.pickup} set={(value) => setDeliveryConfig((current) => ({ ...current, pickup: value }))} /></div>
        <h3>Points de retrait</h3>
        {deliveryPoints.length === 0 ? <p className="small muted">Aucun point de retrait configuré.</p> : deliveryPoints.map((point) => <div className="list-row" key={point.id}>
          <div className="grow"><b>{point.name}</b><div className="small muted">{point.city} · {point.address}</div></div>
          <Switch on={point.active} set={(value) => void toggleDeliveryPoint(point, value)} />
        </div>)}
        <Field label="Nom du point"><input value={deliveryPointForm.name} onChange={(event) => setDeliveryPointForm((current) => ({ ...current, name: event.target.value }))} placeholder="Ex. Agence NEXO Centre" /></Field>
        <Field label="Ville"><input value={deliveryPointForm.city} onChange={(event) => setDeliveryPointForm((current) => ({ ...current, city: event.target.value }))} /></Field>
        <Field label="Adresse complète"><textarea rows={2} value={deliveryPointForm.address} onChange={(event) => setDeliveryPointForm((current) => ({ ...current, address: event.target.value }))} /></Field>
        <Field label="Consignes (facultatif)"><input value={deliveryPointForm.instructions} onChange={(event) => setDeliveryPointForm((current) => ({ ...current, instructions: event.target.value }))} /></Field>
        <button type="button" className="btn second" disabled={deliveryBusy} onClick={() => void addDeliveryPoint()}>Ajouter un point de retrait</button>
        <button type="button" className="btn" disabled={deliveryBusy} onClick={() => void saveDeliveryConfig()}>{deliveryBusy ? "Enregistrement…" : "Enregistrer les modes de livraison"}</button>
      </div>
      <div className="card"><h2>Contact WhatsApp officiel</h2>
        <p className="small muted">Ce numéro sera visible dans NEXO CLIENT. Utilise le numéro WhatsApp Business officiel de NEXO au format international, par exemple +226 70 00 00 00.</p>
        <Field label="Numéro WhatsApp officiel"><input inputMode="tel" value={whatsappPhone} onChange={(e) => setWhatsappPhone(e.target.value)} placeholder="+226 XX XX XX XX" /></Field>
        <Field label="Nom affiché sur WhatsApp"><input value={whatsappBusinessName} onChange={(e) => setWhatsappBusinessName(e.target.value)} placeholder="NEXO" /></Field>
        <Field label="Message d’accueil"><textarea value={whatsappGreeting} onChange={(e) => setWhatsappGreeting(e.target.value)} rows={2} /></Field>
        <Field label="Heures de disponibilité"><input value={whatsappHours} onChange={(e) => setWhatsappHours(e.target.value)} placeholder="Ex. Lun–Sam : 8h–18h" /></Field>
        <Field label="Message en cas d’absence"><textarea value={whatsappAbsenceMessage} onChange={(e) => setWhatsappAbsenceMessage(e.target.value)} rows={2} placeholder="Nous sommes absents pour le moment. Laissez-nous votre message." /></Field>
        <button className="btn" onClick={async () => {
          try {
            const { error } = await act.saveSettings({
              whatsapp_phone: whatsappPhone.trim(),
              whatsapp_business_name: whatsappBusinessName.trim() || "NEXO",
              whatsapp_greeting: whatsappGreeting.trim(),
              whatsapp_hours: whatsappHours.trim(),
              whatsapp_absence_message: whatsappAbsenceMessage.trim()
            });
            if (error) throw error;
            toast("Coordonnées WhatsApp enregistrées.");
            reload();
          } catch (e: any) { toast(e?.message || "Impossible d'enregistrer WhatsApp."); }
        }}>Enregistrer le contact WhatsApp</button>
      </div>
      <div className="card"><h2>Icône de Nexo Client</h2>
        <p className="small muted">Choisissez le logo PNG qui apparaîtra comme icône de Nexo Client lors de l'installation. Format PNG, 2 Mo maximum.</p>
        <div className="row"><Logo url={s.logoUrl} /><span className="small muted">{clientIcon ? clientIcon.name : "Icône actuelle ou icône par défaut"}</span></div>
        <button className="btn second" onClick={() => pick(async (x) => setClientIcon(x), toast, "Image PNG sélectionnée", "image/png")}>Choisir une icône PNG</button>
        <button className="btn" disabled={!clientIcon || iconBusy} onClick={async () => {
          if (!clientIcon || clientIcon.type !== "image/png" || clientIcon.size > 2_000_000) { toast("Choisissez un fichier PNG de moins de 2 Mo."); return; }
          setIconBusy(true);
          try {
            const form = new FormData(); form.set("icon", clientIcon);
            const { data, error } = await sb.functions.invoke("update-client-icon", { body: form });
            if (error) throw error;
            if (!data?.success) throw new Error(data?.error || "Enregistrement de l'icône impossible.");
            setClientIcon(null); toast("Icône de Nexo Client mise à jour. Fermez puis rouvrez l'application pour actualiser l'icône."); reload();
          } catch (e: any) { toast(e?.message || "Impossible de mettre à jour l'icône."); }
          finally { setIconBusy(false); }
        }}>{iconBusy ? "Enregistrement…" : "Enregistrer l'icône Client"}</button>
      </div>
      <div className="card"><h2>Couleurs (partagées avec le Client)</h2>
        <div className="filters">
          <Field label="Principal"><input className="color-in" type="color" value={v.p} onChange={(e) => setV({ ...v, p: e.target.value })} /></Field>
          <Field label="Foncé"><input className="color-in" type="color" value={v.d} onChange={(e) => setV({ ...v, d: e.target.value })} /></Field>
          <Field label="Accent"><input className="color-in" type="color" value={v.a} onChange={(e) => setV({ ...v, a: e.target.value })} /></Field></div></div>
      <div className="card"><h2>Disposition de l'accueil</h2>
        <Field label="Forme des cartes"><select value={v.shape} onChange={(e) => setV({ ...v, shape: e.target.value })}><option value="arrondie">Arrondies</option><option value="carree">Carrées</option></select></Field></div>
      <div className="card"><h2>Sections visibles côté Client</h2>
        <div className="row between"><span className="bold">Afficher les services</span><Switch on={v.sv} set={(x) => setV({ ...v, sv: x })} /></div>
        <div className="row between"><span className="bold">Afficher « Comment ça marche ? »</span><Switch on={v.hw} set={(x) => setV({ ...v, hw: x })} /></div>
        <div className="row between"><span className="bold">Afficher le contact</span><Switch on={v.ct} set={(x) => setV({ ...v, ct: x })} /></div></div>
      <div className="card"><h2>Sécurité</h2>
        <button className="btn second" onClick={() => setPinChangeOpen(!pinChangeOpen)}>Changer le PIN</button>
        {pinChangeOpen && <>
          <Field label="Code PIN actuel"><input inputMode="numeric" type="password" maxLength={4} value={pinCurrent} onChange={(e) => setPinCurrent(e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="4 chiffres" /></Field>
          <Field label="Nouveau code PIN"><input inputMode="numeric" type="password" maxLength={4} value={pinNew} onChange={(e) => setPinNew(e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="4 chiffres" /></Field>
          <button className="btn" disabled={pinCurrent.length !== 4 || pinNew.length !== 4 || pinCurrent === pinNew} onClick={async () => {
            try {
              const { data, error } = await sb.functions.invoke("admin-pin", { body: { action: "change", currentPin: pinCurrent, newPin: pinNew } });
              if (error) throw error;
              if (!data?.ok) throw new Error(data?.error || "Modification du PIN impossible.");
              setPinCurrent(""); setPinNew(""); setPinChangeOpen(false); toast("Code PIN modifié.");
            } catch (e: any) { toast(e?.message || "Impossible de modifier le PIN."); }
          }}>Enregistrer le nouveau PIN</button>
        </>}
        </div>
     <button className="btn" onClick={save}>Enregistrer les modifications</button>
    </div>
  );
}

function GuestOrdersAdmin({ toast, back }: { toast: (t: string) => void; back: () => void }) {
  type GuestFile = { path: string; name: string; mime: string; size: number };
  type GuestRequest = {
    id: string; reference: string; full_name: string; phone: string;
    items: { id: number; name: string; quantity: number }[];
    description: string | null; delivery_method: string; delivery_city: string | null;
    delivery_address: string | null; delivery_instructions: string | null;
    delivery_fee_fcfa: number; files: GuestFile[]; status: string; admin_note: string | null; created_at: string;
  };
  const [rows, setRows] = useState<GuestRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const refresh = async () => {
    setLoading(true);
    try {
      const { data, error } = await sb.from("cyber_guest_order_requests").select("*").order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      setRows((data || []) as GuestRequest[]);
    } catch (error: any) { toast(error?.message || "Impossible de charger les demandes sans compte."); }
    finally { setLoading(false); }
  };
  useEffect(() => { void refresh(); }, []);
  const updateStatus = async (row: GuestRequest, status: string) => {
    const note = window.prompt("Note ou réponse visible par le client (facultatif) :", row.admin_note || "") || "";
    setBusyId(row.id);
    try {
      const { error } = await sb.from("cyber_guest_order_requests").update({ status, admin_note: note.trim() || null, updated_at: new Date().toISOString() }).eq("id", row.id);
      if (error) throw error;
      toast("Statut de la demande mis à jour.");
      await refresh();
    } catch (error: any) { toast(error?.message || "Impossible de modifier cette demande."); }
    finally { setBusyId(null); }
  };
  const openFile = async (file: GuestFile) => {
    const preview = window.open("about:blank", "_blank");
    try {
      const { data, error } = await sb.storage.from("cyber-guest-order-files").createSignedUrl(file.path, 300);
      if (error) throw error;
      if (!data?.signedUrl) throw new Error("Lien temporaire indisponible.");
      if (preview) preview.location.href = data.signedUrl;
      else window.location.assign(data.signedUrl);
    } catch (error: any) { preview?.close(); toast(error?.message || "Impossible d’ouvrir ce fichier."); }
  };
  const statusLabel: Record<string,string> = { received: "Reçue", contacted: "Client contacté", accepted: "Acceptée", rejected: "Refusée", converted: "Transmise au suivi client" };
  return <div className="screen">
    <button className="back" onClick={back}>‹ Retour</button>
    <div className="row between"><h1>Demandes sans compte</h1><button className="btn small second" onClick={() => void refresh()}>Actualiser</button></div>
    <p className="muted small">Ces demandes sont envoyées sans création de compte. Contactez le client pour confirmer les détails et l’accompagner vers son espace client pour le paiement et le suivi complet.</p>
    {loading ? <p className="muted">Chargement…</p> : rows.length === 0 ? <Empty text="Aucune demande invitée pour le moment." /> : rows.map((row) => <article className="card" key={row.id}>
      <div className="row between"><b>{row.reference}</b><Badge k={row.status === "accepted" || row.status === "converted" ? "confirme" : row.status === "rejected" ? "refuse" : "non_confirme"} /></div>
      <h2>{row.full_name}</h2>
      <p className="small muted">Téléphone : {row.phone} · {new Date(row.created_at).toLocaleString("fr-FR")}</p>
      <h3>Services demandés</h3>
      {(row.items || []).map((item, index) => <div className="list-row" key={item.id + "-" + index}><span className="grow">{item.name}</span><b>× {item.quantity}</b></div>)}
      {row.description && <p>{row.description}</p>}
      <p className="small"><b>Livraison :</b> {row.delivery_method === "home" ? "À domicile" : row.delivery_method === "pickup" ? "Point de retrait" : "Numérique"}</p>
      {row.delivery_city && <p className="small">Ville : {row.delivery_city}</p>}
      {row.delivery_address && <p className="small">Adresse : {row.delivery_address}</p>}
      {row.delivery_fee_fcfa > 0 && <p className="small">Frais configurés : {fcfa(row.delivery_fee_fcfa)}</p>}
      {row.delivery_instructions && <p className="small muted">Consignes : {row.delivery_instructions}</p>}
      {row.files?.length > 0 && <div><h3>Documents, photos et messages vocaux</h3>{row.files.map((file) => <button className="list-row" key={file.path} onClick={() => void openFile(file)}><span className="grow">{file.name}</span><span className="small">Ouvrir ›</span></button>)}</div>}
      {row.admin_note && <div className="notice"><b>Note actuelle</b><p className="small">{row.admin_note}</p></div>}
      <div className="row" style={{flexWrap:"wrap"}}>
        <button className="btn small second" disabled={busyId === row.id} onClick={() => window.open("https://wa.me/" + row.phone.replace(/\D/g,"") + "?text=" + encodeURIComponent("Bonjour " + row.full_name + ", nous vous contactons au sujet de votre demande " + row.reference + " auprès de NEXO."), "_blank", "noopener,noreferrer")}>Contacter WhatsApp</button>
        <button className="btn small" disabled={busyId === row.id} onClick={() => void updateStatus(row,"contacted")}>Marquer contacté</button>
        <button className="btn small" disabled={busyId === row.id} onClick={() => void updateStatus(row,"accepted")}>Accepter</button>
        <button className="btn small danger" disabled={busyId === row.id} onClick={() => void updateStatus(row,"rejected")}>Refuser</button>
      </div>
      <p className="small muted">État : {statusLabel[row.status] || row.status}</p>
    </article>)}
  </div>;
}

function ClientProgramsAdmin({ s, user, toast, reload, back }: { s: Store; user: Profile; toast: (t: string) => void; reload: () => void; back: () => void }) {
  const [loading, setLoading] = useState(true);
  const [referral, setReferral] = useState({ enabled: true, referrer_points: 10, referred_points: 10 });
  const [giftRequests, setGiftRequests] = useState<{id:string;client_id:string;reward_label:string;order_id:string|null;status:string;created_at:string}[]>([]);
  const [reviews, setReviews] = useState<{id:string;order_id:string;client_id:string;rating:number;comment:string|null;created_at:string;consent_to_publish:boolean;publication_status:string;published_at:string|null}[]>([]);
  const [referrals, setReferrals] = useState<{id:string;referrer_id:string;referred_id:string;status:string;created_at:string;rewarded_at:string|null}[]>([]);
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    setLoading(true);
    try {
      const [referralResult, cardRequestsResult, reviewsResult, referralsResult] = await Promise.all([
        sb.from("cyber_referral_settings").select("enabled,referrer_points,referred_points").eq("singleton", true).maybeSingle(),
        sb.from("cyber_loyalty_card_redemptions").select("id,client_id,reward_label,order_id,status,created_at").order("created_at", { ascending: false }).limit(100),
        sb.from("cyber_order_reviews").select("id,order_id,client_id,rating,comment,created_at,consent_to_publish,publication_status,published_at").order("created_at", { ascending: false }).limit(100),
        sb.from("cyber_referrals").select("id,referrer_id,referred_id,status,created_at,rewarded_at").order("created_at", { ascending: false }).limit(100)
      ]);
      const failed = [referralResult, cardRequestsResult, reviewsResult, referralsResult].find((result) => result.error);
      if (failed?.error) throw failed.error;
      if (referralResult.data) setReferral({ enabled: referralResult.data.enabled, referrer_points: referralResult.data.referrer_points, referred_points: referralResult.data.referred_points });
      setGiftRequests(cardRequestsResult.data || []);
      setReviews(reviewsResult.data || []);
      setReferrals(referralsResult.data || []);
    } catch (error: any) { toast(error?.message || "Impossible de charger les programmes clients."); }
    finally { setLoading(false); }
  };
  useEffect(() => { void refresh(); }, []);
  const savePrograms = async () => {
    if (!Number.isInteger(Number(referral.referrer_points)) || referral.referrer_points < 0 ||
        !Number.isInteger(Number(referral.referred_points)) || referral.referred_points < 0) {
      toast("Vérifiez les bonus de parrainage."); return;
    }
    setBusy(true);
    try {
      const { error } = await sb.from("cyber_referral_settings").update({
        enabled: referral.enabled,
        referrer_points: referral.referrer_points,
        referred_points: referral.referred_points,
        updated_by: user.id,
        updated_at: new Date().toISOString()
      }).eq("singleton", true);
      if (error) throw error;
      toast("Paramètres du parrainage enregistrés.");
      await refresh();
    } catch (error: any) { toast(error?.message || "Impossible d’enregistrer le parrainage."); }
    finally { setBusy(false); }
  };
  const clientName = (id: string) => s.clients.find((client) => client.id === id)?.name || "Client";
  return <div className="screen">
    <button className="back" onClick={back}>‹ Retour</button>
    <h1>Programmes clients</h1>
    
    {loading ? <p className="muted">Chargement…</p> : <>
      <div className="card">
        <h2>Carte de fidélité NEXO</h2>
        <p>Un tampon est ajouté automatiquement après la confirmation du paiement intégral d’une commande composée exclusivement de prestations de la catégorie « Secrétariat et documents ».</p>
        <p><b>4 commandes éligibles payées = 1 cadeau au choix :</b> lettre gratuite (3 pages maximum), CV professionnel gratuit ou saisie gratuite (3 pages maximum).</p>
        <p className="small muted">Les produits, matériels, impressions, graphismes et services informatiques ne donnent pas de tampon. La demande de cadeau crée automatiquement une commande à 0 FCFA dans la liste normale des commandes. Après réalisation et clôture de cette commande, une nouvelle carte démarre.</p>
        <h3>Demandes de cadeaux ({giftRequests.length})</h3>
        {giftRequests.length === 0 ? <Empty text="Aucun cadeau demandé pour le moment." /> : giftRequests.map((request) => {
          const order = request.order_id ? s.orders.find((item) => item.id === request.order_id) : undefined;
          return <div className="list-row" key={request.id}>
            <div className="grow">
              <b>{clientName(request.client_id)} · {request.reward_label}</b>
              <div className="small muted">{order ? "Commande " + order.num + " · " + (order.status === "terminee" ? "Terminée" : order.status === "annulee" ? "Annulée" : order.status === "en_cours" ? "En cours" : "Nouvelle demande") : "Commande créée dans la liste des commandes"}</div>
              <div className="small muted">{new Date(request.created_at).toLocaleString("fr-FR")}</div>
            </div>
            <b className="small">{request.status === "completed" ? "Réalisé" : request.status === "cancelled" ? "Annulé" : "À traiter"}</b>
          </div>;
        })}
      </div>
      <div className="card">
        <h2>Programme de parrainage</h2>
        <div className="row between"><b>Programme activé</b><Switch on={referral.enabled} set={(value) => setReferral((current) => ({ ...current, enabled: value }))} /></div>
        <Field label="Bonus pour le parrain (points)"><input type="number" min="0" value={referral.referrer_points} onChange={(event) => setReferral((current) => ({ ...current, referrer_points: Number(event.target.value) }))} /></Field>
        <Field label="Bonus pour le filleul (points)"><input type="number" min="0" value={referral.referred_points} onChange={(event) => setReferral((current) => ({ ...current, referred_points: Number(event.target.value) }))} /></Field>
        <p className="small muted">Les deux bonus sont attribués une seule fois, après la première commande terminée et intégralement payée du filleul.</p>
      </div>
      <button className="btn" disabled={busy} onClick={() => void savePrograms()}>{busy ? "Enregistrement…" : "Enregistrer le parrainage"}</button>
      <div className="card">
        <h2>Avis des clients ({reviews.length})</h2>
        {reviews.length === 0 ? <Empty text="Aucun avis déposé pour le moment." /> : reviews.map((review) => <article className="list-row" key={review.id}>
          <div className="grow"><b>{clientName(review.client_id)} · {"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)}</b><div className="small muted">Commande : {s.orders.find((order) => order.id === review.order_id)?.num || "Commande terminée"}</div>{review.comment && <p className="small">{review.comment}</p>}<div className="small muted">{new Date(review.created_at).toLocaleString("fr-FR")} · {review.consent_to_publish ? "Accord de publication donné" : "Publication non autorisée"} · {review.publication_status === "published" ? "Publié" : review.publication_status === "rejected" ? "Refusé" : "En attente"}</div><div className="row" style={{gap:8,marginTop:8}}>{review.consent_to_publish && review.publication_status !== "published" && <button className="btn small" disabled={busy} onClick={async()=>{setBusy(true);try{const {error}=await sb.rpc("moderate_cyber_order_review",{p_review_id:review.id,p_decision:"publish"});if(error)throw error;toast("Avis approuvé et publié.");await refresh();}catch(error:any){toast(error.message||"Publication impossible.");}finally{setBusy(false);}}}>Approuver et publier</button>}{review.publication_status !== "rejected" && <button className="btn small second" disabled={busy} onClick={async()=>{setBusy(true);try{const {error}=await sb.rpc("moderate_cyber_order_review",{p_review_id:review.id,p_decision:"reject"});if(error)throw error;toast("Avis refusé.");await refresh();}catch(error:any){toast(error.message||"Action impossible.");}finally{setBusy(false);}}}>Refuser</button>}</div></div>
        </article>)}
      </div>
      <div className="card">
        <h2>Parrainages ({referrals.length})</h2>
        {referrals.length === 0 ? <Empty text="Aucun parrainage enregistré." /> : referrals.map((item) => <div className="list-row" key={item.id}>
          <div className="grow"><b>{clientName(item.referrer_id)} invite {clientName(item.referred_id)}</b><div className="small muted">{item.status === "rewarded" ? "Bonus attribués" : "En attente de la première commande terminée et payée"}</div></div>
          <Badge k={item.status === "rewarded" ? "confirme" : "non_confirme"} />
        </div>)}
      </div>
    </>}
  </div>;
}

/* ================= 4. CONNEXION, PIN, NEXO CLIENT ET APPLICATION ================= */
function Pin({ title, heading, sub, err, ini, onCode, forgot, forgotLabel = "PIN oublié ?" }: {
  title: string; ini: string; heading: string; sub: string; err: string; onCode: (c: string) => Promise<void>; forgot: () => void; forgotLabel?: string;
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
      <button className="back" style={{ margin: "8px 0 14px", fontWeight: 700 }} onClick={forgot}>{forgotLabel}</button>
      <div className="pad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "<"].map((d, i) =>
          d ? <button key={i} onClick={() => press(d)}>{d === "<" ? "⌫" : d}</button> : <span key={i} />)}
      </div>
    </div>
  );
}

function PinGate({ user, title, ok, logout, allowReset = false, onResetDone = () => {} }: { user: Profile; title: string; ok: () => void; logout: () => void; allowReset?: boolean; onResetDone?: () => void }) {
  const key = "cyber_pin_" + user.id;
  const isAdmin = user.role === "admin";
  const [stored, setStored] = useState(localStorage.getItem(key));
  const [serverHasPin, setServerHasPin] = useState<boolean | null>(isAdmin ? null : false);
  const [first, setFirst] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const name = user.first_name || "";

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    sb.functions.invoke("admin-pin", { body: { action: "status" } }).then(({ data, error }) => {
      if (error) throw error;
      if (active) {
        setServerHasPin(data?.hasPin === true);
        localStorage.removeItem(key);
      }
    }).catch((e: any) => {
      if (active) setErr(e?.message || "Impossible de vérifier le code PIN auprès du serveur.");
    });
    return () => { active = false; };
  }, [isAdmin, key]);

  const onCode = async (code: string) => {
    if (isAdmin) {
      if (serverHasPin === null) { setErr("La sécurité du serveur n'est pas joignable. Réessayez dans un instant."); return; }
      try {
        if (serverHasPin && !allowReset) {
          const { data, error } = await sb.functions.invoke("admin-pin", { body: { action: "verify", pin: code } });
          if (error) throw error;
          if (data?.ok) ok(); else setErr(data?.error || "Code PIN incorrect.");
          return;
        }
        if (serverHasPin && allowReset) {
          if (!first) { setFirst(code); setErr(""); return; }
          if (first !== code) { setFirst(null); setErr("Les deux codes sont différents. Recommencez."); return; }
          const { data, error } = await sb.functions.invoke("admin-pin", { body: { action: "reset", pin: code } });
          if (error) throw error;
          if (!data?.ok) throw new Error(data?.error || "Impossible de réinitialiser le PIN.");
          setFirst(null); onResetDone(); ok();
          return;
        }
        if (!first) { setFirst(code); setErr(""); return; }
        if (first !== code) { setFirst(null); setErr("Les deux codes sont différents. Recommencez."); return; }
        const { data, error } = await sb.functions.invoke("admin-pin", { body: { action: "enroll", pin: code } });
        if (error) throw error;
        if (!data?.ok) throw new Error(data?.error || "Impossible d'enregistrer le PIN.");
        setServerHasPin(true);
        setFirst(null);
        onResetDone();
        ok();
      } catch (e: any) {
        setErr(e?.message || "La vérification du PIN a échoué.");
      }
      return;
    }

    if (stored) {
      const valid = await verifyPin(user.id, code, stored);
      if (valid) {
        if (!stored.startsWith("pbkdf2$")) {
          const upgraded = await hashPin(user.id, code);
          localStorage.setItem(key, upgraded);
          setStored(upgraded);
        }
        ok();
      } else setErr("Code incorrect");
      return;
    }
    if (!first) { setFirst(code); setErr(""); return; }
    if (first === code) {
      const h = await hashPin(user.id, code);
      localStorage.setItem(key, h); setStored(h); ok();
    } else { setFirst(null); setErr("Les deux codes sont différents. Recommencez."); }
  };

  const forgot = async () => {
    // Un oubli du PIN impose une nouvelle authentification par mot de passe.
    // Ne pas supprimer le PIN depuis une session existante ou un JWT simplement rafraîchi.
    await logout();
  };

  const hasPin = isAdmin ? serverHasPin === true : !!stored;
  const heading = allowReset && hasPin ? (first ? "Confirmez votre nouveau PIN" : "Choisissez un nouveau PIN") : hasPin ? `Bon retour, ${name} 👋` : first ? "Confirmez votre PIN" : "Créez votre code PIN";
  const sub = isAdmin && serverHasPin === null
    ? "Vérification de la sécurité du serveur…"
    : allowReset && hasPin ? "Réinitialisation après vérification par mot de passe" : hasPin ? "Saisissez votre code PIN pour continuer" : "4 chiffres pour protéger l'application";
  return (
    <Pin title={title} err={err} onCode={onCode} ini={(user.first_name || user.phone || "C")[0].toUpperCase()}
      heading={heading} sub={sub} forgot={forgot} />
  );
}
function AdminPinLogin({ toast, onSuccess, onSetup }: { toast: (t: string) => void; onSuccess: () => void; onSetup: () => void }) {
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const onCode = async (pin: string) => {
    if (busy) return;
    setBusy(true); setErr("");
    try {
      const { data, error } = await sb.functions.invoke("admin-pin-login", { body: { pin } });
      if (error) throw error;
      if (!data?.token_hash) throw new Error(data?.error || "Code PIN incorrect.");
      const { error: authError } = await sb.auth.verifyOtp({ token_hash: data.token_hash, type: "magiclink" });
      if (authError) throw authError;
      onSuccess();
      toast("Connexion administrateur réussie.");
    } catch (e: any) {
      setErr(e?.context?.status === 429 ? "Trop de tentatives. Réessayez dans 15 minutes." : e?.message || "Connexion impossible. Vérifiez le PIN.");
    } finally { setBusy(false); }
  };
  return <Pin title="NEXO Gestion" heading="Connexion administrateur" sub={busy ? "Vérification en cours…" : "Saisissez votre code PIN à 4 chiffres"} err={err} ini="A" onCode={onCode} forgot={onSetup} forgotLabel="Première connexion ou PIN oublié ?" />;
}

function Login({ toast, allowSignup, allowEmail, emailOnly = false, onPasswordLogin }: { toast: (t: string) => void; allowSignup: boolean; allowEmail: boolean; emailOnly?: boolean; onPasswordLogin?: () => void }) {
  const [up, setUp] = useState(false);
  const [f, setF] = useState({ phone: emailOnly ? "" : allowEmail ? "contact.konetahir@gmail.com" : "", signupEmail: "", signupPhone: "", password: "", first: "", last: "" });
  const [eye, setEye] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const digits = f.phone.replace(/\D/g, "");
  const identifier = f.phone.trim();
  const emailLogin = allowEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier);
  const validPhone = emailOnly ? (digits.length === 8 || (digits.length === 11 && digits.startsWith("226"))) : (digits.length >= 6 && digits.length <= 15);
  const validIdentifier = emailOnly ? (emailLogin || validPhone) : allowEmail ? (emailLogin || validPhone) : validPhone;
  const valid = up && allowEmail
    ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.signupEmail.trim()) && f.signupPhone.replace(/\D/g, "").length >= 6 && f.signupPhone.replace(/\D/g, "").length <= 15 && f.password.length >= 8 && f.first.trim().length > 0 && f.last.trim().length > 0
    : validIdentifier && f.password.length >= 6 && (!up || (f.first.trim().length > 0 && f.last.trim().length > 0));
  const go = async () => {
    setFormError("");
    if (!valid) {
      setFormError(up ? "Remplissez le prénom, le nom, un numéro valide et un mot de passe d'au moins 6 caractères." : emailOnly ? "Saisissez l'e-mail du PDG ou le numéro burkinabè du collaborateur ou de l’agence, puis le mot de passe." : allowEmail ? "Saisissez un e-mail ou un numéro valide et votre mot de passe." : "Vérifiez votre numéro et votre mot de passe.");
      return;
    }
    setBusy(true);
    try {
      const r = up ? (allowEmail ? await signUpWithEmail(f.signupEmail, f.signupPhone, f.password, f.first, f.last) : await signUp(f.phone, f.password, f.first, f.last)) : await signIn(f.phone, f.password);
      if (r.error) throw r.error;
      if (!up) onPasswordLogin?.();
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
  const forgotPassword = async () => {
    const email = f.phone.trim().toLowerCase();
    if (!allowEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFormError("Saisissez d'abord l'adresse e-mail de votre compte.");
      return;
    }
    setBusy(true); setFormError("");
    try {
      const { error } = await sb.auth.resetPasswordForEmail(email, {
        // Revenir sur le domaine exact depuis lequel la demande est faite
        // (prévisualisation ou production), afin d'ouvrir le formulaire de nouveau mot de passe au bon endroit.
        redirectTo: `${window.location.origin}/`,
      });
      if (error) throw error;
      setFormError("Si cette adresse est enregistrée, un lien de réinitialisation vient d'être envoyé. Vérifiez votre boîte de réception et les courriers indésirables.");
    } catch (e: any) {
      setFormError(e?.message || "Impossible d'envoyer le lien. Réessayez.");
    } finally { setBusy(false); }
  };
  const on = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setF({ ...f, [k]: e.target.value });
    setFormError("");
  };
  return (
    <div className="screen login-screen">
      <div className="login-heading"><Logo url={brand.logo} /><div><div className="brand">{brand.name}</div><div className="muted small">{emailOnly ? "Espace sécurisé NEXO GESTION" : allowEmail ? "Espace privé d'administration" : "Espace client"}</div></div></div>
      <h1>{up ? "Créer mon compte" : "Connexion"}</h1>
      {!configured && <div className="notice">Le service de connexion n'est pas configuré. Réessayez plus tard.</div>}
      {!allowSignup && <div className="notice">Accès privé : seuls les comptes autorisés peuvent entrer dans Gestion.</div>}{up && allowEmail && <div className="notice">Phase provisoire : tout compte créé peut accéder à Gestion avec son e-mail et son mot de passe.</div>}
      {up && <><Field label="Prénom"><input autoComplete="given-name" value={f.first} onChange={on("first")} placeholder="Votre prénom" /></Field><Field label="Nom"><input autoComplete="family-name" value={f.last} onChange={on("last")} placeholder="Votre nom" /></Field></>}
      {up && allowEmail ? <><Field label="Adresse e-mail"><input type="email" autoComplete="email" value={f.signupEmail} onChange={on("signupEmail")} placeholder="exemple@gmail.com" /></Field><Field label="Numéro de téléphone"><input type="tel" autoComplete="tel" value={f.signupPhone} onChange={on("signupPhone")} placeholder="Ex. 70 00 00 00" /></Field></> : <Field label={emailOnly ? "E-mail du PDG ou téléphone du collaborateur / agence" : allowEmail ? "Adresse e-mail ou numéro de téléphone" : "Numéro de téléphone"}><input inputMode={emailOnly ? "text" : allowEmail ? "email" : "tel"} autoComplete="username" value={f.phone} onChange={on("phone")} placeholder={emailOnly ? "E-mail du PDG ou téléphone agence / collaborateur" : allowEmail ? "E-mail ou numéro de téléphone" : "Ex. 70 00 00 00"} /></Field>}
      <Field label="Mot de passe"><div className="row"><input autoComplete={up ? "new-password" : "current-password"} type={eye ? "text" : "password"} value={f.password} onChange={on("password")} placeholder={up && allowEmail ? "8 caractères minimum" : "6 caractères minimum"} />
        <button type="button" className="icon-btn" aria-label="Afficher ou masquer le mot de passe" onClick={() => setEye(!eye)}>👁</button></div></Field>
      {formError && <div className="form-error" role="alert">{formError}</div>}
      <button className="btn" disabled={busy || !valid} onClick={go}>{busy ? "Veuillez patienter…" : up ? "Créer mon compte" : "Se connecter"}</button>
      {allowEmail && !up && emailLogin && <button type="button" className="back" disabled={busy} onClick={forgotPassword}>Mot de passe oublié ?</button>}
      {allowSignup && <button type="button" className="back" onClick={() => { setUp(!up); setFormError(""); }}>{up ? "J'ai déjà un compte" : "Créer un compte"}</button>}
    </div>
  );
}

/* ================= NEXO CLIENT ================= */
function Client({ s, user, toast, reload }: { s: Store; user: Profile; toast: (t: string) => void; reload: () => void }) {
  const [tab, setTab] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [cart, setCart] = useState<number[]>([]);
  const [cartQty, setCartQty] = useState<Record<number, number>>({});
  const [checkout, setCheckout] = useState(false);
  const [sheet, setSheet] = useState<string | false>(false);
  const [hidden, setHidden] = useState(true);
  const [ad, setAd] = useState(0);
  const [filter, setFilter] = useState<"tous" | Status>("tous");
  const [desc, setDesc] = useState("");
  const [msg, setMsg] = useState("");
  const [cancelReason, setCancelReason] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [payMethod, setPayMethod] = useState("Orange Money");
  const [payRef, setPayRef] = useState("");
  const [proof, setProof] = useState<File | null>(null);
  const [push, setPush] = useState(true);
  const me = `${user.first_name ?? ""} ${user.last_name ?? ""}`.trim() || user.phone || "Client";
  const ini = me.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const mine = s.orders;
  const wall = localStorage.getItem("cyber_wall");
  const [q, setQ] = useState("");
  const [dates, setDates] = useState({ from: "", to: "" });
  const [hiddenCancelledOrders, setHiddenCancelledOrders] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("nexo_hidden_cancelled_orders_" + user.id) || "[]"); }
    catch { return []; }
  });
  const hideCancelledOrder = (orderNum: string) => {
    setHiddenCancelledOrders((current) => {
      const updated = current.includes(orderNum) ? current : [...current, orderNum];
      try { localStorage.setItem("nexo_hidden_cancelled_orders_" + user.id, JSON.stringify(updated)); } catch { /* stockage local indisponible */ }
      return updated;
    });
  };
  const adList = [...s.news.map((n) => n.t), ...s.ads.map((a) => a.title)];
  useEffect(() => { const t = setInterval(() => s.autoplay && setAd((a) => (a + 1) % (adList.length || 1)), (s.interval || 4) * 1000); return () => clearInterval(t); }, [adList.length]);

  const cartItems = s.services.filter((x) => cart.includes(x.id));

  const send = async () => {
    try {
      await act.placeOrder(cartItems, desc, user.id, files, cartQty);
      setCart([]); setCartQty({}); setCheckout(false); setDesc(""); setFiles([]); setTab(1); toast("Demande envoyée"); reload();
    } catch (e: any) { toast(e.message || "Erreur"); }
  };

  const detail = mine.find((o) => o.num === open);
  const pendingTotal = sum(mine.filter((o) => o.priceFinalized && (o.status === "nouvelle_demande" || o.status === "en_cours")).map((o) => o.total));

  const body = () => {
    if (detail) return (
      <div className="screen">
        <button className="back" onClick={() => setOpen(null)}>‹ Retour</button>
        <h2>{detail.num}</h2>
        <div className="row between"><span className="muted">{detail.date}</span><Badge k={detail.status} /></div>
        {(["nouvelle_demande", "en_cours"] as Status[]).includes(detail.status) && detail.pay !== "confirme" && <div className="card"><h2>Annuler ma demande</h2><p className="muted small">Indiquez pourquoi vous souhaitez annuler. Ce motif sera enregistré.</p><Field label="Motif obligatoire"><textarea value={cancelReason} maxLength={500} onChange={(e) => setCancelReason(e.target.value)} placeholder="Expliquez la raison de l'annulation…" /></Field><button className="btn danger" disabled={cancelReason.trim().length < 3} onClick={async () => { try { await act.cancelOrder(detail.id, cancelReason); setCancelReason(""); setOpen(null); toast("Demande annulée."); await reload(); } catch (error: any) { toast(error?.message || "Impossible d'annuler cette demande."); } }}>Confirmer l'annulation</button></div>}
        <div className="card"><h2>Détails de la demande</h2>
          <div className="row between"><span>{detail.item}</span><span className="price">{detail.priceFinalized ? fcfa(detail.total) : "Prix à confirmer"}</span></div>
          {detail.desc && <p className="muted">« {detail.desc} »</p>}
          <p className="small muted">Le prix définitif sera confirmé avant réalisation.</p>
        </div>
        <div className="card"><div className="row between"><h2>Documents et fichiers</h2><button className="btn small second" onClick={() => pick((f) => act.addFile(detail.id, f, "client_upload", user.id), toast)}>Ajouter</button></div>
          <p className="muted small">Formats : PDF, Excel, Publisher, PowerPoint, Word, images.</p>{detail.files.map((f) => <AttachmentCard key={f.id} name={f.name} label={f.kind === "deliverable" ? "Document livré" : "Document envoyé"} onOpen={() => openFile(f.path).catch((e: any) => toast(e.message || "Ouverture impossible."))} />)}</div>
        <div className="card"><h2>Conversation avec l'équipe</h2>
          <div className="chat">{detail.msgs.map((m, i) => <div key={i} className={`bubble ${m.from}`}>{m.from === "ai" && <b className="small">Assistant IA · </b>}{m.kind === "voice" && m.audioPath ? <><b className="small">🎤 Message vocal</b><VoicePlayer path={m.audioPath} /></> : m.kind === "file" && m.filePath ? <AttachmentCard name={m.fileName || "Fichier joint"} label="Pièce jointe" onOpen={() => openFile(m.filePath!).catch((e: any) => toast(e.message || "Ouverture impossible."))} /> : m.text}</div>)}</div>
          <div className="row"><div className="field grow"><input value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Votre message…" /></div>
            <button className="icon-btn" onClick={() => pick((f) => act.addFile(detail.id, f, "client_upload", user.id), toast)}>📎</button>
            <VoiceRecorder toast={toast} onSend={async (file) => { await act.sendVoice(detail.id, file, "admin", user.id); await reload(); }} />
            <button className="icon-btn" onClick={() => { if (!msg) return; act.sendMsg(detail.id, msg, "client", user.id).then((r) => r.error && toast(r.error.message)); setMsg(""); }}>➤</button></div></div>
        <div className="card"><div className="row between"><h2>Paiement</h2><Badge k={detail.pay} /></div>
          <div className="price">{detail.priceFinalized ? fcfa(detail.total) : "Prix à confirmer"}</div>
          <Field label="Moyen de paiement"><select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}><option>Orange Money</option><option>Autre</option></select></Field>
          <Field label="Référence (facultatif)"><input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Ex. OM123456" /></Field>
          <button className="btn second" onClick={() => pick(async (f) => setProof(f), toast, "Preuve jointe", "image/*,application/pdf")}>{proof ? "Preuve : " + proof.name : "Joindre la preuve"}</button>
          <button className="btn" disabled={detail.pay === "confirme" || detail.pay === "non_confirme"} onClick={async () => { try { await act.pay(detail, payMethod, payRef, proof, user.id); setProof(null); toast("Choix envoyé"); reload(); } catch (e: any) { toast(e.message || "Erreur"); } }}>Confirmer mon choix</button></div>
      </div>);

    if (tab === 0) return (
      <div className="screen">
        <div className="hero" style={wall ? { backgroundImage: `linear-gradient(rgba(11,42,111,.6),rgba(11,42,111,.6)), url(${wall})`, backgroundSize: "cover" } : undefined}>
          <div className="row"><div className="avatar">{ini}</div><div className="grow"><b>{me}</b><div className="small">{user.phone}</div></div><span>▦</span></div>
          <div className="row"><button className="pill-btn" onClick={() => setHidden(!hidden)}>{hidden ? "Afficher" : "Masquer"}</button>
            <button className="pill-btn" onClick={() => { reload(); toast("Données actualisées"); }}>Rafraîchir</button></div>
          <div><div className="small">Commandes en cours</div><div className="secret">{hidden ? "** ** **" : fcfa(pendingTotal)}</div></div>
          <div className="actions">
            <button onClick={() => setTab(2)}><i>＋</i>Nouvelle commande</button>
            <button onClick={() => setTab(2)}><i>📎</i>Envoyer un document</button>
            <button onClick={() => setTab(1)}><i>🔎</i>Suivre</button>
            <button onClick={() => setSheet("pay")}><i>💳</i>Payer</button>
          </div>
        </div>
        <div className="adstrip">
          <div className="qr"><svg viewBox="0 0 10 10"><path d="M0 0h4v4H0zM6 0h4v4H6zM0 6h4v4H0zM6 6h2v2H6zM9 7h1v3H8V9h1z" /></svg></div>
          <div className="carousel"><button className="ad" onClick={() => setTab(3)}>{adList[ad]}</button>
            <div className="dots">{adList.map((_, i) => <i key={i} className={i === ad ? "on" : ""} />)}</div></div>
        </div>
        <div className="tiles">
          <button className="tile" onClick={() => setSheet("prest")}><span>📄</span>Prestations</button>
          <button className="tile" onClick={() => setSheet("panier")}><span>🛒</span>Mon panier{cart.length > 0 && <b className="count">{cart.length}</b>}</button>
        </div>
        <button className="banner" onClick={() => setTab(1)}><div><b>Suivre mes commandes</b><small>Statut, fichiers, paiement</small></div><span className="round">→</span></button>
        <div className="tiles">
          <button className="tile" onClick={() => setSheet("msgs")}><span>💬</span>Messages</button>
          <button className="tile" onClick={() => setSheet("aide")}><span>❓</span>Aide</button>
        </div>
        <Photo url={s.homePhoto} />
        <div className="hero blue"><h2>{s.welcomeTitle}</h2><p>{s.welcomeText}</p>
          <button className="btn" style={{ background: "#fff", color: "var(--primary)" }} onClick={() => setTab(2)}>{s.welcomeButton}</button></div>
        {s.showHow && <><h2>Comment ça marche ?</h2><Steps /></>}
      </div>);

    if (tab === 1) {
      const list = mine.filter((o) => (filter === "tous" || o.status === filter) && !(o.status === "annulee" && hiddenCancelledOrders.includes(o.num)) && (!dates.from || o.iso.slice(0, 10) >= dates.from) && (!dates.to || o.iso.slice(0, 10) <= dates.to));
      return (
        <div className="screen">
          <div className="row between"><h1>Commandes</h1><button className="btn small" onClick={() => setTab(2)}>+ Nouvelle demande</button></div>
          <div className="filters">
            <div className="field full"><select value={filter} onChange={(e) => setFilter(e.target.value as "tous" | Status)}><option value="tous">Tous statuts</option>{(["nouvelle_demande", "en_cours", "terminee"] as Status[]).map((k) => <option key={k} value={k}>{LABEL[k]}</option>)}</select></div>
            <div className="field"><label>Du</label><input type="date" value={dates.from} onChange={(e) => setDates({ ...dates, from: e.target.value })} /></div>
            <div className="field"><label>Au</label><input type="date" value={dates.to} onChange={(e) => setDates({ ...dates, to: e.target.value })} /></div>
          </div>
          <div>{list.length === 0 ? <Empty text="Aucune commande pour cette période" /> : list.map((o) => (
            <div key={o.num} className="order-list-entry">
              <button type="button" className="list-row" onClick={() => setOpen(o.num)}>
                <div className="grow"><div className="bold">{o.num.slice(0, 8)}…{o.num.slice(-5)}</div><div className="muted small">{o.date}</div></div>
                <div><div className="price">{o.priceFinalized ? fcfa(o.total) : "Prix à confirmer"}</div><Badge k={o.status} /></div><span className="chev">›</span>
              </button>
              {o.status === "annulee" && <button type="button" className="btn small second" onClick={() => { hideCancelledOrder(o.num); toast("Commande retirée de votre affichage."); }}>Retirer de l'affichage</button>}
            </div>))}</div>
        </div>);
    }

    if (tab === 2) {
      if (checkout) return (
        <div className="screen">
          <button className="back" onClick={() => setCheckout(false)}>‹ Retour</button>
          <h1>Passer commande</h1><p className="muted">Les tarifs affichés sont indicatifs. NEXO confirme le prix définitif avant tout paiement.</p>
          <div className="card">{cartItems.map((c) => <div key={c.id} className="row between"><b>{c.name} × 1</b><span className="price">{fcfa(c.price)}</span></div>)}
            <div className="small muted">Prix indicatif</div></div>
          <h2>Comment voulez-vous l'envoyer ?</h2>
          <div>{["Photo de texte manuscrit", "Texte copié-collé", "Capture ou image de texte tapé", "Fichier PDF, Excel, Word…"].map((l) =>
            <button key={l} className="list-row" onClick={() => pick(async (f) => { setFiles((x) => [...x, f]); }, toast, "Fichier ajouté")}><span className="grow bold">{l}</span><span className="chev">›</span></button>)}</div>
          {files.length > 0 && <p className="muted small">{files.length} fichier(s) : {files.map((f) => f.name).join(", ")}</p>}
          <Field label="Description"><textarea value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Ex. je veux un CV" /></Field>
          <button className="btn" onClick={send}>Envoyer la demande</button>
        </div>);
      return (
        <div className="screen">
          <h1>Services</h1>
          <div className="field"><input placeholder="Rechercher une prestation…" /></div>
          <div>{s.services.filter((x) => x.active).map((x) => (
            <div key={x.id} className="list-row"><ServiceIcon value={x.icon} />
              <div className="grow"><div className="bold">{x.name}</div><div className="muted small">Prix indicatif</div></div>
              <span className="price">{fcfa(x.price)}</span>
              <button className="icon-btn" onClick={() => { setCart((c) => c.includes(x.id) ? c : [...c, x.id]); setCartQty((q) => ({ ...q, [x.id]: q[x.id] ?? 1 })); }}>＋</button></div>))}</div>
          {cart.length > 0 && <div className="card"><div className="row between"><b>{cart.length} prestation(s)</b><span className="price">{fcfa(sum(cartItems.map((c) => c.price * (cartQty[c.id] ?? 1))))}</span></div>
            <p className="small muted">Le prix définitif sera confirmé avant réalisation.</p>
            <button className="btn" onClick={() => setCheckout(true)}>Continuer</button></div>}
        <h2>Comment ça marche ?</h2><Steps />
        </div>);
    }

    if (tab === 3) return <NewsFeed s={s} user={user} toast={toast} reload={reload} />;

    return <ClientSettings s={s} user={user} me={me} ini={ini} toast={toast} reload={reload} />;
  };

  return (
    <>
      <Header sub={s.slogan || "Vos documents, notre expertise"} right={<>
        <button className="icon-btn">🔔{s.unread > 0 && <b className="count">{s.unread}</b>}</button>
        <button className="icon-btn" onClick={() => setTab(2)}>🛒{cart.length > 0 && <b className="count">{cart.length}</b>}</button>
        <button className="icon-btn" onClick={() => setTab(4)}>👤</button></>} />
      {body()}
      <TabBar on={tab} set={(i) => { setTab(i); setOpen(null); setCheckout(false); }} tabs={[["🏠", "Accueil"], ["🧾", "Commandes"], ["🛍️", "Services"], ["📰", "Actualités"], ["⚙️", "Paramètres"]]} />
      {sheet && <Sheet title={({ prest: "Prestations", panier: "Mon panier", aide: "Aide", msgs: "Messages", pay: "Moyens de paiement" } as Record<string, string>)[sheet]} close={() => setSheet(false)}>
        {sheet === "prest" && <><div className="field"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher…" /></div>
          {s.services.filter((x) => x.active && x.name.toLowerCase().includes(q.toLowerCase())).map((x) => <button key={x.id} className="list-row service-row" onClick={() => { setCart((c) => c.includes(x.id) ? c : [...c, x.id]); setCartQty((q) => ({ ...q, [x.id]: q[x.id] ?? 1 })); setSheet(false); toast("Ajouté au panier"); }}>
            <ServiceIcon value={x.icon} /><div className="grow"><div className="bold service-name">{x.name}</div></div><span className="service-price">{fcfa(x.price)}　›</span></button>)}</>}
        {sheet === "panier" && (cartItems.length === 0 ? <Empty text="Votre panier est vide" /> : <>{cartItems.map((c) => <div key={c.id} className="list-row"><span className="grow bold">{c.name} × {cartQty[c.id] ?? 1}</span><span className="price">{fcfa(c.price * (cartQty[c.id] ?? 1))}</span></div>)}
          <button className="btn" onClick={() => { setSheet(false); setTab(2); setCheckout(true); }}>Continuer</button></>)}
        {sheet === "aide" && <SupportChat user={user} toast={toast} />}
        {sheet === "msgs" && (mine.filter((o) => o.msgs.length).length === 0 ? <Empty text="Aucun message" /> : mine.filter((o) => o.msgs.length).map((o) => <button key={o.num} className="list-row" onClick={() => { setSheet(false); setTab(1); setOpen(o.num); }}>
          <div className="grow"><div className="bold">{o.num.slice(0, 8)}…{o.num.slice(-5)}</div><div className="muted small">{o.msgs[o.msgs.length - 1].text}</div></div><span className="chev">›</span></button>))}
        {sheet === "pay" && ["Orange Money", "Autre"].map((m) => <button key={m} className="list-row" onClick={() => { setSheet(false); setTab(1); }}><div className="ico">💳</div><span className="grow bold">{m}</span><span className="chev">›</span></button>)}
      </Sheet>}
    </>
  );
}

function PasswordRecovery({ onDone, toast }: { onDone: () => void; toast: (t: string) => void }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const valid = password.length >= 8 && password === confirm;
  const save = async () => {
    if (!valid || busy) return;
    setBusy(true); setError("");
    try {
      const { error: updateError } = await sb.auth.updateUser({ password });
      if (updateError) throw updateError;
      window.history.replaceState({}, document.title, window.location.pathname);
      await sb.auth.signOut();
      onDone();
      toast("Mot de passe modifié. Connectez-vous avec le nouveau.");
    } catch (e: any) {
      setError(e?.message || "Impossible de modifier le mot de passe. Demandez un nouveau lien.");
    } finally { setBusy(false); }
  };
  return (
    <div className="screen login-screen">
      <div className="login-heading"><Logo url={brand.logo} /><div><div className="brand">{brand.name}</div><div className="muted small">Espace privé d'administration</div></div></div>
      <h1>Créer un nouveau mot de passe</h1>
      <p className="muted">Le lien de réinitialisation est validé. Choisissez maintenant un nouveau mot de passe d'au moins 8 caractères.</p>
      <Field label="Nouveau mot de passe"><input type="password" autoComplete="new-password" value={password} onChange={(e) => { setPassword(e.target.value); setError(""); }} placeholder="8 caractères minimum" /></Field>
      <Field label="Confirmer le mot de passe"><input type="password" autoComplete="new-password" value={confirm} onChange={(e) => { setConfirm(e.target.value); setError(""); }} placeholder="Répétez le nouveau mot de passe" /></Field>
      {confirm && password !== confirm && <div className="form-error" role="alert">Les deux mots de passe ne correspondent pas.</div>}
      {error && <div className="form-error" role="alert">{error}</div>}
      <button className="btn" disabled={!valid || busy} onClick={save}>{busy ? "Enregistrement…" : "Enregistrer le nouveau mot de passe"}</button>
    </div>
  );
}

const Offline = ({ retry }: { retry: () => void }) => (
  <div className="screen">
    <div className="card">
      <div className="circle">📡</div>
      <h1>Impossible de charger les données</h1>
      <p className="muted">La connexion au serveur a échoué. Vérifiez Internet, puis réessayez.</p>
      <button className="btn" onClick={retry}>Réessayer</button>
    </div>
  </div>
);

/* ================= Application (connexion Supabase, PIN, un seul backend) ================= */
function Main({ mode, user, toast, openClient }: { mode: "client" | "gestion"; user: Profile; toast: (t: string) => void; openClient: () => void }) {
  const { s, reload, err } = useCyber(user.role, user.id);
  useEffect(() => {
    const badgeApi = navigator as Navigator & { setAppBadge?: (count: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    if (s.unread > 0 && badgeApi.setAppBadge) void badgeApi.setAppBadge(s.unread).catch(() => undefined);
    else if (s.unread === 0 && badgeApi.clearAppBadge) void badgeApi.clearAppBadge().catch(() => undefined);
  }, [s.unread]);
  useEffect(() => {
    if (mode !== "gestion") return;
    const pending = localStorage.getItem("cyber_pending_notification") === "1";
    const fromUrl = new URLSearchParams(window.location.search).get("openNotifications") === "1";
    if (!pending && !fromUrl) return;
    localStorage.removeItem("cyber_pending_notification");
    if (fromUrl) window.history.replaceState({}, document.title, window.location.pathname);
    const timer = window.setTimeout(() => window.dispatchEvent(new Event("cyber-open-notifications")), 120);
    return () => window.clearTimeout(timer);
  }, [mode]);
  // Le logo partagé devient aussi l'icône web installable (PWA) de cette application.
  useEffect(() => {
    const iconUrl = "/nexo-icon.svg";
    const mime = "image/png";
    const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]') ?? document.createElement("link");
    iconLink.rel = "icon"; iconLink.type = mime; iconLink.href = iconUrl;
    if (!iconLink.parentNode) document.head.appendChild(iconLink);
    const appleLink = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]') ?? document.createElement("link");
    appleLink.rel = "apple-touch-icon"; appleLink.href = iconUrl;
    if (!appleLink.parentNode) document.head.appendChild(appleLink);
    const appName = mode === "client" ? "NEXO" : "NEXO GESTION";
    const manifest = {
      name: appName, short_name: mode === "client" ? "NEXO" : "NEXO",
      description: appName, lang: "fr", start_url: "/", scope: "/", display: "standalone",
      background_color: "#ffffff", theme_color: "#1E5FE6",
      icons: [{ src: iconUrl, sizes: "192x192", type: mime, purpose: "any" }, { src: iconUrl, sizes: "512x512", type: mime, purpose: "any" }]
    };
    const manifestUrl = URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: "application/manifest+json" }));
    const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]') ?? document.createElement("link");
    manifestLink.rel = "manifest"; manifestLink.href = manifestUrl;
    if (!manifestLink.parentNode) document.head.appendChild(manifestLink);
    return () => URL.revokeObjectURL(manifestUrl);
  }, [mode]);
  if (err && s.services.length === 0) return <Offline retry={reload} />;
  return mode === "client" ? <Client s={s} user={user} toast={toast} reload={reload} /> : <Gestion s={s} user={user} toast={toast} reload={reload} openClient={openClient} />;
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
  const lock = "gestion" as const;
  const [mode, setMode] = useState<"client" | "gestion">(lock ?? "client");
  const [user, setUser] = useState<Profile | null | undefined>(undefined);
  const [unlocked, setUnlocked] = useState(false);
  const [passwordFallback, setPasswordFallback] = useState(false);
  const [pinResetMode, setPinResetMode] = useState(false);
  const [msg, setMsg] = useState("");
  const [offline, setOffline] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [, setTick] = useState(0);
  useEffect(() => {
    const openInbox = () => {
      localStorage.setItem("cyber_pending_notification", "1");
      window.dispatchEvent(new Event("cyber-open-notifications"));
    };
    const onServiceWorkerMessage = (event: MessageEvent) => {
      if (event.data?.type === "NEXO_OPEN_NOTIFICATIONS") openInbox();
    };
    navigator.serviceWorker?.addEventListener("message", onServiceWorkerMessage);
    let active = true;
    let actionHandle: { remove: () => Promise<void> } | null = null;
    let receivedHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      import("@capacitor/push-notifications").then(async ({ PushNotifications }) => {
        const action = await PushNotifications.addListener("pushNotificationActionPerformed", openInbox);
        const received = await PushNotifications.addListener("pushNotificationReceived", () => {
          window.dispatchEvent(new Event("cyber-refresh-data"));
        });
        if (active) { actionHandle = action; receivedHandle = received; }
        else { void action.remove(); void received.remove(); }
      }).catch((error) => console.error("NEXO GESTION push listener:", error));
    }
    return () => {
      active = false;
      navigator.serviceWorker?.removeEventListener("message", onServiceWorkerMessage);
      if (actionHandle) void actionHandle.remove();
      if (receivedHandle) void receivedHandle.remove();
    };
  }, []);
  useEffect(() => { if (configured) getSettings().then((st) => { applyBrand(st); setTick((t) => t + 1); }); }, []);
  const toast = (t: string) => { setMsg(t); setTimeout(() => setMsg(""), 2600); };

  useEffect(() => {
    if (!configured) { setUser(null); return; }
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const query = new URLSearchParams(window.location.search);
    const recoveryLink = hash.get("type") === "recovery" || query.get("type") === "recovery" || query.has("code");
    const refresh = async () => {
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      try {
        const profile = await Promise.race([
          loadMe(),
          new Promise<never>((_, reject) => {
            timeoutId = setTimeout(() => reject(new Error("Le serveur met trop de temps à répondre. Vérifiez votre connexion Internet puis réessayez.")), 15000);
          }),
        ]);
        setUser((profile as Profile | null) ?? null);
      } catch (e: any) {
        console.error("NEXO: échec du chargement du profil", e);
        setUser(null);
        toast(e?.message || "Impossible de charger votre compte. Vérifiez Internet puis réessayez.");
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }
    };
    refresh();
    const { data } = sb.auth.onAuthStateChange((event, sess) => {
      if (event === "PASSWORD_RECOVERY") { setRecovery(true); return; }
      if (!sess) { setUser(null); setUnlocked(false); } else refresh();
    });
    // Supabase peut traiter le lien avant que React n'installe son écouteur.
    // On vérifie donc aussi la session déjà créée à partir du lien de récupération.
    if (recoveryLink) {
      sb.auth.getSession().then(({ data: { session } }) => {
        if (session) setRecovery(true);
      });
    }
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    const off = () => setOffline(true), on = () => setOffline(false);
    window.addEventListener("offline", off); window.addEventListener("online", on);
    return () => { window.removeEventListener("offline", off); window.removeEventListener("online", on); };
  }, []);

  const denied = user !== null && user !== undefined && mode === "gestion" && user.role === "client";
  return (
    <div className={mode === "gestion" ? "app gestion-app" : "app"}>

      {recovery ? <PasswordRecovery onDone={() => setRecovery(false)} toast={toast} />
        : user === undefined ? <div className="empty"><span>⏳</span>Chargement…</div>
        : user === null ? <Login toast={toast} allowSignup={false} allowEmail={true} emailOnly={true} />
        : denied ? <div className="pin"><Logo url={brand.logo} /><h1>Accès réservé</h1><p className="muted">Ce compte n'est pas administrateur.</p><button className="btn" onClick={() => sb.auth.signOut()}>Se déconnecter</button></div>
        : mode === "gestion" && user.role === "collaborator" ? <CollaboratorPortal user={user} />
        : mode === "gestion" && user.role === "agency" ? <AgencyPortal user={user} />
        : mode === "gestion" ? (!unlocked ? <PinGate user={user} title="NEXO Gestion" ok={() => setUnlocked(true)} logout={() => sb.auth.signOut()} /> : <Main mode="gestion" user={user} toast={toast} openClient={() => (window.location.href = "intent://#Intent;package=com.cyber.client;end")} />)
        : !unlocked ? <PinGate user={user} title="Nexo" ok={() => setUnlocked(true)} logout={() => sb.auth.signOut()} />
        : <Main mode={mode} user={user} toast={toast} openClient={() => (lock ? (window.location.href = "intent://#Intent;package=com.cyber.client;end") : setMode("client"))} />}
      {msg && <div className="toast" role="status" aria-live="polite"><span className="toast-icon" aria-hidden="true">{/créée|envoyé|enregistré|activé|réussi/i.test(msg) ? "✓" : "i"}</span><span className="toast-message">{msg}</span></div>}
      {offline && <div className="toast" role="status">Connexion réseau signalée indisponible par le navigateur. L’application reste accessible ; vérifiez Internet si une opération échoue.</div>}
    </div>
  );
}
