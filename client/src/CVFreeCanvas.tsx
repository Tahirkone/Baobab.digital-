import React, { useRef, useState } from "react";
import type { CVDesign, CVEditorData } from "./CVVisualEditor";

export type CVCanvasElement = {
  id: string;
  type: "text" | "heading" | "shape" | "image" | "section";
  field?: "summary" | "experience" | "education" | "skills" | "languages" | "interests";
  label?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  content?: string;
  color?: string;
  background?: string;
  fontSize?: number;
  src?: string;
  fontFamily?: string;
  fontWeight?: "normal" | "bold";
  fontStyle?: "normal" | "italic";
  textAlign?: "left" | "center" | "right";
  textBackground?: string;
  textDecoration?: "none" | "underline";
  imageFit?: "cover" | "contain";
  imagePosition?: string;
  opacity?: number;
};

type Props = {
  design: CVDesign;
  value: CVEditorData;
  onDesignChange: (design: CVDesign) => void;
  onValueChange: (value: CVEditorData) => void;
  onClose: () => void;
  onBackToModels?: () => void;
};

type Gesture = { id: string; mode: "move" | "resize"; pointerX: number; pointerY: number; x: number; y: number; w: number; h: number };

function ToolIcon({ name }: { name: string }) {
  const common = { width: 25, height: 25, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  const paths: Record<string, React.ReactNode> = {
    edit: <><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/></>,
    font: <><path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/></>,
    "text-style": <><path d="M4 6h16"/><path d="M8 6v14"/><path d="M16 6v14"/><path d="M6 20h4"/><path d="M14 20h4"/></>,
    size: <><path d="M4 7V4h16v3"/><path d="M12 4v16"/><path d="M8 20h8"/></>,
    color: <><path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.5-3.3 1.8 1.8 0 0 1 1.4-3h1.2A4.9 4.9 0 0 0 22 9.8C22 6 17.5 3 12 3Z"/><path d="M7.5 10h.01M10 7.5h.01M15 7.5h.01"/></>,
    format: <><path d="M4 6h16"/><path d="M4 12h10"/><path d="M4 18h13"/><path d="m18 10 2 2-2 2"/></>,
    advanced: <><path d="M4 7V4h16v3"/><path d="M12 4v16"/><path d="M8 20h8"/><path d="m3 12 3-3 3 3"/></>,
    effects: <><circle cx="12" cy="12" r="9"/><path d="M12 3v18a9 9 0 0 0 0-18Z"/></>,
    animate: <><circle cx="12" cy="12" r="8"/><path d="M12 4v4l3 2"/><path d="M4 4 2 2M20 4l2-2"/></>,
    opacity: <><path d="M12 3 3 12l9 9 9-9Z"/><path d="m8 8 8 8"/></>,
    layers: <><path d="m12 3 9 5-9 5-9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/></>,
    position: <><path d="M12 2v20M2 12h20"/><path d="m8 6 4-4 4 4M8 18l4 4 4-4M6 8l-4 4 4 4M18 8l4 4-4 4"/></>,
    more: <><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></>,
    duplicate: <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></>,
    delete: <><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></>,
    resize: <><path d="M7 17 17 7"/><path d="M8 7h9v9"/></>,
  };
  return <svg {...common}>{paths[name] || paths.more}</svg>;
}


const makeElement = (type: CVCanvasElement["type"]): CVCanvasElement => ({
  id: "cv-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7),
  type, x: 10, y: 12, w: type === "shape" ? 28 : 72, h: type === "shape" ? 10 : 8,
  content: type === "heading" ? "Nouveau titre" : type === "text" ? "Saisissez votre texte" : "",
  color: "#263342", background: "#dce7f5", fontSize: type === "heading" ? 22 : 14,
});

export default function CVFreeCanvas({ design, value, onDesignChange, onValueChange, onClose, onBackToModels }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const profileRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<string | null>(() => design.elements?.find(item => item.type === "section")?.id || design.elements?.[0]?.id || null);
  const [zoom, setZoom] = useState(100);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [activeTool, setActiveTool] = useState<string | null>("edit");
  const elements = design.elements || [];
  const active = elements.find(item => item.id === selected);
  React.useEffect(() => {
    if (!selected && elements.length) {
      const first = elements.find(item => item.type === "section") || elements[0];
      setSelected(first.id);
      setActiveTool("edit");
    }
  }, [elements, selected]);

  const update = (id: string, patch: Partial<CVCanvasElement>) => {
    const current = elements.find(item => item.id === id);
    if (current?.type === "section" && current.field && patch.content !== undefined) onValueChange({ ...value, [current.field]: patch.content });
    onDesignChange({ ...design, elements: elements.map(item => item.id === id ? { ...item, ...patch } : item) });
  };
  const add = (type: CVCanvasElement["type"]) => {
    const item = makeElement(type);
    onDesignChange({ ...design, elements: [...elements, item] });
    setSelected(item.id);
    setActiveTool("text");
  };
  const remove = () => {
    if (!selected) return;
    onDesignChange({ ...design, elements: elements.filter(item => item.id !== selected) });
    setSelected(null);
    setActiveTool(null);
  };
  const changeLayer = (direction: -1 | 1) => {
    if (!selected) return;
    const index = elements.findIndex(item => item.id === selected);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= elements.length) return;
    const reordered = [...elements];
    [reordered[index], reordered[next]] = [reordered[next], reordered[index]];
    onDesignChange({ ...design, elements: reordered });
  };
  const duplicate = () => {
    if (!active) return;
    const copy = { ...active, id: "cv-" + Date.now().toString(36), x: Math.min(88, active.x + 3), y: Math.min(94, active.y + 3) };
    onDesignChange({ ...design, elements: [...elements, copy] });
    setSelected(copy.id);
  };
  const begin = (event: React.PointerEvent, item: CVCanvasElement, mode: "move" | "resize") => {
    event.preventDefault();
    event.stopPropagation();
    setSelected(item.id);
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    setGesture({ id: item.id, mode, pointerX: event.clientX, pointerY: event.clientY, x: item.x, y: item.y, w: item.w, h: item.h });
  };
  const movePointer = (event: React.PointerEvent) => {
    if (!gesture || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const dx = (event.clientX - gesture.pointerX) / rect.width * 100;
    const dy = (event.clientY - gesture.pointerY) / rect.height * 100;
    if (gesture.mode === "move") {
      update(gesture.id, { x: Math.max(0, Math.min(100 - gesture.w, gesture.x + dx)), y: Math.max(0, Math.min(100 - gesture.h, gesture.y + dy)) });
    } else {
      update(gesture.id, { w: Math.max(8, Math.min(100 - gesture.x, gesture.w + dx)), h: Math.max(4, Math.min(100 - gesture.y, gesture.h + dy)) });
    }
  };
  const finishPointer = () => setGesture(null);
  const nudge = (dx: number, dy: number) => { if (!active) return; update(active.id, { x: Math.max(0, Math.min(100-active.w, active.x+dx)), y: Math.max(0, Math.min(100-active.h, active.y+dy)) }); };
  const addProfilePhoto = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { window.alert("Choisissez une image JPG, PNG ou WebP."); return; }
    if (file.size > 10 * 1024 * 1024) { window.alert("La photo ne doit pas dépasser 10 Mo."); if (profileRef.current) profileRef.current.value = ""; return; }
    const reader = new FileReader();
    reader.onerror = () => window.alert("Impossible de lire cette photo.");
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => window.alert("Cette photo ne peut pas être ouverte.");
      image.onload = () => {
        const scale = Math.min(1, 640 / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext("2d");
        if (!context) { window.alert("Impossible de préparer la photo."); return; }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        onDesignChange({ ...design, photoDataUrl: canvas.toDataURL("image/jpeg", 0.82) });
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    if (profileRef.current) profileRef.current.value = "";
  };

  const addImage = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return;
    if (file.size > 8 * 1024 * 1024) { window.alert("Choisissez une image de moins de 8 Mo."); if (imageRef.current) imageRef.current.value = ""; return; }
    const reader = new FileReader();
    reader.onerror = () => window.alert("Impossible de lire cette image. Essayez un autre fichier.");
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => window.alert("Cette image ne peut pas être ouverte. Essayez un fichier JPG ou PNG.");
      image.onload = () => {
        const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext("2d");
        if (!context) { window.alert("Impossible de préparer cette image."); return; }
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const item = { ...makeElement("image"), src: canvas.toDataURL("image/jpeg", 0.82), w: 36, h: 28 };
        onDesignChange({ ...design, elements: [...(design.elements || []), item] });
        setSelected(item.id);
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    if (imageRef.current) imageRef.current.value = "";
  };

  return <div className="cv-free-editor" role="dialog" aria-modal="true" aria-label="Espace de création du CV">
    <header className="cv-free-toolbar">
      <div className="cv-free-brand"><b>Espace de création</b><small>Page libre · format A4</small></div>
      <div className="cv-free-tools">
        <button type="button" onClick={() => add("text")}>＋ Texte</button>
        <button type="button" onClick={() => add("heading")}>＋ Titre</button>
        <button type="button" onClick={() => add("shape")}>＋ Forme</button>
        <button type="button" onClick={() => profileRef.current?.click()}>＋ Photo profil</button>
        <input ref={profileRef} hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={event => addProfilePhoto(event.target.files?.[0])}/>
        <button type="button" onClick={() => imageRef.current?.click()}>＋ Image</button>
        <input ref={imageRef} hidden type="file" accept="image/*" onChange={event => addImage(event.target.files?.[0])}/>
      </div>
      <div className="cv-free-actions">
        <label>Zoom <select aria-label="Zoom" value={zoom} onChange={event => setZoom(Number(event.target.value))}><option value={60}>60 %</option><option value={75}>75 %</option><option value={90}>90 %</option><option value={100}>100 %</option><option value={125}>125 %</option></select></label>
        <button type="button" className="cv-free-done" onClick={onClose}>Terminer</button>
      </div>
    </header>
    <div className="cv-free-main">
      <aside className={"cv-free-properties " + (active ? "has-selection" : "is-empty") + (activeTool ? " tool-open" : " tool-closed")}>
        {active ? <>
          <b>Modifier l’élément</b>
          <div className="cv-free-selected">Élément sélectionné : {active.type === "heading" ? "Titre" : active.type === "text" ? "Texte" : active.type === "section" ? active.label : active.type === "shape" ? "Forme" : "Image"}</div>
          <div className="cv-free-quick-actions" aria-label="Actions rapides sur l’élément sélectionné">
            <button type="button" onClick={duplicate}><ToolIcon name="duplicate"/><span>Dupliquer</span></button>
            <button type="button" className="danger" onClick={remove}><ToolIcon name="delete"/><span>Supprimer</span></button>
            <button type="button" onClick={()=>setActiveTool("more")}><ToolIcon name="more"/><span>Plus d’options</span></button>
          </div>
          {activeTool === "edit" && (active.type === "text" || active.type === "heading" || active.type === "section") && <label>{active.type === "section" ? "Contenu de la rubrique" : "Contenu"}<textarea value={active.type === "section" && active.field ? value[active.field] : active.content || ""} onChange={event => update(active.id, { content: event.target.value })}/></label>}
          {(activeTool === "color" || activeTool === "effects") && active.type !== "image" && <label>Couleur<input type="color" value={active.color || "#263342"} onChange={event => update(active.id, { color: event.target.value })}/></label>}
          {(active.type === "text" || active.type === "heading" || active.type === "section") && <>
            {activeTool === "font" && <label>Police d’écriture<select value={active.fontFamily || "Arial"} onChange={event=>update(active.id,{fontFamily:event.target.value})}><option>Arial</option><option>Georgia</option><option>Verdana</option><option>Tahoma</option><option>Trebuchet MS</option><option>Times New Roman</option><option>Courier New</option><option>Inter</option></select></label>}
            {activeTool === "size" && <label>Taille du texte<input type="range" min="8" max="42" value={active.fontSize || 14} onChange={event => update(active.id, { fontSize: Number(event.target.value) })}/><small>{active.fontSize || 14} px</small></label>}
            {activeTool === "format" && <label>Alignement<select value={active.textAlign || "left"} onChange={event=>update(active.id,{textAlign:event.target.value as "left"|"center"|"right"})}><option value="left">À gauche</option><option value="center">Centré</option><option value="right">À droite</option></select></label>}
            {activeTool === "advanced" && <label>Surlignage du texte<input type="color" value={active.textBackground || "#ffffff"} onChange={event => update(active.id, { textBackground: event.target.value })}/></label>}
            {(activeTool === "text-style" || activeTool === "format") && <div className="cv-free-format-row"><button type="button" className={active.fontWeight==="bold"?"active":""} aria-pressed={active.fontWeight==="bold"} onClick={()=>update(active.id,{fontWeight:active.fontWeight==="bold"?"normal":"bold"})}><b>G</b> Gras</button><button type="button" className={active.fontStyle==="italic"?"active":""} aria-pressed={active.fontStyle==="italic"} onClick={()=>update(active.id,{fontStyle:active.fontStyle==="italic"?"normal":"italic"})}><i>I</i> Italique</button><button type="button" className={active.textDecoration==="underline"?"active":""} aria-pressed={active.textDecoration==="underline"} onClick={()=>update(active.id,{textDecoration:active.textDecoration==="underline"?"none":"underline"})}><u>S</u> Souligné</button></div>}
          </>}
          {(activeTool === "color" || activeTool === "effects") && active.type === "shape" && <label>Couleur de fond<input type="color" value={active.background || "#dce7f5"} onChange={event => update(active.id, { background: event.target.value })}/></label>}
          {activeTool === "advanced" && active.type === "image" && <>
            <label>Affichage de l’image<select value={active.imageFit || "cover"} onChange={event=>update(active.id,{imageFit:event.target.value as "cover"|"contain"})}><option value="cover">Remplir le cadre</option><option value="contain">Afficher toute l’image</option></select></label>
            <label>Cadrage<select value={active.imagePosition || "center"} onChange={event=>update(active.id,{imagePosition:event.target.value})}><option value="center">Centré</option><option value="top">Haut</option><option value="bottom">Bas</option><option value="left">Gauche</option><option value="right">Droite</option></select></label>
          </>}
          {activeTool === "opacity" && <label>Transparence · {Math.round((active.opacity ?? 1)*100)} %<input type="range" min="10" max="100" value={Math.round((active.opacity ?? 1)*100)} onChange={event=>update(active.id,{opacity:Number(event.target.value)/100})}/></label>}
          {activeTool === "position" && <div className="cv-canva-nudge"><button type="button" onClick={()=>nudge(0,-1)}>↑</button><button type="button" onClick={()=>nudge(-1,0)}>←</button><button type="button" onClick={()=>nudge(1,0)}>→</button><button type="button" onClick={()=>nudge(0,1)}>↓</button></div>}
          {activeTool === "layers" && <div className="cv-canva-layer-list">{[...elements].reverse().map((layer,index)=><button type="button" key={layer.id} className={selected===layer.id?"active":""} onClick={()=>setSelected(layer.id)}>{layer.label || layer.content || layer.type} · Calque {elements.length-index}</button>)}</div>}
          {activeTool === "animate" && <small>Les animations ne sont pas incluses dans un CV PDF imprimable.</small>}
          {activeTool === "more" && <div className="cv-canva-add-grid"><button type="button" onClick={()=>add("text")}>＋ Texte</button><button type="button" onClick={()=>add("heading")}>＋ Titre</button><button type="button" onClick={()=>add("shape")}>＋ Forme</button><button type="button" onClick={()=>profileRef.current?.click()}>＋ Photo</button><button type="button" onClick={()=>imageRef.current?.click()}>＋ Image</button><button type="button" onClick={duplicate}>Dupliquer</button><button type="button" onClick={remove}>Supprimer</button></div>}
          {(activeTool === "position" || activeTool === "more" || activeTool === "layers") && <div className="cv-free-property-actions"><button type="button" onClick={() => changeLayer(1)}>Avancer</button><button type="button" onClick={() => changeLayer(-1)}>Reculer</button><button type="button" onClick={duplicate}>Dupliquer</button><button type="button" onClick={remove}>Supprimer</button></div>}
        </> : <><b>Modifier l’élément</b><div className="cv-free-selected">Touchez un élément sur la feuille pour le sélectionner.</div></>}
      </aside>
      <main className="cv-free-workspace">
        <div className="cv-free-stage-wrap">
          <div className="cv-free-stage" ref={stageRef} style={{ width: `min(${zoom}%, 760px)` }} onPointerMove={movePointer} onPointerUp={finishPointer} onPointerCancel={finishPointer} onPointerDown={() => setSelected(null)}>
            <div className="cv-free-page-base">
              <div className={"cv-free-base-header" + (design.photoDataUrl ? " has-profile-photo" : "")} style={{ background: design.accentColor }}>
                {design.photoDataUrl && <img src={design.photoDataUrl} alt="Photo de profil" />}
                <div><b>{[value.firstName,value.lastName].filter(Boolean).join(" ") || "Votre nom"}</b><small>{value.jobTitle || "Intitulé du poste"} · {[value.phone,value.email,value.city].filter(Boolean).join(" · ")}</small></div>
                {design.photoDataUrl && <button type="button" className="cv-free-remove-profile" onPointerDown={event=>event.stopPropagation()} onClick={()=>onDesignChange({...design,photoDataUrl:undefined})}>Retirer la photo</button>}
              </div>
              <div className="cv-free-base-guides"><span>Déplacez les rubriques et éléments sur cette page</span></div>
            </div>
            {elements.map(item => <div key={item.id} className={"cv-free-object " + (selected === item.id ? "selected" : "")} style={{ left: item.x + "%", top: item.y + "%", width: item.w + "%", height: item.h + "%", color: item.color || "#263342", fontSize: item.fontSize || 14, fontFamily: item.fontFamily || "Arial", fontWeight: item.fontWeight || "normal", fontStyle: item.fontStyle || "normal", textAlign: item.textAlign || "left", textDecoration: item.textDecoration || "none", opacity: item.opacity ?? 1, background: item.type === "shape" ? item.background : item.textBackground || "transparent" }} onPointerDown={event => begin(event, item, "move")} onClick={event => { event.stopPropagation(); setSelected(item.id); setActiveTool("edit"); }}>
              {item.type === "image" ? <img src={item.src} alt="Élément ajouté au CV" style={{width:"100%",height:"100%",objectFit:item.imageFit || "cover",objectPosition:item.imagePosition || "center"}}/> : item.type === "shape" ? null : item.type === "section" && item.field ? <div className="cv-free-section-object"><b>{item.label}</b><span>{value[item.field] || "Touchez pour saisir le contenu"}</span></div> : <div>{item.content}</div>}
              {selected === item.id && <button type="button" className="cv-free-resize" aria-label="Redimensionner" onPointerDown={event => begin(event, item, "resize")}><ToolIcon name="resize"/></button>}
            </div>)}
          </div>
        </div>
      </main>
    </div>
    <footer className="cv-free-footer cv-canva-dock">
      <nav className="cv-free-mobile-nav" aria-label="Raccourcis de modification">
        {[
          ["edit","Modification"],["font","Police"],["text-style","Styles de texte"],["size","Taille de police"],
          ["color","Couleur"],["format","Format"],["advanced","Avancé"],["effects","Effets"],
          ["animate","Animer"],["opacity","Transparence"],["layers","Calques"],["position","Position"],["more","Plus"]
        ].map(([id,label])=><button type="button" key={id} className={activeTool===id?"active":""} aria-pressed={activeTool===id} onClick={()=>setActiveTool(activeTool===id?null:id)}><span className="cv-tool-icon"><ToolIcon name={id}/></span><small>{label}</small></button>)}
      </nav>
      <button type="button" className="cv-free-finish" onClick={onClose} aria-label="Terminer les modifications">✓</button>
    </footer>
  </div>;
}
