import React, { useCallback, useEffect, useState } from "react";
import { sb } from "./supabase";

type ModuleKey = "collaborators" | "partners" | "locations" | "suppliers" | "assignments" | "complaints" | "incidents" | "goals" | "campaigns" | "audit";
const modules: {key:ModuleKey;title:string;table:string;fields:{key:string;label:string;type?:string;required?:boolean;placeholder?:string}[];display:string[]}[] = [
 {key:"collaborators",title:"Collaborateurs",table:"cyber_collaborators",fields:[{key:"full_name",label:"Nom complet",required:true},{key:"phone",label:"Téléphone"},{key:"email",label:"E-mail",type:"email"},{key:"specialty",label:"Spécialité"},{key:"access_level",label:"Accès (operator, supervisor, finance_readonly)",placeholder:"operator"}],display:["full_name","phone","specialty","access_level","active"]},
 {key:"partners",title:"Partenaires indépendants",table:"cyber_partners",fields:[{key:"business_name",label:"Nom de l'entreprise",required:true},{key:"contact_name",label:"Personne à contacter"},{key:"phone",label:"Téléphone"},{key:"email",label:"E-mail",type:"email"},{key:"service_scope",label:"Services concernés"}],display:["business_name","contact_name","phone","service_scope","status"]},
 {key:"locations",title:"Agences officielles CYBER",table:"cyber_official_locations",fields:[{key:"name",label:"Nom de l'agence",required:true},{key:"address",label:"Adresse",required:true},{key:"phone",label:"Téléphone"},{key:"opening_hours",label:"Horaires"}],display:["name","address","phone","opening_hours","active"]},
 {key:"suppliers",title:"Fournisseurs",table:"cyber_suppliers",fields:[{key:"name",label:"Nom du fournisseur",required:true},{key:"contact_name",label:"Contact"},{key:"phone",label:"Téléphone"},{key:"email",label:"E-mail",type:"email"},{key:"supplied_items",label:"Produits ou services fournis"}],display:["name","contact_name","phone","supplied_items","active"]},
 {key:"assignments",title:"Missions et tâches",table:"cyber_work_assignments",fields:[{key:"task_title",label:"Titre de la mission",required:true},{key:"instructions",label:"Instructions"},{key:"order_id",label:"ID commande (facultatif)"},{key:"collaborator_id",label:"ID collaborateur (ou laisser vide)"},{key:"partner_id",label:"ID partenaire (ou laisser vide)"},{key:"due_at",label:"Échéance",type:"datetime-local"}],display:["task_title","status","order_id","due_at"]},
 {key:"complaints",title:"Réclamations clients",table:"cyber_complaints",fields:[{key:"subject",label:"Objet",required:true},{key:"details",label:"Détails",required:true},{key:"order_id",label:"ID commande (facultatif)"},{key:"priority",label:"Priorité (low, normal, high, urgent)",placeholder:"normal"}],display:["subject","priority","status","created_at"]},
 {key:"incidents",title:"Incidents",table:"cyber_incidents",fields:[{key:"title",label:"Titre",required:true},{key:"details",label:"Description",required:true},{key:"severity",label:"Gravité (low, medium, high, critical)",placeholder:"medium"},{key:"impact",label:"Impact"},{key:"corrective_action",label:"Action corrective"}],display:["title","severity","status","created_at"]},
 {key:"goals",title:"Objectifs et performances",table:"cyber_goals",fields:[{key:"title",label:"Objectif",required:true},{key:"description",label:"Description"},{key:"metric",label:"Indicateur",required:true},{key:"target_value",label:"Valeur cible",type:"number",required:true},{key:"current_value",label:"Valeur actuelle",type:"number"},{key:"unit",label:"Unité",placeholder:"FCFA"},{key:"starts_on",label:"Date de début",type:"date"},{key:"ends_on",label:"Date de fin",type:"date"}],display:["title","metric","current_value","target_value","unit","status"]},
 {key:"campaigns",title:"Promotions et campagnes",table:"cyber_campaigns",fields:[{key:"title",label:"Nom de campagne",required:true},{key:"channel",label:"Canal",placeholder:"multi"},{key:"message",label:"Message"},{key:"starts_at",label:"Début",type:"datetime-local"},{key:"ends_at",label:"Fin",type:"datetime-local"},{key:"budget_fcfa",label:"Budget FCFA",type:"number"}],display:["title","channel","budget_fcfa","status","starts_at"]},
 {key:"audit",title:"Journal des activités sensibles",table:"cyber_audit_logs",fields:[],display:["created_at","actor_id","action","entity_type","entity_id","details"]}
];
const human=(v:unknown)=>v===null||v===undefined||v===""?"—":typeof v==="object"?JSON.stringify(v):String(v);
export default function ManagementHub({userId}:{userId:string}) {
 const [active,setActive]=useState<ModuleKey>("collaborators");
 const [rows,setRows]=useState<Record<string,any>[]>([]);
 const [values,setValues]=useState<Record<string,string>>({});
 const [loading,setLoading]=useState(false);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const current=modules.find(m=>m.key===active)!;
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  const {data,error}=await sb.from(current.table).select("*").order("created_at",{ascending:false}).limit(100);
  if(error)setError(error.message);else setRows(data||[]);
  setLoading(false);
 },[current.table]);
 useEffect(()=>{void load();setValues({});setNotice("");},[load]);
 const save=async()=>{
  const payload:Record<string,unknown>={};
  current.fields.forEach(f=>{const raw=(values[f.key]??"").trim();if(!raw)return;
   if(["target_value","current_value","budget_fcfa"].includes(f.key))payload[f.key]=Number(raw);
   else if(["due_at","starts_at","ends_at"].includes(f.key))payload[f.key]=new Date(raw).toISOString();
   else payload[f.key]=raw;
  });
  if(current.key==="assignments"&&!payload.collaborator_id&&!payload.partner_id){setError("Indiquez un collaborateur ou un partenaire.");return;}
  if(current.key==="assignments"&&payload.collaborator_id&&payload.partner_id){setError("Une mission est attribuée soit à un collaborateur, soit à un partenaire.");return;}
  if(current.key==="partners")payload.is_official_branch=false;
  payload.created_by=userId;
  setSaving(true);setError("");setNotice("");
  const {data,error}=await sb.from(current.table).insert(payload).select("id").single();
  if(error)setError(error.message);else{
   await sb.from("cyber_audit_logs").insert({actor_id:userId,action:"create",entity_type:current.table,entity_id:String(data.id),details:{fields:Object.keys(payload)}});
   setNotice("Enregistrement effectué.");setValues({});await load();
  }
  setSaving(false);
 };
 const exportCsv=()=>{
  if(!rows.length){setError("Aucune donnée à exporter.");return;}
  const keys=Array.from(new Set(rows.flatMap(row=>Object.keys(row))));
  const cell=(value:unknown)=>'"'+String(value===null||value===undefined?"":typeof value==="object"?JSON.stringify(value):value).replace(/"/g,'""')+'"';
  const csv="\uFEFF"+[keys.map(cell).join(";"),...rows.map(row=>keys.map(key=>cell(row[key])).join(";"))].join("\n");
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
  const link=document.createElement("a");link.href=url;link.download="cyber-"+active+"-"+new Date().toISOString().slice(0,10)+".csv";link.click();URL.revokeObjectURL(url);
 };
 const updateStatus=async(row:Record<string,any>,status:string)=>{
  const stamp=new Date().toISOString();const patch:Record<string,unknown>={status,updated_at:stamp};if(active==="assignments"&&status==="approved"){patch.approved_by=userId;patch.approved_at=stamp;}const {error}=await sb.from(current.table).update(patch).eq("id",row.id);
  if(error)setError(error.message);else{
   await sb.from("cyber_audit_logs").insert({actor_id:userId,action:"status_change",entity_type:current.table,entity_id:String(row.id),details:{status}});
   setNotice("Statut mis à jour.");await load();
  }
 };
 return <div className="screen management-hub-screen">
  <h1>Gestion de l'organisation</h1><p className="muted">Collaborateurs, partenaires, opérations et suivi interne. Les partenaires restent indépendants et ne sont jamais des agences officielles CYBER.</p>
  <div className="chips" style={{display:"flex",flexWrap:"wrap",gap:8}}>
   {modules.map(m=><button key={m.key} className={"chip "+(active===m.key?"on":"")} onClick={()=>setActive(m.key)}>{m.title}</button>)}
  </div>
  {current.fields.length>0&&<section className="card">
   <h2>Ajouter : {current.title}</h2>
   {current.fields.map(f=><div className="field" key={f.key}><label>{f.label}</label><input type={f.type||"text"} required={f.required} placeholder={f.placeholder||""} value={values[f.key]||""} onChange={e=>setValues(v=>({...v,[f.key]:e.target.value}))}/></div>)}
   <button className="btn" disabled={saving||current.fields.some(f=>f.required&&!(values[f.key]||"").trim())} onClick={()=>void save()}>{saving?"Enregistrement…":"Enregistrer"}</button>
  </section>}
  <div className="row between" style={{flexWrap:"wrap"}}><h2>{current.title}</h2><div className="row"><button className="btn small second" onClick={exportCsv} disabled={!rows.length}>Exporter CSV</button><button className="btn small second" onClick={()=>void load()} disabled={loading}>Actualiser</button></div></div>
  {error&&<div className="notice" role="alert">{error}</div>}{notice&&<div className="uptodate" role="status">{notice}</div>}
  {loading?<p className="muted">Chargement…</p>:rows.length===0?<div className="empty">Aucun enregistrement pour le moment.</div>:rows.map(row=><article className="card" key={row.id}>
   {current.display.map(key=><div className="row between" key={key}><span className="muted small">{key.replaceAll("_"," ")}</span><b style={{textAlign:"right",maxWidth:"65%",overflowWrap:"anywhere"}}>{human(row[key])}</b></div>)}
   {["collaborators","locations","suppliers"].includes(active)&&<button className="btn small second" onClick={async()=>{const next=row.active===false;const {error}=await sb.from(current.table).update({active:next,updated_at:new Date().toISOString()}).eq("id",row.id);if(error)setError(error.message);else{await sb.from("cyber_audit_logs").insert({actor_id:userId,action:next?"reactivate":"deactivate",entity_type:current.table,entity_id:String(row.id),details:{active:next}});setNotice(next?"Enregistrement réactivé.":"Enregistrement désactivé.");await load();}}}>{row.active===false?"Réactiver":"Désactiver"}</button>}
   {["partners"].includes(active)&&<button className="btn small second" onClick={()=>void updateStatus(row,row.status==="active"?"paused":"active")}>{row.status==="active"?"Suspendre":"Réactiver"}</button>}
   {["assignments","complaints","incidents","goals","campaigns"].includes(active)&&<div className="row" style={{flexWrap:"wrap"}}>{(active==="assignments"?["in_progress","submitted","approved","rejected","cancelled"]:active==="complaints"?["investigating","resolved","closed"]:active==="incidents"?["investigating","resolved","closed"]:active==="goals"?["achieved","paused","cancelled"]:["scheduled","active","completed","cancelled"]).map(st=><button key={st} className="btn small second" onClick={()=>void updateStatus(row,st)}>{st}</button>)}</div>}
  </article>)}
  <p className="small muted">Les données de ce module sont accessibles uniquement aux comptes administrateurs autorisés par les règles de sécurité de la base.</p>
 </div>;
}
