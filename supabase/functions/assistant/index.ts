import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!url || !anon || !service) return json({ error: "Configuration serveur incomplète." }, 503);

  const auth = req.headers.get("Authorization") ?? "";
  const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "Connexion requise." }, 401);
  if (!apiKey) return json({ error: "Assistant IA non configuré." }, 503);

  let payload: { order_id?: string; event?: string; thread?: string } = {};
  try { payload = await req.json(); } catch { return json({ error: "Requête invalide." }, 400); }
  const orderId = payload.order_id ?? null;
  const event = payload.event ?? "message";
  const thread = orderId ? "order" : (payload.thread === "support" ? "support" : "ai");
  const admin = createClient(url, service);
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const actorIsAdmin = profile?.role === "admin";
  let conversationClientId = user.id;

  let orderContext = "";
  if (orderId) {
    const { data: order, error } = await admin.from("orders")
      .select("id,number,status,total_fcfa,description,created_at,client_id")
      .eq("id", orderId).maybeSingle();
    if (error || !order) return json({ error: "Commande introuvable ou accès refusé." }, 404);
    if (order.client_id !== user.id && !actorIsAdmin) return json({ error: "Accès refusé." }, 403);
    if (actorIsAdmin && !["order_status_changed", "order_price_changed", "payment_status_changed"].includes(event)) {
      return json({ error: "Événement réservé au client ou non autorisé." }, 403);
    }
    conversationClientId = order.client_id;
    const [{ data: items }, { data: payments }] = await Promise.all([
      admin.from("order_items").select("name_snapshot,quantity,unit_price_fcfa").eq("order_id", orderId),
      admin.from("payments").select("status,method").eq("order_id", orderId).order("created_at", { ascending: false }).limit(1),
    ]);
    orderContext = [
      "Commande du client :",
      "Numéro : " + order.number,
      "Statut réel : " + ({ nouvelle_demande: "demande reçue, en attente de traitement", en_cours: "en cours de traitement", terminee: "terminée", annulee: "annulée" }[order.status] ?? order.status),
      "Montant actuellement enregistré (à confirmer par l’administration si la demande est encore nouvelle) : " + order.total_fcfa + " FCFA",
      "Description : " + (order.description ?? "Non précisée"),
      "Prestations : " + (items ?? []).map((x) => x.name_snapshot + " × " + x.quantity).join(", "),
      "Paiement : " + ({ confirme: "confirmé", non_confirme: "en attente de vérification", refuse: "refusé", aucun: "aucun paiement enregistré" }[payments?.[0]?.status ?? "aucun"] ?? "statut non disponible"),
    ].join("\n");
  }

  if (!actorIsAdmin) {
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count, error: countError } = await admin.from("messages")
      .select("id", { count: "exact", head: true })
      .eq("sender_id", user.id).eq("sender_role", "client").gte("created_at", since);
    if (countError) return json({ error: "Impossible de vérifier la limite de messages." }, 503);
    if ((count ?? 0) > 30) return json({ error: "Limite de 30 messages par heure atteinte." }, 429);
  }

  let historyQuery = admin.from("messages").select("sender_role,body,created_at")
    .eq("client_id", conversationClientId).eq("thread", thread);
  if (orderId) historyQuery = historyQuery.eq("order_id", orderId);
  else historyQuery = historyQuery.is("order_id", null);
  const { data: history, error: historyError } = await historyQuery.order("created_at", { ascending: false }).limit(12);
  if (historyError) return json({ error: "Impossible de charger la conversation." }, 503);

  const messages = (history ?? []).reverse().filter((m) => m.body).map((m) => ({
    role: m.sender_role === "client" ? "user" : "assistant",
    content: m.body as string,
  }));

  if (event === "order_created") {
    messages.push({
      role: "user",
      content: "Événement automatique : le client vient de créer cette commande. Accueille-le, confirme que la demande a bien été enregistrée, explique les prochaines étapes et invite-le à utiliser cette conversation pour poser ses questions. Ne demande pas de renvoyer les informations déjà présentes.",
    });
  } else if (event === "order_message") {
    const last = messages[messages.length - 1];
    if (actorIsAdmin || !last || last.role !== "user") return json({ error: "Aucun nouveau message client à traiter." }, 400);
  } else if (event === "order_voice_received" || event === "support_voice_received") {
    if (actorIsAdmin || !messages.length || messages[messages.length - 1].role !== "user") {
      return json({ error: "Événement vocal non autorisé ou message client absent." }, 400);
    }
    messages.push({
      role: "user",
      content: event === "order_voice_received"
        ? "Événement : le client vient d'envoyer un message vocal dans cette commande. Tu ne peux pas écouter ni transcrire le fichier audio. Accuse réception honnêtement, précise qu'un membre de l'équipe pourra l'écouter et invite le client à ajouter un texte s'il souhaite une réponse immédiate."
        : "Événement : le client vient d'envoyer un message vocal au support général. Tu ne peux pas écouter ni transcrire le fichier audio. Accuse réception honnêtement, précise qu'un membre de l'équipe pourra l'écouter et invite le client à ajouter un texte s'il souhaite une réponse immédiate."
    });
  } else if (event === "order_voice_received" || event === "support_voice_received") {
    if (actorIsAdmin) return json({ error: "Événement vocal réservé au client." }, 403);
    if (event === "order_voice_received" && !orderId) return json({ error: "Commande requise." }, 400);
    if (event === "support_voice_received" && (orderId || thread !== "support")) return json({ error: "Fil de support invalide." }, 400);
    messages.push({
      role: "user",
      content: "Le client vient d'envoyer un message vocal. Tu ne peux ni écouter ni transcrire ce fichier audio. Accuse réception du vocal, explique qu'il est bien joint à la conversation et qu'un membre de l'administration va l'écouter et répondre. Ne prétends pas connaître le contenu du vocal et n'invente aucune information.",
    });
  } else if (["order_status_changed", "order_price_changed", "payment_status_changed"].includes(event)) {
    if (!actorIsAdmin || !orderId) return json({ error: "Événement réservé à l'administration." }, 403);
    const instruction = event === "order_status_changed"
      ? "L'administration vient de modifier le statut de la commande. Informe le client du statut réel indiqué dans le contexte, sans inventer de délai."
      : event === "order_price_changed"
      ? "L'administration vient de modifier le montant de la commande. Explique au client le montant actuel enregistré et précise que seul ce montant validé par l'administration fait foi."
      : "L'administration vient de mettre à jour le paiement. Explique uniquement le statut de paiement réel indiqué dans le contexte. Ne demande jamais de code secret.";
    messages.push({ role: "user", content: "Événement interne destiné à préparer une notification au client : " + instruction });
  } else if (!messages.length || messages[messages.length - 1].role !== "user") {
    return json({ error: "Aucun nouveau message à traiter." }, 400);
  }

  const { data: services } = await admin.from("services")
    .select("name,indicative_price_fcfa,kind").eq("active", true);
  const catalogue = (services ?? []).map((s) => "- " + s.name + " (" + s.kind + ") : " + s.indicative_price_fcfa + " FCFA").join("\n");

  const system = `Tu es l'assistant IA officiel de CYBER, au Burkina Faso.
Réponds en français simple, poli, rassurant et concis. Tu es transparent : ne prétends jamais être un humain ou un administrateur.
Catalogue actif :
${catalogue}
${orderContext}
Règles :
- Utilise uniquement les données de commande ci-dessus pour parler de son statut, montant et paiement.
- N'invente jamais un prix, un délai, une validation de paiement, une livraison ou une décision administrative.
- Tu peux expliquer les étapes et demander les informations réellement manquantes.
- Tu ne modifies jamais une commande, un prix, un paiement ou une annulation.
- Pour un litige, une réclamation, une question de paiement, une demande de décision ou si tu n'es pas sûr, indique que l'administration humaine doit reprendre la conversation.
- Ne demande jamais de code PIN, mot de passe ou code OTP.
- Ne divulgue aucune donnée d'un autre client.`;

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: "claude-sonnet-4-6", max_tokens: 500, system, messages }),
  });
  if (!response.ok) return json({ error: "L'assistant est indisponible pour le moment." }, 502);
  const output = await response.json();
  const answer = (output.content ?? []).filter((b: { type: string }) => b.type === "text")
    .map((b: { text: string }) => b.text).join("\n").trim();
  if (!answer) return json({ error: "Réponse vide." }, 502);

  const { error: saveError } = await admin.from("messages").insert({
    client_id: conversationClientId, order_id: orderId, thread, sender_role: "ai", body: answer, kind: "text",
  });
  if (saveError) return json({ error: "La réponse IA n'a pas pu être enregistrée." }, 500);
  return json({ ok: true, answer });
});
