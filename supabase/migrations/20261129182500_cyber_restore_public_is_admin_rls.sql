-- Public-facing RLS policies for catalog/news use is_admin() to distinguish
-- public rows from administrator-only rows. The function returns only a boolean
-- and compares auth.uid() to the caller's own profile; anonymous calls evaluate
-- to false. Keep anon execution so public Client reads do not fail.
grant execute on function public.is_admin() to anon;
