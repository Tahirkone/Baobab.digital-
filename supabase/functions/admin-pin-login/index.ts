import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const ADMIN_ID = "f2f6265d-21fa-43bf-a510-db72d4ae4e12";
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
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return json({ error: "Configuration serveur incomplète." }, 500);
    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: profile, error: profileError } = await admin.from("profiles").select("role").eq("id", ADMIN_ID).maybeSingle();
    if (profileError || profile?.role !== "admin") return json({ error: "Compte administrateur indisponible." }, 503);
    const { data: row, error: readError } = await admin.from("admin_pin_credentials").select("*").eq("user_id", ADMIN_ID).maybeSingle();
    if (readError) return json({ error: "Vérification de sécurité impossible." }, 500);
    if (!row) return json({ error: "Le PIN administrateur doit d'abord être créé depuis une session administrateur déjà ouverte." }, 409);

    const body = await req.json().catch(() => ({}));
    const pin = body?.pin;
    if (typeof pin !== "string" || !/^\d{4}$/.test(pin)) return json({ error: "Saisissez les 4 chiffres du PIN." }, 400);
    const lockedUntil = row.locked_until ? new Date(row.locked_until).getTime() : 0;
    if (lockedUntil > Date.now()) return json({ error: "Trop de tentatives. Réessayez dans 15 minutes.", locked: true }, 429);

    const candidate = await derive(pin, decode(row.salt), Number(row.iterations));
    if (!equal(candidate, decode(row.pin_hash))) {
      const attempts = Number(row.failed_attempts || 0) + 1;
      const lock = attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
      await admin.from("admin_pin_credentials").update({
        failed_attempts: lock ? 0 : attempts, locked_until: lock, updated_at: new Date().toISOString(),
      }).eq("user_id", ADMIN_ID);
      return json({ error: lock ? "Trop de tentatives. Réessayez dans 15 minutes." : "Code PIN incorrect.", locked: !!lock }, lock ? 429 : 401);
    }

    await admin.from("admin_pin_credentials").update({
      failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString(),
    }).eq("user_id", ADMIN_ID);
    const { data: authUser, error: userError } = await admin.auth.admin.getUserById(ADMIN_ID);
    if (userError || !authUser.user?.email) return json({ error: "Compte administrateur introuvable." }, 500);
    const { data: link, error: linkError } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email: authUser.user.email,
    });
    if (linkError || !link.properties?.hashed_token) return json({ error: "Impossible d'ouvrir la session administrateur." }, 500);
    return json({ token_hash: link.properties.hashed_token });
  } catch (_error) {
    return json({ error: "Une erreur interne est survenue." }, 500);
  }
});
