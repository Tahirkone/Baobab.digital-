import mammoth from "npm:mammoth@1.9.0";
import { PDFDocument, StandardFonts } from "npm:pdf-lib@1.17.1";

const allowedOrigin = "https://cyber-client-live.konetahir10.workers.dev";
const corsHeaders = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
};
function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  if (request.headers.get("Origin") !== allowedOrigin) return json({ error: "Origine non autorisée." }, 403);
  const token = (request.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (!token || !url || !anon) return json({ error: "Connectez-vous à votre compte CYBER." }, 401);
  const auth = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anon, Authorization: `Bearer ${token}` } }).catch(() => null);
  if (!auth?.ok) return json({ error: "Session expirée. Reconnectez-vous." }, 401);
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return json({ error: "Choisissez un fichier Word DOCX." }, 400);
  if (file.size < 100 || file.size > 15 * 1024 * 1024) return json({ error: "Le fichier Word doit faire moins de 15 Mo." }, 413);
  if (!file.name.toLowerCase().endsWith(".docx")) return json({ error: "Seuls les fichiers DOCX sont acceptés." }, 415);

  let reservationId: string | null = null;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const extracted = await mammoth.extractRawText({ arrayBuffer: bytes.buffer as ArrayBuffer });
    const text = String(extracted.value || "").replace(/\r/g, "").trim();
    if (!text) return json({ error: "Aucun texte lisible trouvé dans ce document Word." }, 422);
    const lines = text.split("\n");
    const estimatedPages = Math.max(1, Math.ceil(lines.reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 90)), 0) / 45));
    if (estimatedPages > 100) return json({ error: "Le document dépasse la limite de 100 pages." }, 413);

    const reserve = await fetch(`${url}/rest/v1/rpc/reserve_cyber_service_quota`, {
      method: "POST",
      headers: { apikey: anon, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_service_code: "word_to_pdf", p_units: 1, p_reference_id: crypto.randomUUID() }),
    });
    if (!reserve.ok) return json({ error: "Contrôle du quota temporairement indisponible." }, 503);
    const raw = await reserve.json();
    const data = Array.isArray(raw) ? raw[0] : raw;
    if (!data?.allowed || typeof data.reservation_id !== "string") {
      const reasons: Record<string,string> = {
        authentication_required: "Connectez-vous à votre compte CYBER.",
        no_active_plan: "Aucune formule active n'est disponible.",
        not_included_in_plan: "La conversion Word vers PDF n'est pas incluse dans votre formule.",
        quota_exceeded: "Votre quota de conversion Word vers PDF est épuisé.",
        action_limit_reached: "La limite de pages par conversion est atteinte.",
      };
      return json({ error: reasons[String(data?.reason)] || "Votre formule ne permet pas cette opération." }, 403);
    }
    reservationId = data.reservation_id;

    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const pageWidth = 595.28, pageHeight = 841.89, margin = 42;
    let page = pdf.addPage([pageWidth, pageHeight]);
    let y = pageHeight - margin;
    const fontSize = 10, lineHeight = 14, maxWidth = pageWidth - margin * 2;
    const wrap = (line: string) => {
      const words = line.split(/\s+/);
      const out: string[] = [];
      let current = "";
      for (const word of words) {
        const candidate = current ? current + " " + word : word;
        if (current && font.widthOfTextAtSize(candidate, fontSize) > maxWidth) {
          out.push(current); current = word;
        } else current = candidate;
      }
      if (current) out.push(current);
      return out.length ? out : [""];
    };
    for (const rawLine of lines) {
      const parts = wrap(rawLine);
      for (const part of parts) {
        if (y < margin) { page = pdf.addPage([pageWidth, pageHeight]); y = pageHeight - margin; }
        page.drawText(part, { x: margin, y, size: fontSize, font, maxWidth });
        y -= lineHeight;
      }
    }
    const result = await pdf.save({ useObjectStreams: true });
    if (result.byteLength < 8 || result.byteLength > 30 * 1024 * 1024) throw new Error("PDF_OUTPUT_INVALID");
    const actualPages = pdf.getPageCount();
    if (actualPages > estimatedPages) throw new Error("PAGE_ESTIMATE_MISMATCH");
    const commit = await fetch(`${url}/rest/v1/rpc/commit_cyber_service_reservation`, {
      method: "POST",
      headers: { apikey: anon, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_reservation_id: reservationId }),
    });
    if (!commit.ok) throw new Error("QUOTA_COMMIT_FAILED");
    const committed = await commit.json();
    if (committed !== "committed" && committed !== "already_committed") throw new Error("QUOTA_COMMIT_FAILED");
    reservationId = null;
    const output = new Uint8Array(result.byteLength); output.set(result);
    const safeName = file.name.replace(/\.docx$/i, "").replace(/[^a-z0-9_-]+/gi, "-") || "document";
    return new Response(output.buffer, { headers: { ...corsHeaders, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${safeName}-converti.pdf"` } });
  } catch {
    if (reservationId) await fetch(`${url}/rest/v1/rpc/release_cyber_service_reservation`, {
      method: "POST", headers: { apikey: anon, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_reservation_id: reservationId }),
    }).catch(() => null);
    return json({ error: "La conversion a échoué. Votre réservation de quota sera libérée si le serveur confirme l'échec." }, 502);
  }
});
