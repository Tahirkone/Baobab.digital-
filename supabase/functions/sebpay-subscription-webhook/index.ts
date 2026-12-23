import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
const hex=(bytes:ArrayBuffer)=>[...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,"0")).join("");
const safeEqual=(a:string,b:string)=>{if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;};

Deno.serve(async(req)=>{
  if(req.method!=="POST")return json({error:"Méthode non autorisée."},405);
  const webhookSecret=Deno.env.get("SEBPAY_WEBHOOK_SECRET"),publicKey=Deno.env.get("SEBPAY_PUBLIC_KEY");
  const secretKey=Deno.env.get("SEBPAY_SECRET_KEY"),url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!webhookSecret||!publicKey||!secretKey||!url||!service)return json({error:"Webhook SebPay non configuré."},503);
  const raw=await req.text();if(raw.length>32768)return json({error:"Notification trop volumineuse."},413);
  const signature=(req.headers.get("X-SebPay-Webhook-Signature")||"").split(",").map(x=>{const [key,...v]=x.trim().split("=");return {key,value:v.join("=")};});
  const timestamp=Number(signature.find(x=>x.key==="t")?.value);
  const signatures=signature.filter(x=>x.key==="v1").map(x=>x.value);
  if(!timestamp||Math.abs(Date.now()/1000-timestamp)>300||!signatures.length||signatures.some(x=>!/^[0-9a-f]{64}$/i.test(x)))return json({error:"Signature invalide ou expirée."},401);
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(webhookSecret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const expected=hex(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(timestamp+"."+raw))).toLowerCase();
  if(!signatures.some(x=>safeEqual(expected,x.toLowerCase())))return json({error:"Signature invalide."},401);
  let event:any;try{event=JSON.parse(raw);}catch{return json({error:"JSON invalide."},400);}
  if(typeof event.event_id!=="string"||typeof event.event!=="string"||typeof event.external_reference!=="string"||!Number.isSafeInteger(Number(event.amount))||
    Number(event.amount)<=0||event.currency!=="XOF"||!["approved","rejected"].includes(event.status))return json({error:"Notification incomplète."},400);
  if(event.status!=="approved")return json({received:true,pending:true});
  const sessionId=typeof event.checkout_session_id==="string"?event.checkout_session_id:"";
  if(!sessionId)return json({error:"Session SebPay manquante."},400);
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:payment,error}=await admin.from("cyber_subscription_payments")
    .select("id,subscription_id,provider_ref,external_reference,amount_fcfa,status")
    .eq("provider","sebpay").eq("provider_ref",sessionId).maybeSingle();
  if(error)return json({error:"Lecture du paiement impossible."},500);
  if(!payment)return json({error:"Paiement d’abonnement introuvable."},404);
  if(payment.external_reference!==event.external_reference||Number(payment.amount_fcfa)!==Number(event.amount))return json({error:"Montant ou référence incorrect."},422);
  if(payment.status==="confirmed")return json({received:true,already_processed:true});
  let response:Response;try{response=await fetch("https://newapi.sebpay.bj/api/v1/checkout/sessions/"+encodeURIComponent(sessionId),
    {headers:{"X-Public-Key":publicKey,"X-Secret-Key":secretKey,"Accept":"application/json"}});}catch{return json({error:"Vérification SebPay indisponible."},502);}
  const payload=await response.json().catch(()=>({}));
  const session=payload?.data?.session||payload?.data||payload?.session||payload;
  if(!response.ok||session.id!==sessionId||session.external_reference!==payment.external_reference||
    Number(session.amount)!==Number(payment.amount_fcfa)||session.currency!=="XOF"||session.transaction_status!=="approved")
    return json({error:"Le paiement n’a pas pu être confirmé auprès de SebPay."},422);
  const {data:activated,error:activationError}=await admin.rpc("confirm_cyber_subscription_payment",{
    p_payment_id:payment.id,p_provider_ref:sessionId,p_event_id:event.event_id
  });
  if(activationError||activated!==true)return json({error:"Paiement vérifié, mais activation automatique impossible. Une nouvelle notification sera traitée."},500);
  return json({received:true,activated:true});
});
