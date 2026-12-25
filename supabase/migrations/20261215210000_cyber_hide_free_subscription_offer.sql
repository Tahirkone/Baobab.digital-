-- Le niveau technique sans abonnement reste actif pour les limites de base,
-- mais il ne constitue plus une formule commerciale affichée aux clients.
update public.cyber_subscription_plans
set name = 'Accès sans abonnement',
    description = 'Accès de base à CYBER sans souscription payante. Cette option ne doit pas être présentée comme un forfait.',
    sort_order = 0,
    updated_at = now()
where code = 'gratuit';
