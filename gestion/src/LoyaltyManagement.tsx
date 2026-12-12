import React,{useCallback,useEffect,useState} from "react";
import {sb} from "./supabase";

type Reward={id:string;title:string;description:string|null;points_cost:number;active:boolean};
type Client={id:string;first_name:string|null;last_name:string|null;phone:string|null};
type Entry={id:string;client_id:string;entry_type:string;points_delta:number;note:string|null;created_at:string;reward_id:string|null};
type Redemption={id:string;client_id:string;reward_id:string;points_cost:number;status:string;created_at:string;admin_note:string|null};
const todayLabel=(v:string)=>new Date(v).toLocaleDateString("fr-FR");

export default function LoyaltyManagement({userId}:{userId:string}){
 const [settings,setSettings]=useState({enabled:false,points_per_1000:1,minimum_order_fcfa:0});
 const [rewards,setRewards]=useState<Reward[]>([]);
 const [entries,setEntries]=useState<Entry[]>([]);
 const [requests,setRequests]=useState<Redemption[]>([]);
 const [clients,setClients]=useState<Client[]>([]);
 const [balances,setBalances]=useState<Record<string,number>>({});
 const [loading,setLoading]=useState(false);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [rewardForm,setRewardForm]=useState({title:"",description:"",points_cost:""});
 const [adjustForm,setAdjustForm]=useState({client_id:"",points:"",note:""});
 const [redeemForm,setRedeemForm]=useState({client_id:"",reward_id:""});
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  const [cfg,rw,lg,cl,bl,rr]=await Promise.all([
   sb.from("cyber_loyalty_settings").select("*").eq("singleton",true).maybeSingle(),
   sb.from("cyber_loyalty_rewards").select("*").order("created_at",{ascending:false}),
   sb.from("cyber_loyalty_ledger").select("*").order("created_at",{ascending:false}).limit(200),
   sb.from("profiles").select("id,first_name,last_name,phone").eq("role","client").is("archived_at",null).order("created_at",{ascending:false}).limit(500),
   sb.from("cyber_loyalty_balances").select("client_id,points_balance"),
   sb.from("cyber_loyalty_redemption_requests").select("*").order("created_at",{ascending:false}).limit(100)
  ]);
  const err=cfg.error||rw.error||lg.error||cl.error||bl.error||rr.error;
  if(err)setError(err.message);
  if(cfg.data)setSettings({enabled:cfg.data.enabled,points_per_1000:cfg.data.points_per_1000,minimum_order_fcfa:cfg.data.minimum_order_fcfa});
  setRewards(rw.data||[]);setEntries(lg.data||[]);setClients(cl.data||[]);setRequests(rr.data||[]);setRequests(rr.data||[]);
  const sums:Record<string,number>={};(bl.data||[]).forEach((e:any)=>sums[e.client_id]=Number(e.points_balance||0));
  setBalances(sums);setLoading(false);
 },[]);
 useEffect(()=>{void load();},[load]);
 const saveSettings=async()=>{
  setSaving(true);setError("");setNotice("");
  const {error}=await sb.from("cyber_loyalty_settings").upsert({singleton:true,...settings,updated_by:userId,updated_at:new Date().toISOString()},{onConflict:"singleton"});
  if(error)setError(error.message);else setNotice(settings.enabled?"Programme de fidélité activé. Les points seront attribués après paiement intégral des commandes éligibles.":"Programme de fidélité désactivé. Les points ne seront plus attribués automatiquement.");
  setSaving(false);
 };
 const addReward=async()=>{
  const cost=Number(rewardForm.points_cost);
  if(!rewardForm.title.trim()||!Number.isInteger(cost)||cost<=0){setError("Saisissez le nom et un coût en points valide.");return;}
  setSaving(true);setError("");setNotice("");
  const {error}=await sb.from("cyber_loyalty_rewards").insert({title:rewardForm.title.trim(),description:rewardForm.description||null,points_cost:cost,created_by:userId});
  if(error)setError(error.message);else{setRewardForm({title:"",description:"",points_cost:""});setNotice("Récompense ajoutée.");await load();}
  setSaving(false);
 };
 const adjust=async()=>{
  const points=Number(adjustForm.points);
  if(!adjustForm.client_id||!Number.isInteger(points)||points===0||!adjustForm.note.trim()){setError("Choisissez un client, indiquez un nombre de points positif ou négatif et justifiez l'opération.");return;}
  setSaving(true);setError("");setNotice("");
  const {error}=await sb.from("cyber_loyalty_ledger").insert({client_id:adjustForm.client_id,entry_type:"adjustment",points_delta:points,note:adjustForm.note.trim(),created_by:userId});
  if(error)setError(error.message);else{setAdjustForm({client_id:"",points:"",note:""});setNotice("Ajustement enregistré.");await load();}
  setSaving(false);
 };
 const redeem=async()=>{
  const client=clients.find(c=>c.id===redeemForm.client_id),reward=rewards.find(r=>r.id===redeemForm.reward_id);
  if(!client||!reward||!reward.active){setError("Choisissez un client et une récompense active.");return;}
  setSaving(true);setError("");setNotice("");
  const {error}=await sb.from("cyber_loyalty_ledger").insert({client_id:client.id,reward_id:reward.id,entry_type:"redeem",points_delta:-reward.points_cost,note:"Récompense utilisée : "+reward.title,created_by:userId});
  if(error)setError(error.message);else{setRedeemForm({client_id:"",reward_id:""});setNotice("Récompense enregistrée et points déduits.");await load();}
  setSaving(false);
 };
 const clientName=(id:string)=>{const c=clients.find(x=>x.id===id);return c?[c.first_name,c.last_name].filter(Boolean).join(" ")||c.phone||id:id;};
 const processRequest=async(id:string,approve:boolean)=>{setSaving(true);setError("");setNotice("");const {error}=await sb.rpc("process_cyber_loyalty_redemption",{p_request_id:id,p_approve:approve,p_note:null});if(error)setError(error.message);else{setNotice(approve?"Récompense approuvée et points déduits.":"Demande refusée.");await load();}setSaving(false);};
 return <section className="org-form-panel">
  <h2>Programme de fidélité</h2>
  <p className="muted">Configurez les points, les récompenses et les mouvements. L'attribution automatique reste désactivée tant que vous ne l'activez pas.</p>
  {error&&<div className="notice" role="alert">{error}</div>}{notice&&<div className="uptodate" role="status">{notice}</div>}
  <h3>Règles d'attribution</h3>
  <label className="row" style={{gap:10,alignItems:"center"}}><input type="checkbox" checked={settings.enabled} onChange={e=>setSettings(v=>({...v,enabled:e.target.checked}))}/> Activer l'attribution automatique des points</label>
  <div className="field"><label>Points attribués par tranche de 1 000 FCFA</label><input type="number" min="1" max="1000" value={settings.points_per_1000} onChange={e=>setSettings(v=>({...v,points_per_1000:Number(e.target.value)}))}/></div>
  <div className="field"><label>Montant minimum d'une commande éligible (FCFA)</label><input type="number" min="0" value={settings.minimum_order_fcfa} onChange={e=>setSettings(v=>({...v,minimum_order_fcfa:Number(e.target.value)}))}/></div>
  <p className="small muted">Les points ne sont attribués qu'après confirmation du paiement intégral. Une commande ne peut générer des points qu'une seule fois. Aucun changement n'est apporté aux points des anciennes commandes.</p>
  <button className="btn" disabled={saving} onClick={()=>void saveSettings()}>{saving?"Enregistrement…":"Enregistrer les règles"}</button>
  <hr/>
  <h3>Récompenses</h3>
  <div className="field"><label>Nom de la récompense</label><input value={rewardForm.title} onChange={e=>setRewardForm(v=>({...v,title:e.target.value}))}/></div>
  <div className="field"><label>Description / avantage</label><textarea rows={2} value={rewardForm.description} onChange={e=>setRewardForm(v=>({...v,description:e.target.value}))}/></div>
  <div className="field"><label>Coût en points</label><input type="number" min="1" value={rewardForm.points_cost} onChange={e=>setRewardForm(v=>({...v,points_cost:e.target.value}))}/></div>
  <button className="btn" disabled={saving} onClick={()=>void addReward()}>Ajouter la récompense</button>
  {rewards.map(r=><article className="org-record-card" key={r.id}><b>{r.title}</b><div className="org-data-row"><span className="muted small">Coût</span><b>{r.points_cost} points</b></div><p className="small muted">{r.description||"—"}</p><button className="btn small second" onClick={async()=>{const {error}=await sb.from("cyber_loyalty_rewards").update({active:!r.active,updated_at:new Date().toISOString()}).eq("id",r.id);if(error)setError(error.message);else await load();}}>{r.active?"Désactiver":"Réactiver"}</button></article>)}
  <hr/>
  <h3>Demandes de récompenses des clients</h3>
  {requests.filter(r=>r.status==="pending").length===0?<p className="muted small">Aucune demande en attente.</p>:requests.filter(r=>r.status==="pending").map(r=><article className="org-record-card" key={r.id}><b>{clientName(r.client_id)}</b><div className="org-data-row"><span className="muted small">Récompense</span><b>{rewards.find(x=>x.id===r.reward_id)?.title||"Récompense"}</b></div><div className="org-data-row"><span className="muted small">Coût</span><b>{r.points_cost} points</b></div><div className="row"><button className="btn small" disabled={saving} onClick={()=>void processRequest(r.id,true)}>Approuver</button><button className="btn small second" disabled={saving} onClick={()=>void processRequest(r.id,false)}>Refuser</button></div></article>)}
  <hr/>
  <h3>Utiliser une récompense</h3>
  <div className="field"><label>Client</label><select value={redeemForm.client_id} onChange={e=>setRedeemForm(v=>({...v,client_id:e.target.value}))}><option value="">Choisir un client</option>{clients.map(c=><option key={c.id} value={c.id}>{clientName(c.id)} · {balances[c.id]||0} points</option>)}</select></div>
  <div className="field"><label>Récompense</label><select value={redeemForm.reward_id} onChange={e=>setRedeemForm(v=>({...v,reward_id:e.target.value}))}><option value="">Choisir une récompense</option>{rewards.filter(r=>r.active).map(r=><option key={r.id} value={r.id}>{r.title} · {r.points_cost} points</option>)}</select></div>
  <button className="btn" disabled={saving||!redeemForm.client_id||!redeemForm.reward_id} onClick={()=>void redeem()}>Valider l'utilisation</button>
  <hr/>
  <h3>Ajustement manuel</h3>
  <div className="field"><label>Client</label><select value={adjustForm.client_id} onChange={e=>setAdjustForm(v=>({...v,client_id:e.target.value}))}><option value="">Choisir un client</option>{clients.map(c=><option key={c.id} value={c.id}>{clientName(c.id)} · {balances[c.id]||0} points</option>)}</select></div>
  <div className="field"><label>Points à ajouter (+) ou retirer (-)</label><input type="number" value={adjustForm.points} onChange={e=>setAdjustForm(v=>({...v,points:e.target.value}))}/></div>
  <div className="field"><label>Motif obligatoire</label><input value={adjustForm.note} onChange={e=>setAdjustForm(v=>({...v,note:e.target.value}))}/></div>
  <button className="btn" disabled={saving} onClick={()=>void adjust()}>Enregistrer l'ajustement</button>
  <hr/>
  <h3>Soldes et historique récent</h3>
  {clients.filter(c=>(balances[c.id]||0)!==0).map(c=><article className="org-record-card" key={c.id}><b>{clientName(c.id)}</b><div className="org-data-row"><span className="muted small">Solde</span><b>{balances[c.id]||0} points</b></div></article>)}
  {entries.map(e=><article className="org-record-card" key={e.id}><div className="org-data-row"><b>{clientName(e.client_id)}</b><b>{e.points_delta>0?"+":""}{e.points_delta} points</b></div><div className="org-data-row"><span className="muted small">{e.entry_type}</span><span className="small">{todayLabel(e.created_at)}</span></div><p className="small muted">{e.note||"—"}</p></article>)}
  {loading&&<p className="muted">Chargement…</p>}
  <button className="btn small second" onClick={()=>void load()} disabled={loading}>Actualiser</button>
 </section>;
}
