import * as XLSX from "npm:xlsx@0.18.5";
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";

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
  if (!(file instanceof File)) return json({ error: "Choisissez un fichier Excel ou CSV." }, 400);
  if (file.size < 1 || file.size > 15 * 1024 * 1024) return json({ error: "Le fichier doit faire moins de 15 Mo." }, 413);
  const filename = file.name.toLowerCase();
  if (!/\.(xlsx|xls|csv)$/.test(filename)) return json({ error: "Formats acceptés : XLSX, XLS ou CSV." }, 415);

  let reservationId: string | null = null;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const workbook = XLSX.read(bytes, { type: "array", raw: false, cellDates: false });
    const firstSheet = workbook.SheetNames[0];
    if (!firstSheet) return json({ error: "Aucune feuille Excel trouvée." }, 422);
    const sheet = workbook.Sheets[firstSheet];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, defval: "" });
    if (!rows.length) return json({ error: "La feuille est vide." }, 422);
    if (rows.length > 1000) return json({ error: "Maximum 1 000 lignes par conversion." }, 413);
    const columnCount = Math.max(...rows.map(row => row.length));
    if (columnCount > 8) return json({ error: "Maximum 8 colonnes pour cette conversion PDF." }, 413);
    const cols = Math.max(1, columnCount);


    const pdf = await PDFDocument.create();
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const pageWidth = 841.89, pageHeight = 595.28, margin = 28;
    const tableWidth = pageWidth - margin * 2;
    const colWidth = tableWidth / cols;
    const fontSize = 7.5, pad = 4, lineHeight = 9;
    let page = pdf.addPage([pageWidth, pageHeight]);
    let y = pageHeight - margin;
    for (let ri = 0; ri < rows.length; ri++) {
      const cells = Array.from({ length: cols }, (_, ci) => String(rows[ri]?.[ci] ?? "").slice(0, 180));
      const wrapped = cells.map(value => {
        const words = value.split(/\s+/); const output: string[] = []; let current = "";
        for (const word of words) {
          const candidate = current ? current + " " + word : word;
          if (current && regular.widthOfTextAtSize(candidate, fontSize) > colWidth - pad * 2) { output.push(current); current = word; }
          else current = candidate;
        }
        if (current) output.push(current);
        return output.length ? output : [""];
      });
      const rowHeight = Math.max(18, ...wrapped.map(lines => lines.length * lineHeight + pad * 2));
      if (y - rowHeight < margin) { page = pdf.addPage([pageWidth, pageHeight]); y = pageHeight - margin; }
      let x = margin;
      for (let ci = 0; ci < cols; ci++) {
        page.drawRectangle({ x, y: y - rowHeight, width: colWidth, height: rowHeight, borderColor: rgb(0.72,0.75,0.79), borderWidth: 0.5, color: ri === 0 ? rgb(0.91,0.93,0.96) : rgb(1,1,1) });
        let textY = y - pad - fontSize;
        for (const line of wrapped[ci]) {
          page.drawText(line, { x: x + pad, y: textY, size: fontSize, font: ri === 0 ? bold : regular, maxWidth: colWidth - pad * 2 });
          textY -= lineHeight;
        }
        x += colWidth;
      }
      y -= rowHeight;
    }
    const result = await pdf.save({ useObjectStreams: true });
    if (result.byteLength < 8 || result.byteLength > 30 * 1024 * 1024 || pdf.getPageCount() > 100) throw new Error("PDF_OUTPUT_INVALID");

    // Apply the page limit to the generated PDF, not to the number of spreadsheets.
    const pageCount = pdf.getPageCount();
    const reserve = await fetch(`${url}/rest/v1/rpc/reserve_cyber_service_quota`, {
      method: "POST",
      headers: { apikey: anon, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_service_code: "excel_to_pdf", p_units: pageCount, p_reference_id: crypto.randomUUID() }),
    });
    if (!reserve.ok) throw new Error("QUOTA_SERVICE_UNAVAILABLE");
    const raw = await reserve.json();
    const data = Array.isArray(raw) ? raw[0] : raw;
    if (!data?.allowed || typeof data.reservation_id !== "string") {
      const reasons: Record<string,string> = {
        authentication_required: "Connectez-vous à votre compte CYBER.",
        no_active_plan: "Aucune formule active n'est disponible.",
        not_included_in_plan: "La conversion Excel vers PDF n'est pas incluse dans votre formule.",
        quota_exceeded: "Votre quota Excel vers PDF est épuisé.",
        action_limit_reached: "La formule gratuite est limitée à 20 pages par conversion. Abonnez-vous pour convertir des documents plus longs.",
      };
      return json({ error: reasons[String(data?.reason)] || "Votre formule ne permet pas cette opération." }, 403);
    }
    reservationId = data.reservation_id;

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
    const safeName = file.name.replace(/\.(xlsx?|csv)$/i, "").replace(/[^a-z0-9_-]+/gi, "-") || "tableur";
    return new Response(output.buffer, { headers: { ...corsHeaders, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${safeName}-converti.pdf"` } });
  } catch {
    if (reservationId) await fetch(`${url}/rest/v1/rpc/release_cyber_service_reservation`, {
      method: "POST", headers: { apikey: anon, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_reservation_id: reservationId }),
    }).catch(() => null);
    return json({ error: "La conversion a échoué. La réservation de quota sera libérée si le serveur confirme l'échec." }, 502);
  }
});
