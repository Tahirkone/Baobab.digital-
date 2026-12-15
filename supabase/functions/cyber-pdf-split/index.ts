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
  const messages: Record<string,string> = {
    authentication_required: "Connectez-vous à votre compte CYBER pour extraire des pages.",
    no_active_plan: "Aucune formule active n'est disponible pour votre compte.",
    not_included_in_plan: "L'extraction de pages n'est pas comprise dans votre formule actuelle.",
    quota_exceeded: "Votre quota d'extraction de pages est épuisé.",
    action_limit_reached: "Le nombre de pages dépasse la limite autorisée par action.",
    service_unavailable: "L'extraction de pages est temporairement indisponible.",
  };
  return messages[reason] || "Le contrôle de votre formule a échoué. Réessayez.";
}
function parseRange(raw: string, count: number): number[] {
  const match = raw.trim().match(/^(\d+)\s*(?:-\s*(\d+))?$/);
  if (!match) throw new Error("Indiquez une page ou une plage, par exemple 2-5.");
  const start = Number(match[1]), end = Number(match[2] || match[1]);
  if (start < 1 || end < start || end > count) throw new Error(`La plage doit être comprise entre 1 et ${count}.`);
  return Array.from({ length: end - start + 1 }, (_, index) => start - 1 + index);
}
Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  if (request.headers.get("Origin") !== allowedOrigin) return json({ error: "Origine non autorisée." }, 403);

  const authorization = request.headers.get("Authorization") || "";
  const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!accessToken || !supabaseUrl || !anonKey) return json({ error: "Connectez-vous à votre compte CYBER pour utiliser cette fonction." }, 401);

  const userCheck = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` },
  }).catch(() => null);
  if (!userCheck?.ok) return json({ error: "Votre session a expiré. Reconnectez-vous puis réessayez." }, 401);

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const range = form?.get("range");
  if (!(file instanceof File) || typeof range !== "string") return json({ error: "Envoyez un PDF et la plage de pages à extraire." }, 400);
  if (file.size < 8 || file.size > 25 * 1024 * 1024) return json({ error: "Taille maximale du PDF : 25 Mo." }, 413);
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) return json({ error: "Sélectionnez un fichier PDF." }, 415);

  let input: Uint8Array;
  let indexes: number[];
  try {
    input = new Uint8Array(await file.arrayBuffer());
    if (String.fromCharCode(...input.slice(0, 5)) !== "%PDF-") return json({ error: "Le fichier PDF est invalide." }, 400);
    const source = await PDFDocument.load(input, { ignoreEncryption: false, updateMetadata: false });
    if (source.getPageCount() > 200) return json({ error: "Maximum 200 pages dans le PDF source." }, 413);
    indexes = parseRange(range, source.getPageCount());
    if (indexes.length > 100) return json({ error: "Maximum 100 pages par extraction." }, 413);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Le PDF est endommagé ou protégé." }, 400);
  }

  let reservationId: string | null = null;
  try {
    const reserveResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/reserve_cyber_service_quota`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_service_code: "pdf_split", p_units: indexes.length, p_reference_id: crypto.randomUUID() }),
    });
    if (!reserveResponse.ok) return json({ error: "Le contrôle de votre formule est temporairement indisponible." }, 503);
    const reserveData = await reserveResponse.json();
    const reservation = Array.isArray(reserveData) ? reserveData[0] : reserveData;
    if (!reservation?.allowed || typeof reservation.reservation_id !== "string") {
      return json({ error: quotaMessage(String(reservation?.reason || "unknown")) }, 403);
    }
    reservationId = reservation.reservation_id;

    const source = await PDFDocument.load(input, { ignoreEncryption: false, updateMetadata: false });
    const output = await PDFDocument.create();
    const pages = await output.copyPages(source, indexes);
    pages.forEach((page) => output.addPage(page));
    const result = await output.save({ useObjectStreams: true });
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

    const outputBytes = new Uint8Array(result.byteLength);
    outputBytes.set(result);
    return new Response(outputBytes.buffer, { status: 200, headers: {
      ...corsHeaders,
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="cyber-extrait.pdf"',
    }});
  } catch {
    if (reservationId) {
      await fetch(`${supabaseUrl}/rest/v1/rpc/release_cyber_service_reservation`, {
        method: "POST",
        headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ p_reservation_id: reservationId }),
      }).catch(() => null);
    }
    return json({ error: "L'extraction a échoué. Votre quota a été libéré si le serveur a pu confirmer l'échec." }, 502);
  }
});
