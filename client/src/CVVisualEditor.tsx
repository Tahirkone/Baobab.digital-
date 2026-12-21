import React, { useEffect, useMemo, useRef, useState } from "react";
import "./cv-redesign.css";
import * as mammoth from "mammoth";
import * as pdfjs from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import CVFreeCanvas from "./CVFreeCanvas";
import CVSimpleMobileEditor from "./CVSimpleMobileEditor";

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker;

export type CVEditorData = {
  firstName: string; lastName: string; jobTitle: string; phone: string; email: string;
  city: string; birthDate: string; nationality: string; drivingLicense: string; linkedin: string; website: string; maritalStatus: string; summary: string; education: string; experience: string;
  skills: string; languages: string; interests: string; objective: string; certifications: string; projects: string; availability: string; references: string;
};
export type CVDesign = { accentColor: string; fontFamily: string; sectionOrder: string[]; fontSize?: number; textAlign?: "left" | "center" | "right"; photoDataUrl?: string; photoScale?: number; photoOffsetX?: number; photoOffsetY?: number; datePlace?: string; documentDate?: string; signatureDataUrl?: string; elements?: import("./CVFreeCanvas").CVCanvasElement[] };
const sections = [
  { id: "summary", label: "Profil", title: "PROFIL" },
  { id: "experience", label: "Expérience", title: "EXPÉRIENCE PROFESSIONNELLE" },
  { id: "education", label: "Formation", title: "FORMATION" },
  { id: "skills", label: "Compétences", title: "COMPÉTENCES" },
  { id: "languages", label: "Langues", title: "LANGUES" },
  { id: "interests", label: "Centres d’intérêt", title: "CENTRES D’INTÉRÊT" },
  { id: "objective", label: "Objectif professionnel", title: "OBJECTIF PROFESSIONNEL" },
  { id: "certifications", label: "Certifications", title: "CERTIFICATIONS ET ATTESTATIONS" },
  { id: "projects", label: "Projets réalisés", title: "PROJETS RÉALISÉS" },
  { id: "availability", label: "Disponibilité et mobilité", title: "DISPONIBILITÉ ET MOBILITÉ" },
  { id: "references", label: "Références professionnelles", title: "RÉFÉRENCES PROFESSIONNELLES" },
];
const presets = [
  { name: "Bleu professionnel", value: "#2457a7" },
  { name: "Vert élégant", value: "#167653" },
  { name: "Bordeaux", value: "#873b52" },
  { name: "Noir sobre", value: "#263342" },
  { name: "Orange", value: "#c66a22" },
];
const defaultDesign: CVDesign = { accentColor: "#2457a7", fontFamily: "Arial", sectionOrder: sections.map(x => x.id) };
const templates = [
  { id: "modern", name: "Moderne", detail: "Épuré et actuel", category: "Moderne" },
  { id: "classic", name: "Classique", detail: "Sobre et professionnel", category: "Professionnel" },
  { id: "student", name: "Étudiant", detail: "Simple et lisible", category: "Étudiant" },
  { id: "minimal", name: "Minimaliste", detail: "Aéré et élégant", category: "Simple" },
  { id: "elegant", name: "Élégant", detail: "Raffiné et équilibré", category: "Professionnel" },
  { id: "creative", name: "Créatif", detail: "Original et dynamique", category: "Créatif" },
  { id: "executive", name: "Cadre", detail: "Pour les profils expérimentés", category: "Professionnel" },
  { id: "compact", name: "Compact", detail: "Pour tenir sur une page", category: "Simple" },
  { id: "sidebar", name: "Colonne latérale", detail: "Informations en deux zones", category: "Créatif" },
  { id: "academic", name: "Académique", detail: "Études et parcours détaillés", category: "Étudiant" },
] as const;

function parseImportedText(text: string, base: CVEditorData): CVEditorData {
  const result: CVEditorData = { ...base };
  const rows = text.replace(/\r/g, "").split("\n").map(x => x.trim()).filter(Boolean);
  if (!rows.length) return result;
  const headingMap: Record<string, keyof CVEditorData> = {
    profil: "summary", "à propos": "summary", "a propos": "summary", résumé: "summary", resume: "summary",
    expérience: "experience", experience: "experience", "expérience professionnelle": "experience",
    formation: "education", éducation: "education", education: "education", études: "education", etudes: "education",
    compétences: "skills", competences: "skills", skills: "skills", langues: "languages",
    "centres d'intérêt": "interests", "centres d’interet": "interests", intérêts: "interests",
  };
  let active: keyof CVEditorData | null = null;
  const buckets: Partial<Record<keyof CVEditorData, string[]>> = {};
  for (const row of rows) {
    const normalized = row.toLocaleLowerCase("fr").replace(/[:：]$/, "").trim();
    const matched = Object.entries(headingMap).find(([heading]) => normalized === heading || normalized.startsWith(heading + " "));
    if (matched) { active = matched[1]; buckets[active] ||= []; continue; }
    if (/^(téléphone|tel|phone)\s*[:：]/i.test(row)) result.phone = row.replace(/^[^:：]+[:：]\s*/, "");
    else if (/^(e-?mail|courriel)\s*[:：]/i.test(row)) result.email = row.replace(/^[^:：]+[:：]\s*/, "");
    else if (/^(ville|adresse|localisation)\s*[:：]/i.test(row)) result.city = row.replace(/^[^:：]+[:：]\s*/, "");
    else if (active) (buckets[active] ||= []).push(row);
  }
  const nameLine = rows.find(x => x.split(/\s+/).length >= 2 && x.length < 65 && !/@|\d{3}/.test(x) && !/^(curriculum vitae|curriculum|cv|mon cv|résumé|resume)$/i.test(x));
  if (nameLine && !result.firstName && !result.lastName) {
    const parts = nameLine.split(/\s+/); result.firstName = parts.shift() || ""; result.lastName = parts.join(" ");
  }
  for (const [key, values] of Object.entries(buckets)) {
    if (key) result[key as keyof CVEditorData] = values!.join("\n");
  }
  if (!Object.values(buckets).some(x => x?.length) && rows.length > 1) {
    result.summary = rows.slice(1, 5).join(" ");
  }
  return result;
}

async function extractFile(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise;
    const pages: string[] = [];
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
      const page = await pdf.getPage(pageNo);
      const content = await page.getTextContent();
      const pageLines: string[] = [];
      let currentLine = "";
      let previousY: number | null = null;
      for (const item of content.items) {
        if (!("str" in item)) continue;
        const y: number | null = "transform" in item ? item.transform[5] : previousY;
        if (previousY !== null && y !== null && Math.abs(y - previousY) > 3) {
          if (currentLine.trim()) pageLines.push(currentLine.trim());
          currentLine = item.str;
        } else currentLine += (currentLine ? " " : "") + item.str;
        previousY = y;
      }
      if (currentLine.trim()) pageLines.push(currentLine.trim());
      pages.push(pageLines.join("\n"));
    }
    return pages.join("\n");
  }
  if (/\.docx$/i.test(file.name) || file.type.includes("wordprocessingml")) {
    const result = await mammoth.extractRawText({ arrayBuffer: buffer });
    return result.value;
  }
  throw new Error("Format non pris en charge. Importez un PDF ou un fichier Word .docx.");
}

function CategoryIcon({category}:{category:string}) {
  const common={fill:"none",stroke:"currentColor",strokeWidth:1.8,strokeLinecap:"round" as const,strokeLinejoin:"round" as const};
  return <svg className="cv-category-icon" viewBox="0 0 24 24" aria-hidden="true" {...common}>
    {category==="Tous" ? <><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></>
    : category==="Professionnel" ? <><rect x="3" y="8" width="18" height="12" rx="2"/><path d="M9 8V5h6v3M3 12h18M10 12v2h4v-2"/></>
    : category==="Moderne" ? <><path d="M12 3 21 12 12 21 3 12 12 3Z"/><circle cx="12" cy="12" r="2.5"/></>
    : category==="Étudiant" ? <><path d="m2 9 10-5 10 5-10 5L2 9Z"/><path d="M6 11v5c3 3 9 3 12 0v-5M22 9v6"/></>
    : category==="Simple" ? <><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></>
    : <><path d="m12 2 1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2Z"/><path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z"/></>}
  </svg>;
}

export default function CVVisualEditor({ value, onChange, template, onTemplateChange, design, onDesignChange, screen = "editor", onTemplateSelected, onBackToModels, onSave, onExportPDF }: {
  value: CVEditorData; onChange: (value: CVEditorData) => void;
  template: typeof templates[number]["id"]; onTemplateChange: (value: typeof templates[number]["id"]) => void;
  design: CVDesign; onDesignChange: (value: CVDesign) => void;
  screen?: "gallery" | "editor"; onTemplateSelected?: () => void; onBackToModels?: () => void; onSave?: () => void; onExportPDF?: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<"model" | "style" | "sections">(screen === "editor" ? "style" : "model");
  const [templateSearch, setTemplateSearch] = useState("");
  const [templateCategory, setTemplateCategory] = useState("Tous");
  const visibleTemplates = templates.filter(item =>
    (templateCategory === "Tous" || item.category === templateCategory) &&
    (item.name + " " + item.detail).toLocaleLowerCase("fr").includes(templateSearch.trim().toLocaleLowerCase("fr"))
  );
  const selectTemplate = (id: typeof templates[number]["id"]) => {
    const colors: Record<typeof templates[number]["id"], string> = {
      modern: "#2457a7", classic: "#233041", student: "#167653", minimal: "#263342",
      elegant: "#8b7355", creative: "#c66a22", executive: "#27364b", compact: "#2457a7",
      sidebar: "#143d5c", academic: "#294c79",
    };
    onTemplateChange(id);
    onDesignChange({
      ...design,
      accentColor: colors[id],
      fontFamily: id === "elegant" || id === "academic" ? "Georgia" : "Arial",
      sectionOrder: sections.map(section => section.id),
      fontSize: 10,
      textAlign: "left",
      elements: undefined,
    });
    setTab("style");
    setShowFreeCanvas(true);
  };
  const chooseBlankDesign = () => {
    onTemplateChange("modern");
    onDesignChange({ ...defaultDesign });
    setTemplateSearch("");
    setTemplateCategory("Tous");
    setMessage("Design vierge sélectionné. Vous pouvez personnaliser votre CV.");
    setTab("style");
    setShowFreeCanvas(true);
  };
  const [importing, setImporting] = useState(false);
  const [message, setMessage] = useState("");
  const [showFreeCanvas, setShowFreeCanvas] = useState(screen === "editor");
  useEffect(() => { setShowFreeCanvas(screen === "editor"); setTab(screen === "editor" ? "style" : "model"); }, [screen]);
  const openFreeCanvas = () => {
    const fields = [
      ["summary", "PROFIL"], ["experience", "EXPÉRIENCE PROFESSIONNELLE"],
      ["education", "FORMATION"], ["skills", "COMPÉTENCES"],
      ["languages", "LANGUES"], ["interests", "CENTRES D’INTÉRÊT"],
    ] as const;
    const existing = design.elements || [];
    const sectionsToAdd = fields.filter(([field]) => !existing.some(item => item.type === "section" && item.field === field))
      .map(([field, label], index) => ({
        id: "cv-section-" + field, type: "section" as const, field, label,
        x: 8, y: 21 + index * 12, w: 84, h: 10, color: design.accentColor, fontSize: 12,
      }));
    if (sectionsToAdd.length) onDesignChange({ ...design, elements: [...existing, ...sectionsToAdd] });
    setShowFreeCanvas(true);
  };
  const freeCanvasDesign = useMemo(() => {
    const existing = design.elements || [];
    const fields = [
      ["summary", "PROFIL"], ["experience", "EXPÉRIENCE PROFESSIONNELLE"],
      ["education", "FORMATION"], ["skills", "COMPÉTENCES"],
      ["languages", "LANGUES"], ["interests", "CENTRES D’INTÉRÊT"],
    ] as const;
    const missing = fields.filter(([field]) => !existing.some(item => item.type === "section" && item.field === field))
      .map(([field, label], index) => ({
        id: "cv-section-" + field, type: "section" as const, field, label,
        x: 8, y: 21 + index * 12, w: 84, h: 10, color: design.accentColor, fontSize: 12,
      }));
    return missing.length ? { ...design, elements: [...existing, ...missing] } : design;
  }, [design]);
  const [dragging, setDragging] = useState<string | null>(null);
  const previewSections = useMemo(() => [...design.sectionOrder,...sections.map(x=>x.id).filter(id=>!design.sectionOrder.includes(id))].map(id => sections.find(x => x.id === id)).filter((section): section is NonNullable<typeof section> => !!section && String(value[section.id as keyof CVEditorData] ?? "").trim().length > 0), [design.sectionOrder, value]);
  const setField = (key: keyof CVEditorData, text: string) => onChange({ ...value, [key]: text });
  const move = (id: string, direction: -1 | 1) => {
    const order = [...design.sectionOrder]; const index = order.indexOf(id); const next = index + direction;
    if (index < 0 || next < 0 || next >= order.length) return;
    [order[index], order[next]] = [order[next], order[index]];
    onDesignChange({ ...design, sectionOrder: order });
  };
  const reorder = (target: string) => {
    if (!dragging || dragging === target) return;
    const order = [...design.sectionOrder]; const from = order.indexOf(dragging); const to = order.indexOf(target);
    if (from < 0 || to < 0) return;
    order.splice(from, 1); order.splice(to, 0, dragging);
    onDesignChange({ ...design, sectionOrder: order }); setDragging(null);
  };
  const importCV = async (file?: File) => {
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) { setMessage("Le fichier ne doit pas dépasser 12 Mo."); return; }
    setImporting(true); setMessage("");
    try {
      const text = await extractFile(file);
      if (!text.trim()) throw new Error("Aucun texte n’a pu être extrait. Le PDF est peut-être une image scannée.");
      onChange(parseImportedText(text, value));
      setMessage("Texte importé. Vérifiez les champs : la mise en page d’origine ne peut pas toujours être récupérée automatiquement.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Impossible de lire ce fichier."); }
    finally { setImporting(false); if (fileRef.current) fileRef.current.value = ""; }
  };
  if (screen === "editor") return <CVSimpleMobileEditor value={value} onChange={onChange} design={design} onDesignChange={onDesignChange} template={template} onBackToModels={onBackToModels} onSave={onSave} onExportPDF={onExportPDF} />;
  if (screen === "gallery") return <section className="cv-canva cv-model-gallery-page">
    <div className="cv-reference-gallery-top">
      <div className="cv-reference-gallery-title"><b>Modèles de CV</b><small>Choisissez une présentation professionnelle pour votre CV.</small></div>
      <label className="cv-reference-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg><input value={templateSearch} onChange={event=>setTemplateSearch(event.target.value)} placeholder="Rechercher un modèle…" aria-label="Rechercher un modèle"/>{templateSearch && <button type="button" onClick={()=>setTemplateSearch("")} aria-label="Effacer">×</button>}</label>
    </div>
    <div className="cv-reference-categories" aria-label="Catégories de modèles">
      {["Tous","Professionnel","Moderne","Étudiant","Simple","Créatif"].map(category=><button type="button" key={category} className={templateCategory===category?"active":""} onClick={()=>setTemplateCategory(category)}><CategoryIcon category={category}/>{category}{category==="Tous"?" (10)":""}</button>)}
    </div>
    <div className="cv-reference-template-grid">
      {visibleTemplates.map((item,index)=><article className={"cv-reference-template-card "+(template===item.id?"active":"")} key={item.id}>
        <button type="button" className={"cv-reference-paper cv-reference-"+item.id} onClick={()=>{selectTemplate(item.id);onTemplateSelected?.();}} aria-label={"Aperçu et choisir le modèle "+item.name} aria-pressed={template===item.id}>
          {item.id!=="classic" && item.id!=="minimal" && item.id!=="academic" && <span className="cv-ref-sidebar">
            {item.id!=="compact" && <i className="cv-ref-avatar"/>}
            <b>PROFIL</b><i/><i/><b>{item.id==="student"?"FORMATION":"COMPÉTENCES"}</b><i/><i/>
            <b>{item.id==="executive"?"EXPÉRIENCE":"LANGUES"}</b><i/><i/>
            {item.id!=="compact" && <><b>INTÉRÊTS</b><i/></>}
          </span>}
          <span className="cv-ref-main">
            <b className="cv-ref-name">Prénom NOM</b>
            <small className="cv-ref-role">Intitulé du poste</small>
            {item.id==="classic" || item.id==="academic" ? <span className="cv-ref-classic-contact">TÉLÉPHONE · E-MAIL · VILLE</span> : null}
            <span className="cv-ref-contact"><i/><i/><i/><i/></span>
            {item.id==="student" && <b className="cv-ref-objective">OBJECTIF PROFESSIONNEL</b>}
            {item.id==="academic" && <b className="cv-ref-academic-line">PARCOURS ET FORMATION</b>}
            <b className="cv-ref-heading">{item.id==="student"?"FORMATION":item.id==="academic"?"FORMATION ET DIPLÔMES":"FORMATION"}</b><i/><i/><i className="short"/>
            <b className="cv-ref-heading">{item.id==="executive"?"RÉALISATIONS":item.id==="academic"?"EXPÉRIENCE ACADÉMIQUE":"EXPÉRIENCE"}</b><i/><i/><i className="short"/>
            <b className="cv-ref-heading">{item.id==="creative"?"SAVOIR-FAIRE":"COMPÉTENCES"}</b><i/><i/><i className="short"/>
            {item.id==="minimal" && <b className="cv-ref-minimal-footer">LANGUES · CENTRES D’INTÉRÊT</b>}
            <span className="cv-ref-signature"/>
          </span>
          <span className="cv-reference-free">GRATUIT</span>
        </button>
        <div className="cv-reference-card-footer"><div><b>{"Modèle "+(index+1)+" · "+item.name}</b><small>{item.detail}</small></div><button type="button" className="cv-reference-preview-button" onClick={()=>{selectTemplate(item.id);onTemplateSelected?.();}}>Utiliser ce modèle</button></div>
      </article>)}
      <button type="button" className="cv-reference-blank-card" onClick={()=>{chooseBlankDesign();onTemplateSelected?.();}}><span>＋</span><b>Design vierge</b><small>Créer mon propre CV</small></button>
      {!visibleTemplates.length && <p className="cv-gallery-empty">Aucun modèle ne correspond à votre recherche.</p>}
    </div>
  </section>;
  return <section className="cv-canva">
    <div className="cv-canva-top">
      <div><b>Qu’allez-vous créer aujourd’hui ?</b><small>Choisissez un modèle de CV puis personnalisez-le librement.</small></div>
      <div className="cv-top-actions"><button type="button" className="cv-import-btn cv-open-free-canvas" onClick={openFreeCanvas}>Ouvrir l’espace pleine page</button><button type="button" className="cv-import-btn" onClick={() => photoRef.current?.click()}>＋ Photo de profil</button>{design.photoDataUrl && <button type="button" className="cv-remove-photo" onClick={() => onDesignChange({...design,photoDataUrl:undefined})}>Retirer</button>}<button type="button" className="cv-import-btn" onClick={() => fileRef.current?.click()} disabled={importing}>{importing ? "Importation…" : "＋ Importer un CV"}</button></div>
      <input ref={photoRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={async e=>{const file=e.target.files?.[0];if(!file)return;if(file.size>10*1024*1024){setMessage("La photo ne doit pas dépasser 10 Mo.");e.target.value="";return;}try{const data=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(new Error("Impossible de lire cette photo."));reader.onload=()=>{const img=new Image();img.onerror=()=>reject(new Error("Format de photo non pris en charge. Choisissez une image JPG ou PNG."));img.onload=()=>{const canvas=document.createElement("canvas");const scale=Math.min(1,480/Math.max(img.width,img.height));canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));const ctx=canvas.getContext("2d");if(!ctx){reject(new Error("Traitement de la photo impossible."));return;}ctx.drawImage(img,0,0,canvas.width,canvas.height);resolve(canvas.toDataURL("image/jpeg",0.78));};img.src=String(reader.result);};reader.readAsDataURL(file);});onDesignChange({...design,photoDataUrl:data});setMessage("Photo ajoutée au CV.");}catch(err){setMessage(err instanceof Error?err.message:"Impossible d’ajouter cette photo.");}finally{e.target.value="";}}}/>
      <input ref={fileRef} type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden onChange={e => void importCV(e.target.files?.[0])}/>
    </div>
    {message && <p className="cv-import-message" role="status">{message}</p>}
    <div className="cv-canva-workspace">
      <aside className="cv-tools">
        <div className="cv-tool-tabs">
          {screen !== "editor" && <button type="button" className={tab==="model"?"active":""} onClick={()=>setTab("model")}>Modèles</button>}
          <button type="button" className={tab==="style"?"active":""} onClick={()=>setTab("style")}>Style</button>
          <button type="button" className={tab==="sections"?"active":""} onClick={()=>setTab("sections")}>Blocs</button>
        </div>
        {tab === "model" && <div className="cv-tool-content cv-gallery-content">
          <div className="cv-gallery-titlebar">
            <div><b>Modèles</b><small>Choisissez votre présentation de CV</small></div>
            <span className="cv-gallery-count">{visibleTemplates.length} modèles</span>
          </div>
          <label className="cv-gallery-search">
            <span aria-hidden="true">⌕</span>
            <input value={templateSearch} onChange={event=>setTemplateSearch(event.target.value)} placeholder="Recherchez des modèles" aria-label="Rechercher un modèle de CV" />
            {templateSearch && <button type="button" onClick={()=>setTemplateSearch("")} aria-label="Effacer la recherche">×</button>}
          </label>
          <div className="cv-gallery-filter-heading"><span>Catégorie⌄</span><span>Style⌄</span><span>Langue⌄</span></div><div className="cv-gallery-filters" aria-label="Filtrer les modèles">
            {["Tous","Professionnel","Étudiant","Simple","Créatif"].map(category=><button type="button" key={category} className={templateCategory===category?"active":""} onClick={()=>setTemplateCategory(category)}>{category}</button>)}
          </div>
          <div className="cv-template-gallery">
            <button type="button" className="cv-gallery-card cv-gallery-blank" onClick={chooseBlankDesign}>
              <span className="cv-gallery-blank-paper"><span>＋</span><b>Design vierge</b></span>
              <span className="cv-gallery-caption"><b>Design vierge</b><small>Créer mon propre CV</small></span>
            </button>
            {visibleTemplates.map(item=><button type="button" key={item.id} className={"cv-gallery-card "+(template===item.id?"active":"")} onClick={()=>selectTemplate(item.id)} aria-pressed={template===item.id}>
              <span className={"cv-gallery-paper cv-page-"+item.id} role="img" aria-label={"Aperçu du modèle "+item.name}>
          <span className="cv-mini-sidebar"><i className="cv-mini-avatar"/><i className="cv-mini-side-title"/><i/><i/><i/><i/><i/></span>
          <span className="cv-mini-content"><i className="cv-mini-name"/><i className="cv-mini-role"/><i className="cv-mini-section"/><i/><i/><i/><i className="short"/><i className="cv-mini-section"/><i/><i/><i className="short"/><i className="cv-mini-section"/><i/><i/><i/><i className="short"/></span>
        </span>
              <span className="cv-gallery-caption"><b>{item.name}</b><small>{item.detail}</small></span>
              <span className="cv-gallery-menu" aria-hidden="true">•••</span><span className="cv-gallery-free">GRATUIT</span>
              {template===item.id && <span className="cv-gallery-check">✓</span>}
            </button>)}
            {!visibleTemplates.length && <p className="cv-gallery-empty">Aucun modèle ne correspond à votre recherche.</p>}
          </div>
        </div>}
        {tab === "style" && <div className="cv-tool-content"><b>Couleur principale</b><div className="cv-color-list">{presets.map(p=><button type="button" key={p.value} title={p.name} aria-label={p.name} className={design.accentColor===p.value?"selected":""} style={{background:p.value}} onClick={()=>onDesignChange({...design,accentColor:p.value})}/>)}</div>
          <label className="cv-style-label">Police du CV<select value={design.fontFamily} onChange={e=>onDesignChange({...design,fontFamily:e.target.value})}><option>Arial</option><option>Georgia</option><option>Verdana</option><option>Times New Roman</option></select></label>
          <label className="cv-style-label">Taille du texte<select value={design.fontSize ?? 10} onChange={e=>onDesignChange({...design,fontSize:Number(e.target.value)})}><option value={9}>Petit</option><option value={10}>Normal</option><option value={11}>Moyen</option><option value={12}>Grand</option><option value={13}>Très grand</option></select></label>
          <label className="cv-style-label">Alignement du texte<select value={design.textAlign ?? "left"} onChange={e=>onDesignChange({...design,textAlign:e.target.value as "left"|"center"|"right"})}><option value="left">À gauche</option><option value="center">Centré</option><option value="right">À droite</option></select></label>
        </div>}
        {tab === "sections" && <div className="cv-tool-content"><b>Organiser les blocs</b><small>Glissez les blocs pour changer leur ordre, ou utilisez les flèches.</small>
          {previewSections.map((section:any,index:number)=><div className="cv-section-order" key={section.id} draggable onDragStart={()=>setDragging(section.id)} onDragOver={e=>e.preventDefault()} onDrop={()=>reorder(section.id)}><span>⠿ {section.label}</span><span><button type="button" disabled={index===0} onClick={()=>move(section.id,-1)}>↑</button><button type="button" disabled={index===previewSections.length-1} onClick={()=>move(section.id,1)}>↓</button></span></div>)}
        </div>}
      </aside>
      <div className="cv-canvas-area"><div className="cv-canvas-hint">APERÇU A4 · Touchez directement un texte pour le modifier. Utilisez « Blocs » pour réorganiser les rubriques.</div>
        <article className={"cv-page cv-page-"+template} style={{fontFamily:design.fontFamily,"--cv-accent":design.accentColor,"--cv-body-size":`${design.fontSize ?? 10}px`,"--cv-text-align":design.textAlign ?? "left"} as React.CSSProperties}>
          <header className="cv-page-header cv-direct-edit">
            {design.photoDataUrl && <img className="cv-profile-photo" src={design.photoDataUrl} alt="Photo de profil du CV" />}
            <h3><span contentEditable suppressContentEditableWarning data-placeholder="Prénom" onBlur={e=>setField("firstName",e.currentTarget.innerText.trim())}>{value.firstName}</span>{" "}<span contentEditable suppressContentEditableWarning data-placeholder="Nom" onBlur={e=>setField("lastName",e.currentTarget.innerText.trim())}>{value.lastName}</span></h3>
            {value.jobTitle?.trim() && <p contentEditable suppressContentEditableWarning data-placeholder="Intitulé du poste recherché" onBlur={e=>setField("jobTitle",e.currentTarget.innerText.trim())}>{value.jobTitle}</p>}
            {([["phone", value.phone], ["email", value.email], ["city", value.city]] as const).some(([, text]) => text?.trim()) && <small className="cv-contact-edit">
              {([["phone", value.phone], ["email", value.email], ["city", value.city]] as const).filter(([, text]) => text?.trim()).map(([field, text], index, list) => <React.Fragment key={field}>{index > 0 && " · "}<span contentEditable suppressContentEditableWarning data-placeholder={field === "phone" ? "Téléphone" : field === "email" ? "E-mail" : "Ville"} onBlur={e=>setField(field,e.currentTarget.innerText.trim())}>{text}</span></React.Fragment>)}
            </small>}
          </header>
          {!(design.elements || []).some(item => item.type === "section") && previewSections.map((section:any)=><section className="cv-page-section cv-direct-edit-section" key={section.id} draggable onDragStart={()=>setDragging(section.id)} onDragOver={e=>e.preventDefault()} onDrop={()=>reorder(section.id)}>
            <h4 className="cv-page-section-heading"><span>{section.title}</span><span className="cv-page-section-actions"><button type="button" aria-label={"Monter "+section.label} title="Monter" onClick={()=>move(section.id,-1)} disabled={design.sectionOrder.indexOf(section.id)===0}>↑</button><button type="button" aria-label={"Descendre "+section.label} title="Descendre" onClick={()=>move(section.id,1)} disabled={design.sectionOrder.indexOf(section.id)===design.sectionOrder.length-1}>↓</button></span></h4>
            <div className="cv-inline-content" contentEditable suppressContentEditableWarning data-placeholder={"Cliquez pour saisir votre "+section.label.toLocaleLowerCase("fr")} onBlur={e=>setField(section.id as keyof CVEditorData,e.currentTarget.innerText.replace(/\n+$/,""))}>{value[section.id as keyof CVEditorData] || ""}</div>
          </section>)}
          {(design.elements || []).filter(item => item.type !== "section" || (!!item.field && String(value[item.field] ?? "").trim().length > 0)).map(item => <div key={item.id} className="cv-preview-custom" style={{left:item.x+"%",top:item.y+"%",width:item.w+"%",height:item.h+"%",color:item.color||"#263342",fontSize:item.fontSize||14,background:item.type==="shape"?(item.background||"#dce7f5"):"transparent"}}>{item.type==="image"?<img src={item.src} alt="Élément du CV"/>:item.type==="shape"?null:item.type==="section" && item.field?<div className="cv-preview-section"><b>{item.label}</b><span>{value[item.field]}</span></div>:item.content}</div>)}
        </article>
      </div>
    </div>
    {showFreeCanvas && <CVFreeCanvas design={freeCanvasDesign} value={value} onDesignChange={onDesignChange} onValueChange={onChange} onClose={() => setShowFreeCanvas(false)} onBackToModels={onBackToModels} />}
  </section>;
}
