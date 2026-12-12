import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"https://cyber-gestion.pages.dev","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
const reply=(body:Record<string,unknown>,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Méthode non autorisée."},405);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!service)return reply({error:"Configuration serveur incomplète."},500);
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
 if(!token)return reply({error:"Connexion administrateur requise."},401);
 const auth=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user:caller},error:authError}=await auth.auth.getUser(token);
 if(authError||!caller)return reply({error:"Session invalide ou expirée."},401);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:profile,error:profileError}=await admin.from("profiles").select("role").eq("id",caller.id).maybeSingle();
 if(profileError||profile?.role!=="admin")return reply({error:"Action réservée aux administrateurs CYBER."},403);
 let body:Record<string,unknown>;try{body=await req.json();}catch{return reply({error:"Requête invalide."},400);}
 const type=String(body.record_type||""),id=String(body.record_id||""),active=body.active;
 if(!["collaborator","agency","supplier"].includes(type)||!/^([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.test(id)||typeof active!=="boolean")return reply({error:"Paramètres invalides."},400);
 const table=type==="collaborator"?"cyber_collaborators":type==="agency"?"cyber_official_locations":"cyber_suppliers";
 const {data:record,error:readError}=await admin.from(table).select(type==="supplier"?"id,active":"id,active,auth_user_id").eq("id",id).maybeSingle();
 if(readError||!record)return reply({error:"Enregistrement introuvable."},404);
 const {error:updateError}=await admin.from(table).update({active,updated_at:new Date().toISOString()}).eq("id",id);
 if(updateError)return reply({error:"Impossible de modifier le statut."},500);
 if(record.auth_user_id){
  const {error:banError}=await admin.auth.admin.updateUserById(record.auth_user_id,{ban_duration:active?"none":"876000h"});
  if(banError){
   await admin.from(table).update({active:record.active,updated_at:new Date().toISOString()}).eq("id",id);
   return reply({error:"Le statut a été annulé car le blocage de connexion n’a pas pu être appliqué."},500);
  }
 }
 await admin.from("cyber_audit_logs").insert({actor_id:caller.id,action:active?"reactivate_access":"deactivate_access",entity_type:table,entity_id:id,details:{active,auth_user_id:record.auth_user_id}});
 return reply({success:true,active,login_blocked:!active&&!!record.auth_user_id});
});
