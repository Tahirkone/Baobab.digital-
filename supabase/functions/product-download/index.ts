import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !serviceKey) return json({ error: "Configuration serveur incomplète." }, 503);

  const userClient = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "Connexion requise." }, 401);

  const body = await req.json().catch(() => ({}));
  if (typeof body.order_id !== "string" || !Number.isInteger(body.service_id)) return json({ error: "Commande ou produit invalide." }, 400);

  const admin = createClient(url, serviceKey);
  const [{ data: order }, { data: profile }] = await Promise.all([
    admin.from("orders").select("id,client_id,total_fcfa,price_finalized").eq("id", body.order_id).maybeSingle(),
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
  ]);
  if (!order) return json({ error: "Commande introuvable." }, 404);
  if (order.client_id !== user.id && profile?.role !== "admin") return json({ error: "Accès refusé." }, 403);
  if (order.price_finalized !== true) return json({ error: "Le prix définitif doit être confirmé avant le téléchargement." }, 409);

  const [{ data: payment }, { data: item }, { data: product }] = await Promise.all([
    admin.from("payments").select("id").eq("order_id", order.id).eq("status", "confirme").limit(1).maybeSingle(),
    admin.from("order_items").select("id").eq("order_id", order.id).eq("service_id", body.service_id).maybeSingle(),
    admin.from("services").select("id,name,kind,file_path").eq("id", body.service_id).maybeSingle(),
  ]);
  if (!item || !product || product.kind !== "produit" || !product.file_path) return json({ error: "Produit non associé à cette commande." }, 404);
  if (Number(order.total_fcfa) > 0 && !payment) return json({ error: "Le téléchargement sera disponible après confirmation du paiement." }, 402);

  const { data: file, error } = await admin.storage.from("products").download(product.file_path);
  if (error || !file) return json({ error: "Fichier du produit introuvable." }, 404);
  const filename = String(product.name ?? "produit").replace(/[^a-zA-Z0-9._ -]/g, "_").slice(0, 80) + "." + (product.file_path.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "") || "bin");
  return new Response(file, {
    headers: {
      ...cors,
      "Content-Type": file.type || "application/octet-stream",
      "Content-Disposition": 'attachment; filename="' + filename + '"',
      "Cache-Control": "no-store",
    },
  });
});
