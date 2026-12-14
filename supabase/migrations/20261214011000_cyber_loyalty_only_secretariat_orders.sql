create or replace function public.award_cyber_loyalty_card_stamp()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_client uuid; v_total integer; v_finalized boolean; v_order_status text; v_paid bigint; v_card public.cyber_loyalty_cards%rowtype;
begin
  if new.status <> 'confirme' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'confirme' then return new; end if;
  select o.client_id,o.total_fcfa,o.price_finalized,o.status into v_client,v_total,v_finalized,v_order_status
  from public.orders o where o.id=new.order_id;
  if v_client is null or not coalesce(v_finalized,false) or v_order_status='annulee' then return new; end if;
  select coalesce(sum(p.amount_fcfa),0) into v_paid from public.payments p where p.order_id=new.order_id and p.status='confirme';
  if v_total<=0 or v_paid<v_total then return new; end if;
  -- Une commande éligible doit contenir exclusivement des prestations de secrétariat.
  if not exists (
    select 1 from public.order_items oi
    join public.services s on s.id=oi.service_id
    where oi.order_id=new.order_id and s.category='secretariat_documents' and s.kind='prestation'
  ) or exists (
    select 1 from public.order_items oi
    left join public.services s on s.id=oi.service_id
    where oi.order_id=new.order_id
      and (s.id is null or s.category<>'secretariat_documents' or s.kind<>'prestation')
  ) then return new; end if;
  perform 1 from public.profiles p where p.id=v_client for update;
  select * into v_card from public.cyber_loyalty_cards c
  where c.client_id=v_client and c.status='collecting'
  order by c.cycle_number desc limit 1 for update;
  if not found then
    if exists (select 1 from public.cyber_loyalty_cards c where c.client_id=v_client and c.status in ('reward_available','gift_requested')) then return new; end if;
    insert into public.cyber_loyalty_cards(client_id,cycle_number)
    values(v_client,coalesce((select max(c.cycle_number)+1 from public.cyber_loyalty_cards c where c.client_id=v_client),1))
    returning * into v_card;
  end if;
  insert into public.cyber_loyalty_card_stamps(card_id,client_id,order_id,payment_id)
  values(v_card.id,v_client,new.order_id,new.id) on conflict do nothing;
  if found then
    update public.cyber_loyalty_cards
    set stamp_count=least(stamp_count+1,4),
        status=case when stamp_count+1>=4 then 'reward_available' else 'collecting' end,
        updated_at=now()
    where id=v_card.id;
  end if;
  return new;
end;
$$;