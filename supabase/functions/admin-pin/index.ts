import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const ITERATIONS = 310000;
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const decode = (value: string) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
async function derive(pin: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
}
function equal(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
function validPin(pin: unknown): pin is string {
  return typeof pin === "string" && /^\d{4}$/.test(pin);
}
function hasRecentAuthentication(token: string) {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, "=")));
    const age = Date.now() / 1000 - Number(payload.auth_time || 0);
    return Number.isFinite(age) && age >= 0 && age <= 300;
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token || token === authHeader) return json({ error: "Session absente." }, 401);
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return json({ error: "Configuration serveur incomplète." }, 500);
    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Session invalide." }, 401);
    const userId = authData.user.id;
    const { data: profile, error: profileError } = await admin.from("profiles").select("role").eq("id", userId).maybeSingle();
    if (profileError) return json({ error: "Vérification du compte impossible." }, 500);
    if (profile?.role !== "admin") return json({ error: "Accès administrateur requis." }, 403);

    const body = await req.json().catch(() => ({}));
    const action = body?.action;
    if ((action === "enroll" || action === "reset") && !hasRecentAuthentication(token)) {
      return json({ error: "Reconnectez-vous avec votre mot de passe avant de configurer ou réinitialiser le PIN." }, 401);
    }
    const { data: row, error: readError } = await admin.from("admin_pin_credentials").select("*").eq("user_id", userId).maybeSingle();
    if (readError) return json({ error: "Lecture de la sécurité impossible." }, 500);
    if (action === "status") return json({ hasPin: !!row });

    if (action === "reset") {
      if (!row) return json({ error: "Aucun PIN à réinitialiser." }, 409);
      if (!validPin(body.pin)) return json({ error: "Le nouveau PIN doit contenir exactement 4 chiffres." }, 400);
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const hash = await derive(body.pin, salt, ITERATIONS);
      const { error } = await admin.from("admin_pin_credentials").update({
        salt: encode(salt), pin_hash: encode(hash), iterations: ITERATIONS,
        failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString(),
      }).eq("user_id", userId);
      if (error) return json({ error: "Impossible de réinitialiser le PIN." }, 500);
      return json({ ok: true });
    }

    if (action === "enroll") {
      if (row) return json({ error: "Un code PIN existe déjà." }, 409);
      if (!validPin(body.pin)) return json({ error: "Le code doit contenir exactement 4 chiffres." }, 400);
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const hash = await derive(body.pin, salt, ITERATIONS);
      const { error } = await admin.from("admin_pin_credentials").insert({
        user_id: userId, salt: encode(salt), pin_hash: encode(hash), iterations: ITERATIONS,
      });
      if (error) return json({ error: "Impossible d'enregistrer le code PIN." }, 500);
      return json({ ok: true });
    }

    if (action === "verify" || action === "change") {
      const currentPin = action === "verify" ? body.pin : body.currentPin;
      if (!row) return json({ error: "Aucun code PIN n'est encore configuré." }, 409);
      if (!validPin(currentPin)) return json({ error: "Code PIN invalide." }, 400);
      const lockedUntil = row.locked_until ? new Date(row.locked_until).getTime() : 0;
      if (lockedUntil > Date.now()) return json({ error: "Trop de tentatives. Réessayez dans 15 minutes.", locked: true }, 429);
      const candidate = await derive(currentPin, decode(row.salt), row.iterations);
      if (!equal(candidate, decode(row.pin_hash))) {
      const { data: failure, error: failureError } = await admin.rpc("register_admin_pin_failure", { p_user_id: userId });
      if (failureError || !failure) return json({ error: "Enregistrement de la tentative impossible." }, 500);
      const locked = !!failure.locked_until && new Date(failure.locked_until).getTime() > Date.now();
      return json({ error: locked ? "Trop de tentatives. Réessayez dans 15 minutes." : "Code PIN incorrect.", locked }, locked ? 429 : 401);
      }
      if (action === "change" && !validPin(body.newPin)) {
        return json({ error: "Le nouveau code doit contenir exactement 4 chiffres." }, 400);
      }
      const { data: resetOk, error: resetError } = await admin.rpc("admin_pin_reset_failures", { p_user_id: userId });
      if (resetError) return json({ error: "Impossible de réinitialiser le compteur de sécurité." }, 500);
      if (resetOk !== true) return json({ error: "Trop de tentatives. Réessayez dans 15 minutes.", locked: true }, 429);
      if (action === "verify") return json({ ok: true });
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const hash = await derive(body.newPin, salt, ITERATIONS);
      const { error } = await admin.from("admin_pin_credentials").update({
        salt: encode(salt), pin_hash: encode(hash), iterations: ITERATIONS,
        failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString(),
      }).eq("user_id", userId);
      if (error) return json({ error: "Impossible de modifier le code PIN." }, 500);
      return json({ ok: true });
    }
    return json({ error: "Action inconnue." }, 400);
  } catch (_error) {
    return json({ error: "Une erreur interne est survenue." }, 500);
  }
});