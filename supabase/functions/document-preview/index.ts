// Aperçu filigrané (2 premières pages, « NON PAYÉ ») d'un document terminé avant paiement. PDF uniquement.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { PDFDocument, StandardFonts, rgb, degrees } from "https://esm.sh/pdf-lib@1.17.1";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY")!, service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const userClient = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "Connexion requise." }, 401);

  const body = await req.json().catch(() => ({}));
  // La lecture passe par le compte du client : les règles de sécurité garantissent qu'il ne voit que ses propres fichiers.
  const { data: f } = await userClient.from("order_files").select("id,file_name,storage_path,kind").eq("id", body.file_id ?? "").maybeSingle();
  if (!f || f.kind !== "deliverable") return json({ error: "Document introuvable." }, 404);
  if (!/\.pdf$/i.test(f.file_name ?? f.storage_path)) return json({ error: "L'aperçu n'est disponible que pour les documents PDF." }, 415);

  const admin = createClient(url, service);
  const { data: blob, error } = await admin.storage.from("order-files").download(f.storage_path);
  if (error || !blob) return json({ error: "Fichier introuvable." }, 404);
  if (blob.size > 12 * 1024 * 1024) return json({ error: "Document trop volumineux pour l'aperçu." }, 413);

  try {
    const src = await PDFDocument.load(await blob.arrayBuffer(), { ignoreEncryption: true });
    const out = await PDFDocument.create();
    const n = Math.min(2, src.getPageCount());
    const pages = await out.copyPages(src, [...Array(n).keys()]);
    const font = await out.embedFont(StandardFonts.HelveticaBold);
    for (const p of pages) {
      out.addPage(p);
      const { width, height } = p.getSize();
      const size = Math.min(width, height) / 6, label = "NON PAYÉ";
      const w = font.widthOfTextAtSize(label, size), h = size * 0.7, a = Math.PI / 4;
      p.drawText(label, { x: width / 2 - (w / 2) * Math.cos(a) + (h / 2) * Math.sin(a), y: height / 2 - (w / 2) * Math.sin(a) - (h / 2) * Math.cos(a), size, font, color: rgb(0.85, 0.1, 0.1), opacity: 0.28, rotate: degrees(45) });
      p.drawText("Aperçu : payez la commande pour obtenir le document complet.", { x: 40, y: 24, size: 10, font, color: rgb(0.1, 0.2, 0.5) });
    }
    const pdfBytes = await out.save();
    const pdfBuffer = pdfBytes.buffer.slice(pdfBytes.byteOffset, pdfBytes.byteOffset + pdfBytes.byteLength) as ArrayBuffer;
    return new Response(pdfBuffer, { headers: { ...cors, "Content-Type": "application/pdf" } });
  } catch {
    return json({ error: "Impossible de préparer l'aperçu de ce document." }, 422);
  }
});
