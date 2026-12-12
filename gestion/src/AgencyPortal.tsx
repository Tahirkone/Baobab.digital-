import React,{useCallback,useEffect,useState} from "react";
import {sb} from "./supabase";
import type {Profile} from "./store";

type Agency={id:string;name:string;address:string;phone:string|null;opening_hours:string|null;active:boolean};
type Assignment={id:string;task_title:string;instructions:string|null;status:string;due_at:string|null;created_at:string;submission_note:string|null;review_note:string|null};
type Message={id:string;sender_user_id:string;body:string;created_at:string};
export default function AgencyPortal({user}:{user:Profile}){
 const [agency,setAgency]=useState<Agency|null>(null);
 const [tasks,setTasks]=useState<Assignment[]>([]);
 const [messages,setMessages]=useState<Message[]>([]);
 const [body,setBody]=useState("");
 const [sending,setSending]=useState(false);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 const [submitting,setSubmitting]=useState<string|null>(null);
 const [submissionNotes,setSubmissionNotes]=useState<Record<string,string>>({});
 const [notice,setNotice]=useState("");
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  const {data:agencyData,error:agencyError}=await sb.from("cyber_official_locations").select("id,name,address,phone,opening_hours,active").eq("auth_user_id",user.id).eq("active",true).maybeSingle();
  if(agencyError||!agencyData){setError(agencyError?.message||"Cet accès agence est désactivé ou non associé. Contactez la direction CYBER.");setLoading(false);return;}
  setAgency(agencyData);
  const [taskResult,messageResult]=await Promise.all([
   sb.from("cyber_work_assignments").select("id,task_title,instructions,status,due_at,created_at,submission_note,review_note").eq("official_location_id",agencyData.id).order("created_at",{ascending:false}),
   sb.from("cyber_official_location_messages").select("id,sender_user_id,body,created_at").eq("official_location_id",agencyData.id).order("created_at",{ascending:true}).limit(100)
  ]);
  if(taskResult.error)setError(taskResult.error.message);else setTasks(taskResult.data||[]);
  if(messageResult.error)setError(messageResult.error.message);else setMessages(messageResult.data||[]);
  setLoading(false);
 },[user.id]);
 useEffect(()=>{void load();},[load]);
 const statusLabel=(status:string)=>({assigned:"À réaliser",in_progress:"En cours",submitted:"Soumise à la direction",approved:"Validée par la direction",rejected:"À corriger",cancelled:"Annulée"} as Record<string,string>)[status]||status;
 const send=async()=>{
  if(!agency||!body.trim())return;
  setSending(true);setError("");setNotice("");
  const {error}=await sb.from("cyber_official_location_messages").insert({official_location_id:agency.id,sender_user_id:user.id,body:body.trim()});
  if(error)setError(error.message);else{setBody("");setNotice("Message envoyé à la direction CYBER.");await load();}
  setSending(false);
 };
 const submitTask=async(id:string)=>{const note=(submissionNotes[id]||"").trim();if(note.length<5){setError("Décrivez le travail réalisé en au moins 5 caractères.");return;}setSubmitting(id);setError("");setNotice("");const {error}=await sb.rpc("cyber_submit_work_assignment",{p_assignment_id:id,p_submission_note:note});if(error)setError(error.message);else{setSubmissionNotes(v=>({...v,[id]:""}));setNotice("Compte rendu envoyé. La mission attend la validation de la direction.");await load();}setSubmitting(null);};
 return <main className="screen management-hub-screen" style={{maxWidth:900,margin:"0 auto",width:"100%"}}>
  <header className="row between"><div><h1>Mon espace agence officielle</h1><p className="muted">{agency?.name||user.first_name||"Agence CYBER"}</p></div><button className="btn small second" onClick={()=>void sb.auth.signOut()}>Déconnexion</button></header>
  {error&&<div className="notice" role="alert">{error}</div>}{notice&&<div className="uptodate" role="status">{notice}</div>}
  {loading?<p className="muted">Chargement de votre espace…</p>:agency&&<>
   <section className="card"><h2>Informations de l’agence</h2><p>{agency.address}</p>{agency.phone&&<p>Téléphone : {agency.phone}</p>}{agency.opening_hours&&<p>Horaires : {agency.opening_hours}</p>}</section>
   <section className="card"><div className="row between"><h2>Missions attribuées</h2><button className="btn small second" onClick={()=>void load()}>Actualiser</button></div>{tasks.length===0?<p className="muted">Aucune mission attribuée pour le moment.</p>:tasks.map(task=><article className="card" key={task.id}><h3>{task.task_title}</h3><p>{task.instructions||"Aucune consigne supplémentaire."}</p><div className="row between"><span className="chip">{statusLabel(task.status)}</span><span className="small muted">{task.due_at?"Échéance : "+new Date(task.due_at).toLocaleString("fr-FR"):"Sans échéance"}</span></div>{task.submission_note&&<p className="small">Votre compte rendu : {task.submission_note}</p>}{task.review_note&&<p className="notice">Retour de la direction : {task.review_note}</p>}{["assigned","in_progress","rejected"].includes(task.status)&&<div className="field"><label>Compte rendu du travail réalisé</label><textarea rows={3} value={submissionNotes[task.id]||""} onChange={e=>setSubmissionNotes(v=>({...v,[task.id]:e.target.value}))} placeholder="Expliquez ce que votre agence a réalisé…"/><button className="btn small" disabled={submitting===task.id||(submissionNotes[task.id]||"").trim().length<5} onClick={()=>void submitTask(task.id)}>{submitting===task.id?"Envoi…":"Soumettre à la direction"}</button></div>}</article>)}</section>
   <section className="card"><h2>Contacter la direction CYBER</h2><p className="muted">Posez une question, signalez un problème ou échangez avec la direction au sujet de vos missions.</p><textarea rows={4} value={body} onChange={e=>setBody(e.target.value)} placeholder="Écrivez votre message…"/><button className="btn" disabled={sending||!body.trim()} onClick={()=>void send()}>{sending?"Envoi…":"Envoyer à la direction"}</button></section>
   <section className="card"><h2>Mes échanges</h2>{messages.length===0?<p className="muted">Aucun message pour le moment.</p>:messages.map(message=><article className="card" key={message.id}><p>{message.body}</p><span className="small muted">{message.sender_user_id===user.id?"Vous":"Direction CYBER"} · {new Date(message.created_at).toLocaleString("fr-FR")}</span></article>)}</section>
   <p className="small muted">Cet espace ne donne pas accès aux finances, aux autres agences, aux dossiers clients ni aux paramètres de direction.</p>
  </>}
 </main>;
}
