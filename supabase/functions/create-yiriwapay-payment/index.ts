import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";

const corsHeaders = (origin: string | null, allowedOrigin: string | undefined) => ({
  "Access-Control-Allow-Origin": origin && origin === allowedOrigin ? origin : (allowedOrigin ?? "*"),
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const clientUrlForCors = Deno.env.get("CYBER_CLIENT_URL");
  const allowedOrigin = clientUrlForCors ? new URL(clientUrlForCors).origin : undefined;
  const headers = corsHeaders(origin, allowedOrigin);
  const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return respond({ error: "Méthode non autorisée." }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const apiKey = Deno.env.get("YIRIWAPAY_API_KEY");
  const clientUrl = Deno.env.get("CYBER_CLIENT_URL");
  if (!url || !anonKey || !serviceKey || !apiKey || !clientUrl) {
    return respond({ error: "Le paiement en ligne n'est pas encore configuré côté serveur." }, 503);
  }

  // CYBER test-only safeguard: never call YiriwaPay with a live key.
  if (!apiKey.startsWith("sk_test_")) {
    return respond({ error: "Le paiement de test exige une clé YiriwaPay sk_test_. Aucun paiement réel ne sera lancé." }, 503);
  }
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return respond({ error: "Connexion requise." }, 401);
  const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: auth, error: authError } = await userClient.auth.getUser();
  if (authError || !auth.user) return respond({ error: "Session invalide. Reconnectez-vous." }, 401);

  let input: { order_id?: string; payer_phone?: string };
  try { input = await req.json(); } catch { return respond({ error: "Requête invalide." }, 400); }
  if (!input.order_id || typeof input.order_id !== "string") return respond({ error: "Commande invalide." }, 400);
  const payerPhone = typeof input.payer_phone === "string" ? input.payer_phone.trim() : "";
  if (payerPhone && !/^\+?[0-9\s-]{8,18}$/.test(payerPhone)) return respond({ error: "Numéro de téléphone invalide." }, 400);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: order, error: orderError } = await admin.from("orders")
    .select("id,number,client_id,total_fcfa,status").eq("id", input.order_id).maybeSingle();
  if (orderError) return respond({ error: "Impossible de lire la commande." }, 500);
  if (!order || order.client_id !== auth.user.id) return respond({ error: "Commande introuvable." }, 404);
  if (order.status === "annulee") return respond({ error: "Cette commande est annulée." }, 409);
  const amount = Number(order.total_fcfa);
  if (!Number.isSafeInteger(amount) || amount < 200 || amount > 1_000_000) {
    return respond({ error: "Le montant doit être compris entre 200 et 1 000 000 FCFA." }, 422);
  }

  const { data: existing, error: existingError } = await admin.from("payments")
    .select("id,status,provider_ref").eq("order_id", order.id).in("status", ["non_confirme", "confirme"])
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (existingError) return respond({ error: "Impossible de vérifier les paiements existants." }, 500);
  if (existing?.status === "confirme") return respond({ error: "Cette commande est déjà payée." }, 409);

  // Reuse a pending row after a network timeout: the same Idempotency-Key
  // makes YiriwaPay return the original checkout instead of charging twice.
  let payment: { id: string; amount_fcfa: number } | null = null;
  if (existing?.status === "non_confirme") {
    const { data, error } = await admin.from("payments")
      .select("id,amount_fcfa").eq("id", existing.id).single();
    if (error || !data) return respond({ error: "Impossible de reprendre le paiement en attente." }, 500);
    payment = data;
  } else {
    const { data, error } = await admin.from("payments").insert({
      order_id: order.id, method: "mobile_money", payer_phone: payerPhone || null,
      status: "non_confirme", proof_path: null,
    }).select("id,amount_fcfa").single();
    if (error?.code === "23505") {
      // A concurrent request may have created the pending row first.
      // Reuse it so both requests share the same YiriwaPay idempotency key.
      const { data: concurrent, error: concurrentError } = await admin.from("payments")
        .select("id,amount_fcfa").eq("order_id", order.id).eq("status", "non_confirme")
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (concurrentError || !concurrent) {
        return respond({ error: "Un paiement est déjà en préparation. Actualisez la commande puis réessayez." }, 409);
      }
      payment = concurrent;
    } else {
      if (error || !data) return respond({ error: "Impossible de préparer le paiement." }, 500);
      payment = data;
    }
  }

  const reference = "CYB-" + String(order.number).replace(/[^a-zA-Z0-9-]/g, "").slice(0, 45) + "-" + payment.id.slice(0, 8);

  // If the previous request already created a YiriwaPay payment, retrieve it
  // directly. Do not POST again just to recover its checkout URL.
  if (existing?.status === "non_confirme" && existing.provider_ref) {
    let retrieveResponse: Response;
    try {
      retrieveResponse = await fetch("https://yiriwapay.com/api/v1/payments/" + encodeURIComponent(existing.provider_ref), {
        method: "GET",
        headers: { Authorization: "Bearer " + apiKey },
      });
    } catch {
      return respond({ error: "Impossible de retrouver le paiement déjà préparé. Réessayez dans quelques instants." }, 502);
    }
    const retrieved = await retrieveResponse.json().catch(() => ({}));
    if (!retrieveResponse.ok) {
      return respond({ error: retrieved?.error?.message || "YiriwaPay ne permet pas encore de retrouver ce paiement." }, 502);
    }
    if (retrieved.status === "succeeded") {
      return respond({ error: "Ce paiement est déjà réussi. Actualisez la commande pour vérifier sa confirmation." }, 409);
    }
    if (retrieved.id !== existing.provider_ref || retrieved.reference !== reference ||
        Number(retrieved.amount) !== Number(payment.amount_fcfa) || Number(retrieved.charged_amount) !== Number(payment.amount_fcfa) ||
        retrieved.fee_payer !== "merchant" || retrieved.currency !== "XOF" || retrieved.charged_currency !== "XOF" ||
        retrieved.livemode !== false || typeof retrieved.checkout_url !== "string") {
      return respond({ error: "Les informations du paiement existant ne correspondent pas. Contactez CYBER avant toute nouvelle tentative." }, 502);
    }
    return respond({ checkout_url: retrieved.checkout_url, payment_id: payment.id, resumed: true });
  }
  const successUrl = new URL("/?payment=return", clientUrl).toString();
  const cancelUrl = new URL("/?payment=cancel", clientUrl).toString();
  let response: Response;
  try {
    response = await fetch("https://yiriwapay.com/api/v1/payments", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
        "Idempotency-Key": "cyber-" + payment.id,
      },
      body: JSON.stringify({
        amount: Number(payment.amount_fcfa), reference,
        fee_payer: "merchant",
        description: "Commande CYBER " + order.number,
        customer: payerPhone ? { phone: payerPhone } : undefined,
        success_url: successUrl, cancel_url: cancelUrl,
        metadata: { order_id: order.id, payment_id: payment.id },
      }),
    });
  } catch {
    await admin.from("payments").update({ status: "refuse" }).eq("id", payment.id).eq("status", "non_confirme");
    return respond({ error: "YiriwaPay est momentanément inaccessible. Réessayez." }, 502);
  }
  const result = await response.json().catch(() => ({}));
  const responseChecks = {
    http_status: response.status,
    ok: response.ok,
    response_keys: result && typeof result === "object" ? Object.keys(result) : [],
    provider_error_code: result?.error?.code ?? null,
    provider_error_message: result?.error?.message ?? result?.message ?? null,
    has_id: typeof result?.id === "string",
    has_checkout_url: typeof result?.checkout_url === "string",
    reference_matches: result?.reference === reference,
    amount_matches: Number(result?.amount) === Number(payment.amount_fcfa),
    charged_amount_matches: Number(result?.charged_amount) === Number(payment.amount_fcfa),
    fee_payer: result?.fee_payer ?? null,
    currency: result?.currency ?? null,
    charged_currency: result?.charged_currency ?? null,
    livemode: typeof result?.livemode === "boolean" ? result.livemode : null,
  };
  console.warn("[CYBER YiriwaPay create diagnostic]", JSON.stringify(responseChecks));
  if (!response.ok || typeof result.checkout_url !== "string" || typeof result.id !== "string" ||
      result.reference !== reference || Number(result.amount) !== Number(payment.amount_fcfa) ||
      Number(result.charged_amount) !== Number(payment.amount_fcfa) || result.fee_payer !== "merchant" ||
      result.currency !== "XOF" || result.charged_currency !== "XOF" ||
      (typeof result.livemode === "boolean" && result.livemode !== apiKey.startsWith("sk_live_"))) {
    await admin.from("payments").update({ status: "refuse" }).eq("id", payment.id).eq("status", "non_confirme");
    return respond({ error: result?.error?.message || "YiriwaPay n'a pas pu créer le paiement." }, 502);
  }
  const { error: updateError } = await admin.from("payments").update({
    provider: "yiriwapay", provider_ref: result.id, reference,
  }).eq("id", payment.id).eq("status", "non_confirme");
  if (updateError) return respond({ error: "Le paiement a été créé mais sa référence n'a pas pu être enregistrée. Contactez CYBER avant de réessayer." }, 500);
  return respond({ checkout_url: result.checkout_url, payment_id: payment.id });
});
