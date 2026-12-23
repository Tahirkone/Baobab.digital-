-- Public-read RLS policies call public.is_admin() to preserve admin access.
-- The function is SECURITY DEFINER and only returns whether auth.uid() is an admin.
-- Granting EXECUTE lets anon evaluate those policies; it does not expose private rows.
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;
