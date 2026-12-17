import React, { useEffect, useState } from "react";
import { sb } from "./supabase";

type Plan = { id: string; code: string; name: string; description: string | null; price_fcfa: number | null; duration_days: number | null; active: boolean; published: boolean; sort_order: number };
type Service = { id: string; name: string; unit_label: string };
type Entitlement = { plan_id: string; service_id: string; quota: number | null; max_units_per_action: number | null; enabled: boolean };
type Subscription = { id?: string; plan_id: string; status: string; price_paid_fcfa: number; starts_at: string | null; ends_at: string | null };

const money = (value: number | null) => value === null ? "Prix bientôt disponible" : value.toLocaleString("fr-FR") + " FCFA";
const muted: React.CSSProperties = { color: "#64748b", fontSize: 13 };

export default function FreemiumPlans({ userId, guest, onAuth, onBack }: { userId: string; guest: boolean; onAuth?: () => void; onBack: () => void }) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [entitlements, setEntitlements] = useState<Entitlement[]>([]);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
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
      if (failure) { setError("Impossible de charger les formules pour le moment. Réessayez plus tard."); setLoading(false); return; }
      setPlans((p.data || []) as Plan[]);
      setServices((s.data || []) as Service[]);
      setEntitlements((e.data || []) as Entitlement[]);
      if (!guest && userId) {
        const sub = await sb.from("cyber_subscriptions").select("plan_id,status,price_paid_fcfa,starts_at,ends_at").eq("client_id", userId).in("status", ["active", "suspended", "pending"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
        if (!live) return;
        if (!sub.error) setSubscription(sub.data as Subscription | null);
      }
      setLoading(false);
    })().catch(() => { if (live) { setError("Impossible de charger les formules pour le moment."); setLoading(false); } });
    return () => { live = false; };
  }, [userId, guest]);

  const planName = (id: string) => plans.find(p => p.id === id)?.name || "Formule";
  const choosePlan = async (plan: Plan) => {
    setSelectedPlan(plan.id);
    if (guest) {
      setNotice("Connectez-vous ou créez un compte pour demander cette formule.");
      onAuth?.();
      return;
    }
    if (subscription?.status === "active") {
      setNotice("Vous avez déjà un abonnement actif. Contactez CYBER pour le modifier.");
      return;
    }
    setRequesting(true);
    setNotice("");
    try {
      const { data, error } = await sb.rpc("request_cyber_subscription", { p_plan_id: plan.id });
      if (error) throw error;
      if (!data) throw new Error("La demande n’a pas pu être enregistrée.");
      setSubscription({ id: data, plan_id: plan.id, status: "pending", price_paid_fcfa: 0, starts_at: null, ends_at: null });
      setNotice("Votre demande d’abonnement est enregistrée. L’équipe CYBER vous communiquera les instructions Orange Money ou Moov Money. Aucun paiement n’a encore été effectué.");
    } catch (e: any) {
      setNotice(e?.message || "Impossible d’enregistrer votre demande. Réessayez.");
    } finally {
      setRequesting(false);
    }
  };

  return <div className="screen">
    <style>{`
      .cyber-plans { --cp-ink:#101a36; --cp-muted:#65708b; --cp-blue:#315cff; --cp-line:#e7eaf3; color:var(--cp-ink); padding-bottom:28px; }
      .cyber-plans .cp-hero { position:relative; overflow:hidden; border-radius:25px; padding:25px 21px 24px; margin:8px 0 20px; color:white; background:radial-gradient(circle at 90% 5%,rgba(107,139,255,.55),transparent 34%),linear-gradient(135deg,#101a36 0%,#1d3470 58%,#315cff 100%); box-shadow:0 15px 35px rgba(28,48,104,.2); }
      .cyber-plans .cp-kicker { display:inline-flex; align-items:center; gap:7px; padding:6px 10px; border:1px solid rgba(255,255,255,.25); border-radius:99px; background:rgba(255,255,255,.1); font-size:11px; font-weight:800; letter-spacing:1.3px; }
      .cyber-plans .cp-hero h1 { color:white; font-size:29px; line-height:1.12; margin:17px 0 9px; letter-spacing:-.8px; }
      .cyber-plans .cp-hero p { color:rgba(255,255,255,.8); font-size:14px; line-height:1.55; margin:0; max-width:330px; }
      .cyber-plans .cp-free-note { display:flex; gap:12px; align-items:flex-start; padding:14px 15px; margin:0 0 22px; border:1px solid #dbe8ff; border-radius:17px; background:#f3f7ff; color:#20335f; font-size:13px; line-height:1.5; }
      .cyber-plans .cp-free-icon { flex:0 0 31px; width:31px; height:31px; display:grid; place-items:center; border-radius:10px; background:#e1ebff; color:#315cff; font-size:17px; font-weight:900; }
      .cyber-plans .cp-section-title { font-size:18px; font-weight:850; letter-spacing:-.3px; margin:22px 2px 5px; }
      .cyber-plans .cp-section-sub { color:var(--cp-muted); font-size:13px; margin:0 2px 14px; }
      .cyber-plans .cp-card { position:relative; overflow:hidden; border:1px solid var(--cp-line); border-radius:23px; background:#fff; padding:20px 18px 18px; margin:0 0 16px; box-shadow:0 8px 24px rgba(25,39,76,.055); }
      .cyber-plans .cp-card-premium { border:1.5px solid #9c83ff; background:linear-gradient(150deg,#fff 0%,#fbf9ff 62%,#f1edff 100%); box-shadow:0 13px 30px rgba(100,70,190,.13); }
      .cyber-plans .cp-top { display:flex; justify-content:space-between; gap:10px; align-items:flex-start; }
      .cyber-plans .cp-plan-name { font-size:23px; font-weight:900; letter-spacing:-.6px; margin:0 0 5px; color:#111b39; }
      .cyber-plans .cp-desc { color:var(--cp-muted); font-size:13px; line-height:1.45; margin:0; }
      .cyber-plans .cp-tag { white-space:nowrap; border-radius:99px; padding:7px 10px; background:#eee9ff; color:#6242c8; font-size:10px; font-weight:900; letter-spacing:.5px; }
      .cyber-plans .cp-tag-basic { background:#eaf0ff; color:#3155c8; }
      .cyber-plans .cp-price-row { display:flex; align-items:baseline; flex-wrap:wrap; gap:6px; margin:19px 0 3px; }
      .cyber-plans .cp-price { font-size:28px; font-weight:950; letter-spacing:-1px; color:#101a36; }
      .cyber-plans .cp-period { color:var(--cp-muted); font-size:12px; }
      .cyber-plans .cp-divider { height:1px; background:var(--cp-line); margin:17px 0 14px; }
      .cyber-plans .cp-includes { font-size:12px; font-weight:850; letter-spacing:.5px; text-transform:uppercase; color:#46516d; margin:0 0 11px; }
      .cyber-plans .cp-services { list-style:none; padding:0; margin:0; display:grid; gap:10px; }
      .cyber-plans .cp-services li { display:flex; gap:9px; align-items:flex-start; color:#303b58; font-size:13px; line-height:1.4; }
      .cyber-plans .cp-check { flex:0 0 19px; width:19px; height:19px; display:grid; place-items:center; border-radius:50%; background:#e9f8f0; color:#168451; font-size:12px; font-weight:900; }
      .cyber-plans .cp-empty { color:var(--cp-muted); font-size:13px; }
      .cyber-plans .cp-choose { width:100%; border:0; border-radius:14px; padding:14px 16px; margin-top:19px; color:white; background:linear-gradient(100deg,#315cff,#4777ff); font-size:14px; font-weight:850; box-shadow:0 7px 16px rgba(49,92,255,.2); cursor:pointer; }
      .cyber-plans .cp-choose-premium { background:linear-gradient(100deg,#6544c8,#8b68ef); box-shadow:0 7px 16px rgba(112,75,205,.22); }
      .cyber-plans .cp-choose:disabled { opacity:.55; cursor:not-allowed; }
      .cyber-plans .cp-current { border:1px solid #bde8d1; background:#f1fbf5; border-radius:17px; padding:15px; margin-bottom:18px; }
      .cyber-plans .cp-notice { padding:13px 14px; border-radius:13px; background:#eef3ff; color:#243b76; font-size:13px; line-height:1.5; margin:12px 0; }
      .cyber-plans .cp-foot { color:var(--cp-muted); font-size:11px; line-height:1.5; text-align:center; margin:18px 8px 0; }

      /* Compact, app-native plan selector: benefits first, simple price comparison. */
      .cyber-plans .cp-hero { padding:17px 17px 18px; margin:4px 0 13px; border-radius:20px; box-shadow:0 9px 22px rgba(28,48,104,.15); }
      .cyber-plans .cp-kicker { font-size:9px; padding:5px 9px; }
      .cyber-plans .cp-hero h1 { font-size:23px; margin:11px 0 6px; }
      .cyber-plans .cp-hero p { font-size:12px; line-height:1.45; }
      .cyber-plans .cp-free-note { padding:10px 12px; margin-bottom:16px; border-radius:14px; font-size:11px; gap:9px; }
      .cyber-plans .cp-free-icon { flex-basis:27px; width:27px; height:27px; font-size:14px; }
      .cyber-plans .cp-section-title { font-size:17px; margin:17px 2px 3px; }
      .cyber-plans .cp-section-sub { font-size:11px; margin-bottom:10px; }
      .cyber-plans .cp-card { padding:15px 14px 13px; margin-bottom:11px; border-radius:18px; box-shadow:0 5px 16px rgba(25,39,76,.055); }
      .cyber-plans .cp-card-premium { border:1.5px solid #8c75e8; box-shadow:0 8px 20px rgba(100,70,190,.12); }
      .cyber-plans .cp-plan-name { font-size:20px; margin-bottom:3px; }
      .cyber-plans .cp-desc { font-size:11px; line-height:1.35; }
      .cyber-plans .cp-tag { padding:6px 8px; font-size:9px; }
      .cyber-plans .cp-price-row { margin:12px 0 2px; }
      .cyber-plans .cp-price { font-size:24px; }
      .cyber-plans .cp-period { font-size:11px; }
      .cyber-plans .cp-divider { margin:12px 0 10px; }
      .cyber-plans .cp-includes { font-size:10px; margin-bottom:8px; }
      .cyber-plans .cp-services { gap:7px; }
      .cyber-plans .cp-services li { font-size:11px; gap:7px; }
      .cyber-plans .cp-check { flex-basis:17px; width:17px; height:17px; font-size:10px; }
      .cyber-plans .cp-choose { padding:12px 14px; margin-top:13px; border-radius:12px; font-size:12px; }
      .cyber-plans .cp-foot { font-size:10px; }
    `}</style>
    <div className="cyber-plans">
      <button className="back" onClick={onBack}>‹ Retour</button>
      <div className="cp-hero">
        <span className="cp-kicker">✦ CYBER FORMULES ET ABONNEMENTS</span>
        <h1>Plus de possibilités.<br />Moins de limites.</h1>
        <p>Choisissez la formule qui accompagne votre rythme et profitez de davantage d'outils et de capacité.</p>
      </div>

      <div className="cp-free-note">
        <span className="cp-free-icon">✓</span>
        <div><strong>Accédez à CYBER sans abonnement</strong><br />Les outils marqués « SANS ABONNEMENT » restent accessibles sans formule payante, dans la limite des quotas propres à chaque outil. Une prestation comme un CV ou une lettre n’est gratuite que si un forfait actif la couvre et que son quota est disponible.</div>
      </div>

      {!guest && subscription && <div className="cp-current">
        <strong>{subscription.status === "pending" ? "Demande d’abonnement en attente" : "Votre abonnement · " + planName(subscription.plan_id)}</strong>
        <div style={{ marginTop: 5, fontSize: 13 }}>{subscription.status === "pending" ? "Demande reçue. Le paiement n’a pas encore été effectué." : money(subscription.price_paid_fcfa) + " · " + (subscription.status === "active" ? "Actif" : "Suspendu")}</div>
        {subscription.ends_at && <p style={{ ...muted, margin: "6px 0 0" }}>Valable jusqu'au {new Date(subscription.ends_at).toLocaleDateString("fr-FR")}</p>}
      </div>}

      <h2 className="cp-section-title">Choisissez votre formule</h2>
      <p className="cp-section-sub">Des avantages adaptés à vos besoins.</p>
      {loading ? <p>Chargement des formules…</p> : error ? <div className="notice">{error}</div> : plans.length === 0 ? <div className="notice">Les formules seront affichées ici dès que leurs tarifs, durées et quotas auront été configurés par CYBER.</div> : plans.map(plan => {
        const included = entitlements.filter(x => x.plan_id === plan.id && x.enabled);
        const isPremium = plan.code === "premium";
        const isConfigured = plan.price_fcfa !== null && plan.duration_days !== null;
        return <section key={plan.id} className={"cp-card" + (isPremium ? " cp-card-premium" : "")}>
          <div className="cp-top">
            <div><h3 className="cp-plan-name">{plan.name}</h3><p className="cp-desc">{plan.description || "Une formule CYBER conçue pour vos besoins numériques."}</p></div>
            <span className={"cp-tag" + (isPremium ? "" : " cp-tag-basic")}>{isPremium ? "✦ RECOMMANDÉ" : "ESSENTIEL"}</span>
          </div>
          <div className="cp-price-row"><span className="cp-price">{money(plan.price_fcfa)}</span>{plan.duration_days && <span className="cp-period">/ {plan.duration_days} jours</span>}</div>
          <div className="cp-divider" />
          <p className="cp-includes">Ce qui est inclus</p>
          {included.length === 0 ? <p className="cp-empty">Les avantages de cette formule seront précisés prochainement.</p> : <ul className="cp-services">{included.map(ent => {
            const service = services.find(x => x.id === ent.service_id);
            if (!service) return null;
            const quota = ent.quota === null ? "Sans limite définie" : ent.quota + " " + service.unit_label + (ent.quota > 1 ? "s" : "");
            return <li key={ent.service_id}><span className="cp-check">✓</span><span><strong>{service.name}</strong><br /><span style={muted}>{quota}{ent.max_units_per_action !== null ? " · max. " + ent.max_units_per_action + " par opération" : ""}</span></span></li>;
          })}</ul>}
          <button className={"cp-choose" + (isPremium ? " cp-choose-premium" : "")} disabled={!isConfigured || requesting || subscription?.status === "pending" || subscription?.status === "active"} onClick={() => void choosePlan(plan)}>{requesting && selectedPlan === plan.id ? "Enregistrement…" : subscription?.status === "pending" ? "Demande envoyée" : subscription?.status === "active" ? "Abonnement actif" : isConfigured ? "Demander " + plan.name : "Bientôt disponible"}</button>
          {!isConfigured && <p className="cp-foot">Le tarif et la durée seront bientôt publiés.</p>}
        </section>;
      })}
      {notice && <div className="cp-notice" role="status">{notice}</div>}
      <p className="cp-foot">L'accès sans abonnement reste disponible. Les avantages des formules payantes s'appliquent après confirmation et activation par l'équipe CYBER.</p>
    </div>
  </div>;
}
