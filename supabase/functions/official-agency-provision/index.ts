import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"https://cyber-gestion.pages.dev","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
const reply=(body:Record<string,unknown>,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Méthode non autorisée."},405);
 const url=Deno.env.get("SUPABASE_URL");const anon=Deno.env.get("SUPABASE_ANON_KEY");const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!service)return reply({error:"Configuration serveur incomplète."},500);
 const authHeader=req.headers.get("Authorization")||"";const token=authHeader.startsWith("Bearer ")?authHeader.slice(7):"";
 if(!token)return reply({error:"Connexion administrateur requise."},401);
 const authClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user:caller},error:authError}=await authClient.auth.getUser(token);
 if(authError||!caller)return reply({error:"Session invalide ou expirée."},401);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:profile,error:profileError}=await admin.from("profiles").select("role").eq("id",caller.id).maybeSingle();
 if(profileError||profile?.role!=="admin")return reply({error:"Action réservée aux PDG et administrateurs."},403);
 let input:Record<string,unknown>;try{input=await req.json();}catch{return reply({error:"Requête invalide."},400);}
 const locationId=String(input.location_id||"");const password=String(input.password||"");
 if(!/^[0-9a-f-]{36}$/i.test(locationId))return reply({error:"Agence invalide."},400);
 if(password.length<10||password.length>128)return reply({error:"Le mot de passe doit contenir entre 10 et 128 caractères."},400);
 const {data:agency,error:agencyError}=await admin.from("cyber_official_locations").select("id,name,phone,active,auth_user_id").eq("id",locationId).maybeSingle();
 if(agencyError||!agency)return reply({error:"Fiche agence introuvable."},404);
 if(!agency.active)return reply({error:"Réactivez l’agence avant de créer son accès."},409);
 if(agency.auth_user_id)return reply({error:"Un compte est déjà associé à cette agence."},409);
 const digits=String(agency.phone||"").replace(/\D/g,"");
 const normalizedPhone=digits.length===8?"+226"+digits:digits.length===11&&digits.startsWith("226")?"+"+digits:"";
 if(!normalizedPhone)return reply({error:"Ajoutez un numéro burkinabè valide à cette agence (8 chiffres, ou +226 suivi des 8 chiffres)."},400);
 const {data:others,error:otherError}=await admin.from("cyber_official_locations").select("id,phone").not("phone","is",null);
 if(otherError)return reply({error:"Impossible de vérifier l’unicité du numéro."},500);
 if((others||[]).some((other)=>other.id!==agency.id&&String(other.phone||"").replace(/\D/g,"").slice(-8)===normalizedPhone.slice(-8)))return reply({error:"Ce numéro est déjà associé à une autre agence."},409);
 const email="agency-"+normalizedPhone.slice(1)+"@phone.cyber.invalid";
 const {data:created,error:createError}=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{first_name:agency.name,phone:normalizedPhone,role:"agency"},app_metadata:{role:"agency"}});
 if(createError||!created.user)return reply({error:createError?.message||"Création du compte impossible."},400);
 const {error:profileWriteError}=await admin.from("profiles").upsert({id:created.user.id,role:"agency",first_name:agency.name,phone:normalizedPhone,email:null},{onConflict:"id"});
 if(profileWriteError){await admin.auth.admin.deleteUser(created.user.id);return reply({error:"Le profil agence n’a pas pu être créé."},500);}
 const {error:linkError}=await admin.from("cyber_official_locations").update({phone:normalizedPhone,auth_user_id:created.user.id,updated_at:new Date().toISOString()}).eq("id",agency.id).is("auth_user_id",null);
 if(linkError){await admin.auth.admin.deleteUser(created.user.id);return reply({error:"Le compte a été créé mais son association a échoué. Réessayez."},500);}
 await admin.from("cyber_audit_logs").insert({actor_id:caller.id,action:"official_agency_account_created",entity_type:"cyber_official_locations",entity_id:agency.id,details:{auth_user_id:created.user.id,phone:normalizedPhone}});
 return reply({success:true,phone:normalizedPhone});
});
