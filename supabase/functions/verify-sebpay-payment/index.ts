import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";

const clientOrigins = new Set(["https://cyber-client-live.konetahir10.workers.dev"]);
const nativeOrigins = new Set([
  "https://localhost",
  "http://localhost",
  "capacitor://localhost",
  "ionic://localhost",
]);
const cors = (origin: string | null, allowed: string | undefined) => ({
  "Access-Control-Allow-Origin": origin && (origin === allowed || clientOrigins.has(origin) || nativeOrigins.has(origin))
    ? origin
    : (allowed ?? "*"),
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
});

Deno.serve(async (req) => {
  const clientUrl = Deno.env.get("CYBER_CLIENT_URL");
  let allowedOrigin: string | undefined;
  try { if (clientUrl) allowedOrigin = new URL(clientUrl).origin; } catch { /* checked by checkout */ }
  const headers = cors(req.headers.get("Origin"), allowedOrigin);
  const respond = (body: unknown, status = 200) => json(body, status, headers);
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return respond({ error: "Méthode non autorisée." }, 405);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const publicKey = Deno.env.get("SEBPAY_PUBLIC_KEY");
  const secretKey = Deno.env.get("SEBPAY_SECRET_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey || !publicKey || !secretKey) return respond({ error: "Le paiement SebPay n'est pas entièrement configuré." }, 503);
  if (!publicKey.startsWith("pk_live_") || !secretKey.startsWith("sk_live_")) return respond({ error: "Les clés SebPay LIVE sont requises." }, 503);

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return respond({ error: "Connexion requise." }, 401);
  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: auth, error: authError } = await userClient.auth.getUser();
  if (authError || !auth.user) return respond({ error: "Session invalide. Reconnectez-vous." }, 401);

  let input: { order_id?: string; checkout_session_id?: string };
  try { input = await req.json(); } catch { return respond({ error: "Requête invalide." }, 400); }
  if (!input.order_id || typeof input.order_id !== "string") return respond({ error: "Commande invalide." }, 400);

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: order, error: orderError } = await admin.from("orders")
    .select("id,client_id").eq("id", input.order_id).maybeSingle();
  if (orderError) return respond({ error: "Impossible de lire la commande." }, 500);
  if (!order || order.client_id !== auth.user.id) return respond({ error: "Commande introuvable." }, 404);

  const { data: payment, error: paymentError } = await admin.from("payments")
    .select("id,status,amount_fcfa,reference,provider_ref,provider")
    .eq("order_id", order.id).eq("provider", "sebpay")
    .in("status", ["non_confirme", "confirme"])
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (paymentError) return respond({ error: "Impossible de lire le paiement." }, 500);
  if (!payment) return respond({ error: "Aucun paiement SebPay associé à cette commande." }, 404);
  if (payment.status === "confirme") return respond({ paid: true, payment_id: payment.id });
  if (!payment.provider_ref) return respond({ error: "La session SebPay n'est pas encore enregistrée." }, 409);
  if (input.checkout_session_id && input.checkout_session_id !== payment.provider_ref) return respond({ error: "La session reçue ne correspond pas à cette commande." }, 422);

  let response: Response;
  try {
    response = await fetch("https://newapi.sebpay.bj/api/v1/checkout/sessions/" + encodeURIComponent(payment.provider_ref), {
      headers: { "X-Public-Key": publicKey, "X-Secret-Key": secretKey, "Accept": "application/json" },
    });
  } catch { return respond({ error: "Impossible de vérifier le paiement auprès de SebPay." }, 502); }
  const payload = await response.json().catch(() => ({}));
  const session = payload?.data && typeof payload.data === "object"
    ? (payload.data.session && typeof payload.data.session === "object" ? payload.data.session : payload.data)
    : payload?.session && typeof payload.session === "object" ? payload.session : payload;
  if (!response.ok || session.id !== payment.provider_ref ||
      session.external_reference !== payment.reference ||
      Number(session.amount) !== Number(payment.amount_fcfa) || session.currency !== "XOF") {
    return respond({ error: session?.message || "La session SebPay n'a pas pu être vérifiée." }, 422);
  }

  if (session.transaction_status !== "approved") {
    return respond({ paid: false, status: session.transaction_status ?? "pending" });
  }
  const { data: updated, error: updateError } = await admin.from("payments").update({
    status: "confirme", confirmed_by: null, confirmed_at: new Date().toISOString(),
  }).eq("id", payment.id).eq("status", "non_confirme").select("id");
  if (updateError) return respond({ error: "SebPay confirme le paiement, mais CYBER n'a pas pu actualiser son statut." }, 500);
  return respond({ paid: Boolean(updated?.length), payment_id: payment.id });
});