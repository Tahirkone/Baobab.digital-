import { supabase as sb, SUPABASE_URL, SUPABASE_ANON_KEY, resolveSupabaseUrl } from "./lib/supabase";

export { sb };
export { SUPABASE_URL, SUPABASE_ANON_KEY, resolveSupabaseUrl } from "./lib/supabase";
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
  return [...new Set(variants)].map((value) => `client-${value}@phone.cyber.invalid`);
};

export async function signIn(phone: string, password: string) {
  const emails = phoneEmailCandidates(phone);
  let result = await sb.auth.signInWithPassword({ email: emails[0], password });
  for (const email of emails.slice(1)) {
    if (!result.error || !/invalid login credentials/i.test(result.error.message)) break;
    result = await sb.auth.signInWithPassword({ email, password });
  }
  return result;
}

export async function signUp(phone: string, password: string, first: string, last: string, referralCode = "") {
  if (password.length < 6) return { data: { user: null, session: null }, error: new Error("Le mot de passe doit contenir au moins 6 caractères.") };
  return sb.auth.signUp({
    email: phoneEmail(phone),
    password,
    options: { data: { phone: phone.trim(), first_name: first.trim(), last_name: last.trim(), role: "client", ...(referralCode ? { referral_code: referralCode.trim().toUpperCase() } : {}) } },
  });
}

export async function me() {
  // La session est déjà conservée sur l'appareil : la lire localement évite
  // un aller-retour réseau supplémentaire à chaque réouverture de l'application.
  const { data: { session }, error } = await sb.auth.getSession();
  if (error || !session?.user) return null;
  const user = session.user;
  const { data, error: profileError } = await sb.from("profiles").select("*").eq("id", user.id).maybeSingle();
  if (profileError) throw profileError;
  return data ?? {
    id: user.id,
    role: user.app_metadata?.role === "admin" ? "admin" : "client",
    phone: user.user_metadata?.phone ?? null,
    first_name: user.user_metadata?.first_name ?? null,
    last_name: user.user_metadata?.last_name ?? null,
  };
}

export async function registerNativePush(userId: string): Promise<string> {
  const { PushNotifications } = await import("@capacitor/push-notifications");
  const permission = await PushNotifications.requestPermissions();
  if (permission.receive !== "granted") throw new Error("Autorisation des notifications refusée.");

  let registrationHandle: { remove: () => Promise<void> } | undefined;
  let errorHandle: { remove: () => Promise<void> } | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const token = await new Promise<string>(async (resolve, reject) => {
      registrationHandle = await PushNotifications.addListener("registration", (result) => resolve(result.value));
      errorHandle = await PushNotifications.addListener("registrationError", (error) => reject(new Error(error.error || "L’enregistrement des notifications Android a échoué.")));
      timeout = setTimeout(() => reject(new Error("Le service de notifications n’a pas répondu. Vérifiez votre connexion puis réessayez.")), 15000);
      try { await PushNotifications.register(); } catch (error) { reject(error); }
    });
    await savePushToken(token, userId);
    localStorage.setItem("cyber_push_token_" + userId, token);
    return token;
  } finally {
    if (timeout) clearTimeout(timeout);
    await Promise.all([registrationHandle?.remove(), errorHandle?.remove()].filter(Boolean));
  }
}

export async function savePushToken(token: string, userId: string) {
  // La base existante ne garantit pas encore une contrainte unique sur (user_id, token).
  const { data: existing, error: lookupError } = await sb.from("push_tokens")
    .select("token").eq("user_id", userId).eq("token", token).maybeSingle();
  if (lookupError) throw lookupError;
  if (existing) {
    const { error } = await sb.from("push_tokens")
      .update({ platform: "android" }).eq("user_id", userId).eq("token", token);
    if (error) throw error;
  } else {
    const { error } = await sb.from("push_tokens")
      .insert({ user_id: userId, token, platform: "android" });
    if (error) throw error;
  }
}

function base64UrlToUint8Array(value: string): Uint8Array {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

export async function hasWebPushSubscription(userId: string, appId: "client" | "gestion" = "client"): Promise<boolean> {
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

export async function registerWebPush(userId: string, appId: "client" | "gestion" = "client"): Promise<void> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    throw new Error("Les notifications push ne sont pas prises en charge par ce navigateur.");
  }

  const isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const installed = window.matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (isAppleMobile && !installed) {
    throw new Error("Sur iPhone, ajoutez d’abord NEXO à l’écran d’accueil, puis ouvrez l’application depuis son icône.");
  }

  // iOS exige que la demande d'autorisation parte directement du clic de l'utilisateur.
  let permission = Notification.permission;
  if (permission === "default") permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Autorisation refusée. Activez les notifications NEXO dans les réglages de votre appareil.");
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
    throw new Error("Le navigateur n’a pas fourni les clés nécessaires aux notifications.");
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

export async function unregisterWebPush(userId: string, appId: "client" | "gestion" = "client"): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  const { error } = await sb.from("web_push_subscriptions").delete()
    .eq("user_id", userId).eq("app_id", appId).eq("endpoint", subscription.endpoint);
  if (error) throw error;
  await subscription.unsubscribe();
}

export async function removePushToken(token: string, userId: string): Promise<void> {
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
