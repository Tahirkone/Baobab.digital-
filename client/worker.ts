const SUPABASE_ORIGIN = "https://viqburwdsjdatystlaxf.supabase.co";
const PROXY_PREFIX = "/supabase/";

interface Env {
  ASSETS: Fetcher;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const incoming = new URL(request.url);

    // Relais strict vers le seul projet Supabase de CYBER.
    // Aucun nom d'hôte fourni par le visiteur n'est utilisé.
    if (incoming.pathname.startsWith(PROXY_PREFIX)) {
      const upstreamUrl = new URL(
        incoming.pathname.slice(PROXY_PREFIX.length) + incoming.search,
        SUPABASE_ORIGIN + "/"
      );
      const upstreamRequest = new Request(upstreamUrl.toString(), request);
      const response = await fetch(upstreamRequest);

      // Réécrire les redirections internes pour conserver le relais Cloudflare.
      const location = response.headers.get("Location");
      if (location) {
        try {
          const redirected = new URL(location);
          if (redirected.origin === SUPABASE_ORIGIN) {
            const headers = new Headers(response.headers);
            headers.set("Location", "/supabase" + redirected.pathname + redirected.search + redirected.hash);
            return new Response(response.body, {
              status: response.status,
              statusText: response.statusText,
              headers,
            });
          }
        } catch {
          // Conserver toute valeur Location qui n'est pas une URL absolue.
        }
      }
      return response;
    }

    return env.ASSETS.fetch(request);
  },
};
