import React, { useEffect, useRef, useState } from "react";
import { PDFDocument, rgb } from "pdf-lib";
import { Document, ImageRun, Packer, Paragraph, TextRun } from "docx";
import mammoth from "mammoth";
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import * as pdfjsLib from "pdfjs-dist";
import pdfjsWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { SUPABASE_URL, SUPABASE_ANON_KEY, supabase } from "./lib/supabase";

declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement, options: Record<string, unknown>) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

type Tool = "merge" | "split" | "rotate" | "delete" | "compress" | "image" | "sign" | "pdf-word" | "word-pdf" | "excel-pdf" | "number" | "ocr";
const styles: Record<string, React.CSSProperties> = {
  wrap: { maxWidth: 760, margin: "0 auto", padding: "16px 14px 110px", color: "var(--text, #17243a)" },
  hero: { borderRadius: 0, padding: "8px 4px 18px", background: "transparent", color: "#34343d", marginBottom: 8 },
  grid: { display: "grid", gridTemplateColumns: "1fr", gap: 14 },
  card: { display: "flex", alignItems: "flex-start", gap: 15, width: "100%", boxSizing: "border-box", border: "1px solid #d6d7df", background: "#fff", borderRadius: 22, padding: "19px 18px", textAlign: "left", minHeight: 112, color: "#34343d", boxShadow: "0 1px 0 rgba(20,20,40,.02)" },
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
const canvasPngBytes = (canvas: HTMLCanvasElement): Uint8Array => {
  const encoded = canvas.toDataURL("image/png").split(",")[1];
  const binary = atob(encoded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
};
type VisualPage = { data: Uint8Array; width: number; height: number; pageWidthPt: number; pageHeightPt: number };

const pdfTextParagraphs = (content: any, pageHeightPt: number): Paragraph[] => {
  const styles = content.styles || {};
  const items = (content.items || []).filter((item: any) => typeof item.str === "string" && item.str.trim() && Array.isArray(item.transform));
  const lines: any[] = [];
  const sorted = [...items].sort((a: any, b: any) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4]);
  for (const item of sorted) {
    const fontSize = Math.max(5, Math.hypot(item.transform[2] || 0, item.transform[3] || 0) || item.height || 10);
    const y = item.transform[5];
    let line = lines.find((candidate) => Math.abs(candidate.y - y) <= Math.max(2, fontSize * 0.3));
    if (!line) { line = { y, items: [] }; lines.push(line); }
    line.items.push(item);
  }
  lines.sort((a, b) => b.y - a.y);
  let previousY: number | null = null;
  return lines.map((line) => {
    line.items.sort((a: any, b: any) => a.transform[4] - b.transform[4]);
    const first = line.items[0];
    const x = Math.max(0, first.transform[4] || 0);
    const fontSize = Math.max(5, Math.hypot(first.transform[2] || 0, first.transform[3] || 0) || first.height || 10);
    const top = Math.max(0, pageHeightPt - line.y - fontSize);
    const gap = previousY === null ? top : Math.max(0, top - previousY);
    previousY = top + fontSize * 1.15;
    let previousRight: number | null = null;
    const runs = line.items.map((item: any) => {
      const style = styles[item.fontName] || {};
      const itemSize = Math.max(5, Math.hypot(item.transform[2] || 0, item.transform[3] || 0) || item.height || fontSize);
      const xPosition = Number(item.transform[4] || 0);
      const visualGap = previousRight === null ? 0 : xPosition - previousRight;
      const spaces = visualGap > Math.max(1, itemSize * 0.16)
        ? " ".repeat(Math.min(18, Math.max(1, Math.round(visualGap / Math.max(1.5, itemSize * 0.24)))))
        : "";
      const rawFont = String(style.fontFamily || item.fontName || "Arial").replaceAll('"', "").replaceAll("'", "");
      const fontFace = /times/i.test(rawFont) ? "Times New Roman" : /courier|mono/i.test(rawFont) ? "Courier New" : /arial|helvetica|sans/i.test(rawFont) ? "Arial" : "Arial";
      const name = String(item.fontName || "");
      previousRight = xPosition + Math.max(0, Number(item.width) || itemSize * String(item.str).length * 0.45);
      return new TextRun({ text: spaces + item.str, font: { name: fontFace }, size: Math.max(10, Math.round(itemSize * 2)), bold: /bold|black|heavy|demi/i.test(name + " " + rawFont), italics: /italic|oblique/i.test(name + " " + rawFont) });
    });
    return new Paragraph({
      children: runs,
      indent: { left: Math.round(x * 20) },
      spacing: { before: Math.round(gap * 20), after: 0, line: Math.round(fontSize * 24) },
    });
  });
};

const visualWord = async (pages: VisualPage[], name: string) => {
  if (!pages.length) throw new Error("Aucune page à exporter.");
  const sections = pages.map((page) => {
    // Word uses twips for page dimensions and pixels for image dimensions.
    // Match the source page size and remove margins so the rendered page fills the sheet.
    const pageWidth = Math.max(1, Math.round(page.pageWidthPt * 20));
    const pageHeight = Math.max(1, Math.round(page.pageHeightPt * 20));
    const targetWidthPx = page.pageWidthPt * 96 / 72;
    const targetHeightPx = page.pageHeightPt * 96 / 72;
    const scale = Math.min(targetWidthPx / page.width, targetHeightPx / page.height);
    return {
      properties: {
        page: {
          size: { width: pageWidth, height: pageHeight },
          margin: { top: 0, bottom: 0, left: 0, right: 0 },
        },
      },
      children: [new Paragraph({
        spacing: { before: 0, after: 0, line: 1 },
        indent: { left: 0, right: 0 },
        children: [new ImageRun({
          data: page.data,
          type: "png",
          transformation: {
            width: Math.max(1, Math.round(page.width * scale)),
            height: Math.max(1, Math.round(page.height * scale)),
          },
        })],
      })],
    };
  });
  const document = new Document({ sections });
  saveBlob(await Packer.toBlob(document), name);
};

function ScanThumbnail({ file }: { file: File }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <img src={src} alt={file.name} loading="lazy" style={{ width: 54, height: 66, objectFit: "cover", borderRadius: 8, border: "1px solid #d6d7df", background: "#f1f3f5", flex: "0 0 54px" }} />;
}

export default function DocumentTools({ onBack, toast, logo, brandName, slogan, onAuth }: { onBack: () => void; toast: (message: string) => void; logo?: string | null; brandName?: string; slogan?: string; onAuth?: () => void }) {
  const [tool, setTool] = useState<Tool | null>(null);
  const [category, setCategory] = useState("Tout");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [range, setRange] = useState("1-2");
  const [pageNumbers, setPageNumbers] = useState("1");
  const [angle, setAngle] = useState("90");
  const [firstPageNumber, setFirstPageNumber] = useState("1");
  const [compressionQuality, setCompressionQuality] = useState("0.65");
  const [images, setImages] = useState<File[]>([]);
  const [signature, setSignature] = useState(false);
  const [conversionFile, setConversionFile] = useState<File | null>(null);
  const [wordOutput, setWordOutput] = useState<File | null>(null);
  const [wordOutputUrl, setWordOutputUrl] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReady, setTurnstileReady] = useState(false);
  const [turnstileError, setTurnstileError] = useState("");
  const turnstileContainerRef = useRef<HTMLDivElement>(null);
  const turnstileWidgetId = useRef<string | null>(null);
  const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined;
  const [ocrFile, setOcrFile] = useState<File | null>(null);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [ocrStatus, setOcrStatus] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);

  useEffect(() => {
    if (!wordOutput) { setWordOutputUrl(""); return; }
    const url = URL.createObjectURL(wordOutput);
    setWordOutputUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [wordOutput]);

  useEffect(() => {
    if (tool !== "pdf-word") {
      setTurnstileToken("");
      setTurnstileError("");
      setTurnstileReady(false);
      return;
    }
    if (!turnstileSiteKey) {
      setTurnstileError("La protection de sécurité n'est pas encore configurée. Réessayez plus tard.");
      return;
    }
    let cancelled = false;
    const mountWidget = async () => {
      try {
        if (!window.turnstile) {
          await new Promise<void>((resolve, reject) => {
            let script = document.querySelector<HTMLScriptElement>('script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]');
            if (!script) {
              script = document.createElement("script");
              script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
              script.async = true;
              script.defer = true;
              document.head.appendChild(script);
            }
            script.addEventListener("load", () => resolve(), { once: true });
            script.addEventListener("error", () => reject(new Error("Impossible de charger la vérification de sécurité.")), { once: true });
            if (window.turnstile) resolve();
          });
        }
        if (cancelled || !turnstileContainerRef.current || !window.turnstile) return;
        turnstileWidgetId.current = window.turnstile.render(turnstileContainerRef.current, {
          sitekey: turnstileSiteKey,
          action: "pdf_to_word",
          callback: (token: string) => { setTurnstileToken(token); setTurnstileError(""); },
          "expired-callback": () => { setTurnstileToken(""); setTurnstileError("La vérification a expiré. Validez à nouveau."); },
          "error-callback": () => { setTurnstileToken(""); setTurnstileError("La vérification de sécurité a échoué. Rechargez le contrôle."); },
        });
        setTurnstileReady(true);
      } catch (error) {
        if (!cancelled) setTurnstileError(error instanceof Error ? error.message : "Vérification indisponible.");
      }
    };
    void mountWidget();
    return () => {
      cancelled = true;
      if (turnstileWidgetId.current && window.turnstile) {
        window.turnstile.remove(turnstileWidgetId.current);
        turnstileWidgetId.current = null;
      }
    };
  }, [tool, turnstileSiteKey]);

  const choose = (accept: string, multiple = false, capture = false) => (
    <input style={styles.input} type="file" accept={accept} multiple={multiple}
      {...(capture ? { capture: "environment" as const } : {})}
      onChange={(e) => { const picked = Array.from(e.target.files || []); setFiles(picked); if (picked.length) toast(picked.length + " fichier(s) sélectionné(s)."); }} />
  );
  const run = async (operation: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try { await operation(); toast("Traitement terminé. Votre fichier est prêt."); }
    catch (error: any) { if (tool === "pdf-word") { setTurnstileToken(""); if (turnstileWidgetId.current && window.turnstile) window.turnstile.reset(turnstileWidgetId.current); } toast(error?.message || "Le traitement a échoué. Vérifiez le fichier."); }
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
    if (files.length < 2 || files.length > 10) throw new Error("Choisissez entre 2 et 10 PDF.");
    const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
    if (totalBytes > 20 * 1024 * 1024 || files.some((file) => file.size > 12 * 1024 * 1024)) {
      throw new Error("Taille totale maximale : 20 Mo ; chaque PDF doit faire 12 Mo maximum.");
    }
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (sessionError || !accessToken) {
      onAuth?.();
      throw new Error("Connectez-vous à votre compte CYBER pour fusionner des PDF.");
    }
    const form = new FormData();
    files.forEach((file) => form.append("files", file, file.name));
    const response = await fetch(`${SUPABASE_URL}/functions/v1/cyber-pdf-merge`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` },
      body: form,
    });
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      throw new Error(typeof result?.error === "string" ? result.error : "La fusion des PDF a échoué.");
    }
    const output = await response.blob();
    if (output.size < 8 || output.size > 30 * 1024 * 1024) throw new Error("Le fichier fusionné reçu est invalide.");
    saveBlob(output, "cyber-fusion.pdf");
  });
  const split = () => run(async () => {
    if (!files[0]) throw new Error("Choisissez un PDF.");
    if (files[0].size > 25 * 1024 * 1024) throw new Error("Fichier trop volumineux : maximum 25 Mo.");
    const indexes = rangeIndexes(range, (await pdf(files[0])).getPageCount());
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (sessionError || !accessToken) {
      onAuth?.();
      throw new Error("Connectez-vous à votre compte CYBER pour extraire des pages.");
    }
    const form = new FormData();
    form.append("file", files[0], files[0].name);
    form.append("range", range);
    const response = await fetch(`${SUPABASE_URL}/functions/v1/cyber-pdf-split`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` },
      body: form,
    });
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      throw new Error(typeof result?.error === "string" ? result.error : "L'extraction des pages a échoué.");
    }
    const output = await response.blob();
    if (output.size < 8 || output.size > 30 * 1024 * 1024) throw new Error("Le fichier extrait reçu est invalide.");
    saveBlob(output, safeName(files[0].name) + "-extrait.pdf");
  });
  const submitPageEdit = async (action: "rotate" | "delete" | "number", fields: Record<string, string>, outputName: string) => {
    if (files[0].size > 25 * 1024 * 1024) throw new Error("Fichier trop volumineux : maximum 25 Mo.");
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (sessionError || !accessToken) {
      onAuth?.();
      throw new Error("Connectez-vous à votre compte CYBER pour modifier les pages.");
    }
    const form = new FormData();
    form.append("file", files[0], files[0].name);
    form.append("action", action);
    Object.entries(fields).forEach(([key, value]) => form.append(key, value));
    const response = await fetch(`${SUPABASE_URL}/functions/v1/cyber-pdf-pages`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` },
      body: form,
    });
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      throw new Error(typeof result?.error === "string" ? result.error : "La modification du PDF a échoué.");
    }
    const output = await response.blob();
    if (output.size < 8 || output.size > 30 * 1024 * 1024) throw new Error("Le fichier PDF reçu est invalide.");
    saveBlob(output, outputName);
  };
  const rotate = () => run(async () => {
    if (!files[0]) throw new Error("Choisissez un PDF.");
    const turn = Number(angle);
    if (![90, 180, 270, -90].includes(turn)) throw new Error("Choisissez 90, 180 ou 270 degrés.");
    await submitPageEdit("rotate", { angle: String(turn) }, safeName(files[0].name) + "-rotation.pdf");
  });
  const removePages = () => run(async () => {
    if (!files[0]) throw new Error("Choisissez un PDF.");
    const doc = await pdf(files[0]);
    const indexes = pageNumbers.split(",").map((v) => Number(v.trim()) - 1);
    if (!indexes.length || indexes.some((n) => !Number.isInteger(n) || n < 0 || n >= doc.getPageCount())) throw new Error("Listez les pages à supprimer, par exemple 2,4.");
    if (new Set(indexes).size >= doc.getPageCount()) throw new Error("Un PDF doit conserver au moins une page.");
    if (new Set(indexes).size !== indexes.length) throw new Error("Ne répétez pas une même page.");
    await submitPageEdit("delete", { pages: pageNumbers }, safeName(files[0].name) + "-pages-retirees.pdf");
  });
  const optimize = () => run(async () => {
    if (!files[0]) throw new Error("Choisissez un PDF.");
    if (files[0].size > 25 * 1024 * 1024) throw new Error("Maximum 25 Mo.");
    const source = await pdfjsLib.getDocument({ data: new Uint8Array(await files[0].arrayBuffer()) }).promise;
    if (source.numPages > 50) {
      await source.destroy();
      throw new Error("Maximum 50 pages pour cette compression.");
    }
    await source.destroy();
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (sessionError || !accessToken) {
      onAuth?.();
      throw new Error("Connectez-vous à votre compte CYBER pour compresser un PDF.");
    }
    const form = new FormData();
    form.append("file", files[0], files[0].name);
    form.append("quality", String(Math.round(Number(compressionQuality) * 100)));
    const response = await fetch(`${SUPABASE_URL}/functions/v1/cyber-pdf-compress`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` },
      body: form,
    });
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      throw new Error(typeof result?.error === "string" ? result.error : "La compression du PDF a échoué.");
    }
    const output = await response.blob();
    if (output.size < 8 || output.size > 30 * 1024 * 1024) throw new Error("Le fichier PDF compressé reçu est invalide.");
    saveBlob(output, safeName(files[0].name) + "-compresse.pdf");
  });
  const addScanImages = (picked: File[]) => {
    const valid = picked.filter(file => ["image/jpeg", "image/png"].includes(file.type));
    if (valid.length !== picked.length) toast("Seules les photos JPG et PNG sont acceptées.");
    const next = [...images, ...valid];
    if (next.length > 30) { toast("Maximum 30 photos par PDF."); return; }
    if (next.reduce((sum, file) => sum + file.size, 0) > 60 * 1024 * 1024) { toast("La taille totale ne doit pas dépasser 60 Mo."); return; }
    if (next.some(file => file.size > 15 * 1024 * 1024)) { toast("Chaque photo doit faire 15 Mo maximum."); return; }
    setImages(next);
  };
  const moveScanImage = (index: number, direction: -1 | 1) => setImages(current => {
    const target = index + direction;
    if (target < 0 || target >= current.length) return current;
    const next = [...current]; [next[index], next[target]] = [next[target], next[index]]; return next;
  });
  const imageToPdf = () => run(async () => {
    if (!images.length) throw new Error("Choisissez au moins une photo.");
    if (images.length > 30) throw new Error("Maximum 30 photos par PDF.");
    if (images.some(file => !["image/jpeg", "image/png"].includes(file.type) || file.size > 15 * 1024 * 1024)) throw new Error("Chaque photo doit être JPG ou PNG et faire 15 Mo maximum.");
    const total = images.reduce((sum, file) => sum + file.size, 0);
    if (total > 60 * 1024 * 1024) throw new Error("La taille totale des photos ne doit pas dépasser 60 Mo.");
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (sessionError || !accessToken) {
      onAuth?.();
      throw new Error("Connectez-vous à votre compte CYBER pour créer un PDF depuis des photos.");
    }
    const form = new FormData();
    images.forEach((file) => form.append("images", file, file.name));
    const response = await fetch(`${SUPABASE_URL}/functions/v1/cyber-photos-to-pdf`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` },
      body: form,
    });
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      throw new Error(typeof result?.error === "string" ? result.error : "La création du PDF a échoué.");
    }
    const output = await response.blob();
    if (output.size < 8 || output.size > 80 * 1024 * 1024) throw new Error("Le PDF reçu est invalide.");
    saveBlob(output, "photos-cyber.pdf");
  });
  const signPdf = () => run(async () => {
    if (!files[0]) throw new Error("Choisissez un PDF.");
    if (files[0].size > 25 * 1024 * 1024) throw new Error("Maximum 25 Mo.");
    const canvas = canvasRef.current;
    if (!canvas || !signature) throw new Error("Dessinez d'abord votre signature.");
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (sessionError || !accessToken) {
      onAuth?.();
      throw new Error("Connectez-vous à votre compte CYBER pour signer un PDF.");
    }
    const signatureBlob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Signature indisponible.")), "image/png")
    );
    const form = new FormData();
    form.append("file", files[0], files[0].name);
    form.append("signature", signatureBlob, "signature.png");
    const response = await fetch(`${SUPABASE_URL}/functions/v1/cyber-pdf-sign`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` },
      body: form,
    });
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      throw new Error(typeof result?.error === "string" ? result.error : "La signature du PDF a échoué.");
    }
    const output = await response.blob();
    if (output.size < 8 || output.size > 30 * 1024 * 1024) throw new Error("Le PDF signé reçu est invalide.");
    saveBlob(output, safeName(files[0].name) + "-signe.pdf");
  });

  const addPageNumbers = () => run(async () => {
    if (!files[0]) throw new Error("Choisissez un PDF.");
    const first = Number(firstPageNumber);
    if (!Number.isInteger(first) || first < 1 || first > 999999) throw new Error("Indiquez un numéro de départ valide.");
    await submitPageEdit("number", { first: String(first) }, safeName(files[0].name) + "-numerote.pdf");
  });
  const recognizeText = () => run(async () => {
    if (!ocrFile) throw new Error("Choisissez une photo JPG/PNG ou un PDF scanné.");
    if (ocrFile.size > 15 * 1024 * 1024) throw new Error("Maximum 15 Mo pour le fichier OCR.");
    const isPdf = ocrFile.type === "application/pdf" || ocrFile.name.toLowerCase().endsWith(".pdf");
    const isImage = ["image/jpeg", "image/png"].includes(ocrFile.type);
    if (!isPdf && !isImage) throw new Error("Formats acceptés : PDF, JPG et PNG.");

    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (sessionError || !accessToken) {
      onAuth?.();
      throw new Error("Connectez-vous à votre compte CYBER pour utiliser la reconnaissance OCR.");
    }

    setOcrProgress(0);
    setOcrStatus("Vérification de votre quota…");
    let pageCount = 1;
    if (isPdf) {
      const countDocument = await pdfjsLib.getDocument({ data: new Uint8Array(await ocrFile.arrayBuffer()) }).promise;
      pageCount = countDocument.numPages;
      await countDocument.destroy();
      if (pageCount > 10) throw new Error("Maximum 10 pages par traitement OCR.");
    }

    const { data: reserveData, error: reserveError } = await supabase.rpc("reserve_cyber_service_quota", {
      p_service_code: "pdf_ocr",
      p_units: pageCount,
      p_reference_id: crypto.randomUUID(),
    });
    const reservation = Array.isArray(reserveData) ? reserveData[0] : reserveData;
    if (reserveError || !reservation || reservation.allowed !== true || typeof reservation.reservation_id !== "string") {
      const reason = typeof reservation?.reason === "string" ? reservation.reason : "unknown";
      const messages: Record<string, string> = {
        quota_exceeded: "Votre quota OCR est épuisé.",
        not_included_in_plan: "La reconnaissance OCR n'est pas comprise dans votre formule.",
        action_limit_reached: "Ce document dépasse la limite de pages autorisée pour une opération.",
        authentication_required: "Connectez-vous à votre compte CYBER.",
        no_active_plan: "Aucune formule active n'est disponible pour votre compte.",
      };
      throw new Error(messages[reason] || "Impossible de vérifier votre quota OCR. Réessayez.");
    }

    const reservationId = reservation.reservation_id as string;
    let worker: Awaited<ReturnType<(typeof import("tesseract.js"))["createWorker"]>> | null = null;
    let committed = false;
    try {
      setOcrStatus("Préparation du moteur OCR français…");
      const Tesseract = await import("tesseract.js");
      worker = await Tesseract.createWorker("fra", 1, {
        logger: (message) => {
          if (message.status) setOcrStatus(message.status === "recognizing text" ? "Lecture du texte…" : "Préparation : " + message.status);
          if (typeof message.progress === "number") setOcrProgress(Math.min(99, Math.round(message.progress * 100)));
        },
      });

      const results: string[] = [];
      if (isImage) {
        setOcrStatus("Lecture de la photo…");
        const result = await worker.recognize(ocrFile);
        results.push(result.data.text.trim());
      } else {
        const pdfDocument = await pdfjsLib.getDocument({ data: new Uint8Array(await ocrFile.arrayBuffer()) }).promise;
        try {
          for (let index = 1; index <= pdfDocument.numPages; index++) {
            setOcrStatus("Lecture de la page " + index + " sur " + pdfDocument.numPages + "…");
            const page = await pdfDocument.getPage(index);
            const viewport = page.getViewport({ scale: 1.5 });
            const canvas = document.createElement("canvas");
            const context = canvas.getContext("2d");
            if (!context) throw new Error("Impossible de préparer une page du PDF.");
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            await page.render({ canvasContext: context, viewport }).promise;
            const result = await worker.recognize(canvas);
            results.push("PAGE " + index + "\n" + result.data.text.trim());
            canvas.width = 0;
            canvas.height = 0;
            page.cleanup();
            setOcrProgress(Math.round(index / pdfDocument.numPages * 100));
          }
        } finally {
          await pdfDocument.destroy();
        }
      }

      const text = results.filter(Boolean).join("\n\n");
      if (!text.trim()) throw new Error("Aucun texte reconnu. Essayez une photo plus nette et bien éclairée.");
      const baseName = ocrFile.name.replace(/\.(pdf|jpe?g|png)$/i, "") || "document";
      const textFile = new Blob(["\uFEFF" + text], { type: "text/plain;charset=utf-8" });
      const editableText = new Document({ sections: [{ children: text.split(/\n+/).map(line => new Paragraph(line || " ")) }] });
      const wordFile = await Packer.toBlob(editableText);

      setOcrStatus("Validation de votre consommation…");
      const { data: commitData, error: commitError } = await supabase.rpc("commit_cyber_service_reservation", {
        p_reservation_id: reservationId,
      });
      if (commitError || !["committed", "already_committed"].includes(String(commitData))) {
        throw new Error("Impossible de confirmer le quota OCR. Les fichiers ne seront pas délivrés. Réessayez.");
      }
      committed = true;
      saveBlob(textFile, baseName + "-texte-reconnu.txt");
      saveBlob(wordFile, baseName + "-texte-reconnu.docx");
      setOcrProgress(100);
      setOcrStatus("Reconnaissance terminée.");
    } finally {
      if (worker) await worker.terminate();
      if (!committed) {
        try {
          await supabase.rpc("release_cyber_service_reservation", { p_reservation_id: reservationId });
        } catch {
          // The reservation expires automatically after 15 minutes if release is unavailable.
        }
      }
    }
  });

  const saveWordOutput = async () => {
    if (!wordOutput) return;
    const shareNavigator = navigator as Navigator & {
      canShare?: (data: { files: File[] }) => boolean;
      share?: (data: { files: File[]; title?: string }) => Promise<void>;
    };
    if (shareNavigator.share && shareNavigator.canShare?.({ files: [wordOutput] })) {
      try {
        await shareNavigator.share({ files: [wordOutput], title: wordOutput.name });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
      }
    }
    saveBlob(wordOutput, wordOutput.name);
  };

  const pdfToWord = () => run(async () => {
    setWordOutput(null);
    if (!conversionFile) throw new Error("Choisissez un PDF.");
    if (conversionFile.size > 12 * 1024 * 1024) throw new Error("Maximum 12 Mo.");
    if (conversionFile.type !== "application/pdf" && !conversionFile.name.toLowerCase().endsWith(".pdf")) throw new Error("Sélectionnez un PDF.");
    if (!turnstileToken) throw new Error("Validez d'abord la vérification de sécurité.");

    setOcrStatus("Analyse du PDF…");
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await conversionFile.arrayBuffer()) }).promise;
    let pagesWithoutText = 0;
    try {
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        const textLength = content.items.reduce((total: number, item: any) => total + String(item.str || "").trim().length, 0);
        if (textLength < 12) pagesWithoutText++;
        page.cleanup();
      }
    } finally {
      await pdf.destroy();
    }

    const scanned = pagesWithoutText > 0;
    setOcrStatus(scanned ? "PDF scanné détecté : reconnaissance française en préparation…" : "PDF avec texte détecté : conversion Word…");
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (sessionError || !accessToken) {
      onAuth?.();
      throw new Error("Connectez-vous à votre compte CYBER pour utiliser la conversion PDF vers Word.");
    }

    const form = new FormData();
    form.set("file", conversionFile, conversionFile.name);
    form.set("scanned", String(scanned));
    const response = await fetch(`${SUPABASE_URL}/functions/v1/cyber-pdf-to-word`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${accessToken}`,
        "x-turnstile-token": turnstileToken,
      },
      body: form,
    });
    if (!response.ok) {
      const problem = await response.json().catch(() => ({}));
      throw new Error(typeof problem.error === "string" ? problem.error : "La conversion a échoué. Réessayez.");
    }
    const output = await response.blob();
    if (output.size < 100 || output.type.includes("application/json")) throw new Error("Le service n'a pas fourni un fichier Word valide.");
    const baseName = conversionFile.name.replace(/\.pdf$/i, "") || "document";
    const wordBlob = new Blob([output], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    setWordOutput(new File([wordBlob], baseName + "-modifiable.docx", { type: wordBlob.type }));
    setOcrStatus("Conversion terminée. Touchez le bouton ci-dessous pour enregistrer ou partager le document Word.");
    setTurnstileToken("");
    if (turnstileWidgetId.current && window.turnstile) window.turnstile.reset(turnstileWidgetId.current);
  });
  const wordToPdf = () => run(async () => {
    if (!conversionFile) throw new Error("Choisissez un fichier Word DOCX.");
    if (conversionFile.size > 15 * 1024 * 1024) throw new Error("Maximum 15 Mo.");
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (sessionError || !accessToken) {
      onAuth?.();
      throw new Error("Connectez-vous à votre compte CYBER pour convertir un document Word.");
    }
    const form = new FormData();
    form.append("file", conversionFile, conversionFile.name);
    const response = await fetch(`${SUPABASE_URL}/functions/v1/cyber-word-to-pdf`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` },
      body: form,
    });
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      throw new Error(typeof result?.error === "string" ? result.error : "La conversion Word vers PDF a échoué.");
    }
    const output = await response.blob();
    if (output.size < 8 || output.size > 30 * 1024 * 1024) throw new Error("Le PDF reçu est invalide.");
    saveBlob(output, conversionFile.name.replace(/\.docx?$/i, "") + "-converti.pdf");
  });
  const excelToPdf = () => run(async () => {
    if (!conversionFile) throw new Error("Choisissez un fichier Excel ou CSV.");
    if (conversionFile.size > 15 * 1024 * 1024) throw new Error("Maximum 15 Mo.");
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (sessionError || !accessToken) {
      onAuth?.();
      throw new Error("Connectez-vous à votre compte CYBER pour convertir un tableur.");
    }
    const form = new FormData();
    form.append("file", conversionFile, conversionFile.name);
    const response = await fetch(`${SUPABASE_URL}/functions/v1/cyber-excel-to-pdf`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` },
      body: form,
    });
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      throw new Error(typeof result?.error === "string" ? result.error : "La conversion Excel vers PDF a échoué.");
    }
    const output = await response.blob();
    if (output.size < 8 || output.size > 30 * 1024 * 1024) throw new Error("Le PDF reçu est invalide.");
    saveBlob(output, conversionFile.name.replace(/\\.(xlsx?|csv)$/i, "") + "-converti.pdf");
  });
  const toolCards: { id: Tool; icon: string; title: string; detail: string; category: string; tone: string }[] = [
    { id: "merge", icon: "↘", title: "Fusionner PDF", detail: "Fusionner et combiner plusieurs fichiers PDF dans l'ordre souhaité.", category: "Organiser PDF", tone: "#ff704f" },
    { id: "split", icon: "↗", title: "Diviser PDF", detail: "Extraire une page ou une plage de pages dans un nouveau PDF.", category: "Organiser PDF", tone: "#ff704f" },
    { id: "rotate", icon: "↻", title: "Tourner PDF", detail: "Faire pivoter les pages de votre document.", category: "Modifier PDF", tone: "#ff704f" },
    { id: "delete", icon: "−", title: "Supprimer des pages", detail: "Retirer les pages dont vous n'avez plus besoin.", category: "Modifier PDF", tone: "#ff704f" },
    { id: "compress", icon: "↓", title: "Optimiser PDF", detail: "Réenregistrer votre document avec une structure optimisée.", category: "Optimiser le PDF", tone: "#5ca66b" },
    { id: "image", icon: "↘", title: "Photo vers PDF", detail: "Scanner un document avec votre appareil photo ou choisir une image.", category: "Convertir PDF", tone: "#5ca66b" },
    { id: "sign", icon: "✎", title: "Signer PDF", detail: "Ajouter votre signature sur la première page du document.", category: "Modifier PDF", tone: "#a65b91" },
    { id: "pdf-word", icon: "W", title: "PDF en Word", detail: "Convertir le PDF en un seul document Word avec texte modifiable et OCR français si nécessaire.", category: "Convertir PDF", tone: "#5b83c9" },
    { id: "word-pdf", icon: "↘", title: "Word en PDF", detail: "Convertir un document Word DOCX en fichier PDF.", category: "Convertir PDF", tone: "#5b83c9" },
    { id: "excel-pdf", icon: "↘", title: "Excel en PDF", detail: "Convertir la première feuille Excel ou CSV en PDF.", category: "Convertir PDF", tone: "#5ca66b" },
    { id: "number", icon: "1", title: "Numéroter les pages", detail: "Ajouter un numéro en bas de chaque page PDF.", category: "Modifier PDF", tone: "#a65b91" },
    { id: "ocr", icon: "OCR", title: "Reconnaître le texte (OCR)", detail: "Extraire le texte français d’une photo ou d’un PDF scanné.", category: "Convertir PDF", tone: "#5b83c9" },
  ];
  const categories = ["Tout", "Organiser PDF", "Optimiser le PDF", "Convertir PDF", "Modifier PDF"];
  const visibleTools = toolCards.filter((item) => category === "Tout" || item.category === category);
  return <main style={styles.wrap}>
    <div className="tech-topbar" style={{ margin: "-16px -14px 16px", position: "sticky", top: 0, zIndex: 5, background: "var(--bg,#f3f7ff)" }}><button className="tech-menu" aria-label="Retour à l’accueil" onClick={onBack}><svg viewBox="0 0 24 24" aria-hidden="true" style={{ transform: "rotate(180deg)" }}><path d="M5 12h14M13 6l6 6-6 6"/></svg></button><div className="tech-brand"><div className="logo" style={{ width: 39, height: 39, borderRadius: 12, backgroundImage: `url("${logo || "/cyber-logo.png?v=2"}")`, backgroundSize: "contain", backgroundPosition: "center", backgroundRepeat: "no-repeat", backgroundColor: "transparent" }} /><div><b>{brandName || "CYBER"}</b><small>{slogan || "LE NUMÉRIQUE À VOTRE PORTÉE"}</small></div></div></div>
    <section style={styles.hero}><h1 style={{ margin: "2px 0 8px", fontSize: 23 }}>Outils documents</h1><p style={{ margin: 0, opacity: .85, lineHeight: 1.45 }}>Modifiez vos PDF et préparez vos documents directement sur cet appareil.</p><small style={{ display: "block", marginTop: 9, opacity: .72 }}>{tool === "pdf-word" ? "Pour PDF vers Word, le fichier est envoyé temporairement au service de conversion. Pour les autres outils, le traitement reste sur cet appareil." : "Traitement local : vos fichiers ne sont pas envoyés aux serveurs CYBER."}</small></section>
    {!tool ? <>
      <div style={{ textAlign: "center", padding: "10px 6px 20px" }}>
        <h2 style={{ fontSize: 25, lineHeight: 1.25, margin: "4px 0 10px", color: "#34343d" }}>Tous les outils nécessaires pour travailler sur vos PDF, en un seul endroit</h2>
        <p style={{ margin: 0, color: "#666873", lineHeight: 1.5 }}>Organisez, convertissez et modifiez vos documents facilement depuis votre téléphone.</p>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 9, margin: "0 0 22px" }}>
        {categories.map((item) => <button key={item} type="button" onClick={() => setCategory(item)} style={{ border: category === item ? "1px solid #292830" : "1px solid #d7d8e0", borderRadius: 28, padding: "10px 16px", background: category === item ? "#292830" : "#fff", color: category === item ? "#fff" : "#484852", fontWeight: 650, fontSize: 14 }}>{item}</button>)}
      </div>
      <div style={styles.grid}>{visibleTools.map((item) => <button key={item.id} type="button" style={styles.card} onClick={() => { setTool(item.id); setFiles([]); setSignature(false); }}>
        <span style={{ position: "relative", display: "inline-flex", flex: "0 0 58px", width: 58, height: 48, marginTop: 1 }}>
          <span style={{ position: "absolute", left: 0, top: 0, width: 35, height: 35, borderRadius: 5, background: item.tone + "35", color: item.tone, display: "grid", placeItems: "center", fontSize: 18, fontWeight: 800 }}>{item.id === "pdf-word" ? "↘" : item.id === "word-pdf" ? "W" : item.id === "excel-pdf" ? "X" : "PDF"}</span>
          <span style={{ position: "absolute", left: 22, top: 19, width: 35, height: 35, borderRadius: 5, background: item.tone, color: "#fff", display: "grid", placeItems: "center", fontSize: 17, fontWeight: 800, border: "2px solid #fff" }}>{item.id === "pdf-word" ? "W" : item.id === "word-pdf" ? "↘" : item.id === "excel-pdf" ? "↘" : item.icon}</span>
        </span>
        <span style={{ display: "block", minWidth: 0 }}><b style={{ display: "block", margin: "1px 0 8px", fontSize: 17, lineHeight: 1.3 }}>{item.title}</b><small style={{ display: "block", color: "#777984", fontSize: 14, lineHeight: 1.45 }}>{item.detail}</small></span>
      </button>)}</div>
      <section style={styles.panel}><h3 style={{ marginTop: 0 }}>Autres outils</h3><p style={{ marginBottom: 6 }}>Suppression d'arrière-plan IA, OCR, conversion PDF vers Word/Excel, protection par mot de passe et traduction IA.</p><small style={{ color: "var(--muted,#64748b)" }}>Ces fonctions avancées ne sont pas activées : elles nécessitent un moteur et des tests supplémentaires. CYBER ne prétend pas les traiter pour le moment.</small></section>
    </> : <>
      <button type="button" onClick={() => setTool(null)} style={{ border: 0, background: "transparent", color: "#1769e8", padding: "8px 0", fontWeight: 700 }}>‹ Tous les outils</button>
      <section style={styles.panel}>
        <h2 style={{ marginTop: 0 }}>{toolCards.find((item) => item.id === tool)?.title}</h2>
        {tool === "merge" ? <><p className="muted">Sélectionnez au moins deux fichiers. Leur ordre dans la sélection sera conservé.</p>{choose("application/pdf,.pdf", true)}<button style={styles.button} disabled={busy} onClick={merge}>{busy ? "Traitement…" : "Fusionner les PDF"}</button></> : null}
        {tool === "split" ? <><p className="muted">Exemple : 1-3 pour extraire les pages 1 à 3, ou 5 pour une seule page.</p>{choose("application/pdf,.pdf")}<input style={styles.input} value={range} onChange={(e) => setRange(e.target.value)} placeholder="Pages : 1-3" /><button style={styles.button} disabled={busy} onClick={split}>Extraire les pages</button></> : null}
        {tool === "rotate" ? <>{choose("application/pdf,.pdf")}<select style={styles.input} value={angle} onChange={(e) => setAngle(e.target.value)}><option value="90">90° à droite</option><option value="180">180°</option><option value="270">270° à droite</option></select><button style={styles.button} disabled={busy} onClick={rotate}>Tourner le PDF</button></> : null}
        {tool === "delete" ? <>{choose("application/pdf,.pdf")}<input style={styles.input} value={pageNumbers} onChange={(e) => setPageNumbers(e.target.value)} placeholder="Pages à supprimer : 2,4" /><button style={styles.button} disabled={busy} onClick={removePages}>Supprimer les pages</button></> : null}
        {tool === "number" ? <><p className="muted">Ajoute une numérotation simple en bas au centre de chaque page. Le fichier est traité sur cet appareil.</p>{choose("application/pdf,.pdf")}<label style={{ display: "block", marginTop: 10 }}>Commencer à partir du numéro</label><input style={styles.input} type="number" min="1" max="999999" value={firstPageNumber} onChange={(e) => setFirstPageNumber(e.target.value)} /><button style={styles.button} disabled={busy} onClick={addPageNumbers}>Numéroter le PDF</button></> : null}
        {tool === "compress" ? <><p className="muted">Réduit le poids du PDF en optimisant les images et les ressources intégrées. Le texte et la structure du document sont conservés autant que possible ; le gain dépend du fichier d’origine.</p>{choose("application/pdf,.pdf")}<label style={{ display: "block", marginTop: 10 }}>Qualité du résultat</label><select style={styles.input} value={compressionQuality} onChange={(e) => setCompressionQuality(e.target.value)}><option value="0.45">Petite taille — qualité réduite</option><option value="0.65">Équilibrée — recommandée</option><option value="0.82">Meilleure qualité — fichier plus lourd</option></select><small style={{ display: "block", marginTop: 8, color: "var(--muted,#64748b)" }}>Limite : 25 Mo et 50 pages. Traitement sécurisé côté serveur. Connexion requise.</small><button style={styles.button} disabled={busy} onClick={optimize}>{busy ? "Compression…" : "Compresser le PDF"}</button></> : null}
        {tool === "image" ? <><p className="muted">Photographiez chaque page ou choisissez des images dans votre galerie. Vous pourrez vérifier l’ordre et retirer une photo avant de créer un seul PDF. Maximum 30 photos, 15 Mo par photo et 60 Mo au total.</p><label style={{ display: "block", fontWeight: 700, marginTop: 12 }}>Prendre une photo</label><input style={styles.input} type="file" accept="image/jpeg,image/png" capture="environment" onChange={(e) => { addScanImages(Array.from(e.target.files || [])); e.currentTarget.value = ""; }} /><label style={{ display: "block", fontWeight: 700, marginTop: 14 }}>Ajouter depuis la galerie</label><input style={styles.input} type="file" accept="image/jpeg,image/png" multiple onChange={(e) => { addScanImages(Array.from(e.target.files || [])); e.currentTarget.value = ""; }} /><small style={{ display: "block", marginTop: 10, color: "var(--muted,#64748b)" }}>{images.length} / 30 page(s) sélectionnée(s)</small>{images.map((file, index) => <div key={file.name + file.lastModified + index} style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 0", borderBottom: "1px solid var(--line,#e2e8f0)" }}><ScanThumbnail file={file} /><span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{index + 1}. {file.name}</span><button type="button" aria-label="Monter la page" disabled={index === 0} onClick={() => moveScanImage(index, -1)} style={{ padding: 8 }}>↑</button><button type="button" aria-label="Descendre la page" disabled={index === images.length - 1} onClick={() => moveScanImage(index, 1)} style={{ padding: 8 }}>↓</button><button type="button" aria-label="Retirer la photo" onClick={() => setImages(current => current.filter((_, i) => i !== index))} style={{ padding: 8, color: "#b42318" }}>Retirer</button></div>)}<button style={styles.button} disabled={busy || !images.length} onClick={imageToPdf}>Créer le PDF de {images.length} page(s)</button><small style={{ display: "block", marginTop: 10, color: "var(--muted,#64748b)" }}>Les photos restent sur votre appareil. Le scanner ne redresse pas automatiquement les bords du papier.</small></> : null}
        {tool === "ocr" ? <><p className="muted">Reconnaît le texte français et fournit un fichier Word avec du vrai texte modifiable ainsi qu’une copie texte simple. La reconnaissance peut prendre du temps. Le modèle français est téléchargé au premier usage.</p><input style={styles.input} type="file" accept="application/pdf,.pdf,image/jpeg,image/png,.jpg,.jpeg,.png" onChange={e => { setOcrFile(e.target.files?.[0] || null); setOcrProgress(0); setOcrStatus(""); }} /><small style={{ display: "block", marginTop: 8, color: "var(--muted,#64748b)" }}>Limite : 15 Mo et 10 pages PDF. Connexion requise ; le quota OCR est vérifié avant le traitement et débité après réussite (par page PDF ou par photo). Le document reste sur cet appareil. Le fichier Word contient du vrai texte modifiable, pas des photos des pages.</small>{busy && <div style={{ marginTop: 12 }}><div style={{ height: 8, background: "#e5e7eb", borderRadius: 8, overflow: "hidden" }}><div style={{ height: "100%", width: ocrProgress + "%", background: "#1769e8", transition: "width .2s" }} /></div><small style={{ display: "block", marginTop: 6 }}>{ocrStatus} {ocrProgress > 0 ? ocrProgress + "%" : ""}</small></div>}<button style={styles.button} disabled={busy || !ocrFile} onClick={recognizeText}>{busy ? "Reconnaissance en cours…" : "Extraire le texte"}</button></> : null}
        {tool === "pdf-word" ? <><p className="muted">Convertit votre PDF en document Word réellement modifiable. Les pages scannées sont détectées et passent par une reconnaissance OCR française. Le document est envoyé temporairement au service de conversion pour être traité ; évitez les fichiers contenant des informations très sensibles. Maximum 12 Mo.</p><input style={styles.input} type="file" accept=".pdf,application/pdf" onChange={e => { setConversionFile(e.target.files?.[0] || null); setWordOutput(null); setOcrStatus(""); }} /><div ref={turnstileContainerRef} style={{ marginTop: 12, minHeight: 66 }} />{turnstileError ? <small role="alert" style={{ display: "block", color: "#b42318", marginTop: 8 }}>{turnstileError}</small> : null}{ocrStatus ? <small style={{ display: "block", marginTop: 8, color: "var(--muted,#64748b)" }}>{ocrStatus}</small> : null}{wordOutput && wordOutputUrl ? <><a href={wordOutputUrl} download={wordOutput.name} style={{ display: "block", textAlign: "center", marginTop: 12, padding: 14, borderRadius: 12, background: "#e8f1ff", color: "#1456b8", fontWeight: 700, textDecoration: "none" }}>Ouvrir / télécharger le fichier Word</a><button type="button" style={styles.button} onClick={saveWordOutput}>Enregistrer ou partager sur iPhone</button></> : null}<button style={styles.button} disabled={busy || !conversionFile || !turnstileToken || !turnstileReady} onClick={pdfToWord}>{busy ? "Conversion en cours…" : "Convertir en Word"}</button></> : null}
        {tool === "word-pdf" ? <><p className="muted">Convertit le texte d’un document DOCX. Les images et la mise en page avancée ne sont pas conservées.</p><input style={styles.input} type="file" accept=".docx" onChange={e => setConversionFile(e.target.files?.[0] || null)} /><button style={styles.button} disabled={busy} onClick={wordToPdf}>Convertir en PDF</button></> : null}
        {tool === "excel-pdf" ? <><p className="muted">Convertit la première feuille Excel ou CSV en PDF paysage. Maximum 8 colonnes exportées.</p><input style={styles.input} type="file" accept=".xlsx,.xls,.csv" onChange={e => setConversionFile(e.target.files?.[0] || null)} /><button style={styles.button} disabled={busy} onClick={excelToPdf}>Convertir en PDF</button></> : null}
        {tool === "sign" ? <><p className="muted">La signature sera placée en bas de la première page. Signez uniquement un document que vous êtes autorisé à signer.</p>{choose("application/pdf,.pdf")}<canvas ref={canvasRef} width={640} height={220} style={{ width: "100%", height: 130, touchAction: "none", border: "1px dashed #94a3b8", borderRadius: 10, background: "#fff", marginTop: 10 }}
          onPointerDown={(e) => { const c = canvasRef.current!; const rect = c.getBoundingClientRect(); const ctx = c.getContext("2d")!; c.setPointerCapture(e.pointerId); drawing.current = true; ctx.beginPath(); ctx.moveTo((e.clientX-rect.left)*c.width/rect.width,(e.clientY-rect.top)*c.height/rect.height); }}
          onPointerMove={(e) => { if (!drawing.current) return; const c = canvasRef.current!; const rect = c.getBoundingClientRect(); const ctx = c.getContext("2d")!; ctx.strokeStyle="#17243a"; ctx.lineWidth=4; ctx.lineCap="round"; ctx.lineTo((e.clientX-rect.left)*c.width/rect.width,(e.clientY-rect.top)*c.height/rect.height); ctx.stroke(); setSignature(true); }}
          onPointerUp={() => { drawing.current = false; }} onPointerCancel={() => { drawing.current = false; }} />
          <button type="button" className="btn second" style={{ ...styles.input, marginTop: 8 }} onClick={() => { const c = canvasRef.current; c?.getContext("2d")?.clearRect(0,0,c.width,c.height); setSignature(false); }}>Effacer la signature</button><button style={styles.button} disabled={busy} onClick={signPdf}>Signer le PDF</button></> : null}
      </section>
    </>}
  </main>;
}