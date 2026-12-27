import { createClient } from "@supabase/supabase-js";
import { Capacitor, CapacitorHttp } from "@capacitor/core";

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

// Utiliser le client HTTP natif sur Android/iOS pour éviter les différences de WebView.
const nativeSupabaseFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const apiBase = SUPABASE_URL.endsWith("/") ? SUPABASE_URL.slice(0, -1) : SUPABASE_URL;
  if (!request.url.startsWith(apiBase + "/") || !Capacitor.isNativePlatform()) {
    return fetch(request);
  }
  if (request.signal.aborted) throw new DOMException("La requête a été annulée.", "AbortError");
  const method = request.method.toUpperCase();
  const contentType = request.headers.get("content-type") || "";
  const simpleBody = !request.body || contentType.startsWith("application/json") || contentType.startsWith("application/x-www-form-urlencoded") || contentType.startsWith("text/");
  if (!["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(method) || !simpleBody) {
    return fetch(request);
  }
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    if (["host", "content-length", "connection", "accept-encoding", "origin", "referer"].includes(key.toLowerCase())) return;
    headers[key] = value;
  });
  if (!headers.apikey && SUPABASE_ANON_KEY) headers.apikey = SUPABASE_ANON_KEY;
  const body = ["GET", "HEAD", "OPTIONS"].includes(method) ? undefined : await request.clone().text();
  try {
    const response = await CapacitorHttp.request({
      url: request.url, method, headers,
      ...(body !== undefined ? { data: body } : {}),
      responseType: "text", connectTimeout: 25000, readTimeout: 30000,
    });
    const responseHeaders = new Headers();
    Object.entries(response.headers ?? {}).forEach(([key, value]) => {
      if (value != null) responseHeaders.set(key, String(value));
    });
    const data = response.data;
    const responseBody = method === "HEAD" || [204, 205, 304].includes(response.status)
      ? null
      : typeof data === "string" ? data : data == null ? "" : JSON.stringify(data);
    return new Response(responseBody, { status: response.status, headers: responseHeaders });
  } catch (error) {
    // Si le transport natif échoue (pont Capacitor, DNS ou TLS), tenter le
    // transport WebView avant de déclarer la connexion impossible.
    if (request.signal.aborted) throw error;
    console.warn("[NEXO GESTION] Transport HTTP natif indisponible ; nouvel essai via WebView.", error);
    return fetch(request);
  }
};

// Supabase peut temporairement répondre par une erreur 5xx pendant la connexion
// ou le renouvellement du jeton. Safari peut aussi interrompre une requête réseau.
// On retente une seule fois ces requêtes d'authentification, sans relancer les erreurs 4xx.
const fetchWithAuthRetry: typeof fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const isAuthTokenRequest = url.includes("/auth/v1/token");

  if (!isAuthTokenRequest) {
    return nativeSupabaseFetch(input, init);
  }

  let lastNetworkError: unknown;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, 800));
    }

    try {
      const response = await nativeSupabaseFetch(input, init);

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
