-- Public read policies for services, news and ads call public.is_admin().
-- Anonymous visitors must be able to execute this safe boolean helper:
-- auth.uid() is NULL for anon, so the function returns false.
-- This does not grant any administrative access.
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon;
