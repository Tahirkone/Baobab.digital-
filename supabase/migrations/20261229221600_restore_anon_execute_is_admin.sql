-- Public catalog policies call is_admin() to allow active public rows while
-- keeping inactive rows restricted to administrators. The function is safe for
-- anon execution: auth.uid() is NULL, so it returns false.
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon;
