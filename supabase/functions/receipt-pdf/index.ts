import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { PDFDocument, StandardFonts, rgb } from "https://esm.sh/pdf-lib@1.17.1";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Configuration serveur incomplète." }, 503);
  const userClient = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "Connexion requise." }, 401);
  const body = await req.json().catch(() => ({}));
  if (typeof body.order_id !== "string") return json({ error: "Commande invalide." }, 400);

  const admin = createClient(url, service);
  const [{ data: order }, { data: profile }] = await Promise.all([
    admin.from("orders").select("id,number,client_id,total_fcfa,price_finalized,created_at").eq("id", body.order_id).maybeSingle(),
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
  ]);
  if (!order) return json({ error: "Commande introuvable." }, 404);
  if (order.client_id !== user.id && profile?.role !== "admin") return json({ error: "Accès refusé." }, 403);
  if (order.price_finalized !== true) return json({ error: "Le prix définitif doit être confirmé avant la délivrance du reçu." }, 409);

  const [{ data: payment }, { data: items }, { data: customer }, { data: settings }] = await Promise.all([
    admin.from("payments").select("id,amount_fcfa,receipt_no,confirmed_at,method").eq("order_id", order.id).eq("status", "confirme").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    admin.from("order_items").select("name_snapshot,quantity,unit_price_fcfa").eq("order_id", order.id),
    admin.from("profiles").select("first_name,last_name,phone").eq("id", order.client_id).maybeSingle(),
    admin.from("app_settings").select("brand_name,slogan,pay_phone").eq("id", 1).maybeSingle(),
  ]);
  if (Number(order.total_fcfa) > 0 && !payment) return json({ error: "Le reçu sera disponible après confirmation du paiement." }, 402);

  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595.28, 841.89]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.10, 0.14, 0.22), muted = rgb(0.38, 0.42, 0.49);
  const brand = settings?.brand_name ?? "CYBER";
  const customerName = [customer?.first_name, customer?.last_name].filter(Boolean).join(" ") || customer?.phone || "Client";
  const receiptNo = payment?.receipt_no || (Number(order.total_fcfa) === 0 ? "GRATUIT-" + order.number : "CYB-" + payment!.id.slice(0, 8).toUpperCase());
  const paidAmount = Number(payment?.amount_fcfa ?? order.total_fcfa);
  let y = 785;
  const line = (text: string, size = 11, font = regular, color = ink, x = 48) => { const safeText = text.replace(/[\u202F\u00A0]/g, " "); page.drawText(safeText.slice(0, 100), { x, y, size, font, color }); y -= size + 10; };
  line(brand, 24, bold); line(settings?.slogan ?? "Reçu de paiement", 10, regular, muted); y -= 12;
  line("REÇU DE PAIEMENT", 18, bold); line("Numéro du reçu : " + receiptNo, 11, bold); line("Commande : " + order.number, 11);
  line("Date : " + new Date(payment?.confirmed_at ?? order.created_at).toLocaleString("fr-FR"), 10, regular, muted); y -= 10;
  page.drawLine({ start: { x: 48, y }, end: { x: 547, y }, thickness: 1, color: rgb(0.82, 0.84, 0.88) }); y -= 24;
  line("Client : " + customerName, 11, bold); line("Téléphone : " + (customer?.phone ?? "Non renseigné"), 10, regular, muted); y -= 8;
  line("DÉTAIL DES PRESTATIONS", 12, bold);
  for (const item of items ?? []) { line((item.name_snapshot ?? "Prestation") + " × " + item.quantity, 10); line(Number(item.unit_price_fcfa ?? 0).toLocaleString("fr-FR") + " FCFA / unité", 9, regular, muted, 64); }
  y -= 8; page.drawLine({ start: { x: 48, y }, end: { x: 547, y }, thickness: 1, color: rgb(0.82, 0.84, 0.88) }); y -= 24;
  line("TOTAL : " + paidAmount.toLocaleString("fr-FR") + " FCFA", 16, bold);
  line("Mode : " + (payment?.method ?? "Promotion 100 %"), 10, regular, muted);
  line(Number(order.total_fcfa) === 0 ? "STATUT : OFFERT · 100 % DE RÉDUCTION" : "STATUT : PAYÉ ET CONFIRMÉ", 11, bold, rgb(0.08, 0.48, 0.28));
  y -= 20; line("Ce reçu confirme uniquement les informations de cette commande.", 9, regular, muted); line("Merci pour votre confiance.", 11, bold);
  page.drawText(brand + " · Document généré électroniquement", { x: 48, y: 32, size: 8, font: regular, color: muted });
  const pdfBytes = await pdf.save();
  const pdfBuffer = pdfBytes.buffer.slice(pdfBytes.byteOffset, pdfBytes.byteOffset + pdfBytes.byteLength) as ArrayBuffer;
  return new Response(pdfBuffer, { headers: { ...cors, "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="' + receiptNo + '.pdf"', "Cache-Control": "no-store" } });
});
