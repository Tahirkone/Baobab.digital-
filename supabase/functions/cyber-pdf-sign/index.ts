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
function quotaMessage(reason: string) {
  const messages: Record<string, string> = {
    authentication_required: "Connectez-vous à votre compte CYBER pour signer un PDF.",
    no_active_plan: "Aucune formule active n'est disponible pour votre compte.",
    not_included_in_plan: "La signature PDF n'est pas comprise dans votre formule actuelle.",
    quota_exceeded: "Votre quota de signatures PDF est épuisé.",
    action_limit_reached: "La limite de signatures autorisée est atteinte.",
    service_unavailable: "La signature PDF est temporairement indisponible.",
  };
  return messages[reason] || "Le contrôle de votre formule a échoué. Réessayez.";
}
Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  if (request.headers.get("Origin") !== allowedOrigin) return json({ error: "Origine non autorisée." }, 403);

  const accessToken = (request.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!accessToken || !supabaseUrl || !anonKey) return json({ error: "Connectez-vous à votre compte CYBER pour signer un PDF." }, 401);
  const userCheck = await fetch(`${supabaseUrl}/auth/v1/user`, { headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` } }).catch(() => null);
  if (!userCheck?.ok) return json({ error: "Votre session a expiré. Reconnectez-vous puis réessayez." }, 401);

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const signature = form?.get("signature");
  if (!(file instanceof File) || !(signature instanceof File)) return json({ error: "Envoyez le PDF et l'image de votre signature." }, 400);
  if (file.size < 8 || file.size > 25 * 1024 * 1024) return json({ error: "Taille maximale du PDF : 25 Mo." }, 413);
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) return json({ error: "Sélectionnez un fichier PDF." }, 415);
  if (signature.type !== "image/png" || signature.size < 100 || signature.size > 2 * 1024 * 1024) return json({ error: "Image de signature invalide." }, 400);

  let input: Uint8Array;
  try {
    input = new Uint8Array(await file.arrayBuffer());
    if (String.fromCharCode(...input.slice(0, 5)) !== "%PDF-") return json({ error: "Le fichier PDF est invalide." }, 400);
    const check = await PDFDocument.load(input, { ignoreEncryption: false, updateMetadata: false });
    if (check.getPageCount() < 1 || check.getPageCount() > 200) return json({ error: "Le PDF doit contenir entre 1 et 200 pages." }, 413);
  } catch {
    return json({ error: "Le PDF est endommagé ou protégé." }, 400);
  }

  let reservationId: string | null = null;
  try {
    const reserveResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/reserve_cyber_service_quota`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_service_code: "pdf_sign", p_units: 1, p_reference_id: crypto.randomUUID() }),
    });
    if (!reserveResponse.ok) return json({ error: "Le contrôle de votre formule est temporairement indisponible." }, 503);
    const reserveData = await reserveResponse.json();
    const reservation = Array.isArray(reserveData) ? reserveData[0] : reserveData;
    if (!reservation?.allowed || typeof reservation.reservation_id !== "string") return json({ error: quotaMessage(String(reservation?.reason || "unknown")) }, 403);
    reservationId = reservation.reservation_id;

    const source = await PDFDocument.load(input, { ignoreEncryption: false, updateMetadata: false });
    const pngBytes = new Uint8Array(await signature.arrayBuffer());
    const png = await source.embedPng(pngBytes);
    const page = source.getPages()[0];
    const width = Math.min(180, page.getWidth() * 0.35);
    const height = width * png.height / png.width;
    page.drawImage(png, { x: 42, y: 38, width, height });
    const result = await source.save({ useObjectStreams: true });
    if (result.byteLength < 8 || result.byteLength > 30 * 1024 * 1024) throw new Error("OUTPUT_INVALID");

    const commitResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/commit_cyber_service_reservation`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_reservation_id: reservationId }),
    });
    if (!commitResponse.ok) throw new Error("QUOTA_COMMIT_FAILED");
    const committed = await commitResponse.json();
    if (committed !== "committed" && committed !== "already_committed") throw new Error("QUOTA_COMMIT_FAILED");
    reservationId = null;

    const output = new Uint8Array(result.byteLength);
    output.set(result);
    return new Response(output.buffer, { status: 200, headers: { ...corsHeaders, "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="cyber-pdf-signe.pdf"' } });
  } catch {
    if (reservationId) await fetch(`${supabaseUrl}/rest/v1/rpc/release_cyber_service_reservation`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_reservation_id: reservationId }),
    }).catch(() => null);
    return json({ error: "La signature a échoué. Votre quota a été libéré si le serveur a pu confirmer l'échec." }, 502);
  }
});
