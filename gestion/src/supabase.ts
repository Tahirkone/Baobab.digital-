import { supabase as sb } from "./lib/supabase";

export { sb };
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
    role: profile?.role === "admin" ? "admin" : "client",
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

// Public Supabase browser configuration used by authenticated management edge-function calls.
export const SUPABASE_URL = "https://viqburwdsjdatystlaxf.supabase.co";
export const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdWIiLCJyZWYiOiJ2aXFidXJ3ZHNzamRhdHlzdGxheGYiLCJyb2xlIjoiYW5vbiIsImlhdCI6MTc5NTg2MzM1MywiZXhwIjoyMTExNDM5MzUzfQ.AplN0hgk0lqUL73HVhccB0kGBCSNZ2OwTn1RBlMCKps";
