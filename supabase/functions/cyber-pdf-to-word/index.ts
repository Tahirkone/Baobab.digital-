import { PDFDocument } from "npm:pdf-lib@1.17.1";

// CYBER CLIENT PDF -> editable DOCX through Aspose Cloud.
// Public endpoint is protected by Cloudflare Turnstile; the CLIENT flow does not require a user account.
// Never log uploaded documents, credentials, tokens, or OCR results.

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://cyber-client-live.konetahir10.workers.dev",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type, x-turnstile-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Expose-Headers": "Retry-After",
  "Vary": "Origin",
  "Cache-Control": "no-store",
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function getAsposeToken(clientId: string, clientSecret: string): Promise<string> {
  const form = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: clientId,
    client_secret: clientSecret,
  });
  const response = await fetch("https://api.aspose.cloud/connect/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: form,
  });
  if (!response.ok) throw new Error("AUTH_FAILED");
  const data = await response.json();
  if (typeof data.access_token !== "string") throw new Error("AUTH_FAILED");
  return data.access_token;
}

async function verifyTurnstile(secret: string, token: string, ip: string | null): Promise<boolean> {
  const body = new FormData();
  body.set("secret", secret);
  body.set("response", token);
  if (ip) body.set("remoteip", ip);
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body,
  });
  if (!response.ok) return false;
  const result = await response.json();
  return result.success === true &&
    result.hostname === "cyber-client-live.konetahir10.workers.dev" &&
    result.action === "pdf_to_word";
}

async function consumeConversionQuota(ip: string): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const secretKeysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
  const legacyServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  let serviceKey = legacyServiceKey || "";
  if (secretKeysRaw) {
    try {
      const secretKeys = JSON.parse(secretKeysRaw);
      if (typeof secretKeys.default === "string") serviceKey = secretKeys.default;
    } catch {
      throw new Error("RATE_LIMIT_CONFIG");
    }
  }
  if (!supabaseUrl || !serviceKey) throw new Error("RATE_LIMIT_CONFIG");

  // HMAC the IP so the database never stores a raw address.
  const hmacKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(Deno.env.get("TURNSTILE_SECRET_KEY") || ""),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", hmacKey, new TextEncoder().encode(ip));
  const ipHash = Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");

  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/consume_cyber_pdf_conversion_quota`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ p_ip_hash: ipHash }),
  });
  if (!response.ok) throw new Error("RATE_LIMIT_UNAVAILABLE");
  const result = await response.json();
  const row = Array.isArray(result) ? result[0] : result;
  if (typeof row?.allowed !== "boolean") throw new Error("RATE_LIMIT_UNAVAILABLE");
  return {
    allowed: row.allowed,
    retryAfterSeconds: Number.isFinite(row.retry_after_seconds)
      ? Math.max(1, Number(row.retry_after_seconds))
      : 3600,
  };
}

async function recognizeScannedPdf(bytes: Uint8Array, token: string): Promise<Uint8Array> {
  // OCR Cloud returns a task ID; its result is retained by Aspose for up to 24 hours.
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  const base64 = btoa(binary);
  const submitted = await fetch("https://api.aspose.cloud/v5.0/ocr/RecognizePdf", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "text/plain",
    },
    body: JSON.stringify({
      image: base64,
      settings: {
        language: "French",
        makeSkewCorrect: true,
        makeContrastCorrection: true,
        resultType: "Pdf",
      },
    }),
  });
  if (!submitted.ok) throw new Error("OCR_SUBMIT_FAILED");
  const taskId = (await submitted.text()).trim().replace(/^"|"$/g, "");
  if (!/^[0-9a-f-]{20,}$/i.test(taskId)) throw new Error("OCR_SUBMIT_FAILED");

  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1800));
    const response = await fetch(
      "https://api.aspose.cloud/v5.0/ocr/RecognizePdf?id=" + encodeURIComponent(taskId),
      { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } },
    );
    if (!response.ok) throw new Error("OCR_RESULT_FAILED");
    const result = await response.json();
    if (result.taskStatus === "Completed") {
      const pdfResult = Array.isArray(result.results)
        ? result.results.find((item: { type?: string }) => item.type === "Pdf")
        : null;
      if (!pdfResult?.data || typeof pdfResult.data !== "string") throw new Error("OCR_EMPTY");
      const binary = atob(pdfResult.data);
      const output = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) output[i] = binary.charCodeAt(i);
      return output;
    }
    if (result.taskStatus === "Error" || result.taskStatus === "NotExist") {
      throw new Error("OCR_FAILED");
    }
  }
  throw new Error("OCR_TIMEOUT");
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);

  const origin = request.headers.get("Origin");
  if (origin !== "https://cyber-client-live.konetahir10.workers.dev") {
    return json({ error: "Origine non autorisée." }, 403);
  }

  const clientId = Deno.env.get("ASPOSE_CLIENT_ID");
  const clientSecret = Deno.env.get("ASPOSE_CLIENT_SECRET");
  const turnstileSecret = Deno.env.get("TURNSTILE_SECRET_KEY");
  if (!clientId || !clientSecret || !turnstileSecret) {
    return json({ error: "Configuration serveur incomplète." }, 503);
  }

  const turnstileToken = request.headers.get("x-turnstile-token");
  if (!turnstileToken) {
    return json({ error: "Vérification de sécurité échouée. Réessayez." }, 403);
  }

  let turnstileValid = false;
  try {
    turnstileValid = await verifyTurnstile(
      turnstileSecret,
      turnstileToken,
      request.headers.get("cf-connecting-ip"),
    );
  } catch {
    // A network failure at Cloudflare must fail closed with a clear temporary-service response.
    return json({ error: "Le service de vérification est temporairement indisponible. Réessayez." }, 503);
  }
  if (!turnstileValid) {
    return json({ error: "Vérification de sécurité échouée. Réessayez." }, 403);
  }

  // Enforce a hard request-body cap while streaming, even if Content-Length is absent or forged.
  const maxRequestBytes = 13 * 1024 * 1024; // 12 MiB PDF plus multipart overhead.
  const contentLengthHeader = request.headers.get("content-length");
  const contentLength = contentLengthHeader ? Number(contentLengthHeader) : 0;
  if (Number.isFinite(contentLength) && contentLength > maxRequestBytes) {
    return json({ error: "PDF trop volumineux : maximum 12 Mo." }, 413);
  }
  if (!request.body) return json({ error: "Fichier PDF manquant." }, 400);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let receivedBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      receivedBytes += value.byteLength;
      if (receivedBytes > maxRequestBytes) {
        await reader.cancel();
        return json({ error: "PDF trop volumineux : maximum 12 Mo." }, 413);
      }
      chunks.push(value);
    }
  } catch {
    return json({ error: "Réception du fichier interrompue. Réessayez." }, 400);
  }

  const requestBody = new Uint8Array(receivedBytes);
  let bodyOffset = 0;
  for (const chunk of chunks) {
    requestBody.set(chunk, bodyOffset);
    bodyOffset += chunk.byteLength;
  }
  const bufferedRequest = new Request(request.url, {
    method: "POST",
    headers: request.headers,
    body: requestBody,
  });
  const form = await bufferedRequest.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size < 8 || file.size > 12 * 1024 * 1024) {
    return json({ error: "Fichier PDF invalide ou supérieur à 12 Mo." }, 400);
  }
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    return json({ error: "Sélectionnez un fichier PDF." }, 415);
  }

  const inputBytes = new Uint8Array(await file.arrayBuffer());

  const authorization = request.headers.get("Authorization") || "";
  const userAccessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!userAccessToken || !supabaseUrl || !supabaseAnonKey) {
    return json({ error: "Connectez-vous à votre compte CYBER pour utiliser cette conversion." }, 401);
  }
  const userCheck = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${userAccessToken}` },
  }).catch(() => null);
  if (!userCheck?.ok) {
    return json({ error: "Votre session a expiré. Reconnectez-vous puis réessayez." }, 401);
  }
  if (String.fromCharCode(...inputBytes.slice(0, 5)) !== "%PDF-") {
    return json({ error: "Le fichier sélectionné n'est pas un PDF valide." }, 400);
  }

  const clientIp = request.headers.get("cf-connecting-ip");
  if (!clientIp) return json({ error: "Impossible de vérifier la limite de conversion. Réessayez plus tard." }, 503);
  let quota: { allowed: boolean; retryAfterSeconds: number };
  try {
    quota = await consumeConversionQuota(clientIp);
  } catch (error) {
    const code = error instanceof Error ? error.message : "UNKNOWN";
    return json({
      error: code === "RATE_LIMIT_CONFIG"
        ? "Protection anti-abus non configurée."
        : "Protection anti-abus temporairement indisponible.",
    }, 503);
  }
  if (!quota.allowed) {
    return new Response(JSON.stringify({
      error: "Limite atteinte : maximum 5 conversions par heure depuis cette connexion. Réessayez plus tard.",
    }), {
      status: 429,
      headers: { ...corsHeaders, "Content-Type": "application/json", "Retry-After": String(quota.retryAfterSeconds) },
    });
  }

  let temporaryPath = "";
  let ocrTemporaryPath = "";
  let accessToken = "";
  let quotaReservationId: string | null = null;
  let failureStage = "initialization";
  try {
    failureStage = "aspose_auth";
    accessToken = await getAsposeToken(clientId, clientSecret);
    temporaryPath = `cyber-temp/${crypto.randomUUID()}.pdf`;

    const uploadPdf = async (targetPath: string, bytes: Uint8Array) => {
      const uploadForm = new FormData();
      uploadForm.set("file", new Blob([bytes.slice().buffer as ArrayBuffer], { type: "application/pdf" }), "source.pdf");
      const uploadUrl = new URL(
        "https://api.aspose.cloud/v3.0/pdf/storage/file/" + targetPath.split("/").map(encodeURIComponent).join("/"),
      );
      uploadUrl.searchParams.set("storageName", "CYBER_STORAGE");
      const upload = await fetch(uploadUrl, {
        method: "PUT",
        headers: { Authorization: `Bearer ${accessToken}` },
        body: uploadForm,
      });
      if (!upload.ok) throw new Error("UPLOAD_FAILED");
    };

    // Determine whether OCR is needed on the server; never trust the CLIENT's "scanned" flag.
    failureStage = "upload_source_pdf";
    await uploadPdf(temporaryPath, inputBytes);
    const wordCountUrl = new URL(
      "https://api.aspose.cloud/v3.0/pdf/" + temporaryPath.split("/").map(encodeURIComponent).join("/") + "/pages/wordCount",
    );
    wordCountUrl.searchParams.set("storage", "CYBER_STORAGE");
    // Count pages locally so a temporary Aspose word-count outage does not block
    // a valid PDF. PDFDocument is used only for its page count, not OCR or trust decisions.
    failureStage = "read_pdf_page_count";
    const pdfDocument = await PDFDocument.load(inputBytes, { ignoreEncryption: false });
    const pageCount = pdfDocument.getPageCount();
    if (pageCount < 1 || pageCount > 100) throw new Error("PAGE_LIMIT");
    let pageWordCounts: Array<{ Count?: number }> | null = null;
    try {
      failureStage = "aspose_word_count";
      const wordCountResponse = await fetch(wordCountUrl, {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      });
      if (wordCountResponse.ok) {
        const wordCountData = await wordCountResponse.json();
        const list = wordCountData?.WordsPerPage?.List;
        if (Array.isArray(list) && list.length === pageCount) pageWordCounts = list;
      }
    } catch {
      // Aspose word-count is an optimization; continue using the browser's scan hint.
    }
    // If word-count is unavailable, OCR the whole PDF as the safe fallback:
    // this preserves scanned pages instead of silently converting them as blank.
    const needsOcr = pageWordCounts
      ? pageWordCounts.some((page) => !Number.isFinite(page?.Count) || Number(page.Count) === 0)
      : true;
    failureStage = "reserve_quota";
    const reserveResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/reserve_cyber_service_quota`, {
      method: "POST",
      headers: {
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${userAccessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_service_code: "pdf_to_word",
        p_units: pageCount,
        p_reference_id: crypto.randomUUID(),
      }),
    });
    if (!reserveResponse.ok) throw new Error("QUOTA_SERVICE_UNAVAILABLE");
    const reserveData = await reserveResponse.json();
    const reservation = Array.isArray(reserveData) ? reserveData[0] : reserveData;
    if (!reservation || reservation.allowed !== true || typeof reservation.reservation_id !== "string") {
      const reason = typeof reservation?.reason === "string" ? reservation.reason : "unknown";
      throw new Error("PLAN_QUOTA_" + reason.toUpperCase());
    }
    quotaReservationId = reservation.reservation_id;

    // OCR the complete PDF when the Aspose analysis found scanned pages, or when
    // Aspose word-count was unavailable and the browser detected a scanned page.
    if (needsOcr) {
      failureStage = "french_ocr";
      const ocrPdf = await recognizeScannedPdf(inputBytes, accessToken);
      ocrTemporaryPath = `cyber-temp/${crypto.randomUUID()}-ocr.pdf`;
      await uploadPdf(ocrTemporaryPath, ocrPdf);
    }

    const convertUrl = new URL(
      "https://api.aspose.cloud/v3.0/pdf/" + (ocrTemporaryPath || temporaryPath).split("/").map(encodeURIComponent).join("/") + "/convert/doc",
    );
    convertUrl.searchParams.set("format", "docx");
    convertUrl.searchParams.set("mode", "Flow");
    convertUrl.searchParams.set("storage", "CYBER_STORAGE");
    failureStage = "convert_to_docx";
    const converted = await fetch(convertUrl, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "multipart/form-data" },
    });
    if (!converted.ok) throw new Error("CONVERSION_FAILED");
    const docx = await converted.arrayBuffer();
    const docxSignature = new Uint8Array(docx.slice(0, 4));
    if (
      docx.byteLength < 100 ||
      docx.byteLength > 30 * 1024 * 1024 ||
      docxSignature[0] !== 0x50 ||
      docxSignature[1] !== 0x4b ||
      docxSignature[2] !== 0x03 ||
      docxSignature[3] !== 0x04
    ) throw new Error("OUTPUT_INVALID");

    failureStage = "commit_quota";
    const commitResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/commit_cyber_service_reservation`, {
      method: "POST",
      headers: {
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${userAccessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_reservation_id: quotaReservationId }),
    });
    if (!commitResponse.ok) throw new Error("QUOTA_COMMIT_FAILED");
    const commitStatus = await commitResponse.json();
    if (commitStatus !== "committed" && commitStatus !== "already_committed") {
      throw new Error("QUOTA_COMMIT_FAILED");
    }
    quotaReservationId = null;

    return new Response(docx, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": 'attachment; filename="document-modifiable.docx"',
      },
    });
  } catch (error) {
    if (quotaReservationId && supabaseUrl && supabaseAnonKey && userAccessToken) {
      try {
        await fetch(`${supabaseUrl}/rest/v1/rpc/release_cyber_service_reservation`, {
          method: "POST",
          headers: {
            apikey: supabaseAnonKey,
            Authorization: `Bearer ${userAccessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ p_reservation_id: quotaReservationId }),
        });
      } catch {
        // The reservation expires automatically after 15 minutes if release is unavailable.
      }
    }
    const code = error instanceof Error ? error.message : "UNKNOWN";
    // Log only fixed diagnostic labels; never log file names, contents, OCR text, tokens, or IPs.
    console.error("CYBER_PDF_WORD_FAILURE", { stage: failureStage, code });
    const messages: Record<string, string> = {
      AUTH_FAILED: "Le service de conversion n'a pas pu s'authentifier.",
      OCR_SUBMIT_FAILED: "La reconnaissance du PDF scanné n'a pas pu démarrer.",
      OCR_RESULT_FAILED: "Impossible de récupérer le résultat OCR.",
      OCR_EMPTY: "Aucun résultat OCR exploitable n'a été produit.",
      OCR_FAILED: "La reconnaissance du document a échoué.",
      OCR_TIMEOUT: "La reconnaissance prend trop de temps. Réessayez plus tard.",
      UPLOAD_FAILED: "Impossible de préparer temporairement le document.",
      TEXT_EXTRACTION_FAILED: "Impossible de vérifier le texte du PDF.",
      CONVERSION_FAILED: "La conversion Word a échoué.",
      OUTPUT_INVALID: "Le fichier Word généré est invalide.",
      RATE_LIMIT_CONFIG: "La protection anti-abus n'est pas configurée.",
      RATE_LIMIT_UNAVAILABLE: "La protection anti-abus est temporairement indisponible.",
      QUOTA_SERVICE_UNAVAILABLE: "Le contrôle de votre formule est temporairement indisponible. Réessayez.",
      QUOTA_COMMIT_FAILED: "Impossible de confirmer la consommation du quota. Le fichier ne sera pas livré. Réessayez.",
      PLAN_QUOTA_NOT_INCLUDED_IN_PLAN: "Cette conversion n'est pas comprise dans votre formule actuelle.",
      PLAN_QUOTA_QUOTA_EXCEEDED: "Votre quota de conversion PDF vers Word est épuisé.",
      PLAN_QUOTA_ACTION_LIMIT_REACHED: "Ce PDF dépasse la limite de pages autorisée par opération.",
      PLAN_QUOTA_AUTHENTICATION_REQUIRED: "Connectez-vous à votre compte CYBER pour utiliser cette conversion.",
      PLAN_QUOTA_NO_ACTIVE_PLAN: "Aucune formule active n'est disponible pour votre compte.",
      PLAN_QUOTA_SERVICE_UNAVAILABLE: "Ce service est temporairement indisponible.",
    };
    return json({ error: messages[code] || "La conversion a échoué. Réessayez avec un autre PDF." }, 502);
  } finally {
    if (accessToken) {
      for (const path of [temporaryPath, ocrTemporaryPath]) {
        if (!path) continue;
        try {
          const deleteUrl = new URL(
            "https://api.aspose.cloud/v3.0/pdf/storage/file/" +
              path.split("/").map(encodeURIComponent).join("/"),
          );
          deleteUrl.searchParams.set("storageName", "CYBER_STORAGE");
          await fetch(deleteUrl, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${accessToken}` },
          });
        } catch {
          // Aspose's configured storage retention remains the fallback cleanup.
        }
      }
    }
  }
});
