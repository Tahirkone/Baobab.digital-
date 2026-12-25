import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Document, ImageRun, Packer, Paragraph, TextRun } from "docx";
import { jsPDF } from "jspdf";
import { sb } from "./supabase";
import type { Service } from "./store";
import CVVisualEditor, { type CVDesign } from "./CVVisualEditor";
import "./cv-workspace-redesign.css";

type CVData = {
  firstName: string; lastName: string; jobTitle: string; phone: string; email: string;
  city: string; birthDate: string; nationality: string; drivingLicense: string; linkedin: string; website: string; maritalStatus: string; summary: string; education: string; experience: string;
  skills: string; languages: string; interests: string; objective: string; certifications: string; projects: string; availability: string; references: string;
};
type Draft = { id: string; order_id: string | null; template: "classic" | "modern" | "student" | "minimal" | "elegant" | "creative" | "executive" | "compact" | "sidebar" | "academic"; data: CVData & { _design?: CVDesign }; created_at: string };
type Order = { id: string; number: string; total_fcfa: number; price_finalized: boolean; status: string };
type Payment = { order_id: string; status: string; amount_fcfa: number };
type CVVersion = { id: string; version_number: number; template: Draft["template"]; created_at: string };
const emptyCV: CVData = {
  firstName: "", lastName: "", jobTitle: "", phone: "", email: "", city: "", birthDate: "",
  nationality: "", drivingLicense: "", linkedin: "", website: "", maritalStatus: "",
  summary: "", education: "", experience: "", skills: "", languages: "", interests: "", objective: "", certifications: "", projects: "", availability: "", references: "",
};
const labels: Record<Draft["template"], string> = { classic: "Classique", modern: "Moderne", student: "Étudiant", minimal: "Minimaliste", elegant: "Élégant", creative: "Créatif", executive: "Cadre", compact: "Compact", sidebar: "Colonne latérale", academic: "Académique" };
const money = (n: number) => n.toLocaleString("fr-FR") + " FCFA";
const fileBase = (d: CVData) => ("CV-" + d.firstName + "-" + d.lastName).normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9-]/gi,"-").replace(/-+/g,"-").replace(/^-|-$/g,"") || "CV-CYBER";
const plainText = (value: string) => value
  .replace(/<br\s*\/?\s*>/gi,"\n")
  .replace(/<li\b[^>]*>/gi,"• ")
  .replace(/<\/(p|div|li|ul|ol)>/gi,"\n")
  .replace(/<[^>]+>/g,"")
  .replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/&lt;/gi,"<").replace(/&gt;/gi,">").replace(/&quot;/gi,'"').replace(/&#39;/gi,"'");
const lines = (value: string) => plainText(value).split(/\r?\n/).map(x => x.trim()).filter(Boolean);
const formatBirthDate = (value: string) => value ? new Date(value + "T00:00:00").toLocaleDateString("fr-FR") : "";

export default function CVBuilder({ userId, guest, services, onAuth, onBack, onAdminRequest, onOpenOrder }: {
  userId: string; guest: boolean; services: Service[]; onAuth: () => void; onBack: () => void; onAdminRequest?: () => void; onOpenOrder: (number: string) => void;
}) {
  const [form,setForm] = useState<CVData>(emptyCV);
  const [template,setTemplate] = useState<Draft["template"]>("classic");
  const [design,setDesign] = useState<CVDesign>({accentColor:"#2457a7",fontFamily:"Arial",sectionOrder:["summary","experience","education","skills","languages","interests"],fontSize:10,textAlign:"left"});
  const [drafts,setDrafts] = useState<Draft[]>([]);
  const [orders,setOrders] = useState<Record<string,Order>>({});
  const [payments,setPayments] = useState<Payment[]>([]);
  const [loading,setLoading] = useState(false);
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  const [draftId,setDraftId] = useState<string | null>(null);
  const [saveState,setSaveState] = useState<"idle"|"saving"|"saved"|"error">("idle");
  const [saveError,setSaveError] = useState("");
  const [manualSaving,setManualSaving] = useState(false);
  const [hasLoadedDraft,setHasLoadedDraft] = useState(false);
  const [expandedHistoryId,setExpandedHistoryId] = useState<string | null>(null);
  const [workspaceTab,setWorkspaceTab] = useState<"projects"|"models"|"editor">("models");
  const [projectMenuId,setProjectMenuId] = useState<string | null>(null);
  const [versions,setVersions] = useState<Record<string,CVVersion[]>>({});
  const saveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestSave = React.useRef(0);
  const cvService = useMemo(() => services.find(s => s.active && s.kind === "prestation" && /^cv\s*(autonome|en ligne|créé par le client)$/i.test(s.name.trim())),[services]);

  const reload = useCallback(async () => {
    if (guest || !userId) { setDrafts([]); return; }
    setLoading(true);
    try {
      const {data,error} = await sb.from("cyber_cv_drafts").select("id,order_id,template,data,created_at").eq("client_id",userId).order("updated_at",{ascending:false});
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
      const ids = rows.map(x => x.order_id).filter((id): id is string => !!id);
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
      !!(design.elements?.length || design.photoDataUrl || design.datePlace?.trim() || design.documentDate || design.signatureDataUrl);
    if (!hasContent) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const sequence = ++latestSave.current;
    saveTimer.current = setTimeout(async () => {
      setSaveState("saving");
      const { data, error } = await sb.rpc("save_cyber_cv_draft", {
        p_draft_id: draftId, p_template: template, p_data: {...form,_design:design}
      });
      if (sequence !== latestSave.current) return;
      if (error) { setSaveError(error.message || "Échec de sauvegarde."); setSaveState("error"); return; }
      setDraftId(data as string);
      setSaveError("");
      setSaveState("saved");
    }, 900);
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current); };
  },[form,design,template,draftId,guest,userId,hasLoadedDraft]);

  const update = (key: keyof CVData,value: string) => setForm(current => ({...current,[key]:value}));
  const saveProjectManually = async () => {
    if (guest || !userId) { onAuth(); return; }
    if (manualSaving) return;
    setManualSaving(true); setNotice("");
    try {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      ++latestSave.current;
      const {data,error} = await sb.rpc("save_cyber_cv_draft", { p_draft_id:draftId, p_template:template, p_data:{...form,_design:design} });
      if (error) throw error;
      setDraftId(data as string); setSaveError(""); setSaveState("saved");
      await reload();
      setNotice("CV enregistré dans vos Projets. Vous pourrez le retrouver et le modifier plus tard.");
    } catch (e:any) { setSaveError(e?.message || "Impossible d’enregistrer ce projet."); setSaveState("error"); setNotice(e?.message || "Impossible d’enregistrer ce projet."); }
    finally { setManualSaving(false); }
  };
  const create = async () => {
    if (guest) { onAuth(); return; }
    if (!cvService) { setNotice("La prestation « CV autonome » doit être créée et tarifée dans NEXO GESTION."); return; }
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

  const openSavedDraft = (draft: Draft) => {
    const restored = {...emptyCV,...draft.data};
    setForm(Object.fromEntries(Object.entries(restored).filter(([key])=>key!=="_design")) as CVData);
    setTemplate(draft.template);
    if (draft.data?._design) setDesign(draft.data._design as CVDesign);
    // Ordered drafts are immutable. Continue editing in a new private project.
    setDraftId(draft.order_id ? null : draft.id);
    setHasLoadedDraft(true);
    setSaveState("saved");
    setProjectMenuId(null);
    setWorkspaceTab("editor");
    setNotice("");
    window.scrollTo({top:0,behavior:"smooth"});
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
      languages:["LANGUES",d.languages], interests:["CENTRES D’INTÉRÊT",d.interests], objective:["OBJECTIF PROFESSIONNEL",d.objective], certifications:["CERTIFICATIONS ET ATTESTATIONS",d.certifications], projects:["PROJETS RÉALISÉS",d.projects], availability:["DISPONIBILITÉ ET MOBILITÉ",d.availability], references:["RÉFÉRENCES PROFESSIONNELLES",d.references],
    };
    if ((selectedDesign.elements || []).some(item => item.type === "section")) return [];
    return [...selectedDesign.sectionOrder,...Object.keys(labels).filter(key=>!selectedDesign.sectionOrder.includes(key))].map(key => labels[key]).filter((item): item is [string,string] => !!item && !!String(item[1] || "").trim());
  };
  const pdfColor = (hex: string): [number,number,number] => {
    const value = hex.replace("#","");
    return [parseInt(value.slice(0,2),16),parseInt(value.slice(2,4),16),parseInt(value.slice(4,6),16)];
  };

  const downloadPDF = (d: CVData, style: Draft["template"], selectedDesign: CVDesign = design) => {
    const pdf = new jsPDF({format:"a4",unit:"mm"});
    const navy = pdfColor(selectedDesign.accentColor || (style === "classic" ? "#233041" : style === "student" ? "#187052" : "#204c82"));
    const sidebar = style === "sidebar";
    const left = sidebar ? 30 : 18, right = 192;
    const pdfFont = style === "elegant" || style === "academic" ? "times" : selectedDesign.fontFamily === "Georgia" || selectedDesign.fontFamily === "Times New Roman" ? "times" : selectedDesign.fontFamily === "Verdana" ? "courier" : "helvetica";
    const filledHeader = ["modern","creative","executive","classic"].includes(style);
    if (filledHeader) {
      const headerHeight = style === "compact" ? 36 : style === "classic" ? 43 : 49;
      pdf.setFillColor(navy[0],navy[1],navy[2]); pdf.rect(0,0,210,headerHeight,"F");
    } else {
      pdf.setDrawColor(navy[0],navy[1],navy[2]);
      if (style === "student") pdf.setLineWidth(2.5),pdf.line(18,12,192,12);
      else if (style === "elegant" || style === "academic") {pdf.setLineWidth(1.2);pdf.line(18,13,192,13);pdf.line(18,16,192,16);}
      else if (style === "sidebar") {pdf.setFillColor(navy[0],navy[1],navy[2]);pdf.rect(0,0,13,297,"F");}
      else {pdf.setLineWidth(1);pdf.line(18,15,192,15);}
    }
    const headerTextColor = filledHeader ? [255,255,255] : [navy[0],navy[1],navy[2]];
    pdf.setTextColor(headerTextColor[0],headerTextColor[1],headerTextColor[2]);
    pdf.setFont(pdfFont,"bold"); pdf.setFontSize(style === "compact" ? 20 : 23);
    pdf.text((d.firstName+" "+d.lastName).trim(),left,style === "minimal" ? 30 : 25,{maxWidth:selectedDesign.photoDataUrl?135:170});
    pdf.setFont(pdfFont,"normal"); pdf.setFontSize(12); pdf.text(d.jobTitle,left,style === "minimal" ? 38 : 34,{maxWidth:selectedDesign.photoDataUrl?135:170});
    pdf.setFontSize(9); pdf.text([d.phone && "☎ "+d.phone,d.email && "✉ "+d.email,d.city && "⌖ "+d.city,d.birthDate && "▦ Né(e) le "+formatBirthDate(d.birthDate),d.nationality && "⚑ "+d.nationality,d.drivingLicense && "▣ Permis "+d.drivingLicense,d.linkedin && "in "+d.linkedin,d.website && "🌐 "+d.website,d.maritalStatus && "♡ "+d.maritalStatus].filter(Boolean).join("  •  "),left,style === "minimal" ? 46 : 43,{maxWidth:selectedDesign.photoDataUrl?135:174});
    if(selectedDesign.photoDataUrl) pdf.addImage(selectedDesign.photoDataUrl,"JPEG",166+(selectedDesign.photoOffsetX||0)*0.264583,(style === "minimal" ? 22 : 8)+(selectedDesign.photoOffsetY||0)*0.264583,27*((selectedDesign.photoScale||100)/100),27*((selectedDesign.photoScale||100)/100));
    let y = style === "minimal" ? 59 : style === "compact" ? 50 : 61;
    const addBlock=(heading:string,content:string)=>{
      if(!content.trim())return;
      if(y>260){pdf.addPage();y=20;}
      pdf.setTextColor(navy[0],navy[1],navy[2]);pdf.setFont(pdfFont,"bold");pdf.setFontSize(11);pdf.text(heading,left,y);y+=6;
      pdf.setTextColor(45,52,62);pdf.setFont(pdfFont,"normal");pdf.setFontSize(selectedDesign.fontSize ?? 10);
      for(const line of lines(content)){
        const wrapped=pdf.splitTextToSize(line,174);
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
    if (selectedDesign.datePlace || selectedDesign.documentDate || selectedDesign.signatureDataUrl) {
      let footerY = 278;
      const dateText = [selectedDesign.datePlace, selectedDesign.documentDate ? "le "+new Date(selectedDesign.documentDate+"T00:00:00").toLocaleDateString("fr-FR",{day:"numeric",month:"long",year:"numeric"}) : ""].filter(Boolean).join(" ");
      pdf.setTextColor(38,51,66); pdf.setFont(pdfFont,"normal"); pdf.setFontSize(9);
      if (dateText) { pdf.text(dateText,192,footerY,{align:"right"}); footerY += 5; }
      if (selectedDesign.signatureDataUrl) { try { pdf.addImage(selectedDesign.signatureDataUrl,"PNG",150,footerY,42,18); } catch { /* signature image unsupported */ } }
    }
    pdf.save(fileBase(d)+".pdf");
  };

  const downloadWord = async (d: CVData, style: Draft["template"], selectedDesign: CVDesign = design) => {
    const color = (selectedDesign.accentColor || (style === "classic" ? "#233041" : style === "student" ? "#187052" : "#204C82")).replace("#","").toUpperCase();
    const photoRun = selectedDesign.photoDataUrl ? new ImageRun({type:"jpg" as const,data:Uint8Array.from(atob(selectedDesign.photoDataUrl.split(",")[1]),char=>char.charCodeAt(0)),transformation:{width:70*((selectedDesign.photoScale||100)/100),height:70*((selectedDesign.photoScale||100)/100)}}) : null;
    const children = [
      ...(photoRun ? [new Paragraph({children:[photoRun],indent:{left:Math.max(0,Math.round((selectedDesign.photoOffsetX||0)*56.7))},spacing:{before:Math.max(0,Math.round((selectedDesign.photoOffsetY||0)*56.7)),after:80}})] : []),
      new Paragraph({children:[new TextRun({text:(d.firstName+" "+d.lastName).trim(),bold:true,size:34,color,font:{name:selectedDesign.fontFamily}})],spacing:{after:120}}),
      new Paragraph({children:[new TextRun({text:d.jobTitle,bold:true,size:24,color,font:{name:selectedDesign.fontFamily}})],spacing:{after:100}}),
      new Paragraph({children:[new TextRun({text:[d.phone && "☎ "+d.phone,d.email && "✉ "+d.email,d.city && "⌖ "+d.city,d.birthDate && "▦ Né(e) le "+formatBirthDate(d.birthDate),d.nationality && "⚑ "+d.nationality,d.drivingLicense && "▣ Permis "+d.drivingLicense,d.linkedin && "in "+d.linkedin,d.website && "🌐 "+d.website].filter(Boolean).join("  |  "),size:18,color:"555555"})],spacing:{after:260}}),
      ...sections(d,selectedDesign).flatMap(([heading,content]) => [
        new Paragraph({children:[new TextRun({text:String(heading),bold:true,size:22,color})],spacing:{before:220,after:90}}),
        ...lines(String(content)).map(line => new Paragraph({text:line,alignment:selectedDesign.textAlign === "center" ? "center" : selectedDesign.textAlign === "right" ? "right" : "left",spacing:{after:70},style:"Normal"})),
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
    if (selectedDesign.datePlace || selectedDesign.documentDate) {
      const dateText=[selectedDesign.datePlace,selectedDesign.documentDate ? "le "+new Date(selectedDesign.documentDate+"T00:00:00").toLocaleDateString("fr-FR",{day:"numeric",month:"long",year:"numeric"}) : ""].filter(Boolean).join(" ");
      children.push(new Paragraph({text:dateText,alignment:"right",spacing:{before:260,after:80}}));
    }
    if (selectedDesign.signatureDataUrl) {
      try {
        const bytes=Uint8Array.from(atob(selectedDesign.signatureDataUrl.split(",")[1]),char=>char.charCodeAt(0));
        children.push(new Paragraph({children:[new ImageRun({type:"png",data:bytes,transformation:{width:120,height:48}})],alignment:"right"}));
      } catch { /* signature image unsupported */ }
    }
    const doc = new Document({sections:[{children}]});
    const blob = await Packer.toBlob(doc);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");a.href=url;a.download=fileBase(d)+".docx";a.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),30000);
  };

  const projectTitle = (draft: Draft) => [draft.data.firstName,draft.data.lastName].filter(Boolean).join(" ").trim() || "Sans titre";
  const templateIndex = (draft: Draft) => ["modern","classic","student","minimal","elegant","creative","executive","compact","sidebar","academic"].indexOf(draft.template);
  const recentDrafts = drafts;
  return <div className="screen cv-builder-fullscreen cv-workspace-shell">
    {workspaceTab === "projects" && <header className="cv-projects-app-header">
      <button type="button" className="cv-workspace-back cv-project-home" onClick={()=>setWorkspaceTab("models")} aria-label="Retour aux modèles" title="Retour aux modèles">←</button>
      <div><small>CYBER · CRÉATION</small><h1>Tous les projets</h1></div>
      <button type="button" aria-label="Actualiser les projets" onClick={()=>void reload()} disabled={loading}>↻</button>
    </header>}
    {notice && <div className="notice cv-workspace-notice" role="status">{notice}</div>}
    {workspaceTab === "models" && <>
      <header className="cv-models-app-header">
        <button type="button" className="cv-models-back nexo-back-button" onClick={onBack} aria-label="Retour à l’accueil" title="Retour à l’accueil"><span aria-hidden="true">‹</span><b>Retour</b></button>
        <div><small>NEXO · CRÉATION</small><strong>Choisissez votre modèle</strong></div>
      </header>
      <section className="cv-models-page">
      <div className="card cv-choice-card" style={{marginBottom:16,padding:16,borderRadius:16}}><h2 style={{marginTop:0}}>Comment souhaitez-vous obtenir votre CV ?</h2><p className="muted">Choisissez entre la création autonome et la réalisation par notre administration. Les tarifs sont indépendants.</p><div style={{display:"grid",gap:10}}><div><b>Créer mon CV moi-même</b><p className="small muted">Choisissez un modèle, remplissez vos informations et personnalisez votre document. Le tarif autonome est appliqué.</p>{!cvService && <p className="small" role="alert">Cette formule sera disponible dès que NEXO GESTION aura configuré le service « CV autonome ».</p>}</div><div><b>Faire réaliser mon CV par l’administration</b><p className="small muted">Transmettez votre demande à l’équipe NEXO. Le tarif de cette prestation est séparé.</p><button type="button" className="btn second" style={{width:"100%"}} onClick={()=>onAdminRequest?.()}>Confier mon CV à l’administration</button></div></div></div>
      <CVVisualEditor screen="gallery" value={form} onChange={setForm} template={template} onTemplateChange={setTemplate} design={design} onDesignChange={setDesign} onTemplateSelected={()=>setWorkspaceTab("editor")} onBackToModels={()=>setWorkspaceTab("models")} />
      </section>
    </>}
    {workspaceTab === "editor" && (guest ? <section className="cv-guest-save-gate">
      <button type="button" className="nexo-back-button cv-guest-back" onClick={()=>setWorkspaceTab("models")} aria-label="Retour aux modèles de CV" title="Retour aux modèles de CV"><span aria-hidden="true">←</span><b>Retour aux modèles</b></button>
      <div className="card cv-guest-save-card"><p>Connectez-vous pour sauvegarder vos modifications et retrouver votre CV dans vos projets.</p><button type="button" className="btn" onClick={onAuth}>Se connecter / Créer un compte</button></div>
    </section> : <form className="cv-create-form cv-editor-page" onSubmit={(event)=>event.preventDefault()}>
      <header className="cv-editor-app-header"><button type="button" className="cv-workspace-back nexo-back-button" onClick={()=>setWorkspaceTab("models")} aria-label="Retour aux modèles de CV"><span aria-hidden="true">←</span><b>Retour aux modèles</b></button><div><small>NEXO · CRÉATION</small><strong>Modifier mon CV</strong></div></header>
      <div id="cv-visual-editor"><CVVisualEditor key="cyber-cv-editor" screen="editor" value={form} onChange={setForm} template={template} onTemplateChange={setTemplate} design={design} onDesignChange={setDesign} onTemplateSelected={()=>setWorkspaceTab("editor")} onBackToModels={()=>setWorkspaceTab("models")} onSave={()=>void saveProjectManually()} onExportPDF={()=>void create()} /></div>
      {saveState === "saving" && <div className="cv-save-status" role="status">Enregistrement automatique en cours…</div>}
      {saveState === "saved" && <div className="cv-save-status cv-save-status-success" role="status">✓ Modifications enregistrées dans vos Projets.</div>}
      {saveState === "error" && <div className="cv-save-status" role="alert">Échec de sauvegarde : {saveError || "Une erreur est survenue. Réessayez avec « Enregistrer »."}</div>}
    </form>)}
    {workspaceTab === "projects" && <section className="cv-projects-screen">
      <div className="cv-projects-section-heading"><div><small>VOTRE ESPACE</small><h2>Mes projets</h2></div><button type="button" className="cv-project-new" onClick={()=>setWorkspaceTab("models")}>＋ Nouveau CV</button></div>
      {loading ? <p className="muted">Chargement de vos projets…</p> : recentDrafts.length === 0 ? <div className="cv-project-empty"><span>▤</span><b>Aucun projet pour le moment</b><p>Choisissez un modèle de CV et commencez à le personnaliser. Votre travail sera sauvegardé ici automatiquement.</p><button type="button" className="btn" onClick={()=>setWorkspaceTab("models")}>Découvrir les modèles</button></div> : <>
        <div className="cv-project-list">{recentDrafts.map(draft=>{
          const order = draft.order_id ? orders[draft.order_id] : undefined;
          const paid = draft.order_id ? isPaid(draft.order_id) : false;
          const idx = Math.max(0,templateIndex(draft)) % 8;
          const posX = (idx % 4) * 100 / 3;
          const posY = Math.floor(idx / 4) * 100;
          return <article className="cv-project-row" key={draft.id}>
            <button type="button" className={"cv-project-thumb cv-project-document cv-page-"+draft.template} onClick={()=>openSavedDraft(draft)} aria-label={"Ouvrir "+projectTitle(draft)}><span className="cv-project-doc-name">{projectTitle(draft)}</span><span className="cv-project-doc-role">{draft.data.jobTitle || "Curriculum vitae"}</span><span className="cv-project-doc-rule"/><span className="cv-project-doc-section">PROFIL</span><span className="cv-project-doc-lines"/><span className="cv-project-doc-section">EXPÉRIENCE</span><span className="cv-project-doc-lines"/><span className="cv-project-doc-section">FORMATION</span><span className="cv-project-doc-lines"/></button>
            <button type="button" className="cv-project-main" onClick={()=>openSavedDraft(draft)}>
              <b>{projectTitle(draft)}</b>
              <span><i>🔒 Privé</i><em>•</em><strong>▣</strong> A4</span>
              <small>{new Date(draft.created_at).toLocaleDateString("fr-FR")}{order ? " · "+order.number : " · Brouillon"}</small>
            </button>
            <button type="button" className="cv-project-more" aria-label={"Options de "+projectTitle(draft)} aria-expanded={projectMenuId===draft.id} onClick={()=>setProjectMenuId(projectMenuId===draft.id?null:draft.id)}>•••</button>
            {projectMenuId===draft.id && <div className="cv-project-menu">
              <button type="button" onClick={()=>openSavedDraft(draft)}>Ouvrir et modifier</button>
              {paid && <><button type="button" onClick={()=>downloadPDF(draft.data,draft.template,draft.data._design||design)}>Télécharger PDF</button><button type="button" onClick={()=>void downloadWord(draft.data,draft.template,draft.data._design||design)}>Télécharger Word</button></>}
              {order && !paid && <button type="button" onClick={()=>{setProjectMenuId(null);onOpenOrder(order.number);}}>Voir la commande</button>}
            </div>}
          </article>;
        })}</div>
        
      </>}
      
    </section>}
    {workspaceTab !== "editor" && <nav className="cv-app-bottom-nav" aria-label="Navigation de création de CV">
      <button type="button" className={workspaceTab==="models"?"active":""} onClick={()=>setWorkspaceTab("models")}><span className="cv-nav-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8M8 11h8M8 15h5"/></svg></span>Modèles</button>
      <button type="button" className={workspaceTab==="projects"?"active":""} onClick={()=>setWorkspaceTab("projects")}><span className="cv-nav-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7.5h7l2 2H21v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 7V5a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2"/></svg></span>Projets</button>
    </nav>}
  </div>;
}

function Field({label,children}:{label:string;children:React.ReactNode}) {
  return <div className="field"><label>{label}</label>{children}</div>;
}
