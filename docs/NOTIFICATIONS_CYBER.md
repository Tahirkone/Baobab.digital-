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
2. Ajouter une application Android NEXO Client avec l'identifiant exact `bf.nexo.client` (ne pas utiliser `bf.cyber.client`, qui ne correspond pas à l'APK NEXO actuelle).
3. Ajouter une deuxième application Android dans le même projet Firebase avec l'identifiant exact `bf.cyber.gestion`.
4. Télécharger à nouveau `google-services.json` après avoir ajouté les deux applications. Le fichier doit contenir les deux identifiants de package.

Dans GitHub, dépôt `Tahirkone/Baobab.digital-` :

- **Settings → Secrets and variables → Actions → New repository secret**
- Nom : `GOOGLE_SERVICES_CLIENT_JSON`
- Valeur : contenu complet du fichier `google-services.json` téléchargé après avoir ajouté l'application Firebase `bf.nexo.client`.

Si le fichier contient encore seulement `bf.cyber.client`, il faut enregistrer le nouveau fichier Firebase. Ne changez pas `appId` dans `client/capacitor.config.ts` : il doit rester `bf.nexo.client` pour permettre les mises à jour de l'application déjà installée.

Ne jamais publier ce fichier dans le dépôt.

## 3. Autoriser l'envoi Android depuis Supabase

Dans Firebase Console → Project settings → Service accounts :

1. Générer une clé privée de compte de service au format JSON.
2. Dans Supabase → projet Cyber → Edge Functions → Secrets, ajouter :
   - Nom : `FIREBASE_SERVICE_ACCOUNT_JSON`
   - Valeur : contenu complet du JSON du compte de service.

Ne jamais copier cette clé dans le code, dans GitHub ou dans une conversation.

Pour NEXO Client, le workflow de publication signé utilise le secret GitHub `GOOGLE_SERVICES_CLIENT_JSON` et vérifie le package `bf.nexo.client`. Pour CYBER GESTION, utiliser `GOOGLE_SERVICES_GESTION_JSON` et le package `bf.cyber.gestion`. Après ajout du secret GitHub correspondant, reconstruire l'APK. Après ajout du secret Supabase `FIREBASE_SERVICE_ACCOUNT_JSON`, la fonction `web-push` peut distribuer les notifications FCM aux appareils Android concernés.

## 4. Vérification

- PWA Client : activer les notifications depuis **Compte → Notifications**.
- PWA Gestion : activer les notifications depuis **Plus → Paramètres de l'app → Notifications CYBER GESTION**.
- Android : après configuration des deux secrets et reconstruction des APK, autoriser les notifications sur chaque application puis effectuer un test.
- Les événements sont traités par utilisateur : une notification n'est pas envoyée à tous les clients.

## Limites

- Les notifications PWA ne fonctionnent pas dans un simple onglet Safari sur iPhone : l'application doit être installée sur l'écran d'accueil.
- Les notifications natives de l'APK Android restent inactives tant que `GOOGLE_SERVICES_CLIENT_JSON` et `FIREBASE_SERVICE_ACCOUNT_JSON` ne sont pas configurés.
