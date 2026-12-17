import React, { useEffect, useState } from "react";
import { sb } from "./supabase";

type Plan = {
  id: string; code: string; name: string; description: string | null;
  price_fcfa: number | null; duration_days: number | null; active: boolean; published: boolean;
};
type Subscription = {
  id: string; client_id: string; plan_id: string; status: string; price_paid_fcfa: number;
  starts_at: string | null; ends_at: string | null; payment_method: string | null;
  payment_reference: string | null; admin_note: string | null; created_at: string;
};
type Client = { id: string; name: string; phone: string };
type PaymentForm = { method: string; reference: string };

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
  const [editing,setEditing] = useState<Record<string,{price:string;days:string;active:boolean;published:boolean}>>({});

  const refresh = async () => {
    setLoading(true);
    try {
      const [p,s] = await Promise.all([
        sb.from("cyber_subscription_plans").select("id,code,name,description,price_fcfa,duration_days,active,published").order("sort_order"),
        sb.from("cyber_subscriptions").select("id,client_id,plan_id,status,price_paid_fcfa,starts_at,ends_at,payment_method,payment_reference,admin_note,created_at").order("created_at",{ascending:false}).limit(150)
      ]);
      if (p.error || s.error) throw p.error || s.error;
      const planRows = (p.data || []) as Plan[];
      setPlans(planRows);
      setRequests((s.data || []) as Subscription[]);
      setEditing(Object.fromEntries(planRows.map(x=>[x.id,{price:x.price_fcfa===null?"":String(x.price_fcfa),days:x.duration_days===null?"":String(x.duration_days),active:x.active,published:x.published}])));
    } catch(e:any) { toast(e?.message || "Impossible de charger les abonnements."); }
    finally { setLoading(false); }
  };
  useEffect(()=>{void refresh();},[]);

  const savePlan = async (plan:Plan) => {
    const value = editing[plan.id];
    if (!value) return;
    const price = value.price.trim()==="" ? null : Number(value.price);
    const days = value.days.trim()==="" ? null : Number(value.days);
    if (price !== null && (!Number.isInteger(price) || price < 0)) { toast("Le prix doit être un nombre entier positif."); return; }
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > 3660)) { toast("La durée doit être comprise entre 1 et 3660 jours."); return; }
    if (value.published && (!value.active || price === null || price <= 0 || days === null)) { toast("Pour publier une formule, activez-la et renseignez son prix et sa durée."); return; }
    setBusy("plan:"+plan.id);
    try {
      const {error} = await sb.from("cyber_subscription_plans").update({
        price_fcfa:price,duration_days:days,active:value.active,published:value.published,updated_at:new Date().toISOString()
      }).eq("id",plan.id);
      if(error) throw error;
      toast("Formule enregistrée.");
      await refresh();
    } catch(e:any) { toast(e?.message || "Impossible d’enregistrer la formule."); }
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
      <section className="card">
        <h2>Formules disponibles</h2>
        {plans.filter(p=>p.code!=="gratuit").map(plan=>{
          const value=editing[plan.id];
          if(!value)return null;
          return <article key={plan.id} className="card" style={{margin:"12px 0",padding:14}}>
            <div className="row between"><b>{plan.name}</b><span className="small muted">{plan.code.toUpperCase()}</span></div>
            <p className="small muted">{plan.description}</p>
            <div className="grid-two">
              <label className="field"><span>Prix (FCFA)</span><input inputMode="numeric" value={value.price} onChange={e=>setEditing(v=>({...v,[plan.id]:{...v[plan.id],price:e.target.value}}))} placeholder="Ex. 500"/></label>
              <label className="field"><span>Durée (jours)</span><input inputMode="numeric" value={value.days} onChange={e=>setEditing(v=>({...v,[plan.id]:{...v[plan.id],days:e.target.value}}))} placeholder="Ex. 30"/></label>
            </div>
            <label className="list-row"><input type="checkbox" checked={value.active} onChange={e=>setEditing(v=>({...v,[plan.id]:{...v[plan.id],active:e.target.checked}}))}/> Formule active</label>
            <label className="list-row"><input type="checkbox" checked={value.published} onChange={e=>setEditing(v=>({...v,[plan.id]:{...v[plan.id],published:e.target.checked}}))}/> Visible dans CYBER CLIENT</label>
            <button className="btn small" disabled={busy==="plan:"+plan.id} onClick={()=>void savePlan(plan)}>{busy==="plan:"+plan.id?"Enregistrement…":"Enregistrer la formule"}</button>
          </article>;
        })}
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
