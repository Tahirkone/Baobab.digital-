drop policy if exists cyber_loyalty_settings_client_read on public.cyber_loyalty_settings;
create policy cyber_loyalty_settings_client_read on public.cyber_loyalty_settings
for select to authenticated using (singleton=true);

drop policy if exists cyber_loyalty_rewards_client_read on public.cyber_loyalty_rewards;
create policy cyber_loyalty_rewards_client_read on public.cyber_loyalty_rewards
for select to authenticated using (active=true);

drop policy if exists cyber_loyalty_ledger_client_read_own on public.cyber_loyalty_ledger;
create policy cyber_loyalty_ledger_client_read_own on public.cyber_loyalty_ledger
for select to authenticated using (client_id=(select auth.uid()));
