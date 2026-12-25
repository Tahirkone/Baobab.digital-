-- CYBER security hardening: prevent client role escalation and message spoofing.

create or replace function public.prevent_profile_role_escalation()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if auth.uid() is not null
     and not public.is_admin()
     and new.role is distinct from old.role then
    raise exception 'You are not allowed to change your account role'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.prevent_profile_role_escalation() from public, anon, authenticated;

drop trigger if exists trg_profiles_role_guard on public.profiles;
create trigger trg_profiles_role_guard
before update of role on public.profiles
for each row execute function public.prevent_profile_role_escalation();

drop policy if exists p_prof_r on public.profiles;
create policy p_prof_r
on public.profiles
for select
to authenticated
using ((id = (select auth.uid())) or public.is_admin());

drop policy if exists p_prof_u on public.profiles;
create policy p_prof_u
on public.profiles
for update
to authenticated
using ((id = (select auth.uid())) or public.is_admin())
with check (
  (id = (select auth.uid()) and role = 'client')
  or public.is_admin()
);

drop policy if exists p_msg_c on public.messages;
create policy p_msg_c
on public.messages
for insert
to authenticated
with check (
  sender_id = (select auth.uid())
  and (
    (public.is_admin() and sender_role = 'admin')
    or
    (
      not public.is_admin()
      and sender_role = 'client'
      and exists (
        select 1
        from public.orders o
        where o.id = messages.order_id
          and o.client_id = (select auth.uid())
      )
    )
  )
);

drop policy if exists p_msg_r on public.messages;
create policy p_msg_r
on public.messages
for select
to authenticated
using (
  public.is_admin()
  or exists (
    select 1
    from public.orders o
    where o.id = messages.order_id
      and o.client_id = (select auth.uid())
  )
);

drop policy if exists p_msg_u on public.messages;
create policy p_msg_u
on public.messages
for update
to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists p_file_c on public.order_files;
create policy p_file_c
on public.order_files
for insert
to authenticated
with check (
  (
    public.is_admin()
    and uploader_id = (select auth.uid())
  )
  or
  (
    uploader_id = (select auth.uid())
    and kind = 'client_upload'
    and exists (
      select 1
      from public.orders o
      where o.id = order_files.order_id
        and o.client_id = (select auth.uid())
    )
  )
);
