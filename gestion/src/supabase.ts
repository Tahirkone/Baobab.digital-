import { supabase as sb, SUPABASE_URL, SUPABASE_ANON_KEY } from "./lib/supabase";

export { sb, SUPABASE_URL, SUPABASE_ANON_KEY };
const phoneEmail = (phone: string) => {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 6 || digits.length > 15) throw new Error("Numéro de téléphone invalide.");
  return `client-${digits}@phone.cyber.invalid`;
};

const phoneEmailCandidates = (phone: string) => {
  const digits = phone.replace(/\D/g, "");
  const variants = digits.startsWith("226") && digits.length === 11
    ? [digits, digits.slice(3)]
    : digits.length === 8
      ? [digits, "226" + digits]
      : [digits];
  const collaboratorEmails = variants.map((value) => `collaborator-${value}@phone.cyber.invalid`);
  const agencyEmails = variants.map((value) => `agency-${value}@phone.cyber.invalid`);
  const clientEmails = variants.map((value) => `client-${value}@phone.cyber.invalid`);
  return [...new Set([...collaboratorEmails, ...agencyEmails, ...clientEmails])];
};

export async function signIn(identifier: string, password: string) {
  const value = identifier.trim();
  if (value.includes("@")) {
    return sb.auth.signInWithPassword({ email: value.toLowerCase(), password });
  }
  const emails = phoneEmailCandidates(value);
  let result = await sb.auth.signInWithPassword({ email: emails[0], password });
  for (const email of emails.slice(1)) {
    if (!result.error || !/invalid login credentials/i.test(result.error.message)) break;
    result = await sb.auth.signInWithPassword({ email, password });
  }
  return result;
}

export async function signUpWithEmail(email: string, phone: string, password: string, first: string, last: string) {
  if (password.length < 8) return { data: { user: null, session: null }, error: new Error("Le mot de passe doit contenir au moins 8 caractères.") };
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 6 || digits.length > 15) return { data: { user: null, session: null }, error: new Error("Numéro de téléphone invalide.") };
  return sb.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: { data: { phone: phone.trim(), first_name: first.trim(), last_name: last.trim(), role: "client" } },
  });
}

export async function signUp(phone: string, password: string, first: string, last: string) {
  if (password.length < 6) return { data: { user: null, session: null }, error: new Error("Le mot de passe doit contenir au moins 6 caractères.") };
  return sb.auth.signUp({
    email: phoneEmail(phone),
    password,
    options: { data: { phone: phone.trim(), first_name: first.trim(), last_name: last.trim(), role: "client" } },
  });
}

export async function me() {
  const { data: { user }, error } = await sb.auth.getUser();
  if (error || !user) return null;

  // Lire le rôle du profil de l'utilisateur connecté directement.
  // Cela évite de dépendre de la résolution RPC is_admin() dans le cache PostgREST.
  const { data: profile, error: profileError } = await sb
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) throw profileError;

  return {
    id: user.id,
    role: profile?.role === "admin" ? "admin" : profile?.role === "collaborator" ? "collaborator" : profile?.role === "agency" ? "agency" : "client",
    email: user.email ?? null,
    phone: user.user_metadata?.phone ?? null,
    first_name: user.user_metadata?.first_name ?? null,
    last_name: user.user_metadata?.last_name ?? null,
  };
}

export async function savePushToken(token: string, userId: string) {
  const { error } = await sb.from("push_tokens").upsert(
    { user_id: userId, token, platform: "android" },
    { onConflict: "user_id,token" },
  );
  if (error) throw error;
}

export async function removePushToken(token: string, userId: string) {
  const { error } = await sb.from("push_tokens").delete().eq("user_id", userId).eq("token", token);
  if (error) throw error;
}

export async function getSettings() {
  const { data, error } = await sb.from("app_settings").select("*").eq("id", 1).maybeSingle();
  if (error) throw error;
  return data ?? {};
}

export async function downloadUrl(path: string, bucket = "order-files") {
  const { data, error } = await sb.storage.from(bucket).createSignedUrl(path, 60 * 10);
  if (error) throw error;
  return data.signedUrl;
}

export function checkFile(file: File) {
  const max = 10 * 1024 * 1024;
  const allowed = [
    "application/pdf", "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "image/jpeg", "image/png", "image/webp", "image/heic",
    "text/plain", "audio/webm", "audio/mp4", "audio/mpeg",
  ];
  if (file.size <= 0 || file.size > max) throw new Error("Le fichier doit faire moins de 10 Mo.");
  if (file.type && !allowed.includes(file.type)) throw new Error("Format de fichier non pris en charge.");
  return true;
}

function base64UrlToUint8Array(value: string): Uint8Array {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

export async function hasWebPushSubscription(userId: string, appId: "client" | "gestion" = "gestion"): Promise<boolean> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return false;
  if (Notification.permission !== "granted") return false;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return false;
  const { data, error } = await sb.from("web_push_subscriptions")
    .select("id").eq("user_id", userId).eq("app_id", appId).eq("endpoint", subscription.endpoint).maybeSingle();
  if (error) throw error;
  return !!data;
}

export async function registerWebPush(userId: string, appId: "client" | "gestion"): Promise<void> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    throw new Error("Les notifications push ne sont pas prises en charge par ce navigateur.");
  }

  const isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const installed = window.matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (isAppleMobile && !installed) {
    throw new Error("Sur iPhone, ouvrez CYBER depuis son icône sur l’écran d’accueil, pas depuis l’onglet Safari.");
  }

  // Demander l'autorisation immédiatement depuis le clic de l'utilisateur (exigence iOS).
  let permission = Notification.permission;
  if (permission === "default") permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Autorisation refusée. Activez les notifications CYBER dans les réglages de votre iPhone.");
  }

  const { data: { session }, error: sessionError } = await sb.auth.getSession();
  if (sessionError || !session?.access_token) throw new Error("Votre session a expiré. Reconnectez-vous.");

  const configResponse = await fetch(SUPABASE_URL + "/functions/v1/web-push", {
    method: "GET",
    headers: { Authorization: "Bearer " + session.access_token, apikey: SUPABASE_ANON_KEY },
    cache: "no-store",
  });
  const config = await configResponse.json().catch(() => ({})) as { publicKey?: string; error?: string };
  if (!configResponse.ok || !config.publicKey) {
    throw new Error(config.error || "Le service de notifications n’est pas encore activé côté serveur.");
  }

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToUint8Array(config.publicKey),
    });
  }

  const serialized = subscription.toJSON();
  if (!serialized.keys?.p256dh || !serialized.keys?.auth) {
    throw new Error("Le navigateur n’a pas fourni les clés de notification nécessaires.");
  }

  const { error } = await sb.from("web_push_subscriptions").upsert({
    user_id: userId,
    app_id: appId,
    endpoint: subscription.endpoint,
    p256dh: serialized.keys.p256dh,
    auth: serialized.keys.auth,
    expiration_time: subscription.expirationTime ? new Date(subscription.expirationTime).toISOString() : null,
    updated_at: new Date().toISOString(),
  }, { onConflict: "endpoint" });
  if (error) throw error;
}

export async function unregisterWebPush(userId: string, appId: "client" | "gestion" = "gestion"): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  const { error } = await sb.from("web_push_subscriptions").delete()
    .eq("user_id", userId).eq("app_id", appId).eq("endpoint", subscription.endpoint);
  if (error) throw error;
  await subscription.unsubscribe();
}
