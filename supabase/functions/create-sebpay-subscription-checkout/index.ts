import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";

const json = (body: unknown, status = 200, headers: Record<string,string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type":"application/json", "Cache-Control":"no-store", ...headers } });
const allowedOrigins = new Set(["https://cyber-client-live.konetahir10.workers.dev","https://localhost","http://localhost","capacitor://localhost","ionic://localhost"]);
const cors = (origin: string | null, clientUrl: string) => ({
  "Access-Control-Allow-Origin": origin && (origin === new URL(clientUrl).origin || allowedOrigins.has(origin)) ? origin : new URL(clientUrl).origin,
  "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods":"POST, OPTIONS", "Vary":"Origin"
});

Deno.serve(async (req) => {
  const clientUrl = Deno.env.get("CYBER_CLIENT_URL") || "";
  let headers: Record<string,string> = {};
  try { if (clientUrl) headers = cors(req.headers.get("Origin"), clientUrl); } catch { return json({error:"URL client non configurée."},503); }
  if (req.method === "OPTIONS") return new Response("ok",{headers});
  if (req.method !== "POST") return json({error:"Méthode non autorisée."},405,headers);

  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const publicKey = Deno.env.get("SEBPAY_PUBLIC_KEY"), secretKey = Deno.env.get("SEBPAY_SECRET_KEY");
  if (!url || !anon || !service || !publicKey || !secretKey || !clientUrl) return json({error:"Paiement SebPay non configuré."},503,headers);
  if (!publicKey.startsWith("pk_live_") || !secretKey.startsWith("sk_live_")) return json({error:"Les clés SebPay LIVE sont requises."},503,headers);

  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) return json({error:"Connexion requise."},401,headers);
  const userClient = createClient(url,anon,{global:{headers:{Authorization:authHeader}}});
  const {data:auth,error:authError} = await userClient.auth.getUser();
  if (authError || !auth.user) return json({error:"Session invalide. Reconnectez-vous."},401,headers);

  let input: {plan_id?:string};
  try { input = await req.json(); } catch { return json({error:"Requête invalide."},400,headers); }
  if (!input.plan_id) return json({error:"Formule manquante."},400,headers);

  const admin = createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:subscriptionId,error:requestError} = await userClient.rpc("request_cyber_subscription",{p_plan_id:input.plan_id});
  if (requestError || !subscriptionId) return json({error:requestError?.message || "Impossible de préparer l’abonnement."},400,headers);

  const {data:subscription,error:subError} = await admin.from("cyber_subscriptions")
    .select("id,client_id,plan_id,status").eq("id",subscriptionId).maybeSingle();
  if (subError || !subscription || subscription.client_id !== auth.user.id) return json({error:"Abonnement introuvable."},404,headers);
  if (subscription.status === "active") return json({already_active:true},200,headers);
  if (subscription.status !== "pending") return json({error:"Cet abonnement ne peut plus être payé."},409,headers);

  const {data:plan,error:planError} = await admin.from("cyber_subscription_plans")
    .select("price_fcfa,duration_days,active,published,name").eq("id",subscription.plan_id).maybeSingle();
  const amount = Number(plan?.price_fcfa);
  if (planError || !plan || !plan.active || !plan.published || !Number.isSafeInteger(amount) || amount < 1 || !Number.isInteger(plan.duration_days) || plan.duration_days < 1)
    return json({error:"Le prix ou la durée de cette formule n’est pas correctement configuré."},409,headers);

  let externalReference = "";
  let {data:payment,error:paymentError} = await admin.from("cyber_subscription_payments")
    .select("id,provider_ref,external_reference,amount_fcfa,duration_days,status").eq("subscription_id",subscription.id).eq("status","pending").order("created_at",{ascending:false}).limit(1).maybeSingle();
  if (paymentError) return json({error:"Impossible de vérifier le paiement existant."},500,headers);
  if (payment) externalReference = payment.external_reference;
  if (payment && (Number(payment.amount_fcfa)!==amount || Number(payment.duration_days)!==Number(plan.duration_days)))
    return json({error:"Le prix de la formule a changé. Contactez NEXO avant de continuer."},409,headers);
  if (payment?.status === "confirmed") return json({already_paid:true},200,headers);
  if (payment?.provider_ref) {
    try {
      const check = await fetch("https://newapi.sebpay.bj/api/v1/checkout/sessions/"+encodeURIComponent(payment.provider_ref),{headers:{"X-Public-Key":publicKey,"X-Secret-Key":secretKey,"Accept":"application/json"}});
      const payload = await check.json().catch(()=>({}));
      const session = payload?.data?.session || payload?.data || payload?.session || payload;
      if (check.ok && session.id===payment.provider_ref && session.external_reference===externalReference &&
          Number(session.amount)===amount && session.currency==="XOF" && session.transaction_status!=="approved" &&
          session.status!=="expired" && typeof session.checkout_url==="string" && session.checkout_url.startsWith("https://"))
        return json({checkout_url:session.checkout_url,subscription_id:subscription.id,resumed:true},200,headers);
      if (session.transaction_status==="approved") {
        const {error:activationError} = await admin.rpc("confirm_cyber_subscription_payment",{
          p_payment_id:payment.id,p_provider_ref:payment.provider_ref,p_event_id:"sebpay-session-"+payment.provider_ref
        });
        if (activationError) return json({error:"SebPay confirme le paiement, mais l’activation est en cours de traitement. Actualisez dans un instant."},409,headers);
        return json({already_paid:true},200,headers);
      }
      if (session.status!=="expired") return json({error:"La session de paiement existe déjà mais ne peut pas être reprise."},409,headers);
      await admin.from("cyber_subscription_payments").update({status:"failed"}).eq("id",payment.id).eq("status","pending");
      payment = null;
    } catch { return json({error:"Impossible de vérifier la session SebPay existante."},502,headers); }
  }

  if (!payment) {
    const paymentId = crypto.randomUUID();
    externalReference = "NEXO-SUB-" + subscription.id + "-" + paymentId;
    const {data:created,error:createError} = await admin.from("cyber_subscription_payments").insert({
      id:paymentId,subscription_id:subscription.id,external_reference:externalReference,amount_fcfa:amount,duration_days:plan.duration_days,status:"pending"
    }).select("id").single();
    if (createError || !created) return json({error:"Impossible de préparer le paiement. Réessayez."},409,headers);
    payment = {id:created.id,provider_ref:null,external_reference:externalReference,amount_fcfa:amount,duration_days:plan.duration_days,status:"pending"};
  } else { externalReference = payment.external_reference; }

  const callback = url.replace(/\/$/,"")+"/functions/v1/sebpay-subscription-webhook";
  const redirect = new URL("/?subscription_payment=return",clientUrl).toString();
  const cancelRedirect = new URL("/?subscription_payment=cancel",clientUrl).toString();
  let response: Response;
  try {
    response = await fetch("https://newapi.sebpay.bj/api/v1/checkout/sessions",{
      method:"POST",headers:{"X-Public-Key":publicKey,"X-Secret-Key":secretKey,"Content-Type":"application/json","Accept":"application/json"},
      body:JSON.stringify({amount,currency:"XOF",redirect_url:redirect,cancel_url:cancelRedirect,
        external_reference:externalReference,description:"Abonnement NEXO - "+plan.name,
        metadata:{subscription_id:subscription.id,payment_id:payment.id,client_id:auth.user.id}})
    });
  } catch { return json({error:"SebPay est temporairement inaccessible. Aucun paiement n’a été confirmé."},502,headers); }
  const payload = await response.json().catch(()=>({}));
  const session = payload?.data?.session || payload?.data || payload?.session || payload;
  let checkoutUrl: URL | null = null;
  try { if (typeof session.checkout_url==="string") checkoutUrl=new URL(session.checkout_url); } catch {}
  if (!response.ok || typeof session.id!=="string" || !checkoutUrl || checkoutUrl.protocol!=="https:" ||
      session.external_reference!==externalReference || Number(session.amount)!==amount || session.currency!=="XOF") {
    return json({error:payload?.message || session?.message || "SebPay n’a pas fourni une session de paiement valide."},502,headers);
  }
  const {error:updateError} = await admin.from("cyber_subscription_payments").update({provider_ref:session.id})
    .eq("id",payment.id).eq("status","pending");
  if (updateError) return json({error:"La session a été créée mais n’a pas pu être enregistrée. Contactez NEXO avant de recommencer."},500,headers);
  return json({checkout_url:checkoutUrl.toString(),subscription_id:subscription.id},200,headers);
});
