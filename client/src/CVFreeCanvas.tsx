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
  bold?: boolean;
  italic?: boolean;
  textAlign?: "left" | "center" | "right";
  imageShape?: "square" | "rounded" | "circle";
};

type Props = {
  design: CVDesign;
  value: CVEditorData;
  onDesignChange: (design: CVDesign) => void;
  onValueChange: (value: CVEditorData) => void;
  onClose: () => void;
};

type Gesture = { id: string; mode: "move" | "resize"; pointerX: number; pointerY: number; x: number; y: number; w: number; h: number };

const makeElement = (type: CVCanvasElement["type"]): CVCanvasElement => ({
  id: "cv-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7),
  type, x: 10, y: 12, w: type === "shape" ? 28 : 72, h: type === "shape" ? 10 : 8,
  content: type === "heading" ? "Nouveau titre" : type === "text" ? "Saisissez votre texte" : "",
  color: "#263342", background: "#dce7f5", fontSize: type === "heading" ? 22 : 14, fontFamily: "Arial", textAlign: "left", imageShape: "rounded",
});

export default function CVFreeCanvas({ design, value, onDesignChange, onValueChange, onClose }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const profileRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const elements = design.elements || [];
  const active = elements.find(item => item.id === selected);

  const update = (id: string, patch: Partial<CVCanvasElement>) => {
    const current = elements.find(item => item.id === id);
    if (current?.type === "section" && current.field && patch.content !== undefined) onValueChange({ ...value, [current.field]: patch.content });
    onDesignChange({ ...design, elements: elements.map(item => item.id === id ? { ...item, ...patch } : item) });
  };
  const add = (type: CVCanvasElement["type"]) => {
    const item = makeElement(type);
    onDesignChange({ ...design, elements: [...elements, item] });
    setSelected(item.id);
  };
  const remove = () => {
    if (!selected) return;
    onDesignChange({ ...design, elements: elements.filter(item => item.id !== selected) });
    setSelected(null);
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
  const addImage = (file?: File, asProfile = false) => {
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
        const src = canvas.toDataURL("image/jpeg", 0.82);
        if (asProfile) {
          onDesignChange({ ...design, photoDataUrl: src });
        } else {
          const item = { ...makeElement("image"), src, w: 36, h: 28 };
          onDesignChange({ ...design, elements: [...(design.elements || []), item] });
          setSelected(item.id);
        }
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
        <button type="button" onClick={() => imageRef.current?.click()}>＋ Image</button>
        <input ref={profileRef} hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={event => { addImage(event.target.files?.[0], true); event.currentTarget.value = ""; }}/>
        <input ref={imageRef} hidden type="file" accept="image/*" onChange={event => addImage(event.target.files?.[0])}/>
      </div>
      <div className="cv-free-actions">
        <label>Zoom <select aria-label="Zoom" value={zoom} onChange={event => setZoom(Number(event.target.value))}><option value={60}>60 %</option><option value={75}>75 %</option><option value={90}>90 %</option><option value={100}>100 %</option><option value={125}>125 %</option></select></label>
        <button type="button" className="cv-free-done" onClick={onClose}>Terminer</button>
      </div>
    </header>
    <div className="cv-free-main">
      <aside className="cv-free-properties">
        <b>Éléments</b>
        <small>Ajoutez du contenu puis touchez-le pour le sélectionner et le déplacer.</small>
        {active ? <>
          <div className="cv-free-selected">Élément sélectionné : {active.type === "heading" ? "Titre" : active.type === "text" ? "Texte" : active.type === "section" ? active.label : active.type === "shape" ? "Forme" : "Image"}</div>
          {(active.type === "text" || active.type === "heading" || active.type === "section") && <label>{active.type === "section" ? "Contenu de la rubrique" : "Contenu"}<textarea value={active.type === "section" && active.field ? value[active.field] : active.content || ""} onChange={event => update(active.id, { content: event.target.value })}/></label>}
          {active.type !== "image" && <label>Couleur<input type="color" value={active.color || "#263342"} onChange={event => update(active.id, { color: event.target.value })}/></label>}
          {(active.type === "text" || active.type === "heading" || active.type === "section") && <>
            <label>Police d’écriture<select value={active.fontFamily || "Arial"} onChange={event => update(active.id, { fontFamily: event.target.value })}><option value="Arial">Arial</option><option value="Georgia">Georgia</option><option value="Verdana">Verdana</option><option value="Trebuchet MS">Trebuchet MS</option><option value="Times New Roman">Times New Roman</option><option value="Courier New">Courier New</option></select></label>
            <label>Taille du texte<input type="range" min="8" max="42" value={active.fontSize || 14} onChange={event => update(active.id, { fontSize: Number(event.target.value) })}/></label>
            <div className="cv-free-format-row"><label><input type="checkbox" checked={!!active.bold} onChange={event => update(active.id, { bold: event.target.checked })}/> Gras</label><label><input type="checkbox" checked={!!active.italic} onChange={event => update(active.id, { italic: event.target.checked })}/> Italique</label></div>
            <label>Alignement<select value={active.textAlign || "left"} onChange={event => update(active.id, { textAlign: event.target.value as "left" | "center" | "right" })}><option value="left">À gauche</option><option value="center">Centré</option><option value="right">À droite</option></select></label>
          </>}
          {active.type === "shape" && <label>Couleur de fond<input type="color" value={active.background || "#dce7f5"} onChange={event => update(active.id, { background: event.target.value })}/></label>}
          {active.type === "image" && <label>Forme de l’image<select value={active.imageShape || "rounded"} onChange={event => update(active.id, { imageShape: event.target.value as "square" | "rounded" | "circle" })}><option value="square">Carrée</option><option value="rounded">Coins arrondis</option><option value="circle">Ronde</option></select></label>}
          <div className="cv-free-property-actions"><button type="button" onClick={() => changeLayer(1)}>Avancer</button><button type="button" onClick={() => changeLayer(-1)}>Reculer</button><button type="button" onClick={duplicate}>Dupliquer</button><button type="button" onClick={remove}>Supprimer</button></div>
        </> : <p className="cv-free-empty">Aucun élément sélectionné. Choisissez un élément sur la page pour le modifier.</p>}
        <div className="cv-free-layer-list"><b>Calques ({elements.length})</b>{elements.map((item, index) => <button type="button" key={item.id} className={selected === item.id ? "active" : ""} onClick={() => setSelected(item.id)}>{index + 1}. {item.type === "heading" ? "Titre" : item.type === "text" ? (item.content || "Texte").slice(0, 22) : item.type === "section" ? item.label : item.type === "shape" ? "Forme" : "Image"}</button>)}</div>
      </aside>
      <main className="cv-free-workspace">
        <div className="cv-free-stage-wrap">
          <div className="cv-free-stage" ref={stageRef} style={{ width: `min(${zoom}%, 760px)` }} onPointerMove={movePointer} onPointerUp={finishPointer} onPointerCancel={finishPointer} onPointerDown={() => setSelected(null)}>
            <div className="cv-free-page-base">
              <div className="cv-free-base-header" style={{ background: design.accentColor }}>
                {design.photoDataUrl && <img className="cv-free-profile-photo" src={design.photoDataUrl} alt="Photo de profil"/>}
                <div className="cv-free-base-identity"><b>{[value.firstName,value.lastName].filter(Boolean).join(" ") || "Votre nom"}</b><small>{value.jobTitle || "Intitulé du poste"} · {[value.phone,value.email,value.city].filter(Boolean).join(" · ")}</small></div>
              </div>
              <div className="cv-free-base-guides"><span>Déplacez les rubriques et éléments sur cette page</span></div>
            </div>
            {elements.map(item => <div key={item.id} className={"cv-free-object " + (selected === item.id ? "selected" : "")} style={{ left: item.x + "%", top: item.y + "%", width: item.w + "%", height: item.h + "%", color: item.color || "#263342", fontSize: item.fontSize || 14, fontFamily: item.fontFamily || "Arial", fontWeight: item.bold ? 700 : 400, fontStyle: item.italic ? "italic" : "normal", textAlign: item.textAlign || "left", background: item.type === "shape" ? item.background : "transparent" }} onPointerDown={event => begin(event, item, "move")} onClick={event => { event.stopPropagation(); setSelected(item.id); }}>
              {item.type === "image" ? <img src={item.src} alt="Élément ajouté au CV" style={{ borderRadius: item.imageShape === "circle" ? "50%" : item.imageShape === "square" ? "0" : "12px" }}/> : item.type === "shape" ? null : item.type === "section" && item.field ? <div className="cv-free-section-object" style={{ fontFamily: item.fontFamily || "Arial", fontSize: item.fontSize || 14, fontWeight: item.bold ? 700 : 400, fontStyle: item.italic ? "italic" : "normal", textAlign: item.textAlign || "left" }}><b>{item.label}</b><span>{value[item.field] || "Touchez pour saisir le contenu"}</span></div> : <div>{item.content}</div>}
              {selected === item.id && <button type="button" className="cv-free-resize" aria-label="Redimensionner" onPointerDown={event => begin(event, item, "resize")}>↘</button>}
            </div>)}
          </div>
        </div>
      </main>
    </div>
    <footer className="cv-free-footer"><span>Conseil : sur iPhone, faites glisser un élément avec le doigt. Utilisez la poignée pour le redimensionner.</span><button type="button" onClick={onClose}>Enregistrer les modifications</button></footer>
  </div>;
}
