-- Internal PIN helper routines are callable only by service_role.
-- Use an empty search_path to prevent object shadowing inside SECURITY DEFINER functions.

create or replace function public.admin_pin_reset_failures(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_reset boolean := false;
begin
  update public.admin_pin_credentials
     set failed_attempts = 0,
         locked_until = null,
         updated_at = pg_catalog.now()
   where user_id = p_user_id
     and (locked_until is null or locked_until <= pg_catalog.now());
  v_reset := found;
  return v_reset;
end;
$function$;

create or replace function public.admin_pin_record_failure(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_failed integer;
  v_locked timestamptz;
begin
  update public.admin_pin_credentials
     set failed_attempts = case when failed_attempts + 1 >= 5 then 0 else failed_attempts + 1 end,
         locked_until = case when failed_attempts + 1 >= 5 then pg_catalog.now() + interval '15 minutes' else null end,
         updated_at = pg_catalog.now()
   where user_id = p_user_id
     and (locked_until is null or locked_until <= pg_catalog.now())
  returning failed_attempts, locked_until into v_failed, v_locked;

  if not found then
    select failed_attempts, locked_until
      into v_failed, v_locked
      from public.admin_pin_credentials
     where user_id = p_user_id;
  end if;

  return pg_catalog.jsonb_build_object(
    'failed_attempts', coalesce(v_failed, 0),
    'locked_until', v_locked,
    'locked', coalesce(v_locked > pg_catalog.now(), false)
  );
end;
$function$;

revoke all on function public.admin_pin_reset_failures(uuid) from public;
revoke all on function public.admin_pin_reset_failures(uuid) from anon;
revoke all on function public.admin_pin_reset_failures(uuid) from authenticated;
grant execute on function public.admin_pin_reset_failures(uuid) to service_role;

revoke all on function public.admin_pin_record_failure(uuid) from public;
revoke all on function public.admin_pin_record_failure(uuid) from anon;
revoke all on function public.admin_pin_record_failure(uuid) from authenticated;
grant execute on function public.admin_pin_record_failure(uuid) to service_role;
