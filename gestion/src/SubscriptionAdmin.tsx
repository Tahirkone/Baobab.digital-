import React, { useEffect, useState } from "react";
import { sb } from "./supabase";

type Plan = {
  id: string; code: string; name: string; description: string | null;
  price_fcfa: number | null; duration_days: number | null; active: boolean; published: boolean; sort_order: number;
};
type Subscription = {
  id: string; client_id: string; plan_id: string; status: string; price_paid_fcfa: number;
  starts_at: string | null; ends_at: string | null; payment_method: string | null;
  payment_reference: string | null; admin_note: string | null; created_at: string;
};
type Client = { id: string; name: string; phone: string };
type PaymentForm = { method: string; reference: string };
type Service = { id: string; code: string; name: string; unit_label: string; active: boolean };
type Entitlement = { id: string; plan_id: string; service_id: string; quota: number | null; max_units_per_action: number | null; enabled: boolean };
type EntitlementForm = { quota: string; max: string; enabled: boolean };
type PlanEdit = { name: string; description: string; price: string; days: string; active: boolean; published: boolean };
const entitlementKey = (planId: string, serviceId: string) => planId + ":" + serviceId;

const money = (value: number) => value.toLocaleString("fr-FR") + " FCFA";
const methodLabel: Record<string,string> = { orange_money: "Orange Money", moov_money: "Moov Money", cash: "Espèces" };

export default function SubscriptionAdmin({ clients, toast, back }: {
  clients: Client[]; toast: (message: string) => void; back: () => void;
}) {
  const [plans,setPlans] = useState<Plan[]>([]);
  const [requests,setRequests] = useState<Subscription[]>([]);
  const [forms,setForms] = useState<Record<string,PaymentForm>>({});
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState("");
  const [editing,setEditing] = useState<Record<string,PlanEdit>>({});
  const [services,setServices] = useState<Service[]>([]);
  const [entitlementForms,setEntitlementForms] = useState<Record<string,EntitlementForm>>({});
  const [newPlan,setNewPlan] = useState({name:"",description:"",price:"",days:""});
  const [newService,setNewService] = useState({name:"",unit:"unités"});

  const refresh = async () => {
    setLoading(true);
    try {
      const [p,s,sv,ent] = await Promise.all([
        sb.from("cyber_subscription_plans").select("id,code,name,description,price_fcfa,duration_days,active,published").order("sort_order"),
        sb.from("cyber_subscriptions").select("id,client_id,plan_id,status,price_paid_fcfa,starts_at,ends_at,payment_method,payment_reference,admin_note,created_at").order("created_at",{ascending:false}).limit(150),
        sb.from("cyber_subscription_services").select("id,code,name,unit_label,active").order("name"),
        sb.from("cyber_plan_entitlements").select("id,plan_id,service_id,quota,max_units_per_action,enabled")
      ]);
      if (p.error || s.error || sv.error || ent.error) throw p.error || s.error || sv.error || ent.error;
      const planRows = (p.data || []) as Plan[];
      const serviceRows = (sv.data || []) as Service[];
      const entitlementRows = (ent.data || []) as Entitlement[];
      setPlans(planRows);
      setServices(serviceRows.filter(x => x.active));
      setRequests((s.data || []) as Subscription[]);
      setEditing(Object.fromEntries(planRows.map(x=>[x.id,{name:x.name,description:x.description || "",price:x.price_fcfa===null?"":String(x.price_fcfa),days:x.duration_days===null?"":String(x.duration_days),active:x.active,published:x.published}])));
      const byKey: Record<string,EntitlementForm> = {};
      entitlementRows.forEach(x=>{byKey[entitlementKey(x.plan_id,x.service_id)]={quota:x.quota===null?"":String(x.quota),max:x.max_units_per_action===null?"":String(x.max_units_per_action),enabled:x.enabled};});
      setEntitlementForms(byKey);
    } catch(e:any) { toast(e?.message || "Impossible de charger les abonnements."); }
    finally { setLoading(false); }
  };
  useEffect(()=>{void refresh();},[]);

  const createPlan = async () => {
    const name=newPlan.name.trim(), price=Number(newPlan.price), days=Number(newPlan.days);
    if(name.length<2 || name.length>60){toast("Le nom doit contenir entre 2 et 60 caractères.");return;}
    if(!Number.isInteger(price)||price<=0){toast("Saisissez un prix positif en FCFA.");return;}
    if(!Number.isInteger(days)||days<1||days>3660){toast("La durée doit être comprise entre 1 et 3660 jours.");return;}
    const base=name.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_+|_+$/g,"").slice(0,30);
    const code=(base||"formule")+"_"+Date.now().toString(36);
    setBusy("create-plan");
    try{
      const {error}=await sb.from("cyber_subscription_plans").insert({code,name,description:newPlan.description.trim()||null,price_fcfa:price,duration_days:days,active:true,published:false,sort_order:Math.max(0,...plans.map(p=>p.sort_order||0))+1});
      if(error) throw error;
      setNewPlan({name:"",description:"",price:"",days:""});
      toast("Formule créée. Ajoutez ses services et quotas, puis publiez-la.");
      await refresh();
    }catch(e:any){toast(e?.message||"Impossible de créer cette formule.");}
    finally{setBusy("");}
  };

  const savePlan = async (plan:Plan) => {
    const value = editing[plan.id];
    if (!value) return;
    const price = value.price.trim()==="" ? null : Number(value.price);
    const days = value.days.trim()==="" ? null : Number(value.days);
    if (price !== null && (!Number.isInteger(price) || price < 0)) { toast("Le prix doit être un nombre entier positif."); return; }
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > 3660)) { toast("La durée doit être comprise entre 1 et 3660 jours."); return; }
    if (value.published && (!value.active || price === null || price <= 0 || days === null)) { toast("Pour publier une formule, activez-la et renseignez son prix et sa durée."); return; }
    if (value.name.trim().length < 2 || value.name.trim().length > 60) { toast("Le nom doit contenir entre 2 et 60 caractères."); return; }
    if (value.description.length > 180) { toast("La description ne doit pas dépasser 180 caractères."); return; }
    if (value.published) {
      const { data: savedEntitlements, error: entitlementError } = await sb.from("cyber_plan_entitlements").select("id").eq("plan_id", plan.id).eq("enabled", true).limit(1);
      if (entitlementError) { toast(entitlementError.message || "Impossible de vérifier les services inclus."); return; }
      if (!savedEntitlements?.length) { toast("Enregistrez au moins un service inclus avant de publier cette formule."); return; }
    }
    setBusy("plan:"+plan.id);
    try {
      const {error} = await sb.from("cyber_subscription_plans").update({
        name:value.name.trim(),description:value.description.trim()||null,price_fcfa:price,duration_days:days,active:value.active,published:value.published,updated_at:new Date().toISOString()
      }).eq("id",plan.id);
      if(error) throw error;
      toast("Formule enregistrée.");
      await refresh();
    } catch(e:any) { toast(e?.message || "Impossible d’enregistrer la formule."); }
    finally { setBusy(""); }
  };

  const addService = async () => {
    const name = newService.name.trim();
    if (name.length < 2 || name.length > 70) { toast("Saisissez un nom de service (2 à 70 caractères)."); return; }
    const base = name.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_+|_+$/g,"").slice(0,32);
    setBusy("add-service");
    try { const { error } = await sb.from("cyber_subscription_services").insert({ code:(base||"service")+"_"+Date.now().toString(36), name, unit_label:newService.unit.trim()||"unités", active:true }); if(error) throw error; setNewService({name:"",unit:"unités"}); toast("Service ajouté."); await refresh(); }
    catch(e:any) { toast(e?.message || "Impossible d’ajouter ce service."); } finally { setBusy(""); }
  };
  const removeService = async (service:Service) => {
    if (!window.confirm("Retirer « "+service.name+" » de la liste ? Les anciens historiques seront conservés.")) return;
    setBusy("remove-service:"+service.id);
    try { const {error}=await sb.from("cyber_subscription_services").update({active:false}).eq("id",service.id); if(error) throw error; toast("Service retiré."); await refresh(); }
    catch(e:any) { toast(e?.message || "Impossible de retirer ce service."); } finally { setBusy(""); }
  };

  const saveEntitlement = async (plan:Plan, service:Service) => {
    const key=entitlementKey(plan.id,service.id);
    const value=entitlementForms[key] || {quota:"",max:"",enabled:false};
    const quota=value.quota.trim()===""?null:Number(value.quota);
    const max=value.max.trim()===""?null:Number(value.max);
    if(quota!==null && (!Number.isInteger(quota)||quota<0)) { toast("Le quota doit être un entier positif ou vide."); return; }
    if(max!==null && (!Number.isInteger(max)||max<1)) { toast("La limite par action doit être un entier supérieur à zéro ou vide."); return; }
    setBusy("ent:"+key);
    try {
      const {error}=await sb.from("cyber_plan_entitlements").upsert({
        plan_id:plan.id,service_id:service.id,quota,max_units_per_action:max,enabled:value.enabled
      },{onConflict:"plan_id,service_id"});
      if(error) throw error;
      toast("Droit du service enregistré.");
      await refresh();
    } catch(e:any) { toast(e?.message || "Impossible d’enregistrer ce quota."); }
    finally { setBusy(""); }
  };

  const savePlanServices = async (plan:Plan) => {
    let payload: {plan_id:string;service_id:string;quota:number|null;max_units_per_action:number|null;enabled:boolean}[];
    try { payload = services.map(service => {
      const key=entitlementKey(plan.id,service.id);
      const value=entitlementForms[key] || {quota:"",max:"",enabled:false};
      const quota=value.quota.trim()===""?null:Number(value.quota);
      const max=value.max.trim()===""?null:Number(value.max);
      if(quota!==null && (!Number.isInteger(quota)||quota<0)) throw new Error("Le quota doit être un entier positif ou vide pour illimité.");
      if(max!==null && (!Number.isInteger(max)||max<1)) throw new Error("La limite par action doit être un entier supérieur à zéro ou vide.");
      return {plan_id:plan.id,service_id:service.id,quota,max_units_per_action:max,enabled:value.enabled};
    }); } catch(e:any) { toast(e?.message || "Vérifiez les quantités saisies."); return; }
    setBusy("services:"+plan.id);
    try {
      if(payload.length){
        const {error}=await sb.from("cyber_plan_entitlements").upsert(payload,{onConflict:"plan_id,service_id"});
        if(error) throw error;
      }
      toast("Les services de la formule ont été enregistrés.");
      await refresh();
    } catch(e:any) { toast(e?.message || "Impossible d’enregistrer les services."); }
    finally { setBusy(""); }
  };

  const activate = async (request:Subscription) => {
    const form = forms[request.id] || {method:"orange_money",reference:""};
    const plan = plans.find(p=>p.id===request.plan_id);
    if(!plan || !plan.price_fcfa || !plan.duration_days) { toast("Cette formule n’a pas de prix ou de durée configuré."); return; }
    if(!form.reference.trim()) { toast("Saisissez la référence de paiement vérifiée."); return; }
    const starts = new Date();
    const ends = new Date(starts.getTime()+plan.duration_days*24*60*60*1000);
    setBusy(request.id);
    try {
      const {error} = await sb.from("cyber_subscriptions").update({
        status:"active",price_paid_fcfa:plan.price_fcfa,starts_at:starts.toISOString(),ends_at:ends.toISOString(),
        payment_method:form.method,payment_reference:form.reference.trim(),updated_at:starts.toISOString()
      }).eq("id",request.id).eq("status","pending");
      if(error) throw error;
      toast("Abonnement activé après confirmation du paiement.");
      await refresh();
    } catch(e:any) { toast(e?.message || "Impossible d’activer cet abonnement."); }
    finally { setBusy(""); }
  };

  const cancel = async (request:Subscription) => {
    if(!window.confirm("Refuser cette demande d’abonnement ?")) return;
    setBusy(request.id);
    try {
      const {error} = await sb.from("cyber_subscriptions").update({status:"cancelled",admin_note:"Demande refusée par NEXO",updated_at:new Date().toISOString()}).eq("id",request.id).eq("status","pending");
      if(error) throw error;
      toast("Demande refusée.");
      await refresh();
    } catch(e:any) { toast(e?.message || "Impossible de refuser la demande."); }
    finally { setBusy(""); }
  };

  const clientLabel=(id:string)=>clients.find(c=>c.id===id)?.name || "Client";
  const pending=requests.filter(x=>x.status==="pending");
  return <div className="screen subscription-admin">
    <style>{`
      .subscription-admin{--sub-ink:#172b4d;--sub-muted:#718096;--sub-line:#e4ebf4;color:var(--sub-ink)}
      .subscription-admin .sub-hero{padding:18px;border-radius:20px;background:linear-gradient(120deg,#102b55,#1764c0);color:#fff;margin:10px 0 16px}
      .subscription-admin .sub-hero h1{margin:7px 0 4px;color:#fff;font-size:24px}
      .subscription-admin .sub-hero p{margin:0;color:#dceaff;font-size:12px;line-height:1.5}
      .subscription-admin .sub-card{border:1px solid var(--sub-line);border-radius:17px;background:#fff;padding:15px;margin:12px 0;box-shadow:0 5px 18px rgba(28,54,91,.045)}
      .subscription-admin .sub-card h2{font-size:16px;margin:0 0 6px}
      .subscription-admin .sub-muted{font-size:12px;color:var(--sub-muted);line-height:1.45}
      .subscription-admin .sub-grid{display:grid;grid-template-columns:1fr 1fr;gap:9px}
      .subscription-admin .sub-field{display:grid;gap:5px;margin:10px 0}
      .subscription-admin .sub-field span{font-size:12px;font-weight:750;color:#465873}
      .subscription-admin .sub-field input,.subscription-admin .sub-field select{width:100%;min-width:0;padding:11px 12px;border:1px solid #dce5f0;border-radius:11px;background:#fff;color:#172b4d;font:inherit;font-size:14px}
      .subscription-admin .sub-primary{border:0;border-radius:11px;padding:11px 15px;background:#1764c0;color:#fff;font-weight:800}
      .subscription-admin .sub-secondary{border:1px solid #dce5f0;border-radius:10px;padding:8px 11px;background:#f7f9fc;color:#34506f;font-weight:750}
      .subscription-admin .sub-service-row{display:grid;grid-template-columns:minmax(0,1fr) 112px;gap:9px;align-items:center;padding:10px 0;border-top:1px solid #edf1f6}
      .subscription-admin .sub-service-name{display:flex;align-items:center;gap:9px;min-width:0;font-size:13px;font-weight:750}
      .subscription-admin .sub-service-name input{width:18px;height:18px;accent-color:#1764c0;flex:0 0 auto}
      .subscription-admin .sub-quota{width:100%;min-width:0;padding:10px;border:1px solid #dce5f0;border-radius:10px;font-size:13px}
      .subscription-admin details>summary{cursor:pointer;list-style:none}
      .subscription-admin details>summary::-webkit-details-marker{display:none}
      .subscription-admin .sub-summary{display:flex;align-items:center;justify-content:space-between;gap:10px}
      .subscription-admin .sub-pill{font-size:10px;font-weight:850;padding:5px 8px;border-radius:99px;background:#edf4ff;color:#2459a6}
      .subscription-admin .sub-notice{margin:10px 0;padding:10px 12px;border-radius:11px;background:#f1f6ff;color:#46617f;font-size:11px;line-height:1.5}
      @media(max-width:420px){.subscription-admin .sub-grid{grid-template-columns:1fr 1fr}.subscription-admin .sub-service-row{grid-template-columns:minmax(0,1fr) 96px}}
    `}</style>
    <button className="back" onClick={back}>‹ Retour</button>
    <div className="sub-hero">
      <div style={{fontSize:10,fontWeight:900,letterSpacing:1.4,color:"#d4e6ff"}}>ESPACE ADMINISTRATEUR · NEXO</div>
      <h1>Abonnements</h1>
      <p>Créez vos formules et choisissez simplement les services et les quantités incluses.</p>
    </div>

    {loading ? <p className="sub-muted">Chargement des abonnements…</p> : <>
      <details className="sub-card">
        <summary className="sub-summary"><div><h2>＋ Créer une formule</h2><div className="sub-muted">Nom, prix et durée de l’offre.</div></div><span className="sub-pill">NOUVEAU</span></summary>
        <div style={{marginTop:12}}>
          <label className="sub-field"><span>Nom de la formule</span><input value={newPlan.name} maxLength={60} onChange={e=>setNewPlan(v=>({...v,name:e.target.value}))} placeholder="Ex. Étudiant Plus"/></label>
          <label className="sub-field"><span>Description (facultatif)</span><input value={newPlan.description} maxLength={180} onChange={e=>setNewPlan(v=>({...v,description:e.target.value}))} placeholder="Les avantages de cette formule"/></label>
          <div className="sub-grid">
            <label className="sub-field"><span>Prix en FCFA</span><input inputMode="numeric" value={newPlan.price} onChange={e=>setNewPlan(v=>({...v,price:e.target.value}))} placeholder="Ex. 2 500"/></label>
            <label className="sub-field"><span>Durée en jours</span><input inputMode="numeric" value={newPlan.days} onChange={e=>setNewPlan(v=>({...v,days:e.target.value}))} placeholder="Ex. 30"/></label>
          </div>
          <button className="sub-primary" disabled={busy==="create-plan"} onClick={()=>void createPlan()}>{busy==="create-plan"?"Création…":"Créer la formule"}</button>
        </div>
      </details>

      <details className="sub-card">
        <summary className="sub-summary"><div><h2>＋ Ajouter un service</h2><div className="sub-muted">Ex. CV, lettre de motivation, exposé, conversation…</div></div><span className="sub-pill">{services.length} services</span></summary>
        <div style={{marginTop:12}}>
          <label className="sub-field"><span>Nom du service</span><input value={newService.name} onChange={e=>setNewService(v=>({...v,name:e.target.value}))} placeholder="Ex. Exposé"/></label>
          <div className="sub-grid">
            <label className="sub-field"><span>Unité</span><input value={newService.unit} onChange={e=>setNewService(v=>({...v,unit:e.target.value}))} placeholder="CV, lettre, exposé…"/></label>
            <div style={{display:"flex",alignItems:"end",paddingBottom:10}}><button className="sub-primary" style={{width:"100%"}} disabled={busy==="add-service"} onClick={()=>void addService()}>{busy==="add-service"?"Ajout…":"Ajouter"}</button></div>
          </div>
          <div className="sub-notice">Un service retiré est simplement désactivé : l’historique des anciens abonnements reste conservé.</div>
          {services.map(service=><div className="sub-service-row" key={service.id}><div><b style={{fontSize:13}}>{service.name}</b><div className="sub-muted">{service.unit_label}</div></div><button className="sub-secondary" disabled={busy==="remove-service:"+service.id} onClick={()=>void removeService(service)}>Retirer</button></div>)}
        </div>
      </details>

      <section style={{marginTop:18}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:8}}><h2 style={{margin:0,fontSize:18}}>Mes formules</h2><span className="sub-muted">{plans.filter(p=>p.code!=="gratuit").length} formule(s)</span></div>
        {plans.filter(p=>p.code!=="gratuit").map(plan=>{
          const value=editing[plan.id];
          if(!value)return null;
          const enabledCount=services.filter(service=>entitlementForms[entitlementKey(plan.id,service.id)]?.enabled).length;
          return <details className="sub-card" key={plan.id}>
            <summary className="sub-summary">
              <div style={{minWidth:0}}><b style={{display:"block",fontSize:15}}>{plan.name}</b><span className="sub-muted">{money(plan.price_fcfa||0)} · {plan.duration_days||"Durée non définie"} jours</span></div>
              <span className="sub-pill">{enabledCount} service(s)</span>
            </summary>
            <div style={{marginTop:14}}>
              <label className="sub-field"><span>Nom de la formule</span><input value={value.name} maxLength={60} onChange={e=>setEditing(v=>({...v,[plan.id]:{...v[plan.id],name:e.target.value}}))}/></label>
              <label className="sub-field"><span>Description</span><input value={value.description} maxLength={180} onChange={e=>setEditing(v=>({...v,[plan.id]:{...v[plan.id],description:e.target.value}}))}/></label>
              <div className="sub-grid">
                <label className="sub-field"><span>Prix (FCFA)</span><input inputMode="numeric" value={value.price} onChange={e=>setEditing(v=>({...v,[plan.id]:{...v[plan.id],price:e.target.value}}))}/></label>
                <label className="sub-field"><span>Durée (jours)</span><input inputMode="numeric" value={value.days} onChange={e=>setEditing(v=>({...v,[plan.id]:{...v[plan.id],days:e.target.value}}))}/></label>
              </div>
              <div style={{display:"flex",gap:14,flexWrap:"wrap",fontSize:12,margin:"8px 0 14px"}}>
                <label style={{display:"flex",alignItems:"center",gap:7}}><input type="checkbox" checked={value.active} onChange={e=>setEditing(v=>({...v,[plan.id]:{...v[plan.id],active:e.target.checked}}))}/> Formule active</label>
                <label style={{display:"flex",alignItems:"center",gap:7}}><input type="checkbox" checked={value.published} onChange={e=>setEditing(v=>({...v,[plan.id]:{...v[plan.id],published:e.target.checked}}))}/> Visible aux clients</label>
              </div>
              <button className="sub-secondary" style={{width:"100%",marginBottom:15}} disabled={busy==="plan:"+plan.id} onClick={()=>void savePlan(plan)}>{busy==="plan:"+plan.id?"Enregistrement…":"Enregistrer les informations"}</button>

              <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,marginBottom:8}}><b style={{fontSize:14}}>Services inclus</b><span className="sub-muted">Cochez pour ajouter</span></div>
              {services.length===0 ? <p className="sub-muted">Ajoutez d’abord vos services dans « Ajouter un service ».</p> : services.map(service=>{
                const key=entitlementKey(plan.id,service.id);
                const item=entitlementForms[key]||{quota:"",max:"",enabled:false};
                return <div className="sub-service-row" key={key}>
                  <label className="sub-service-name"><input type="checkbox" checked={item.enabled} onChange={e=>setEntitlementForms(v=>({...v,[key]:{...item,enabled:e.target.checked}}))}/><span>{service.name}<small style={{display:"block",fontWeight:400,color:"#718096",marginTop:2}}>{service.unit_label}</small></span></label>
                  <input className="sub-quota" aria-label={"Quantité de "+service.name} inputMode="numeric" disabled={!item.enabled} value={item.quota} onChange={e=>setEntitlementForms(v=>({...v,[key]:{...item,quota:e.target.value}}))} placeholder="Illimité"/>
                </div>;
              })}
              <div className="sub-notice">Exemples : 100 CV, 130 lettres, 40 exposés. Laissez la quantité vide pour afficher « Illimité ».</div>
              <button className="sub-primary" style={{width:"100%"}} disabled={busy==="services:"+plan.id} onClick={()=>void savePlanServices(plan)}>{busy==="services:"+plan.id?"Enregistrement…":"Enregistrer les services de cette formule"}</button>
            </div>
          </details>;
        })}
      </section>

      <section className="sub-card">
        <h2>Demandes à traiter <span className="sub-pill">{pending.length}</span></h2>
        <p className="sub-muted">Vérifiez le paiement avant d’activer un abonnement.</p>
        {pending.length===0 ? <p className="sub-muted">Aucune demande en attente.</p> : pending.map(request=>{
          const form=forms[request.id]||{method:"orange_money",reference:""};
          const plan=plans.find(p=>p.id===request.plan_id);
          return <article key={request.id} style={{padding:"12px 0",borderTop:"1px solid #edf1f6"}}>
            <b style={{fontSize:13}}>{clientLabel(request.client_id)} · {plan?.name||"Formule"}</b>
            <div className="sub-muted" style={{margin:"4px 0 8px"}}>{money(plan?.price_fcfa||0)} · {plan?.duration_days||"—"} jours · {new Date(request.created_at).toLocaleDateString("fr-FR")}</div>
            <div className="sub-muted">Téléphone : {clients.find(c=>c.id===request.client_id)?.phone||"Non renseigné"}</div>
            <label className="sub-field"><span>Moyen de paiement vérifié</span><select value={form.method} onChange={e=>setForms(v=>({...v,[request.id]:{...form,method:e.target.value}}))}><option value="orange_money">Orange Money</option><option value="moov_money">Moov Money</option><option value="cash">Espèces</option></select></label>
            <label className="sub-field"><span>Référence de paiement vérifiée</span><input value={form.reference} onChange={e=>setForms(v=>({...v,[request.id]:{...form,reference:e.target.value}}))} placeholder="Référence de transaction" maxLength={120}/></label>
            <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="sub-primary" disabled={busy===request.id} onClick={()=>void activate(request)}>{busy===request.id?"Traitement…":"Confirmer et activer"}</button><button className="sub-secondary" disabled={busy===request.id} onClick={()=>void cancel(request)}>Refuser</button></div>
          </article>;
        })}
      </section>

      <details className="sub-card">
        <summary className="sub-summary"><div><h2>Historique des abonnements</h2><div className="sub-muted">Demandes déjà traitées.</div></div><span className="sub-pill">{requests.filter(x=>x.status!=="pending").length}</span></summary>
        <div style={{marginTop:10}}>
          {requests.filter(x=>x.status!=="pending").length===0 ? <p className="sub-muted">Aucun abonnement traité.</p> : requests.filter(x=>x.status!=="pending").map(item=><div className="sub-service-row" key={item.id}><div><b style={{fontSize:13}}>{clientLabel(item.client_id)} · {plans.find(p=>p.id===item.plan_id)?.name||"Formule"}</b><div className="sub-muted">{item.status==="active"?"Actif":item.status==="cancelled"?"Refusé":item.status} · {item.payment_method?methodLabel[item.payment_method]||item.payment_method:"Paiement non renseigné"}</div></div><b style={{fontSize:12,whiteSpace:"nowrap"}}>{money(item.price_paid_fcfa)}</b></div>)}
        </div>
      </details>
    </>}
  </div>;
}
