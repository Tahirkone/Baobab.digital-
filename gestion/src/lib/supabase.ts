import { createClient } from "@supabase/supabase-js";

// Configuration identique à NEXO GESTION historique et à NEXO GESTION V2.
// On évite qu'une variable Cloudflare ancienne ou différente dirige la
// prévisualisation vers un autre projet Supabase.
export const SUPABASE_URL = "https://viqburwdsjdatystlaxf.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable_yV-CuI1nBGz0W3cUrIC94w_xqQp_pV9";

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

// Compatibilité avec les modules historiques de l’application Gestion.
export const sb = supabase;
