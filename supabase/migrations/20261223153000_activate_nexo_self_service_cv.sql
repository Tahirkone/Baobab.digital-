-- Enable the dedicated CV service so self-service CV orders can be created.
-- Its fixed price remains editable from Gestion > Services, produits et prix.
update public.services
set active = true,
    pricing_type = 'fixed',
    indicative_price_fcfa = coalesce(nullif(indicative_price_fcfa, 0), 500)
where kind = 'prestation'
  and name ilike '%cv professionnel%';