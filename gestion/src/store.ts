import { useCallback, useEffect, useState } from "react";
import { sb, checkFile } from "./supabase";

export type Status = "nouvelle_demande" | "en_cours" | "terminee" | "annulee";
export type Pay = "aucun" | "non_confirme" | "confirme" | "refuse";
export type Profile = {
  id: string; role: "client" | "admin" | "collaborator" | "agency"; first_name: string | null; last_name: string | null;
  phone: string | null; email: string | null; birth_date?: string | null; sex?: string | null;
  id_document?: string | null; avatar_url?: string | null;
};
export type OrderFile = { id: string; name: string; path: string; kind: "client_upload" | "deliverable" };
export type OrderMessage = { id?: string; text: string; from: "client" | "admin" | "ai"; iso: string; kind?: string; audioPath?: string | null; filePath?: string | null; fileName?: string | null };
export type AssistantMessage = { id: string; body: string; sender_role: string; created_at: string };
export type SupportMessage = { id: string; client_id: string; body: string; sender_role: string; created_at: string; read_at?: string | null; kind: string; audio_path: string | null; attachment_path?: string | null; file_name?: string | null };
export type Order = {
  id: string; num: string; clientId: string; client: string; phone: string; status: Status; proof?: string | null;
  pay: Pay; payId?: string; hasDeliverable: boolean; total: number; priceFinalized: boolean; date: string; iso: string; item: string;
  desc: string; files: OrderFile[]; msgs: OrderMessage[]; method: string; deliveryMethod: "digital" | "home" | "pickup"; deliveryStatus: string; deliveryCity: string | null; deliveryAddress: string | null; deliveryInstructions: string | null; deliveryFee: number; pickupPointId: string | null; products: { id: number; name: string; path: string }[];
};
export type Service = { id: number; name: string; desc: string; price: number; pricingType?: "fixed" | "from" | "admin" | "per_page"; startingPrice?: number | null; icon?: string; active: boolean; category?: string; kind?: "prestation" | "produit" | "materiel"; filePath?: string | null; stockQuantity?: number | null; condition?: "neuf" | "occasion" | null };
export type Store = {
  services: Service[]; showPopularServices: boolean; popularServicesMode: "automatic" | "manual"; popularServiceIds: number[]; showHardwareSection: boolean; hiddenCatalogCategories: string[]; orders: Order[]; clients: { id: string; name: string; phone: string; archivedAt: string | null }[];
  promotions: { id: number; label: string; percent: number; active: boolean; starts_at: string | null; ends_at: string | null }[];
  wallet: { id: string; kind: "credit" | "retrait"; amount: number; note: string; created_at: string }[];
  withdrawalRequests: { id: string; amount: number; note: string; status: "pending" | "approved"; first_approved_by: string | null; requested_by: string; created_at: string }[];
  expenseRequests: { id: string; description: string; amount: number; expense_date: string; status: "pending" | "approved"; first_approved_by: string | null; requested_by: string; created_at: string }[]; discountPercent: number;
  pays: { id: string; amount: number; iso: string }[]; exps: { id: string; amount: number; iso: string }[];
  expenses: { id: string; label: string; amount: number; date: string }[];
  news: { id: string; t: string; b: string; img: string | null; cat: string; status: string; iso: string; likes: number; liked: boolean }[];
  ads: { id: string; title: string; image: string | null; active: boolean }[];
  brand: string; slogan: string; colors: { primary: string; dark: string; accent: string }; clientIconConfig: Record<string, string>;
  logoUrl: string | null; homePhoto: string | null; welcomeTitle: string; welcomeText: string; welcomeButton: string; catalogEyebrow: string; catalogTitle: string; catalogDescription: string; catalogTrustText: string; payPhone: string; payInstructions: string; appDownloadUrl: string; whatsappPhone: string; whatsappBusinessName: string; whatsappGreeting: string; whatsappHours: string; whatsappAbsenceMessage: string;
  autoplay: boolean; interval: number; showServices: boolean; showHow: boolean; showContact: boolean;
  cardShape: string; unread: number; notifications: { id: string; title: string; body: string; type: string; order_id: string | null; read_at: string | null; created_at: string }[]; recettes: number; depenses: number; months: { label: string; m: string; r: number; d: number }[];
};
const defaults: Store = {
  services: [], showPopularServices: true, popularServicesMode: "automatic", popularServiceIds: [], showHardwareSection: true, hiddenCatalogCategories: ["it_assistance", "materiel_informatique"], orders: [], clients: [], promotions: [], wallet: [], withdrawalRequests: [], expenseRequests: [], discountPercent: 0, pays: [], exps: [], expenses: [], news: [], ads: [],
  brand: "Cyber", slogan: "Vos documents, notre expertise digitale.", clientIconConfig: {},
  colors: { primary: "#1E5FE6", dark: "#0B2A6F", accent: "#F5A623" },
  logoUrl: null, homePhoto: null, welcomeTitle: "Bienvenue chez Cyber",
  welcomeText: "Vos CV, lettres et documents, avec soin.", welcomeButton: "Découvrir nos prestations", catalogEyebrow: "L’ESPACE CYBER", catalogTitle: "Services & produits", catalogDescription: "Tout ce qu’il vous faut, au même endroit. Choisissez vos articles ou prestations : notre équipe vous accompagne à chaque étape.", catalogTrustText: "Montant définitif confirmé avant paiement", payPhone: "", payInstructions: "Composez le code Orange Money, saisissez le montant et confirmez dans votre application opérateur.", appDownloadUrl: "", whatsappPhone: "", whatsappBusinessName: "CYBER", whatsappGreeting: "Bonjour, bienvenue chez CYBER. Comment pouvons-nous vous aider ?", whatsappHours: "", whatsappAbsenceMessage: "",
  autoplay: true, interval: 4, showServices: true, showHow: true, showContact: true,
  cardShape: "arrondie", unread: 0, notifications: [], recettes: 0, depenses: 0, months: [],
};
export const brand = { name: "NEXO", slogan: "", logo: null as string | null };
export function applyBrand(row: any) {
  if (!row) return;
  brand.name = "NEXO";
  brand.slogan = row.slogan ?? "";
  brand.logo = row.logo_url || "/nexo-icon.svg";
  document.documentElement.style.setProperty("--primary", row.color_primary ?? "#1E5FE6");
  document.documentElement.style.setProperty("--primary-dark", row.color_dark ?? "#0B2A6F");
  document.documentElement.style.setProperty("--accent", row.color_accent ?? "#F5A623");
}
const isoDate = (v: string) => new Date(v).toLocaleDateString("fr-FR");
const compressImage = async (source: File): Promise<File> => {
  if (!source.type.startsWith("image/") || source.type === "image/svg+xml" || source.size < 350 * 1024) return source;
  try {
    const bitmap = await createImageBitmap(source);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) { bitmap.close(); return source; }
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.78));
    if (!blob || blob.size >= source.size) return source;
    return new File([blob], source.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg", lastModified: source.lastModified });
  } catch { return source; }
};
const upload = async (source: File, folder: string, bucket = "order-files") => {
  checkFile(source);
  const file = await compressImage(source);
  checkFile(file);
  const ext = file.name.split(".").pop()?.replace(/[^a-z0-9]/gi, "") || "bin";
  const path = folder + "/" + crypto.randomUUID() + "." + ext;
  const { error } = await sb.storage.from(bucket).upload(path, file, { upsert: false, contentType: file.type || undefined });
  if (error) throw error;
  return path;
};

async function loadAllClientProfiles() {
  const all: any[] = [];
  const pageSize = 500;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await sb.from("profiles").select("id,first_name,last_name,phone,archived_at")
      .eq("role", "client").order("id", { ascending: true }).range(from, from + pageSize - 1);
    if (error) return { data: null, error };
    const page = data ?? [];
    all.push(...page);
    if (page.length < pageSize) break;
  }
  return { data: all, error: null };
}

async function loadStore(role: string, userId: string): Promise<Store> {
  const admin = role === "admin";
  const [sv, ord, profiles, news, ads, settings, expenses, payments, notifications, promotions, wallet, withdrawalRequests, expenseRequests] = await Promise.all([
    (admin ? sb.from("services").select("id,name,short_description,indicative_price_fcfa,pricing_type,starting_price_fcfa,icon,active,category,kind,file_path,stock_quantity,condition,sort_order") : sb.from("services").select("id,name,short_description,indicative_price_fcfa,icon,active,category,kind,file_path,sort_order").eq("active", true)).order("sort_order").limit(100),
    admin ? sb.from("orders").select("id,number,client_id,status,total_fcfa,price_finalized,created_at,description,client_hidden_at,delivery_method,delivery_status,delivery_city,delivery_address,delivery_instructions,delivery_fee_fcfa,pickup_point_id").neq("status", "annulee").order("created_at", { ascending: false }).limit(100) : sb.from("orders").select("id,number,client_id,status,total_fcfa,price_finalized,created_at,description,client_hidden_at,delivery_method,delivery_status,delivery_city,delivery_address,delivery_instructions,delivery_fee_fcfa,pickup_point_id").eq("client_id", userId).is("client_hidden_at", null).neq("status", "annulee").order("created_at", { ascending: false }),
    admin ? loadAllClientProfiles() : Promise.resolve({ data: [], error: null }),
    (admin ? sb.from("news").select("id,title,body,image_url,category,status,published_at,likes_count") : sb.from("news").select("id,title,body,image_url,category,status,published_at,likes_count").eq("status", "publiee")).order("published_at", { ascending: false }).limit(30),
    (admin ? sb.from("ads").select("id,title,image_url,active,sort_order") : sb.from("ads").select("id,title,image_url,active,sort_order").eq("active", true)).order("sort_order").limit(30),
    sb.from("app_settings").select("*").eq("id", 1).maybeSingle(),
    admin ? sb.from("expenses").select("id,description,amount_fcfa,expense_date").order("expense_date", { ascending: false }).limit(200) : Promise.resolve({ data: [], error: null }),
    admin ? sb.from("payments").select("id,order_id,status,amount_fcfa,confirmed_at,created_at,proof_path,method").order("created_at", { ascending: false }).limit(300) : Promise.resolve({ data: [], error: null }),
    sb.from("notifications").select("id,title,body,type,order_id,read_at,created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(50),
    (admin ? sb.from("promotions").select("id,label,percent,active,starts_at,ends_at").order("created_at", { ascending: false }) : sb.from("promotions").select("id,label,percent,active,starts_at,ends_at").eq("active", true)),
    admin ? sb.from("wallet_entries").select("id,kind,amount_fcfa,note,created_at").order("created_at", { ascending: false }).limit(300) : Promise.resolve({ data: [], error: null }),
    admin ? sb.from("wallet_withdrawal_requests").select("id,amount_fcfa,note,status,first_approved_by,requested_by,created_at").order("created_at", { ascending: false }).limit(100) : Promise.resolve({ data: [], error: null }),
    admin ? sb.from("expense_approval_requests").select("id,description,amount_fcfa,expense_date,status,first_approved_by,requested_by,created_at").order("created_at", { ascending: false }).limit(100) : Promise.resolve({ data: [], error: null }),
  ]);
  for (const r of [sv, ord, profiles, news, ads, settings, expenses, payments, notifications, promotions, wallet, withdrawalRequests, expenseRequests]) if (r.error) throw r.error;
  const orderIds = (ord.data ?? []).map((o: any) => o.id);
  const [items, files, messages, likes, clientPayments] = await Promise.all([
    orderIds.length ? sb.from("order_items").select("id,order_id,service_id,name_snapshot").in("order_id", orderIds) : Promise.resolve({ data: [], error: null }),
    orderIds.length ? sb.from("order_files").select("id,order_id,file_name,storage_path,kind").in("order_id", orderIds) : Promise.resolve({ data: [], error: null }),
    orderIds.length ? sb.from("messages").select("id,order_id,body,sender_role,created_at,kind,audio_path,attachment_path,file_name").in("order_id", orderIds).is("deleted_at", null).order("created_at") : Promise.resolve({ data: [], error: null }),
    (news.data ?? []).length ? sb.from("news_likes").select("news_id").eq("user_id", userId).in("news_id", (news.data ?? []).map((item: any) => item.id)) : Promise.resolve({ data: [], error: null }),
    !admin && orderIds.length ? sb.from("payments").select("id,order_id,status,amount_fcfa,confirmed_at,created_at,proof_path,method").in("order_id", orderIds).order("created_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
  ]);
  for (const r of [items, files, messages, likes, clientPayments]) if (r.error) throw r.error;
  const payRows = admin ? (payments.data ?? []) : (clientPayments.data ?? []);
  const orderRows = ord.data ?? [];
  const profileMap = new Map((profiles.data ?? []).map((p: any) => [p.id, p]));
  const itemsByOrder = new Map<string, any[]>();
  const filesByOrder = new Map<string, any[]>();
  const messagesByOrder = new Map<string, any[]>();
  const latestPaymentByOrder = new Map<string, any>();
  const appendByOrder = (map: Map<string, any[]>, row: any) => {
    const bucket = map.get(row.order_id);
    if (bucket) bucket.push(row); else map.set(row.order_id, [row]);
  };
  for (const row of items.data ?? []) appendByOrder(itemsByOrder, row);
  for (const row of files.data ?? []) appendByOrder(filesByOrder, row);
  for (const row of messages.data ?? []) appendByOrder(messagesByOrder, row);
  for (const row of payRows) {
    const current = latestPaymentByOrder.get(row.order_id);
    if (!current || row.created_at > current.created_at) latestPaymentByOrder.set(row.order_id, row);
  }
  const serviceMap = new Map((sv.data ?? []).map((service: any) => [service.id, service]));
  const mappedOrders: Order[] = orderRows.map((o: any) => {
    const p: any = profileMap.get(o.client_id);
    const its = itemsByOrder.get(o.id) ?? [];
    const fs = filesByOrder.get(o.id) ?? [];
    const ms = messagesByOrder.get(o.id) ?? [];
    const pay = latestPaymentByOrder.get(o.id);
    const hasDeliverable = fs.some((file: any) => file.kind === "deliverable");
    const status: Status = o.status === "annulee" ? "annulee" : pay?.status === "confirme" ? (hasDeliverable ? "terminee" : "en_cours") : (["nouvelle_demande","en_cours","terminee"].includes(o.status) ? o.status : "nouvelle_demande");
    return {
      id: o.id, num: o.number, clientId: o.client_id,
      client: [p?.first_name, p?.last_name].filter(Boolean).join(" ") || p?.phone || "Client",
      phone: p?.phone ?? "", status, pay: pay?.status ?? "aucun", payId: pay?.id, hasDeliverable,
      total: Number(o.total_fcfa ?? 0), priceFinalized: o.price_finalized !== false, date: isoDate(o.created_at), iso: o.created_at, proof: pay?.proof_path ?? null,
      item: its.map((x: any) => x.name_snapshot).filter(Boolean).join(", ") || "Prestation",
      desc: o.description ?? "", method: pay?.method ?? "—", deliveryMethod: o.delivery_method ?? "digital", deliveryStatus: o.delivery_status ?? "non_requise", deliveryCity: o.delivery_city ?? null, deliveryAddress: o.delivery_address ?? null, deliveryInstructions: o.delivery_instructions ?? null, deliveryFee: Number(o.delivery_fee_fcfa ?? 0), pickupPointId: o.pickup_point_id ?? null,
      files: fs.map((x: any) => ({ id: x.id, name: x.file_name ?? "Fichier", path: x.storage_path, kind: x.kind })),
      msgs: ms.map((x: any) => ({ id: x.id, text: x.body ?? "", from: x.sender_role === "admin" ? "admin" : x.sender_role === "ai" ? "ai" : "client", iso: x.created_at, kind: x.kind ?? "text", audioPath: x.audio_path ?? null, filePath: x.attachment_path ?? null, fileName: x.file_name ?? null })),
      products: its.flatMap((x: any) => { const product: any = serviceMap.get(x.service_id); return product?.kind === "produit" && product.file_path ? [{ id: product.id as number, name: (x.name_snapshot ?? product.name) as string, path: product.file_path as string }] : []; }),
    };
  });
  const ps = payRows.filter((p: any) => p.status === "confirme").map((p: any) => ({ id: p.id, amount: Number(p.amount_fcfa), iso: p.confirmed_at ?? p.created_at }));
  const ex = (expenses.data ?? []).map((e: any) => ({ id: e.id, label: e.description, amount: Number(e.amount_fcfa), date: e.expense_date, iso: e.expense_date }));
  const st: any = settings.data ?? {};
  const liked = new Set((likes.data ?? []).map((x: any) => x.news_id));
  const ns = (news.data ?? []).map((n: any) => ({ id: n.id, t: n.title, b: n.body ?? "", img: n.image_url, cat: n.category, status: n.status, iso: n.published_at, likes: Number(n.likes_count ?? 0), liked: liked.has(n.id) }));
  return {
    ...defaults,
    services: (sv.data ?? []).map((x: any) => ({ id: x.id, name: x.name, desc: x.short_description ?? "", price: Number(x.indicative_price_fcfa ?? 0), pricingType: x.pricing_type === "from" || x.pricing_type === "admin" || x.pricing_type === "per_page" ? x.pricing_type : "fixed", startingPrice: x.starting_price_fcfa == null ? null : Number(x.starting_price_fcfa), icon: x.icon ?? "📄", active: x.active !== false, category: x.category ?? "secretariat_documents", kind: x.kind ?? "prestation", filePath: x.file_path ?? null, stockQuantity: x.stock_quantity ?? null, condition: x.condition ?? null })),
    promotions: (promotions.data ?? []).map((p: any) => ({ id: p.id, label: p.label, percent: Number(p.percent), active: p.active !== false, starts_at: p.starts_at ?? null, ends_at: p.ends_at ?? null })),
    wallet: (wallet.data ?? []).map((w: any) => ({ id: w.id, kind: w.kind, amount: Number(w.amount_fcfa), note: w.note ?? "", created_at: w.created_at })),
    withdrawalRequests: (withdrawalRequests.data ?? []).map((w: any) => ({ id: w.id, amount: Number(w.amount_fcfa), note: w.note ?? "", status: w.status, first_approved_by: w.first_approved_by ?? null, requested_by: w.requested_by, created_at: w.created_at })),
    expenseRequests: (expenseRequests.data ?? []).map((e: any) => ({ id: e.id, description: e.description, amount: Number(e.amount_fcfa), expense_date: e.expense_date, status: e.status, first_approved_by: e.first_approved_by ?? null, requested_by: e.requested_by, created_at: e.created_at })),
    discountPercent: Math.max(0, ...(promotions.data ?? []).filter((p: any) => p.active && (!p.starts_at || new Date(p.starts_at).getTime() <= Date.now()) && (!p.ends_at || new Date(p.ends_at).getTime() >= Date.now())).map((p: any) => Number(p.percent) || 0)),
    orders: mappedOrders,
    clients: (profiles.data ?? []).map((p: any) => ({ id: p.id, name: [p.first_name,p.last_name].filter(Boolean).join(" ") || p.phone || "Client", phone: p.phone ?? "", archivedAt: p.archived_at ?? null })),
    pays: ps, exps: ex, expenses: ex,
    news: ns,
    ads: (ads.data ?? []).map((x: any) => ({ id: x.id, title: x.title ?? "Publicité", image: x.image_url, active: x.active !== false })),
    brand: st.brand_name ?? defaults.brand, slogan: st.slogan ?? defaults.slogan, clientIconConfig: (st.client_icon_config && typeof st.client_icon_config === "object" ? st.client_icon_config : {}) as Record<string, string>,
    colors: { primary: st.color_primary ?? defaults.colors.primary, dark: st.color_dark ?? defaults.colors.dark, accent: st.color_accent ?? defaults.colors.accent },
    logoUrl: st.logo_url ?? null, homePhoto: st.home_photo_url ?? null,
    welcomeTitle: st.welcome_title ?? defaults.welcomeTitle, welcomeText: st.welcome_text ?? defaults.welcomeText,
    welcomeButton: st.welcome_button_label ?? defaults.welcomeButton,
    catalogEyebrow: st.catalog_eyebrow ?? defaults.catalogEyebrow,
    catalogTitle: st.catalog_title ?? defaults.catalogTitle,
    catalogDescription: st.catalog_description ?? defaults.catalogDescription,
    catalogTrustText: st.catalog_trust_text ?? defaults.catalogTrustText,
     showPopularServices: st.show_popular_services !== false, popularServicesMode: st.popular_services_mode === "manual" ? "manual" : "automatic", popularServiceIds: Array.isArray(st.popular_service_ids) ? st.popular_service_ids.map(Number).filter(Number.isFinite) : [], showHardwareSection: st.show_hardware_section !== false, hiddenCatalogCategories: Array.isArray(st.hidden_catalog_categories) ? st.hidden_catalog_categories : defaults.hiddenCatalogCategories,
    payPhone: st.pay_phone ?? "", payInstructions: st.pay_instructions ?? defaults.payInstructions, appDownloadUrl: st.app_download_url ?? "", whatsappPhone: st.whatsapp_phone ?? "", whatsappBusinessName: st.whatsapp_business_name ?? "CYBER", whatsappGreeting: st.whatsapp_greeting ?? defaults.whatsappGreeting, whatsappHours: st.whatsapp_hours ?? "", whatsappAbsenceMessage: st.whatsapp_absence_message ?? "",
    autoplay: st.ads_autoplay ?? true, interval: st.ads_interval_seconds ?? 4,
    showServices: st.show_services ?? true, showHow: st.show_how_it_works ?? true,
    showContact: st.show_contact ?? true, cardShape: st.card_shape ?? "arrondie",
    notifications: (notifications.data ?? []).map((n: any) => ({ id: n.id, title: n.title ?? "Notification CYBER", body: n.body ?? "", type: n.type ?? "info", order_id: n.order_id ?? null, read_at: n.read_at ?? null, created_at: n.created_at })),
    unread: (notifications.data ?? []).filter((n: any) => !n.read_at).length, recettes: ps.reduce((a: number,b: any) => a+b.amount,0),
    depenses: ex.reduce((a: number,b: any) => a+b.amount,0),
    months: Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (5 - i)); const key = d.toISOString().slice(0, 7); return { label: d.toLocaleDateString("fr-FR", { month: "short" }), m: d.toLocaleDateString("fr-FR", { month: "short" }), r: ps.filter((p: any) => p.iso.slice(0,7) === key).reduce((a: number,p: any) => a+p.amount,0), d: ex.filter((p: any) => p.date.slice(0,7) === key).reduce((a: number,p: any) => a+p.amount,0) }; }),
  };
}
const storeCacheKey = (role: string, userId: string) => "cyber_store_cache_v2_" + role + "_" + userId;
function readStoreCache(role: string, userId: string): Store | null {
  try {
    const raw = localStorage.getItem(storeCacheKey(role, userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; store?: Store };
    if (!parsed.store || typeof parsed.savedAt !== "number") return null;
    return parsed.store;
  } catch { return null; }
}
function writeStoreCache(role: string, userId: string, store: Store) {
  try {
    localStorage.setItem(storeCacheKey(role, userId), JSON.stringify({ savedAt: Date.now(), store }));
  } catch { /* Cache facultatif : quota ou stockage indisponible. */ }
}
export function useCyber(role: string, userId: string) {
  // Afficher les dernières données connues immédiatement, puis synchroniser avec Supabase.
  const [initialCache] = useState<Store | null>(() => readStoreCache(role, userId));
  const [s, setS] = useState<Store>(() => initialCache ?? defaults);
  const [hasCache, setHasCache] = useState(() => initialCache !== null);
  const [err, setErr] = useState(false);
  const applyCurrentBrand = (next: Store) => applyBrand({
    brand_name: next.brand, slogan: next.slogan, logo_url: next.logoUrl,
    color_primary: next.colors.primary, color_dark: next.colors.dark, color_accent: next.colors.accent,
  });
  useEffect(() => { if (hasCache) applyCurrentBrand(s); }, []);
  const reload = useCallback(async () => {
    try {
      const next = await loadStore(role, userId);
      writeStoreCache(role, userId, next);
      setS(next); setHasCache(true); setErr(false); applyCurrentBrand(next);
    } catch (e) {
      console.error("CYBER data load:", e);
      // Si une copie locale existe, conserver l'application utilisable pendant une panne réseau.
      setErr(!readStoreCache(role, userId));
    }
  }, [role, userId]);
  useEffect(() => {
    if (role !== "admin") return;
    const refreshWhileVisible = () => { if (document.visibilityState === "visible") void reload(); };
    const timer = window.setInterval(refreshWhileVisible, 20000);
    document.addEventListener("visibilitychange", refreshWhileVisible);
    window.addEventListener("focus", refreshWhileVisible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refreshWhileVisible); window.removeEventListener("focus", refreshWhileVisible); };
  }, [role, reload]);
  useEffect(() => {
    let active = true;
    loadStore(role, userId).then((next) => {
      if (!active) return;
      writeStoreCache(role, userId, next);
      setS(next); setHasCache(true); setErr(false); applyCurrentBrand(next);
    }).catch((e) => {
      console.error("CYBER data load:", e);
      if (active) setErr(!readStoreCache(role, userId));
    });
    const channel = sb.channel("cyber-live-" + role + "-" + userId);
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (!active) return;
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        if (active) void reload();
      }, 350);
    };
    const tables = ["messages","notifications","orders","order_files","payments","news","ads","services","app_settings","promotions"];
    const clientRealtimeFilters: Record<string, string> = {
      messages: "client_id=eq." + userId,
      notifications: "user_id=eq." + userId,
      orders: "client_id=eq." + userId,
    };
    tables.forEach((table) => {
      // En mode Client, ne réagir qu’aux événements du compte connecté
      // pour les tables qui portent directement son identifiant.
      const filter = role === "admin" ? undefined : clientRealtimeFilters[table];
      channel.on("postgres_changes", {
        event: "*",
        schema: "public",
        table,
        ...(filter ? { filter } : {}),
      }, scheduleRefresh);
    });
    channel.subscribe();
    return () => {
      active = false;
      if (refreshTimer) clearTimeout(refreshTimer);
      void sb.removeChannel(channel);
    };
  }, [role, userId, reload]);
  return { s, reload, err };
}
const PIN_ITERATIONS = 210_000;
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (value: string) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));

async function derivePinKey(userId: string, pin: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(userId + ":" + pin), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
}

export async function hashPin(userId: string, pin: string) {
  if (!/^\d{4}$/.test(pin)) throw new Error("Le code PIN doit contenir exactement 4 chiffres.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const derived = await derivePinKey(userId, pin, salt, PIN_ITERATIONS);
  return "pbkdf2$" + PIN_ITERATIONS + "$" + toBase64(salt) + "$" + toBase64(derived);
}

export async function verifyPin(userId: string, pin: string, stored: string) {
  if (stored.startsWith("pbkdf2$")) {
    const [, rounds, saltText, hashText] = stored.split("$");
    const iterations = Number(rounds);
    if (!Number.isSafeInteger(iterations) || iterations < 100_000 || iterations > 1_000_000 || !saltText || !hashText) return false;
    try {
      const actual = await derivePinKey(userId, pin, fromBase64(saltText), iterations);
      const expected = fromBase64(hashText);
      if (actual.length !== expected.length) return false;
      let diff = 0;
      for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
      return diff === 0;
    } catch { return false; }
  }
  const bytes = new TextEncoder().encode(userId + ":" + pin);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  const legacy = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return legacy === stored;
}
async function insertFile(orderId: string, file: File, kind: "client_upload" | "deliverable", userId: string) {
  if (kind === "deliverable") {
    const { data: assignments, error: assignmentError } = await sb.from("cyber_work_assignments").select("id,status").eq("order_id", orderId);
    if (assignmentError) throw assignmentError;
    if ((assignments || []).some((assignment) => assignment.status !== "approved")) {
      throw new Error("Livraison bloquée : la direction doit d’abord approuver toutes les missions liées à cette commande.");
    }
  }
  const path = await upload(file, orderId);
  const { error } = await sb.from("order_files").insert({ order_id: orderId, uploader_id: userId, kind, file_name: file.name, mime_type: file.type, size_bytes: file.size, storage_path: path });
  if (error) {
    await sb.storage.from("order-files").remove([path]);
    throw error;
  }
}
export const act = {
  logout: () => sb.auth.signOut(),
  markNotificationRead: async (id: string) => {
    const { error } = await sb.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id);
    if (error) throw error;
  },
  like: async (newsId: string, userId: string, liked: boolean) => {
    if (liked) return sb.from("news_likes").delete().eq("news_id", newsId).eq("user_id", userId);
    return sb.from("news_likes").upsert({ news_id: newsId, user_id: userId });
  },
  setAvatar: async (userId: string, file: File) => {
    const path = await upload(file, userId, "avatars");
    const { data } = sb.storage.from("avatars").getPublicUrl(path);
    const { error } = await sb.from("profiles").update({ avatar_url: data.publicUrl }).eq("id", userId);
    if (error) throw error;
  },
  saveProfile: async (userId: string, values: Record<string, any>) => {
    const { error } = await sb.from("profiles").update(values).eq("id", userId);
    if (error) throw error;
  },
  changePassword: async (password: string) => { const { error } = await sb.auth.updateUser({ password }); if (error) throw error; },
  saveService: async (x: Service | Omit<Service, "id">) => {
    const row = { name: x.name, short_description: x.desc, indicative_price_fcfa: x.price, pricing_type: x.pricingType ?? "fixed", starting_price_fcfa: x.pricingType === "from" ? (x.startingPrice ?? x.price) : null, icon: x.icon, active: x.active, kind: x.kind ?? "prestation", file_path: x.filePath ?? null, category: x.category ?? "secretariat_documents", stock_quantity: x.stockQuantity ?? null, condition: x.condition ?? null };
    const q = ("id" in x && x.id) ? sb.from("services").update(row).eq("id", x.id) : sb.from("services").insert(row);
    const { error } = await q; if (error) throw error;
  },
  saveProduct: async (x: { name: string; desc: string; price: number; file: File; category?: string; icon?: string }) => {
    const path = await upload(x.file, "products", "products");
    const { error } = await sb.from("services").insert({
      name: x.name, short_description: x.desc, indicative_price_fcfa: x.price,
      icon: x.icon || "📦", active: true, kind: "produit", file_path: path, category: x.category ?? "secretariat_documents",
    });
    if (error) throw error;
  },
  decide: (paymentId: string, status: "confirme" | "refuse", adminId: string) => sb.from("payments").update({ status, confirmed_by: adminId, confirmed_at: status === "confirme" ? new Date().toISOString() : null }).eq("id", paymentId),
  createOrder: async (clientId: string, services: Service[], description: string, total: number) => {
    const { data, error } = await sb.from("orders").insert({ client_id: clientId, description, total_fcfa: total, status: "nouvelle_demande", created_by: "admin" }).select().single();
    if (error) throw error;
    const { error: itemError } = await sb.from("order_items").insert(services.map((x) => ({ order_id: data.id, service_id: x.id, name_snapshot: x.name, unit_price_fcfa: x.price, quantity: 1 })));
    if (itemError) throw itemError;
  },
  deleteOwnMessage: async (messageId: string, _userId?: string) => {
    const { error } = await sb.rpc("client_delete_own_message", { p_message_id: messageId });
    if (error) throw error;
  },
  hideCancelledOrder: async (orderId: string) => {
    const { error } = await sb.rpc("client_hide_cancelled_order", { p_order_id: orderId });
    if (error) throw error;
  },
  cancelOrder: async (orderId: string, reason: string) => {
    const { error } = await sb.rpc("cancel_order", { oid: orderId, p_reason: reason.trim() });
    if (error) throw error;
  },
  setStatus: (orderId: string, status: Status) => sb.from("orders").update({ status, updated_at: new Date().toISOString() }).eq("id", orderId),
  setDeliveryStatus: (orderId: string, deliveryStatus: string) => sb.from("orders").update({ delivery_status: deliveryStatus, updated_at: new Date().toISOString() }).eq("id", orderId),
  setPrice: (orderId: string, total: number) => sb.from("orders").update({ total_fcfa: total, price_finalized: true, updated_at: new Date().toISOString() }).eq("id", orderId),
  addFile: insertFile,
  sendVoice: async (orderId: string, file: File, role: "client" | "admin", userId: string) => {
    const path = await upload(file, orderId, "order-files");
    const { data: order, error: orderError } = await sb.from("orders").select("client_id").eq("id", orderId).single();
    if (orderError || !order) throw orderError ?? new Error("Commande introuvable");
    const { error } = await sb.from("messages").insert({
      order_id: orderId, client_id: order.client_id, body: "Message vocal", audio_path: path,
      sender_role: role, sender_id: userId, thread: "order", kind: "voice",
    });
    if (error) throw error;
  },
  loadSupportMessages: async (clientId: string) => {
    const { data, error } = await sb.from("messages") .select("id,client_id,body,sender_role,created_at,read_at,kind,audio_path,attachment_path,file_name")
      .eq("client_id", clientId).eq("thread", "support").is("order_id", null).is("deleted_at", null).order("created_at", { ascending: true }).limit(150);
    if (error) throw error;
    return (data ?? []) as SupportMessage[];
  },
  loadSupportInbox: async () => {
    const { data, error } = await sb.from("messages") .select("id,client_id,body,sender_role,created_at,read_at,kind,audio_path,attachment_path,file_name")
      .eq("thread", "support").is("order_id", null).is("deleted_at", null).order("created_at", { ascending: false }).limit(300);
    if (error) throw error;
    return (data ?? []) as SupportMessage[];
  },
  sendSupportMessage: async (clientId: string, body: string, role: "client" | "admin", senderId: string) => {
    const text = body.trim();
    if (!text) throw new Error("Écrivez votre message.");
    const { error } = await sb.from("messages").insert({
      order_id: null, client_id: clientId, sender_id: senderId, sender_role: role,
      thread: "support", kind: "text", body: text,
    });
    if (error) throw error;
  },
  sendSupportFile: async (clientId: string, file: File, role: "client" | "admin", senderId: string) => {
    const path = await upload(file, clientId, "order-files");
    const { error } = await sb.from("messages").insert({
      order_id: null, client_id: clientId, sender_id: senderId, sender_role: role,
      thread: "support", kind: "file", attachment_path: path, file_name: file.name, body: file.name,
    });
    if (error) throw error;
  },
  sendSupportVoice: async (clientId: string, file: File, role: "client" | "admin", senderId: string) => {
    const path = await upload(file, clientId, "order-files");
    const { error } = await sb.from("messages").insert({
      order_id: null, client_id: clientId, sender_id: senderId, sender_role: role,
      thread: "support", kind: "voice", audio_path: path, body: "Message vocal",
    });
    if (error) throw error;
  },
  sendFile: async (orderId: string, file: File, role: "client" | "admin", userId: string) => {
    const { data: order, error: orderError } = await sb.from("orders").select("client_id,description").eq("id", orderId).single();
    if (orderError || !order) throw orderError ?? new Error("Commande introuvable");
    const kind = role === "admin" ? "deliverable" : "client_upload";
    if (kind === "deliverable") {
      const { data: assignments, error: assignmentError } = await sb.from("cyber_work_assignments").select("id,status").eq("order_id", orderId);
      if (assignmentError) throw assignmentError;
      if ((assignments || []).some((assignment) => assignment.status !== "approved")) {
        throw new Error("Livraison bloquée : la direction doit d’abord approuver toutes les missions liées à cette commande.");
      }
    }
    const path = await upload(file, orderId, "order-files");
    const { data: savedFile, error: fileError } = await sb.from("order_files").insert({
      order_id: orderId, uploader_id: userId, kind, file_name: file.name,
      mime_type: file.type, size_bytes: file.size, storage_path: path,
    }).select("id").single();
    if (fileError || !savedFile) {
      await sb.storage.from("order-files").remove([path]);
      throw fileError ?? new Error("Le fichier n’a pas été enregistré.");
    }
    if (kind === "deliverable") {
      const normalizedName = file.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      const category = /\bcv\b|curriculum/.test(normalizedName) ? "cv"
        : /motivation|candidature/.test(normalizedName) ? "lettre"
        : /administratif|attestation|demande/.test(normalizedName) ? "administratif"
        : /rapport|expose|memoire/.test(normalizedName) ? "rapport" : "autre";
      const { data: libraryDocument, error: libraryError } = await sb.from("cyber_personal_documents").insert({
        owner_id: order.client_id,
        order_id: orderId,
        title: file.name.slice(0, 180),
        category,
        storage_path: path,
        mime_type: file.type || null,
        size_bytes: file.size,
        source: "staff_delivery",
      }).select("id").single();
      if (libraryError || !libraryDocument) {
        await sb.from("order_files").delete().eq("id", savedFile.id);
        await sb.storage.from("order-files").remove([path]);
        throw new Error("Le document n’a pas été ajouté à la bibliothèque du client : " + (libraryError?.message || "enregistrement introuvable"));
      }
      if ((order.description || "").includes("DEMANDE DE MODIFICATION DU DOCUMENT")) {
        const { error: revisionError } = await sb.from("cyber_document_revision_requests")
          .update({ status: "completed", delivered_document_id: libraryDocument.id, completed_at: new Date().toISOString() })
          .eq("order_id", orderId)
          .in("status", ["requested", "in_progress"]);
        if (revisionError) {
          await sb.from("cyber_personal_documents").delete().eq("id", libraryDocument.id);
          await sb.from("order_files").delete().eq("id", savedFile.id);
          await sb.storage.from("order-files").remove([path]);
          throw new Error("Le document est envoyé, mais la demande de modification n’a pas pu être clôturée : " + revisionError.message);
        }
      }
    }
    const { error } = await sb.from("messages").insert({
      order_id: orderId, client_id: order.client_id, body: file.name, attachment_path: path,
      file_name: file.name, sender_role: role, sender_id: userId, thread: "order", kind: "file",
    });
    if (error) throw error;
  },
  sendMsg: async (orderId: string, body: string, role: "client" | "admin", userId: string) => {
    const { data: order, error: orderError } = await sb.from("orders").select("client_id").eq("id", orderId).single();
    if (orderError || !order) return { error: orderError ?? new Error("Commande introuvable") };
    const { error } = await sb.from("messages").insert({
      order_id: orderId, client_id: order.client_id, body, sender_role: role,
      sender_id: userId, thread: "order", kind: "text",
    });
    if (error) return { error };
    return { error: null };
  },
  createSebpayCheckout: async (orderId: string): Promise<{ checkout_url: string; payment_id?: string; paid?: boolean }> => {
    const { data, error } = await sb.functions.invoke("create-sebpay-checkout", {
      body: { order_id: orderId },
    });
    if (error) {
      let message = "";
      try {
        const response = (error as any).context;
        if (response && typeof response.json === "function") {
          const payload = await response.json();
          message = typeof payload?.error === "string" ? payload.error : "";
        }
      } catch { /* La réponse d'erreur peut ne pas contenir de JSON. */ }
      throw new Error(message || "Le service de règlement rencontre actuellement une difficulté. Aucun paiement n'a été confirmé. Réessayez plus tard.");
    }
    if (data?.error) throw new Error(data.error);
    if (data?.paid === true) return { checkout_url: "", payment_id: data.payment_id, paid: true };
    if (typeof data?.checkout_url !== "string") throw new Error("SebPay n'a pas fourni de lien de paiement sécurisé.");
    const checkout = new URL(data.checkout_url);
    if (checkout.protocol !== "https:") throw new Error("Le lien de paiement sécurisé n'est pas valide.");
    return { checkout_url: checkout.toString(), payment_id: data.payment_id, paid: false };
  },
  verifySebpayPayment: async (orderId: string, checkoutSessionId?: string): Promise<{ paid: boolean; status?: string }> => {
    const { data, error } = await sb.functions.invoke("verify-sebpay-payment", {
      body: checkoutSessionId
        ? { order_id: orderId, checkout_session_id: checkoutSessionId }
        : { order_id: orderId },
    });
    if (error) {
      let message = "";
      try {
        const response = (error as any).context;
        if (response && typeof response.json === "function") {
          const payload = await response.json();
          message = typeof payload?.error === "string" ? payload.error : "";
        }
      } catch { /* La réponse d'erreur peut ne pas contenir de JSON. */ }
      throw new Error(message || "Impossible de vérifier le paiement auprès de SebPay.");
    }
    if (data?.error) throw new Error(data.error);
    return { paid: data?.paid === true, status: data?.status };
  },
  placeOrder: async (services: Service[], description: string, userId: string, filesOrQuantities: File[] | Record<number, number> = [], quantitiesArg: Record<number, number> = {}) => {
    if (!services.length) throw new Error("Choisissez au moins une prestation.");
    const files = Array.isArray(filesOrQuantities) ? filesOrQuantities : [];
    const quantities = Array.isArray(filesOrQuantities) ? quantitiesArg : filesOrQuantities;
    const p_items = services.map((service) => ({ id: service.id, qty: Math.max(1, Math.floor(quantities[service.id] ?? 1)) }));
    const { data: orderId, error } = await sb.rpc("place_order", { p_items, p_desc: description });
    if (error) throw error;
    if (!orderId) throw new Error("La commande n'a pas été créée.");
    for (const file of files) await insertFile(orderId, file, "client_upload", userId);
    await sb.functions.invoke("assistant", { body: { order_id: orderId, event: "order_created" } }).catch(() => undefined);
    const { data: created, error: readError } = await sb.from("orders").select("number").eq("id", orderId).single();
    if (readError) throw readError;
    return created.number as string;
  },
  setPhoto: async (file: File) => {
    const path = await upload(file, "home", "vitrine");
    const { data } = sb.storage.from("vitrine").getPublicUrl(path);
    const { error } = await sb.from("app_settings").update({ home_photo_url: data.publicUrl }).eq("id", 1);
    if (error) throw error;
  },
  saveSettings: (values: Record<string, any>) => sb.from("app_settings").update(values).eq("id", 1),
  saveClientIconConfig: (config: Record<string, string>) => sb.from("app_settings").update({ client_icon_config: config }).eq("id", 1),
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
    const imagePath = file ? await upload(file, "news", "vitrine") : null;
    const image_url = imagePath ? sb.storage.from("vitrine").getPublicUrl(imagePath).data.publicUrl : null;
    const { error } = await sb.from("news").insert({ title, body, category, image_url, status: "publiee" });
    if (error) throw error;
  },
  editNews: (id: string, title: string) => sb.from("news").update({ title }).eq("id", id),
  setNewsStatus: (id: string, status: string) => sb.from("news").update({ status }).eq("id", id),
  delNews: (id: string) => sb.from("news").delete().eq("id", id),
  addExpense: (description: string, amount: number, date: string) => amount >= 25000
    ? sb.rpc("request_expense_approval", { p_description: description, p_amount_fcfa: amount, p_expense_date: date })
    : sb.from("expenses").insert({ description, amount_fcfa: amount, expense_date: date }),
  delExpense: (id: string) => sb.from("expenses").delete().eq("id", id),
  approveExpense: (requestId: string) => sb.rpc("approve_expense_request", { p_request_id: requestId }),
  addPromotion: (label: string, percent: number) => sb.from("promotions").insert({ label, percent, active: true }),
  setPromotion: (id: number, active: boolean) => sb.from("promotions").update({ active }).eq("id", id),
  requestWalletWithdrawal: (amount: number, note: string) => sb.rpc("request_wallet_withdrawal", { p_amount_fcfa: amount, p_note: note }),
  approveWalletWithdrawal: (requestId: string) => sb.rpc("approve_wallet_withdrawal", { p_request_id: requestId }),

  uploadServiceIcon: async (file: File) => {
    const path = await upload(file, "services", "vitrine");
    return sb.storage.from("vitrine").getPublicUrl(path).data.publicUrl;
  },
  pay: async (order: Order, method: string, reference: string, proof: File | null, _userId: string) => {
    let proof_path: string | null = null;
    if (proof) proof_path = await upload(proof, order.id, "proofs");
    const { error } = await sb.from("payments").insert({
      order_id: order.id, amount_fcfa: order.total,
      method: method.toLowerCase().includes("orange") ? "orange_money" : "autre",
      reference: reference || null, proof_path, status: "non_confirme",
    });
    if (error) throw error;
  },
};
