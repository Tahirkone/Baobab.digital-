-- Allow a signed-in customer to create only their own client profile.
-- Admin profiles remain protected by the existing role guard and admin policy.
create policy "p_prof_i"
on public.profiles
for insert
to authenticated
with check (id = (select auth.uid()) and role = 'client');
