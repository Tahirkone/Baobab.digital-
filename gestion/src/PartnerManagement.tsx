import React,{useCallback,useEffect,useMemo,useState} from "react";
import {sb} from "./supabase";

type Partner={id:string;business_name:string;contact_name:string|null;phone:string|null;email:string|null;service_scope:string|null;status:"active"|"paused"|"blocked";notes:string|null};
type Service={id:string;partner_id:string;service_name:string;description:string|null;unit:string;partner_price_fcfa:number|null;cyber_price_fcfa:number|null;active:boolean};
type Agreement={id:string;partner_id:string;title:string;agreement_type:string;starts_on:string|null;ends_on:string|null;terms:string|null;status:string;document_path:string|null};
type Transaction={id:string;partner_id:string;assignment_id:string|null;transaction_type:string;label:string;amount_fcfa:number;transaction_date:string;payment_method:string|null;reference:string|null;document_path:string|null;notes:string|null};
type Mission={id:string;partner_id:string|null;task_title:string;status:string;due_at:string|null;submission_note:string|null;review_note:string|null;created_at:string};
const fc=(v:number)=>Number(v||0).toLocaleString("fr-FR")+" FCFA";
const dateNow=()=>new Date().toISOString().slice(0,10);
export default function PartnerManagement({userId}:{userId:string}){
 const [partners,setPartners]=useState<Partner[]>([]),[services,setServices]=useState<Service[]>([]),[agreements,setAgreements]=useState<Agreement[]>([]),[transactions,setTransactions]=useState<Transaction[]>([]),[missions,setMissions]=useState<Mission[]>([]);
 const [tab,setTab]=useState("partners"),[loading,setLoading]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [editing,setEditing]=useState<string|null>(null);
 const [p,setP]=useState({business_name:"",contact_name:"",phone:"",email:"",service_scope:"",notes:""});
 const [s,setS]=useState({partner_id:"",service_name:"",description:"",unit:"prestation",partner_price_fcfa:"",cyber_price_fcfa:""});
 const [a,setA]=useState({partner_id:"",title:"",agreement_type:"service",starts_on:"",ends_on:"",terms:""});
 const [agreementFile,setAgreementFile]=useState<File|null>(null);
 const [t,setT]=useState({partner_id:"",assignment_id:"",transaction_type:"payment_to_partner",label:"",amount_fcfa:"",transaction_date:dateNow(),payment_method:"",reference:"",notes:""});
 const [proof,setProof]=useState<File|null>(null);
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  const results=await Promise.all([
   sb.from("cyber_partners").select("*").order("business_name"),
   sb.from("cyber_partner_services").select("*").order("created_at",{ascending:false}),
   sb.from("cyber_partner_agreements").select("*").order("created_at",{ascending:false}),
   sb.from("cyber_partner_transactions").select("*").order("transaction_date",{ascending:false}),
   sb.from("cyber_work_assignments").select("id,partner_id,task_title,status,due_at,submission_note,review_note,created_at").not("partner_id","is",null).order("created_at",{ascending:false}).limit(200)
  ]);
  const err=results.find(x=>x.error)?.error;if(err)setError(err.message);
  setPartners(results[0].data||[]);setServices(results[1].data||[]);setAgreements(results[2].data||[]);setTransactions(results[3].data||[]);setMissions(results[4].data||[]);
  setLoading(false);
 },[]);
 useEffect(()=>{void load();},[load]);
 const totals=useMemo(()=>{const v:Record<string,{paid:number;due:number}>={};partners.forEach(x=>v[x.id]={paid:0,due:0});transactions.forEach(x=>{const r=v[x.partner_id];if(!r)return;if(x.transaction_type==="payment_to_partner")r.paid+=Number(x.amount_fcfa);if(x.transaction_type==="commission_due_to_cyber")r.due+=Number(x.amount_fcfa);});return v;},[partners,transactions]);
 const clearPartner=()=>{setP({business_name:"",contact_name:"",phone:"",email:"",service_scope:"",notes:""});setEditing(null);};
 const savePartner=async()=>{
  if(!p.business_name.trim()){setError("Le nom du partenaire est obligatoire.");return;}
  setSaving(true);setError("");setNotice("");
  const payload={business_name:p.business_name.trim(),contact_name:p.contact_name.trim()||null,phone:p.phone.trim()||null,email:p.email.trim()||null,service_scope:p.service_scope.trim()||null,notes:p.notes.trim()||null,is_official_branch:false,updated_at:new Date().toISOString()};
  const result=editing?await sb.from("cyber_partners").update(payload).eq("id",editing):await sb.from("cyber_partners").insert({...payload,created_by:userId});
  if(result.error)setError(result.error.message);else{clearPartner();setNotice(editing?"Fiche partenaire modifiée.":"Partenaire enregistré.");await load();}
  setSaving(false);
 };
 const addService=async()=>{
  if(!s.partner_id||!s.service_name.trim()){setError("Choisissez un partenaire et indiquez la prestation.");return;}
  const price=(v:string)=>v.trim()===""?null:Number(v);
  if([s.partner_price_fcfa,s.cyber_price_fcfa].some(v=>v.trim()!==""&&(!Number.isInteger(Number(v))||Number(v)<0))){setError("Les tarifs doivent être des montants entiers positifs.");return;}
  setSaving(true);setError("");const {error}=await sb.from("cyber_partner_services").insert({partner_id:s.partner_id,service_name:s.service_name.trim(),description:s.description||null,unit:s.unit||"prestation",partner_price_fcfa:price(s.partner_price_fcfa),cyber_price_fcfa:price(s.cyber_price_fcfa),created_by:userId});
  if(error)setError(error.message);else{setS({partner_id:"",service_name:"",description:"",unit:"prestation",partner_price_fcfa:"",cyber_price_fcfa:""});setNotice("Prestation partenaire enregistrée.");await load();}setSaving(false);
 };
 const addAgreement=async()=>{
  if(!a.partner_id||!a.title.trim()){setError("Choisissez un partenaire et donnez un titre à l'accord.");return;}
  if(a.starts_on&&a.ends_on&&a.ends_on<a.starts_on){setError("La date de fin doit être après la date de début.");return;}
  setSaving(true);setError("");setNotice("");
  const {data:row,error}=await sb.from("cyber_partner_agreements").insert({partner_id:a.partner_id,title:a.title.trim(),agreement_type:a.agreement_type,starts_on:a.starts_on||null,ends_on:a.ends_on||null,terms:a.terms||null,created_by:userId}).select("id").single();
  if(error||!row){setError(error?.message||"Accord non enregistré.");setSaving(false);return;}
  if(agreementFile){const ext=agreementFile.name.split(".").pop()?.toLowerCase()||"pdf";const path=userId+"/"+row.id+"/"+crypto.randomUUID()+"."+ext;const up=await sb.storage.from("partner-documents").upload(path,agreementFile,{contentType:agreementFile.type||"application/octet-stream"});if(up.error){setError("Accord créé, mais document non envoyé : "+up.error.message);setSaving(false);await load();return;}const upd=await sb.from("cyber_partner_agreements").update({document_path:path}).eq("id",row.id);if(upd.error)setError("Accord créé, mais lien du document non enregistré : "+upd.error.message);}
  setA({partner_id:"",title:"",agreement_type:"service",starts_on:"",ends_on:"",terms:""});setAgreementFile(null);setNotice("Accord enregistré.");await load();setSaving(false);
 };
 const addTransaction=async()=>{
  const amount=Number(t.amount_fcfa);if(!t.partner_id||!t.label.trim()||!Number.isInteger(amount)||amount<=0){setError("Partenaire, libellé et montant positif obligatoires.");return;}
  setSaving(true);setError("");setNotice("");
  let path:string|null=null;if(proof){const ext=proof.name.split(".").pop()?.toLowerCase()||"bin";path=userId+"/transactions/"+crypto.randomUUID()+"."+ext;const up=await sb.storage.from("partner-documents").upload(path,proof,{contentType:proof.type||"application/octet-stream"});if(up.error){setError(up.error.message);setSaving(false);return;}}
  const {error}=await sb.from("cyber_partner_transactions").insert({partner_id:t.partner_id,assignment_id:t.assignment_id||null,transaction_type:t.transaction_type,label:t.label.trim(),amount_fcfa:amount,transaction_date:t.transaction_date,payment_method:t.payment_method||null,reference:t.reference||null,document_path:path,notes:t.notes||null,created_by:userId});
  if(error)setError(error.message);else{setT({partner_id:"",assignment_id:"",transaction_type:"payment_to_partner",label:"",amount_fcfa:"",transaction_date:dateNow(),payment_method:"",reference:"",notes:""});setProof(null);setNotice("Opération financière enregistrée.");await load();}setSaving(false);
 };
 const openDoc=async(path:string)=>{const {data,error}=await sb.storage.from("partner-documents").createSignedUrl(path,120);if(error)setError(error.message);else if(data?.signedUrl)window.open(data.signedUrl,"_blank","noopener,noreferrer");};
 const setPartnerStatus=async(row:Partner,status:"active"|"paused"|"blocked")=>{const {error}=await sb.from("cyber_partners").update({status,updated_at:new Date().toISOString()}).eq("id",row.id);if(error)setError(error.message);else{setNotice("Statut du partenaire mis à jour.");await load();}};
 const setAgreementStatus=async(row:Agreement,status:string)=>{const {error}=await sb.from("cyber_partner_agreements").update({status,updated_at:new Date().toISOString()}).eq("id",row.id);if(error)setError(error.message);else{setNotice("Statut de l'accord mis à jour.");await load();}};
 const partnerName=(id:string)=>partners.find(x=>x.id===id)?.business_name||"Partenaire";
 return <section className="org-form-panel">
  <h2>Partenaires indépendants</h2><p className="muted">Gestion des entreprises partenaires indépendantes. Elles ne sont pas des agences officielles CYBER.</p>
  <nav className="org-module-nav">{[["partners","Partenaires"],["services","Prestations et tarifs"],["agreements","Accords et contrats"],["missions","Missions confiées"],["finance","Suivi financier"]].map(([key,label])=><button key={key} className={"org-module-button "+(tab===key?"on":"")} onClick={()=>setTab(key)}>{label}</button>)}</nav>
  {error&&<div className="notice" role="alert">{error}</div>}{notice&&<div className="uptodate" role="status">{notice}</div>}
  {tab==="partners"&&<>
   <h3>{editing?"Modifier la fiche partenaire":"Ajouter un partenaire"}</h3>
   {([[ "business_name","Nom de l'entreprise"],["contact_name","Personne à contacter"],["phone","Téléphone"],["email","E-mail"],["service_scope","Services ou domaines d'intervention"],["notes","Notes internes"]] as string[][]).map(([key,label])=><div className="field" key={key}><label>{label}</label>{key==="notes"?<textarea rows={3} value={(p as any)[key]} onChange={e=>setP(v=>({...v,[key]:e.target.value}))}/>:<input type={key==="email"?"email":"text"} value={(p as any)[key]} onChange={e=>setP(v=>({...v,[key]:e.target.value}))}/>}</div>)}
   <div className="row"><button className="btn" disabled={saving} onClick={()=>void savePartner()}>{saving?"Enregistrement…":editing?"Enregistrer les changements":"Enregistrer le partenaire"}</button>{editing&&<button className="btn second" onClick={clearPartner}>Annuler</button>}</div>
   <h3>Répertoire ({partners.length})</h3>
   {partners.map(row=><article className="org-record-card" key={row.id}><b>{row.business_name}</b><div className="org-data-row"><span className="muted small">Contact</span><b>{row.contact_name||"—"} · {row.phone||"—"}</b></div><div className="org-data-row"><span className="muted small">E-mail</span><b>{row.email||"—"}</b></div><div className="org-data-row"><span className="muted small">Domaines</span><b>{row.service_scope||"—"}</b></div><div className="org-data-row"><span className="muted small">Statut</span><b>{row.status==="active"?"Actif":row.status==="paused"?"En pause":"Bloqué"}</b></div><div className="org-data-row"><span className="muted small">Missions</span><b>{missions.filter(m=>m.partner_id===row.id).length}</b></div><div className="org-data-row"><span className="muted small">Paiements enregistrés</span><b>{fc(totals[row.id]?.paid||0)}</b></div><div className="row" style={{flexWrap:"wrap"}}><button className="btn small second" onClick={()=>{setEditing(row.id);setP({business_name:row.business_name,contact_name:row.contact_name||"",phone:row.phone||"",email:row.email||"",service_scope:row.service_scope||"",notes:row.notes||""});setTab("partners");}}>Modifier</button><button className="btn small second" onClick={()=>void setPartnerStatus(row,row.status==="active"?"paused":"active")}>{row.status==="active"?"Suspendre":"Réactiver"}</button><button className="btn small second" onClick={()=>void setPartnerStatus(row,"blocked")}>Bloquer</button></div></article>)}
  </>}
  {tab==="services"&&<>
   <h3>Ajouter une prestation et ses tarifs</h3>
   <div className="field"><label>Partenaire</label><select value={s.partner_id} onChange={e=>setS(v=>({...v,partner_id:e.target.value}))}><option value="">Choisir</option>{partners.map(x=><option key={x.id} value={x.id}>{x.business_name}</option>)}</select></div>
   {([[ "service_name","Prestation"],["description","Description"],["unit","Unité (ex. page, heure, prestation)"],["partner_price_fcfa","Tarif du partenaire (FCFA)"],["cyber_price_fcfa","Tarif facturé par CYBER (FCFA)"]] as string[][]).map(([key,label])=><div className="field" key={key}><label>{label}</label><input type={key.includes("price")?"number":"text"} min={key.includes("price")?0:undefined} value={(s as any)[key]} onChange={e=>setS(v=>({...v,[key]:e.target.value}))}/></div>)}
   <button className="btn" disabled={saving} onClick={()=>void addService()}>Enregistrer la prestation</button>
   <h3>Catalogue et comparaison des tarifs</h3>
   {services.map(row=><article className="org-record-card" key={row.id}><b>{row.service_name}</b><div className="org-data-row"><span className="muted small">Partenaire</span><b>{partnerName(row.partner_id)}</b></div><div className="org-data-row"><span className="muted small">Prix partenaire</span><b>{row.partner_price_fcfa===null?"Non défini":fc(row.partner_price_fcfa)}</b></div><div className="org-data-row"><span className="muted small">Prix CYBER</span><b>{row.cyber_price_fcfa===null?"Non défini":fc(row.cyber_price_fcfa)}</b></div><div className="org-data-row"><span className="muted small">Écart brut</span><b>{row.partner_price_fcfa!==null&&row.cyber_price_fcfa!==null?fc(row.cyber_price_fcfa-row.partner_price_fcfa):"—"}</b></div><button className="btn small second" onClick={async()=>{const {error}=await sb.from("cyber_partner_services").update({active:!row.active,updated_at:new Date().toISOString()}).eq("id",row.id);if(error)setError(error.message);else await load();}}>{row.active?"Désactiver":"Réactiver"}</button></article>)}
  </>}
  {tab==="agreements"&&<>
   <h3>Enregistrer un accord ou contrat</h3>
   <div className="field"><label>Partenaire</label><select value={a.partner_id} onChange={e=>setA(v=>({...v,partner_id:e.target.value}))}><option value="">Choisir</option>{partners.map(x=><option key={x.id} value={x.id}>{x.business_name}</option>)}</select></div>
   <div className="field"><label>Titre</label><input value={a.title} onChange={e=>setA(v=>({...v,title:e.target.value}))}/></div>
   <div className="field"><label>Type d'accord</label><select value={a.agreement_type} onChange={e=>setA(v=>({...v,agreement_type:e.target.value}))}><option value="service">Prestation</option><option value="commission">Commission</option><option value="distribution">Distribution</option><option value="other">Autre</option></select></div>
   <div className="row"><div className="field grow"><label>Début</label><input type="date" value={a.starts_on} onChange={e=>setA(v=>({...v,starts_on:e.target.value}))}/></div><div className="field grow"><label>Fin</label><input type="date" value={a.ends_on} onChange={e=>setA(v=>({...v,ends_on:e.target.value}))}/></div></div>
   <div className="field"><label>Conditions et engagements</label><textarea rows={4} value={a.terms} onChange={e=>setA(v=>({...v,terms:e.target.value}))}/></div>
   <div className="field"><label>Contrat signé ou document (PDF/JPG/PNG, 10 Mo max.)</label><input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={e=>setAgreementFile(e.target.files?.[0]||null)}/></div>
   <button className="btn" disabled={saving} onClick={()=>void addAgreement()}>Enregistrer l'accord</button>
   <h3>Accords et contrats enregistrés</h3>
   {agreements.map(row=><article className="org-record-card" key={row.id}><b>{row.title}</b><div className="org-data-row"><span className="muted small">Partenaire</span><b>{partnerName(row.partner_id)}</b></div><div className="org-data-row"><span className="muted small">Période</span><b>{row.starts_on||"—"} → {row.ends_on||"Sans date de fin"}</b></div><div className="org-data-row"><span className="muted small">Statut</span><b>{row.status}</b></div><div className="row" style={{flexWrap:"wrap"}}>{row.document_path&&<button className="btn small second" onClick={()=>void openDoc(row.document_path!)}>Ouvrir le document</button>}<button className="btn small second" onClick={()=>void setAgreementStatus(row,"active")}>Activer</button><button className="btn small second" onClick={()=>void setAgreementStatus(row,"terminated")}>Terminer</button></div></article>)}
  </>}
  {tab==="missions"&&<>
   <h3>Missions confiées aux partenaires</h3><p className="small muted">Les missions utilisent le circuit existant : affectation, compte rendu du partenaire, puis validation ou demande de correction par la direction.</p>
   {missions.length===0?<div className="empty">Aucune mission attribuée à un partenaire.</div>:missions.map(row=><article className="org-record-card" key={row.id}><b>{row.task_title}</b><div className="org-data-row"><span className="muted small">Partenaire</span><b>{partnerName(row.partner_id||"")}</b></div><div className="org-data-row"><span className="muted small">Statut</span><b>{row.status}</b></div><div className="org-data-row"><span className="muted small">Échéance</span><b>{row.due_at?new Date(row.due_at).toLocaleString("fr-FR"):"—"}</b></div><div className="org-data-row"><span className="muted small">Compte rendu</span><b>{row.submission_note||"En attente"}</b></div><div className="org-data-row"><span className="muted small">Retour direction</span><b>{row.review_note||"—"}</b></div></article>)}
  </>}
  {tab==="finance"&&<>
   <h3>Enregistrer une opération financière</h3>
   <div className="field"><label>Partenaire</label><select value={t.partner_id} onChange={e=>setT(v=>({...v,partner_id:e.target.value}))}><option value="">Choisir</option>{partners.map(x=><option key={x.id} value={x.id}>{x.business_name}</option>)}</select></div>
   <div className="field"><label>Mission liée (facultatif)</label><select value={t.assignment_id} onChange={e=>setT(v=>({...v,assignment_id:e.target.value}))}><option value="">Aucune</option>{missions.filter(m=>!t.partner_id||m.partner_id===t.partner_id).map(m=><option key={m.id} value={m.id}>{m.task_title} · {m.status}</option>)}</select></div>
   <div className="field"><label>Type d'opération</label><select value={t.transaction_type} onChange={e=>setT(v=>({...v,transaction_type:e.target.value}))}><option value="payment_to_partner">Paiement versé au partenaire</option><option value="commission_due_to_cyber">Commission due à CYBER</option><option value="refund">Remboursement</option><option value="other">Autre opération</option></select></div>
   {([[ "label","Libellé"],["amount_fcfa","Montant (FCFA)"],["transaction_date","Date"],["payment_method","Mode de paiement"],["reference","Référence"],["notes","Notes"]] as string[][]).map(([key,label])=><div className="field" key={key}><label>{label}</label><input type={key==="amount_fcfa"?"number":key==="transaction_date"?"date":"text"} min={key==="amount_fcfa"?1:undefined} value={(t as any)[key]} onChange={e=>setT(v=>({...v,[key]:e.target.value}))}/></div>)}
   <div className="field"><label>Facture ou preuve de paiement</label><input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={e=>setProof(e.target.files?.[0]||null)}/></div>
   <button className="btn" disabled={saving} onClick={()=>void addTransaction()}>Enregistrer l'opération</button>
   <h3>Historique financier</h3>
   {partners.map(row=><article className="org-record-card" key={row.id}><b>{row.business_name}</b><div className="org-data-row"><span className="muted small">Paiements versés</span><b>{fc(totals[row.id]?.paid||0)}</b></div><div className="org-data-row"><span className="muted small">Commissions dues à CYBER</span><b>{fc(totals[row.id]?.due||0)}</b></div></article>)}
   {transactions.map(row=><article className="org-record-card" key={row.id}><b>{row.label}</b><div className="org-data-row"><span className="muted small">Partenaire / date</span><b>{partnerName(row.partner_id)} · {row.transaction_date}</b></div><div className="org-data-row"><span className="muted small">Type</span><b>{row.transaction_type}</b></div><div className="org-data-row"><span className="muted small">Montant</span><b>{fc(row.amount_fcfa)}</b></div>{row.document_path&&<button className="btn small second" onClick={()=>void openDoc(row.document_path!)}>Ouvrir le justificatif</button>}</article>)}
  </>}
  {loading&&<p className="muted">Chargement…</p>}<button className="btn small second" onClick={()=>void load()} disabled={loading}>Actualiser</button>
 </section>;
}
