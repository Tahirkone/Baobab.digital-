import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

/*
 * Signed provider callback contract (HMAC-SHA256 of the exact raw JSON body):
 * { payment_id, status: "confirme"|"refuse", provider, provider_ref,
 *   amount_fcfa, currency: "XOF" }
 * A provider is not considered integrated until its real callback contract is tested.
 */
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const same = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  const secret = Deno.env.get("PAYMENT_WEBHOOK_SECRET");
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || !url || !serviceKey) return json({ error: "Webhook non configuré côté serveur." }, 503);

  const raw = await req.text();
  if (raw.length > 16_384) return json({ error: "Notification trop volumineuse." }, 413);
  const signature = (req.headers.get("x-signature") ?? "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(signature)) return json({ error: "Signature invalide." }, 401);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
  if (!same(expected, signature)) return json({ error: "Signature invalide." }, 401);

  let body: {
    payment_id?: string; status?: string; provider?: string; provider_ref?: string;
    amount_fcfa?: number; currency?: string;
  };
  try { body = JSON.parse(raw); } catch { return json({ error: "JSON invalide." }, 400); }

  const provider = body.provider?.trim();
  const providerRef = body.provider_ref?.trim();
  if (!body.payment_id || !["confirme", "refuse"].includes(body.status ?? "") ||
      !provider || provider.length > 40 || !providerRef || providerRef.length > 160 ||
      !Number.isSafeInteger(body.amount_fcfa) || (body.amount_fcfa ?? 0) <= 0 || body.currency !== "XOF") {
    return json({ error: "Données de transaction incomplètes ou invalides." }, 400);
  }

  const admin = createClient(url, serviceKey);
  const { data: payment, error: readError } = await admin.from("payments")
    .select("id,amount_fcfa,status").eq("id", body.payment_id).maybeSingle();
  if (readError) return json({ error: "Impossible de vérifier le paiement." }, 500);
  if (!payment) return json({ error: "Paiement introuvable." }, 404);
  if (payment.status !== "non_confirme") return json({ error: "Paiement déjà traité.", updated: 0 }, 409);
  if (Number(payment.amount_fcfa) !== body.amount_fcfa) return json({ error: "Montant reçu différent du montant attendu." }, 422);

  const { data: updated, error: updateError } = await admin.from("payments")
    .update({ status: body.status, provider, provider_ref: providerRef })
    .eq("id", payment.id).eq("status", "non_confirme").select("id");
  if (updateError) {
    if (updateError.code === "23505") return json({ error: "Référence opérateur déjà utilisée." }, 409);
    return json({ error: "La mise à jour du paiement a échoué." }, 500);
  }
  if (!updated?.length) return json({ error: "Paiement déjà traité ou modifié.", updated: 0 }, 409);
  return json({ updated: 1, payment_id: payment.id });
});
