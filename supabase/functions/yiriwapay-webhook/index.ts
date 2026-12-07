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
  const webhookSecret = Deno.env.get("YIRIWAPAY_WEBHOOK_SECRET");
  const apiKey = Deno.env.get("YIRIWAPAY_API_KEY");
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!webhookSecret || !apiKey || !url || !serviceKey) return json({ error: "Webhook non configuré." }, 503);

  const raw = await req.text();
  if (raw.length > 32768) return json({ error: "Notification trop volumineuse." }, 413);
  const header = req.headers.get("YiriwaPay-Signature") ?? "";
  const parts = Object.fromEntries(header.split(",").map((part) => {
    const [key, ...value] = part.trim().split("=");
    return [key, value.join("=")];
  }));
  const timestamp = Number(parts.t);
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > 300 || !/^[0-9a-f]{64}$/i.test(parts.v1 ?? "")) {
    return json({ error: "Signature invalide ou expirée." }, 401);
  }
  const hmacKey = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(webhookSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const expected = hex(await crypto.subtle.sign("HMAC", hmacKey, new TextEncoder().encode(timestamp + "." + raw)));
  if (!safeEqual(expected.toLowerCase(), String(parts.v1).toLowerCase())) return json({ error: "Signature invalide." }, 401);

  let event: any;
  try { event = JSON.parse(raw); } catch { return json({ error: "JSON invalide." }, 400); }
  if (!event?.id || typeof event.id !== "string" || !event?.type || typeof event.type !== "string") {
    return json({ error: "Événement incomplet." }, 400);
  }

  // A signed test or an event outside the payment events handled here is acknowledged
  // without reading or changing any CYBER order/payment.
  const handledEvents = new Set(["payment.succeeded", "payment.failed", "payment.cancelled"]);
  if (!handledEvents.has(event.type)) return json({ received: true, ignored: true });
  if (!event?.data?.object?.id || typeof event.data.object.id !== "string") {
    return json({ error: "Identifiant de paiement manquant." }, 400);
  }

  const providerPaymentId = event.data.object.id;
  let providerResponse: Response;
  try {
    providerResponse = await fetch("https://yiriwapay.com/api/v1/payments/" + encodeURIComponent(providerPaymentId), {
      headers: { Authorization: "Bearer " + apiKey },
    });
  } catch { return json({ error: "Vérification YiriwaPay indisponible." }, 502); }
  const verified = await providerResponse.json().catch(() => ({}));
  const expectedLiveMode = apiKey.startsWith("sk_live_");
  if (!providerResponse.ok || verified.id !== providerPaymentId ||
      verified.currency !== "XOF" || !Number.isSafeInteger(verified.amount) || verified.amount <= 0 ||
      (typeof verified.livemode === "boolean" && verified.livemode !== expectedLiveMode)) {
    return json({ error: "Le paiement n'a pas pu être vérifié." }, 422);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: payment, error: readError } = await admin.from("payments")
    .select("id,order_id,amount_fcfa,status,reference,provider_ref")
    .eq("provider", "yiriwapay").eq("provider_ref", providerPaymentId).maybeSingle();
  if (readError) return json({ error: "Lecture du paiement impossible." }, 500);
  if (!payment) return json({ error: "Référence CYBER introuvable." }, 404);
  if (verified.reference !== payment.reference || Number(verified.amount) !== Number(payment.amount_fcfa)) {
    return json({ error: "Le montant ou la référence ne correspond pas à la commande." }, 422);
  }
  if (payment.status === "confirme") return json({ received: true, already_processed: true });
  if (payment.status !== "non_confirme") return json({ received: true, ignored: true });

  if (event.type === "payment.succeeded") {
    if (verified.status !== "succeeded") return json({ error: "Le paiement n'est pas confirmé chez YiriwaPay." }, 422);
    const { data: updated, error: updateError } = await admin.from("payments")
      .update({ status: "confirme", confirmed_by: null, confirmed_at: new Date().toISOString() })
      .eq("id", payment.id).eq("status", "non_confirme").select("id");
    if (updateError) return json({ error: "Confirmation du paiement impossible." }, 500);
    return json({ received: true, updated: Boolean(updated?.length) });
  }

  if (event.type === "payment.failed" || event.type === "payment.cancelled") {
    const expectedStatus = event.type === "payment.failed" ? "failed" : "cancelled";
    if (verified.status !== expectedStatus) return json({ error: "Le statut ne correspond pas à la notification." }, 422);
    const { error: updateError } = await admin.from("payments")
      .update({ status: "refuse" }).eq("id", payment.id).eq("status", "non_confirme");
    if (updateError) return json({ error: "Mise à jour du paiement impossible." }, 500);
    return json({ received: true, refused: true });
  }

  return json({ received: true, ignored: true });
});
