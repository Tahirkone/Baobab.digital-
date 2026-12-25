import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function base64url(value: string | Uint8Array) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function pemBytes(pem: string) {
  const clean = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const binary = atob(clean);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function firebaseAccessToken(account: any) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(JSON.stringify({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = header + "." + claims;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemBytes(account.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)));
  const assertion = unsigned + "." + base64url(signature);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const result = await response.json();
  if (!response.ok || !result.access_token) throw new Error("Authentification Firebase impossible.");
  return result.access_token as string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: cors });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const accountJson = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");
    if (!supabaseUrl || !anonKey || !serviceKey || !accountJson) {
      return Response.json({ error: "Configuration des notifications incomplète." }, { status: 503, headers: cors });
    }

    const authorization = req.headers.get("Authorization") || "";
    if (!authorization.startsWith("Bearer ")) return Response.json({ error: "Authentification requise." }, { status: 401, headers: cors });
    const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authorization } } });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) return Response.json({ error: "Session invalide." }, { status: 401, headers: cors });

    const adminClient = createClient(supabaseUrl, serviceKey);
    const { data: profile, error: profileError } = await adminClient
      .from("profiles").select("role").eq("id", authData.user.id).maybeSingle();
    if (profileError || profile?.role !== "admin") return Response.json({ error: "Accès réservé à l'administration." }, { status: 403, headers: cors });

    const body = await req.json();
    const title = String(body.title || "").trim().slice(0, 80);
    const messageBody = String(body.body || "").trim().slice(0, 180);
    if (!title || !messageBody) return Response.json({ error: "Titre et message obligatoires." }, { status: 400, headers: cors });

    const account = JSON.parse(accountJson);
    const accessToken = await firebaseAccessToken(account);
    const { data: rows, error: tokensError } = await adminClient
      .from("push_tokens").select("token").eq("platform", "android");
    if (tokensError) throw new Error("Impossible de lire les appareils enregistrés.");

    const tokens = [...new Set((rows || []).map((row: any) => row.token).filter(Boolean))];
    let sent = 0;
    let failed = 0;
    for (const token of tokens) {
      const response = await fetch(
        `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`,
        {
          method: "POST",
          headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
          body: JSON.stringify({
            message: {
              token,
              notification: { title, body: messageBody },
              data: { type: String(body.type || "general").slice(0, 40) },
              android: { priority: "HIGH" },
            },
          }),
        },
      );
      if (response.ok) sent++;
      else failed++;
    }
    return Response.json({ sent, failed, total: tokens.length }, { headers: cors });
  } catch (error) {
    console.error("send-push:", error);
    return Response.json({ error: "Envoi impossible. Vérifiez la configuration du service." }, { status: 500, headers: cors });
  }
});
