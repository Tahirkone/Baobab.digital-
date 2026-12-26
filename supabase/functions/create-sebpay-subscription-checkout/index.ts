import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";

const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store","Access-Control-Allow-Origin":Deno.env.get("CYBER_CLIENT_URL")??"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"}});
Deno.serve(async(req)=>{
  if(req.method==="OPTIONS") return json({ok:true});
  if(req.method!=="POST") return json({error:"Méthode non autorisée."},405);
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const pk=Deno.env.get("SEBPAY_PUBLIC_KEY"),sk=Deno.env.get("SEBPAY_SECRET_KEY"),clientUrl=Deno.env.get("CYBER_CLIENT_URL");
  if(!url||!anon||!service||!pk||!sk||!clientUrl||!pk.startsWith("pk_live_")||!sk.startsWith("sk_live_")) return json({error:"Paiement SEBPAY LIVE indisponible ou non configuré."},503);
  const authHeader=req.headers.get("Authorization")??"";
  if(!authHeader.startsWith("Bearer ")) return json({error:"Connexion requise."},401);
  const userClient=createClient(url,anon,{global:{headers:{Authorization:authHeader}}});
  const {data:{user},error:authError}=await userClient.auth.getUser();
  if(authError||!user) return json({error:"Session invalide. Reconnectez-vous."},401);
  let input:{plan_id?:string}; try{input=await req.json();}catch{return json({error:"Requête invalide."},400);}
  if(!input.plan_id) return json({error:"Formule manquante."},400);
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:profile}=await admin.from("profiles").select("role").eq("id",user.id).maybeSingle();
  if(profile?.role!=="client") return json({error:"Ce compte ne peut pas souscrire à une formule client."},403);
  const {data:plan,error:planError}=await admin.from("cyber_subscription_plans").select("id,name,price_fcfa,duration_days").eq("id",input.plan_id).eq("active",true).eq("published",true).maybeSingle();
  if(planError||!plan||!Number.isSafeInteger(Number(plan.price_fcfa))||Number(plan.price_fcfa)<200||!Number.isSafeInteger(Number(plan.duration_days))||Number(plan.duration_days)<=0) return json({error:"Cette formule n'est pas disponible ou son tarif est incorrect."},409);
  const {data:active}=await admin.from("cyber_subscriptions").select("id").eq("client_id",user.id).eq("status","active").or("ends_at.is.null,ends_at.gt."+new Date().toISOString()).limit(1).maybeSingle();
  if(active) return json({error:"Vous avez déjà un abonnement actif."},409);
  const {data:pendingSub,error:pendingSubError}=await admin.from("cyber_subscriptions").select("id,plan_id").eq("client_id",user.id).eq("status","pending").order("created_at",{ascending:false}).limit(1).maybeSingle();
  if(pendingSubError) return json({error:"Impossible de vérifier un paiement déjà commencé."},500);
  let subscriptionId:string;
  if(pendingSub){
    const {data:pendingPayment,error:pendingPaymentError}=await admin.from("cyber_subscription_payments").select("id,provider_ref,external_reference,amount_fcfa,status").eq("subscription_id",pendingSub.id).eq("status","pending").order("created_at",{ascending:false}).limit(1).maybeSingle();
    if(pendingPaymentError) return json({error:"Impossible de vérifier le paiement en cours."},500);
    if(pendingPayment){
      if(pendingSub.plan_id!==plan.id) return json({error:"Un paiement est déjà en cours pour une autre formule. Reprenez ce paiement avant de changer de formule."},409);
      if(pendingPayment.provider_ref){
        let checkResponse:Response;
        try{checkResponse=await fetch("https://newapi.sebpay.bj/api/v1/checkout/sessions/"+encodeURIComponent(pendingPayment.provider_ref),{headers:{"X-Public-Key":pk,"X-Secret-Key":sk,"Accept":"application/json"}});}catch{return json({error:"Impossible de retrouver votre paiement en cours. Réessayez dans un instant."},502);}
        const checkPayload=await checkResponse.json().catch(()=>({}));
        const existing=checkPayload?.data?.session??checkPayload?.data??checkPayload?.session??checkPayload;
        if(!checkResponse.ok||existing.id!==pendingPayment.provider_ref||existing.external_reference!==pendingPayment.external_reference||Number(existing.amount)!==Number(pendingPayment.amount_fcfa)||existing.currency!=="XOF") return json({error:"La session de paiement existante n'a pas pu être vérifiée."},502);
        if(existing.transaction_status==="approved"){
          const {error:confirmError}=await admin.rpc("confirm_cyber_subscription_payment",{p_payment_id:pendingPayment.id,p_provider_ref:pendingPayment.provider_ref,p_event_id:"resume-"+pendingPayment.provider_ref});
          if(confirmError) return json({error:"Paiement confirmé, mais l'activation doit être vérifiée. Ne payez pas une seconde fois."},500);
          return json({paid:true});
        }
        if(existing.status!=="expired"&&typeof existing.checkout_url==="string"&&existing.checkout_url.startsWith("https://")) return json({checkout_url:existing.checkout_url,payment_id:pendingPayment.id,resumed:true});
      }
      const {error:failedPaymentError}=await admin.from("cyber_subscription_payments").update({status:"failed"}).eq("id",pendingPayment.id).eq("status","pending");
      if(failedPaymentError) return json({error:"Impossible de clôturer l'ancienne session de paiement."},500);
    }
    if(pendingSub.plan_id!==plan.id){
      const {error:planUpdateError}=await admin.from("cyber_subscriptions").update({plan_id:plan.id,price_paid_fcfa:0,updated_at:new Date().toISOString()}).eq("id",pendingSub.id).eq("status","pending");
      if(planUpdateError) return json({error:"Impossible de mettre à jour la formule choisie."},500);
    }
    subscriptionId=pendingSub.id;
  }else{
    const {data:sub,error:subError}=await admin.from("cyber_subscriptions").insert({client_id:user.id,plan_id:plan.id,status:"pending",price_paid_fcfa:0}).select("id").single();
    if(subError||!sub) return json({error:"Impossible de préparer l'abonnement."},500);
    subscriptionId=sub.id;
  }
  const externalReference="NEXO-SUB-"+crypto.randomUUID();
  const {data:payment,error:paymentError}=await admin.from("cyber_subscription_payments").insert({subscription_id:subscriptionId,provider:"sebpay",external_reference:externalReference,amount_fcfa:Number(plan.price_fcfa),duration_days:Number(plan.duration_days),currency:"XOF",status:"pending"}).select("id").single();
  if(paymentError||!payment) return json({error:"Impossible de préparer le paiement."},500);
  const base=new URL(clientUrl);
  const redirect=new URL(base.toString());redirect.searchParams.set("subscription_payment","return");redirect.searchParams.set("payment_id",payment.id);
  const cancel=new URL(base.toString());cancel.searchParams.set("subscription_payment","cancel");cancel.searchParams.set("payment_id",payment.id);
  const callback=url.replace(/\/$/,"")+"/functions/v1/sebpay-webhook";
  let response:Response;
  try{response=await fetch("https://newapi.sebpay.bj/api/v1/checkout/sessions",{method:"POST",headers:{"X-Public-Key":pk,"X-Secret-Key":sk,"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({amount:Number(plan.price_fcfa),currency:"XOF",redirect_url:redirect.toString(),cancel_url:cancel.toString(),callback_url:callback,external_reference:externalReference,description:"Abonnement NEXO "+plan.name,metadata:{subscription_id:subscriptionId,subscription_payment_id:payment.id,client_id:user.id}})});}catch{return json({error:"SEBPAY est momentanément inaccessible. Aucun paiement n'a été confirmé."},502);}
  const payload=await response.json().catch(()=>({}));
  const session=payload?.data?.session??payload?.data??payload?.session??payload;
  let checkoutUrl:URL|null=null;try{if(typeof session.checkout_url==="string")checkoutUrl=new URL(session.checkout_url);}catch{}
  if(!response.ok||typeof session.id!=="string"||!checkoutUrl||checkoutUrl.protocol!=="https:"||session.external_reference!==externalReference||Number(session.amount)!==Number(plan.price_fcfa)||session.currency!=="XOF"){
    await admin.from("cyber_subscription_payments").update({status:"failed"}).eq("id",payment.id).eq("status","pending");
    await admin.from("cyber_subscriptions").update({status:"cancelled"}).eq("id",subscriptionId).eq("status","pending");
    return json({error:payload?.message??"SEBPAY n'a pas fourni une session de paiement valide."},502);
  }
  const {error:updateError}=await admin.from("cyber_subscription_payments").update({provider_ref:session.id}).eq("id",payment.id).eq("status","pending");
  if(updateError)return json({error:"La session a été créée mais son enregistrement a échoué. Contactez le support avant de recommencer."},500);
  return json({checkout_url:checkoutUrl.toString(),payment_id:payment.id});
});