import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Document, ImageRun, Packer, Paragraph, TextRun } from "docx";
import { jsPDF } from "jspdf";
import { sb } from "./supabase";
import type { Service } from "./store";
import CVVisualEditor, { type CVDesign } from "./CVVisualEditor";
import CVGuidedForm from "./CVGuidedForm";

type CVData = {
  firstName: string; lastName: string; jobTitle: string; phone: string; email: string;
  city: string; summary: string; education: string; experience: string;
  skills: string; languages: string; interests: string;
};
type Draft = { id: string; order_id: string; template: "classic" | "modern" | "student" | "minimal" | "elegant" | "creative" | "executive" | "compact" | "sidebar" | "academic"; data: CVData & { _design?: CVDesign }; created_at: string };
type Order = { id: string; number: string; total_fcfa: number; price_finalized: boolean; status: string };
type Payment = { order_id: string; status: string; amount_fcfa: number };
type CVVersion = { id: string; version_number: number; template: Draft["template"]; created_at: string };
const emptyCV: CVData = {
  firstName: "", lastName: "", jobTitle: "", phone: "", email: "", city: "",
  summary: "", education: "", experience: "", skills: "", languages: "", interests: "",
};
const labels: Record<Draft["template"], string> = { classic: "Classique", modern: "Moderne", student: "Étudiant", minimal: "Minimaliste", elegant: "Élégant", creative: "Créatif", executive: "Cadre", compact: "Compact", sidebar: "Colonne latérale", academic: "Académique" };
const money = (n: number) => n.toLocaleString("fr-FR") + " FCFA";
const fileBase = (d: CVData) => ("CV-" + d.firstName + "-" + d.lastName).normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9-]/gi,"-").replace(/-+/g,"-").replace(/^-|-$/g,"") || "CV-CYBER";
const lines = (value: string) => value.split(/\r?\n/).map(x => x.trim()).filter(Boolean);

export default function CVBuilder({ userId, guest, services, onAuth, onBack, onOpenOrder }: {
  userId: string; guest: boolean; services: Service[]; onAuth: () => void; onBack: () => void; onOpenOrder: (number: string) => void;
}) {
  const [form,setForm] = useState<CVData>(emptyCV);
  const [template,setTemplate] = useState<Draft["template"]>("modern");
  const [design,setDesign] = useState<CVDesign>({accentColor:"#2457a7",fontFamily:"Arial",sectionOrder:["summary","experience","education","skills","languages","interests"],fontSize:10,textAlign:"left"});
  const [drafts,setDrafts] = useState<Draft[]>([]);
  const [orders,setOrders] = useState<Record<string,Order>>({});
  const [payments,setPayments] = useState<Payment[]>([]);
  const [loading,setLoading] = useState(false);
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  const [draftId,setDraftId] = useState<string | null>(null);
  const [saveState,setSaveState] = useState<"idle"|"saving"|"saved"|"error">("idle");
  const [hasLoadedDraft,setHasLoadedDraft] = useState(false);
  const [expandedHistoryId,setExpandedHistoryId] = useState<string | null>(null);
  const [versions,setVersions] = useState<Record<string,CVVersion[]>>({});
  const saveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestSave = React.useRef(0);
  const cvService = useMemo(() => services.find(s => s.active && s.kind === "prestation" && /cv/i.test(s.name)),[services]);

  const reload = useCallback(async () => {
    if (guest || !userId) { setDrafts([]); return; }
    setLoading(true);
    try {
      const {data,error} = await sb.from("cyber_cv_drafts").select("id,order_id,template,data,created_at").eq("client_id",userId).not("order_id","is",null).order("created_at",{ascending:false});
      if (error) throw error;
      const rows = (data || []) as Draft[];
      setDrafts(rows);
      const { data: looseDraft, error: looseError } = await sb.from("cyber_cv_drafts")
        .select("id,template,data,created_at").eq("client_id",userId).is("order_id",null)
        .order("updated_at",{ascending:false}).limit(1).maybeSingle();
      if (looseError) throw looseError;
      if (looseDraft) {
        setDraftId(looseDraft.id);
        setTemplate(looseDraft.template as Draft["template"]);
        const restored = {...emptyCV,...looseDraft.data};
        setForm(Object.fromEntries(Object.entries(restored).filter(([key])=>key!=="_design")) as CVData);
        if (looseDraft.data?._design) setDesign(looseDraft.data._design as CVDesign);
      }
      setHasLoadedDraft(true);
      const ids = rows.map(x => x.order_id);
      if (!ids.length) { setOrders({}); setPayments([]); return; }
      const [o,p] = await Promise.all([
        sb.from("orders").select("id,number,total_fcfa,price_finalized,status").in("id",ids),
        sb.from("payments").select("order_id,status,amount_fcfa").in("order_id",ids),
      ]);
      if (o.error || p.error) throw o.error || p.error;
      setOrders(Object.fromEntries(((o.data || []) as Order[]).map(x => [x.id,x])));
      setPayments((p.data || []) as Payment[]);
    } catch (e: any) { setNotice(e?.message || "Impossible de charger vos CV."); }
    finally { setLoading(false); }
  },[guest,userId]);

  useEffect(() => { void reload(); },[reload]);

  useEffect(() => {
    if (guest || !userId || !hasLoadedDraft) return;
    const hasContent = Object.values(form).some(value => String(value || "").trim()) ||
      !!(design.elements?.length || design.photoDataUrl);
    if (!hasContent) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const sequence = ++latestSave.current;
    saveTimer.current = setTimeout(async () => {
      setSaveState("saving");
      const { data, error } = await sb.rpc("save_cyber_cv_draft", {
        p_draft_id: draftId, p_template: template, p_data: {...form,_design:design}
      });
      if (sequence !== latestSave.current) return;
      if (error) { setSaveState("error"); return; }
      setDraftId(data as string);
      setSaveState("saved");
    }, 900);
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current); };
  },[form,design,template,draftId,guest,userId,hasLoadedDraft]);

  const update = (key: keyof CVData,value: string) => setForm(current => ({...current,[key]:value}));
  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (guest) { onAuth(); return; }
    if (!cvService) { setNotice("La prestation « CV professionnel » doit être activée dans CYBER GESTION."); return; }
    if (!form.firstName.trim() || !form.lastName.trim() || form.jobTitle.trim().length < 2) {
      setNotice("Renseignez votre prénom, votre nom et le poste recherché."); return;
    }
    setBusy(true); setNotice("");
    try {
      const cvPayload = {...form,_design:design};
      const {data: savedDraftId,error:saveError} = await sb.rpc("save_cyber_cv_draft", {
        p_draft_id:draftId,p_template:template,p_data:cvPayload
      });
      if (saveError) throw saveError;
      setDraftId(savedDraftId as string);
      const {data,error} = await sb.rpc("create_cyber_cv_order",{p_service_id:cvService.id,p_template:template,p_data:cvPayload});
      if (error) throw error;
      const {data:order,error:readError} = await sb.from("orders").select("number,total_fcfa,price_finalized").eq("id",data).single();
      if (readError || !order) throw readError || new Error("Commande créée, mais sa référence est momentanément indisponible.");
      setForm(emptyCV);
      setDraftId(null);
      setSaveState("idle");
      await reload();
      setNotice(order.price_finalized && Number(order.total_fcfa) === 0
        ? "Votre forfait couvre cette création de CV : aucun paiement n’est nécessaire."
        : "Votre CV est enregistré. CYBER doit confirmer le tarif avant le paiement.");
      onOpenOrder(order.number);
    } catch (e: any) { setNotice(e?.message || "Impossible d'enregistrer votre CV."); }
    finally { setBusy(false); }
  };

  const editAsNewOrder = (draft: Draft) => {
    const restored = {...emptyCV,...draft.data};
    setForm(Object.fromEntries(Object.entries(restored).filter(([key])=>key!=="_design")) as CVData);
    setTemplate(draft.template);
    if (draft.data?._design) setDesign(draft.data._design as CVDesign);
    setDraftId(null);
    setSaveState("idle");
    setNotice("Copie de travail ouverte. Vos modifications seront enregistrées comme un nouveau brouillon et nécessiteront une nouvelle commande.");
  };

  const loadVersions = async (id: string) => {
    const {data,error} = await sb.from("cyber_cv_versions").select("id,version_number,template,created_at").eq("draft_id",id).order("version_number",{ascending:false});
    if (error) { setNotice(error.message || "Impossible de charger l’historique."); return; }
    setVersions(current => ({...current,[id]:(data || []) as CVVersion[]}));
  };
  const toggleHistory = async (id: string) => {
    if (expandedHistoryId === id) { setExpandedHistoryId(null); return; }
    setExpandedHistoryId(id);
    await loadVersions(id);
  };
  const createVersion = async (id: string) => {
    const {error} = await sb.rpc("create_cyber_cv_version",{p_draft_id:id});
    if (error) { setNotice(error.message || "Impossible d’enregistrer cette version."); return; }
    setNotice("Version enregistrée dans votre historique.");
    await loadVersions(id);
  };
  const restoreVersion = async (versionId: string, draftId: string) => {
    const {error} = await sb.rpc("restore_cyber_cv_version",{p_version_id:versionId});
    if (error) { setNotice(error.message || "Impossible de restaurer cette version."); return; }
    setNotice("Version restaurée. Les autres versions sont conservées.");
    await reload();
    await loadVersions(draftId);
  };

  const isPaid = (orderId: string) => {
    const order = orders[orderId];
    if (!order?.price_finalized) return false;
    // Une commande couverte par le forfait est finalisée à 0 FCFA : aucun paiement n'est requis.
    if (order.total_fcfa === 0) return true;
    return payments.some(p => p.order_id === orderId && p.status === "confirme" && p.amount_fcfa >= order.total_fcfa);
  };

  const sections = (d: CVData, selectedDesign: CVDesign = design) => {
    const labels: Record<string, [string,string]> = {
      summary:["PROFIL",d.summary], experience:["EXPÉRIENCE PROFESSIONNELLE",d.experience],
      education:["FORMATION",d.education], skills:["COMPÉTENCES",d.skills],
      languages:["LANGUES",d.languages], interests:["CENTRES D’INTÉRÊT",d.interests],
    };
    if ((selectedDesign.elements || []).some(item => item.type === "section")) return [];
    return selectedDesign.sectionOrder.map(key => labels[key]).filter((item): item is [string,string] => !!item && !!String(item[1] || "").trim());
  };
  const pdfColor = (hex: string): [number,number,number] => {
    const value = hex.replace("#","");
    return [parseInt(value.slice(0,2),16),parseInt(value.slice(2,4),16),parseInt(value.slice(4,6),16)];
  };

  const downloadPDF = (d: CVData, style: Draft["template"], selectedDesign: CVDesign = design) => {
    const pdf = new jsPDF({format:"a4",unit:"mm"});
    const navy = pdfColor(selectedDesign.accentColor || (style === "classic" ? "#233041" : style === "student" ? "#187052" : "#204c82"));
    const left = 18, right = 192;
    pdf.setFillColor(navy[0],navy[1],navy[2]); pdf.rect(0,0,210,49,"F");
    const pdfFont = selectedDesign.fontFamily === "Georgia" || selectedDesign.fontFamily === "Times New Roman" ? "times" : selectedDesign.fontFamily === "Verdana" ? "courier" : "helvetica";
    pdf.setTextColor(255,255,255); pdf.setFont(pdfFont,"bold"); pdf.setFontSize(23);
    pdf.text((d.firstName+" "+d.lastName).trim(),left,20,{maxWidth:selectedDesign.photoDataUrl?135:170});
    pdf.setFont(pdfFont,"normal"); pdf.setFontSize(12); pdf.text(d.jobTitle,left,29,{maxWidth:selectedDesign.photoDataUrl?135:170});
    pdf.setFontSize(9); pdf.text([d.phone,d.email,d.city].filter(Boolean).join("  •  "),left,39,{maxWidth:selectedDesign.photoDataUrl?135:174});
    if(selectedDesign.photoDataUrl) pdf.addImage(selectedDesign.photoDataUrl,"JPEG",166,8,27,27);
    let y=61;
    const addBlock=(heading:string,content:string)=>{
      if(!content.trim())return;
      if(y>260){pdf.addPage();y=20;}
      pdf.setTextColor(navy[0],navy[1],navy[2]);pdf.setFont(pdfFont,"bold");pdf.setFontSize(11);pdf.text(heading,left,y);y+=6;
      pdf.setTextColor(45,52,62);pdf.setFont(pdfFont,"normal");pdf.setFontSize(selectedDesign.fontSize ?? 10);
      for(const line of lines(content)){
        const wrapped=pdf.splitTextToSize("• "+line,174);
        if(y+wrapped.length*5>280){pdf.addPage();y=20;}
        pdf.text(wrapped,selectedDesign.textAlign === "center" ? 105 : selectedDesign.textAlign === "right" ? right : left,y,{align:selectedDesign.textAlign ?? "left",maxWidth:174});y+=wrapped.length*5+1;
      }
      y+=5;
    };
    for(const [heading,content] of sections(d,selectedDesign)) addBlock(String(heading),String(content));
    for (const item of selectedDesign.elements || []) {
      const x = item.x * 2.1, y = item.y * 2.97, w = item.w * 2.1, h = item.h * 2.97;
      if (item.type === "shape") {
        const rgb = pdfColor(item.background || "#dce7f5");
        pdf.setFillColor(rgb[0],rgb[1],rgb[2]); pdf.rect(x,y,w,h,"F");
      } else if (item.type === "image" && item.src) {
        try { pdf.addImage(item.src, item.src.startsWith("data:image/png") ? "PNG" : "JPEG", x, y, w, h); } catch { /* image format unsupported by PDF renderer */ }
      } else if (item.type === "section" && item.field) {
        const rgb = pdfColor(item.color || selectedDesign.accentColor || "#263342");
        pdf.setTextColor(rgb[0],rgb[1],rgb[2]); pdf.setFont(pdfFont,"bold"); pdf.setFontSize(10);
        pdf.text(item.label || "",x+2,y+Math.min(h,5),{maxWidth:Math.max(5,w-4)});
        pdf.setDrawColor(rgb[0],rgb[1],rgb[2]); pdf.line(x+2,y+Math.min(h,6),x+w-2,y+Math.min(h,6));
        pdf.setTextColor(45,52,62); pdf.setFont(pdfFont,"normal"); pdf.setFontSize(item.fontSize || 10);
        const wrapped = pdf.splitTextToSize(d[item.field] || "",w-4);
        pdf.text(wrapped,x+2,y+Math.min(h,11),{maxWidth:Math.max(5,w-4)});
      } else if (item.content) {
        const rgb = pdfColor(item.color || "#263342");
        pdf.setTextColor(rgb[0],rgb[1],rgb[2]); pdf.setFont(pdfFont,item.type === "heading" ? "bold" : "normal");
        pdf.setFontSize(item.fontSize || 14);
        pdf.text(String(item.content),x+2,y+Math.min(h,8),{maxWidth:Math.max(5,w-4)});
      }
    }
    pdf.save(fileBase(d)+".pdf");
  };

  const downloadWord = async (d: CVData, style: Draft["template"], selectedDesign: CVDesign = design) => {
    const color = (selectedDesign.accentColor || (style === "classic" ? "#233041" : style === "student" ? "#187052" : "#204C82")).replace("#","").toUpperCase();
    const photoRun = selectedDesign.photoDataUrl ? new ImageRun({type:"jpg" as const,data:Uint8Array.from(atob(selectedDesign.photoDataUrl.split(",")[1]),char=>char.charCodeAt(0)),transformation:{width:70,height:70}}) : null;
    const children = [
      new Paragraph({children:[...(photoRun?[photoRun]:[]),new TextRun({text:(d.firstName+" "+d.lastName).trim(),bold:true,size:34,color,font:{name:selectedDesign.fontFamily}})],spacing:{after:120}}),
      new Paragraph({children:[new TextRun({text:d.jobTitle,bold:true,size:24,color,font:{name:selectedDesign.fontFamily}})],spacing:{after:100}}),
      new Paragraph({children:[new TextRun({text:[d.phone,d.email,d.city].filter(Boolean).join("  |  "),size:18,color:"555555"})],spacing:{after:260}}),
      ...sections(d,selectedDesign).flatMap(([heading,content]) => [
        new Paragraph({children:[new TextRun({text:String(heading),bold:true,size:22,color})],spacing:{before:220,after:90}}),
        ...lines(String(content)).map(line => new Paragraph({text:"• "+line,alignment:selectedDesign.textAlign === "center" ? "center" : selectedDesign.textAlign === "right" ? "right" : "left",spacing:{after:70},style:"Normal"})),
      ]),
    ];
    for (const item of selectedDesign.elements || []) {
      if (item.type === "text" || item.type === "heading") {
        children.push(new Paragraph({children:[new TextRun({text:item.content || "",bold:item.type === "heading",size:Math.max(16,(item.fontSize || 14)*2),color:(item.color || "#263342").replace("#","").toUpperCase()})],spacing:{before:120,after:80}}));
      } else if (item.type === "section" && item.field) {
        children.push(new Paragraph({children:[new TextRun({text:item.label || "",bold:true,size:22,color:(item.color || selectedDesign.accentColor || "#263342").replace("#","").toUpperCase()})],spacing:{before:220,after:90}}));
        for (const line of lines(d[item.field] || "")) children.push(new Paragraph({text:line,spacing:{after:70}}));
      } else if (item.type === "image" && item.src) {
        try {
          const base64 = item.src.split(",")[1];
          const type = item.src.startsWith("data:image/png") ? "png" as const : "jpg" as const;
          const bytes = Uint8Array.from(atob(base64),char=>char.charCodeAt(0));
          children.push(new Paragraph({children:[new ImageRun({type,data:bytes,transformation:{width:Math.max(25,Math.min(160,item.w*1.5)),height:Math.max(25,Math.min(160,item.h*1.5))}})]}));
        } catch { /* ignore unsupported image */ }
      }
    }
    const doc = new Document({sections:[{children}]});
    const blob = await Packer.toBlob(doc);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");a.href=url;a.download=fileBase(d)+".docx";a.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),30000);
  };

  return <div className="screen">
    <button className="back" onClick={onBack}>‹ Retour</button>
    <div className="account-page-heading"><span>OUTIL CYBER</span><h1>Créer un CV</h1><p>Renseignez vos informations, choisissez un modèle et préparez votre CV sur votre téléphone.</p></div>
    {notice && <div className="notice" role="status">{notice}</div>}
    {guest ? <div className="card"><p>Connectez-vous ou créez un compte pour enregistrer votre CV et retrouver votre commande.</p><button className="btn" onClick={onAuth}>Se connecter / Créer un compte</button></div> : <>
      <form className="card" onSubmit={create}>
        <CVGuidedForm value={form} onChange={setForm} />
        <div id="cv-visual-editor"><CVVisualEditor value={form} onChange={setForm} template={template} onTemplateChange={setTemplate} design={design} onDesignChange={setDesign} /></div>
        <p className="small muted" role="status">{saveState === "saving" ? "Sauvegarde automatique…" : saveState === "saved" ? "Brouillon sauvegardé automatiquement." : saveState === "error" ? "Sauvegarde en attente : vérifiez votre connexion." : "Vos modifications seront sauvegardées automatiquement."}</p>
        <p className="small muted">Le tarif sera confirmé par CYBER GESTION avant le paiement. Le téléchargement sera débloqué après confirmation du paiement.</p>
        <button className="btn" type="submit" disabled={busy}>{busy?"Enregistrement…":"Enregistrer mon CV et continuer"}</button>
      </form>
      <section className="card">
        <div className="row between"><h2>Mes CV enregistrés</h2><button className="btn small second" onClick={()=>void reload()} disabled={loading}>Actualiser</button></div>
        {loading ? <p className="muted">Chargement…</p> : drafts.length===0 ? <p className="muted">Aucun CV enregistré pour le moment.</p> : drafts.map(d=>{
          const order=orders[d.order_id];const paid=isPaid(d.order_id);
          return <div className="cv-draft-row" key={d.id}>
            <div><b>{d.data.firstName} {d.data.lastName}</b><small>{labels[d.template]} · {order?.number || "Commande en cours"}</small><small>{order?.price_finalized ? money(order.total_fcfa) : "Tarif à confirmer"}</small></div>
            {paid ? <div className="cv-download-actions"><button className="btn small" onClick={()=>downloadPDF(d.data,d.template,d.data._design || design)}>PDF</button><button className="btn small second" onClick={()=>void downloadWord(d.data,d.template,d.data._design || design)}>Word</button><button className="btn small second" onClick={()=>editAsNewOrder(d)}>Modifier</button></div>
              : <button className="btn small second" disabled={!order} onClick={()=>order&&onOpenOrder(order.number)}>Voir / payer</button>}
            <div className="cv-version-actions">
              <button type="button" className="btn small second" onClick={()=>void createVersion(d.id)}>Enregistrer une version</button>
              <button type="button" className="btn small second" onClick={()=>void toggleHistory(d.id)}>{expandedHistoryId===d.id?"Masquer l’historique":"Historique"}</button>
            </div>
            {expandedHistoryId===d.id && <div className="cv-version-history">
              {(versions[d.id] || []).length===0 ? <small>Aucune version enregistrée. Créez une version pour conserver cet état du CV.</small> : (versions[d.id] || []).map(v=><div className="cv-version-row" key={v.id}>
                <span><b>Version {v.version_number}</b><small>{new Date(v.created_at).toLocaleString("fr-FR")} · {labels[v.template]}</small></span>
                <button type="button" className="btn small second" onClick={()=>void restoreVersion(v.id,d.id)}>Restaurer</button>
              </div>)}
            </div>}
          </div>;
        })}
      </section>
    </>}
  </div>;
}

function Field({label,children}:{label:string;children:React.ReactNode}) {
  return <div className="field"><label>{label}</label>{children}</div>;
}
