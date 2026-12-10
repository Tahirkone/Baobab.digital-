# Notifications CYBER — état et configuration

## État actuel

- Les notifications en base sont créées pour les événements de commande, statut, paiement, message, document livré et actualité.
- CYBER CLIENT affiche l'historique, le compteur non lu, le badge et un son réglable.
- Les notifications Web Push sont prises en charge par la PWA sur les navigateurs compatibles.
- Sur iPhone/iPad, la PWA doit être ajoutée à l'écran d'accueil et ouverte depuis son icône (iOS 16.4 ou ultérieur).
- Le service worker CYBER CLIENT affiche les notifications reçues et ouvre l'application lorsqu'on touche une alerte.
- La fonction Supabase `web-push` distribue les alertes aux abonnements Web Push. Son contrôle d'authentification webhook a été corrigé et vérifié.
- L'envoi natif Android par Firebase Cloud Messaging est prêt côté code, mais nécessite encore les identifiants Firebase ci-dessous.

## 1. Activer les notifications PWA

1. Ouvrir CYBER CLIENT.
2. Aller dans **Compte → Notifications**.
3. Sur iPhone, ouvrir CYBER depuis l'icône installée sur l'écran d'accueil.
4. Appuyer sur **Activer les notifications push** et accepter la demande du navigateur.
5. Le réglage du son peut être activé ou désactivé séparément.

Les notifications sont ensuite envoyées pour les événements créés dans la table `public.notifications`.

## 2. Configurer Firebase pour l'APK Android

Dans Firebase Console :

1. Créer ou ouvrir le projet Firebase CYBER.
2. Ajouter une application Android avec l'identifiant exact `bf.cyber.client`.
3. Télécharger `google-services.json`.

Dans GitHub, dépôt `Tahirkone/Baobab.digital-` :

- **Settings → Secrets and variables → Actions → New repository secret**
- Nom : `GOOGLE_SERVICES_JSON`
- Valeur : contenu complet du fichier `google-services.json`.

Ne jamais publier ce fichier dans le dépôt.

## 3. Autoriser l'envoi Android depuis Supabase

Dans Firebase Console → Project settings → Service accounts :

1. Générer une clé privée de compte de service au format JSON.
2. Dans Supabase → projet Cyber → Edge Functions → Secrets, ajouter :
   - Nom : `FIREBASE_SERVICE_ACCOUNT_JSON`
   - Valeur : contenu complet du JSON du compte de service.

Ne jamais copier cette clé dans le code, dans GitHub ou dans une conversation.

Après ajout du secret GitHub, reconstruire l'APK CYBER CLIENT. Après ajout du secret Supabase, la fonction `web-push` pourra aussi distribuer les notifications aux jetons FCM Android du compte concerné.

## 4. Vérification

- PWA : autoriser les notifications sur l'appareil, puis demander à l'équipe d'envoyer un message ou de modifier le statut d'une commande.
- Android APK : après configuration des deux secrets et reconstruction, autoriser les notifications dans Android puis effectuer le même test.
- Les événements sont traités par utilisateur : une notification n'est pas envoyée à tous les clients.

## Limites

- Les notifications PWA ne fonctionnent pas dans un simple onglet Safari sur iPhone : l'application doit être installée sur l'écran d'accueil.
- Les notifications natives de l'APK Android restent inactives tant que `GOOGLE_SERVICES_JSON` et `FIREBASE_SERVICE_ACCOUNT_JSON` ne sont pas configurés.
