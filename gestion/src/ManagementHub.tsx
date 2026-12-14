import React, { useCallback, useEffect, useState } from "react";
import { sb, SUPABASE_URL, SUPABASE_ANON_KEY } from "./supabase";
import SupplierManagement from "./SupplierManagement";
import LoyaltyManagement from "./LoyaltyManagement";
import PartnerManagement from "./PartnerManagement";
import DeliveryManagement from "./DeliveryManagement";
import SubscriptionManagement from "./SubscriptionManagement";

type ModuleKey = "collaborators" | "partners" | "locations" | "suppliers" | "assignments" | "complaints" | "incidents" | "goals" | "campaigns" | "messages" | "agencyMessages" | "loyalty" | "delivery" | "subscriptions" | "audit" | "reports";
const modules: {key:ModuleKey;title:string;table:string;fields:{key:string;label:string;type?:string;required?:boolean;placeholder?:string}[];display:string[]}[] = [
 {key:"collaborators",title:"Collaborateurs",table:"cyber_collaborators",fields:[{key:"full_name",label:"Nom complet",required:true},{key:"phone",label:"Téléphone burkinabè",required:true,placeholder:"Ex. 70 00 00 00"},{key:"email",label:"E-mail (facultatif)",type:"email"},{key:"specialty",label:"Spécialité"},{key:"access_level",label:"Accès (operator, supervisor, finance_readonly)",placeholder:"operator"},{key:"initial_password",label:"Mot de passe provisoire (10 caractères minimum)",type:"password",required:true}],display:["full_name","phone","specialty","access_level","active"]},
 {key:"partners",title:"Partenaires indépendants",table:"cyber_partners",fields:[{key:"business_name",label:"Nom de l'entreprise",required:true},{key:"contact_name",label:"Personne à contacter"},{key:"phone",label:"Téléphone"},{key:"email",label:"E-mail",type:"email"},{key:"service_scope",label:"Services concernés"}],display:["business_name","contact_name","phone","service_scope","status"]},
 {key:"locations",title:"Agences officielles CYBER",table:"cyber_official_locations",fields:[{key:"name",label:"Nom de l'agence",required:true},{key:"address",label:"Adresse",required:true},{key:"phone",label:"Téléphone burkinabè",required:true,placeholder:"Ex. 70 00 00 00"},{key:"opening_hours",label:"Horaires"},{key:"initial_password",label:"Mot de passe provisoire (10 caractères minimum)",type:"password",required:true}],display:["name","address","phone","opening_hours","active"]},
 {key:"suppliers",title:"Fournisseurs",table:"cyber_suppliers",fields:[{key:"name",label:"Nom du fournisseur",required:true},{key:"contact_name",label:"Contact"},{key:"phone",label:"Téléphone"},{key:"email",label:"E-mail",type:"email"},{key:"supplied_items",label:"Produits ou services fournis"}],display:["name","contact_name","phone","supplied_items","active"]},
 {key:"assignments",title:"Missions et tâches",table:"cyber_work_assignments",fields:[{key:"task_title",label:"Titre de la mission",required:true},{key:"instructions",label:"Instructions"},{key:"order_id",label:"ID commande (facultatif)"},{key:"collaborator_id",label:"ID collaborateur (ou laisser vide)"},{key:"partner_id",label:"ID partenaire (ou laisser vide)"},{key:"official_location_id",label:"Agence officielle (facultatif)"},{key:"due_at",label:"Échéance",type:"datetime-local"}],display:["task_title","status","order_id","official_location_id","due_at","submission_note","review_note","submitted_at","reviewed_at"]},
 {key:"complaints",title:"Réclamations clients",table:"cyber_complaints",fields:[{key:"subject",label:"Objet",required:true},{key:"details",label:"Détails",required:true},{key:"order_id",label:"ID commande (facultatif)"},{key:"priority",label:"Priorité (low, normal, high, urgent)",placeholder:"normal"}],display:["subject","priority","status","created_at"]},
 {key:"incidents",title:"Incidents",table:"cyber_incidents",fields:[{key:"title",label:"Titre",required:true},{key:"details",label:"Description",required:true},{key:"severity",label:"Gravité (low, medium, high, critical)",placeholder:"medium"},{key:"impact",label:"Impact"},{key:"corrective_action",label:"Action corrective"}],display:["title","severity","status","created_at"]},
 {key:"goals",title:"Objectifs et performances",table:"cyber_goals",fields:[{key:"title",label:"Objectif",required:true},{key:"description",label:"Description"},{key:"metric",label:"Indicateur",required:true},{key:"target_value",label:"Valeur cible",type:"number",required:true},{key:"current_value",label:"Valeur actuelle",type:"number"},{key:"unit",label:"Unité",placeholder:"FCFA"},{key:"starts_on",label:"Date de début",type:"date"},{key:"ends_on",label:"Date de fin",type:"date"}],display:["title","metric","current_value","target_value","unit","status"]},
 {key:"campaigns",title:"Promotions et campagnes",table:"cyber_campaigns",fields:[{key:"title",label:"Nom de campagne",required:true},{key:"channel",label:"Canal",placeholder:"multi"},{key:"message",label:"Message"},{key:"starts_at",label:"Début",type:"datetime-local"},{key:"ends_at",label:"Fin",type:"datetime-local"},{key:"budget_fcfa",label:"Budget FCFA",type:"number"}],display:["title","channel","budget_fcfa","status","starts_at"]},
 {key:"messages",title:"Messages des collaborateurs",table:"cyber_collaborator_messages",fields:[{key:"collaborator_id",label:"Collaborateur"},{key:"body",label:"Message",required:true}],display:["collaborator_id","sender_user_id","body","created_at"]},
 {key:"agencyMessages",title:"Messages des agences officielles",table:"cyber_official_location_messages",fields:[{key:"official_location_id",label:"Agence officielle"},{key:"body",label:"Message",required:true}],display:["official_location_id","sender_user_id","body","created_at"]},
 {key:"loyalty",title:"Programme de fidélité",table:"",fields:[],display:[]},
 {key:"subscriptions",title:"Abonnements Freemium",table:"",fields:[],display:[]},
 {key:"audit",title:"Journal des activités sensibles",table:"cyber_audit_logs",fields:[],display:["created_at","actor_id","action","entity_type","entity_id","details"]},
 {key:"delivery",title:"Livraisons",table:"",fields:[],display:[]},
 {key:"reports",title:"Rapports de gestion",table:"",fields:[],display:[]}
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
 const [accountPasswords,setAccountPasswords]=useState<Record<string,string>>({});
 const [provisioning,setProvisioning]=useState<string|null>(null);
 const [collaboratorOptions,setCollaboratorOptions]=useState<{id:string;full_name:string}[]>([]);
 const [agencyOptions,setAgencyOptions]=useState<{id:string;name:string}[]>([]);
 const [orderOptions,setOrderOptions]=useState<{id:string;number:string;status:string}[]>([]);
 const [reviewNotes,setReviewNotes]=useState<Record<string,string>>({});
 const [agencyPasswords,setAgencyPasswords]=useState<Record<string,string>>({});
 const [provisioningAgency,setProvisioningAgency]=useState<string|null>(null);
 const [reportSummary,setReportSummary]=useState<Record<string,number>|null>(null);
 const [reportFrom,setReportFrom]=useState("");
 const [reportTo,setReportTo]=useState("");
 const [backupBusy,setBackupBusy]=useState(false);
 const current=modules.find(m=>m.key===active)!;
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  if(current.key==="loyalty"||current.key==="delivery"||current.key==="subscriptions"){setRows([]);setLoading(false);return;}
  if(current.key==="reports"){
   const {data,error}=await sb.rpc("cyber_admin_summary",{p_from:reportFrom||null,p_to:reportTo||null});
   if(error){setError(error.message);setReportSummary(null);}else setReportSummary((data||{}) as Record<string,number>);
   setRows([]);setLoading(false);return;
  }
  const {data,error}=await sb.from(current.table).select("*").order("created_at",{ascending:false}).limit(100);
  if(error)setError(error.message);else setRows(data||[]);
  if(current.key==="messages"||current.key==="assignments"||current.key==="agencyMessages"){
   const {data:people, error:peopleError}=await sb.from("cyber_collaborators").select("id,full_name").order("full_name");
   if(peopleError)setError(peopleError.message);else setCollaboratorOptions(people||[]);
  }
  if(current.key==="agencyMessages"){
   const {data:agencyPeople,error:agencyPeopleError}=await sb.from("cyber_official_locations").select("id,name").eq("active",true).order("name");
   if(agencyPeopleError)setError(agencyPeopleError.message);else setAgencyOptions(agencyPeople||[]);
  }
  if(current.key==="assignments"){
   const [agenciesResult,ordersResult]=await Promise.all([
    sb.from("cyber_official_locations").select("id,name").eq("active",true).order("name"),
    sb.from("orders").select("id,number,status").not("status","in","(terminee,annulee)").order("created_at",{ascending:false}).limit(100)
   ]);
   if(agenciesResult.error)setError(agenciesResult.error.message);else setAgencyOptions(agenciesResult.data||[]);
   if(ordersResult.error)setError(ordersResult.error.message);else setOrderOptions(ordersResult.data||[]);
  }
  setLoading(false);
 },[current.table,current.key,reportFrom,reportTo]);
 useEffect(()=>{void load();setValues({});setNotice("");},[load]);
 const save=async()=>{
  const payload:Record<string,unknown>={};
  current.fields.forEach(f=>{if(f.key==="initial_password")return;const raw=(values[f.key]??"").trim();if(!raw)return;
   if(["target_value","current_value","budget_fcfa"].includes(f.key))payload[f.key]=Number(raw);
   else if(["due_at","starts_at","ends_at"].includes(f.key))payload[f.key]=new Date(raw).toISOString();
   else payload[f.key]=raw;
  });
  if(current.key==="assignments"&&[payload.collaborator_id,payload.partner_id,payload.official_location_id].filter(Boolean).length!==1){setError("Une mission doit être attribuée à un seul destinataire : collaborateur, partenaire ou agence officielle.");return;}
  if(current.key==="collaborators"){
   const digits=String(payload.phone||"").replace(/\D/g,"");
   if(digits.length!==8&&!(digits.length===11&&digits.startsWith("226"))){setError("Saisissez un numéro burkinabè valide : 8 chiffres, ou +226 suivi des 8 chiffres.");return;}
   payload.phone="+226"+digits.slice(-8);
  }
  if(current.key==="partners")payload.is_official_branch=false;
  if(current.key==="messages"||current.key==="agencyMessages")payload.sender_user_id=userId;
  else if(current.key==="assignments")payload.assigned_by=userId;
  else payload.created_by=userId;
  setSaving(true);setError("");setNotice("");
  const {data,error}=await sb.from(current.table).insert(payload).select("id").single();
  if(error)setError(error.message);else{
   const initialPassword=values.initial_password||"";
   if((current.key==="collaborators"||current.key==="locations")&&initialPassword){
    const {data:{session}}=await sb.auth.getSession();
    if(!session?.access_token)setError("Fiche enregistrée, mais session expirée. Reconnectez-vous pour créer l’accès.");
    else{
     const isAgency=current.key==="locations";
     const endpoint=isAgency?"official-agency-provision":"collaborator-provision";
     const body=isAgency?{location_id:data.id,password:initialPassword}:{collaborator_id:data.id,password:initialPassword};
     const response=await fetch(SUPABASE_URL+"/functions/v1/"+endpoint,{method:"POST",headers:{Authorization:"Bearer "+session.access_token,apikey:SUPABASE_ANON_KEY,"Content-Type":"application/json"},body:JSON.stringify(body)});
     const result=await response.json().catch(()=>({}));
     if(!response.ok)setError("Fiche enregistrée, mais compte non créé : "+(result.error||"réessayez depuis la fiche."));
     else setNotice("Fiche et compte créés. Communiquez le téléphone et le mot de passe provisoire en privé.");
    }
   }else setNotice("Enregistrement effectué.");
   setValues({});await load();
  }
  setSaving(false);
 };
 const createAgencyAccess=async(row:Record<string,any>)=>{
  const password=agencyPasswords[row.id]||"";
  if(!row.phone){setError("Ajoutez d’abord le numéro de téléphone de l’agence.");return;}
  if(password.length<10){setError("Le mot de passe provisoire doit contenir au moins 10 caractères.");return;}
  const {data:{session}}=await sb.auth.getSession();
  if(!session?.access_token){setError("Session administrateur expirée. Reconnectez-vous.");return;}
  setProvisioningAgency(row.id);setError("");setNotice("");
  try{
   const response=await fetch(SUPABASE_URL+"/functions/v1/official-agency-provision",{method:"POST",headers:{Authorization:"Bearer "+session.access_token,apikey:SUPABASE_ANON_KEY,"Content-Type":"application/json"},body:JSON.stringify({location_id:row.id,password})});
   const result=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(result.error||"Impossible de créer le compte de l’agence.");
   setNotice("Accès de l’agence créé. Communiquez son numéro et son mot de passe provisoire en privé.");
   setAgencyPasswords(v=>({...v,[row.id]:""}));await load();
  }catch(e:any){setError(e.message||"Erreur lors de la création du compte agence.");}
  finally{setProvisioningAgency(null);}
 };
 const createCollaboratorAccess=async(row:Record<string,any>)=>{
  const password=accountPasswords[row.id]||"";
  if(!row.phone){setError("Ajoutez d’abord le numéro de téléphone du collaborateur.");return;}
  if(password.length<10){setError("Le mot de passe provisoire doit contenir au moins 10 caractères.");return;}
  const {data:{session}}=await sb.auth.getSession();
  if(!session?.access_token){setError("Session administrateur expirée. Reconnectez-vous.");return;}
  setProvisioning(row.id);setError("");setNotice("");
  try{
   const response=await fetch(SUPABASE_URL+"/functions/v1/collaborator-provision",{method:"POST",headers:{Authorization:"Bearer "+session.access_token,apikey:SUPABASE_ANON_KEY,"Content-Type":"application/json"},body:JSON.stringify({collaborator_id:row.id,password})});
   const result=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(result.error||"Impossible de créer le compte collaborateur.");
   setNotice("Compte collaborateur créé. Communiquez-lui son numéro et son mot de passe provisoire en privé.");
   setAccountPasswords(v=>({...v,[row.id]:""}));await load();
  }catch(e:any){setError(e.message||"Erreur lors de la création du compte.");}
  finally{setProvisioning(null);}
 };
 const exportCsv=()=>{
  if(active==="reports"&&reportSummary){
   const csv="\uFEFF"+[["Indicateur","Valeur"],...Object.entries(reportSummary)].map(row=>row.map(value=>'"'+String(value??"").replace(/"/g,'""')+'"').join(";")).join("\n");
   const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const link=document.createElement("a");link.href=url;link.download="cyber-rapport-"+new Date().toISOString().slice(0,10)+".csv";link.click();URL.revokeObjectURL(url);return;
  }
  if(!rows.length){setError("Aucune donnée à exporter.");return;}
  const keys=Array.from(new Set(rows.flatMap(row=>Object.keys(row))));
  const cell=(value:unknown)=>'"'+String(value===null||value===undefined?"":typeof value==="object"?JSON.stringify(value):value).replace(/"/g,'""')+'"';
  const csv="\uFEFF"+[keys.map(cell).join(";"),...rows.map(row=>keys.map(key=>cell(row[key])).join(";"))].join("\n");
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
  const link=document.createElement("a");link.href=url;link.download="cyber-"+active+"-"+new Date().toISOString().slice(0,10)+".csv";link.click();URL.revokeObjectURL(url);
 };
 const exportBackup=async()=>{
  if(!window.confirm("Créer une sauvegarde locale des données CYBER ? Le fichier contiendra des informations confidentielles. Conservez-le dans un emplacement sûr. Les documents, images, audios et comptes de connexion ne sont pas inclus."))return;
  setBackupBusy(true);setError("");setNotice("");
  const backupTables:{name:string;columns?:string}[]=[
   {name:"profiles",columns:"id,role,first_name,last_name,phone,email,created_at,archived_at"},
   {name:"services"},{name:"orders"},{name:"order_items"},{name:"order_files"},{name:"payments"},{name:"messages"},
   {name:"news"},{name:"ads"},{name:"promotions"},{name:"expenses"},{name:"expense_approval_requests"},
   {name:"wallet_entries"},{name:"wallet_withdrawal_requests"},{name:"cyber_collaborators"},
   {name:"cyber_official_locations"},{name:"cyber_partners"},{name:"cyber_suppliers"},
   {name:"cyber_work_assignments"},{name:"cyber_complaints"},{name:"cyber_incidents"},
   {name:"cyber_goals"},{name:"cyber_campaigns"},{name:"cyber_collaborator_messages"},{name:"cyber_audit_logs"},{name:"app_settings"}
  ];
  try{
   const tables:Record<string,unknown[]>={};
   for(const table of backupTables){
    const all:unknown[]=[];let offset=0;const pageSize=500;
    for(;;){
     const {data,error}=await sb.from(table.name).select(table.columns||"*").range(offset,offset+pageSize-1);
     if(error)throw new Error("Sauvegarde interrompue sur "+table.name+" : "+error.message);
     const page=data||[];all.push(...page);if(page.length<pageSize)break;offset+=pageSize;
    }
    tables[table.name]=all;
   }
   const payload={format:"CYBER_GESTION_BACKUP",version:1,exported_at:new Date().toISOString(),project_ref:SUPABASE_URL.split("//")[1]?.split(".")[0]||"unknown",tables};
   const blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json;charset=utf-8"});
   const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download="cyber-sauvegarde-"+new Date().toISOString().slice(0,10)+".json";link.click();URL.revokeObjectURL(url);
   setNotice("Sauvegarde des données téléchargée. Vérifiez que le fichier apparaît bien dans vos téléchargements.");
  }catch(e:any){setError(e?.message||"La sauvegarde n’a pas pu être créée.");}
  finally{setBackupBusy(false);}
 };
 const updateStatus=async(row:Record<string,any>,status:string)=>{
  if(active==="assignments"&&["approved","rejected"].includes(status)&&row.status!=="submitted"){setError("La mission doit d’abord être soumise par son destinataire.");return;}
  const reviewNote=(reviewNotes[row.id]||"").trim();
  if(active==="assignments"&&status==="rejected"&&reviewNote.length<3){setError("Indiquez un motif de refus d’au moins 3 caractères.");return;}
  const stamp=new Date().toISOString();const patch:Record<string,unknown>={status,updated_at:stamp};if(active==="assignments"&&status==="approved"){patch.approved_by=userId;patch.approved_at=stamp;patch.review_note=reviewNote||null;}if(active==="assignments"&&status==="rejected"){patch.approved_by=null;patch.approved_at=null;patch.review_note=reviewNote;}const {error}=await sb.from(current.table).update(patch).eq("id",row.id);
  if(error)setError(error.message);else{
   setNotice("Statut mis à jour.");await load();
  }
 };
 return <div className="screen management-hub-screen">
  <h1>Gestion de l'organisation</h1><p className="muted">Collaborateurs, partenaires, opérations et suivi interne. Les partenaires restent indépendants et ne sont jamais des agences officielles CYBER.</p>
  <nav className="org-module-nav" aria-label="Modules de gestion">
   {modules.map(m=><button key={m.key} className={"org-module-button "+(active===m.key?"on":"")} onClick={()=>setActive(m.key)}>{m.title}</button>)}
  </nav>
  {active==="suppliers"&&<SupplierManagement userId={userId}/>}
  {active==="partners"&&<PartnerManagement userId={userId}/>}
  {active==="loyalty"&&<LoyaltyManagement userId={userId}/>}
  {active==="delivery"&&<DeliveryManagement userId={userId}/>}
  {active==="subscriptions"&&<SubscriptionManagement userId={userId}/>}
  {active==="reports"&&<section className="org-form-panel">
   <h2>Rapport d’activité CYBER</h2>
   <p className="muted">Les chiffres sont calculés à partir des commandes, paiements confirmés, dépenses et opérations enregistrées dans la base.</p>
   <div className="row" style={{gap:10,flexWrap:"wrap"}}><div className="field grow"><label>Du</label><input type="date" value={reportFrom} onChange={e=>setReportFrom(e.target.value)}/></div><div className="field grow"><label>Au</label><input type="date" value={reportTo} onChange={e=>setReportTo(e.target.value)}/></div></div>
   {reportFrom&&reportTo&&reportFrom>reportTo&&<div className="notice" role="alert">La date de début doit précéder la date de fin.</div>}
   <button className="btn" disabled={loading||!!(reportFrom&&reportTo&&reportFrom>reportTo)} onClick={()=>void load()}>Actualiser le rapport</button>
   {loading?<p className="muted">Calcul du rapport…</p>:reportSummary&&<div className="org-report-grid">
    {[["orders_total","Commandes"],["orders_open","Commandes en cours"],["orders_completed","Commandes terminées"],["orders_cancelled","Commandes annulées"],["revenue_confirmed_fcfa","Recettes confirmées (FCFA)"],["expenses_fcfa","Dépenses (FCFA)"],["payments_pending","Paiements à vérifier"],["clients_active","Clients actifs"],["clients_archived","Clients archivés"],["missions_submitted","Missions à examiner"],["missions_approved","Missions approuvées"],["complaints_open","Réclamations ouvertes"],["incidents_open","Incidents ouverts"],["audit_events","Événements journalisés"]].map(([key,label])=><div className="org-record-card" key={key}><div className="muted small">{label}</div><strong>{key.endsWith("_fcfa")?Number(reportSummary[key]||0).toLocaleString("fr-FR")+" FCFA":Number(reportSummary[key]||0).toLocaleString("fr-FR")}</strong></div>)}
    <div className="org-record-card"><div className="muted small">Solde net de la période</div><strong>{(Number(reportSummary.revenue_confirmed_fcfa||0)-Number(reportSummary.expenses_fcfa||0)).toLocaleString("fr-FR")} FCFA</strong></div>
   </div>}
   <div className="org-account-panel"><h3>Sauvegarde des données</h3><p className="small muted">Télécharge un fichier JSON des principales données de gestion. Les fichiers joints (documents, images, audios), les comptes de connexion et les secrets techniques ne sont pas inclus : ce fichier est une copie des données, pas une restauration complète.</p><button className="btn second" disabled={backupBusy} onClick={()=>void exportBackup()}>{backupBusy?"Préparation de la sauvegarde…":"Télécharger une sauvegarde JSON"}</button></div>
   <p className="small muted">Le rapport respecte les accès administrateur de la base. Les recettes correspondent uniquement aux paiements confirmés.</p>
  </section>}
  {active!=="suppliers"&&active!=="partners"&&active!=="loyalty"&&current.fields.length>0&&<section className="org-form-panel">
   <h2>Ajouter : {current.title}</h2>
   {current.fields.map(f=><div className="field" key={f.key}><label>{f.label}</label>{current.key==="messages"&&f.key==="collaborator_id"||current.key==="assignments"&&f.key==="collaborator_id"?<select required={current.key==="messages"} value={values[f.key]||""} onChange={e=>setValues(v=>({...v,[f.key]:e.target.value}))}><option value="">Choisir un collaborateur</option>{collaboratorOptions.map(person=><option key={person.id} value={person.id}>{person.full_name}</option>)}</select>:current.key==="agencyMessages"&&f.key==="official_location_id"?<select required value={values[f.key]||""} onChange={e=>setValues(v=>({...v,[f.key]:e.target.value}))}><option value="">Choisir une agence officielle</option>{agencyOptions.map(agency=><option key={agency.id} value={agency.id}>{agency.name}</option>)}</select>:current.key==="assignments"&&f.key==="official_location_id"?<select value={values[f.key]||""} onChange={e=>setValues(v=>({...v,[f.key]:e.target.value}))}><option value="">Choisir une agence officielle</option>{agencyOptions.map(agency=><option key={agency.id} value={agency.id}>{agency.name}</option>)}</select>:current.key==="assignments"&&f.key==="order_id"?<select value={values[f.key]||""} onChange={e=>setValues(v=>({...v,[f.key]:e.target.value}))}><option value="">Aucune commande liée</option>{orderOptions.map(order=><option key={order.id} value={order.id}>#{order.number} · {order.status}</option>)}</select>:<input type={f.type||"text"} required={f.required} placeholder={f.placeholder||""} value={values[f.key]||""} onChange={e=>setValues(v=>({...v,[f.key]:e.target.value}))}/>}</div>)}
   <button className="btn" disabled={saving||current.fields.some(f=>f.required&&!(values[f.key]||"").trim())} onClick={()=>void save()}>{saving?"Enregistrement…":"Enregistrer"}</button>
  </section>}
  {active!=="reports"&&active!=="suppliers"&&active!=="partners"&&active!=="loyalty"&&active!=="delivery"&&active!=="subscriptions"&&<div className="org-list-heading"><h2>{current.title}</h2><div className="row"><button className="btn small second" onClick={exportCsv} disabled={!rows.length}>Exporter CSV</button><button className="btn small second" onClick={()=>void load()} disabled={loading}>Actualiser</button></div></div>}
  {active==="reports"&&<div className="org-list-heading"><h2>Export du rapport</h2><button className="btn small second" onClick={exportCsv} disabled={!reportSummary}>Exporter CSV</button></div>}
  {error&&<div className="notice" role="alert">{error}</div>}{notice&&<div className="uptodate" role="status">{notice}</div>}
  {active!=="reports"&&active!=="suppliers"&&active!=="partners"&&active!=="loyalty"&&active!=="delivery"&&active!=="subscriptions"&&(loading?<p className="muted">Chargement…</p>:rows.length===0?<div className="empty">Aucun enregistrement pour le moment.</div>:rows.map(row=><article className="org-record-card" key={row.id}>
   {current.display.map(key=><div className="org-data-row" key={key}><span className="muted small">{key.replaceAll("_"," ")}</span><b style={{textAlign:"right",maxWidth:"65%",overflowWrap:"anywhere"}}>{active==="messages"&&key==="collaborator_id"?(collaboratorOptions.find(person=>person.id===row[key])?.full_name||human(row[key])):human(row[key])}</b></div>)}
   {active==="locations"&&<div className="org-account-panel">
    {row.auth_user_id?<p className="small" style={{color:"#16834a",fontWeight:700}}>Compte agence déjà créé</p>:<>
     <label className="small">Mot de passe provisoire (10 caractères minimum)</label>
     <input type="password" autoComplete="new-password" value={agencyPasswords[row.id]||""} onChange={e=>setAgencyPasswords(v=>({...v,[row.id]:e.target.value}))} placeholder="Mot de passe provisoire" />
     <button className="btn small" disabled={provisioningAgency===row.id||row.active===false} onClick={()=>void createAgencyAccess(row)}>{provisioningAgency===row.id?"Création du compte…":"Créer l’accès de l’agence"}</button>
    </>}
   </div>}
   {active==="collaborators"&&<div className="org-account-panel">
    {row.auth_user_id?<p className="small" style={{color:"#16834a",fontWeight:700}}>Compte de connexion déjà créé</p>:<>
     <label className="small">Mot de passe provisoire (10 caractères minimum)</label>
     <input type="password" autoComplete="new-password" value={accountPasswords[row.id]||""} onChange={e=>setAccountPasswords(v=>({...v,[row.id]:e.target.value}))} placeholder="Mot de passe provisoire" />
     <button className="btn small" disabled={provisioning===row.id||row.active===false} onClick={()=>void createCollaboratorAccess(row)}>{provisioning===row.id?"Création du compte…":"Créer son accès avec son téléphone"}</button>
    </>}
   </div>}
   {["collaborators","locations","suppliers"].includes(active)&&<button className="btn small second" onClick={async()=>{const next=row.active===false;setError("");setNotice("");try{const {data:{session}}=await sb.auth.getSession();if(!session?.access_token)throw new Error("Session administrateur expirée. Reconnectez-vous.");const response=await fetch(SUPABASE_URL+"/functions/v1/official-access-toggle",{method:"POST",headers:{Authorization:"Bearer "+session.access_token,apikey:SUPABASE_ANON_KEY,"Content-Type":"application/json"},body:JSON.stringify({record_type:active==="collaborators"?"collaborator":active==="locations"?"agency":"supplier",record_id:row.id,active:next})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||"Impossible de modifier cet accès.");setNotice(next?"Accès réactivé. La personne peut de nouveau se connecter.":"Compte désactivé : la connexion est bloquée.");await load();}catch(e:any){setError(e.message||"Erreur lors de la modification de l’accès.");}}}>{row.active===false?"Réactiver":"Désactiver"}</button>}
   {["partners"].includes(active)&&<button className="btn small second" onClick={()=>void updateStatus(row,row.status==="active"?"paused":"active")}>{row.status==="active"?"Suspendre":"Réactiver"}</button>}
   {active==="assignments"&&row.status==="submitted"&&<div className="org-account-panel"><label className="small">Retour de la direction (obligatoire en cas de refus)</label><textarea rows={2} value={reviewNotes[row.id]||""} onChange={e=>setReviewNotes(v=>({...v,[row.id]:e.target.value}))} placeholder="Votre commentaire après vérification…"/><div className="row"><button className="btn small" onClick={()=>void updateStatus(row,"approved")}>Approuver la mission</button><button className="btn small second" onClick={()=>void updateStatus(row,"rejected")}>Demander une correction</button></div></div>}
    {active==="assignments"&&["assigned","rejected"].includes(row.status)&&<button className="btn small second" onClick={()=>void updateStatus(row,"in_progress")}>Remettre en cours</button>}
    {active==="assignments"&&["assigned","in_progress","rejected"].includes(row.status)&&<button className="btn small second" onClick={()=>void updateStatus(row,"cancelled")}>Annuler la mission</button>}
    {["complaints","incidents","goals","campaigns"].includes(active)&&<div className="row" style={{flexWrap:"wrap"}}>{(active==="complaints"?["investigating","resolved","closed"]:active==="incidents"?["investigating","resolved","closed"]:active==="goals"?["achieved","paused","cancelled"]:["scheduled","active","completed","cancelled"]).map(st=><button key={st} className="btn small second" onClick={()=>void updateStatus(row,st)}>{st}</button>)}</div>}
  </article>))}
  <p className="small muted">Les données de ce module sont accessibles uniquement aux comptes administrateurs autorisés par les règles de sécurité de la base.</p>
 </div>;
}
