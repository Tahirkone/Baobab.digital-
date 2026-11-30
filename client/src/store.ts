import { useCallback, useEffect, useState } from "react";
import { sb, checkFile } from "./supabase";

export type Status = "nouvelle_demande" | "en_cours" | "terminee" | "annulee";
export type Pay = "aucun" | "non_confirme" | "confirme" | "refuse";
export type Profile = {
  id: string; role: "client" | "admin"; first_name: string | null; last_name: string | null;
  phone: string | null; email: string | null; birth_date?: string | null; sex?: string | null;
  id_document?: string | null; avatar_url?: string | null;
};
export type OrderFile = { id: string; name: string; path: string; kind: "client_upload" | "deliverable" };
export type OrderMessage = { text: string; from: "client" | "admin"; iso: string };
export type Order = {
  id: string; num: string; clientId: string; client: string; phone: string; status: Status; proof?: string | null;
  pay: Pay; payId?: string; total: number; date: string; iso: string; item: string;
  desc: string; files: OrderFile[]; msgs: OrderMessage[]; method: string;
};
export type Service = { id: number; name: string; desc: string; price: number; icon: string; active: boolean };
export type Store = {
  services: Service[]; orders: Order[]; clients: { id: string; name: string; phone: string }[];
  pays: { id: string; amount: number; iso: string }[]; exps: { id: string; amount: number; iso: string }[];
  expenses: { id: string; label: string; amount: number; date: string }[];
  news: { id: string; t: string; b: string; img: string | null; cat: string; status: string; iso: string; likes: number; liked: boolean }[];
  ads: { id: string; title: string; image: string | null; active: boolean }[];
  brand: string; slogan: string; colors: { primary: string; dark: string; accent: string };
  logoUrl: string | null; homePhoto: string | null; welcomeTitle: string; welcomeText: string; welcomeButton: string;
  autoplay: boolean; interval: number; showServices: boolean; showHow: boolean; showContact: boolean;
  cardShape: string; unread: number; recettes: number; depenses: number; months: { label: string; r: number; d: number }[];
};
const defaults: Store = {
  services: [], orders: [], clients: [], pays: [], exps: [], expenses: [], news: [], ads: [],
  brand: "Cyber", slogan: "Vos documents, notre expertise digitale.",
  colors: { primary: "#1E5FE6", dark: "#0B2A6F", accent: "#F5A623" },
  logoUrl: null, homePhoto: null, welcomeTitle: "Bienvenue chez Cyber",
  welcomeText: "Vos CV, lettres et documents, avec soin.", welcomeButton: "Découvrir nos prestations",
  autoplay: true, interval: 4, showServices: true, showHow: true, showContact: true,
  cardShape: "arrondie", unread: 0, recettes: 0, depenses: 0, months: [],
};
export const brand = { name: "Cyber", slogan: "", logo: null as string | null };
export function applyBrand(row: any) {
  if (!row) return;
  brand.name = row.brand_name ?? brand.name;
  brand.slogan = row.slogan ?? "";
  brand.logo = row.logo_url ?? null;
  document.documentElement.style.setProperty("--primary", row.color_primary ?? "#1E5FE6");
  document.documentElement.style.setProperty("--primary-dark", row.color_dark ?? "#0B2A6F");
  document.documentElement.style.setProperty("--accent", row.color_accent ?? "#F5A623");
}
const isoDate = (v: string) => new Date(v).toLocaleDateString("fr-FR");
const upload = async (file: File, folder: string, bucket = "order-files") => {
  checkFile(file);
  const ext = file.name.split(".").pop()?.replace(/[^a-z0-9]/gi, "") || "bin";
  const path = `${folder}/${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage.from(bucket).upload(path, file, { upsert: false, contentType: file.type || undefined });
  if (error) throw error;
  return path;
};
const must = (result: any) => { if (result.error) throw result.error; return result.data; };

async function loadStore(role: string, userId: string): Promise<Store> {
  const admin = role === "admin";
  const [sv, ord, profiles, news, ads, settings, expenses, payments, notifications] = await Promise.all([
    sb.from("services").select("*").order("sort_order"),
    admin ? sb.from("orders").select("*").order("created_at", { ascending: false }) : sb.from("orders").select("*").eq("client_id", userId).order("created_at", { ascending: false }),
    admin ? sb.from("profiles").select("*").eq("role", "client") : Promise.resolve({ data: [], error: null }),
    sb.from("news").select("*").order("published_at", { ascending: false }),
    sb.from("ads").select("*").order("sort_order"),
    sb.from("app_settings").select("*").eq("id", 1).maybeSingle(),
    admin ? sb.from("expenses").select("*").order("expense_date", { ascending: false }) : Promise.resolve({ data: [], error: null }),
    sb.from("payments").select("*"),
    sb.from("notifications").select("id").eq("user_id", userId).is("read_at", null),
  ]);
  for (const r of [sv, ord, profiles, news, ads, settings, expenses, payments, notifications]) if (r.error) throw r.error;
  const orderIds = (ord.data ?? []).map((o: any) => o.id);
  const [items, files, messages, likes] = await Promise.all([
    orderIds.length ? sb.from("order_items").select("*").in("order_id", orderIds) : Promise.resolve({ data: [], error: null }),
    orderIds.length ? sb.from("order_files").select("*").in("order_id", orderIds) : Promise.resolve({ data: [], error: null }),
    orderIds.length ? sb.from("messages").select("*").in("order_id", orderIds).order("created_at") : Promise.resolve({ data: [], error: null }),
    sb.from("news_likes").select("news_id").eq("user_id", userId),
  ]);
  for (const r of [items, files, messages, likes]) if (r.error) throw r.error;
  const payRows = payments.data ?? [];
  const orderRows = ord.data ?? [];
  const profileMap = new Map((profiles.data ?? []).map((p: any) => [p.id, p]));
  const mappedOrders: Order[] = orderRows.map((o: any) => {
    const p: any = profileMap.get(o.client_id);
    const its = (items.data ?? []).filter((x: any) => x.order_id === o.id);
    const fs = (files.data ?? []).filter((x: any) => x.order_id === o.id);
    const ms = (messages.data ?? []).filter((x: any) => x.order_id === o.id);
    const pay = payRows.filter((x: any) => x.order_id === o.id).sort((a: any, b: any) => b.created_at.localeCompare(a.created_at))[0];
    const status: Status = o.status === "annulee" ? "annulee" : (["nouvelle_demande","en_cours","terminee"].includes(o.status) ? o.status : "nouvelle_demande");
    return {
      id: o.id, num: o.number, clientId: o.client_id,
      client: [p?.first_name, p?.last_name].filter(Boolean).join(" ") || p?.phone || "Client",
      phone: p?.phone ?? "", status, pay: pay?.status ?? "aucun", payId: pay?.id,
      total: Number(o.total_fcfa ?? 0), date: isoDate(o.created_at), iso: o.created_at, proof: pay?.proof_path ?? null,
      item: its.map((x: any) => x.name_snapshot).filter(Boolean).join(", ") || "Prestation",
      desc: o.description ?? "", method: pay?.method ?? "—",
      files: fs.map((x: any) => ({ id: x.id, name: x.file_name ?? "Fichier", path: x.storage_path, kind: x.kind })),
      msgs: ms.map((x: any) => ({ text: x.body ?? "", from: x.sender_role === "admin" ? "admin" : "client", iso: x.created_at })),
    };
  });
  const ps = payRows.filter((p: any) => p.status === "confirme").map((p: any) => ({ id: p.id, amount: Number(p.amount_fcfa), iso: p.confirmed_at ?? p.created_at }));
  const ex = (expenses.data ?? []).map((e: any) => ({ id: e.id, label: e.description, amount: Number(e.amount_fcfa), date: e.expense_date, iso: e.expense_date }));
  const st: any = settings.data ?? {};
  const liked = new Set((likes.data ?? []).map((x: any) => x.news_id));
  const ns = (news.data ?? []).map((n: any) => ({ id: n.id, t: n.title, b: n.body ?? "", img: n.image_url, cat: n.category, status: n.status, iso: n.published_at, likes: Number(n.likes_count ?? 0), liked: liked.has(n.id) }));
  return {
    ...defaults,
    services: (sv.data ?? []).map((x: any) => ({ id: x.id, name: x.name, desc: x.short_description ?? "", price: Number(x.indicative_price_fcfa ?? 0), icon: x.icon ?? "📄", active: x.active !== false })),
    orders: mappedOrders,
    clients: (profiles.data ?? []).map((p: any) => ({ id: p.id, name: [p.first_name,p.last_name].filter(Boolean).join(" ") || p.phone || "Client", phone: p.phone ?? "" })),
    pays: ps, exps: ex, expenses: ex,
    news: ns,
    ads: (ads.data ?? []).map((x: any) => ({ id: x.id, title: x.title ?? "Publicité", image: x.image_url, active: x.active !== false })),
    brand: st.brand_name ?? defaults.brand, slogan: st.slogan ?? defaults.slogan,
    colors: { primary: st.color_primary ?? defaults.colors.primary, dark: st.color_dark ?? defaults.colors.dark, accent: st.color_accent ?? defaults.colors.accent },
    logoUrl: st.logo_url ?? null, homePhoto: st.home_photo_url ?? null,
    welcomeTitle: st.welcome_title ?? defaults.welcomeTitle, welcomeText: st.welcome_text ?? defaults.welcomeText,
    welcomeButton: st.welcome_button_label ?? defaults.welcomeButton,
    autoplay: st.ads_autoplay ?? true, interval: st.ads_interval_seconds ?? 4,
    showServices: st.show_services ?? true, showHow: st.show_how_it_works ?? true,
    showContact: st.show_contact ?? true, cardShape: st.card_shape ?? "arrondie",
    unread: notifications.data?.length ?? 0, recettes: ps.reduce((a: number,b: any) => a+b.amount,0),
    depenses: ex.reduce((a: number,b: any) => a+b.amount,0),\n    months: Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (5 - i)); const key = d.toISOString().slice(0, 7); return { label: d.toLocaleDateString("fr-FR", { month: "short" }), r: ps.filter((p: any) => p.iso.slice(0,7) === key).reduce((a: number,p: any) => a+p.amount,0), d: ex.filter((p: any) => p.date.slice(0,7) === key).reduce((a: number,p: any) => a+p.amount,0) }; }),
  };
}
export function useCyber(role: string, userId: string) {
  const [s, setS] = useState<Store>(defaults);
  const [err, setErr] = useState(false);
  const reload = useCallback(async () => {
    try { const next = await loadStore(role, userId); setS(next); setErr(false); applyBrand({
      brand_name: next.brand, slogan: next.slogan, logo_url: next.logoUrl,
      color_primary: next.colors.primary, color_dark: next.colors.dark, color_accent: next.colors.accent,
    }); } catch (e) { console.error("CYBER data load:", e); setErr(true); }
  }, [role, userId]);
  useEffect(() => { let active = true; loadStore(role, userId).then((next) => {
    if (!active) return; setS(next); setErr(false); applyBrand({ brand_name: next.brand, slogan: next.slogan, logo_url: next.logoUrl, color_primary: next.colors.primary, color_dark: next.colors.dark, color_accent: next.colors.accent });
  }).catch((e) => { console.error("CYBER data load:", e); if (active) setErr(true); });
  return () => { active = false; }; }, [role, userId]);
  return { s, reload, err };
}
export async function hashPin(userId: string, pin: string) {
  const bytes = new TextEncoder().encode(userId + ":" + pin);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
import { useCallback, useEffect, useState } from "react";
import { sb, checkFile } from "./supabase";

export type Status = "nouvelle_demande" | "en_cours" | "terminee" | "annulee";
export type Pay = "aucun" | "non_confirme" | "confirme" | "refuse";
export type Profile = {
  id: string; role: "client" | "admin"; first_name: string | null; last_name: string | null;
  phone: string | null; email: string | null; birth_date?: string | null; sex?: string | null;
  id_document?: string | null; avatar_url?: string | null;
};
export type OrderFile = { id: string; name: string; path: string; kind: "client_upload" | "deliverable" };
export type OrderMessage = { text: string; from: "client" | "admin"; iso: string };
export type Order = {
  id: string; num: string; clientId: string; client: string; phone: string; status: Status; proof?: string | null;
  pay: Pay; payId?: string; total: number; date: string; iso: string; item: string;
  desc: string; files: OrderFile[]; msgs: OrderMessage[]; method: string;
};
export type Service = { id: number; name: string; desc: string; price: number; icon: string; active: boolean };
export type Store = {
  services: Service[]; orders: Order[]; clients: { id: string; name: string; phone: string }[];
  pays: { id: string; amount: number; iso: string }[]; exps: { id: string; amount: number; iso: string }[];
  expenses: { id: string; label: string; amount: number; date: string }[];
  news: { id: string; t: string; b: string; img: string | null; cat: string; status: string; iso: string; likes: number; liked: boolean }[];
  ads: { id: string; title: string; image: string | null; active: boolean }[];
  brand: string; slogan: string; colors: { primary: string; dark: string; accent: string };
  logoUrl: string | null; homePhoto: string | null; welcomeTitle: string; welcomeText: string; welcomeButton: string;
  autoplay: boolean; interval: number; showServices: boolean; showHow: boolean; showContact: boolean;
  cardShape: string; unread: number; recettes: number; depenses: number; months: { label: string; r: number; d: number }[];
};
const defaults: Store = {
  services: [], orders: [], clients: [], pays: [], exps: [], expenses: [], news: [], ads: [],
  brand: "Cyber", slogan: "Vos documents, notre expertise digitale.",
  colors: { primary: "#1E5FE6", dark: "#0B2A6F", accent: "#F5A623" },
  logoUrl: null, homePhoto: null, welcomeTitle: "Bienvenue chez Cyber",
  welcomeText: "Vos CV, lettres et documents, avec soin.", welcomeButton: "Découvrir nos prestations",
  autoplay: true, interval: 4, showServices: true, showHow: true, showContact: true,
  cardShape: "arrondie", unread: 0, recettes: 0, depenses: 0, months: [],
};
export const brand = { name: "Cyber", slogan: "", logo: null as string | null };
export function applyBrand(row: any) {
  if (!row) return;
  brand.name = row.brand_name ?? brand.name;
  brand.slogan = row.slogan ?? "";
  brand.logo = row.logo_url ?? null;
  document.documentElement.style.setProperty("--primary", row.color_primary ?? "#1E5FE6");
  document.documentElement.style.setProperty("--primary-dark", row.color_dark ?? "#0B2A6F");
  document.documentElement.style.setProperty("--accent", row.color_accent ?? "#F5A623");
}
const isoDate = (v: string) => new Date(v).toLocaleDateString("fr-FR");
const upload = async (file: File, folder: string) => {
  checkFile(file);
  const ext = file.name.split(".").pop()?.replace(/[^a-z0-9]/gi, "") || "bin";
  const path = `${folder}/${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage.from("order-files").upload(path, file, { upsert: false, contentType: file.type || undefined });
  if (error) throw error;
  return path;
};
const must = (result: any) => { if (result.error) throw result.error; return result.data; };

async function loadStore(role: string, userId: string): Promise<Store> {
  const admin = role === "admin";
  const [sv, ord, profiles, news, ads, settings, expenses, payments, notifications] = await Promise.all([
    sb.from("services").select("*").order("sort_order"),
    admin ? sb.from("orders").select("*").order("created_at", { ascending: false }) : sb.from("orders").select("*").eq("client_id", userId).order("created_at", { ascending: false }),
    admin ? sb.from("profiles").select("*").eq("role", "client") : Promise.resolve({ data: [], error: null }),
    sb.from("news").select("*").order("published_at", { ascending: false }),
    sb.from("ads").select("*").order("sort_order"),
    sb.from("app_settings").select("*").eq("id", 1).maybeSingle(),
    admin ? sb.from("expenses").select("*").order("expense_date", { ascending: false }) : Promise.resolve({ data: [], error: null }),
    sb.from("payments").select("*"),
    sb.from("notifications").select("id").eq("user_id", userId).is("read_at", null),
  ]);
  for (const r of [sv, ord, profiles, news, ads, settings, expenses, payments, notifications]) if (r.error) throw r.error;
  const orderIds = (ord.data ?? []).map((o: any) => o.id);
  const [items, files, messages, likes] = await Promise.all([
    orderIds.length ? sb.from("order_items").select("*").in("order_id", orderIds) : Promise.resolve({ data: [], error: null }),
    orderIds.length ? sb.from("order_files").select("*").in("order_id", orderIds) : Promise.resolve({ data: [], error: null }),
    orderIds.length ? sb.from("messages").select("*").in("order_id", orderIds).order("created_at") : Promise.resolve({ data: [], error: null }),
    sb.from("news_likes").select("news_id").eq("user_id", userId),
  ]);
  for (const r of [items, files, messages, likes]) if (r.error) throw r.error;
  const payRows = payments.data ?? [];
  const orderRows = ord.data ?? [];
  const profileMap = new Map((profiles.data ?? []).map((p: any) => [p.id, p]));
  const mappedOrders: Order[] = orderRows.map((o: any) => {
    const p: any = profileMap.get(o.client_id);
    const its = (items.data ?? []).filter((x: any) => x.order_id === o.id);
    const fs = (files.data ?? []).filter((x: any) => x.order_id === o.id);
    const ms = (messages.data ?? []).filter((x: any) => x.order_id === o.id);
    const pay = payRows.filter((x: any) => x.order_id === o.id).sort((a: any, b: any) => b.created_at.localeCompare(a.created_at))[0];
    const status: Status = o.status === "annulee" ? "annulee" : (["nouvelle_demande","en_cours","terminee"].includes(o.status) ? o.status : "nouvelle_demande");
    return {
      id: o.id, num: o.number, clientId: o.client_id,
      client: [p?.first_name, p?.last_name].filter(Boolean).join(" ") || p?.phone || "Client",
      phone: p?.phone ?? "", status, pay: pay?.status ?? "aucun", payId: pay?.id,
      total: Number(o.total_fcfa ?? 0), date: isoDate(o.created_at), iso: o.created_at, proof: pay?.proof_path ?? null,
      item: its.map((x: any) => x.name_snapshot).filter(Boolean).join(", ") || "Prestation",
      desc: o.description ?? "", method: pay?.method ?? "—",
      files: fs.map((x: any) => ({ id: x.id, name: x.file_name ?? "Fichier", path: x.storage_path, kind: x.kind })),
      msgs: ms.map((x: any) => ({ text: x.body ?? "", from: x.sender_role === "admin" ? "admin" : "client", iso: x.created_at })),
    };
  });
  const ps = payRows.filter((p: any) => p.status === "confirme").map((p: any) => ({ id: p.id, amount: Number(p.amount_fcfa), iso: p.confirmed_at ?? p.created_at }));
  const ex = (expenses.data ?? []).map((e: any) => ({ id: e.id, label: e.description, amount: Number(e.amount_fcfa), date: e.expense_date, iso: e.expense_date }));
  const st: any = settings.data ?? {};
  const liked = new Set((likes.data ?? []).map((x: any) => x.news_id));
  const ns = (news.data ?? []).map((n: any) => ({ id: n.id, t: n.title, b: n.body ?? "", img: n.image_url, cat: n.category, status: n.status, iso: n.published_at, likes: Number(n.likes_count ?? 0), liked: liked.has(n.id) }));
  return {
    ...defaults,
    services: (sv.data ?? []).map((x: any) => ({ id: x.id, name: x.name, desc: x.short_description ?? "", price: Number(x.indicative_price_fcfa ?? 0), icon: x.icon ?? "📄", active: x.active !== false })),
    orders: mappedOrders,
    clients: (profiles.data ?? []).map((p: any) => ({ id: p.id, name: [p.first_name,p.last_name].filter(Boolean).join(" ") || p.phone || "Client", phone: p.phone ?? "" })),
    pays: ps, exps: ex, expenses: ex,
    news: ns,
    ads: (ads.data ?? []).map((x: any) => ({ id: x.id, title: x.title ?? "Publicité", image: x.image_url, active: x.active !== false })),
    brand: st.brand_name ?? defaults.brand, slogan: st.slogan ?? defaults.slogan,
    colors: { primary: st.color_primary ?? defaults.colors.primary, dark: st.color_dark ?? defaults.colors.dark, accent: st.color_accent ?? defaults.colors.accent },
    logoUrl: st.logo_url ?? null, homePhoto: st.home_photo_url ?? null,
    welcomeTitle: st.welcome_title ?? defaults.welcomeTitle, welcomeText: st.welcome_text ?? defaults.welcomeText,
    welcomeButton: st.welcome_button_label ?? defaults.welcomeButton,
    autoplay: st.ads_autoplay ?? true, interval: st.ads_interval_seconds ?? 4,
    showServices: st.show_services ?? true, showHow: st.show_how_it_works ?? true,
    showContact: st.show_contact ?? true, cardShape: st.card_shape ?? "arrondie",
    unread: notifications.data?.length ?? 0, recettes: ps.reduce((a: number,b: any) => a+b.amount,0),
    depenses: ex.reduce((a: number,b: any) => a+b.amount,0),\n    months: Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (5 - i)); const key = d.toISOString().slice(0, 7); return { label: d.toLocaleDateString("fr-FR", { month: "short" }), r: ps.filter((p: any) => p.iso.slice(0,7) === key).reduce((a: number,p: any) => a+p.amount,0), d: ex.filter((p: any) => p.date.slice(0,7) === key).reduce((a: number,p: any) => a+p.amount,0) }; }),
  };
}
export function useCyber(role: string, userId: string) {
  const [s, setS] = useState<Store>(defaults);
  const [err, setErr] = useState(false);
  const reload = useCallback(async () => {
    try { const next = await loadStore(role, userId); setS(next); setErr(false); applyBrand({
      brand_name: next.brand, slogan: next.slogan, logo_url: next.logoUrl,
      color_primary: next.colors.primary, color_dark: next.colors.dark, color_accent: next.colors.accent,
    }); } catch (e) { console.error("CYBER data load:", e); setErr(true); }
  }, [role, userId]);
  useEffect(() => { let active = true; loadStore(role, userId).then((next) => {
    if (!active) return; setS(next); setErr(false); applyBrand({ brand_name: next.brand, slogan: next.slogan, logo_url: next.logoUrl, color_primary: next.colors.primary, color_dark: next.colors.dark, color_accent: next.colors.accent });
  }).catch((e) => { console.error("CYBER data load:", e); if (active) setErr(true); });
  return () => { active = false; }; }, [role, userId]);
  return { s, reload, err };
}
export async function hashPin(userId: string, pin: string) {
  const bytes = new TextEncoder().encode(userId + ":" + pin);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function uploadAndUrl(file: File, folder: string) {
  const path = await upload(file, folder);
  const { data, error } = await sb.storage.from("order-files").createSignedUrl(path, 60 * 60 * 24 * 30);
  if (error) throw error;
  return { path, url: data.signedUrl };
}
async function insertFile(orderId: string, file: File, kind: "client_upload" | "deliverable", userId: string) {
  const path = await upload(file, `orders/${orderId}`);
  const { error } = await sb.from("order_files").insert({ order_id: orderId, uploader_id: userId, kind, file_name: file.name, mime_type: file.type, size_bytes: file.size, storage_path: path });
  if (error) throw error;
}
export const act = {
  logout: () => sb.auth.signOut(),
  like: async (newsId: string, userId: string, liked: boolean) => {
    if (liked) return sb.from("news_likes").delete().eq("news_id", newsId).eq("user_id", userId);
    return sb.from("news_likes").upsert({ news_id: newsId, user_id: userId });
  },
  setAvatar: async (userId: string, file: File) => {
    const path = await upload(file, `profiles/${userId}`);
    const { error } = await sb.from("profiles").update({ avatar_url: path }).eq("id", userId);
    if (error) throw error;
  },
  saveProfile: async (userId: string, values: Record<string, any>) => {
    const { error } = await sb.from("profiles").update(values).eq("id", userId);
    if (error) throw error;
  },
  changePassword: async (password: string) => { const { error } = await sb.auth.updateUser({ password }); if (error) throw error; },
  saveService: async (x: Service | Omit<Service, "id">) => {
    const row = { name: x.name, short_description: x.desc, indicative_price_fcfa: x.price, icon: x.icon, active: x.active };
    const q = ("id" in x && x.id) ? sb.from("services").update(row).eq("id", x.id) : sb.from("services").insert(row);
    const { error } = await q; if (error) throw error;
  },
  decide: (paymentId: string, status: "confirme" | "refuse") => sb.from("payments").update({ status, confirmed_at: status === "confirme" ? new Date().toISOString() : null }).eq("id", paymentId),
  createOrder: async (clientId: string, services: Service[], description: string, total: number) => {
    const { data, error } = await sb.from("orders").insert({ client_id: clientId, description, total_fcfa: total, status: "nouvelle_demande", created_by: "admin" }).select().single();
    if (error) throw error;
    const { error: itemError } = await sb.from("order_items").insert(services.map((x) => ({ order_id: data.id, service_id: x.id, name_snapshot: x.name, unit_price_fcfa: x.price, quantity: 1 })));
    if (itemError) throw itemError;
  },
  setStatus: (orderId: string, status: Status) => sb.from("orders").update({ status, updated_at: new Date().toISOString() }).eq("id", orderId),
  setPrice: (orderId: string, total: number) => sb.from("orders").update({ total_fcfa: total, updated_at: new Date().toISOString() }).eq("id", orderId),
  addFile: insertFile,
  sendMsg: (orderId: string, body: string, role: "client" | "admin", userId: string) => sb.from("messages").insert({ order_id: orderId, body, sender_role: role, sender_id: userId }),
  pay: async (order: Order, method: string, reference: string, proof: File | null, userId: string) => {
    let proof_path: string | null = null;
    if (proof) proof_path = await upload(proof, `payments/${order.id}`, "proofs");
    const { error } = await sb.from("payments").insert({ order_id: order.id, amount_fcfa: order.total, method: method.toLowerCase().includes("orange") ? "orange_money" : "autre", reference: reference || null, proof_path, status: "non_confirme" });
    if (error) throw error;
  },
  placeOrder: async (services: Service[], description: string, userId: string, files: File[]) => {
    if (!services.length) throw new Error("Choisissez au moins une prestation.");
    const total = services.reduce((sum, x) => sum + x.price, 0);
    const { data, error } = await sb.from("orders").insert({ client_id: userId, description, total_fcfa: total, status: "nouvelle_demande", created_by: "client" }).select().single();
    if (error) throw error;
    const { error: itemsError } = await sb.from("order_items").insert(services.map((x) => ({ order_id: data.id, service_id: x.id, name_snapshot: x.name, unit_price_fcfa: x.price, quantity: 1 })));
    if (itemsError) throw itemsError;
    for (const file of files) await insertFile(data.id, file, "client_upload", userId);
  },
  setPhoto: async (file: File) => {
    const path = await upload(file, "brand");
    const { error } = await sb.from("app_settings").update({ home_photo_url: path }).eq("id", 1);
    if (error) throw error;
  },
  saveSettings: (values: Record<string, any>) => sb.from("app_settings").update(values).eq("id", 1),
  saveBrand: async (values: Record<string, any>, logo: File | null) => {
    const row: Record<string, any> = { brand_name: values.brand_name, slogan: values.slogan, color_primary: values.color_primary, color_dark: values.color_dark, color_accent: values.color_accent, show_services: values.show_services, show_how_it_works: values.show_how_it_works, show_contact: values.show_contact, card_shape: values.card_shape };
    if (logo) { const path = await upload(logo, "brand", "vitrine"); row.logo_url = sb.storage.from("vitrine").getPublicUrl(path).data.publicUrl; }
    const { error } = await sb.from("app_settings").update(row).eq("id", 1);
    if (error) throw error;
  },
  saveAdOrder: async (ids: string[]) => { for (let i=0;i<ids.length;i++) { const { error } = await sb.from("ads").update({ sort_order: i }).eq("id", ids[i]); if (error) throw error; } },
  delAd: (id: string) => sb.from("ads").delete().eq("id", id),
  addAd: async (title: string, file: File) => { const path = await upload(file, "ads", "vitrine"); const image_url = sb.storage.from("vitrine").getPublicUrl(path).data.publicUrl; const { error } = await sb.from("ads").insert({ title, image_url, active: true }); if (error) throw error; },
  publish: async (title: string, body: string, category: string, file: File | null) => {
    const imagePath = file ? await upload(file, "news", "vitrine") : null;\n    const image_url = imagePath ? sb.storage.from("vitrine").getPublicUrl(imagePath).data.publicUrl : null;
    const { error } = await sb.from("news").insert({ title, body, category, image_url, status: "publiee" });
    if (error) throw error;
  },
  editNews: (id: string, title: string) => sb.from("news").update({ title }).eq("id", id),
  setNewsStatus: (id: string, status: string) => sb.from("news").update({ status }).eq("id", id),
  delNews: (id: string) => sb.from("news").delete().eq("id", id),
  addExpense: (description: string, amount: number, date: string) => sb.from("expenses").insert({ description, amount_fcfa: amount, expense_date: date }),
};
