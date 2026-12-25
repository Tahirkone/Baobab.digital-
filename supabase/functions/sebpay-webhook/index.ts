import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const safeEqual = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  const webhookSecret = Deno.env.get("SEBPAY_WEBHOOK_SECRET");
  const publicKey = Deno.env.get("SEBPAY_PUBLIC_KEY");
  const secretKey = Deno.env.get("SEBPAY_SECRET_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!webhookSecret || !publicKey || !secretKey || !supabaseUrl || !serviceKey) return json({ error: "Webhook SebPay non configuré." }, 503);
  if (!publicKey.startsWith("pk_live_") || !secretKey.startsWith("sk_live_")) return json({ error: "Webhook LIVE uniquement." }, 503);

  const raw = await req.text();
  if (raw.length > 32768) return json({ error: "Notification trop volumineuse." }, 413);
  const signature = req.headers.get("X-SebPay-Webhook-Signature") ?? "";
  const signatureParts = signature.split(",").map((part) => {
    const [key, ...value] = part.trim().split("=");
    return { key, value: value.join("=") };
  });
  const timestamp = Number(signatureParts.find((part) => part.key === "t")?.value);
  const signatures = signatureParts.filter((part) => part.key === "v1").map((part) => part.value);
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > 300 || !signatures.length ||
      signatures.some((value) => !/^[0-9a-f]{64}$/i.test(value))) {
    return json({ error: "Signature invalide ou expirée." }, 401);
  }

  const hmacKey = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(webhookSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const expected = hex(await crypto.subtle.sign("HMAC", hmacKey, new TextEncoder().encode(timestamp + "." + raw))).toLowerCase();
  if (!signatures.some((candidate) => safeEqual(expected, candidate.toLowerCase()))) return json({ error: "Signature invalide." }, 401);

  let event: any;
  try { event = JSON.parse(raw); } catch { return json({ error: "JSON invalide." }, 400); }
  if (!event?.event_id || typeof event.event_id !== "string" || !event?.event || typeof event.event !== "string" ||
      !event?.external_reference || typeof event.external_reference !== "string" ||
      !Number.isSafeInteger(Number(event.amount)) || Number(event.amount) <= 0 || event.currency !== "XOF" ||
      !["approved", "rejected"].includes(event.status)) {
    return json({ error: "Notification incomplète ou invalide." }, 400);
  }

  // A rejected attempt does not necessarily close the hosted checkout session:
  // the customer may retry on the same page. Keep the CYBER payment pending.
  if (event.status !== "approved") return json({ received: true, pending: true });

  const sessionId = typeof event.checkout_session_id === "string" ? event.checkout_session_id : "";
  if (!sessionId) return json({ error: "Identifiant de session SebPay manquant." }, 400);

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: payment, error: readError } = await admin.from("payments")
    .select("id,order_id,amount_fcfa,status,reference,provider_ref")
    .eq("provider", "sebpay").eq("provider_ref", sessionId).maybeSingle();
  if (readError) return json({ error: "Lecture du paiement impossible." }, 500);
  if (!payment) {
    const { data: subscriptionPayment, error: subscriptionReadError } = await admin
      .from("cyber_subscription_payments")
      .select("id,subscription_id,provider_ref,external_reference,amount_fcfa,status")
      .eq("provider", "sebpay").eq("provider_ref", sessionId).maybeSingle();
    if (subscriptionReadError) return json({ error: "Lecture du paiement d'abonnement impossible." }, 500);
    if (!subscriptionPayment) return json({ error: "Référence NEXO introuvable." }, 404);
    if (subscriptionPayment.external_reference !== event.external_reference ||
        Number(subscriptionPayment.amount_fcfa) !== Number(event.amount)) {
      return json({ error: "Le montant ou la référence ne correspond pas à l'abonnement." }, 422);
    }
    if (subscriptionPayment.status === "confirmed") return json({ received: true, already_processed: true });
    if (subscriptionPayment.status !== "pending") return json({ received: true, ignored: true });
    let subscriptionResponse: Response;
    try {
      subscriptionResponse = await fetch("https://newapi.sebpay.bj/api/v1/checkout/sessions/" + encodeURIComponent(sessionId), {
        headers: { "X-Public-Key": publicKey, "X-Secret-Key": secretKey, "Accept": "application/json" },
      });
    } catch { return json({ error: "Vérification SebPay indisponible." }, 502); }
    const subscriptionPayload = await subscriptionResponse.json().catch(() => ({}));
    const verifiedSubscription = subscriptionPayload?.data?.session ?? subscriptionPayload?.data ?? subscriptionPayload?.session ?? subscriptionPayload;
    if (!subscriptionResponse.ok || verifiedSubscription.id !== sessionId ||
        verifiedSubscription.external_reference !== subscriptionPayment.external_reference ||
        Number(verifiedSubscription.amount) !== Number(subscriptionPayment.amount_fcfa) ||
        verifiedSubscription.currency !== "XOF" || verifiedSubscription.transaction_status !== "approved") {
      return json({ error: "Le paiement de l'abonnement n'a pas pu être confirmé auprès de SebPay." }, 422);
    }
    const { error: activationError } = await admin.rpc("confirm_cyber_subscription_payment", {
      p_payment_id: subscriptionPayment.id,
      p_provider_ref: sessionId,
      p_event_id: event.event_id,
    });
    if (activationError) return json({ error: "Paiement reçu, mais activation de l'abonnement impossible." }, 500);
    return json({ received: true, subscription_activated: true });
  }
  if (payment.reference !== event.external_reference || Number(payment.amount_fcfa) !== Number(event.amount)) {
    return json({ error: "Le montant ou la référence ne correspond pas à la commande." }, 422);
  }
  if (payment.status === "confirme") return json({ received: true, already_processed: true });
  if (payment.status !== "non_confirme") return json({ received: true, ignored: true });

  let providerResponse: Response;
  try {
    providerResponse = await fetch("https://newapi.sebpay.bj/api/v1/checkout/sessions/" + encodeURIComponent(sessionId), {
      headers: { "X-Public-Key": publicKey, "X-Secret-Key": secretKey, "Accept": "application/json" },
    });
  } catch { return json({ error: "Vérification SebPay indisponible." }, 502); }
  const providerPayload = await providerResponse.json().catch(() => ({}));
  const verified = providerPayload?.data && typeof providerPayload.data === "object"
    ? (providerPayload.data.session && typeof providerPayload.data.session === "object" ? providerPayload.data.session : providerPayload.data)
    : providerPayload?.session && typeof providerPayload.session === "object" ? providerPayload.session : providerPayload;
  if (!providerResponse.ok || verified.id !== sessionId ||
      verified.external_reference !== payment.reference ||
      Number(verified.amount) !== Number(payment.amount_fcfa) ||
      verified.currency !== "XOF" || verified.transaction_status !== "approved") {
    return json({ error: "Le paiement n'a pas pu être confirmé auprès de SebPay." }, 422);
  }

  const { data: updated, error: updateError } = await admin.from("payments").update({
    status: "confirme", confirmed_by: null, confirmed_at: new Date().toISOString(),
  }).eq("id", payment.id).eq("status", "non_confirme").select("id");
  if (updateError) return json({ error: "Confirmation du paiement impossible." }, 500);
  return json({ received: true, updated: Boolean(updated?.length) });
});