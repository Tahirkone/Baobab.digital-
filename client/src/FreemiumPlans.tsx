import React, { useEffect, useState } from "react";
import { sb } from "./supabase";
type Plan = { id:string; code:string; name:string; description:string|null; price_fcfa:number|null; duration_days:number|null; active:boolean; published:boolean; sort_order:number };
type Service = { id:string; name:string; unit_label:string };
type Entitlement = { plan_id:string; service_id:string; quota:number|null; max_units_per_action:number|null; enabled:boolean };
type Subscription = { plan_id:string; status:string; price_paid_fcfa:number; starts_at:string|null; ends_at:string|null };
const money=(value:number|null)=>value===null?"Prix à définir":value.toLocaleString("fr-FR")+" FCFA";
const card:React.CSSProperties={border:"1px solid var(--line,#e2e8f0)",borderRadius:16,padding:16,background:"var(--card,#fff)",marginBottom:12};
const muted:React.CSSProperties={color:"var(--muted,#64748b)",fontSize:13};
export default function FreemiumPlans({userId,guest,onAuth,onBack}:{userId:string;guest:boolean;onAuth?:()=>void;onBack:()=>void}) {
 const [plans,setPlans]=useState<Plan[]>([]);
 const [services,setServices]=useState<Service[]>([]);
 const [entitlements,setEntitlements]=useState<Entitlement[]>([]);
 const [subscription,setSubscription]=useState<Subscription|null>(null);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 useEffect(()=>{
  let live=true;
  void (async()=>{
   setLoading(true);setError("");
   const [p,s,e]=await Promise.all([
    sb.from("cyber_subscription_plans").select("id,code,name,description,price_fcfa,duration_days,active,published,sort_order").eq("active",true).eq("published",true).order("sort_order"),
    sb.from("cyber_subscription_services").select("id,name,unit_label").eq("active",true).order("name"),
    sb.from("cyber_plan_entitlements").select("plan_id,service_id,quota,max_units_per_action,enabled")
   ]);
   if(!live)return;
   const failure=p.error||s.error||e.error;
   if(failure){setError("Les formules seront disponibles ici dès que leur configuration sera publiée.");setLoading(false);return;}
   setPlans((p.data||[]) as Plan[]);setServices((s.data||[]) as Service[]);setEntitlements((e.data||[]) as Entitlement[]);
   if(!guest&&userId){
    const sub=await sb.from("cyber_subscriptions").select("plan_id,status,price_paid_fcfa,starts_at,ends_at").eq("client_id",userId).in("status",["active","suspended"]).order("created_at",{ascending:false}).limit(1).maybeSingle();
    if(!live)return;
    if(!sub.error)setSubscription(sub.data as Subscription|null);
   }
   setLoading(false);
  })().catch(()=>{if(live){setError("Impossible de charger les formules pour le moment.");setLoading(false);}});
  return ()=>{live=false;};
 },[userId,guest]);
 const planName=(id:string)=>plans.find(p=>p.id===id)?.name||"Formule";
 return <div className="screen">
  <button className="back" onClick={onBack}>‹ Retour</button>
  <h1>Formules CYBER</h1>
  <p style={muted}>Choisissez l'offre qui correspond à vos besoins. Les prix et les services affichés sont ceux publiés par CYBER.</p>
  {!guest&&subscription&&<div className="card" style={{border:"2px solid var(--primary)"}}>
   <b>Votre abonnement actuel</b>
   <h2 style={{margin:"8px 0"}}>{planName(subscription.plan_id)}</h2>
   <div>{money(subscription.price_paid_fcfa)} · {subscription.status==="active"?"Actif":"Suspendu"}</div>
   {subscription.ends_at&&<p style={muted}>Valable jusqu'au {new Date(subscription.ends_at).toLocaleDateString("fr-FR")}</p>}
  </div>}
  {loading?<p>Chargement des formules…</p>:error?<div className="notice">{error}</div>:plans.length===0?<div className="notice">Aucune formule n'est publiée pour le moment. Revenez bientôt.</div>:plans.map(plan=>{
   const included=entitlements.filter(x=>x.plan_id===plan.id&&x.enabled);
   return <section key={plan.id} style={card}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:10}}>
     <div><h2 style={{margin:"0 0 6px"}}>{plan.name}</h2><p style={muted}>{plan.description||"Une formule CYBER pour vos besoins numériques."}</p></div>
     {plan.code==="premium"&&<span className="pill-btn">Premium</span>}
    </div>
    <div style={{fontSize:24,fontWeight:800,margin:"12px 0 4px"}}>{money(plan.price_fcfa)}</div>
    <p style={muted}>{plan.duration_days?("Durée : "+plan.duration_days+" jours"):"Durée définie par CYBER"}</p>
    <b>Services inclus</b>
    {included.length===0?<p style={muted}>Les services de cette formule seront précisés prochainement.</p>:<ul style={{paddingLeft:20,marginBottom:0}}>{included.map(ent=>{
     const service=services.find(x=>x.id===ent.service_id);
     if(!service)return null;
     return <li key={ent.service_id} style={{margin:"6px 0"}}>{service.name} · {ent.quota===null?"Sans limite définie":(ent.quota+" "+service.unit_label+(ent.quota>1?"s":""))}{ent.max_units_per_action!==null?(" (max. "+ent.max_units_per_action+" par opération)"):""}</li>;
    })}</ul>}
    {plan.code!=="gratuit"&&<p style={{...muted,marginTop:12}}>Pour le moment, l'activation est effectuée par l'équipe CYBER après vérification du paiement.</p>}
   </section>;
  })}
  {guest&&<button className="btn" style={{width:"100%"}} onClick={onAuth}>Créer un compte pour commencer</button>}
  <p style={{...muted,marginTop:12}}>Les formules et leurs tarifs peuvent évoluer. Les conditions applicables à votre abonnement sont celles confirmées lors de son activation.</p>
 </div>;
}
