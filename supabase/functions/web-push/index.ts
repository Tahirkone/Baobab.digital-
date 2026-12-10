import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";
import webpush from "npm:web-push@3.6.7";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const VAPID_SUBJECT = "https://cyber-client-preview.konetahir10.workers.dev";

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json",
};

// The Supabase Edge gateway validates the JWT signature before this handler
// because this function is deployed with verify_jwt=true. The database webhook
// uses the legacy service-role JWT, which may differ from the current API key
// stored in the function environment after key rotation.
function hasVerifiedServiceRole(req: Request): boolean {
  const authorization = req.headers.get("authorization") || "";
  const token = authorization.match(/^Bearer\\s+(.+)$/i)?.[1];
  if (!token) return false;
  try {
    const payload = token.split(".")[1];
    if (!payload) return false;
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
    const claims = JSON.parse(decoded);
    const projectRef = new URL(SUPABASE_URL).hostname.split(".")[0];
    return claims?.iss === "supabase" && claims?.role === "service_role" && claims?.ref === projectRef;
  } catch {
    return false;
  }
}

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

async function getOrCreateVapidKeys() {
  const { data: existing, error: readError } = await admin
    .from("web_push_server_keys")
    .select("public_key,private_key,subject")
    .eq("id", 1)
    .maybeSingle();
  if (readError) throw readError;
  if (existing) return existing;

  const generated = webpush.generateVAPIDKeys();
  const { error: insertError } = await admin.from("web_push_server_keys").insert({
    id: 1,
    public_key: generated.publicKey,
    private_key: generated.privateKey,
    subject: VAPID_SUBJECT,
  });
  if (insertError && insertError.code !== "23505") throw insertError;

  const { data: saved, error: savedError } = await admin
    .from("web_push_server_keys")
    .select("public_key,private_key,subject")
    .eq("id", 1)
    .single();
  if (savedError || !saved) throw savedError ?? new Error("VAPID keys could not be stored.");
  return saved;
}

function base64url(value: string | Uint8Array) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\\+/g, "-").replace(/\\//g, "_");
}

function pemBytes(pem: string) {
  const clean = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\\s/g, "");
  const binary = atob(clean);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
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
  const signature = new Uint8Array(await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned),
  ));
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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  if (req.method === "GET") {
    const authorization = req.headers.get("authorization");
    if (!authorization) return reply(401, { error: "Authentication required." });

    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return reply(401, { error: "Invalid session." });

    try {
      const keys = await getOrCreateVapidKeys();
      return reply(200, { publicKey: keys.public_key });
    } catch (error) {
      console.error("Web Push configuration error:", error);
      return reply(503, { error: "Web Push is not ready yet." });
    }
  }

  if (req.method === "POST") {
    // The gateway has verified the JWT signature; only the project's service_role
    // token is allowed to invoke the database-webhook dispatch path.
    if (!SERVICE_ROLE_KEY || !hasVerifiedServiceRole(req)) {
      return reply(401, { error: "Webhook authentication failed." });
    }

    let payload: any;
    try {
      payload = await req.json();
    } catch {
      return reply(400, { error: "Invalid webhook payload." });
    }

    if (payload?.type !== "INSERT" || payload?.table !== "notifications") {
      return reply(202, { ignored: true });
    }

    const notification = payload.record;
    const userId = notification?.user_id;
    if (!userId) return reply(202, { ignored: true });

    try {
      const [{ data: profile, error: profileError }, keysResult] = await Promise.all([
        admin.from("profiles").select("role").eq("id", userId).maybeSingle(),
        getOrCreateVapidKeys(),
      ]);
      if (profileError) throw profileError;
      if (!profile) return reply(202, { ignored: true });

      const appId = profile.role === "admin" ? "gestion" : "client";
      const [{ data: subscriptions, error: subscriptionsError }, { data: androidTokens, error: tokenError }] = await Promise.all([
        admin.from("web_push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id", userId).eq("app_id", appId),
        appId === "client"
          ? admin.from("push_tokens").select("token").eq("user_id", userId).eq("platform", "android")
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (subscriptionsError) throw subscriptionsError;
      if (tokenError) throw tokenError;

      const { count, error: countError } = await admin
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .is("read_at", null);
      if (countError) throw countError;

      const title = notification.title || (appId === "gestion" ? "CYBER GESTION" : "CYBER CLIENT");
      const body = notification.body || "Vous avez une nouvelle activité sur CYBER.";
      let webSent = 0;
      let webExpired = 0;
      let webFailed = 0;

      if (subscriptions?.length) {
        webpush.setVapidDetails(keysResult.subject, keysResult.public_key, keysResult.private_key);
        const message = {
          title, body, url: "/",
          badgeCount: count ?? 0,
          notificationId: notification.id,
          tag: notification.id || "cyber-notification",
        };
        const results = await Promise.all(subscriptions.map(async (subscription: any) => {
          try {
            await webpush.sendNotification(
              { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
              JSON.stringify(message),
              { TTL: 60 * 60, urgency: "normal" },
            );
            return "sent";
          } catch (error: any) {
            const statusCode = Number(error?.statusCode || error?.status || 0);
            if (statusCode === 404 || statusCode === 410) {
              await admin.from("web_push_subscriptions").delete().eq("id", subscription.id);
              return "expired";
            }
            console.error("Web Push delivery failed:", statusCode, error?.message || error);
            return "failed";
          }
        }));
        webSent = results.filter((result) => result === "sent").length;
        webExpired = results.filter((result) => result === "expired").length;
        webFailed = results.filter((result) => result === "failed").length;
      }

      // Native Android delivery is optional until both Firebase credentials are configured.
      // It is scoped to the notification owner, never broadcast to every registered device.
      let fcmSent = 0;
      let fcmFailed = 0;
      const firebaseJson = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");
      if (appId === "client" && firebaseJson && androidTokens?.length) {
        try {
          const account = JSON.parse(firebaseJson);
          const accessToken = await firebaseAccessToken(account);
          const results = await Promise.all(androidTokens.map(async (row: any) => {
            const response = await fetch(
              `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`,
              {
                method: "POST",
                headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
                body: JSON.stringify({
                  message: {
                    token: row.token,
                    notification: { title, body },
                    data: {
                      type: String(notification.type || "general"),
                      order_id: String(notification.order_id || ""),
                      notification_id: String(notification.id || ""),
                    },
                    android: { priority: "HIGH" },
                  },
                }),
              },
            );
            if (response.ok) return "sent";
            const details = await response.json().catch(() => ({}));
            const errorText = JSON.stringify(details);
            if (response.status === 404 || errorText.includes("UNREGISTERED")) {
              await admin.from("push_tokens").delete().eq("user_id", userId).eq("token", row.token);
            }
            console.error("Firebase notification failed:", response.status, errorText.slice(0, 400));
            return "failed";
          }));
          fcmSent = results.filter((result) => result === "sent").length;
          fcmFailed = results.filter((result) => result === "failed").length;
        } catch (error) {
          console.error("Firebase push configuration error:", error);
          fcmFailed = androidTokens.length;
        }
      }

      return reply(200, {
        app: appId,
        web: { sent: webSent, expired: webExpired, failed: webFailed },
        android: { sent: fcmSent, failed: fcmFailed, configured: !!firebaseJson },
      });
    } catch (error) {
      console.error("Web Push dispatch error:", error);
      return reply(500, { error: "Unable to dispatch Web Push notification." });
    }
  }

  return reply(405, { error: "Method not allowed." });
});
