import { createClient } from "@supabase/supabase-js";

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

// Safari/iOS peut parfois interrompre la première requête réseau d'authentification
// avec un simple « Load failed ». On retente une seule fois la connexion par mot de passe.
const fetchWithAuthRetry: typeof fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const isPasswordLogin = url.includes("/auth/v1/token") && url.includes("grant_type=password");
  try {
    return await fetch(input, init);
  } catch (firstError) {
    if (!isPasswordLogin) throw firstError;
    await new Promise((resolve) => setTimeout(resolve, 800));
    try {
      return await fetch(input, init);
    } catch {
      throw new Error("Connexion au serveur impossible. Vérifiez votre connexion Internet puis réessayez.");
    }
  }
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  global: { fetch: fetchWithAuthRetry },
});
