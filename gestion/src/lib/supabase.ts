import { createClient } from "@supabase/supabase-js";

// Clé anon publique du projet Cyber : elle est conçue pour être utilisée
// dans une application navigateur. Ne jamais y mettre une clé service_role.
const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL ||
  "https://viqburwdsjdatystlaxf.supabase.co";

const supabaseAnonKey =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZpcWJ1cndkc2pkYXR5c3RsYXhmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU4NjMzNTMsImV4cCI6MjExMTQzOTM1M30.AplN0hgk0lqUL73HVhccB0kGBCSNZ2OwTn1RBlMCKps";

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
