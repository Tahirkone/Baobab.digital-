import { PDFDocument } from "npm:pdf-lib@1.17.1";

const originAllowed = "https://cyber-client-live.konetahir10.workers.dev";
const corsHeaders = {
  "Access-Control-Allow-Origin": originAllowed,
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
};
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

async function asposeToken(id: string, secret: string) {
  const body = new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: secret });
  const response = await fetch("https://api.aspose.cloud/connect/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body,
  });
  if (!response.ok) throw new Error("OCR_AUTH");
  const data = await response.json();
  if (typeof data.access_token !== "string") throw new Error("OCR_AUTH");
  return data.access_token as string;
}
function base64(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
async function recognize(endpoint: "RecognizePdf" | "RecognizeImage", bytes: Uint8Array, token: string) {
  const submitted = await fetch("https://api.aspose.cloud/v5.0/ocr/" + endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "text/plain" },
    body: JSON.stringify({
      image: base64(bytes),
      settings: { language: "French", makeSkewCorrect: true, makeContrastCorrection: true, resultType: "Text" },
    }),
  });
  if (!submitted.ok) throw new Error("OCR_SUBMIT");
  const taskId = (await submitted.text()).trim().replace(/^"|"$/g, "");
  if (!/^[0-9a-f-]{20,}$/i.test(taskId)) throw new Error("OCR_SUBMIT");
  const deadline = Date.now() + 50_000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1800));
    const response = await fetch(`https://api.aspose.cloud/v5.0/ocr/${endpoint}?id=${encodeURIComponent(taskId)}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    });
    if (!response.ok) throw new Error("OCR_FETCH");
    const result = await response.json();
    if (result.taskStatus === "Completed") {
      const texts = Array.isArray(result.results)
        ? result.results.filter((item: { type?: string; data?: string }) => item.type === "Text" && typeof item.data === "string")
        : [];
      const decoded = texts.map((item: { data: string }) => {\n        const binary = atob(item.data);\n        const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));\n        return new TextDecoder("utf-8").decode(bytes);\n      });
      const text = decoded.join("\n\n").trim();
      if (!text) throw new Error("OCR_EMPTY");
      return text;
    }
    if (result.taskStatus === "Error" || result.taskStatus === "NotExist") throw new Error("OCR_FAILED");
  }
  throw new Error("OCR_TIMEOUT");
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  if (request.headers.get("Origin") !== originAllowed) return json({ error: "Origine non autorisée." }, 403);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const clientId = Deno.env.get("ASPOSE_CLIENT_ID");
  const clientSecret = Deno.env.get("ASPOSE_CLIENT_SECRET");
  if (!supabaseUrl || !anonKey || !clientId || !clientSecret) return json({ error: "Configuration serveur incomplète." }, 503);

  const bearer = request.headers.get("Authorization") || "";
  const userToken = bearer.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!userToken) return json({ error: "Connectez-vous à votre compte CYBER." }, 401);
  const userResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${userToken}` },
  }).catch(() => null);
  if (!userResponse?.ok) return json({ error: "Votre session a expiré. Reconnectez-vous." }, 401);

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size < 8 || file.size > 15 * 1024 * 1024) {
    return json({ error: "Fichier invalide ou supérieur à 15 Mo." }, 400);
  }
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  const isImage = ["image/jpeg", "image/png"].includes(file.type) || /\.(jpe?g|png)$/i.test(file.name);
  if (!isPdf && !isImage) return json({ error: "Formats acceptés : PDF, JPG et PNG." }, 415);
  const bytes = new Uint8Array(await file.arrayBuffer());
  let units = 1;
  if (isPdf) {
    if (String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") return json({ error: "PDF invalide." }, 400);
    try {
      const pdf = await PDFDocument.load(bytes, { ignoreEncryption: false });
      units = pdf.getPageCount();
      if (units < 1 || units > 10) return json({ error: "Maximum 10 pages par traitement OCR." }, 400);
    } catch { return json({ error: "Le PDF ne peut pas être lu." }, 400); }
  }

  let reservationId: string | null = null;
  try {
    const reserve = await fetch(`${supabaseUrl}/rest/v1/rpc/reserve_cyber_service_quota`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: `Bearer ${userToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_service_code: "pdf_ocr", p_units: units, p_reference_id: crypto.randomUUID() }),
    });
    if (!reserve.ok) throw new Error("QUOTA_UNAVAILABLE");
    const raw = await reserve.json();
    const row = Array.isArray(raw) ? raw[0] : raw;
    if (!row?.allowed || typeof row.reservation_id !== "string") {
      const reason = typeof row?.reason === "string" ? row.reason : "unknown";
      throw new Error("QUOTA_" + reason.toUpperCase());
    }
    reservationId = row.reservation_id;
    const token = await asposeToken(clientId, clientSecret);
    const text = await recognize(isPdf ? "RecognizePdf" : "RecognizeImage", bytes, token);
    const commit = await fetch(`${supabaseUrl}/rest/v1/rpc/commit_cyber_service_reservation`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: `Bearer ${userToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_reservation_id: reservationId }),
    });
    if (!commit.ok) throw new Error("QUOTA_COMMIT");
    const status = await commit.json();
    if (status !== "committed" && status !== "already_committed") throw new Error("QUOTA_COMMIT");
    reservationId = null;
    return json({ text });
  } catch (error) {
    if (reservationId) {
      await fetch(`${supabaseUrl}/rest/v1/rpc/release_cyber_service_reservation`, {
        method: "POST",
        headers: { apikey: anonKey, Authorization: `Bearer ${userToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ p_reservation_id: reservationId }),
      }).catch(() => null);
    }
    const code = error instanceof Error ? error.message : "UNKNOWN";
    const messages: Record<string, string> = {
      QUOTA_UNAVAILABLE: "Le contrôle de votre quota est indisponible.",
      QUOTA_EXCEEDED: "Votre quota OCR est épuisé.",
      QUOTA_NOT_INCLUDED_IN_PLAN: "L'OCR n'est pas compris dans votre formule.",
      QUOTA_ACTION_LIMIT_REACHED: "Ce document dépasse la limite autorisée.",
      QUOTA_AUTHENTICATION_REQUIRED: "Connectez-vous à votre compte CYBER.",
      QUOTA_NO_ACTIVE_PLAN: "Aucune formule active n'est disponible.",
      QUOTA_COMMIT: "Impossible de confirmer votre quota. Aucun résultat n'est délivré.",
      OCR_AUTH: "Le service OCR ne peut pas s'authentifier.",
      OCR_SUBMIT: "La reconnaissance n'a pas pu démarrer.",
      OCR_FETCH: "Impossible de récupérer le résultat OCR.",
      OCR_EMPTY: "Aucun texte n'a été reconnu.",
      OCR_FAILED: "La reconnaissance du document a échoué.",
      OCR_TIMEOUT: "La reconnaissance prend trop de temps. Réessayez.",
    };
    return json({ error: messages[code] || "La reconnaissance OCR a échoué. Réessayez." }, 502);
  }
});
