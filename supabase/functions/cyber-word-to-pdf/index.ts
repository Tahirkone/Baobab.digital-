// CYBER CLIENT DOCX -> PDF using Aspose.Words Cloud for faithful document rendering.
// Keeps the existing authenticated quota reservation/commit/release contract.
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
  const form = new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret });
  const response = await fetch("https://api.aspose.cloud/connect/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: form,
  });
  if (!response.ok) throw new Error("ASPOSE_AUTH_FAILED");
  const data = await response.json();
  if (typeof data.access_token !== "string") throw new Error("ASPOSE_AUTH_FAILED");
  return data.access_token;
}
Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  if (request.headers.get("Origin") !== allowedOrigin) return json({ error: "Origine non autorisée." }, 403);
  const token = (request.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const clientId = Deno.env.get("ASPOSE_CLIENT_ID");
  const clientSecret = Deno.env.get("ASPOSE_CLIENT_SECRET");
  if (!token || !url || !anon) return json({ error: "Connectez-vous à votre compte CYBER." }, 401);
  if (!clientId || !clientSecret) return json({ error: "Le moteur de conversion Word est temporairement indisponible." }, 503);
  const auth = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anon, Authorization: `Bearer ${token}` } }).catch(() => null);
  if (!auth?.ok) return json({ error: "Session expirée. Reconnectez-vous." }, 401);
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return json({ error: "Choisissez un fichier Word DOCX." }, 400);
  if (file.size < 100 || file.size > 15 * 1024 * 1024) return json({ error: "Le fichier Word doit faire moins de 15 Mo." }, 413);
  if (!file.name.toLowerCase().endsWith(".docx")) return json({ error: "Seuls les fichiers DOCX sont acceptés." }, 415);
  let reservationId: string | null = null;
  try {

    const accessToken = await getAsposeToken(clientId, clientSecret);
    const upload = new FormData();
    upload.set("Document", file, file.name);
    const converted = await fetch("https://api.aspose.cloud/v4.0/words/convert?format=pdf", {
      method: "PUT",
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/pdf" },
      body: upload,
    });
    if (!converted.ok) {
      if (converted.status === 401 || converted.status === 403) throw new Error("ASPOSE_AUTH_FAILED");
      throw new Error("CONVERSION_FAILED");
    }
    const result = await converted.arrayBuffer();
    const signature = new Uint8Array(result.slice(0, 5));
    if (result.byteLength < 100 || result.byteLength > 30 * 1024 * 1024 ||
        String.fromCharCode(...signature) !== "%PDF-") throw new Error("OUTPUT_INVALID");

    // Count the actual output pages before applying the free-plan 20-page limit.
    const { PDFDocument } = await import("npm:pdf-lib@1.17.1");
    const pageCount = (await PDFDocument.load(result)).getPageCount();
    const reserve = await fetch(`${url}/rest/v1/rpc/reserve_cyber_service_quota`, {
      method: "POST",
      headers: { apikey: anon, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_service_code: "word_to_pdf", p_units: pageCount, p_reference_id: crypto.randomUUID() }),
    });
    if (!reserve.ok) throw new Error("QUOTA_SERVICE_UNAVAILABLE");
    const raw = await reserve.json();
    const data = Array.isArray(raw) ? raw[0] : raw;
    if (!data?.allowed || typeof data.reservation_id !== "string") {
      const reasons: Record<string,string> = {
        authentication_required: "Connectez-vous à votre compte CYBER.",
        no_active_plan: "Aucune formule active n'est disponible.",
        not_included_in_plan: "La conversion Word vers PDF n'est pas incluse dans votre formule.",
        quota_exceeded: "Votre quota de conversion Word vers PDF est épuisé.",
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
    const safeName = file.name.replace(/\.docx$/i, "").replace(/[^a-z0-9_-]+/gi, "-") || "document";
    return new Response(result, { headers: { ...corsHeaders, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${safeName}-converti.pdf"` } });
  } catch (error) {
    if (reservationId) await fetch(`${url}/rest/v1/rpc/release_cyber_service_reservation`, {
      method: "POST", headers: { apikey: anon, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_reservation_id: reservationId }),
    }).catch(() => null);
    const code = error instanceof Error ? error.message : "UNKNOWN";
    const messages: Record<string,string> = {
      ASPOSE_AUTH_FAILED: "Le moteur de conversion Word n'a pas pu s'authentifier.",
      CONVERSION_FAILED: "La conversion Word vers PDF a échoué. Vérifiez le document puis réessayez.",
      OUTPUT_INVALID: "Le moteur a renvoyé un PDF invalide. Aucun quota ne doit être débité.",
      QUOTA_COMMIT_FAILED: "Impossible de confirmer la consommation du quota. Réessayez.",
    };
    return json({ error: messages[code] || "La conversion a échoué. Réessayez avec un autre document." }, 502);
  }
});
