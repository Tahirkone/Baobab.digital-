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
    authentication_required: "Connectez-vous à votre compte CYBER pour fusionner des PDF.",
    no_active_plan: "Aucune formule active n'est disponible pour votre compte.",
    not_included_in_plan: "La fusion de PDF n'est pas comprise dans votre formule actuelle.",
    quota_exceeded: "Votre quota de fusion de PDF est épuisé.",
    action_limit_reached: "Vous avez sélectionné trop de fichiers pour une seule fusion.",
    service_unavailable: "La fusion de PDF est temporairement indisponible.",
  };
  return messages[reason] || "Le contrôle de votre formule a échoué. Réessayez.";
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

  const declaredLength = Number(request.headers.get("content-length") || 0);
  const maxRequestBytes = 21 * 1024 * 1024;
  if (Number.isFinite(declaredLength) && declaredLength > maxRequestBytes) return json({ error: "Taille totale maximale : 20 Mo." }, 413);
  const form = await request.formData().catch(() => null);
  const entries = form?.getAll("files") || [];
  if (entries.length < 2 || entries.length > 10 || entries.some((entry) => !(entry instanceof File))) {
    return json({ error: "Sélectionnez entre 2 et 10 fichiers PDF." }, 400);
  }
  const files = entries as File[];
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (totalBytes > 20 * 1024 * 1024 || files.some((file) => file.size < 8 || file.size > 12 * 1024 * 1024)) {
    return json({ error: "Taille totale maximale : 20 Mo ; chaque PDF doit faire 12 Mo maximum." }, 413);
  }

  const inputs: Uint8Array[] = [];
  let totalPages = 0;
  try {
    for (const file of files) {
      if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) return json({ error: "Tous les fichiers doivent être au format PDF." }, 415);
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") return json({ error: "Un des fichiers PDF est invalide." }, 400);
      const source = await PDFDocument.load(bytes, { ignoreEncryption: false, updateMetadata: false });
      totalPages += source.getPageCount();
      if (totalPages > 100) return json({ error: "Maximum 100 pages au total pour une fusion." }, 413);
      inputs.push(bytes);
    }
  } catch {
    return json({ error: "Un PDF est endommagé, protégé ou impossible à lire." }, 400);
  }

  let reservationId: string | null = null;
  try {
    const reserveResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/reserve_cyber_service_quota`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_service_code: "pdf_merge", p_units: files.length, p_reference_id: crypto.randomUUID() }),
    });
    if (!reserveResponse.ok) return json({ error: "Le contrôle de votre formule est temporairement indisponible." }, 503);
    const reserveData = await reserveResponse.json();
    const reservation = Array.isArray(reserveData) ? reserveData[0] : reserveData;
    if (!reservation?.allowed || typeof reservation.reservation_id !== "string") {
      return json({ error: quotaMessage(String(reservation?.reason || "unknown")) }, 403);
    }
    reservationId = reservation.reservation_id;

    const output = await PDFDocument.create();
    for (const bytes of inputs) {
      const source = await PDFDocument.load(bytes, { ignoreEncryption: false, updateMetadata: false });
      const copied = await output.copyPages(source, source.getPageIndices());
      copied.forEach((page) => output.addPage(page));
    }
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

    const responseBytes = new Uint8Array(result.byteLength);
    responseBytes.set(result);
    return new Response(responseBytes.buffer, { status: 200, headers: {
      ...corsHeaders,
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="cyber-fusion.pdf"',
    }});
  } catch {
    if (reservationId) {
      await fetch(`${supabaseUrl}/rest/v1/rpc/release_cyber_service_reservation`, {
        method: "POST",
        headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ p_reservation_id: reservationId }),
      }).catch(() => null);
    }
    return json({ error: "La fusion a échoué. Votre quota a été libéré si le serveur a pu confirmer l'échec." }, 502);
  }
});
