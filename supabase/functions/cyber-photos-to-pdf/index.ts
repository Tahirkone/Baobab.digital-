import { PDFDocument } from "npm:pdf-lib@1.17.1";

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
  const files = form?.getAll("images") || [];
  if (!files.length || files.some((f) => !(f instanceof File))) return json({ error: "Ajoutez au moins une photo JPG ou PNG." }, 400);
  const images = files as File[];
  if (images.length > 30) return json({ error: "Maximum 30 photos par PDF." }, 413);
  if (images.some((f) => !["image/jpeg", "image/png"].includes(f.type) || f.size < 100 || f.size > 15 * 1024 * 1024)) return json({ error: "Chaque photo doit être JPG ou PNG et faire 15 Mo maximum." }, 400);
  const total = images.reduce((sum, f) => sum + f.size, 0);
  if (total > 60 * 1024 * 1024) return json({ error: "La taille totale ne doit pas dépasser 60 Mo." }, 413);

  let reservationId: string | null = null;
  try {
    const reserve = await fetch(`${url}/rest/v1/rpc/reserve_cyber_service_quota`, {
      method: "POST",
      headers: { apikey: anon, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_service_code: "photos_to_pdf", p_units: images.length, p_reference_id: crypto.randomUUID() }),
    });
    if (!reserve.ok) return json({ error: "Contrôle du quota temporairement indisponible." }, 503);
    const raw = await reserve.json();
    const data = Array.isArray(raw) ? raw[0] : raw;
    if (!data?.allowed || typeof data.reservation_id !== "string") {
      const reasons: Record<string,string> = {
        authentication_required: "Connectez-vous à votre compte CYBER.",
        no_active_plan: "Aucune formule active n'est disponible.",
        not_included_in_plan: "La création PDF depuis des photos n'est pas incluse dans votre formule.",
        quota_exceeded: "Votre quota de pages photo est épuisé.",
        action_limit_reached: "La limite de photos par action est atteinte.",
      };
      return json({ error: reasons[String(data?.reason)] || "Votre formule ne permet pas cette opération." }, 403);
    }
    reservationId = data.reservation_id;
    const pdf = await PDFDocument.create();
    for (const file of images) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const embedded = file.type === "image/png" ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
      const page = pdf.addPage([595.28, 841.89]);
      const scale = Math.min(555 / embedded.width, 801 / embedded.height);
      const width = embedded.width * scale;
      const height = embedded.height * scale;
      page.drawImage(embedded, { x: (595.28 - width) / 2, y: (841.89 - height) / 2, width, height });
    }
    const result = await pdf.save({ useObjectStreams: true });
    if (result.byteLength < 8 || result.byteLength > 80 * 1024 * 1024) throw new Error("PDF_OUTPUT_INVALID");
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
    return new Response(output.buffer, { headers: { ...corsHeaders, "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="photos-cyber.pdf"' } });
  } catch {
    if (reservationId) await fetch(`${url}/rest/v1/rpc/release_cyber_service_reservation`, {
      method: "POST", headers: { apikey: anon, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_reservation_id: reservationId }),
    }).catch(() => null);
    return json({ error: "La création du PDF a échoué. Votre réservation de quota sera libérée si le serveur confirme l'échec." }, 502);
  }
});
