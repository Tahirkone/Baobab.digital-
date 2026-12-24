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
const isUnlimitedQuota = (value: string) => ["illimite","illimité","infinite","∞"].includes(value.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,""));
const quotaToDatabase = (value: string): number | null => value.trim()==="" || isUnlimitedQuota(value) ? null : Number(value);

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
  const [draftBenefits,setDraftBenefits] = useState<Record<string,{enabled:boolean;quota:string}>>({});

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

  const createAndPublishPlan = async () => {
    const name=newPlan.name.trim(), price=Number(newPlan.price), days=Number(newPlan.days);
    const selected=services.filter(service=>draftBenefits[service.id]?.enabled);
    if(name.length<2){toast("Donnez un nom à la formule.");return;}
    if(!Number.isInteger(price)||price<=0){toast("Indiquez un prix supérieur à zéro.");return;}
    if(!Number.isInteger(days)||days<1||days>3660){toast("Indiquez une durée valide en jours.");return;}
    if(!selected.length){toast("Cochez au moins un service.");return;}
    for(const service of selected){const q=draftBenefits[service.id]?.quota.trim()||"";if(q!==""&&!isUnlimitedQuota(q)&&(!Number.isInteger(Number(q))||Number(q)<0)){toast("Saisissez un nombre ou « Illimité ».");return;}}
    const base=name.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_+|_+$/g,"").slice(0,30);
    setBusy("create-plan");
    try{
      const {data,error}=await sb.from("cyber_subscription_plans").insert({code:(base||"formule")+"_"+Date.now().toString(36),name,description:newPlan.description.trim()||null,price_fcfa:price,duration_days:days,active:true,published:false,sort_order:Math.max(0,...plans.map(p=>p.sort_order||0))+1}).select("id").single();
      if(error)throw error;
      const rows=selected.map(service=>({plan_id:data.id,service_id:service.id,quota:quotaToDatabase(draftBenefits[service.id]?.quota||""),max_units_per_action:null,enabled:true}));
      const {error:entError}=await sb.from("cyber_plan_entitlements").upsert(rows,{onConflict:"plan_id,service_id"});
      if(entError)throw entError;
      const {error:publishError}=await sb.from("cyber_subscription_plans").update({published:true,active:true,updated_at:new Date().toISOString()}).eq("id",data.id);
      if(publishError)throw publishError;
      setNewPlan({name:"",description:"",price:"",days:""});setDraftBenefits({});
      toast("Formule créée et publiée : elle est visible dans NEXO CLIENT.");
      await refresh();
    }catch(e:any){toast(e?.message||"La formule n’a pas pu être publiée.");await refresh();}
    finally{setBusy("");}
  };

  const saveAndPublishExistingPlan = async (plan:Plan) => {
    const value=editing[plan.id];
    if(!value)return;
    const price=Number(value.price),days=Number(value.days);
    if(value.name.trim().length<2){toast("Donnez un nom à la formule.");return;}
    if(!Number.isInteger(price)||price<=0){toast("Indiquez un prix supérieur à zéro.");return;}
    if(!Number.isInteger(days)||days<1){toast("Indiquez une durée valide.");return;}
    const selected=services.filter(service=>(entitlementForms[entitlementKey(plan.id,service.id)]||{enabled:false}).enabled);
    if(!selected.length){toast("Cochez au moins un service à inclure.");return;}
    setBusy("publish:"+plan.id);
    try{
      const rows=services.map(service=>{
        const v=entitlementForms[entitlementKey(plan.id,service.id)]||{quota:"",max:"",enabled:false};
        const q=v.quota.trim();
        return {plan_id:plan.id,service_id:service.id,quota:quotaToDatabase(q),max_units_per_action:null,enabled:v.enabled};
      });
      const invalid=rows.some(row=>row.enabled&&row.quota!==null&&(!Number.isInteger(row.quota)||row.quota<0));
      if(invalid){toast("Vérifiez les quantités des services sélectionnés.");return;}
      const {error:entError}=await sb.from("cyber_plan_entitlements").upsert(rows,{onConflict:"plan_id,service_id"});
      if(entError)throw entError;
      const {error}=await sb.from("cyber_subscription_plans").update({name:value.name.trim(),description:value.description.trim()||null,price_fcfa:price,duration_days:days,active:true,published:true,updated_at:new Date().toISOString()}).eq("id",plan.id);
      if(error)throw error;
      toast("Formule publiée. Elle est maintenant visible dans NEXO CLIENT.");
      await refresh();
    }catch(e:any){toast(e?.message||"Impossible de publier cette formule.");}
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
      const {error} = await sb.from("cyber_subscriptions").update({status:"cancelled",admin_note:"Demande refusée par CYBER",updated_at:new Date().toISOString()}).eq("id",request.id).eq("status","pending");
      if(error) throw error;
      toast("Demande refusée.");
      await refresh();
    } catch(e:any) { toast(e?.message || "Impossible de refuser la demande."); }
    finally { setBusy(""); }
  };

  const clientLabel=(id:string)=>clients.find(c=>c.id===id)?.name || "Client";
  const pending=requests.filter(x=>x.status==="pending");
  return <div className="screen">
    <button className="back" onClick={back}>‹ Retour</button>
    <h1>Abonnements CYBER</h1>
    <p className="muted">Configurez les formules et traitez les demandes. Activez un abonnement uniquement après avoir vérifié le paiement reçu.</p>
    {loading ? <p>Chargement…</p> : <>
      <section className="card" style={{border:"1px solid #cfe0f5",borderRadius:22,background:"linear-gradient(150deg,#f7fbff,#fff)",padding:18}}>
        <h2 style={{marginTop:0}}>Créer un abonnement</h2>
        <p className="small muted">Remplis cette seule fiche : choisis les services et publie la formule en une fois.</p>
        <label className="field"><span>1. Nom de la formule</span><input value={newPlan.name} maxLength={60} onChange={e=>setNewPlan(v=>({...v,name:e.target.value}))} placeholder="Ex. Étudiant Plus"/></label>
        <label className="field"><span>Description (facultatif)</span><input value={newPlan.description} maxLength={180} onChange={e=>setNewPlan(v=>({...v,description:e.target.value}))} placeholder="Pour les étudiants"/></label>
        <div className="grid-two">
          <label className="field"><span>2. Prix (FCFA)</span><input type="number" min="1" inputMode="numeric" value={newPlan.price} onChange={e=>setNewPlan(v=>({...v,price:e.target.value}))} placeholder="2500"/></label>
          <label className="field"><span>Durée (jours)</span><input type="number" min="1" inputMode="numeric" value={newPlan.days} onChange={e=>setNewPlan(v=>({...v,days:e.target.value}))} placeholder="30"/></label>
        </div>
        <b>3. Services inclus</b><p className="small muted">Coche les services. Indique la quantité ou laisse vide pour illimité.</p>
        {services.length===0?<p className="small muted">Ajoute d'abord des services dans « Gérer les services ».</p>:services.map(service=>{const value=draftBenefits[service.id]||{enabled:false,quota:""};return <div key={service.id} style={{display:"flex",alignItems:"center",gap:9,padding:10,marginTop:7,border:"1px solid "+(value.enabled?"#8bb7f0":"#e4eaf2"),borderRadius:12,background:value.enabled?"#f0f6ff":"#fff"}}>
          <input type="checkbox" checked={value.enabled} onChange={e=>setDraftBenefits(v=>({...v,[service.id]:{...value,enabled:e.target.checked}}))}/>
          <span style={{flex:1,minWidth:0}}><b style={{fontSize:13}}>{service.name}</b><small style={{display:"block",color:"#748198"}}>{service.unit_label}</small></span>
          <input type="number" min="0" inputMode="numeric" aria-label={"Quantité "+service.name} disabled={!value.enabled} value={value.quota} onChange={e=>setDraftBenefits(v=>({...v,[service.id]:{...value,quota:e.target.value}}))} placeholder="∞" style={{width:76,padding:9,border:"1px solid #d8e2ef",borderRadius:9,textAlign:"center",opacity:value.enabled?1:.45}}/>
        </div>;})}
        <button className="btn" style={{width:"100%",marginTop:16}} disabled={busy==="create-plan"||services.length===0} onClick={()=>void createAndPublishPlan()}>{busy==="create-plan"?"Publication…":"Créer et afficher chez les clients"}</button>
        <p className="small muted">La formule est publiée automatiquement après l'enregistrement des services. Tu n'as plus besoin de chercher un bouton « Publier » séparé.</p>
      </section>
      <section className="card">
        <h2>Formules enregistrées</h2>
        <p className="small muted">Pour afficher une formule chez les clients, choisis ses services puis appuie sur le bouton bleu. Pas besoin de gérer deux interrupteurs.</p>
        {plans.filter(p=>p.code!=="gratuit").map(plan=>{const value=editing[plan.id];if(!value)return null;const chosen=services.filter(service=>(entitlementForms[entitlementKey(plan.id,service.id)]||{enabled:false}).enabled).length;return <article key={plan.id} className="card" style={{margin:"12px 0",padding:14,border:"1px solid #dce7f5",borderRadius:17}}>
          <div className="row between"><b style={{fontSize:17}}>{plan.name}</b><span className="badge">{plan.active&&plan.published?"Visible chez les clients":"Pas encore visible"}</span></div>
          <p className="small muted" style={{marginTop:5}}>Choisis les prestations comprises dans cette formule.</p>
          <label className="field"><span>Nom de la formule</span><input value={value.name} onChange={e=>setEditing(v=>({...v,[plan.id]:{...v[plan.id],name:e.target.value}}))}/></label>
          <label className="field"><span>Description de la formule</span><textarea rows={3} maxLength={180} value={value.description} onChange={e=>setEditing(v=>({...v,[plan.id]:{...v[plan.id],description:e.target.value}}))} placeholder="Explique brièvement ce que le client obtient avec cet abonnement."/></label>
          <div className="grid-two">
            <label className="field"><span>Prix (FCFA)</span><input type="number" inputMode="numeric" value={value.price} onChange={e=>setEditing(v=>({...v,[plan.id]:{...v[plan.id],price:e.target.value}}))}/></label>
            <label className="field"><span>Durée (jours)</span><input type="number" inputMode="numeric" value={value.days} onChange={e=>setEditing(v=>({...v,[plan.id]:{...v[plan.id],days:e.target.value}}))}/></label>
          </div>
          <b>Services inclus ({chosen})</b>
          <div style={{display:"grid",gap:7,marginTop:8}}>
            {services.map(service=>{const key=entitlementKey(plan.id,service.id);const v=entitlementForms[key]||{quota:"",max:"",enabled:false};return <div key={service.id} style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) 112px",alignItems:"center",gap:9,padding:10,border:"1px solid "+(v.enabled?"#79a9e8":"#e1e7ef"),borderRadius:12,background:v.enabled?"#eef5ff":"#fff"}}>
              <label style={{display:"flex",alignItems:"center",gap:10,minWidth:0,cursor:"pointer"}}>
                <input type="checkbox" checked={v.enabled} onChange={e=>setEntitlementForms(old=>({...old,[key]:{...v,enabled:e.target.checked}}))} style={{width:22,height:22,flexShrink:0,accentColor:"#1764d2"}}/>
                <span style={{fontSize:13,fontWeight:700,lineHeight:1.3}}>{service.name}<small style={{display:"block",marginTop:4,fontSize:11,fontWeight:700,color:v.enabled?"#1764b5":"#778397"}}>{v.enabled?"INCLUS DANS LA FORMULE":"NON INCLUS"}</small></span>
              </label>
              <input type="text" inputMode="text" value={v.quota} onChange={e=>setEntitlementForms(old=>({...old,[key]:{...v,quota:e.target.value}}))} placeholder="Nombre ou Illimité" aria-label={"Quantité "+service.name} style={{width:"100%",minWidth:0,padding:"10px 6px",border:"1px solid #b8cbe2",borderRadius:9,textAlign:"center",background:"#fff",color:"#18324f",fontSize:13}}/>
            </div>;})}
          </div>
          <button className="btn" style={{width:"100%",marginTop:14}} disabled={busy==="publish:"+plan.id} onClick={()=>void saveAndPublishExistingPlan(plan)}>{busy==="publish:"+plan.id?"Enregistrement…":"Enregistrer et afficher chez les clients"}</button>
          <p className="small muted" style={{marginBottom:0}}>La formule devient visible dès que l'enregistrement réussit.</p>
        </article>;})}
      </section>
      <section className="card">
        <h2>Demandes en attente ({pending.length})</h2>
        {pending.length===0 ? <p className="muted">Aucune demande en attente.</p> : pending.map(request=>{
          const form=forms[request.id] || {method:"orange_money",reference:""};
          const plan=plans.find(p=>p.id===request.plan_id);
          return <article key={request.id} className="card" style={{margin:"12px 0",padding:14}}>
            <b>{clientLabel(request.client_id)} · {plan?.name || "Formule"}</b>
            <p className="small muted">{money(plan?.price_fcfa || 0)} · {plan?.duration_days || "—"} jours · {new Date(request.created_at).toLocaleString("fr-FR")}</p>
            <div className="small muted">Téléphone : {clients.find(c=>c.id===request.client_id)?.phone || "Non renseigné"}</div>
            <label className="field"><span>Moyen de paiement vérifié</span><select value={form.method} onChange={e=>setForms(v=>({...v,[request.id]:{...form,method:e.target.value}}))}><option value="orange_money">Orange Money</option><option value="moov_money">Moov Money</option><option value="cash">Espèces</option></select></label>
            <label className="field"><span>Référence / preuve vérifiée</span><input value={form.reference} onChange={e=>setForms(v=>({...v,[request.id]:{...form,reference:e.target.value}}))} placeholder="Référence de transaction" maxLength={120}/></label>
            <div className="row" style={{gap:8,flexWrap:"wrap"}}>
              <button className="btn small" disabled={busy===request.id} onClick={()=>void activate(request)}>{busy===request.id?"Traitement…":"Confirmer le paiement et activer"}</button>
              <button className="btn small second" disabled={busy===request.id} onClick={()=>void cancel(request)}>Refuser</button>
            </div>
          </article>;
        })}
      </section>
      <section className="card">
        <h2>Historique des abonnements</h2>
        {requests.filter(x=>x.status!=="pending").length===0 ? <p className="muted">Aucun abonnement traité.</p> : requests.filter(x=>x.status!=="pending").map(item=><div className="list-row" key={item.id}><div className="grow"><b>{clientLabel(item.client_id)} · {plans.find(p=>p.id===item.plan_id)?.name || "Formule"}</b><div className="small muted">{item.status==="active"?"Actif":item.status==="cancelled"?"Refusé":item.status} · {item.payment_method?methodLabel[item.payment_method] || item.payment_method:"Paiement non renseigné"} {item.payment_reference?"· "+item.payment_reference:""}</div></div><b className="small">{money(item.price_paid_fcfa)}</b></div>)}
      </section>
    </>}
  </div>;
}
