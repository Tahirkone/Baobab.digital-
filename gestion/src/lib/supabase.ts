import {createClient} from "@supabase/supabase-js";
const url="https://viqburwdsjdatystlaxf.supabase.co";
const publishableKey="sb_publishable_yV-CuI1nBGz0W3cUrIC94w_xqQp_pV9";
export const supabase=createClient(url,publishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
