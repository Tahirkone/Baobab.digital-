// Legacy PIN-only sign-in endpoint disabled.
// Administrators must authenticate with their own email/password first,
// then use the per-user PIN gate handled by the admin-pin function.
// This prevents a four-digit PIN from acting as a standalone account login.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  return new Response(
    JSON.stringify({ error: "Cette méthode de connexion n'est plus disponible. Connectez-vous avec votre mot de passe, puis votre PIN personnel." }),
    { status: 410, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});
