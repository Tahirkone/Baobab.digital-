import { createClient } from "@supabase/supabase-js";

// Les variables Cloudflare restent prioritaires. Les valeurs de secours sont
// celles déjà utilisées par NEXO GESTION et NEXO CLIENT sur le projet existant.
export const SUPABASE_URL =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ||
  "https://viqburwdsjdatystlaxf.supabase.co";

export const SUPABASE_ANON_KEY =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ||
  "sb_publishable_yV-CuI1nBGz0W3cUrIC94w_xqQp_pV9";

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

// Compatibilité avec les modules historiques de l’application Gestion.
export const sb = supabase;
