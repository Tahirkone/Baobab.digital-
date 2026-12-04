import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");

  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "Connexion requise." }, 401);
  if (!apiKey) {
    return json({ error: "Assistant IA non configuré : la clé ANTHROPIC_API_KEY manque côté serveur." }, 503);
  }

  const admin = createClient(url, service);
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count, error: countError } = await admin
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("client_id", user.id)
    .eq("thread", "ai")
    .eq("sender_role", "client")
    .gte("created_at", since);

  if (countError) return json({ error: "Impossible de vérifier la limite de messages." }, 503);
  if ((count ?? 0) >= 30) {
    return json({ error: "Limite de 30 messages par heure atteinte. Réessayez plus tard." }, 429);
  }

  const { data: hist } = await admin
    .from("messages")
    .select("sender_role,body")
    .eq("client_id", user.id)
    .eq("thread", "ai")
    .order("created_at", { ascending: false })
    .limit(12);

  const msgs = (hist ?? [])
    .reverse()
    .filter((m) => m.body)
    .map((m) => ({
      role: m.sender_role === "client" ? "user" : "assistant",
      content: m.body as string,
    }));

  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") {
    return json({ error: "Aucun message à traiter." }, 400);
  }

  const { data: services } = await admin
    .from("services")
    .select("name,indicative_price_fcfa,kind")
    .eq("active", true);

  const catalogue = (services ?? [])
    .map((s) => `- ${s.name} (${s.kind}) : ${s.indicative_price_fcfa} FCFA`)
    .join("\n");

  const system = `Tu es l'assistant de Cyber, un service de CV, lettres de motivation et documents administratifs au Burkina Faso.
Réponds en français, de façon courte, claire et polie. Les prix sont en FCFA et fixes.
Catalogue actuel :
${catalogue}
Tu aides à choisir une prestation, expliques comment commander (choisir, envoyer, échanger, payer, récupérer) et comment payer par Orange Money.
Tu ne promets ni délai ni prix absent du catalogue. Pour un cas particulier, un litige ou un paiement, renvoie vers l'assistance humaine (onglet Messages, « Assistance Cyber »). Ne demande jamais de code PIN ni de code OTP.`;

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-6",
      max_tokens: 500,
      system,
      messages: msgs,
    }),
  });

  if (!response.ok) return json({ error: "L'assistant est indisponible pour le moment." }, 502);

  const output = await response.json();
  const answer = (output.content ?? [])
    .filter((block: { type: string }) => block.type === "text")
    .map((block: { text: string }) => block.text)
    .join("\n")
    .trim();

  if (!answer) return json({ error: "Réponse vide." }, 502);

  const { error: saveError } = await admin.from("messages").insert({
    client_id: user.id,
    thread: "ai",
    sender_role: "ai",
    body: answer,
    kind: "text",
  });

  if (saveError) {
    return json({ error: "La réponse a été générée mais n'a pas pu être enregistrée." }, 500);
  }

  return json({ ok: true });
});
