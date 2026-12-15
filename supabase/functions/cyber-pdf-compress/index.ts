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
async function getAsposeToken(clientId: string, clientSecret: string): Promise<string> {
  const body = new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret });
  const response = await fetch("https://api.aspose.cloud/connect/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body,
  });
  if (!response.ok) throw new Error("AUTH_FAILED");
  const data = await response.json();
  if (typeof data.access_token !== "string") throw new Error("AUTH_FAILED");
  return data.access_token;
}
function quotaMessage(reason: string) {
  const messages: Record<string, string> = {
    authentication_required: "Connectez-vous à votre compte CYBER pour compresser un PDF.",
    no_active_plan: "Aucune formule active n'est disponible pour votre compte.",
    not_included_in_plan: "La compression PDF n'est pas comprise dans votre formule actuelle.",
    quota_exceeded: "Votre quota de compression PDF est épuisé.",
    action_limit_reached: "Ce PDF dépasse la limite de pages autorisée par action.",
    service_unavailable: "Le contrôle de votre formule est temporairement indisponible.",
  };
  return messages[reason] || "Le contrôle de votre formule a échoué. Réessayez.";
}
Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  if (request.headers.get("Origin") !== allowedOrigin) return json({ error: "Origine non autorisée." }, 403);

  const authorization = request.headers.get("Authorization") || "";
  const accessToken = authorization.match(/^Bearer\\s+(.+)$/i)?.[1];
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const clientId = Deno.env.get("ASPOSE_CLIENT_ID");
  const clientSecret = Deno.env.get("ASPOSE_CLIENT_SECRET");
  if (!accessToken || !supabaseUrl || !anonKey) return json({ error: "Connectez-vous à votre compte CYBER pour utiliser la compression." }, 401);
  if (!clientId || !clientSecret) return json({ error: "Le service de compression est temporairement indisponible." }, 503);

  const userCheck = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` },
  }).catch(() => null);
  if (!userCheck?.ok) return json({ error: "Votre session a expiré. Reconnectez-vous puis réessayez." }, 401);

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const qualityRaw = form?.get("quality");
  const quality = Number(qualityRaw);
  if (!(file instanceof File)) return json({ error: "Sélectionnez un fichier PDF." }, 400);
  if (file.size < 8 || file.size > 25 * 1024 * 1024) return json({ error: "Taille maximale du PDF : 25 Mo." }, 413);
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) return json({ error: "Sélectionnez un fichier PDF." }, 415);
  if (![45, 65, 82].includes(quality)) return json({ error: "Choisissez un niveau de compression valide." }, 400);

  let input: Uint8Array;
  let pageCount = 0;
  try {
    input = new Uint8Array(await file.arrayBuffer());
    if (new TextDecoder().decode(input.slice(0, 5)) !== "%PDF-") return json({ error: "Le fichier PDF est invalide." }, 400);
    const source = await PDFDocument.load(input, { ignoreEncryption: false, updateMetadata: false });
    pageCount = source.getPageCount();
    if (pageCount < 1 || pageCount > 50) return json({ error: "Maximum 50 pages pour cette compression." }, 413);
  } catch {
    return json({ error: "Le PDF est endommagé, protégé ou illisible." }, 400);
  }

  let reservationId: string | null = null;
  let accessTokenAspose = "";
  let temporaryPath = "";
  let storageUrl = "";
  try {
    const reserveResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/reserve_cyber_service_quota`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_service_code: "pdf_optimize", p_units: pageCount, p_reference_id: crypto.randomUUID() }),
    });
    if (!reserveResponse.ok) return json({ error: "Le contrôle de votre formule est temporairement indisponible." }, 503);
    const reserveData = await reserveResponse.json();
    const reservation = Array.isArray(reserveData) ? reserveData[0] : reserveData;
    if (!reservation?.allowed || typeof reservation.reservation_id !== "string") return json({ error: quotaMessage(String(reservation?.reason || "unknown")) }, 403);
    reservationId = reservation.reservation_id;

    accessTokenAspose = await getAsposeToken(clientId, clientSecret);
    temporaryPath = `cyber-temp/${crypto.randomUUID()}.pdf`;
    const encodedPath = temporaryPath.split("/").map(encodeURIComponent).join("/");
    storageUrl = `https://api.aspose.cloud/v3.0/pdf/storage/file/${encodedPath}`;
    const uploadForm = new FormData();
    uploadForm.set("file", new Blob([input.slice().buffer as ArrayBuffer], { type: "application/pdf" }), "source.pdf");
    const uploadUrl = new URL(storageUrl);
    uploadUrl.searchParams.set("storageName", "CYBER_STORAGE");
    const upload = await fetch(uploadUrl, { method: "PUT", headers: { Authorization: `Bearer ${accessTokenAspose}` }, body: uploadForm });
    if (!upload.ok) throw new Error("UPLOAD_FAILED");

    const optimizeUrl = new URL(`https://api.aspose.cloud/v3.0/pdf/${encodedPath}/optimize`);
    optimizeUrl.searchParams.set("storage", "CYBER_STORAGE");
    const optimized = await fetch(optimizeUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessTokenAspose}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        CompressImages: true,
        ImageQuality: quality,
        LinkDuplcateStreams: true,
        AllowReusePageContent: true,
      }),
    });
    if (!optimized.ok) throw new Error("OPTIMIZE_FAILED");

    const downloadUrl = new URL(storageUrl);
    downloadUrl.searchParams.set("storageName", "CYBER_STORAGE");
    const downloaded = await fetch(downloadUrl, { headers: { Authorization: `Bearer ${accessTokenAspose}` } });
    if (!downloaded.ok) throw new Error("DOWNLOAD_FAILED");
    const output = new Uint8Array(await downloaded.arrayBuffer());
    if (output.byteLength < 8 || output.byteLength > 30 * 1024 * 1024 || new TextDecoder().decode(output.slice(0, 5)) !== "%PDF-") {
      throw new Error("OUTPUT_INVALID");
    }

    const commitResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/commit_cyber_service_reservation`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_reservation_id: reservationId }),
    });
    if (!commitResponse.ok) throw new Error("QUOTA_COMMIT_FAILED");
    const committed = await commitResponse.json();
    if (committed !== "committed" && committed !== "already_committed") throw new Error("QUOTA_COMMIT_FAILED");
    reservationId = null;

    const result = new Uint8Array(output.byteLength);
    result.set(output);
    return new Response(result.buffer, { status: 200, headers: {
      ...corsHeaders, "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="cyber-pdf-compresse.pdf"',
    }});
  } catch (error) {
    if (reservationId) await fetch(`${supabaseUrl}/rest/v1/rpc/release_cyber_service_reservation`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_reservation_id: reservationId }),
    }).catch(() => null);
    const code = error instanceof Error ? error.message : "UNKNOWN";
    const messages: Record<string, string> = {
      AUTH_FAILED: "Le service de compression n'a pas pu s'authentifier.",
      UPLOAD_FAILED: "Impossible de préparer temporairement le PDF.",
      OPTIMIZE_FAILED: "Le service n'a pas pu optimiser ce PDF.",
      DOWNLOAD_FAILED: "Impossible de récupérer le PDF compressé.",
      OUTPUT_INVALID: "Le fichier compressé reçu est invalide.",
      QUOTA_COMMIT_FAILED: "Impossible de confirmer la consommation du quota. Le fichier ne sera pas livré.",
    };
    return json({ error: messages[code] || "La compression a échoué. Réessayez." }, 502);
  } finally {
    if (storageUrl && accessTokenAspose) {
      const cleanupUrl = new URL(storageUrl);
      cleanupUrl.searchParams.set("storageName", "CYBER_STORAGE");
      await fetch(cleanupUrl, { method: "DELETE", headers: { Authorization: `Bearer ${accessTokenAspose}` } }).catch(() => null);
    }
  }
});
