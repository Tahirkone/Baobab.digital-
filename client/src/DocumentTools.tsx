import React, { useRef, useState } from "react";
import { PDFDocument, degrees } from "pdf-lib";

type Tool = "merge" | "split" | "rotate" | "delete" | "compress" | "image" | "sign";
const styles: Record<string, React.CSSProperties> = {
  wrap: { maxWidth: 760, margin: "0 auto", padding: "16px 14px 110px", color: "var(--text, #17243a)" },
  hero: { borderRadius: 20, padding: 20, background: "linear-gradient(135deg,#123d32,#1769e8)", color: "#fff", marginBottom: 18 },
  grid: { display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 10 },
  card: { border: "1px solid var(--line,#dce3ee)", background: "var(--card,#fff)", borderRadius: 15, padding: 14, textAlign: "left", minHeight: 102, color: "inherit" },
  panel: { border: "1px solid var(--line,#dce3ee)", background: "var(--card,#fff)", borderRadius: 16, padding: 16, marginTop: 14 },
  button: { width: "100%", border: 0, borderRadius: 12, minHeight: 48, padding: "10px 14px", background: "#1769e8", color: "#fff", fontWeight: 700, marginTop: 12 },
  input: { width: "100%", boxSizing: "border-box", minHeight: 46, padding: 12, border: "1px solid #cbd5e1", borderRadius: 10, background: "var(--card,#fff)", color: "inherit", marginTop: 8 },
};
const saveBlob = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = name; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 30000);
};
const safeName = (name: string) => (name.replace(/\.pdf$/i, "").replace(/[^a-z0-9_-]+/gi, "-") || "document") + "-cyber.pdf";

export default function DocumentTools({ onBack, toast }: { onBack: () => void; toast: (message: string) => void }) {
  const [tool, setTool] = useState<Tool | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [range, setRange] = useState("1-2");
  const [pageNumbers, setPageNumbers] = useState("1");
  const [angle, setAngle] = useState("90");
  const [image, setImage] = useState<File | null>(null);
  const [signature, setSignature] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);

  const choose = (accept: string, multiple = false, capture = false) => (
    <input style={styles.input} type="file" accept={accept} multiple={multiple}
      {...(capture ? { capture: "environment" as const } : {})}
      onChange={(e) => { const picked = Array.from(e.target.files || []); setFiles(picked); if (picked.length) toast(picked.length + " fichier(s) sélectionné(s)."); }} />
  );
  const run = async (operation: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try { await operation(); toast("Traitement terminé. Votre fichier est prêt."); }
    catch (error: any) { toast(error?.message || "Le traitement a échoué. Vérifiez le fichier."); }
    finally { setBusy(false); }
  };
  const pdf = async (file: File) => {
    if (file.size > 25 * 1024 * 1024) throw new Error("Fichier trop volumineux : maximum 25 Mo.");
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) throw new Error("Sélectionnez un fichier PDF.");
    return PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: false });
  };
  const rangeIndexes = (raw: string, count: number) => {
    const match = raw.trim().match(/^(\d+)\s*(?:-\s*(\d+))?$/);
    if (!match) throw new Error("Indiquez une page ou une plage, par exemple 2-5.");
    const start = Number(match[1]), end = Number(match[2] || match[1]);
    if (start < 1 || end < start || end > count) throw new Error("La plage doit être comprise entre 1 et " + count + ".");
    return Array.from({ length: end - start + 1 }, (_, i) => start - 1 + i);
  };
  const exportPdf = async (doc: PDFDocument, name: string) => {
    const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false });
    saveBlob(new Blob([bytes as BlobPart], { type: "application/pdf" }), name);
  };
  const merge = () => run(async () => {
    if (files.length < 2) throw new Error("Choisissez au moins deux PDF, dans l'ordre souhaité.");
    const out = await PDFDocument.create();
    for (const file of files) { const source = await pdf(file); const pages = await out.copyPages(source, source.getPageIndices()); pages.forEach((page) => out.addPage(page)); }
    await exportPdf(out, "cyber-fusion.pdf");
  });
  const split = () => run(async () => {
    if (!files[0]) throw new Error("Choisissez un PDF.");
    const source = await pdf(files[0]); const indexes = rangeIndexes(range, source.getPageCount());
    const out = await PDFDocument.create(); const pages = await out.copyPages(source, indexes); pages.forEach((page) => out.addPage(page));
    await exportPdf(out, safeName(files[0].name) + "-extrait.pdf");
  });
  const rotate = () => run(async () => {
    if (!files[0]) throw new Error("Choisissez un PDF.");
    const doc = await pdf(files[0]); const turn = Number(angle);
    if (![90, 180, 270, -90].includes(turn)) throw new Error("Choisissez 90, 180 ou 270 degrés.");
    doc.getPages().forEach((page) => page.setRotation(degrees((page.getRotation().angle + turn + 360) % 360)));
    await exportPdf(doc, safeName(files[0].name) + "-rotation.pdf");
  });
  const removePages = () => run(async () => {
    if (!files[0]) throw new Error("Choisissez un PDF.");
    const doc = await pdf(files[0]); const indexes = pageNumbers.split(",").map((v) => Number(v.trim()) - 1);
    if (!indexes.length || indexes.some((n) => !Number.isInteger(n) || n < 0 || n >= doc.getPageCount())) throw new Error("Listez les pages à supprimer, par exemple 2,4.");
    if (new Set(indexes).size >= doc.getPageCount()) throw new Error("Un PDF doit conserver au moins une page.");
    [...new Set(indexes)].sort((a,b) => b-a).forEach((n) => doc.removePage(n));
    await exportPdf(doc, safeName(files[0].name) + "-pages-retirees.pdf");
  });
  const optimize = () => run(async () => {
    if (!files[0]) throw new Error("Choisissez un PDF.");
    const doc = await pdf(files[0]); await exportPdf(doc, safeName(files[0].name) + "-optimise.pdf");
  });
  const imageToPdf = () => run(async () => {
    if (!image) throw new Error("Choisissez une photo.");
    if (image.size > 15 * 1024 * 1024) throw new Error("Image trop volumineuse : maximum 15 Mo.");
    const bytes = await image.arrayBuffer(); const doc = await PDFDocument.create();
    const embedded = /png/i.test(image.type) ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
    const page = doc.addPage([595.28, 841.89]); const scale = Math.min(555 / embedded.width, 801 / embedded.height);
    const w = embedded.width * scale, h = embedded.height * scale;
    page.drawImage(embedded, { x: (595.28-w)/2, y: (841.89-h)/2, width: w, height: h });
    await exportPdf(doc, "photo-cyber.pdf");
  });
  const signPdf = () => run(async () => {
    if (!files[0]) throw new Error("Choisissez un PDF.");
    const canvas = canvasRef.current; if (!canvas || !signature) throw new Error("Dessinez d'abord votre signature.");
    const doc = await pdf(files[0]); const png = await doc.embedPng(await (await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => b ? resolve(b) : reject(new Error("Signature indisponible.")), "image/png"))).arrayBuffer());
    const page = doc.getPages()[0]; const width = Math.min(180, page.getWidth() * .35); const height = width * png.height / png.width;
    page.drawImage(png, { x: 42, y: 38, width, height });
    await exportPdf(doc, safeName(files[0].name) + "-signe.pdf");
  });

  const toolCards: { id: Tool; icon: string; title: string; detail: string }[] = [
    { id: "merge", icon: "🧩", title: "Fusionner PDF", detail: "Réunir plusieurs PDF dans l'ordre choisi." },
    { id: "split", icon: "✂️", title: "Extraire des pages", detail: "Créer un PDF avec les pages souhaitées." },
    { id: "rotate", icon: "🔄", title: "Tourner PDF", detail: "Redresser toutes les pages." },
    { id: "delete", icon: "🗑️", title: "Supprimer des pages", detail: "Retirer les pages inutiles." },
    { id: "compress", icon: "📉", title: "Optimiser PDF", detail: "Réenregistrer avec une structure optimisée." },
    { id: "image", icon: "📷", title: "Photo vers PDF", detail: "Scanner avec l'appareil photo ou choisir une image." },
    { id: "sign", icon: "✍️", title: "Signer PDF", detail: "Dessiner et ajouter une signature sur la première page." },
  ];
  return <main style={styles.wrap}>
    <div className="tech-topbar" style={{ margin: "-16px -14px 16px", position: "sticky", top: 0, zIndex: 5, background: "var(--bg,#f3f7ff)" }}><button className="tech-menu" aria-label="Retour à l’accueil" onClick={onBack}><svg viewBox="0 0 24 24" aria-hidden="true" style={{ transform: "rotate(180deg)" }}><path d="M5 12h14M13 6l6 6-6 6"/></svg></button><div className="tech-brand"><div className="logo" style={{ width: 39, height: 39, borderRadius: 12, background: "linear-gradient(135deg,#123d32,#1769e8)", display: "grid", placeItems: "center", color: "#fff", fontWeight: 800 }}>C</div><div><b>CYBER</b><small>LE NUMÉRIQUE À VOTRE PORTÉE</small></div></div></div>
    <section style={styles.hero}><div style={{ fontSize: 30 }}>📁</div><h1 style={{ margin: "6px 0", fontSize: 24 }}>Outils documents</h1><p style={{ margin: 0, opacity: .9 }}>Modifiez vos PDF et préparez vos documents directement sur cet appareil.</p><small style={{ display: "block", marginTop: 10, opacity: .8 }}>Traitement local : les fichiers sélectionnés ne sont pas envoyés aux serveurs CYBER.</small></section>
    {!tool ? <>
      <h2 style={{ fontSize: 18 }}>Boîte à outils PDF</h2>
      <div style={styles.grid}>{toolCards.map((item) => <button key={item.id} type="button" style={styles.card} onClick={() => { setTool(item.id); setFiles([]); setSignature(false); }}><span style={{ fontSize: 25 }}>{item.icon}</span><b style={{ display: "block", margin: "7px 0 4px" }}>{item.title}</b><small style={{ color: "var(--muted,#64748b)" }}>{item.detail}</small></button>)}</div>
      <section style={styles.panel}><h3 style={{ marginTop: 0 }}>Autres outils</h3><p style={{ marginBottom: 6 }}>Suppression d'arrière-plan IA, OCR, conversion PDF vers Word/Excel, protection par mot de passe et traduction IA.</p><small style={{ color: "var(--muted,#64748b)" }}>Ces fonctions avancées ne sont pas activées : elles nécessitent un moteur et des tests supplémentaires. CYBER ne prétend pas les traiter pour le moment.</small></section>
    </> : <>
      <button type="button" onClick={() => setTool(null)} style={{ border: 0, background: "transparent", color: "#1769e8", padding: "8px 0", fontWeight: 700 }}>‹ Tous les outils</button>
      <section style={styles.panel}>
        <h2 style={{ marginTop: 0 }}>{toolCards.find((item) => item.id === tool)?.title}</h2>
        {tool === "merge" ? <><p className="muted">Sélectionnez au moins deux fichiers. Leur ordre dans la sélection sera conservé.</p>{choose("application/pdf,.pdf", true)}<button style={styles.button} disabled={busy} onClick={merge}>{busy ? "Traitement…" : "Fusionner les PDF"}</button></> : null}
        {tool === "split" ? <><p className="muted">Exemple : 1-3 pour extraire les pages 1 à 3, ou 5 pour une seule page.</p>{choose("application/pdf,.pdf")}<input style={styles.input} value={range} onChange={(e) => setRange(e.target.value)} placeholder="Pages : 1-3" /><button style={styles.button} disabled={busy} onClick={split}>Extraire les pages</button></> : null}
        {tool === "rotate" ? <>{choose("application/pdf,.pdf")}<select style={styles.input} value={angle} onChange={(e) => setAngle(e.target.value)}><option value="90">90° à droite</option><option value="180">180°</option><option value="270">270° à droite</option></select><button style={styles.button} disabled={busy} onClick={rotate}>Tourner le PDF</button></> : null}
        {tool === "delete" ? <>{choose("application/pdf,.pdf")}<input style={styles.input} value={pageNumbers} onChange={(e) => setPageNumbers(e.target.value)} placeholder="Pages à supprimer : 2,4" /><button style={styles.button} disabled={busy} onClick={removePages}>Supprimer les pages</button></> : null}
        {tool === "compress" ? <><p className="muted">Cette optimisation réécrit la structure du PDF. Elle ne garantit pas une forte réduction des scans ou photos.</p>{choose("application/pdf,.pdf")}<button style={styles.button} disabled={busy} onClick={optimize}>Optimiser le PDF</button></> : null}
        {tool === "image" ? <><p className="muted">Prenez une photo d'un document papier ou choisissez une image JPG/PNG.</p><input style={styles.input} type="file" accept="image/jpeg,image/png" capture="environment" onChange={(e) => setImage(e.target.files?.[0] || null)} /><button style={styles.button} disabled={busy} onClick={imageToPdf}>Créer le PDF</button></> : null}
        {tool === "sign" ? <><p className="muted">La signature sera placée en bas de la première page. Signez uniquement un document que vous êtes autorisé à signer.</p>{choose("application/pdf,.pdf")}<canvas ref={canvasRef} width={640} height={220} style={{ width: "100%", height: 130, touchAction: "none", border: "1px dashed #94a3b8", borderRadius: 10, background: "#fff", marginTop: 10 }}
          onPointerDown={(e) => { const c = canvasRef.current!; const rect = c.getBoundingClientRect(); const ctx = c.getContext("2d")!; c.setPointerCapture(e.pointerId); drawing.current = true; ctx.beginPath(); ctx.moveTo((e.clientX-rect.left)*c.width/rect.width,(e.clientY-rect.top)*c.height/rect.height); }}
          onPointerMove={(e) => { if (!drawing.current) return; const c = canvasRef.current!; const rect = c.getBoundingClientRect(); const ctx = c.getContext("2d")!; ctx.strokeStyle="#17243a"; ctx.lineWidth=4; ctx.lineCap="round"; ctx.lineTo((e.clientX-rect.left)*c.width/rect.width,(e.clientY-rect.top)*c.height/rect.height); ctx.stroke(); setSignature(true); }}
          onPointerUp={() => { drawing.current = false; }} onPointerCancel={() => { drawing.current = false; }} />
          <button type="button" className="btn second" style={{ ...styles.input, marginTop: 8 }} onClick={() => { const c = canvasRef.current; c?.getContext("2d")?.clearRect(0,0,c.width,c.height); setSignature(false); }}>Effacer la signature</button><button style={styles.button} disabled={busy} onClick={signPdf}>Signer le PDF</button></> : null}
      </section>
    </>}
  </main>;
}
