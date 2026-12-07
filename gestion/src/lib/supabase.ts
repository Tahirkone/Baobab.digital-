import { createClient } from "@supabase/supabase-js";

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

// Supabase peut temporairement répondre par une erreur 5xx pendant la connexion
// ou le renouvellement du jeton. Safari peut aussi interrompre une requête réseau.
// On retente une seule fois ces requêtes d'authentification, sans relancer les erreurs 4xx.
const fetchWithAuthRetry: typeof fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const isAuthTokenRequest = url.includes("/auth/v1/token");

  if (!isAuthTokenRequest) {
    return fetch(input, init);
  }

  let lastNetworkError: unknown;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, 800));
    }

    try {
      const response = await fetch(input, init);

      // Retry uniquement les erreurs serveur temporaires (500–599).
      // Les erreurs 400/401/403 ne sont pas réessayées : elles nécessitent
      // une correction des identifiants, des droits ou de la session.
      if (response.status < 500 || response.status > 599 || attempt === 1) {
        return response;
      }
    } catch (error) {
      lastNetworkError = error;

      if (attempt === 1) {
        throw new Error(
          "Connexion au serveur impossible après une nouvelle tentative. Vérifiez Internet puis réessayez."
        );
      }
    }
  }

  if (lastNetworkError) {
    throw new Error(
      "Connexion au serveur impossible après une nouvelle tentative. Vérifiez Internet puis réessayez."
    );
  }

  throw new Error("Le serveur d'authentification ne répond pas. Réessayez dans quelques instants.");
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  global: { fetch: fetchWithAuthRetry },
});
