import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store","Access-Control-Allow-Origin":Deno.env.get("CYBER_CLIENT_URL")??"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"}});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return json({ok:true});if(req.method!=="POST")return json({error:"Méthode non autorisée."},405);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),pk=Deno.env.get("SEBPAY_PUBLIC_KEY"),sk=Deno.env.get("SEBPAY_SECRET_KEY");
 if(!url||!anon||!service||!pk||!sk)return json({error:"Vérification SEBPAY indisponible."},503);
 const authHeader=req.headers.get("Authorization")??"";if(!authHeader.startsWith("Bearer "))return json({error:"Connexion requise."},401);
 const userClient=createClient(url,anon,{global:{headers:{Authorization:authHeader}}});const {data:{user},error:authError}=await userClient.auth.getUser();if(authError||!user)return json({error:"Session invalide."},401);
 let input:{payment_id?:string};try{input=await req.json();}catch{return json({error:"Requête invalide."},400);}if(!input.payment_id)return json({error:"Paiement manquant."},400);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:payment,error}=await admin.from("cyber_subscription_payments").select("id,subscription_id,provider_ref,external_reference,amount_fcfa,status").eq("id",input.payment_id).maybeSingle();
 if(error||!payment)return json({error:"Paiement introuvable."},404);
 const {data:sub}=await admin.from("cyber_subscriptions").select("id,client_id,status").eq("id",payment.subscription_id).maybeSingle();
 if(!sub||sub.client_id!==user.id)return json({error:"Paiement introuvable."},404);
 if(payment.status==="confirmed"||sub.status==="active")return json({paid:true});
 if(payment.status!=="pending")return json({paid:false,status:payment.status});
 if(!payment.provider_ref)return json({paid:false,status:"pending"});
 let response:Response;try{response=await fetch("https://newapi.sebpay.bj/api/v1/checkout/sessions/"+encodeURIComponent(payment.provider_ref),{headers:{"X-Public-Key":pk,"X-Secret-Key":sk,"Accept":"application/json"}});}catch{return json({error:"Impossible de joindre SEBPAY."},502);}
 const payload=await response.json().catch(()=>({}));const session=payload?.data?.session??payload?.data??payload?.session??payload;
 if(!response.ok||session.id!==payment.provider_ref||session.external_reference!==payment.external_reference||Number(session.amount)!==Number(payment.amount_fcfa)||session.currency!=="XOF")return json({error:"Les informations du paiement ne correspondent pas."},422);
 if(session.transaction_status!=="approved")return json({paid:false,status:session.transaction_status??"pending"});
 const {error:confirmError}=await admin.rpc("confirm_cyber_subscription_payment",{p_payment_id:payment.id,p_provider_ref:payment.provider_ref,p_event_id:"return-"+payment.provider_ref});
 if(confirmError)return json({error:"SEBPAY a confirmé le règlement, mais l'activation doit être vérifiée par le support."},500);
 return json({paid:true});
});