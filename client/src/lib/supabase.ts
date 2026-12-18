import { createClient } from "@supabase/supabase-js";

const DIRECT_SUPABASE_URL = "https://viqburwdsjdatystlaxf.supabase.co";
export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || DIRECT_SUPABASE_URL).replace(/\\/+$/, "");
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

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});
