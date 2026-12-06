# Notifications CYBER CLIENT — configuration

## État actuel
- L'application Android peut demander l'autorisation et enregistrer le jeton FCM dans `public.push_tokens`.
- Le workflow Android sait intégrer Firebase lorsque le secret GitHub est présent.
- La fonction d'envoi FCM est préparée dans `supabase/functions/send-push/index.ts`.
- Les notifications ne sont PAS actives tant que les étapes Firebase et les secrets Supabase ne sont pas configurés.
- Les notifications Web/PWA (Safari iPhone et navigateur) nécessitent une intégration Web Push distincte; elles ne sont pas couvertes par FCM Android dans cette première étape.

## 1. Créer l'application Firebase Android
1. Ouvrir https://console.firebase.google.com/ et créer un projet Firebase pour CYBER.
2. Dans les paramètres du projet, ajouter une application Android.
3. Saisir exactement l'identifiant du package : `bf.cyber.client`.
4. Télécharger le fichier `google-services.json`.
5. Ne pas modifier le nom du package.

## 2. Ajouter la configuration au workflow GitHub
Dans GitHub, ouvrir le dépôt `Tahirkone/Baobab.digital-`, puis:
Settings → Secrets and variables → Actions → New repository secret.
- Nom: `GOOGLE_SERVICES_JSON`
- Valeur: le contenu complet du fichier `google-services.json` (copié tel quel).

Le workflow Android récupère ce secret et ajoute le plugin Google Services uniquement à la construction de CYBER CLIENT. Ne jamais publier ce fichier dans le dépôt.

## 3. Autoriser le serveur à envoyer les notifications
Dans Firebase Console → Project settings → Service accounts:
1. Générer une clé privée de compte de service (JSON).
2. Dans Supabase Dashboard → projet Cyber → Edge Functions → Secrets, ajouter:
   - `FIREBASE_SERVICE_ACCOUNT_JSON` = contenu complet du JSON du compte de service.
3. Garder cette clé strictement privée. Ne jamais l'envoyer dans une conversation, un ticket ou un dépôt GitHub.

Les variables standard `SUPABASE_URL`, `SUPABASE_ANON_KEY` et `SUPABASE_SERVICE_ROLE_KEY` doivent être disponibles aux Edge Functions Supabase.

## 4. Préparer la base
Le fichier `supabase/migrations/20261206180000_push_tokens_unique.sql` ajoute l'index nécessaire à l'upsert des jetons. Il n'a pas été appliqué à la base de production. Le valider et l'appliquer d'abord dans une base de test.

## 5. Déploiement et essai
Après configuration:
1. Construire un APK Android avec le secret GitHub.
2. Installer l'APK sur un téléphone Android et autoriser les notifications dans Paramètres → Notifications.
3. Déployer la fonction `send-push` depuis le dossier `supabase/functions/send-push`.
4. Appeler la fonction depuis un compte administrateur pour envoyer un message de test.
5. Vérifier la réception lorsque l'application est fermée.

## Limites
- Le bouton de CYBER CLIENT enregistre actuellement le jeton de l'appareil; le texte de l'application précise que le service d'envoi reste à configurer.
- La fonction FCM n'est pas encore déployée et aucune clé de service Firebase n'a été ajoutée.
- Les notifications PWA sur iPhone/Safari et sur navigateur seront une deuxième intégration Web Push avec autorisation explicite de l'utilisateur.
