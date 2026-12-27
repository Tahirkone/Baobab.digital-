import { createClient } from "@supabase/supabase-js";
import { Capacitor, CapacitorHttp } from "@capacitor/core";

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
const supabaseFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const requestUrl = request.url;
  if (!requestUrl.startsWith(SUPABASE_URL + "/")) return fetch(request);
  if (!Capacitor.isNativePlatform()) return fetch(request);
  if (request.signal.aborted) throw new DOMException("La requête a été annulée.", "AbortError");

  const method = request.method.toUpperCase();
  const contentType = request.headers.get("content-type") || "";
  // Les requêtes Supabase REST/Auth sont simples (JSON ou sans corps) :
  // les envoyer directement par le réseau Android natif évite les différences
  // de WebView entre fabricants. Les uploads binaires/FormData restent sur fetch.
  const simpleBody = !request.body || /^(application\/json|application\/x-www-form-urlencoded|text\/)/i.test(contentType);
  if (!["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(method) || !simpleBody) {
    return fetch(request);
  }

  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    const normalized = key.toLowerCase();
    if (["host", "content-length", "connection", "accept-encoding", "origin", "referer"].includes(normalized)) return;
    headers[key] = value;
  });
  if (!headers.apikey) headers.apikey = SUPABASE_ANON_KEY;

  const body = ["GET", "HEAD", "OPTIONS"].includes(method) ? undefined : await request.clone().text();
  const nativeResponse = await CapacitorHttp.request({
    url: requestUrl,
    method,
    headers,
    ...(body !== undefined ? { data: body } : {}),
    responseType: "text",
    connectTimeout: 25000,
    readTimeout: 30000,
  });

  const responseHeaders = new Headers();
  Object.entries(nativeResponse.headers ?? {}).forEach(([key, value]) => {
    if (value != null) responseHeaders.set(key, String(value));
  });
  const responseData = nativeResponse.data;
  const responseBody = method === "HEAD" || [204, 205, 304].includes(nativeResponse.status)
    ? null
    : typeof responseData === "string"
      ? responseData
      : responseData == null
        ? ""
        : JSON.stringify(responseData);
  return new Response(responseBody, { status: nativeResponse.status, headers: responseHeaders });
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  global: { fetch: supabaseFetch },
});
