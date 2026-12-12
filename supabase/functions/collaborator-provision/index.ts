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
 let input:Record<string,unknown>;
 try{input=await req.json();}catch{return reply({error:"Requête invalide."},400);}
 const collaboratorId=String(input.collaborator_id||"");const password=String(input.password||"");
 if(!/^[0-9a-f-]{36}$/i.test(collaboratorId))return reply({error:"Collaborateur invalide."},400);
 if(password.length<10||password.length>128)return reply({error:"Le mot de passe doit contenir entre 10 et 128 caractères."},400);
 const {data:person,error:personError}=await admin.from("cyber_collaborators").select("id,full_name,email,phone,active,auth_user_id").eq("id",collaboratorId).maybeSingle();
 if(personError||!person)return reply({error:"Fiche collaborateur introuvable."},404);
 if(!person.active)return reply({error:"Réactivez le collaborateur avant de créer son accès."},409);
 if(person.auth_user_id)return reply({error:"Un compte est déjà associé à ce collaborateur."},409);
 const digits=String(person.phone||"").replace(/\D/g,"");
 const normalizedPhone=digits.length===8?"+226"+digits:digits.length===11&&digits.startsWith("226")?"+"+digits:"";
 if(!normalizedPhone)return reply({error:"Ajoutez un numéro burkinabè valide à cette fiche (8 chiffres, ou +226 suivi des 8 chiffres)."},400);
 const {data:otherPeople,error:peopleError}=await admin.from("cyber_collaborators").select("id,phone").not("phone","is",null);
 if(peopleError)return reply({error:"Impossible de vérifier l’unicité du numéro."},500);
 const duplicate=(otherPeople||[]).some((other)=>other.id!==person.id&&String(other.phone||"").replace(/\D/g,"").slice(-8)===normalizedPhone.slice(-8));
 if(duplicate)return reply({error:"Ce numéro est déjà associé à un autre collaborateur."},409);
 const email="collaborator-"+normalizedPhone.slice(1)+"@phone.cyber.invalid";
 const {data:created,error:createError}=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{first_name:person.full_name,phone:normalizedPhone,role:"collaborator"},app_metadata:{role:"collaborator"}});
 if(createError||!created.user)return reply({error:createError?.message||"Création du compte impossible."},400);
 const {error:profileWriteError}=await admin.from("profiles").upsert({id:created.user.id,role:"collaborator",first_name:person.full_name,phone:normalizedPhone,email:null},{onConflict:"id"});
 if(profileWriteError){await admin.auth.admin.deleteUser(created.user.id);return reply({error:"Le profil collaborateur n’a pas pu être créé."},500);}
 const {error:linkError}=await admin.from("cyber_collaborators").update({phone:normalizedPhone,auth_user_id:created.user.id,updated_at:new Date().toISOString()}).eq("id",person.id).is("auth_user_id",null);
 if(linkError){await admin.auth.admin.deleteUser(created.user.id);return reply({error:"Le compte a été créé mais son association a échoué. Réessayez."},500);}
 await admin.from("cyber_audit_logs").insert({actor_id:caller.id,action:"collaborator_account_created",entity_type:"cyber_collaborators",entity_id:person.id,details:{auth_user_id:created.user.id,phone:normalizedPhone}});
 return reply({success:true,phone:normalizedPhone});
});
