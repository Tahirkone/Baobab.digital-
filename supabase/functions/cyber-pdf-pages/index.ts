import { PDFDocument, degrees, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";

const allowedOrigin = "https://cyber-client-live.konetahir10.workers.dev";
const corsHeaders = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
};
function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
function quotaMessage(reason: string) {
  const messages: Record<string,string> = {
    authentication_required: "Connectez-vous à votre compte CYBER pour modifier les pages.",
    no_active_plan: "Aucune formule active n'est disponible pour votre compte.",
    not_included_in_plan: "Cette modification n'est pas comprise dans votre formule actuelle.",
    quota_exceeded: "Votre quota de modification de pages est épuisé.",
    action_limit_reached: "Le nombre de pages dépasse la limite autorisée par action.",
    service_unavailable: "La modification des pages est temporairement indisponible.",
  };
  return messages[reason] || "Le contrôle de votre formule a échoué. Réessayez.";
}
Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  if (request.headers.get("Origin") !== allowedOrigin) return json({ error: "Origine non autorisée." }, 403);

  const authorization = request.headers.get("Authorization") || "";
  const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!accessToken || !supabaseUrl || !anonKey) return json({ error: "Connectez-vous à votre compte CYBER pour utiliser cette fonction." }, 401);
  const userCheck = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` },
  }).catch(() => null);
  if (!userCheck?.ok) return json({ error: "Votre session a expiré. Reconnectez-vous puis réessayez." }, 401);

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const action = form?.get("action");
  if (!(file instanceof File) || (action !== "rotate" && action !== "delete" && action !== "number")) return json({ error: "Envoyez un PDF et choisissez une modification." }, 400);
  if (file.size < 8 || file.size > 25 * 1024 * 1024) return json({ error: "Taille maximale du PDF : 25 Mo." }, 413);
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) return json({ error: "Sélectionnez un fichier PDF." }, 415);

  let input: Uint8Array;
  let pageCount = 0;
  let units = 0;
  let angle = 90;
  let firstNumber = 1;
  let indexes: number[] = [];
  try {
    input = new Uint8Array(await file.arrayBuffer());
    if (String.fromCharCode(...input.slice(0, 5)) !== "%PDF-") return json({ error: "Le fichier PDF est invalide." }, 400);
    const source = await PDFDocument.load(input, { ignoreEncryption: false, updateMetadata: false });
    pageCount = source.getPageCount();
    if (pageCount < 1 || pageCount > 200) return json({ error: "Le PDF doit contenir entre 1 et 200 pages." }, 413);
    if (action === "rotate") {
      angle = Number(form?.get("angle"));
      if (![90, 180, 270, -90].includes(angle)) return json({ error: "Choisissez une rotation de 90, 180 ou 270 degrés." }, 400);
      units = pageCount;
    } else if (action === "number") {
      firstNumber = Number(form?.get("first"));
      if (!Number.isInteger(firstNumber) || firstNumber < 1 || firstNumber > 999999 || firstNumber + pageCount - 1 > 999999) return json({ error: "Indiquez un numéro de départ valide." }, 400);
      units = pageCount;
    } else {
      const raw = form?.get("pages");
      if (typeof raw !== "string" || !raw.trim()) return json({ error: "Indiquez les pages à supprimer, par exemple 2,4." }, 400);
      const values = raw.split(",").map((value) => Number(value.trim()));
      if (values.some((value) => !Number.isInteger(value) || value < 1 || value > pageCount) || new Set(values).size !== values.length) {
        return json({ error: "La liste des pages est invalide ou contient des doublons." }, 400);
      }
      indexes = values.map((value) => value - 1);
      if (indexes.length >= pageCount) return json({ error: "Un PDF doit conserver au moins une page." }, 400);
      units = indexes.length;
    }
  } catch {
    return json({ error: "Le PDF est endommagé ou protégé." }, 400);
  }

  let reservationId: string | null = null;
  try {
    const reserveResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/reserve_cyber_service_quota`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_service_code: action === "number" ? "pdf_page_numbers" : "pdf_rotate_delete", p_units: units, p_reference_id: crypto.randomUUID() }),
    });
    if (!reserveResponse.ok) return json({ error: "Le contrôle de votre formule est temporairement indisponible." }, 503);
    const reserveData = await reserveResponse.json();
    const reservation = Array.isArray(reserveData) ? reserveData[0] : reserveData;
    if (!reservation?.allowed || typeof reservation.reservation_id !== "string") return json({ error: quotaMessage(String(reservation?.reason || "unknown")) }, 403);
    reservationId = reservation.reservation_id;

    const source = await PDFDocument.load(input, { ignoreEncryption: false, updateMetadata: false });
    if (action === "rotate") {
      source.getPages().forEach((page) => page.setRotation(degrees((page.getRotation().angle + angle + 360) % 360)));
    } else if (action === "number") {
      const font = await source.embedFont(StandardFonts.Helvetica);
      source.getPages().forEach((page, index) => {
        const label = String(firstNumber + index);
        const size = 10;
        const width = font.widthOfTextAtSize(label, size);
        page.drawText(label, { x: (page.getWidth() - width) / 2, y: 22, size, font, color: rgb(0.35, 0.38, 0.43) });
      });
    } else {
      [...indexes].sort((a,b) => b-a).forEach((index) => source.removePage(index));
    }
    const result = await source.save({ useObjectStreams: true });
    if (result.byteLength < 8 || result.byteLength > 30 * 1024 * 1024) throw new Error("OUTPUT_INVALID");

    const commitResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/commit_cyber_service_reservation`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_reservation_id: reservationId }),
    });
    if (!commitResponse.ok) throw new Error("QUOTA_COMMIT_FAILED");
    const committed = await commitResponse.json();
    if (committed !== "committed" && committed !== "already_committed") throw new Error("QUOTA_COMMIT_FAILED");
    reservationId = null;

    const outputBytes = new Uint8Array(result.byteLength);
    outputBytes.set(result);
    return new Response(outputBytes.buffer, { status: 200, headers: {
      ...corsHeaders,
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="cyber-pages-modifiees.pdf"',
    }});
  } catch {
    if (reservationId) await fetch(`${supabaseUrl}/rest/v1/rpc/release_cyber_service_reservation`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_reservation_id: reservationId }),
    }).catch(() => null);
    return json({ error: "La modification a échoué. Votre quota a été libéré si le serveur a pu confirmer l'échec." }, 502);
  }
});
