import React, { useRef, useState } from "react";
import type { CVEditorData, CVDesign } from "./CVVisualEditor";
import "./cv-simple-editor.css";

type Props = {
  value: CVEditorData;
  onChange: (value: CVEditorData) => void;
  design: CVDesign;
  onDesignChange: (design: CVDesign) => void;
  onBackToModels?: () => void;
};

const fields: { key: keyof CVEditorData; label: string; placeholder: string; rows?: number }[] = [
  {key:"firstName",label:"Prénom",placeholder:"Votre prénom"},
  {key:"lastName",label:"Nom",placeholder:"Votre nom"},
  {key:"jobTitle",label:"Poste recherché",placeholder:"Ex. Assistant administratif"},
  {key:"phone",label:"Téléphone",placeholder:"Votre numéro"},
  {key:"email",label:"Adresse e-mail",placeholder:"exemple@email.com"},
  {key:"city",label:"Ville / Adresse",placeholder:"Votre ville"},
  {key:"summary",label:"Profil",placeholder:"Présentez-vous en quelques phrases…",rows:3},
  {key:"experience",label:"Expérience professionnelle",placeholder:"Poste, entreprise, dates et missions…",rows:5},
  {key:"education",label:"Formation",placeholder:"Diplômes, établissements et dates…",rows:4},
  {key:"skills",label:"Compétences",placeholder:"Une compétence par ligne…",rows:3},
  {key:"languages",label:"Langues",placeholder:"Ex. Français : courant",rows:2},
  {key:"interests",label:"Centres d’intérêt",placeholder:"Vos centres d’intérêt…",rows:2}
];

export default function CVSimpleMobileEditor({value,onChange,design,onDesignChange,onBackToModels}:Props) {
  const [tab,setTab] = useState<"edit"|"preview">("edit");
  const [busy,setBusy] = useState(false);
  const photoRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const update = (key:keyof CVEditorData,next:string) => onChange({...value,[key]:next});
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
    try { const photoDataUrl=await readImage(file,640); onDesignChange({...design,photoDataUrl}); }
    catch(e){window.alert(e instanceof Error?e.message:"Impossible d’ajouter la photo.");}
    finally {setBusy(false);if(photoRef.current)photoRef.current.value="";}
  };
  const handleImage = async (file?:File) => {
    if(!file)return; setBusy(true);
    try {
      const src=await readImage(file,1000);
      const elements=design.elements||[];
      const count=elements.filter(x=>x.type==="image"&&x.role!=="header-photo").length;
      const item={id:"cv-image-"+Date.now().toString(36),type:"image" as const,x:8,y:22+count*12,w:84,h:12,src,imageFit:"contain" as const};
      onDesignChange({...design,elements:[...elements,item]});
    } catch(e){window.alert(e instanceof Error?e.message:"Impossible d’ajouter l’image.");}
    finally {setBusy(false);if(imageRef.current)imageRef.current.value="";}
  };
  const extras=(design.elements||[]).filter(x=>x.type==="image"&&x.role!=="header-photo");
  const accent=design.accentColor||"#2457a7";
  return <section className="cv-simple-editor">
    <header className="cv-simple-heading">
      <button type="button" onClick={onBackToModels}>‹ Modèles</button>
      <div><h2>Modifier mon CV</h2><p>Remplissez les champs simplement, puis vérifiez votre CV.</p></div>
    </header>
    <nav className="cv-simple-tabs">
      <button type="button" className={tab==="edit"?"active":""} onClick={()=>setTab("edit")}>Modifier</button>
      <button type="button" className={tab==="preview"?"active":""} onClick={()=>setTab("preview")}>Aperçu</button>
    </nav>
    {tab==="edit" ? <>
      <section className="cv-simple-card">
        <h3>Photo et images</h3><p>Importez une photo depuis la galerie de votre iPhone ou ajoutez une autre image.</p>
        <div className="cv-simple-photo">
          {design.photoDataUrl?<img src={design.photoDataUrl} alt="Photo du CV"/>:<span>Photo</span>}
          <div><button type="button" onClick={()=>photoRef.current?.click()} disabled={busy}>{design.photoDataUrl?"Changer la photo":"Importer une photo"}</button>
          {design.photoDataUrl&&<button type="button" className="light" onClick={()=>onDesignChange({...design,photoDataUrl:undefined})}>Supprimer</button>}</div>
        </div>
        <input ref={photoRef} hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>void handlePhoto(e.target.files?.[0])}/>
        <button type="button" className="cv-simple-add-image" onClick={()=>imageRef.current?.click()} disabled={busy}>＋ Ajouter une image au CV</button>
        <input ref={imageRef} hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>void handleImage(e.target.files?.[0])}/>
        {extras.map(item=><div className="cv-simple-extra" key={item.id}><img src={item.src} alt="Image ajoutée"/><button type="button" onClick={()=>onDesignChange({...design,elements:(design.elements||[]).filter(x=>x.id!==item.id)})}>Supprimer</button></div>)}
        {busy&&<small>Préparation de l’image…</small>}
      </section>
      <section className="cv-simple-card"><h3>Informations personnelles</h3><div className="cv-simple-fields">
        {fields.slice(0,6).map(f=><label key={f.key}>{f.label}<input value={value[f.key]} placeholder={f.placeholder} onChange={e=>update(f.key,e.target.value)}/></label>)}
      </div></section>
      {fields.slice(6).map(f=><section className="cv-simple-card" key={f.key}><label className="cv-simple-field">{f.label}<textarea rows={f.rows||3} value={value[f.key]} placeholder={f.placeholder} onChange={e=>update(f.key,e.target.value)}/></label></section>)}
      <section className="cv-simple-card"><h3>Couleur du CV</h3><div className="cv-simple-colors">
        {["#2457a7","#1d3557","#167653","#873b52","#263342","#c66a22"].map(c=><button type="button" key={c} aria-label={"Couleur "+c} className={accent===c?"active":""} style={{background:c}} onClick={()=>onDesignChange({...design,accentColor:c})}/>)}
      </div></section>
      <button type="button" className="cv-simple-preview-button" onClick={()=>setTab("preview")}>Voir l’aperçu de mon CV →</button>
    </> : <>
      <article className="cv-simple-paper" style={{borderTopColor:accent}}>
        <header className="cv-simple-paper-head">{design.photoDataUrl&&<img src={design.photoDataUrl} alt="Photo du candidat"/>}<div><h1>{[value.firstName,value.lastName].filter(Boolean).join(" ")||"Votre nom"}</h1><h2>{value.jobTitle||"Intitulé du poste"}</h2><p>{[value.phone,value.email,value.city].filter(Boolean).join(" · ")}</p></div></header>
        {fields.slice(6).map(f=>value[f.key].trim()&&<section key={f.key}><h3>{f.label}</h3><p>{value[f.key]}</p></section>)}
        {extras.map(x=><img className="cv-simple-paper-image" key={x.id} src={x.src} alt="Image du CV"/>)}
      </article>
      <button type="button" className="cv-simple-preview-button" onClick={()=>setTab("edit")}>← Retour à la modification</button>
    </>}
  </section>;
}
