import { createClient } from "@supabase/supabase-js";

const DIRECT_SUPABASE_URL = "https://viqburwdsjdatystlaxf.supabase.co";
export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || DIRECT_SUPABASE_URL).replace(/\/+$/, "");
export const SUPABASE_ANON_KEY = "sb_publishable_yV-CuI1nBGz0W3cUrIC94w_xqQp_pV9";

// Les URL déjà enregistrées dans la base sont redirigées vers le relais Cloudflare.
export function resolveSupabaseUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value === DIRECT_SUPABASE_URL) return SUPABASE_URL;
  if (value.startsWith(DIRECT_SUPABASE_URL + "/")) {
    return SUPABASE_URL + value.slice(DIRECT_SUPABASE_URL.length);
  }
  return value;
}

// Garantit la présence de la clé publique sur chaque requête REST/Auth/Storage
// vers Supabase, y compris dans le WebView Android/Capacitor.
const supabaseFetch: typeof fetch = (input, init) => {
  const requestUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  if (!requestUrl.startsWith(SUPABASE_URL)) return fetch(input, init);
  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
  if (!headers.has("apikey")) headers.set("apikey", SUPABASE_ANON_KEY);
  return fetch(input, { ...init, headers });
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  global: { fetch: supabaseFetch },
});
