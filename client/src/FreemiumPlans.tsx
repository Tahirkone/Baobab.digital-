import React, { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { sb } from "./supabase";

type Plan = { id: string; code: string; name: string; description: string | null; price_fcfa: number | null; duration_days: number | null; active: boolean; published: boolean; sort_order: number };
type Service = { id: string; name: string; unit_label: string };
type Entitlement = { plan_id: string; service_id: string; quota: number | null; max_units_per_action: number | null; enabled: boolean };
type Subscription = { id?: string; plan_id: string; status: string; price_paid_fcfa: number; starts_at: string | null; ends_at: string | null };
type QuotaStatus = { plan_code: string; service_name: string; used_units: number; quota: number | null; remaining_units: number; unlimited: boolean; period_end: string | null };

const money = (value: number | null) => value === null ? "—" : value.toLocaleString("fr-FR") + " FCFA";
const dateLabel = (value: string) => new Date(value).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

export default function FreemiumPlans({ userId, guest, onAuth, onBack }: { userId: string; guest: boolean; onAuth?: () => void; onBack: () => void }) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [entitlements, setEntitlements] = useState<Entitlement[]>([]);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [cvQuota, setCvQuota] = useState<QuotaStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedPlan, setSelectedPlan] = useState("");
  const [requesting, setRequesting] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let live = true;
    void (async () => {
      setLoading(true); setError("");
      const [p, s, e] = await Promise.all([
        sb.from("cyber_subscription_plans").select("id,code,name,description,price_fcfa,duration_days,active,published,sort_order").eq("active", true).eq("published", true).neq("code", "gratuit").order("sort_order"),
        sb.from("cyber_subscription_services").select("id,name,unit_label").eq("active", true).order("name"),
        sb.from("cyber_plan_entitlements").select("plan_id,service_id,quota,max_units_per_action,enabled")
      ]);
      if (!live) return;
      const failure = p.error || s.error || e.error;
      if (failure) { setError("Impossible de charger les formules. Réessayez plus tard."); setLoading(false); return; }
      setPlans((p.data || []) as Plan[]);
      setServices((s.data || []) as Service[]);
      setEntitlements((e.data || []) as Entitlement[]);
      if (!guest && userId) {
        const sub = await sb.from("cyber_subscriptions").select("plan_id,status,price_paid_fcfa,starts_at,ends_at").eq("client_id", userId).in("status", ["active", "suspended", "pending"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
        if (!live) return;
        if (!sub.error) {
          setSubscription(sub.data as Subscription | null);
          if (sub.data?.status === "active") {
            const quota = await sb.rpc("get_cyber_service_quota_status", { p_service_code: "nexo_catalog_5" });
            if (live && !quota.error && Array.isArray(quota.data) && quota.data[0]) setCvQuota(quota.data[0] as QuotaStatus);
          }
        }
      }
      setLoading(false);
    })().catch(() => { if (live) { setError("Impossible de charger les formules."); setLoading(false); } });
    return () => { live = false; };
  }, [userId, guest]);

  const planName = (id: string) => plans.find(p => p.id === id)?.name || "Formule NEXO";
  const choosePlan = async (plan: Plan) => {
    setSelectedPlan(plan.id);
    if (guest) { setNotice("Connectez-vous pour continuer."); onAuth?.(); return; }
    if (subscription?.status === "active") { setNotice("Un abonnement est déjà actif sur votre compte."); return; }
    setRequesting(true); setNotice("");
    try {
      const { data, error } = await sb.functions.invoke("create-sebpay-subscription-checkout", {
        body: { plan_id: plan.id }
      });
      if (error) throw error;
      if (data?.already_active || data?.already_paid) {
        setNotice("Votre paiement est déjà enregistré. Actualisez votre compte dans un instant.");
        return;
      }
      if (typeof data?.checkout_url !== "string" || !data.checkout_url.startsWith("https://")) {
        throw new Error(data?.error || "Impossible d’ouvrir le paiement SebPay. Réessayez.");
      }
      if (Capacitor.isNativePlatform()) {
        const { InAppBrowser, DefaultWebViewOptions } = await import("@capacitor/inappbrowser");
        let returnedToMerchant = false;
        let cancelledPayment = false;
        let closed = false;
        const refreshAfterReturn = async () => {
          // Le webhook SebPay peut arriver quelques secondes après la redirection.
          for (let attempt = 0; attempt < 4; attempt += 1) {
            const sub = await sb.from("cyber_subscriptions")
              .select("plan_id,status,price_paid_fcfa,starts_at,ends_at")
              .eq("client_id", userId)
              .in("status", ["active", "suspended", "pending"])
              .order("created_at", { ascending: false })
              .limit(1)
              .maybeSingle();
            if (!sub.error && sub.data) {
              setSubscription(sub.data as Subscription);
              if (sub.data.status === "active") {
                setNotice("Paiement confirmé. Votre formule est maintenant active dans NEXO.");
                return;
              }
            }
            if (attempt < 3) await new Promise(resolve => window.setTimeout(resolve, 2000));
          }
          setNotice("Retour dans NEXO effectué. La confirmation SebPay peut prendre quelques instants ; actualisez les formules dans un moment.");
        };
        let pageListener: { remove: () => Promise<void> } | null = null;
        let closeListener: { remove: () => Promise<void> } | null = null;
        const cleanup = () => {
          if (closed) return;
          closed = true;
          void pageListener?.remove();
          void closeListener?.remove();
          if (returnedToMerchant && cancelledPayment) {
            setNotice("Paiement annulé. Aucune formule n’a été activée. Vous pouvez reprendre le paiement depuis NEXO.");
          } else if (returnedToMerchant) {
            setNotice("Retour dans NEXO… vérification du paiement.");
            void refreshAfterReturn();
          }
        };
        pageListener = await InAppBrowser.addListener("browserPageNavigationCompleted", (event) => {
          try {
            const returnUrl = new URL(event.url || "");
            const result = returnUrl.searchParams.get("subscription_payment") || "";
            if (result === "return" || result === "cancel") {
              returnedToMerchant = true;
              cancelledPayment = result === "cancel";
              // Ferme la page web de retour SebPay : l'utilisateur retrouve NEXO,
              // sans rester sur le site marchand dans le navigateur intégré.
              void InAppBrowser.close();
            }
          } catch { /* navigation intermédiaire SebPay */ }
        });
        closeListener = await InAppBrowser.addListener("browserClosed", cleanup);
        try {
          await InAppBrowser.openInWebView({
            url: data.checkout_url,
            options: {
              ...DefaultWebViewOptions,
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
            },
          });
        } catch (browserError) {
          cleanup();
          throw browserError;
        }
      } else {
        window.location.assign(data.checkout_url);
      }
    } catch (e: any) {
      setNotice(e?.message || "Impossible de préparer le paiement SebPay.");
    } finally { setRequesting(false); }
  };

  return <div className="screen">
    <style>{`
      .cyber-plans{--ink:#14213d;--muted:#718096;--line:#e7edf5;--blue:#1764d8;color:var(--ink);padding:0 0 30px}
      .cyber-plans .cp-back{border:0;background:transparent;color:var(--blue);font-size:15px;font-weight:750;padding:8px 0 15px}
      .cyber-plans .cp-hero{position:relative;overflow:hidden;border-radius:22px;padding:23px 20px;margin:0 0 19px;color:#fff;background:linear-gradient(125deg,#10264d 0%,#174b9d 58%,#2878ef 100%);box-shadow:0 12px 27px rgba(24,75,150,.18)}
      .cyber-plans .cp-hero:after{content:"";position:absolute;width:170px;height:170px;border:1px solid rgba(255,255,255,.13);border-radius:50%;right:-65px;top:-75px;box-shadow:0 0 0 22px rgba(255,255,255,.035),0 0 0 46px rgba(255,255,255,.025)}
      .cyber-plans .cp-eyebrow{font-size:10px;font-weight:850;letter-spacing:1.6px;color:#cfe1ff}
      .cyber-plans .cp-hero h1{position:relative;z-index:1;color:#fff;font-size:27px;line-height:1.12;letter-spacing:-.7px;margin:12px 0 0}
      .cyber-plans .cp-section-head{display:flex;align-items:center;justify-content:space-between;margin:0 2px 12px}
      .cyber-plans .cp-section-head h2{font-size:19px;font-weight:850;letter-spacing:-.35px;margin:0}
      .cyber-plans .cp-card{position:relative;overflow:hidden;border:1px solid var(--line);border-radius:19px;background:#fff;padding:18px 16px;margin:0 0 13px;box-shadow:0 7px 20px rgba(24,42,77,.055)}
      .cyber-plans .cp-card-premium{border:1.5px solid #9a82ee;background:linear-gradient(150deg,#fff 0%,#fbfaff 70%,#f2efff 100%);box-shadow:0 10px 24px rgba(99,75,180,.11)}
      .cyber-plans .cp-card-top{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
      .cyber-plans .cp-name{font-size:21px;font-weight:900;letter-spacing:-.5px;margin:0;color:#172747}
      .cyber-plans .cp-tag{white-space:nowrap;padding:6px 9px;border-radius:99px;background:#edf4ff;color:#2459b6;font-size:9px;font-weight:900;letter-spacing:.55px}
      .cyber-plans .cp-card-premium .cp-tag{background:#eee9ff;color:#6947c8}
      .cyber-plans .cp-desc{font-size:12px;color:var(--muted);line-height:1.4;margin:5px 0 0}
      .cyber-plans .cp-price-line{display:flex;align-items:baseline;gap:6px;flex-wrap:wrap;margin:16px 0 3px}
      .cyber-plans .cp-price{font-size:27px;font-weight:950;letter-spacing:-.8px;color:#132344}
      .cyber-plans .cp-period{font-size:11px;color:var(--muted)}
      .cyber-plans .cp-rule{height:1px;background:var(--line);margin:14px 0 12px}
      .cyber-plans .cp-benefits-title{font-size:10px;font-weight:850;letter-spacing:.65px;text-transform:uppercase;color:#596780;margin:0 0 10px}
      .cyber-plans .cp-benefits{list-style:none;padding:0;margin:0;display:grid;gap:9px}
      .cyber-plans .cp-benefits li{display:flex;align-items:flex-start;gap:9px;font-size:12px;line-height:1.4;color:#34425d}
      .cyber-plans .cp-tick{flex:0 0 18px;width:18px;height:18px;display:grid;place-items:center;border-radius:50%;background:#e9f8f0;color:#168451;font-size:11px;font-weight:900}
      .cyber-plans .cp-muted{font-size:11px;color:var(--muted)}
      .cyber-plans .cp-action{width:100%;border:0;border-radius:12px;padding:13px 14px;margin-top:16px;background:linear-gradient(100deg,#1764d8,#3182ed);color:#fff;font-size:13px;font-weight:850;box-shadow:0 6px 14px rgba(23,100,216,.2)}
      .cyber-plans .cp-card-premium .cp-action{background:linear-gradient(100deg,#6546c7,#9271ed);box-shadow:0 6px 14px rgba(105,73,200,.2)}
      .cyber-plans .cp-action:disabled{opacity:.55}
      .cyber-plans .cp-state{display:flex;gap:11px;align-items:center;border:1px solid #cfe9db;background:#f2fbf6;border-radius:15px;padding:13px 14px;margin:0 0 16px}
      .cyber-plans .cp-state-icon{width:34px;height:34px;flex:0 0 34px;border-radius:11px;background:#ddf5e7;color:#168451;display:grid;place-items:center;font-size:17px;font-weight:900}
      .cyber-plans .cp-state strong{display:block;font-size:13px}
      .cyber-plans .cp-state small{display:block;color:#64748b;font-size:11px;margin-top:3px}
      .cyber-plans .cp-notice{padding:12px 13px;border-radius:12px;background:#edf4ff;color:#244a86;font-size:12px;line-height:1.45;margin:12px 0}
      .cyber-plans .cp-empty{border:1px dashed #cbd6e5;border-radius:16px;background:#fff;padding:20px 16px;text-align:center;color:var(--muted);font-size:13px}
      .cyber-plans .cp-empty strong{display:block;color:#263957;font-size:14px;margin-bottom:5px}
      .cyber-plans .cp-error{border-radius:12px;padding:12px;background:#fff1f1;color:#a83232;font-size:12px}
    `}</style>
    <div className="cyber-plans">
      <button className="cp-back" onClick={onBack}>‹ Retour</button>
      <header className="cp-hero">
        <div className="cp-eyebrow">NEXO · ABONNEMENTS</div>
        <h1>Choisissez votre<br/>formule.</h1>
      </header>

      {!guest && subscription && <div className="cp-state">
        <span className="cp-state-icon">{subscription.status === "pending" ? "…" : "✓"}</span>
        <div>
          <strong>{subscription.status === "pending" ? "Demande en attente" : planName(subscription.plan_id)}</strong>
          <small>{subscription.status === "pending" ? "Finalisez le paiement SebPay pour activer votre formule automatiquement" : "Actif · " + money(subscription.price_paid_fcfa)}</small>
          {subscription.ends_at && <small>Renouvellement à effectuer avant le {dateLabel(subscription.ends_at)}</small>}
          {cvQuota && <small style={{display:"block",marginTop:8,padding:"8px 10px",borderRadius:9,background:"#e7f6ed",color:"#176b43",fontWeight:800}}>
            CV utilisés : {cvQuota.used_units}{cvQuota.unlimited ? " · Illimité" : " / " + cvQuota.quota + " · Restants : " + cvQuota.remaining_units}
          </small>}
        </div>
      </div>}

      <div className="cp-section-head"><h2>Nos formules</h2></div>
      {loading ? <p className="cp-muted">Chargement…</p> : error ? <div className="cp-error">{error}</div> : plans.length === 0 ? <div className="cp-empty"><strong>Aucune formule disponible</strong>Les abonnements seront affichés ici dès leur activation.</div> : plans.map(plan => {
        const included = entitlements.filter(x => x.plan_id === plan.id && x.enabled);
        const premium = plan.code.toLowerCase().includes("premium") || plan.name.toLowerCase().includes("premium");
        const planLabel = premium ? "PREMIUM" : plan.code.toLowerCase() === "basic" || plan.code.toLowerCase().includes("basic") ? "BASIC" : "FORMULE";
        const configured = plan.price_fcfa !== null && plan.duration_days !== null;
        return <section key={plan.id} className={"cp-card" + (premium ? " cp-card-premium" : "")}>
          <div className="cp-card-top">
            <div><h3 className="cp-name">{plan.name}</h3>{plan.description && <p className="cp-desc">{plan.description}</p>}</div>
            <span className="cp-tag">{planLabel}</span>
          </div>
          <div className="cp-price-line"><span className="cp-price">{money(plan.price_fcfa)}</span>{plan.duration_days && <span className="cp-period">/ {plan.duration_days} jours</span>}</div>
          <div className="cp-rule"/>
          <p className="cp-benefits-title">Avantages inclus</p>
          {included.length ? <ul className="cp-benefits">{included.map(ent => {
            const service = services.find(x => x.id === ent.service_id);
            if (!service) return null;
            const quota = ent.quota === null ? "Illimité" : ent.quota + " " + service.unit_label + (ent.quota > 1 ? "s" : "");
            return <li key={ent.service_id}><span className="cp-tick">✓</span><span><strong>{service.name}</strong><br/><span className="cp-muted">{quota}</span></span></li>;
          })}</ul> : <p className="cp-muted">Avantages en cours de configuration.</p>}
          <button className="cp-action" disabled={!configured || requesting || subscription?.status === "active"} onClick={() => void choosePlan(plan)}>
            {requesting && selectedPlan === plan.id ? "Préparation du paiement…" : subscription?.status === "active" ? "Abonnement actif" : subscription?.status === "pending" ? "Reprendre le paiement" : configured ? "S’abonner et payer" : "Indisponible"}
          </button>
        </section>;
      })}
      {notice && <div className="cp-notice" role="status">{notice}</div>}
    </div>
  </div>;
}
