-- CYBER CLIENT: permet l'upsert sécurisé d'un token FCM par utilisateur et appareil.
-- À appliquer uniquement après vérification sur la base de développement.
create unique index if not exists push_tokens_user_token_uidx
  on public.push_tokens (user_id, token);
