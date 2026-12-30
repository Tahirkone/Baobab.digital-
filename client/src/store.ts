import { useCallback, useEffect, useState } from "react";
import { sb, checkFile, resolveSupabaseUrl } from "./supabase";

export type Status = "nouvelle_demande" | "en_cours" | "terminee" | "annulee";
export type Pay = "aucun" | "non_confirme" | "confirme" | "refuse";
export type Profile = {
  id: string; role: "client" | "admin"; first_name: string | null; last_name: string | null;
  phone: string | null; email: string | null; birth_date?: string | null; sex?: string | null;
  id_document?: string | null; avatar_url?: string | null;
};
export type OrderFile = { id: string; name: string; path: string; kind: "client_upload" | "deliverable" };
export type OrderMessage = { id?: string; text: string; from: "client" | "admin" | "ai"; iso: string; kind?: string; audioPath?: string | null; filePath?: string | null; fileName?: string | null };
export type AssistantMessage = { id: string; body: string; sender_role: string; created_at: string };
export type SupportMessage = { id: string; client_id: string; body: string; sender_role: string; created_at: string; kind: string; audio_path: string | null; attachment_path?: string | null; file_name?: string | null };
export type DeliveryMethod = "digital" | "home" | "pickup";
export type PickupPoint = { id: string; name: string; city: string; address: string; instructions: string | null };
export type Order = {
  id: string; num: string; clientId: string; client: string; phone: string; status: Status; proof?: string | null;
  pay: Pay; payId?: string; hasDeliverable: boolean; total: number; priceFinalized: boolean; date: string; iso: string; item: string;
  desc: string; files: OrderFile[]; msgs: OrderMessage[]; method: string; deliveryMethod: DeliveryMethod; deliveryStatus: string; deliveryCity: string | null; deliveryAddress: string | null; deliveryInstructions: string | null; deliveryFee: number; pickupPointId: string | null; products: { id: number; name: string; path: string }[];
};
export type Service = { id: number; name: string; desc: string; price: number; pricingType?: "fixed" | "per_page"; startingPrice?: number | null; icon?: string; active: boolean; category?: string; kind?: "prestation" | "produit" | "materiel"; filePath?: string | null; stockQuantity?: number | null; condition?: "neuf" | "occasion" | null };
export type Store = {
  services: Service[]; popularServices: { serviceId: number; orderCount: number; quantity: number }[]; showPopularServices: boolean; popularServicesMode: "automatic" | "manual"; popularServiceIds: number[]; showHardwareSection: boolean; hiddenCatalogCategories: string[]; orders: Order[]; clients: { id: string; name: string; phone: string }[];
  promotions: { id: number; label: string; percent: number; active: boolean; starts_at: string | null; ends_at: string | null }[];
  wallet: { id: string; kind: "credit" | "retrait"; amount: number; note: string; created_at: string }[]; discountPercent: number;
  pays: { id: string; amount: number; iso: string }[]; exps: { id: string; amount: number; iso: string }[];
  expenses: { id: string; label: string; amount: number; date: string }[];
  news: { id: string; t: string; b: string; img: string | null; cat: string; status: string; iso: string; likes: number; liked: boolean }[];
  ads: { id: string; title: string; image: string | null; active: boolean }[];
  brand: string; slogan: string; catalogEyebrow: string; catalogTitle: string; catalogDescription: string; catalogTrustText: string; colors: { primary: string; dark: string; accent: string }; clientIconConfig: Record<string, string>;
  logoUrl: string | null; homePhoto: string | null; welcomeTitle: string; welcomeText: string; welcomeButton: string; payPhone: string; payInstructions: string; appDownloadUrl: string; whatsappPhone: string; whatsappBusinessName: string; whatsappGreeting: string; whatsappHours: string; whatsappAbsenceMessage: string; deliveryDigitalEnabled: boolean; deliveryHomeEnabled: boolean; deliveryHomeCities: string[]; deliveryHomeFee: number; deliveryPickupEnabled: boolean; pickupPoints: PickupPoint[];
  autoplay: boolean; interval: number; showServices: boolean; showHow: boolean; showContact: boolean;
  cardShape: string; unread: number; notifications: { id: string; title: string; body: string; type: string; order_id: string | null; read_at: string | null; created_at: string }[]; recettes: number; depenses: number; months: { label: string; m: string; r: number; d: number }[];
};
const defaults: Store = {
  services: [], popularServices: [], showPopularServices: true, popularServicesMode: "automatic", popularServiceIds: [], showHardwareSection: true, hiddenCatalogCategories: ["it_assistance", "materiel_informatique"], orders: [], clients: [], promotions: [], wallet: [], discountPercent: 0, pays: [], exps: [], expenses: [], news: [], ads: [],
  brand: "Cyber", slogan: "Vos documents, notre expertise digitale.",
  catalogEyebrow: "L’ESPACE CYBER", catalogTitle: "Services & produits",
  catalogDescription: "Tout ce qu’il vous faut, au même endroit. Choisissez vos articles ou prestations : notre équipe vous accompagne à chaque étape.",
  catalogTrustText: "Montant définitif confirmé avant paiement", clientIconConfig: {},
  colors: { primary: "#1E5FE6", dark: "#0B2A6F", accent: "#F5A623" },
  logoUrl: null, homePhoto: null, welcomeTitle: "Bienvenue chez Cyber",
  welcomeText: "Vos CV, lettres et documents, avec soin.", welcomeButton: "Découvrir nos prestations", payPhone: "", payInstructions: "Composez le code Orange Money, saisissez le montant et confirmez dans votre application opérateur.", appDownloadUrl: "", whatsappPhone: "", whatsappBusinessName: "CYBER", whatsappGreeting: "Bonjour, bienvenue chez CYBER. Comment pouvons-nous vous aider ?", whatsappHours: "", whatsappAbsenceMessage: "", deliveryDigitalEnabled: true, deliveryHomeEnabled: false, deliveryHomeCities: [], deliveryHomeFee: 0, deliveryPickupEnabled: false, pickupPoints: [],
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

async function loadStore(role: string, userId: string, quick = false, guest = false): Promise<Store> {
  const admin = role === "admin";
  const [sv, popular, ord, profiles, news, ads, settings, expenses, payments, notifications, promotions, wallet, pickupPoints] = await Promise.all([
    (admin ? sb.from("services").select("id,name,short_description,indicative_price_fcfa,pricing_type,starting_price_fcfa,icon,active,category,kind,file_path,stock_quantity,condition,sort_order") : sb.from("services").select("id,name,short_description,indicative_price_fcfa,pricing_type,starting_price_fcfa,icon,active,category,kind,file_path,stock_quantity,condition,sort_order").eq("active", true)).order("sort_order").limit(100),
    guest ? Promise.resolve({ data: [], error: null }) : sb.from("client_popular_services").select("service_id,order_count,quantity").order("order_count", { ascending: false }).order("quantity", { ascending: false }).limit(4),
    (quick || guest) ? Promise.resolve({ data: [], error: null }) : admin ? sb.from("orders").select("id,number,client_id,status,total_fcfa,price_finalized,created_at,description,client_hidden_at,delivery_method,delivery_status,delivery_city,delivery_address,delivery_instructions,delivery_fee_fcfa,pickup_point_id").order("created_at", { ascending: false }).limit(100) : sb.from("orders").select("id,number,client_id,status,total_fcfa,price_finalized,created_at,description,client_hidden_at,delivery_method,delivery_status,delivery_city,delivery_address,delivery_instructions,delivery_fee_fcfa,pickup_point_id").eq("client_id", userId).is("client_hidden_at", null).order("created_at", { ascending: false }),
    admin ? sb.from("profiles").select("id,first_name,last_name,phone").eq("role", "client").limit(300) : Promise.resolve({ data: [], error: null }),
    // Les actualités publiées sont publiques : elles doivent aussi être chargées sur l’accueil sans compte.\n    (admin ? sb.from("news").select("id,title,body,image_url,category,status,published_at,likes_count") : sb.from("news").select("id,title,body,image_url,category,status,published_at,likes_count").eq("status", "publiee")).order("published_at", { ascending: false }).limit(30),
    guest ? Promise.resolve({ data: [], error: null }) : (admin ? sb.from("ads").select("id,title,image_url,active,sort_order") : sb.from("ads").select("id,title,image_url,active,sort_order").eq("active", true)).order("sort_order").limit(30),
    sb.from("app_settings").select("*").eq("id", 1).maybeSingle(),
    admin ? sb.from("expenses").select("id,description,amount_fcfa,expense_date").order("expense_date", { ascending: false }).limit(200) : Promise.resolve({ data: [], error: null }),
    admin ? sb.from("payments").select("id,order_id,status,amount_fcfa,confirmed_at,created_at,proof_path,method").order("created_at", { ascending: false }).limit(300) : Promise.resolve({ data: [], error: null }),
    guest ? Promise.resolve({ data: [], error: null }) : sb.from("notifications").select("id,title,body,type,order_id,read_at,created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(50),
    guest ? Promise.resolve({ data: [], error: null }) : admin ? sb.from("promotions").select("id,label,percent,active,starts_at,ends_at").order("created_at", { ascending: false }) : sb.from("promotions").select("id,label,percent,active,starts_at,ends_at").eq("active", true),
    admin ? sb.from("wallet_entries").select("id,kind,amount_fcfa,note,created_at").order("created_at", { ascending: false }).limit(300) : Promise.resolve({ data: [], error: null }),
    guest ? Promise.resolve({ data: [], error: null }) : admin ? sb.from("cyber_pickup_points").select("id,name,city,address,instructions,active").order("sort_order").order("city") : sb.from("cyber_pickup_points").select("id,name,city,address,instructions,active").eq("active", true).order("sort_order").order("city"),
  ]);
  // Les tendances sont facultatives : une vue statistique indisponible ne doit jamais bloquer l'ouverture du catalogue client.
  // Même en mode invité, les prestations et les actualités publiques doivent être disponibles.\n  for (const r of guest ? [sv, news] : [sv, ord, profiles, news, ads, settings, expenses, payments, notifications, promotions, wallet, pickupPoints]) if (r.error) throw r.error;
  const orderIds = (ord.data ?? []).map((o: any) => o.id);
  const [items, files, messages, likes, clientPayments] = await Promise.all([
    !quick && orderIds.length ? sb.from("order_items").select("id,order_id,service_id,name_snapshot,quantity").in("order_id", orderIds) : Promise.resolve({ data: [], error: null }),
    !quick && orderIds.length ? sb.from("order_files").select("id,order_id,file_name,storage_path,kind").in("order_id", orderIds) : Promise.resolve({ data: [], error: null }),
    !quick && orderIds.length ? sb.from("messages").select("id,order_id,body,sender_role,created_at,kind,audio_path,attachment_path,file_name").in("order_id", orderIds).is("deleted_at", null).order("created_at") : Promise.resolve({ data: [], error: null }),
    !guest && (news.data ?? []).length ? sb.from("news_likes").select("news_id").eq("user_id", userId).in("news_id", (news.data ?? []).map((item: any) => item.id)) : Promise.resolve({ data: [], error: null }),
    !quick && !admin && orderIds.length ? sb.from("payments").select("id,order_id,status,amount_fcfa,confirmed_at,created_at,proof_path,method").in("order_id", orderIds).order("created_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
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
    const rawStatus = String(o.status ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    const status: Status = ["annulee", "annule", "cancelled", "canceled", "cancel"].includes(rawStatus)
      ? "annulee"
      : ["terminee", "termine", "completed", "complete", "done"].includes(rawStatus)
        ? "terminee"
        : ["en_cours", "en cours", "in_progress"].includes(rawStatus)
          ? "en_cours"
          : pay?.status === "confirme"
            ? (hasDeliverable ? "terminee" : "en_cours")
            : "nouvelle_demande";
    return {
      id: o.id, num: o.number, clientId: o.client_id,
      client: [p?.first_name, p?.last_name].filter(Boolean).join(" ") || p?.phone || "Client",
      phone: p?.phone ?? "", status, pay: pay?.status ?? "aucun", payId: pay?.id, hasDeliverable,
      total: Number(o.total_fcfa ?? 0), priceFinalized: o.price_finalized !== false, date: isoDate(o.created_at), iso: o.created_at, proof: pay?.proof_path ?? null,
      item: its.map((x: any) => { const name = x.name_snapshot; const quantity = Math.max(1, Number(x.quantity ?? 1)); return name ? `${name}${quantity > 1 ? ` × ${quantity}` : ""}` : null; }).filter(Boolean).join(", ") || "Prestation",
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
  const ns = (news.data ?? []).map((n: any) => ({ id: n.id, t: n.title, b: n.body ?? "", img: resolveSupabaseUrl(n.image_url), cat: n.category, status: n.status, iso: n.published_at, likes: Number(n.likes_count ?? 0), liked: liked.has(n.id) }));
  return {
    ...defaults,
    services: (sv.data ?? []).map((x: any) => ({ id: x.id, name: x.name, desc: x.short_description ?? "", price: Number(x.indicative_price_fcfa ?? 0), pricingType: x.pricing_type === "from" || x.pricing_type === "admin" || x.pricing_type === "per_page" ? x.pricing_type : "fixed", startingPrice: x.starting_price_fcfa == null ? null : Number(x.starting_price_fcfa), icon: resolveSupabaseUrl(x.icon) ?? "📄", active: x.active !== false, category: x.category ?? "secretariat_documents", kind: x.kind ?? "prestation", filePath: x.file_path ?? null, stockQuantity: x.stock_quantity ?? null, condition: x.condition ?? null })),
    popularServices: (popular.data ?? []).map((x: any) => ({ serviceId: Number(x.service_id), orderCount: Number(x.order_count), quantity: Number(x.quantity) })),
     showPopularServices: st.show_popular_services !== false, popularServicesMode: st.popular_services_mode === "manual" ? "manual" : "automatic", popularServiceIds: Array.isArray(st.popular_service_ids) ? st.popular_service_ids.map(Number).filter(Number.isFinite) : [], showHardwareSection: st.show_hardware_section !== false, hiddenCatalogCategories: Array.isArray(st.hidden_catalog_categories) ? st.hidden_catalog_categories : defaults.hiddenCatalogCategories,
    promotions: (promotions.data ?? []).map((p: any) => ({ id: p.id, label: p.label, percent: Number(p.percent), active: p.active !== false, starts_at: p.starts_at ?? null, ends_at: p.ends_at ?? null })),
    wallet: (wallet.data ?? []).map((w: any) => ({ id: w.id, kind: w.kind, amount: Number(w.amount_fcfa), note: w.note ?? "", created_at: w.created_at })),
    discountPercent: Math.max(0, ...(promotions.data ?? []).filter((p: any) => p.active && (!p.starts_at || new Date(p.starts_at).getTime() <= Date.now()) && (!p.ends_at || new Date(p.ends_at).getTime() >= Date.now())).map((p: any) => Number(p.percent) || 0)),
    orders: mappedOrders,
    clients: (profiles.data ?? []).map((p: any) => ({ id: p.id, name: [p.first_name,p.last_name].filter(Boolean).join(" ") || p.phone || "Client", phone: p.phone ?? "" })),
    pays: ps, exps: ex, expenses: ex,
    news: ns,
    ads: (ads.data ?? []).map((x: any) => ({ id: x.id, title: x.title ?? "Publicité", image: resolveSupabaseUrl(x.image_url), active: x.active !== false })),
    brand: st.brand_name ?? defaults.brand, slogan: st.slogan ?? defaults.slogan,
    catalogEyebrow: st.catalog_eyebrow ?? defaults.catalogEyebrow,
    catalogTitle: st.catalog_title ?? defaults.catalogTitle,
    catalogDescription: st.catalog_description ?? defaults.catalogDescription,
    catalogTrustText: st.catalog_trust_text ?? defaults.catalogTrustText,
    clientIconConfig: (st.client_icon_config && typeof st.client_icon_config === "object" ? st.client_icon_config : {}) as Record<string, string>,
    colors: { primary: st.color_primary ?? defaults.colors.primary, dark: st.color_dark ?? defaults.colors.dark, accent: st.color_accent ?? defaults.colors.accent },
    logoUrl: resolveSupabaseUrl(st.logo_url), homePhoto: resolveSupabaseUrl(st.home_photo_url),
    welcomeTitle: st.welcome_title ?? defaults.welcomeTitle, welcomeText: st.welcome_text ?? defaults.welcomeText,
    welcomeButton: st.welcome_button_label ?? defaults.welcomeButton,
    deliveryDigitalEnabled: st.delivery_digital_enabled ?? true, deliveryHomeEnabled: st.delivery_home_enabled ?? false, deliveryHomeCities: st.delivery_home_cities ?? [], deliveryHomeFee: Number(st.delivery_home_fee_fcfa ?? 0), deliveryPickupEnabled: st.delivery_pickup_enabled ?? false, pickupPoints: (pickupPoints.data ?? []).map((p: any) => ({ id: p.id, name: p.name, city: p.city, address: p.address, instructions: p.instructions ?? null })),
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
    // Les anciennes copies locales peuvent ne pas contenir les nouveaux paramètres d'icônes.
    // Fusionner les valeurs par défaut évite qu'un cache ancien fasse planter l'accueil.
    return {
      ...defaults,
      ...parsed.store,
      colors: { ...defaults.colors, ...(parsed.store.colors ?? {}) },
      clientIconConfig: parsed.store.clientIconConfig && typeof parsed.store.clientIconConfig === "object"
        ? parsed.store.clientIconConfig
        : {},
    };
  } catch { return null; }
}
function writeStoreCache(role: string, userId: string, store: Store) {
  try {
    localStorage.setItem(storeCacheKey(role, userId), JSON.stringify({ savedAt: Date.now(), store }));
  } catch { /* Cache facultatif : quota ou stockage indisponible. */ }
}
async function loadPopularServices(): Promise<Store["popularServices"]> {
  const { data, error } = await sb.from("client_popular_services")
    .select("service_id,order_count,quantity")
    .order("order_count", { ascending: false })
    .order("quantity", { ascending: false })
    .limit(4);
  if (error) throw error;
  return (data ?? []).map((row: any) => ({
    serviceId: Number(row.service_id),
    orderCount: Number(row.order_count),
    quantity: Number(row.quantity),
  }));
}
export function useCyber(role: string, userId: string, guest = false) {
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
      const next = await loadStore(role, userId, false, guest);
      writeStoreCache(role, userId, next);
      setS(next); setHasCache(true); setErr(false); applyCurrentBrand(next);
    } catch (e) {
      console.error("CYBER data load:", e);
      // Si une copie locale existe, conserver l'application utilisable pendant une panne réseau.
      setErr(!readStoreCache(role, userId));
    }
  }, [role, userId, guest]);
  useEffect(() => {
    let active = true;
    const syncStore = async () => {
      try {
        // Une seule synchronisation complète évite le second remplacement visuel
        // qui donnait l'impression que l'application se rechargeait deux fois.
        // Si un cache existe, il reste affiché pendant cette synchronisation.
        const complete = await loadStore(role, userId, false, guest);
        if (!active) return;
        writeStoreCache(role, userId, complete);
        setS(complete); setHasCache(true); setErr(false); applyCurrentBrand(complete);
      } catch (e) {
        console.error("CYBER data load:", e);
        if (active && !hasCache) setErr(!readStoreCache(role, userId));
      }
    };
    void syncStore();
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
    const tables = guest ? ["news","ads","services","app_settings"] : ["messages","notifications","orders","order_files","payments","news","ads","services","app_settings","promotions"];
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
  }, [role, userId, guest, reload]);
  // Les tendances sont recalculées régulièrement, même lorsqu'une commande vient d'un autre client.
  useEffect(() => {
    if (guest) return;
    const refreshPopularity = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const popularServices = await loadPopularServices();
        setS((current) => {
          const next = { ...current, popularServices };
          writeStoreCache(role, userId, next);
          return next;
        });
      } catch (error) {
        console.error("CYBER popular services refresh:", error);
      }
    };
    const timer = window.setInterval(() => { void refreshPopularity(); }, 5 * 60 * 1000);
    window.addEventListener("focus", refreshPopularity);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshPopularity);
    };
  }, [role, userId, guest]);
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
  const path = await upload(file, orderId);
  const { error } = await sb.from("order_files").insert({ order_id: orderId, uploader_id: userId, kind, file_name: file.name, mime_type: file.type, size_bytes: file.size, storage_path: path });
  if (error) throw error;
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
    const row = { name: x.name, short_description: x.desc, indicative_price_fcfa: x.price, pricing_type: x.pricingType === "per_page" ? "per_page" : "fixed", starting_price_fcfa: null, icon: x.icon, active: x.active, kind: x.kind ?? "prestation", file_path: x.filePath ?? null };
    const q = ("id" in x && x.id) ? sb.from("services").update(row).eq("id", x.id) : sb.from("services").insert(row);
    const { error } = await q; if (error) throw error;
  },
  saveProduct: async (x: { name: string; desc: string; price: number; file: File }) => {
    const path = await upload(x.file, "products", "products");
    const { error } = await sb.from("services").insert({
      name: x.name, short_description: x.desc, indicative_price_fcfa: x.price,
      icon: "📦", active: true, kind: "produit", file_path: path,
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
  deleteOwnMessage: async (messageId: string) => {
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
  requestOrderCancellation: async (orderId: string, reason: string) => {
    const { error } = await sb.rpc("request_order_cancellation", { p_order_id: orderId, p_reason: reason.trim() });
    if (error) throw error;
  },
  reviewOrderCancellation: async (requestId: string, decision: "approved" | "rejected", note = "") => {
    const { error } = await sb.rpc("review_order_cancellation", { p_request_id: requestId, p_decision: decision, p_admin_note: note.trim() || null });
    if (error) throw error;
  },
  setStatus: (orderId: string, status: Status) => sb.from("orders").update({ status, updated_at: new Date().toISOString() }).eq("id", orderId),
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
    const { data, error } = await sb.from("messages") .select("id,client_id,body,sender_role,created_at,kind,audio_path,attachment_path,file_name")
      .eq("client_id", clientId).eq("thread", "support").is("order_id", null).is("deleted_at", null).order("created_at", { ascending: true }).limit(150);
    if (error) throw error;
    return (data ?? []) as SupportMessage[];
  },
  loadSupportInbox: async () => {
    const { data, error } = await sb.from("messages") .select("id,client_id,body,sender_role,created_at,kind,audio_path,attachment_path,file_name")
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
    const path = await upload(file, orderId, "order-files");
    const { data: order, error: orderError } = await sb.from("orders").select("client_id").eq("id", orderId).single();
    if (orderError || !order) throw orderError ?? new Error("Commande introuvable");
    const kind = role === "admin" ? "deliverable" : "client_upload";
    const { error: fileError } = await sb.from("order_files").insert({
      order_id: orderId, uploader_id: userId, kind, file_name: file.name,
      mime_type: file.type, size_bytes: file.size, storage_path: path,
    });
    if (fileError) throw fileError;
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
  verifySebpayPayment: async (orderId: string, checkoutSessionId?: string, returnToken?: string, paymentResult?: "return" | "cancel"): Promise<{ paid: boolean; status?: string; checkout_url?: string }> => {
    const { data, error } = await sb.functions.invoke("verify-sebpay-payment", {
      body: returnToken
        ? { return_token: returnToken, ...(checkoutSessionId ? { checkout_session_id: checkoutSessionId } : {}), ...(paymentResult ? { payment_result: paymentResult } : {}) }
        : checkoutSessionId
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
    return { paid: data?.paid === true, status: data?.status, checkout_url: typeof data?.checkout_url === "string" ? data.checkout_url : undefined };
  },
  placeOrder: async (services: Service[], description: string, userId: string, quantities: Record<number, number> = {}, delivery: { method: DeliveryMethod; city?: string; address?: string; instructions?: string; pickupPointId?: string } = { method: "digital" }) => {
    if (!services.length) throw new Error("Choisissez au moins une prestation.");
    const p_items = services.map((service) => ({ id: service.id, qty: Math.max(1, Math.floor(quantities[service.id] ?? 1)) }));
    const { data: orderId, error } = await sb.rpc("place_order_with_delivery", { p_items, p_desc: description, p_delivery_method: delivery.method, p_delivery_city: delivery.city ?? null, p_delivery_address: delivery.address ?? null, p_delivery_instructions: delivery.instructions ?? null, p_pickup_point_id: delivery.pickupPointId ?? null });
    if (error) throw error;
    if (!orderId) throw new Error("La commande n'a pas été créée.");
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
  addExpense: (description: string, amount: number, date: string) => sb.from("expenses").insert({ description, amount_fcfa: amount, expense_date: date }),
  addPromotion: (label: string, percent: number) => sb.from("promotions").insert({ label, percent, active: true }),
  setPromotion: (id: number, active: boolean) => sb.from("promotions").update({ active }).eq("id", id),
  addWalletWithdrawal: (amount: number, note: string) => sb.from("wallet_entries").insert({ kind: "retrait", amount_fcfa: amount, note }),
};
