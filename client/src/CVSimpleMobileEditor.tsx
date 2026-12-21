import React, { useEffect, useRef, useState } from "react";
import type { CVEditorData, CVDesign } from "./CVVisualEditor";
import "./cv-simple-editor.css";

type Props = {
  value: CVEditorData;
  onChange: (value: CVEditorData) => void;
  design: CVDesign;
  template: string;
  onDesignChange: (design: CVDesign) => void;
  onBackToModels?: () => void;
  onSave?: () => void;
  onExportPDF?: () => void;
};

const fieldHelp: Partial<Record<keyof CVEditorData, string>> = {
  firstName:"Écrivez votre ou vos prénoms comme ils doivent apparaître sur le CV.",
  lastName:"Indiquez votre nom de famille.",
  jobTitle:"Précisez le métier ou le poste recherché. Exemple : Vendeur, Secrétaire, Chauffeur.",
  phone:"Ajoutez un numéro sur lequel un employeur peut vous joindre.",
  email:"Utilisez une adresse e-mail correcte si vous en avez une.",
  city:"Indiquez votre ville ou votre quartier. Évitez de mettre votre adresse complète.",
  birthDate:"Information facultative. Vous pouvez laisser ce champ vide.",
  nationality:"Exemple : Burkinabè. Vous pouvez laisser vide si vous ne souhaitez pas l’indiquer.",
  drivingLicense:"Indiquez la catégorie si vous avez un permis. Exemple : B ou C.",
  linkedin:"Ajoutez le lien de votre profil LinkedIn si vous en possédez un.",
  website:"Ajoutez le lien de votre portfolio ou de votre site si vous en avez un.",
  maritalStatus:"Information facultative : célibataire, marié(e), etc.",
  summary:"En 3 à 5 phrases, présentez votre profil, vos qualités et ce que vous pouvez apporter. Exemple : « Sérieux et motivé, je sais travailler en équipe… »",
  skills:"Notez vos savoir-faire, un par ligne. Exemple : accueil, Word, conduite, vente, travail en équipe.",
  languages:"Indiquez chaque langue et votre niveau. Exemple : Français (bon niveau), Dioula (courant).",
  interests:"Ajoutez 2 ou 3 activités qui vous intéressent. Exemple : sport, lecture, bénévolat.",
  objective:"Expliquez le type de poste que vous cherchez et votre objectif professionnel.",
  certifications:"Ajoutez les formations courtes, attestations ou certificats obtenus, avec l’année si possible.",
  projects:"Présentez un projet auquel vous avez participé et votre rôle.",
  availability:"Précisez si vous êtes disponible immédiatement et si vous pouvez vous déplacer.",
  references:"Ajoutez une personne pouvant parler de votre travail, uniquement avec son accord. Ce champ est facultatif."
};
const fieldHelpText = (key: keyof CVEditorData) => fieldHelp[key];

const fields: { key: keyof CVEditorData; label: string; placeholder: string; rows?: number; type?: string }[] = [
  {key:"firstName",label:"Prénom",placeholder:"Votre prénom"},
  {key:"lastName",label:"Nom",placeholder:"Votre nom"},
  {key:"jobTitle",label:"Poste recherché",placeholder:"Ex. Assistant administratif"},
  {key:"phone",label:"Téléphone",placeholder:"Votre numéro"},
  {key:"email",label:"Adresse e-mail",placeholder:"exemple@email.com"},
  {key:"city",label:"Ville / Adresse",placeholder:"Votre ville"},
  {key:"birthDate",label:"Date de naissance",placeholder:"JJ/MM/AAAA",type:"date"},
  {key:"nationality",label:"Nationalité",placeholder:"Ex. Burkinabè"},
  {key:"drivingLicense",label:"Permis de conduire",placeholder:"Ex. Catégorie B"},
  {key:"linkedin",label:"Profil LinkedIn",placeholder:"linkedin.com/in/votre-profil"},
  {key:"website",label:"Site Internet / Portfolio",placeholder:"www.votre-portfolio.com"},
  {key:"maritalStatus",label:"Situation matrimoniale",placeholder:"Ex. Célibataire, marié(e), etc."},
  {key:"summary",label:"Profil",placeholder:"Présentez-vous en quelques phrases…",rows:3},
  {key:"skills",label:"Compétences",placeholder:"Une compétence par ligne…",rows:3},
  {key:"languages",label:"Langues",placeholder:"Ex. Français : courant",rows:2},
  {key:"interests",label:"Centres d’intérêt",placeholder:"Vos centres d’intérêt…",rows:2},
  {key:"objective",label:"Objectif professionnel",placeholder:"Le poste visé et ce que vous souhaitez apporter…",rows:3},
  {key:"certifications",label:"Certifications et attestations",placeholder:"Une certification par ligne, avec organisme et année…",rows:3},
  {key:"projects",label:"Projets réalisés",placeholder:"Projet, rôle, dates et résultats obtenus…",rows:3},
  {key:"availability",label:"Disponibilité et mobilité",placeholder:"Ex. Immédiate · Disponible pour déplacements…",rows:2},
  {key:"references",label:"Références professionnelles",placeholder:"Nom, fonction, organisation et contact (avec accord)…",rows:3}
];


function CVContactIcon({name}:{name:string}) {
  const paths:Record<string,React.ReactNode>={
    phone:<><path d="M5 3h3l2 5-2 1.5a13 13 0 0 0 6.5 6.5L16 14l5 2v3a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2Z"/></>,
    mail:<><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></>,
    map:<><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></>,
    calendar:<><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/></>,
    flag:<><path d="M5 21V4m0 1c6-4 8 4 14 0v10c-6 4-8-4-14 0"/></>,
    car:<><path d="m5 11 2-5h10l2 5"/><path d="M3 11h18v7H3z"/><circle cx="7" cy="18" r="1.5"/><circle cx="17" cy="18" r="1.5"/></>,
    linkedin:<><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 10v7m0-10v.1M12 17v-7m0 3a3 3 0 0 1 6 0v4"/></>,
    globe:<><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/></>,
    heart:<><path d="M20.8 8.7c0 5.2-8.8 10.3-8.8 10.3S3.2 13.9 3.2 8.7A4.7 4.7 0 0 1 12 6a4.7 4.7 0 0 1 8.8 2.7Z"/></>
  };
  return <svg className="cv-contact-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]||paths.globe}</svg>;
}

function CVIcon({name}:{name:string}) {
 const paths:Record<string,string[]>={edit:["M4 16.5 16.8 3.7a2.1 2.1 0 0 1 3 3L7 19.5l-4 .8.8-3.8Z","m14.8 5.7 3 3"],layers:["m12 3 9 5-9 5-9-5 9-5Z","m3 12 9 5 9-5","m3 16 9 5 9-5"],eye:["M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z","M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"],save:["M5 3h12l4 4v14H3V3h2Z","M7 3v6h10V3","M7 21v-8h10v8"],download:["M12 3v12","m7 10 5 5 5-5","M4 17v4h16v-4"],profile:["M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z","M4 21a8 8 0 0 1 16 0"],skills:["M12 3v18","M3 12h18","m5.6 5.6 12.8 12.8","m18.4 5.6L5.6 18.4"],languages:["M4 5h16","M12 3v2","M7 5c0 6-2 9-4 11","M6 10c2 3 5 5 8 6"],interests:["m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z"],education:["m2 9 10-5 10 5-10 5L2 9Z","M6 11v5c4 3 8 3 12 0v-5"],experience:["M3 7h18v13H3z","M8 7V5h8v2","M3 12h18"],objective:["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z","M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"],certifications:["M6 3h12v12H6z","m9 15-1 6 4-2 4 2-1-6"],projects:["M4 4h16v16H4z","M8 8h8M8 12h8M8 16h5"],availability:["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z","M12 7v5l3 2"],references:["M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z","M3 21a6 6 0 0 1 12 0","M17 8h5m-2.5-2.5v5"]};
 return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{(paths[name]||paths.profile).map((d,i)=><path d={d} key={i}/>)}</svg>;
}

function DirectPhoto({src,scale=100,offsetX=0,offsetY=0,onChange,alt}:{src:string;scale?:number;offsetX?:number;offsetY?:number;onChange:(next:{scale:number;offsetX:number;offsetY:number})=>void;alt:string}) {
  const gesture=useRef<{mode:"move"|"resize";x:number;y:number;scale:number;offsetX:number;offsetY:number}|null>(null);
  const finish=()=>{gesture.current=null;};
  const move=(e:React.PointerEvent<HTMLDivElement>)=>{
    const start=gesture.current;if(!start)return;
    const dx=e.clientX-start.x,dy=e.clientY-start.y;
    if(start.mode==="move") onChange({scale:start.scale,offsetX:Math.round(start.offsetX+dx),offsetY:Math.round(start.offsetY+dy)});
    else onChange({scale:Math.max(50,Math.min(200,Math.round(start.scale+(dx+dy)/2))),offsetX:start.offsetX,offsetY:start.offsetY});
  };
  const begin=(e:React.PointerEvent<HTMLElement>,mode:"move"|"resize")=>{
    e.preventDefault();e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);
    gesture.current={mode,x:e.clientX,y:e.clientY,scale,offsetX,offsetY};
  };
  return <div className="cv-photo-direct" onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} style={{transform:`translate(${offsetX}px,${offsetY}px)`}}>
    <img src={src} alt={alt} draggable={false} style={{transform:`scale(${scale/100})`}} onPointerDown={e=>begin(e,"move")}/>
    <button type="button" className="cv-photo-handle nw" aria-label="Redimensionner la photo" onPointerDown={e=>begin(e,"resize")}/>
    <button type="button" className="cv-photo-handle ne" aria-label="Redimensionner la photo" onPointerDown={e=>begin(e,"resize")}/>
    <button type="button" className="cv-photo-handle sw" aria-label="Redimensionner la photo" onPointerDown={e=>begin(e,"resize")}/>
    <button type="button" className="cv-photo-handle se" aria-label="Redimensionner la photo" onPointerDown={e=>begin(e,"resize")}/>
  </div>;
}

type CVEntry = { title: string; organization: string; period: string; details: string };
const ENTRY_SEPARATOR = "\n\n---\n\n";
function parseEntries(raw: string): CVEntry[] {
  if (!raw.trim()) return [{title:"",organization:"",period:"",details:""}];
  return raw.split(ENTRY_SEPARATOR).map(block=>{
    if (!block.startsWith("▸ ")) return {title:"",organization:"",period:"",details:block};
    const lines=block.slice(2).split("\n");
    return {title:lines[0]||"",organization:lines[1]||"",period:lines[2]||"",details:lines.slice(3).join("\n")};
  });
}
function serializeEntries(entries: CVEntry[]): string {
  return entries.map(e=>"▸ "+[e.title,e.organization,e.period,e.details].map(x=>x.trim()).join("\n")).join(ENTRY_SEPARATOR);
}
export default function CVSimpleMobileEditor({value,onChange,design,template,onDesignChange,onBackToModels,onSave,onExportPDF}:Props) {
  const [tab,setTab] = useState<"edit"|"preview">("preview");
  const [busy,setBusy] = useState(false);
  const [activeField,setActiveField] = useState<keyof CVEditorData>("summary");
  const activeEditorRef = useRef<HTMLDivElement|null>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const signatureRef = useRef<HTMLCanvasElement>(null);
  const signatureFileRef = useRef<HTMLInputElement>(null);
  const drawingSignature = useRef(false);
  useEffect(()=>{
    const canvas=signatureRef.current;
    if(!canvas||!design.signatureDataUrl)return;
    const image=new Image();
    image.onload=()=>{const ctx=canvas.getContext("2d");if(ctx){ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);}};
    image.src=design.signatureDataUrl;
  },[design.signatureDataUrl,tab]);

  const sidebarCandidates = [
    ["summary","PROFIL","profile",value.summary],
    ["skills","COMPÉTENCES","skills",value.skills],
    ["languages","LANGUES","languages",value.languages],
    ["interests","CENTRES D’INTÉRÊT","interests",value.interests]
  ].filter(item=>String(item[3]||"").replace(/<[^>]*>/g,"").trim());
  const mainCandidates = [
    ["education","FORMATION","education",value.education],
    ["experience","EXPÉRIENCE","experience",value.experience],
    ["objective","OBJECTIF PROFESSIONNEL","objective",value.objective],
    ["certifications","CERTIFICATIONS ET ATTESTATIONS","certifications",value.certifications],
    ["projects","PROJETS RÉALISÉS","projects",value.projects],
    ["availability","DISPONIBILITÉ ET MOBILITÉ","availability",value.availability],
    ["references","RÉFÉRENCES PROFESSIONNELLES","references",value.references]
  ].filter(item=>String(item[3]||"").replace(/<[^>]*>/g,"").trim());
  const mainTextLength = mainCandidates.reduce((total,item)=>total+String(item[3]||"").replace(/<[^>]*>/g,"").length,0);
  // Balance the two columns using the actual amount of supplied text.
  // A long profile is moved out of the narrow blue rail to prevent tall, cramped lines.
  const plainLength = (item: (string | keyof CVEditorData)[]) => String(item[3]||"").replace(/<[^>]*>/g,"").trim().length;
  const profile = sidebarCandidates.find(item=>item[0]==="summary");
  const moveProfile = !!profile && plainLength(profile)>170 && sidebarCandidates.length>1;
  // Move only secondary blocks to fill the white column; always keep at least one
  // useful section in the blue rail so it never appears as an empty decoration.
  const secondaryCandidates = sidebarCandidates.filter(item=>item[0]==="languages"||item[0]==="interests");
  const moveOtherSidebar = mainTextLength < 900 ? secondaryCandidates.slice(0,1)
    : mainTextLength < 1250 ? secondaryCandidates.slice(0,1) : [];
  const movedKeys = new Set<string>([...(moveProfile?["summary"]:[]),...moveOtherSidebar.map(item=>String(item[0]))]);
  let visibleSidebar = sidebarCandidates.filter(item=>!movedKeys.has(String(item[0])));
  if (visibleSidebar.length===0 && sidebarCandidates.length>0) {
    const keepKey=String(sidebarCandidates[0][0]);
    movedKeys.delete(keepKey);
    visibleSidebar=sidebarCandidates.filter(item=>!movedKeys.has(String(item[0])));
  }
  const movedToMain = sidebarCandidates.filter(item=>movedKeys.has(String(item[0])));
  const visibleMain = [...movedToMain,...mainCandidates];
  // Single-column templates must not reserve a hidden left rail.
  // Their profile, skills, languages and interests belong in the full-width content flow.
  const hasSidebar = ["modern","student","elegant","compact","sidebar"].includes(template);
  const documentMain = hasSidebar ? visibleMain : [...sidebarCandidates,...mainCandidates];
  const totalTextLength = [...sidebarCandidates,...mainCandidates].reduce((sum,item)=>sum+plainLength(item),0);
  const densityClass = totalTextLength > 1450 ? "cv-density-compact" : totalTextLength < 520 ? "cv-density-roomy" : "cv-density-normal";
  const update = (key:keyof CVEditorData,next:string) => onChange({...value,[key]:next});
  const updateEntry = (key:"experience"|"education",index:number,field:keyof CVEntry,next:string) => {
    const entries=parseEntries(value[key]); entries[index]={...entries[index],[field]:next};
    update(key,serializeEntries(entries));
  };
  const addEntry = (key:"experience"|"education") => {
    const entries=parseEntries(value[key]); entries.push({title:"",organization:"",period:"",details:""});
    update(key,serializeEntries(entries));
  };
  const removeEntry = (key:"experience"|"education",index:number) => {
    const entries=parseEntries(value[key]); entries.splice(index,1);
    update(key,serializeEntries(entries));
  };
  const renderEntryGroup = (key:"experience"|"education",title:string,labels:{title:string;organization:string;period:string;details:string}) => {
    const entries=parseEntries(value[key]);
    return <section className="cv-simple-card cv-repeatable-group" key={key}>
      <div className="cv-repeatable-heading"><h3>{title}</h3><button type="button" onClick={()=>addEntry(key)}>＋ Ajouter</button></div>
      {entries.map((entry,index)=><div className="cv-repeatable-entry" key={index}>
        <div className="cv-repeatable-entry-top"><b>{title} {index+1}</b>{entries.length>1&&<button type="button" onClick={()=>removeEntry(key,index)} aria-label={"Supprimer "+title.toLowerCase()+" "+(index+1)}>Supprimer</button>}</div>
        <label>{labels.title}<input value={entry.title} placeholder={key==="experience"?"Ex. Assistant commercial":"Ex. Baccalauréat série A"} onChange={e=>updateEntry(key,index,"title",e.target.value)}/></label>
        <label>{labels.organization}<input value={entry.organization} placeholder={key==="experience"?"Entreprise / Organisation":"Établissement / Université"} onChange={e=>updateEntry(key,index,"organization",e.target.value)}/></label>
        <label>{labels.period}<input value={entry.period} placeholder="Ex. Janvier 2024 – Juin 2025" onChange={e=>updateEntry(key,index,"period",e.target.value)}/></label>
        <label>{labels.details}<textarea rows={3} value={entry.details} placeholder={key==="experience"?"Missions, responsabilités et résultats (une idée par ligne)…":"Spécialité, mention ou matières principales…"} onChange={e=>updateEntry(key,index,"details",e.target.value)}/></label>
      </div>)}
    </section>;
  };
  const escapeHtml = (input:string) => input.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  const sanitizeRichHtml = (input:string) => {
    const parsed = new DOMParser().parseFromString(input,"text/html");
    const allowed = new Set(["P","DIV","BR","B","STRONG","I","EM","U","UL","OL","LI"]);
    const clean = (node:Node):string => {
      if (node.nodeType === Node.TEXT_NODE) return escapeHtml(node.textContent || "");
      if (node.nodeType !== Node.ELEMENT_NODE) return "";
      const el = node as HTMLElement;
      const children = Array.from(el.childNodes).map(clean).join("");
      const tag = el.tagName;
      if (!allowed.has(tag)) return children;
      if (tag === "BR") return "<br>";
      const safeTag = tag === "DIV" ? "p" : tag.toLowerCase();
      return "<"+safeTag+">"+children+"</"+safeTag+">";
    };
    return Array.from(parsed.body.childNodes).map(clean).join("");
  };
  const editableHtml = (input:string, field?:string) => {
    if (/<(p|div|br|b|strong|i|em|u|ul|ol|li)(?:\s|>|\/)/i.test(input)) return sanitizeRichHtml(input);
    const lines=input.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
    const listFields=new Set(["skills","languages","interests","certifications","projects","availability","references"]);
    const bulletLines=lines.map(line=>line.replace(/^(?:[•●▪◦*-]|\d+[.)])\s*/,"").trim()).filter(Boolean);
    if (listFields.has(field||"") && bulletLines.length>0) return "<ul>"+bulletLines.map(line=>"<li>"+escapeHtml(line)+"</li>").join("")+"</ul>";
    if (lines.length>1 && lines.every(line=>/^(?:[•●▪◦*-]|\d+[.)])\s*/.test(line))) return "<ul>"+lines.map(line=>"<li>"+escapeHtml(line.replace(/^(?:[•●▪◦*-]|\d+[.)])\s*/,""))+"</li>").join("")+"</ul>";
    return escapeHtml(input).replace(/\r?\n/g,"<br>");
  };
  const applyFormat = (command:"bold"|"italic"|"underline") => {
    activeEditorRef.current?.focus();
    document.execCommand(command,false);
    if (activeEditorRef.current) update(activeField,sanitizeRichHtml(activeEditorRef.current.innerHTML));
  };
  const signaturePoint=(event:React.PointerEvent<HTMLCanvasElement>)=>{
    const canvas=signatureRef.current;if(!canvas)return null;
    const rect=canvas.getBoundingClientRect();
    return {x:(event.clientX-rect.left)*canvas.width/rect.width,y:(event.clientY-rect.top)*canvas.height/rect.height};
  };
  const saveSignature=()=>{const canvas=signatureRef.current;if(canvas)onDesignChange({...design,signatureDataUrl:canvas.toDataURL("image/png")});};
  const clearSignature=()=>{const canvas=signatureRef.current;if(canvas)canvas.getContext("2d")?.clearRect(0,0,canvas.width,canvas.height);onDesignChange({...design,signatureDataUrl:undefined});};
  const handleSignatureImage=async(file?:File)=>{
    if(!file)return;
    try{const signatureDataUrl=await readImage(file,600);onDesignChange({...design,signatureDataUrl});}
    catch(e){window.alert(e instanceof Error?e.message:"Impossible de charger la signature.");}
    finally{if(signatureFileRef.current)signatureFileRef.current.value="";}
  };

  const readImage = (file:File,max:number) => new Promise<string>((resolve,reject)=>{
    if(!file.type.startsWith("image/")) { reject(new Error("Choisissez une image JPG, PNG ou WebP.")); return; }
    if(file.size>10*1024*1024) { reject(new Error("L’image doit faire moins de 10 Mo.")); return; }
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error("Impossible de lire cette image."));
    reader.onload=()=>{
      const img=new Image();
      img.onerror=()=>reject(new Error("Cette image ne peut pas être ouverte."));
      img.onload=()=>{
        const scale=Math.min(1,max/Math.max(img.width,img.height));
        const canvas=document.createElement("canvas");
        canvas.width=Math.max(1,Math.round(img.width*scale));
        canvas.height=Math.max(1,Math.round(img.height*scale));
        const ctx=canvas.getContext("2d");
        if(!ctx){reject(new Error("Préparation de l’image impossible."));return;}
        ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(img,0,0,canvas.width,canvas.height);
        resolve(canvas.toDataURL("image/jpeg",0.82));
      };
      img.src=String(reader.result);
    };
    reader.readAsDataURL(file);
  });
  const handlePhoto = async (file?:File) => {
    if(!file)return; setBusy(true);
    try { const photoDataUrl=await readImage(file,480); onDesignChange({...design,photoDataUrl}); }
    catch(e){window.alert(e instanceof Error?e.message:"Impossible d’ajouter la photo.");}
    finally {setBusy(false);if(photoRef.current)photoRef.current.value="";}
  };
  const handleImage = async (file?:File) => {
    if(!file)return; setBusy(true);
    try {
      const elements=design.elements||[];
      const count=elements.filter(x=>x.type==="image"&&x.role!=="header-photo").length;
      if(count>=3) throw new Error("Vous pouvez ajouter au maximum 3 images dans ce CV.");
      const src=await readImage(file,700);
      const currentBytes=(design.photoDataUrl?.length||0)+elements.filter(x=>x.type==="image").reduce((sum,x)=>sum+(x.src?.length||0),0);
      if(currentBytes+src.length>180000) throw new Error("Les images sont trop volumineuses. Supprimez une image ou choisissez une image plus légère.");
      const item={id:"cv-image-"+Date.now().toString(36),type:"image" as const,x:8,y:22+count*12,w:84,h:12,src,imageFit:"contain" as const};
      onDesignChange({...design,elements:[...elements,item]});
    } catch(e){window.alert(e instanceof Error?e.message:"Impossible d’ajouter l’image.");}
    finally {setBusy(false);if(imageRef.current)imageRef.current.value="";}
  };
  const extras=(design.elements||[]).filter(x=>x.type==="image"&&x.role!=="header-photo");
  const accent=design.accentColor||"#2457a7";
  return <section className="cv-simple-editor">
    <header className="cv-simple-heading">
      <button type="button" className="cv-simple-back-icon" onClick={onBackToModels} aria-label="Retour aux modèles">◀</button>
      <div><h2>Modifier mon CV</h2><p>Remplissez les champs simplement, puis vérifiez votre CV.</p></div>
    </header>
    <section className="cv-form-welcome">
      <span className="cv-form-welcome-icon"><CVIcon name="profile"/></span>
      <div><h3>Remplissez votre CV étape par étape</h3><p>Écrivez simplement vos informations. Les exemples sous chaque champ vous montrent quoi mettre. Les champs marqués « Facultatif » peuvent rester vides.</p></div>
    </section>
    <nav className="cv-reference-toolbar" aria-label="Outils du CV">
      <button type="button" className={tab==="edit"?"active":""} onClick={()=>setTab("edit")}><CVIcon name="edit"/>Modifier</button>
      <button type="button" onClick={onBackToModels}><CVIcon name="layers"/>Modèle</button>
      <button type="button" className={tab==="preview"?"active":""} onClick={()=>setTab("preview")}><CVIcon name="eye"/>Aperçu</button>
      <button type="button" onClick={()=>onSave?.()}><CVIcon name="save"/>Enregistrer</button>
      <button type="button" onClick={()=>onExportPDF?.()}><CVIcon name="download"/>PDF</button>
    </nav>
    {tab==="edit" ? <>
      <section className="cv-form-section-heading"><span>01</span><div><h3>Photo du CV</h3><p>Vous pouvez ajouter une photo nette, de préférence avec un fond simple. Cette étape est facultative.</p></div></section>
      <section className="cv-simple-card">
        <h3>Photo et images</h3><p>Choisissez une photo dans votre téléphone. Vous pourrez la déplacer ou la redimensionner dans l’aperçu.</p>
        <div className="cv-simple-photo">
          {design.photoDataUrl?<DirectPhoto src={design.photoDataUrl} alt="Photo du CV" scale={design.photoScale||100} offsetX={design.photoOffsetX||0} offsetY={design.photoOffsetY||0} onChange={v=>onDesignChange({...design,photoScale:v.scale,photoOffsetX:v.offsetX,photoOffsetY:v.offsetY})}/>:<span>Photo</span>}
          <div><button type="button" onClick={()=>photoRef.current?.click()} disabled={busy}>{design.photoDataUrl?"Changer la photo":"Importer une photo"}</button>
          {design.photoDataUrl&&<><small className="cv-photo-scale-label">Touchez la photo dans l’aperçu : déplacez-la ou tirez une poignée pour la redimensionner.</small><button type="button" className="light" onClick={()=>onDesignChange({...design,photoDataUrl:undefined,photoScale:100,photoOffsetX:0,photoOffsetY:0})}>Supprimer</button></>}</div>
        </div>
        <input ref={photoRef} hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>void handlePhoto(e.target.files?.[0])}/>
        <button type="button" className="cv-simple-add-image" onClick={()=>imageRef.current?.click()} disabled={busy}>＋ Ajouter une image au CV</button>
        <input ref={imageRef} hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>void handleImage(e.target.files?.[0])}/>
        {extras.map(item=><div className="cv-simple-extra" key={item.id}><img src={item.src} alt="Image ajoutée"/><button type="button" onClick={()=>onDesignChange({...design,elements:(design.elements||[]).filter(x=>x.id!==item.id)})}>Supprimer</button></div>)}
        {busy&&<small>Préparation de l’image…</small>}
      </section>
      <section className="cv-form-section-heading"><span>02</span><div><h3>Vos informations personnelles</h3><p>Ces informations permettent à l’employeur de vous identifier et de vous contacter. Les champs marqués « Facultatif » peuvent rester vides.</p></div></section>
      <section className="cv-simple-card"><div className="cv-simple-fields">
        {fields.slice(0,11).map(f=><label key={f.key}><span className="cv-form-field-label">{f.label}{["birthDate","nationality","drivingLicense","linkedin","website","maritalStatus"].includes(f.key)&&<em>Facultatif</em>}</span><small className="cv-form-field-help">{fieldHelpText(f.key)}</small><input type={f.type||"text"} value={value[f.key]} placeholder={f.type==="date"?undefined:f.placeholder} onChange={e=>update(f.key,e.target.value)}/></label>)}
      </div></section>
      <section className="cv-form-section-heading"><span>03</span><div><h3>Votre parcours</h3><p>Commencez par votre expérience la plus récente ou votre dernier diplôme. Utilisez « Ajouter » pour en inscrire plusieurs.</p></div></section>
      {renderEntryGroup("experience","Expériences professionnelles",{title:"Métier ou poste occupé",organization:"Nom de l’entreprise ou de l’organisation",period:"Dates ou période",details:"Que faisiez-vous ? Notez vos principales tâches et réalisations."})}
      {renderEntryGroup("education","Formations et diplômes",{title:"Nom du diplôme ou de la formation",organization:"École, centre ou université",period:"Année ou période",details:"Série, spécialité, niveau ou mention (si utile)."})}
      <section className="cv-form-section-heading"><span>04</span><div><h3>Vos atouts</h3><p>Ces rubriques sont facultatives. Remplissez uniquement celles qui vous concernent.</p></div></section>
      {fields.slice(11).map(f=><section className="cv-simple-card" key={f.key}><label className="cv-simple-field"><span className="cv-form-field-label">{f.label}{["summary","skills","languages","interests"].includes(f.key)&&<em>Conseillé</em>}{["objective","certifications","projects","availability","references"].includes(f.key)&&<em>Facultatif</em>}</span><small className="cv-form-field-help">{fieldHelpText(f.key)}</small><textarea rows={f.rows||3} value={value[f.key]} placeholder={f.placeholder} onChange={e=>update(f.key,e.target.value)}/></label></section>)}
      <section className="cv-form-section-heading"><span>05</span><div><h3>Terminez votre CV</h3><p>Ajoutez le lieu, la date et votre signature si vous le souhaitez.</p></div></section>
      <section className="cv-simple-card cv-date-signature-card"><h3>Date et signature</h3><p className="cv-form-field-help">Exemple : « Bobo, le 31 décembre 2026 ». Vous pouvez aussi signer directement avec votre doigt sur l’écran.</p>
        <div className="cv-date-row">
          <label className="cv-simple-field">Lieu<input value={design.datePlace||""} placeholder="Bobo" onChange={e=>onDesignChange({...design,datePlace:e.target.value})}/></label>
          <label className="cv-simple-field">Date<input type="date" value={design.documentDate||""} onChange={e=>onDesignChange({...design,documentDate:e.target.value})}/></label>
        </div>
        <div className="cv-signature-heading"><b>Signature</b><small>Le client peut signer avec son doigt ou importer une image.</small></div>
        <canvas ref={signatureRef} width={600} height={160} className="cv-simple-signature" onPointerDown={e=>{e.preventDefault();drawingSignature.current=true;e.currentTarget.setPointerCapture(e.pointerId);const p=signaturePoint(e);const ctx=e.currentTarget.getContext("2d");if(p&&ctx){ctx.strokeStyle="#172b4d";ctx.lineWidth=4;ctx.lineCap="round";ctx.beginPath();ctx.moveTo(p.x,p.y);}}} onPointerMove={e=>{if(!drawingSignature.current)return;const p=signaturePoint(e);const ctx=e.currentTarget.getContext("2d");if(p&&ctx){ctx.lineTo(p.x,p.y);ctx.stroke();}}} onPointerUp={()=>{drawingSignature.current=false;saveSignature();}} onPointerCancel={()=>{drawingSignature.current=false;saveSignature();}}/>
        <input ref={signatureFileRef} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>void handleSignatureImage(e.target.files?.[0])}/>
        <div className="cv-signature-actions"><button type="button" onClick={()=>signatureFileRef.current?.click()}>Importer une signature</button><button type="button" className="light" onClick={clearSignature}>Effacer</button></div>
      </section>
      <section className="cv-simple-card"><h3>Couleur du CV</h3><div className="cv-simple-colors">
        {["#2457a7","#1d3557","#167653","#873b52","#263342","#c66a22"].map(c=><button type="button" key={c} aria-label={"Couleur "+c} className={accent===c?"active":""} style={{background:c}} onClick={()=>onDesignChange({...design,accentColor:c})}/>)}
      </div></section>
    </> : <>
      {Object.values(value).some(item=>String(item||"").replace(/<[^>]*>/g,"").trim()) ? (
      <article className={"cv-simple-paper cv-reference-paper cv-page-"+template+" "+densityClass} style={{borderTopColor:accent,"--cv-accent":accent,"--cv-photo-scale":`${(design.photoScale||100)/100}`} as React.CSSProperties}>
        {hasSidebar&&<aside className="cv-reference-sidebar">
          {design.photoDataUrl&&<DirectPhoto src={design.photoDataUrl} alt="Photo du candidat" scale={design.photoScale||100} offsetX={design.photoOffsetX||0} offsetY={design.photoOffsetY||0} onChange={v=>onDesignChange({...design,photoScale:v.scale,photoOffsetX:v.offsetX,photoOffsetY:v.offsetY})}/>}
          {visibleSidebar.map(([key,title,icon,content])=><section className="cv-reference-side-section" key={String(key)}>
            <h3><span><CVIcon name={String(icon)}/></span>{title}</h3>
            <div className="cv-rich-content" contentEditable={false} suppressContentEditableWarning role="textbox" aria-label={"Modifier "+title} aria-multiline="true"
              ref={node=>{if(activeField===key)activeEditorRef.current=node;if(node&&document.activeElement!==node)node.innerHTML=editableHtml(String(content||""),String(key));}}
              onFocus={e=>{setActiveField(key as keyof CVEditorData);activeEditorRef.current=e.currentTarget;}}
              onInput={e=>update(key as keyof CVEditorData,sanitizeRichHtml(e.currentTarget.innerHTML))}/>
          </section>)}
        </aside>}
        <main className={"cv-reference-main "+(!hasSidebar?"cv-reference-main-full":"")}>
          <header className="cv-reference-head">
            <div className="cv-reference-name">{[value.firstName,value.lastName].filter(Boolean).join(" ")}</div>
            {value.jobTitle?.trim()&&<div className="cv-reference-role">{value.jobTitle}</div>}
            <div className="cv-contact-grid">
              {[{icon:"phone",text:value.phone},{icon:"mail",text:value.email},{icon:"map",text:value.city},{icon:"calendar",text:value.birthDate ? "Né(e) le "+new Date(value.birthDate+"T00:00:00").toLocaleDateString("fr-FR") : ""},{icon:"flag",text:value.nationality},{icon:"car",text:value.drivingLicense ? "Permis "+value.drivingLicense : ""},{icon:"linkedin",text:value.linkedin},{icon:"globe",text:value.website},{icon:"heart",text:value.maritalStatus}].filter(item=>item.text?.trim()).map((item,index)=><div className="cv-contact-item" key={index}><CVContactIcon name={item.icon}/><span>{item.text}</span></div>)}
            </div>
          </header>
          {documentMain.map(([key,title,icon,content])=><section className="cv-reference-main-section" key={String(key)}>
            <h3><span><CVIcon name={String(icon)}/></span>{title}</h3>
            <div className="cv-rich-content" contentEditable suppressContentEditableWarning role="textbox" aria-label={"Modifier "+title} aria-multiline="true"
              ref={node=>{if(activeField===key)activeEditorRef.current=node;if(node&&document.activeElement!==node)node.innerHTML=editableHtml(String(content||""));}}
              onFocus={e=>{setActiveField(key as keyof CVEditorData);activeEditorRef.current=e.currentTarget;}}
              onInput={e=>update(key as keyof CVEditorData,sanitizeRichHtml(e.currentTarget.innerHTML))}/>
          </section>)}
        </main>
        {extras.map(x=><img className="cv-simple-paper-image" key={x.id} src={x.src} alt="Image du CV"/>)}
        {(design.datePlace||design.documentDate||design.signatureDataUrl)&&<footer className="cv-simple-paper-footer">
          <div className="cv-date-signature-line">{[design.datePlace,design.documentDate?"le "+new Date(design.documentDate+"T00:00:00").toLocaleDateString("fr-FR",{day:"numeric",month:"long",year:"numeric"}):""].filter(Boolean).join(" ")}</div>
          {design.signatureDataUrl&&<img src={design.signatureDataUrl} alt="Signature manuscrite"/>}
        </footer>}
      </article>) : <div className="cv-reference-empty" role="status"><div className="cv-reference-empty-icon"><CVIcon name="edit"/></div><h3>Votre CV est prêt à être créé</h3><p>Ajoutez votre nom, vos coordonnées, votre profil et votre parcours dans « Modifier ». Votre CV professionnel apparaîtra ici automatiquement.</p></div>}
    </>}
  </section>;
}
