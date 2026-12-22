# Publication permanente des APK NEXO avec Cloudflare R2

Le workflow GitHub Actions continue de compiler et signer l'APK. Il conserve aussi l'artefact GitHub (90 jours). Lorsque les quatre secrets Cloudflare ci-dessous sont configurés, il publie en plus une copie durable dans R2.

## 1. Préparer le stockage Cloudflare

1. Dans Cloudflare, ouvrir **R2 Object Storage**.
2. Créer un bucket privé nommé, par exemple, `nexo-releases`.
3. Créer un jeton API Cloudflare autorisé à lire/écrire les objets R2 de ce bucket.
4. Exposer uniquement le préfixe `/nexo/` par un domaine public HTTPS contrôlé (domaine personnalisé R2 ou Worker). Ne jamais rendre public le tableau de bord ou les autres données du bucket.
5. Vérifier que les URL publiques suivantes seront accessibles sans connexion :
   - `https://VOTRE-DOMAINE/nexo/version.json`
   - `https://VOTRE-DOMAINE/nexo/NEXO.apk`

Le manifeste `version.json` contient la version, le code Android, l'URL de l'APK et son SHA-256. Le workflow ne rend pas le bucket public à lui seul.

## 2. Ajouter les secrets dans GitHub

Dans le dépôt GitHub : **Settings → Secrets and variables → Actions → New repository secret**. Ajouter :

- `CLOUDFLARE_API_TOKEN` : jeton API R2 avec accès en écriture au bucket.
- `CLOUDFLARE_ACCOUNT_ID` : identifiant du compte Cloudflare.
- `NEXO_R2_BUCKET` : nom exact du bucket (ex. `nexo-releases`).
- `NEXO_DOWNLOAD_BASE_URL` : origine HTTPS publique, sans barre oblique finale (ex. `https://updates.votredomaine.com`).

Ne jamais placer ces valeurs dans le code ou dans un message public.

## 3. Déclencher et contrôler

Sur GitHub : **Actions → Build NEXO signed Android APK → Run workflow**, sur la branche `feat/nexo-signed-release-apk`.

Si les secrets sont configurés, les objets sont publiés :
- `nexo/NEXO.apk` (lien stable pour la dernière version)
- `nexo/NEXO-VERSION.apk` (copie versionnée)
- `nexo/version.json` (manifeste de mise à jour)

Sans les secrets, le workflow continue à fournir l'artefact GitHub habituel et saute la publication R2.

## Important : installation Android

Cette étape met en place l'hébergement et le manifeste. Elle ne déclenche pas une installation silencieuse : Android exige que l'utilisateur confirme l'installation et peut demander l'autorisation « Installer des applications inconnues » pour NEXO. Le code natif de téléchargement/validation/installation dans l'APK est une étape distincte à finaliser et tester sur un téléphone réel.