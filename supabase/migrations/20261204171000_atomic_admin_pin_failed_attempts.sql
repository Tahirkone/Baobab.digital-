create or replace function public.register_admin_pin_failure(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_failed_attempts integer;
  v_locked_until timestamptz;
begin
  update public.admin_pin_credentials as c
     set failed_attempts = case
           when c.locked_until > pg_catalog.now() then c.failed_attempts
           when c.failed_attempts + 1 >= 5 then 0
           else c.failed_attempts + 1
         end,
         locked_until = case
           when c.locked_until > pg_catalog.now() then c.locked_until
           when c.failed_attempts + 1 >= 5 then pg_catalog.now() + interval '15 minutes'
           else null
         end,
         updated_at = pg_catalog.now()
   where c.user_id = p_user_id
  returning c.failed_attempts, c.locked_until
       into v_failed_attempts, v_locked_until;

  if not found then
    raise exception 'Identifiants PIN administrateur introuvables';
  end if;

  return pg_catalog.jsonb_build_object(
    'failed_attempts', v_failed_attempts,
    'locked_until', v_locked_until
  );
end;
$function$;

revoke all on function public.register_admin_pin_failure(uuid) from public;
revoke all on function public.register_admin_pin_failure(uuid) from anon;
revoke all on function public.register_admin_pin_failure(uuid) from authenticated;
grant execute on function public.register_admin_pin_failure(uuid) to service_role;
