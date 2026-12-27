import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";

const clientOrigins = new Set(["https://cyber-client-live.konetahir10.workers.dev"]);
const nativeOrigins = new Set([
  "https://localhost",
  "http://localhost",
  "capacitor://localhost",
  "ionic://localhost",
]);
const cors = (origin: string | null, allowed: string | undefined) => ({
  // Capacitor Android serves the bundled app from https://localhost, not the public website.
  // Keep the public website allowlisted while explicitly permitting the native WebView origins.
  "Access-Control-Allow-Origin": origin && (origin === allowed || clientOrigins.has(origin) || nativeOrigins.has(origin))
    ? origin
    : (allowed ?? "*"),
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });


function base64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replaceAll("+", "-").replaceAll("/", "_");
}

async function createReturnToken(orderId: string, paymentId: string, secret: string) {
  const payload = base64Url(new TextEncoder().encode(JSON.stringify({
    order_id: orderId,
    payment_id: paymentId,
    expires_at: Date.now() + 12 * 60 * 60 * 1000,
  })));
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
  return payload + "." + base64Url(signature);
}

async function getSession(id: string, publicKey: string, secretKey: string) {
  const response = await fetch("https://newapi.sebpay.bj/api/v1/checkout/sessions/" + encodeURIComponent(id), {
    headers: { "X-Public-Key": publicKey, "X-Secret-Key": secretKey, "Accept": "application/json" },
  });
  const payload = await response.json().catch(() => ({}));
  const data = payload?.data && typeof payload.data === "object"
    ? (payload.data.session && typeof payload.data.session === "object" ? payload.data.session : payload.data)
    : payload?.session && typeof payload.session === "object" ? payload.session : payload;
  if (!response.ok) {
    const error = new Error(typeof data?.message === "string" ? data.message : "SebPay n'a pas pu vérifier la session.") as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return data;
}

Deno.serve(async (req) => {
  const clientUrl = Deno.env.get("CYBER_CLIENT_URL");
  let allowedOrigin: string | undefined;
  try { if (clientUrl) allowedOrigin = new URL(clientUrl).origin; } catch { /* checked below */ }
  const headers = cors(req.headers.get("Origin"), allowedOrigin);
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405, headers);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const publicKey = Deno.env.get("SEBPAY_PUBLIC_KEY");
  const secretKey = Deno.env.get("SEBPAY_SECRET_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey || !publicKey || !secretKey || !clientUrl) {
    return json({ error: "Le paiement SebPay n'est pas entièrement configuré côté serveur." }, 503, headers);
  }
  if (!publicKey.startsWith("pk_live_") || !secretKey.startsWith("sk_live_")) {
    return json({ error: "Les clés SebPay LIVE sont requises. Aucun paiement de test ne sera lancé." }, 503, headers);
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return json({ error: "Connexion requise." }, 401, headers);
  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: auth, error: authError } = await userClient.auth.getUser();
  if (authError || !auth.user) return json({ error: "Session invalide. Reconnectez-vous." }, 401, headers);

  let input: { order_id?: string };
  try { input = await req.json(); } catch { return json({ error: "Requête invalide." }, 400, headers); }
  if (!input.order_id || typeof input.order_id !== "string") return json({ error: "Commande invalide." }, 400, headers);

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: order, error: orderError } = await admin.from("orders")
    .select("id,number,client_id,total_fcfa,status,price_finalized").eq("id", input.order_id).maybeSingle();
  if (orderError) return json({ error: "Impossible de lire la commande." }, 500, headers);
  if (!order || order.client_id !== auth.user.id) return json({ error: "Commande introuvable." }, 404, headers);
  if (order.price_finalized !== true) return json({ error: "Le prix définitif de cette commande n’a pas encore été confirmé par CYBER." }, 409, headers);
  if (order.status === "annulee") return json({ error: "Cette commande est annulée." }, 409, headers);

  const amount = Number(order.total_fcfa);
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 1_000_000) {
    return json({ error: "Le montant de la commande est invalide." }, 422, headers);
  }

  // Ces deux lectures sont indépendantes : les exécuter en parallèle évite
  // d'attendre deux allers-retours Supabase successifs, sans changer les contrôles.
  const [
    { data: confirmed, error: confirmedError },
    { data: paymentResult, error: pendingError },
  ] = await Promise.all([
    admin.from("payments")
      .select("id,status").eq("order_id", order.id).eq("status", "confirme")
      .order("created_at", { ascending: false }).limit(1).maybeSingle(),
    admin.from("payments")
      .select("id,status,provider,provider_ref,reference,proof_path,amount_fcfa")
      .eq("order_id", order.id).eq("status", "non_confirme")
      .order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (confirmedError) return json({ error: "Impossible de vérifier les paiements existants." }, 500, headers);
  if (confirmed) return json({ paid: true, payment_id: confirmed.id }, 200, headers);
  if (pendingError) return json({ error: "Impossible de vérifier le paiement en attente." }, 500, headers);
  let payment = paymentResult;

  if (payment?.proof_path) return json({ error: "Un justificatif de paiement est déjà en attente de vérification. Contactez CYBER avant de recommencer." }, 409, headers);
  if (payment?.provider_ref && payment.provider !== "sebpay") {
    return json({ error: "Un autre paiement est déjà associé à cette commande. Contactez CYBER avant toute nouvelle tentative." }, 409, headers);
  }

  let externalReference = payment
    ? "CYB-" + String(order.number).replace(/[^a-zA-Z0-9-]/g, "").slice(0, 35) + "-" + payment.id.slice(0, 12)
    : "";

  // Recover a session created by SebPay when the previous request timed out
  // before CYBER could save provider_ref in the payments table.
  if (payment && !payment.provider_ref && !payment.provider) {
    let recovered: any = null;
    try {
      recovered = await getSession(externalReference, publicKey, secretKey);
    } catch (error) {
      const status = Number((error as any)?.status ?? 0);
      if (status !== 404) {
        return json({ error: error instanceof Error ? error.message : "Impossible de retrouver la session SebPay existante." }, 502, headers);
      }
    }

    if (recovered) {
      // SebPay may return the resource directly or inside a data/session envelope.
      const session = recovered?.data && typeof recovered.data === "object"
        ? (recovered.data.session && typeof recovered.data.session === "object" ? recovered.data.session : recovered.data)
        : recovered?.session && typeof recovered.session === "object" ? recovered.session : recovered;
      const metadata = session.metadata && typeof session.metadata === "object" ? session.metadata : {};
      const checks = {
        has_id: typeof session.id === "string",
        reference_matches: session.external_reference === externalReference,
        amount_matches: Number(session.amount) === Number(payment.amount_fcfa),
        currency_matches: session.currency === "XOF",
        order_metadata_matches: metadata.order_id == null || metadata.order_id === order.id,
        payment_metadata_matches: metadata.payment_id == null || metadata.payment_id === payment.id,
        top_level_keys: Object.keys(recovered ?? {}).slice(0, 20),
        session_keys: Object.keys(session ?? {}).slice(0, 30),
        returned_reference: session.external_reference ?? null,
        returned_amount: session.amount ?? null,
        returned_currency: session.currency ?? null,
      };
      if (!checks.has_id || !checks.reference_matches || !checks.amount_matches ||
          !checks.currency_matches || !checks.order_metadata_matches || !checks.payment_metadata_matches) {
        console.warn("[CYBER SebPay recovery mismatch]", JSON.stringify(checks));
        return json({ error: "Une session SebPay existe, mais ses informations ne correspondent pas exactement à cette commande. Contactez CYBER." }, 409, headers);
      }
      recovered = session;

      const { error: recoveredUpdateError } = await admin.from("payments").update({
        provider: "sebpay", provider_ref: recovered.id, reference: externalReference,
      }).eq("id", payment.id).eq("status", "non_confirme");
      if (recoveredUpdateError) return json({ error: "La session SebPay a été retrouvée, mais CYBER n'a pas pu enregistrer sa référence." }, 500, headers);

      if (recovered.transaction_status === "approved") {
        const { error } = await admin.from("payments").update({
          status: "confirme", confirmed_by: null, confirmed_at: new Date().toISOString(),
        }).eq("id", payment.id).eq("status", "non_confirme");
        if (error) return json({ error: "SebPay confirme le règlement, mais CYBER n'a pas pu actualiser son statut." }, 500, headers);
        return json({ paid: true, payment_id: payment.id }, 200, headers);
      }
      if (recovered.status === "expired") {
        const { error } = await admin.from("payments").update({ status: "refuse" })
          .eq("id", payment.id).eq("status", "non_confirme");
        if (error) return json({ error: "Impossible de clôturer l'ancienne session expirée." }, 500, headers);
        payment = null;
        externalReference = "";
      } else if (typeof recovered.checkout_url === "string" && recovered.checkout_url.startsWith("https://")) {
        return json({ checkout_url: recovered.checkout_url, payment_id: payment.id, resumed: true }, 200, headers);
      } else {
        return json({ error: "La session SebPay retrouvée ne fournit pas de lien de paiement valide." }, 502, headers);
      }
    }
  }

  if (payment?.provider === "sebpay" && payment.provider_ref) {
    let existingSession: any;
    try { existingSession = await getSession(payment.provider_ref, publicKey, secretKey); }
    catch (error) { return json({ error: error instanceof Error ? error.message : "Vérification SebPay impossible." }, 502, headers); }

    if (existingSession.id !== payment.provider_ref ||
        existingSession.external_reference !== payment.reference ||
        Number(existingSession.amount) !== Number(payment.amount_fcfa) ||
        existingSession.currency !== "XOF") {
      return json({ error: "Les informations de la session SebPay ne correspondent pas à la commande. Contactez CYBER." }, 502, headers);
    }
    if (existingSession.transaction_status === "approved") {
      const { error } = await admin.from("payments").update({
        status: "confirme", confirmed_by: null, confirmed_at: new Date().toISOString(),
      }).eq("id", payment.id).eq("status", "non_confirme");
      if (error) return json({ error: "SebPay confirme le règlement, mais CYBER n'a pas pu actualiser son statut." }, 500, headers);
      return json({ paid: true, payment_id: payment.id }, 200, headers);
    }
    if (existingSession.status !== "expired" && typeof existingSession.checkout_url === "string") {
      return json({ checkout_url: existingSession.checkout_url, payment_id: payment.id, resumed: true }, 200, headers);
    }
    if (existingSession.status === "expired") {
      const { error } = await admin.from("payments").update({ status: "refuse" })
        .eq("id", payment.id).eq("status", "non_confirme");
      if (error) return json({ error: "Impossible de clôturer l'ancienne session expirée." }, 500, headers);
      payment = null;
    } else {
      return json({ error: "La session SebPay n'a pas fourni de lien de paiement valide." }, 502, headers);
    }
  }

  if (payment && payment.provider && payment.provider !== "yiriwapay" && payment.provider !== "sebpay") {
    return json({ error: "Un autre moyen de paiement est déjà associé à cette commande." }, 409, headers);
  }

  if (!payment) {
    const { data, error } = await admin.from("payments").insert({
      order_id: order.id, amount_fcfa: amount, method: "mobile_money", status: "non_confirme", proof_path: null,
    }).select("id,amount_fcfa").single();
    if (error || !data) return json({ error: "Impossible de préparer le paiement." }, 500, headers);
    payment = { ...data, status: "non_confirme", provider: null, provider_ref: null, reference: null, proof_path: null };
  }

  externalReference = "CYB-" + String(order.number).replace(/[^a-zA-Z0-9-]/g, "").slice(0, 35) + "-" + payment.id.slice(0, 12);
  const returnToken = await createReturnToken(order.id, payment.id, serviceKey);
  const redirectUrl = new URL("/?payment=return&order_id=" + encodeURIComponent(order.id) + "&return_token=" + encodeURIComponent(returnToken), clientUrl).toString();
  const cancelUrl = new URL("/?payment=cancel&order_id=" + encodeURIComponent(order.id) + "&return_token=" + encodeURIComponent(returnToken), clientUrl).toString();
  const callbackUrl = supabaseUrl.replace(/\/$/, "") + "/functions/v1/sebpay-webhook";

  let response: Response;
  try {
    response = await fetch("https://newapi.sebpay.bj/api/v1/checkout/sessions", {
      method: "POST",
      headers: {
        "X-Public-Key": publicKey,
        "X-Secret-Key": secretKey,
        "Content-Type": "application/json",
        "Accept": "application/json",
      },
      body: JSON.stringify({
        amount: Number(payment.amount_fcfa),
        currency: "XOF",
        redirect_url: redirectUrl,
        cancel_url: cancelUrl,
        callback_url: callbackUrl,
        external_reference: externalReference,
        description: "Commande CYBER " + order.number,
        metadata: { order_id: order.id, payment_id: payment.id },
      }),
    });
  } catch {
    return json({ error: "SebPay est temporairement inaccessible. Aucun paiement n'a été confirmé. Réessayez dans quelques instants." }, 502, headers);
  }

  const payload = await response.json().catch(() => ({}));
  // SebPay renvoie { success, data, message }; les champs de session sont dans data.
  const result = payload?.data && typeof payload.data === "object"
    ? (payload.data.session && typeof payload.data.session === "object" ? payload.data.session : payload.data)
    : payload?.session && typeof payload.session === "object" ? payload.session : payload;
  let checkoutUrl: URL | null = null;
  try { if (typeof result.checkout_url === "string") checkoutUrl = new URL(result.checkout_url); } catch { /* invalid URL */ }
  if (!response.ok || typeof result.id !== "string" || !checkoutUrl || checkoutUrl.protocol !== "https:" ||
      Number(result.amount) !== Number(payment.amount_fcfa) || result.currency !== "XOF" ||
      result.external_reference !== externalReference) {
    console.warn("[CYBER SebPay create]", JSON.stringify({
      http_status: response.status, ok: response.ok, code: result?.code ?? null,
      message: payload?.message ?? result?.message ?? null, response_keys: Object.keys(payload ?? {}).slice(0, 20), data_keys: Object.keys(result ?? {}).slice(0, 30), has_id: typeof result?.id === "string",
      has_checkout_url: Boolean(checkoutUrl), amount_matches: Number(result?.amount) === Number(payment.amount_fcfa),
      currency: result?.currency ?? null, reference_matches: result?.external_reference === externalReference,
    }));
    return json({ error: payload?.message || result?.message || result?.error?.message || "SebPay n'a pas fourni une session de paiement valide." }, 502, headers);
  }

  const { error: updateError } = await admin.from("payments").update({
    provider: "sebpay", provider_ref: result.id, reference: externalReference,
  }).eq("id", payment.id).eq("status", "non_confirme");
  if (updateError) return json({ error: "La session a été créée, mais sa référence n'a pas pu être enregistrée. Contactez CYBER avant de réessayer." }, 500, headers);

  return json({ checkout_url: checkoutUrl.toString(), payment_id: payment.id }, 200, headers);
});