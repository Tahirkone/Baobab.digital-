# Notifications CYBER — état et configuration

## État actuel

- Les notifications en base sont créées pour les événements de commande, statut, paiement, message, document livré et actualité.
- CYBER CLIENT et CYBER GESTION affichent leurs notifications, le compteur non lu, le badge et un son réglable.
- Les notifications Web Push sont prises en charge par les deux PWA sur les navigateurs compatibles.
- Sur iPhone/iPad, la PWA doit être ajoutée à l'écran d'accueil et ouverte depuis son icône (iOS 16.4 ou ultérieur).
- Le service worker CYBER CLIENT affiche les notifications reçues et ouvre l'application lorsqu'on touche une alerte.
- La fonction Supabase `web-push` distribue les alertes aux abonnements Web Push. Son contrôle d'authentification webhook a été corrigé et vérifié.
- L'envoi natif Android par Firebase Cloud Messaging est prêt côté code, mais nécessite encore les identifiants Firebase ci-dessous.

## 1. Activer les notifications PWA

1. Ouvrir CYBER CLIENT, puis aller dans **Compte → Notifications** ; ou ouvrir CYBER GESTION, puis **Plus → Paramètres de l'app → Notifications CYBER GESTION**.
2. Sur iPhone, ouvrir l'application concernée depuis son icône installée sur l'écran d'accueil.
3. Appuyer sur **Activer les notifications push** et accepter la demande du navigateur.
4. Le son peut être activé ou désactivé séparément dans les paramètres de l'application.

Les notifications sont ensuite envoyées pour les événements créés dans la table `public.notifications`.

## 2. Configurer Firebase pour l'APK Android

Dans Firebase Console :

1. Créer ou ouvrir le projet Firebase CYBER.
2. Ajouter une application Android avec l'identifiant exact `bf.cyber.client`.
3. Ajouter une deuxième application Android dans le même projet Firebase avec l'identifiant exact `bf.cyber.gestion`.
4. Télécharger à nouveau `google-services.json` après avoir ajouté les deux applications. Le fichier doit contenir les deux identifiants de package.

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

Après ajout du secret GitHub, reconstruire les deux APK. Le workflow vérifie que le fichier contient bien les deux identifiants Android. Après ajout du secret Supabase, la fonction `web-push` distribue les notifications FCM aux appareils Android du compte concerné, qu'il s'agisse d'un client ou de l'administrateur.

## 4. Vérification

- PWA Client : activer les notifications depuis **Compte → Notifications**.
- PWA Gestion : activer les notifications depuis **Plus → Paramètres de l'app → Notifications CYBER GESTION**.
- Android : après configuration des deux secrets et reconstruction des APK, autoriser les notifications sur chaque application puis effectuer un test.
- Les événements sont traités par utilisateur : une notification n'est pas envoyée à tous les clients.

## Limites

- Les notifications PWA ne fonctionnent pas dans un simple onglet Safari sur iPhone : l'application doit être installée sur l'écran d'accueil.
- Les notifications natives de l'APK Android restent inactives tant que `GOOGLE_SERVICES_JSON` et `FIREBASE_SERVICE_ACCOUNT_JSON` ne sont pas configurés.

## 5. Notification automatique des nouvelles versions NEXO

- La migration `20261222180000_nexo_automatic_release_notifications.sql` crée `app_release_events` et son déclencheur SQL.
- Après la publication réussie de l'APK et du manifeste R2, le workflow GitHub ajoute la version publiée à `app_release_events`.
- Le déclencheur crée une notification `app_update` pour chaque profil dont le rôle est `client`.
- Le webhook `cyber-web-push` distribue ensuite l'alerte aux appareils Android FCM et aux abonnements Web Push actifs.
- La version est une clé primaire : relancer une compilation de la même version ne renvoie pas une seconde alerte.
- La version actuellement publiée `1.0.8` est enregistrée comme version de référence sans envoyer d'alerte rétroactive.

Secret GitHub Actions nécessaire pour créer l'événement après publication :
- `SUPABASE_SERVICE_ROLE_KEY` : clé service role du projet Supabase `viqburwdsjdatystlaxf`. Elle doit rester uniquement dans les secrets GitHub Actions et ne jamais être placée dans le code ou partagée dans une conversation.

Les clients doivent avoir activé les notifications dans NEXO et disposer d'un abonnement Web Push ou d'un jeton FCM enregistré. Les alertes iPhone natives via l'App Store demanderont aussi la configuration APNs ; les iPhone utilisant la PWA installée à l'écran d'accueil utilisent Web Push.
