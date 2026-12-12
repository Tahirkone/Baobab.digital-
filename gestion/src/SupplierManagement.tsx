import React, { useCallback, useEffect, useMemo, useState } from "react";
import { sb } from "./supabase";

type Supplier = { id:string; name:string; contact_name:string|null; phone:string|null; email:string|null; supplied_items:string|null; activity_category:string|null; address:string|null; rating:number|null; active:boolean; notes:string|null };
type Purchase = { id:string; supplier_id:string; purchase_date:string; due_date:string|null; invoice_number:string|null; total_fcfa:number; document_path:string|null; status:string; notes:string|null };
const money=(v:number)=>Number(v||0).toLocaleString("fr-FR")+" FCFA";
const today=()=>new Date().toISOString().slice(0,10);

export default function SupplierManagement({userId}:{userId:string}) {
 const [suppliers,setSuppliers]=useState<Supplier[]>([]);
 const [purchases,setPurchases]=useState<Purchase[]>([]);
 const [paidByPurchase,setPaidByPurchase]=useState<Record<string,number>>({});
 const [items,setItems]=useState<any[]>([]);
 const [loading,setLoading]=useState(false);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [tab,setTab]=useState<"suppliers"|"purchases"|"comparison">("suppliers");
 const [supplierForm,setSupplierForm]=useState({name:"",contact_name:"",phone:"",email:"",activity_category:"",address:"",supplied_items:"",rating:"",notes:""});\n const [editingSupplier,setEditingSupplier]=useState<string|null>(null);
 const [purchaseForm,setPurchaseForm]=useState({supplier_id:"",purchase_date:today(),due_date:"",invoice_number:"",item_name:"",quantity:"1",unit:"unité",unit_price_fcfa:"",notes:""});
 const [paymentFor,setPaymentFor]=useState<string|null>(null);
 const [paymentForm,setPaymentForm]=useState({amount_fcfa:"",payment_date:today(),method:"orange_money",reference:"",notes:""});
 const [invoiceFile,setInvoiceFile]=useState<File|null>(null);\n const [paymentProofFile,setPaymentProofFile]=useState<File|null>(null);
 const [documentUrls,setDocumentUrls]=useState<Record<string,string>>({});
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  const [s,p,i,pay]=await Promise.all([
   sb.from("cyber_suppliers").select("*").order("name"),
   sb.from("cyber_supplier_purchases").select("*").order("purchase_date",{ascending:false}).limit(200),
   sb.from("cyber_supplier_purchase_items").select("id,item_name,unit,unit_price_fcfa,purchase:cyber_supplier_purchases!inner(id,purchase_date,supplier:cyber_suppliers!inner(name))").order("created_at",{ascending:false}).limit(500),
   sb.from("cyber_supplier_payments").select("purchase_id,amount_fcfa")
  ]);
  const err=s.error||p.error||i.error||pay.error;
  if(err)setError(err.message);
  setSuppliers(s.data||[]);setPurchases(p.data||[]);setItems(i.data||[]);
  const sums:Record<string,number>={};(pay.data||[]).forEach((x:any)=>sums[x.purchase_id]=(sums[x.purchase_id]||0)+Number(x.amount_fcfa||0));
  setPaidByPurchase(sums);setLoading(false);
 },[]);
 useEffect(()=>{void load();},[load]);
 const balances=useMemo(()=>Object.fromEntries(purchases.map(p=>[p.id,Math.max(0,Number(p.total_fcfa)-Number(paidByPurchase[p.id]||0))])),[purchases,paidByPurchase]);
 const addSupplier=async()=>{
  if(!supplierForm.name.trim()){setError("Le nom du fournisseur est obligatoire.");return;}
  setSaving(true);setError("");setNotice("");
  const payload={...supplierForm,rating:supplierForm.rating?Number(supplierForm.rating):null,created_by:userId};
  const {error}=await sb.from("cyber_suppliers").insert(payload);
  if(error)setError(error.message);else{setSupplierForm({name:"",contact_name:"",phone:"",email:"",activity_category:"",address:"",supplied_items:"",rating:"",notes:""});setNotice("Fournisseur enregistré.");await load();}
  setSaving(false);
 };
 const addPurchase=async()=>{
  const qty=Number(purchaseForm.quantity),unitPrice=Number(purchaseForm.unit_price_fcfa);
  const total=Math.round(qty*unitPrice);
  if(!purchaseForm.supplier_id||!purchaseForm.item_name.trim()||!Number.isFinite(qty)||qty<=0||!Number.isInteger(unitPrice)||unitPrice<0||total<=0){setError("Complétez le fournisseur, l'article, la quantité et le prix unitaire.");return;}
  setSaving(true);setError("");setNotice("");
  try{
   const {data:purchase,error:pe}=await sb.from("cyber_supplier_purchases").insert({supplier_id:purchaseForm.supplier_id,purchase_date:purchaseForm.purchase_date,due_date:purchaseForm.due_date||null,invoice_number:purchaseForm.invoice_number||null,total_fcfa:total,notes:purchaseForm.notes||null,created_by:userId}).select("*").single();
   if(pe||!purchase)throw pe||new Error("Achat non créé.");
   const {error:ie}=await sb.from("cyber_supplier_purchase_items").insert({purchase_id:purchase.id,item_name:purchaseForm.item_name.trim(),quantity:qty,unit:purchaseForm.unit||"unité",unit_price_fcfa:unitPrice,line_total_fcfa:total});
   if(ie){await sb.from("cyber_supplier_purchases").delete().eq("id",purchase.id);throw ie;}
   if(invoiceFile){
    const ext=invoiceFile.name.split(".").pop()?.toLowerCase()||"bin";
    const path=userId+"/"+purchase.id+"/"+crypto.randomUUID()+"."+ext;
    const {error:ue}=await sb.storage.from("supplier-documents").upload(path,invoiceFile,{upsert:false,contentType:invoiceFile.type||"application/octet-stream"});
    if(ue)throw ue;
    const {error:de}=await sb.from("cyber_supplier_purchases").update({document_path:path}).eq("id",purchase.id);
    if(de)throw de;
   }
   setPurchaseForm({supplier_id:"",purchase_date:today(),due_date:"",invoice_number:"",item_name:"",quantity:"1",unit:"unité",unit_price_fcfa:"",notes:""});setInvoiceFile(null);setNotice("Achat et détail enregistrés.");setTab("purchases");await load();
  }catch(e:any){setError(e.message||"Impossible d'enregistrer l'achat.");}
  setSaving(false);
 };
 const addPayment=async(purchase:Purchase)=>{
  const amount=Number(paymentForm.amount_fcfa),balance=Number(balances[purchase.id]||0);
  if(!Number.isInteger(amount)||amount<=0||amount>balance){setError("Le paiement doit être positif et ne pas dépasser le montant restant dû.");return;}
  setSaving(true);setError("");setNotice("");
  let proofPath:string|null=null;\n  if(paymentProofFile){const ext=paymentProofFile.name.split(".").pop()?.toLowerCase()||"bin";proofPath=userId+"/"+purchase.id+"/payment-"+crypto.randomUUID()+"."+ext;const {error:up}=await sb.storage.from("supplier-documents").upload(proofPath,paymentProofFile,{upsert:false,contentType:paymentProofFile.type||"application/octet-stream"});if(up){setError(up.message);setSaving(false);return;}}\n  const {error}=await sb.from("cyber_supplier_payments").insert({purchase_id:purchase.id,amount_fcfa:amount,payment_date:paymentForm.payment_date,method:paymentForm.method,reference:paymentForm.reference||null,proof_path:proofPath,notes:paymentForm.notes||null,created_by:userId});
  if(error)setError(error.message);else{
   const newPaid=Number(paidByPurchase[purchase.id]||0)+amount;
   await sb.from("cyber_supplier_purchases").update({status:newPaid>=purchase.total_fcfa?"paid":"partially_paid",updated_at:new Date().toISOString()}).eq("id",purchase.id);
   setPaymentFor(null);setPaymentProofFile(null);setPaymentForm({amount_fcfa:"",payment_date:today(),method:"orange_money",reference:"",notes:""});setNotice("Paiement fournisseur enregistré.");await load();
  }
  setSaving(false);
 };
 const openDocument=async(p:Purchase)=>{
  if(!p.document_path)return;
  const {data,error}=await sb.storage.from("supplier-documents").createSignedUrl(p.document_path,120);
  if(error){setError(error.message);return;}
  if(data?.signedUrl)window.open(data.signedUrl,"_blank","noopener,noreferrer");
 };
 return <section className="org-form-panel">
  <h2>Gestion des fournisseurs</h2>
  <p className="muted">Fiches fournisseurs, achats, factures, paiements, dettes et comparaison des prix. Les montants enregistrés sont conservés dans l'historique.</p>
  <nav className="org-module-nav" aria-label="Gestion fournisseurs">
   <button className={"org-module-button "+(tab==="suppliers"?"on":"")} onClick={()=>setTab("suppliers")}>Fournisseurs</button>
   <button className={"org-module-button "+(tab==="purchases"?"on":"")} onClick={()=>setTab("purchases")}>Achats et dettes</button>
   <button className={"org-module-button "+(tab==="comparison"?"on":"")} onClick={()=>setTab("comparison")}>Comparer les prix</button>
  </nav>
  {error&&<div className="notice" role="alert">{error}</div>}{notice&&<div className="uptodate" role="status">{notice}</div>}
  {tab==="suppliers"&&<>
   <h3>Ajouter un fournisseur</h3>
   {[["name","Nom du fournisseur"],["contact_name","Personne à contacter"],["phone","Téléphone"],["email","E-mail"],["activity_category","Catégorie d'activité"],["address","Adresse"],["supplied_items","Produits ou services fournis"],["rating","Évaluation (1 à 5)"],["notes","Notes"]].map(([key,label])=><div className="field" key={key}><label>{label}</label>{key==="notes"?<textarea rows={2} value={(supplierForm as any)[key]} onChange={e=>setSupplierForm(v=>({...v,[key]:e.target.value}))}/>:<input type={key==="email"?"email":key==="rating"?"number":"text"} min={key==="rating"?1:undefined} max={key==="rating"?5:undefined} value={(supplierForm as any)[key]} onChange={e=>setSupplierForm(v=>({...v,[key]:e.target.value}))}/>}</div>)}
   <button className="btn" disabled={saving||!supplierForm.name.trim()} onClick={()=>void addSupplier()}>{saving?"Enregistrement…":editingSupplier?"Enregistrer les modifications":"Enregistrer le fournisseur"}</button>{editingSupplier&&<button className="btn small second" onClick={()=>{setEditingSupplier(null);setSupplierForm({name:"",contact_name:"",phone:"",email:"",activity_category:"",address:"",supplied_items:"",rating:"",notes:""});}}>Annuler la modification</button>}
   <h3>Fournisseurs enregistrés ({suppliers.length})</h3>
   {suppliers.map(s=><article className="org-record-card" key={s.id}><b>{s.name}</b><div className="org-data-row"><span className="muted small">Activité</span><b>{s.activity_category||"—"}</b></div><div className="org-data-row"><span className="muted small">Contact</span><b>{s.contact_name||"—"} · {s.phone||"—"}</b></div><div className="org-data-row"><span className="muted small">Fournit</span><b>{s.supplied_items||"—"}</b></div><div className="org-data-row"><span className="muted small">Évaluation</span><b>{s.rating? "★".repeat(s.rating)+"☆".repeat(5-s.rating):"Non évalué"}</b></div><div className="org-data-row"><span className="muted small">État</span><b>{s.active?"Actif":"Inactif"}</b></div><button className="btn small second" onClick={()=>{setEditingSupplier(s.id);setSupplierForm({name:s.name||"",contact_name:s.contact_name||"",phone:s.phone||"",email:s.email||"",activity_category:s.activity_category||"",address:s.address||"",supplied_items:s.supplied_items||"",rating:s.rating?String(s.rating):"",notes:s.notes||""});window.scrollTo({top:0,behavior:"smooth"});}}>Modifier la fiche</button></article>)}
  </>}
  {tab==="purchases"&&<>
   <h3>Enregistrer un achat</h3>
   <div className="field"><label>Fournisseur</label><select value={purchaseForm.supplier_id} onChange={e=>setPurchaseForm(v=>({...v,supplier_id:e.target.value}))}><option value="">Choisir un fournisseur</option>{suppliers.filter(s=>s.active).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
   {([["purchase_date","Date d'achat","date"],["due_date","Date limite de paiement","date"],["invoice_number","Numéro de facture","text"],["item_name","Produit ou service acheté","text"],["quantity","Quantité","number"],["unit","Unité","text"],["unit_price_fcfa","Prix unitaire (FCFA)","number"],["notes","Notes","text"]] as string[][]).map(([key,label,type])=><div className="field" key={key}><label>{label}</label><input type={type} min={type==="number"?0:undefined} value={(purchaseForm as any)[key]} onChange={e=>setPurchaseForm(v=>({...v,[key]:e.target.value}))}/></div>)}
   <div className="field"><label>Facture ou justificatif (PDF/JPG/PNG, 10 Mo maximum)</label><input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={e=>setInvoiceFile(e.target.files?.[0]||null)}/></div>
   <p className="small muted">Total calculé : {money(Math.round(Number(purchaseForm.quantity||0)*Number(purchaseForm.unit_price_fcfa||0)))}</p>
   <button className="btn" disabled={saving||!purchaseForm.supplier_id||!purchaseForm.item_name.trim()} onClick={()=>void addPurchase()}>{saving?"Enregistrement…":"Enregistrer l'achat"}</button>
   <h3>Historique des achats et montants dus</h3>
   {purchases.map(p=>{const supplier=suppliers.find(s=>s.id===p.supplier_id);const paid=Number(paidByPurchase[p.id]||0),balance=Number(balances[p.id]||0);return <article className="org-record-card" key={p.id}><b>{supplier?.name||"Fournisseur"}</b><div className="org-data-row"><span className="muted small">Date / facture</span><b>{p.purchase_date} · {p.invoice_number||"Sans numéro"}</b></div><div className="org-data-row"><span className="muted small">Montant total</span><b>{money(p.total_fcfa)}</b></div><div className="org-data-row"><span className="muted small">Déjà payé</span><b>{money(paid)}</b></div><div className="org-data-row"><span className="muted small">Reste dû</span><b>{money(balance)}</b></div><div className="org-data-row"><span className="muted small">Échéance</span><b>{p.due_date||"—"}</b></div><div className="row" style={{gap:8,flexWrap:"wrap"}}>{p.document_path&&<button className="btn small second" onClick={()=>void openDocument(p)}>Ouvrir la facture</button>}{balance>0&&<button className="btn small" onClick={()=>{setPaymentFor(p.id);setPaymentForm({amount_fcfa:String(balance),payment_date:today(),method:"orange_money",reference:"",notes:""});}}>Enregistrer un paiement</button>}</div>
    {paymentFor===p.id&&<div className="org-account-panel"><h4>Règlement fournisseur</h4><div className="field"><label>Montant (FCFA)</label><input type="number" min="1" max={balance} value={paymentForm.amount_fcfa} onChange={e=>setPaymentForm(v=>({...v,amount_fcfa:e.target.value}))}/></div><div className="field"><label>Date</label><input type="date" value={paymentForm.payment_date} onChange={e=>setPaymentForm(v=>({...v,payment_date:e.target.value}))}/></div><div className="field"><label>Mode de paiement</label><select value={paymentForm.method} onChange={e=>setPaymentForm(v=>({...v,method:e.target.value}))}><option value="orange_money">Orange Money</option><option value="cash">Espèces</option><option value="bank">Banque</option><option value="other">Autre</option></select></div><div className="field"><label>Référence</label><input value={paymentForm.reference} onChange={e=>setPaymentForm(v=>({...v,reference:e.target.value}))}/></div><div className="field"><label>Justificatif du paiement (facultatif)</label><input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={e=>setPaymentProofFile(e.target.files?.[0]||null)}/></div><button className="btn small" disabled={saving} onClick={()=>void addPayment(p)}>Confirmer le paiement</button><button className="btn small second" onClick={()=>setPaymentFor(null)}>Annuler</button></div>}
   </article>})}
  </>}
  {tab==="comparison"&&<>
   <h3>Comparaison des prix d'achat</h3>
   <p className="small muted">Les prix unitaires enregistrés pour un même produit ou service sont affichés avec le fournisseur et la date d'achat.</p>
   {items.length===0?<div className="empty">Aucun prix enregistré pour le moment.</div>:items.map((it:any)=><article className="org-record-card" key={it.id}><b>{it.item_name}</b><div className="org-data-row"><span className="muted small">Fournisseur</span><b>{it.purchase?.supplier?.name||"—"}</b></div><div className="org-data-row"><span className="muted small">Prix unitaire</span><b>{money(it.unit_price_fcfa)} / {it.unit}</b></div><div className="org-data-row"><span className="muted small">Date d'achat</span><b>{it.purchase?.purchase_date||"—"}</b></div></article>)}
  </>}
  {loading&&<p className="muted">Chargement des données…</p>}
  <button className="btn small second" onClick={()=>void load()} disabled={loading}>Actualiser</button>
 </section>;
}
