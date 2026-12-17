import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Document, Packer, Paragraph, TextRun } from "docx";
import { jsPDF } from "jspdf";
import { sb } from "./supabase";
import type { Service } from "./store";

type CVData = {
  firstName: string; lastName: string; jobTitle: string; phone: string; email: string;
  city: string; summary: string; education: string; experience: string;
  skills: string; languages: string; interests: string;
};
type Draft = { id: string; order_id: string; template: "classic" | "modern" | "student"; data: CVData; created_at: string };
type Order = { id: string; number: string; total_fcfa: number; price_finalized: boolean; status: string };
type Payment = { order_id: string; status: string; amount_fcfa: number };
const emptyCV: CVData = {
  firstName: "", lastName: "", jobTitle: "", phone: "", email: "", city: "",
  summary: "", education: "", experience: "", skills: "", languages: "", interests: "",
};
const labels: Record<Draft["template"], string> = { classic: "Classique", modern: "Moderne", student: "Étudiant" };
const money = (n: number) => n.toLocaleString("fr-FR") + " FCFA";
const fileBase = (d: CVData) => ("CV-" + d.firstName + "-" + d.lastName).normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9-]/gi,"-").replace(/-+/g,"-").replace(/^-|-$/g,"") || "CV-CYBER";
const lines = (value: string) => value.split(/\r?\n/).map(x => x.trim()).filter(Boolean);

export default function CVBuilder({ userId, guest, services, onAuth, onBack, onOpenOrder }: {
  userId: string; guest: boolean; services: Service[]; onAuth: () => void; onBack: () => void; onOpenOrder: (number: string) => void;
}) {
  const [form,setForm] = useState<CVData>(emptyCV);
  const [template,setTemplate] = useState<Draft["template"]>("modern");
  const [drafts,setDrafts] = useState<Draft[]>([]);
  const [orders,setOrders] = useState<Record<string,Order>>({});
  const [payments,setPayments] = useState<Payment[]>([]);
  const [loading,setLoading] = useState(false);
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  const cvService = useMemo(() => services.find(s => s.active && s.kind === "prestation" && /cv/i.test(s.name)),[services]);

  const reload = useCallback(async () => {
    if (guest || !userId) { setDrafts([]); return; }
    setLoading(true);
    try {
      const {data,error} = await sb.from("cyber_cv_drafts").select("id,order_id,template,data,created_at").eq("client_id",userId).order("created_at",{ascending:false});
      if (error) throw error;
      const rows = (data || []) as Draft[];
      setDrafts(rows);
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
      const {data,error} = await sb.rpc("create_cyber_cv_order",{p_service_id:cvService.id,p_template:template,p_data:form});
      if (error) throw error;
      const {data:order,error:readError} = await sb.from("orders").select("number,total_fcfa,price_finalized").eq("id",data).single();
      if (readError || !order) throw readError || new Error("Commande créée, mais sa référence est momentanément indisponible.");
      setForm(emptyCV);
      await reload();
      setNotice(order.price_finalized && Number(order.total_fcfa) === 0
        ? "Votre forfait couvre cette création de CV : aucun paiement n’est nécessaire."
        : "Votre CV est enregistré. CYBER doit confirmer le tarif avant le paiement.");
      onOpenOrder(order.number);
    } catch (e: any) { setNotice(e?.message || "Impossible d'enregistrer votre CV."); }
    finally { setBusy(false); }
  };

  const isPaid = (orderId: string) => {
    const order = orders[orderId];
    if (!order?.price_finalized) return false;
    // Une commande couverte par le forfait est finalisée à 0 FCFA : aucun paiement n'est requis.
    if (order.total_fcfa === 0) return true;
    return payments.some(p => p.order_id === orderId && p.status === "confirme" && p.amount_fcfa >= order.total_fcfa);
  };

  const sections = (d: CVData) => [
    ["PROFIL",d.summary],["EXPÉRIENCE PROFESSIONNELLE",d.experience],
    ["FORMATION",d.education],["COMPÉTENCES",d.skills],["LANGUES",d.languages],["CENTRES D’INTÉRÊT",d.interests],
  ].filter(([,value]) => String(value || "").trim());

  const downloadPDF = (d: CVData, style: Draft["template"]) => {
    const pdf = new jsPDF({format:"a4",unit:"mm"});
    const navy = style === "classic" ? [35,48,65] : style === "student" ? [24,112,82] : [32,76,130];
    const left = 18, right = 192;
    pdf.setFillColor(navy[0],navy[1],navy[2]); pdf.rect(0,0,210,49,"F");
    pdf.setTextColor(255,255,255); pdf.setFont("helvetica","bold"); pdf.setFontSize(23);
    pdf.text((d.firstName+" "+d.lastName).trim(),left,20,{maxWidth:170});
    pdf.setFont("helvetica","normal"); pdf.setFontSize(12); pdf.text(d.jobTitle,left,29,{maxWidth:170});
    pdf.setFontSize(9); pdf.text([d.phone,d.email,d.city].filter(Boolean).join("  •  "),left,39,{maxWidth:174});
    let y=61;
    const addBlock=(heading:string,content:string)=>{
      if(!content.trim())return;
      if(y>260){pdf.addPage();y=20;}
      pdf.setTextColor(navy[0],navy[1],navy[2]);pdf.setFont("helvetica","bold");pdf.setFontSize(11);pdf.text(heading,left,y);y+=6;
      pdf.setTextColor(45,52,62);pdf.setFont("helvetica","normal");pdf.setFontSize(10);
      for(const line of lines(content)){
        const wrapped=pdf.splitTextToSize("• "+line,174);
        if(y+wrapped.length*5>280){pdf.addPage();y=20;}
        pdf.text(wrapped,left,y);y+=wrapped.length*5+1;
      }
      y+=5;
    };
    for(const [heading,content] of sections(d)) addBlock(String(heading),String(content));
    pdf.save(fileBase(d)+".pdf");
  };

  const downloadWord = async (d: CVData, style: Draft["template"]) => {
    const color = style === "classic" ? "233041" : style === "student" ? "187052" : "204C82";
    const children = [
      new Paragraph({children:[new TextRun({text:(d.firstName+" "+d.lastName).trim(),bold:true,size:34,color})],spacing:{after:120}}),
      new Paragraph({children:[new TextRun({text:d.jobTitle,bold:true,size:24,color})],spacing:{after:100}}),
      new Paragraph({children:[new TextRun({text:[d.phone,d.email,d.city].filter(Boolean).join("  |  "),size:18,color:"555555"})],spacing:{after:260}}),
      ...sections(d).flatMap(([heading,content]) => [
        new Paragraph({children:[new TextRun({text:String(heading),bold:true,size:22,color})],spacing:{before:220,after:90}}),
        ...lines(String(content)).map(line => new Paragraph({text:"• "+line,spacing:{after:70}})),
      ]),
    ];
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
        <h2>1. Vos informations</h2>
        <div className="grid-two">
          <Field label="Prénom"><input required value={form.firstName} onChange={e=>update("firstName",e.target.value)} maxLength={80}/></Field>
          <Field label="Nom"><input required value={form.lastName} onChange={e=>update("lastName",e.target.value)} maxLength={80}/></Field>
        </div>
        <Field label="Poste recherché"><input required value={form.jobTitle} onChange={e=>update("jobTitle",e.target.value)} placeholder="Ex. Assistant comptable" maxLength={120}/></Field>
        <div className="grid-two">
          <Field label="Téléphone"><input value={form.phone} onChange={e=>update("phone",e.target.value)} inputMode="tel" maxLength={30}/></Field>
          <Field label="E-mail"><input type="email" value={form.email} onChange={e=>update("email",e.target.value)} maxLength={120}/></Field>
        </div>
        <Field label="Ville"><input value={form.city} onChange={e=>update("city",e.target.value)} maxLength={80}/></Field>
        <Field label="Profil / présentation"><textarea rows={3} value={form.summary} onChange={e=>update("summary",e.target.value)} placeholder="Présentez-vous en quelques phrases…" maxLength={1200}/></Field>
        <Field label="Expériences (une expérience par ligne)"><textarea rows={4} value={form.experience} onChange={e=>update("experience",e.target.value)} placeholder="2024–2025 : Assistant commercial — Entreprise…" maxLength={3500}/></Field>
        <Field label="Formations (une formation par ligne)"><textarea rows={4} value={form.education} onChange={e=>update("education",e.target.value)} placeholder="2025 : Licence en gestion — Université…" maxLength={3500}/></Field>
        <Field label="Compétences (une par ligne)"><textarea rows={3} value={form.skills} onChange={e=>update("skills",e.target.value)} placeholder="Word, Excel, accueil, comptabilité…" maxLength={2000}/></Field>
        <div className="grid-two">
          <Field label="Langues"><textarea rows={2} value={form.languages} onChange={e=>update("languages",e.target.value)} maxLength={1000}/></Field>
          <Field label="Centres d’intérêt"><textarea rows={2} value={form.interests} onChange={e=>update("interests",e.target.value)} maxLength={1000}/></Field>
        </div>
        <h2>2. Choisir un modèle</h2>
        <div className="cv-template-options">
          {(["classic","modern","student"] as const).map(key=><label key={key} className={"cv-template-option "+(template===key?"selected":"")}>
            <input type="radio" name="cv-template" value={key} checked={template===key} onChange={()=>setTemplate(key)}/>
            <b>{labels[key]}</b><small>{key==="classic"?"Sobre et professionnel":key==="modern"?"Épuré et actuel":"Adapté aux étudiants"}</small>
          </label>)}
        </div>
        <p className="small muted">Le tarif sera confirmé par CYBER GESTION avant le paiement. Le téléchargement sera débloqué après confirmation du paiement.</p>
        <button className="btn" type="submit" disabled={busy}>{busy?"Enregistrement…":"Enregistrer mon CV et continuer"}</button>
      </form>
      <section className="card">
        <div className="row between"><h2>Mes CV enregistrés</h2><button className="btn small second" onClick={()=>void reload()} disabled={loading}>Actualiser</button></div>
        {loading ? <p className="muted">Chargement…</p> : drafts.length===0 ? <p className="muted">Aucun CV enregistré pour le moment.</p> : drafts.map(d=>{
          const order=orders[d.order_id];const paid=isPaid(d.order_id);
          return <div className="cv-draft-row" key={d.id}>
            <div><b>{d.data.firstName} {d.data.lastName}</b><small>{labels[d.template]} · {order?.number || "Commande en cours"}</small><small>{order?.price_finalized ? money(order.total_fcfa) : "Tarif à confirmer"}</small></div>
            {paid ? <div className="cv-download-actions"><button className="btn small" onClick={()=>downloadPDF(d.data,d.template)}>PDF</button><button className="btn small second" onClick={()=>void downloadWord(d.data,d.template)}>Word</button></div>
              : <button className="btn small second" disabled={!order} onClick={()=>order&&onOpenOrder(order.number)}>Voir / payer</button>}
          </div>;
        })}
      </section>
    </>}
  </div>;
}

function Field({label,children}:{label:string;children:React.ReactNode}) {
  return <div className="field"><label>{label}</label>{children}</div>;
}
