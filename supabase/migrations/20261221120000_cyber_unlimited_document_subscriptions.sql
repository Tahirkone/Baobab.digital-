-- CYBER: 20 pages free per document operation; paid active subscriptions are unlimited.
-- Prices and subscription durations remain configurable by administrators.
with document_services as (
  select id from public.cyber_subscription_services
  where code in (
    'pdf_merge','pdf_split','pdf_rotate_delete','pdf_optimize','photos_to_pdf',
    'pdf_sign','pdf_page_numbers','pdf_ocr','pdf_to_word','word_to_pdf','excel_to_pdf'
  )
), plans as (
  select id, code from public.cyber_subscription_plans where code in ('gratuit','basic','premium')
)
insert into public.cyber_plan_entitlements(plan_id,service_id,quota,max_units_per_action,enabled)
select p.id,s.id,null,case when p.code='gratuit' then 20 else null end,true
from plans p cross join document_services s
on conflict(plan_id,service_id) do update
set quota=null,max_units_per_action=excluded.max_units_per_action,enabled=true;

update public.cyber_subscription_services
set active=true,updated_at=now()
where code in (
  'pdf_merge','pdf_split','pdf_rotate_delete','pdf_optimize','photos_to_pdf',
  'pdf_sign','pdf_page_numbers','pdf_ocr','pdf_to_word','word_to_pdf','excel_to_pdf'
);
