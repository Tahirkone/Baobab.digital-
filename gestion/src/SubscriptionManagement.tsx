import React, { useCallback, useEffect, useState } from "react";
import { sb } from "./supabase";

type Plan = { id:string; code:string; name:string; description:string|null; price_fcfa:number|null; duration_days:number|null; active:boolean; published:boolean; sort_order:number };
type Service = { id:string; code:string; name:string; description:string|null; unit_label:string; active:boolean };
type Entitlement = { id:string; plan_id:string; service_id:string; quota:number|null; max_units_per_action:number|null; enabled:boolean };
type Client = { id:string; first_name:string|null; last_name:string|null; phone:string|null };
type Subscription = { id:string; client_id:string; plan_id:string; status:string; price_paid_fcfa:number; starts_at:string|null; ends_at:string|null };
const money = (n:number|null) => n===null ? "Prix non défini" : n.toLocaleString("fr-FR")+" FCFA";
const inputStyle:React.CSSProperties={width:"100%",padding:11,border:"1px solid var(--line,#d7dde5)",borderRadius:10,background:"var(--card,#fff)",color:"var(--text,#172033)"};
const panel:React.CSSProperties={border:"1px solid var(--line,#e2e8f0)",borderRadius:14,padding:14,marginBottom:14,background:"var(--card,#fff)"};
export default function SubscriptionManagement({userId}:{userId:string}) {
 const [plans,setPlans]=useState<Plan[]>([]);
 const [services,setServices]=useState<Service[]>([]);
 const [entitlements,setEntitlements]=useState<Entitlement[]>([]);
 const [clients,setClients]=useState<Client[]>([]);
 const [subscriptions,setSubscriptions]=useState<Subscription[]>([]);
 const [selectedPlan,setSelectedPlan]=useState("");
 const [price,setPrice]=useState("");
 const [duration,setDuration]=useState("");
 const [description,setDescription]=useState("");
 const [newService,setNewService]=useState({code:"",name:"",unit_label:"utilisation",description:""});
 const [clientId,setClientId]=useState("");
 const [planId,setPlanId]=useState("");
 const [startsAt,setStartsAt]=useState(new Date().toISOString().slice(0,10));
 const [days,setDays]=useState("30");
 const [note,setNote]=useState("");
 const [paymentVerified,setPaymentVerified]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [quotaDraft,setQuotaDraft]=useState<Record<string,string>>({});
 const [actionDraft,setActionDraft]=useState<Record<string,string>>({});
 const [extraService,setExtraService]=useState("");
 const [extraQuota,setExtraQuota]=useState("");
 const [extraDays,setExtraDays]=useState("");
 const [extraReason,setExtraReason]=useState("");
 const reload=useCallback(async()=>{
  setError("");
  const [p,s,e,c]=await Promise.all([
   sb.from("cyber_subscription_plans").select("*").order("sort_order"),
   sb.from("cyber_subscription_services").select("*").order("name"),
   sb.from("cyber_plan_entitlements").select("*"),
   sb.from("profiles").select("id,first_name,last_name,phone").order("first_name").limit(1000)
  ]);
  const failed=[p,s,e,c].find(x=>x.error);
  if(failed){setError(failed.error?.message||"Impossible de charger les données.");return;}
  const ps=(p.data||[]) as Plan[], ss=(s.data||[]) as Service[];
  setPlans(ps);setServices(ss);setEntitlements((e.data||[]) as Entitlement[]);setClients((c.data||[]) as Client[]);
  const subs=await sb.from("cyber_subscriptions").select("*").order("created_at",{ascending:false}).limit(100);
  if(subs.error){setError(subs.error.message);return;}
  setSubscriptions((subs.data||[]) as Subscription[]);
  if(!selectedPlan&&ps.length)setSelectedPlan(ps[0].id);
  if(!planId&&ps.length)setPlanId(ps.find(x=>x.code==="basic")?.id||ps[0].id);
 },[selectedPlan,planId]);
 useEffect(()=>{void reload();},[reload]);
 const selected=plans.find(p=>p.id===selectedPlan);
 useEffect(()=>{if(selected){setPrice(selected.price_fcfa===null?"":String(selected.price_fcfa));setDuration(selected.duration_days===null?"":String(selected.duration_days));setDescription(selected.description||"");}},[selected?.id]);
 const savePlan=async()=>{
  if(!selected)return;
  if(selected.code!=="gratuit"&&price.trim()!==""&&(!/^\\d+$/.test(price.trim())||Number(price)<0)){setError("Le prix doit être un nombre entier en FCFA.");return;}
  if(duration.trim()!==""&&(!/^\\d+$/.test(duration.trim())||Number(duration)<=0)){setError("La durée doit être un nombre de jours supérieur à zéro.");return;}
  setBusy(true);setError("");setNotice("");
  const patch={price_fcfa:selected.code==="gratuit"?0:(price.trim()===""?null:Number(price)),duration_days:duration.trim()===""?null:Number(duration),description:description.trim()||null,updated_at:new Date().toISOString()};
  const {error}=await sb.from("cyber_subscription_plans").update(patch).eq("id",selected.id);
  if(error)setError(error.message);else{setNotice("Tarif et paramètres enregistrés.");await reload();}
  setBusy(false);
 };
 const togglePlan=async(field:"active"|"published",value:boolean)=>{
  if(!selected)return;
  if(selected.code!=="gratuit"&&value&&selected.price_fcfa===null){setError("Saisis d'abord le prix de cette formule.");return;}
  setBusy(true);setError("");setNotice("");
  const {error}=await sb.from("cyber_subscription_plans").update({[field]:value,updated_at:new Date().toISOString()}).eq("id",selected.id);
  if(error)setError(error.message);else{setNotice("Paramètre de formule modifié.");await reload();}
  setBusy(false);
 };
 const saveEntitlement=async(service:Service)=>{
  if(!selected)return;
  const key=selected.id+":"+service.id;
  const quotaRaw=quotaDraft[key]??String(entitlements.find(x=>x.plan_id===selected.id&&x.service_id===service.id)?.quota??"");
  const actionRaw=actionDraft[key]??String(entitlements.find(x=>x.plan_id===selected.id&&x.service_id===service.id)?.max_units_per_action??"");
  const existing=entitlements.find(x=>x.plan_id===selected.id&&x.service_id===service.id);
  const parse=(v:string)=>v.trim()===""?null:/^\\d+$/.test(v.trim())?Number(v):NaN;
  const q=parse(quotaRaw),a=parse(actionRaw);
  if(Number.isNaN(q)||Number.isNaN(a)){setError("Les quotas doivent être des nombres entiers positifs ou laissés vides (illimité).");return;}
  setBusy(true);setError("");setNotice("");
  const payload={plan_id:selected.id,service_id:service.id,quota:q,max_units_per_action:a,enabled:true};
  const result=existing?await sb.from("cyber_plan_entitlements").update(payload).eq("id",existing.id):await sb.from("cyber_plan_entitlements").insert(payload);
  if(result.error)setError(result.error.message);else{setNotice("Quota enregistré pour "+service.name+".");await reload();}
  setBusy(false);
 };
 const disableEntitlement=async(service:Service)=>{
  if(!selected)return;const existing=entitlements.find(x=>x.plan_id===selected.id&&x.service_id===service.id);if(!existing)return;
  setBusy(true);const {error}=await sb.from("cyber_plan_entitlements").update({enabled:false}).eq("id",existing.id);
  if(error)setError(error.message);else{setNotice("Service retiré de la formule.");await reload();}setBusy(false);
 };
 const addService=async()=>{
  const code=newService.code.trim().toLowerCase().replace(/[^a-z0-9_]+/g,"_");
  if(!code||!newService.name.trim()){setError("Renseigne le code et le nom du nouveau service.");return;}
  setBusy(true);setError("");setNotice("");
  const {error}=await sb.from("cyber_subscription_services").insert({code,name:newService.name.trim(),unit_label:newService.unit_label.trim()||"utilisation",description:newService.description.trim()||null});
  if(error)setError(error.message);else{setNotice("Nouveau service ajouté au catalogue.");setNewService({code:"",name:"",unit_label:"utilisation",description:""});await reload();}
  setBusy(false);
 };
 const addSubscription=async()=>{
  if(!clientId||!planId){setError("Choisis un client et une formule.");return;}
  if(!paymentVerified){setError("Confirme que le paiement a été reçu et vérifié avant d’activer l’abonnement.");return;}
  const plan=plans.find(p=>p.id===planId);
  if(!plan||plan.code==="gratuit"){setError("Choisis une formule payante pour créer cet abonnement.");return;}
  if(plan.price_fcfa===null){setError("Définis d'abord le prix de cette formule.");return;}
  if(!/^\\d+$/.test(days)||Number(days)<1){setError("La durée doit être au moins un jour.");return;}
  const start=new Date(startsAt+"T00:00:00");
  if(Number.isNaN(start.getTime())){setError("Date de début invalide.");return;}
  const end=new Date(start);end.setDate(end.getDate()+Number(days));
  setBusy(true);setError("");setNotice("");
  const existing=await sb.from("cyber_subscriptions").select("id").eq("client_id",clientId).eq("status","active").maybeSingle();
  if(existing.error){setError(existing.error.message);setBusy(false);return;}
  const payload={client_id:clientId,plan_id:planId,status:"active",price_paid_fcfa:plan.price_fcfa,starts_at:start.toISOString(),ends_at:end.toISOString(),payment_method:"manual_verified",payment_reference:note.trim()||null,admin_note:note.trim()||null,created_by:userId,updated_at:new Date().toISOString()};
  const result=existing.data?await sb.from("cyber_subscriptions").update(payload).eq("id",existing.data.id):await sb.from("cyber_subscriptions").insert(payload);
  if(result.error)setError(result.error.message);else{setNotice("Abonnement activé après confirmation du paiement.");setClientId("");setNote("");setPaymentVerified(false);await reload();}
  setBusy(false);
 };
 const changeSubscriptionStatus=async(id:string,status:"suspended"|"expired"|"active")=>{
  setBusy(true);setError("");setNotice("");
  const {error}=await sb.from("cyber_subscriptions").update({status,updated_at:new Date().toISOString()}).eq("id",id);
  if(error)setError(error.message);else{setNotice("Statut de l’abonnement mis à jour.");await reload();}
  setBusy(false);
 };
 const addExtra=async()=>{
  if(!clientId||!extraService){setError("Choisis un client et un service à ajouter.");return;}
  if(extraQuota.trim()!==""&&!/^\\d+$/.test(extraQuota)){setError("Le quota supplémentaire doit être un nombre entier.");return;}
  const end=extraDays.trim()?new Date(Date.now()+Number(extraDays)*86400000).toISOString():null;
  if(extraDays.trim()&&(!/^\\d+$/.test(extraDays)||Number(extraDays)<1)){setError("Durée de l'avantage invalide.");return;}
  setBusy(true);setError("");setNotice("");
  const {error}=await sb.from("cyber_client_service_overrides").insert({client_id:clientId,service_id:extraService,quota:extraQuota.trim()===""?null:Number(extraQuota),enabled:true,starts_at:new Date().toISOString(),ends_at:end,reason:extraReason.trim()||"Avantage accordé par l'administration",created_by:userId});
  if(error)setError(error.message);else{setNotice("Avantage individuel ajouté au client.");setExtraService("");setExtraQuota("");setExtraDays("");setExtraReason("");}
  setBusy(false);
 };
 const clientName=(c:Client)=>[c.first_name,c.last_name].filter(Boolean).join(" ")||c.phone||c.id.slice(0,8);
 return <section className="org-form-panel">
  <h2>Abonnements et formules</h2>
  <p className="muted">Tu fixes les prix, les durées et les services. Les prix BASIC et PREMIUM ne sont jamais définis automatiquement.</p>
  {error&&<div className="notice" role="alert">{error}</div>}{notice&&<div className="uptodate" role="status">{notice}</div>}
  <section style={panel}>
   <h3>1. Configurer les formules</h3>
   <label>Formule à modifier</label>
   <select style={inputStyle} value={selectedPlan} onChange={e=>setSelectedPlan(e.target.value)}>{plans.map(p=><option key={p.id} value={p.id}>{p.name} · {p.code.toUpperCase()}</option>)}</select>
   {selected&&<>
    <label>Prix de l'abonnement (FCFA) {selected.code==="gratuit"?"— fixé à zéro":""}</label>
    <input style={inputStyle} type="number" min="0" step="1" disabled={selected.code==="gratuit"} value={selected.code==="gratuit"?"0":price} placeholder="Saisis ton prix" onChange={e=>setPrice(e.target.value)}/>
    <label>Durée (en jours) — laisse vide si sans expiration</label>
    <input style={inputStyle} type="number" min="1" step="1" value={duration} placeholder="Ex. 30" onChange={e=>setDuration(e.target.value)}/>
    <label>Description visible par les clients</label>
    <textarea style={inputStyle} rows={2} value={description} onChange={e=>setDescription(e.target.value)}/>
    <button className="btn" disabled={busy} onClick={()=>void savePlan()}>Enregistrer la formule</button>
    <div style={{display:"flex",gap:12,flexWrap:"wrap",marginTop:12}}>
     <label><input type="checkbox" checked={selected.active} disabled={busy} onChange={e=>void togglePlan("active",e.target.checked)}/> Formule active</label>
     <label><input type="checkbox" checked={selected.published} disabled={busy} onChange={e=>void togglePlan("published",e.target.checked)}/> Visible dans Client</label>
    </div>
    <p className="small muted">Prix actuel : <b>{money(selected.price_fcfa)}</b> · Durée : {selected.duration_days?selected.duration_days+" jours":"sans durée définie"}</p>
   </>}
  </section>
  <section style={panel}>
   <h3>2. Services et quotas de la formule {selected?.name||""}</h3>
   <p className="small muted">Laisse le quota vide pour illimité. Le plafond par opération permet par exemple de limiter le nombre de pages d'un seul fichier.</p>
   {services.map(s=>{const ent=entitlements.find(x=>x.plan_id===selectedPlan&&x.service_id===s.id);const key=selectedPlan+":"+s.id;return <div key={s.id} style={{padding:"12px 0",borderTop:"1px solid var(--line,#e2e8f0)"}}>
    <b>{s.name}</b><div className="small muted">{s.code} · unité : {s.unit_label}</div>
    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginTop:8}}>
     <div><label className="small">Quota par période</label><input style={inputStyle} type="number" min="0" placeholder="Non inclus" value={quotaDraft[key]??(ent?.quota===null||!ent?"":String(ent.quota))} onChange={e=>setQuotaDraft(v=>({...v,[key]:e.target.value}))}/></div>
     <div><label className="small">Maximum par opération</label><input style={inputStyle} type="number" min="1" placeholder="Sans limite" value={actionDraft[key]??(ent?.max_units_per_action===null||!ent?"":String(ent.max_units_per_action))} onChange={e=>setActionDraft(v=>({...v,[key]:e.target.value}))}/></div>
    </div>
    <div className="row" style={{gap:8,marginTop:8}}><button className="btn small" disabled={busy} onClick={()=>void saveEntitlement(s)}>{ent?"Mettre à jour":"Ajouter à la formule"}</button>{ent&&<button className="btn small second" disabled={busy} onClick={()=>void disableEntitlement(s)}>Retirer</button>}</div>
   </div>})}
  </section>
  <section style={panel}>
   <h3>3. Ajouter un nouveau service</h3>
   <label>Code unique (sans espace)</label><input style={inputStyle} value={newService.code} onChange={e=>setNewService(v=>({...v,code:e.target.value}))} placeholder="exemple : traduction_ia"/>
   <label>Nom affiché</label><input style={inputStyle} value={newService.name} onChange={e=>setNewService(v=>({...v,name:e.target.value}))} placeholder="Traduction par intelligence artificielle"/>
   <label>Unité comptée</label><input style={inputStyle} value={newService.unit_label} onChange={e=>setNewService(v=>({...v,unit_label:e.target.value}))} placeholder="page, CV, lettre…"/>
   <label>Description</label><input style={inputStyle} value={newService.description} onChange={e=>setNewService(v=>({...v,description:e.target.value}))}/>
   <button className="btn" disabled={busy} onClick={()=>void addService()}>Ajouter le service</button>
  </section>
  <section style={panel}>
   <h3>4. Attribuer un abonnement</h3>
   <label>Client</label><select style={inputStyle} value={clientId} onChange={e=>setClientId(e.target.value)}><option value="">Sélectionner un client</option>{clients.map(c=><option key={c.id} value={c.id}>{clientName(c)} · {c.phone||c.id.slice(0,8)}</option>)}</select>
   <label>Formule payante</label><select style={inputStyle} value={planId} onChange={e=>setPlanId(e.target.value)}>{plans.filter(p=>p.code!=="gratuit").map(p=><option key={p.id} value={p.id}>{p.name} · {money(p.price_fcfa)}</option>)}</select>
   <label>Date de début</label><input style={inputStyle} type="date" value={startsAt} onChange={e=>setStartsAt(e.target.value)}/>
   <label>Durée de cet abonnement (jours)</label><input style={inputStyle} type="number" min="1" value={days} onChange={e=>setDays(e.target.value)}/>
   <label>Référence du paiement (facultatif)</label><input style={inputStyle} value={note} onChange={e=>setNote(e.target.value)} placeholder="Référence ou note de vérification"/>
   <label style={{display:"flex",alignItems:"center",gap:8,margin:"12px 0"}}><input type="checkbox" checked={paymentVerified} onChange={e=>setPaymentVerified(e.target.checked)}/> J’ai reçu et vérifié le paiement du client.</label>
   <button className="btn" disabled={busy||!paymentVerified} onClick={()=>void addSubscription()}>Activer l’abonnement</button>
   <p className="small muted">L’activation est manuelle après vérification humaine du paiement. Cette interface ne prélève pas d’argent et ne confirme pas automatiquement un paiement Orange Money.</p>
  </section>
  <section style={panel}>
   <h3>5. Abonnements des clients</h3>
   {subscriptions.length===0?<p className="small muted">Aucun abonnement enregistré.</p>:subscriptions.map(sub=>{const cl=clients.find(x=>x.id===sub.client_id);const pl=plans.find(x=>x.id===sub.plan_id);return <div key={sub.id} style={{padding:"12px 0",borderTop:"1px solid var(--line,#e2e8f0)"}}>
    <b>{cl?clientName(cl):sub.client_id.slice(0,8)} · {pl?.name||"Formule"}</b>
    <div className="small muted">{money(sub.price_paid_fcfa)} · {sub.status} · Fin : {sub.ends_at?new Date(sub.ends_at).toLocaleDateString("fr-FR"):"—"}</div>
    <div className="row" style={{gap:8,flexWrap:"wrap",marginTop:8}}>{sub.status==="active"?<><button className="btn small second" disabled={busy} onClick={()=>void changeSubscriptionStatus(sub.id,"suspended")}>Suspendre</button><button className="btn small second" disabled={busy} onClick={()=>void changeSubscriptionStatus(sub.id,"expired")}>Terminer</button></>:<button className="btn small second" disabled={busy} onClick={()=>void changeSubscriptionStatus(sub.id,"active")}>Réactiver</button>}</div>
   </div>})}
  </section>
  <section style={panel}>
   <h3>6. Offrir un avantage individuel</h3>
   <label>Client</label><select style={inputStyle} value={clientId} onChange={e=>setClientId(e.target.value)}><option value="">Sélectionner un client</option>{clients.map(c=><option key={c.id} value={c.id}>{clientName(c)} · {c.phone||c.id.slice(0,8)}</option>)}</select>
   <label>Service supplémentaire</label><select style={inputStyle} value={extraService} onChange={e=>setExtraService(e.target.value)}><option value="">Choisir un service</option>{services.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>
   <label>Quota offert (vide = illimité)</label><input style={inputStyle} type="number" min="0" value={extraQuota} onChange={e=>setExtraQuota(e.target.value)}/>
   <label>Durée de l'avantage en jours (vide = sans expiration)</label><input style={inputStyle} type="number" min="1" value={extraDays} onChange={e=>setExtraDays(e.target.value)}/>
   <label>Motif</label><input style={inputStyle} value={extraReason} onChange={e=>setExtraReason(e.target.value)} placeholder="Geste commercial, bonus…"/>
   <button className="btn" disabled={busy} onClick={()=>void addExtra()}>Ajouter l'avantage</button>
  </section>
 </section>;
}
