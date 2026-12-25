# CYBER — cahier de suivi des corrections et améliorations

Ce document est la liste de référence pour éviter de perdre une demande pendant les corrections.
Projet Supabase à conserver : `viqburwdsjdatystlaxf`.
Applications : `client/` (CYBER Client) et `gestion/` (CYBER Gestion).
Branche de travail : `cyber-adaptation`.

## Règles de travail
- Ne pas relancer le schéma initial ni les migrations déjà appliquées.
- Ne jamais exposer la clé `service_role` dans le navigateur ou dans les APK.
- Ne pas fusionner dans `main` ni publier en production avant validation.
- Toute correction doit être vérifiée dans les deux applications si elle touche une fonction partagée.
- Distinguer clairement fonctionnalité codée, compilée, déployée et testée en conditions réelles.

## CYBER Client — fonctionnalités à conserver et valider
- [ ] Interface simple en français, avec parcours visuels et instructions audio.
- [ ] Inscription/connexion par téléphone et mot de passe, sans OTP.
- [ ] Profil client et synchronisation du dossier client dans Gestion.
- [ ] Catalogue de services et produits administrable depuis Gestion.
- [ ] Panier multi-articles, quantités modifiables, prix définitifs calculés côté serveur.
- [ ] Commande avec description, pièces jointes photo/PDF et autres formats autorisés.
- [ ] Envoi de messages texte, fichiers et véritables messages vocaux.
- [ ] Conversations d'assistance indépendantes d'une commande et assistant IA.
- [ ] Assistant IA proactif dans le parcours de commande : accueillir le client, confirmer la réception, expliquer les étapes et demander les informations manquantes si nécessaire.
- [ ] Assistant IA connecté au suivi des commandes : expliquer les statuts et transmettre les mises à jour utiles au client, sans inventer de statut ni de délai.
- [ ] Assistant IA présent dans les conversations client-administration : première réponse, compréhension et catégorisation de la demande, orientation vers le bon service.
- [ ] L'IA peut transmettre au client les réponses de l'administration en conservant fidèlement leur sens ; elle ne doit jamais se faire passer pour un administrateur humain.
- [ ] Transfert vers un administrateur humain lorsque le client le demande, en cas de réclamation, de paiement litigieux, de demande sensible ou lorsque l'IA n'est pas sûre.
- [ ] Historique partagé et sécurisé : l'IA ne consulte que les commandes et conversations du client authentifié concerné ; aucune donnée d'un autre client.
- [ ] Distinguer clairement les messages rédigés par l'IA, par le client et par l'administration ; l'IA ne doit pas envoyer de décision administrative ou confirmer un paiement sans validation réelle.
- [ ] Encadrer les actions de l'IA : aucune modification de prix, statut, paiement, annulation ou livraison sans autorisation et validation côté serveur.
- [ ] Suivi des commandes, historique, notifications et reçus.
- [ ] Annulation avec motif obligatoire et contrôle serveur.
- [ ] Paiement intégral seulement ; pas d'acompte.
- [ ] Paiement Orange Money : vérifier l'intégration opérateur réelle et le webhook signé.
- [ ] Paiement en espèces avant livraison ou au retrait, selon les règles définies.
- [ ] Aucun téléchargement du livrable final ni reçu avant confirmation de paiement, selon les règles métier.
- [ ] Aperçu limité et filigrané si cette fonction est activée.
- [ ] Numéro de paiement et instructions modifiables dans Gestion.
- [ ] Promotions et tarifs appliqués côté serveur, sans faire confiance au navigateur.
- [ ] Paramètres, photo de profil et préférences persistants côté serveur quand nécessaire.

## CYBER Gestion — fonctionnalités à conserver et valider
- [ ] Accès privé réservé aux administrateurs autorisés ; aucun accès public par simple installation.
- [ ] Authentification, contrôle de rôle côté serveur et PIN administrateur sécurisé.
- [ ] Tableau de bord, commandes, clients, archives et historique.
- [ ] Gestion des statuts et fixation du prix final.
- [ ] Validation/refus des paiements et numéros de reçus cohérents.
- [ ] Gestion des livrables et contrôle d'accès après paiement.
- [ ] Messagerie client et assistance.
- [ ] Gestion des services, produits, prix, activation/désactivation et fichiers.
- [ ] Gestion des dépenses, recettes, portefeuille et retraits (ne pas simuler un transfert réel).
- [ ] Vitrine, textes, photos, publicités, actualités et promotions.
- [ ] Gestion de l'identité visuelle, logo, couleurs et icône Client.
- [ ] Numéro Orange Money et instructions de paiement modifiables.
- [ ] Paramètres et notifications réellement persistants.

## Installation et distribution
- [ ] PWA Client distincte, installable et mise à jour web automatique.
- [ ] PWA Gestion distincte, privée, installable et mise à jour web automatique.
- [ ] APK Client et APK Gestion avec identifiants Android distincts.
- [ ] APK release signés avec une clé de signature conservée en sécurité.
- [ ] Procédure de mise à jour APK qui conserve la même clé de signature.
- [ ] Icônes officielles CYBER, remplacer les icônes temporaires.
- [ ] Tester installation, partage de fichiers et mises à jour sur Android.
- [ ] Déploiements Cloudflare Pages séparés, domaines et variables corrects.
- [ ] Ne jamais mettre de secret serveur dans les variables VITE_.

## Services externes et sécurité
- [ ] Vérifier secrets Supabase : ANTHROPIC_API_KEY et PAYMENT_WEBHOOK_SECRET.
- [ ] Vérifier les fonctions Edge admin-pin, admin-pin-login, assistant, document-preview et payment-webhook.
- [ ] Vérifier politiques RLS, Storage et fonctions RPC avec comptes client et admin.
- [ ] Configurer Firebase et tester les notifications push natives.
- [ ] Tester signatures HMAC, doublons de webhook, paiements refusés/confirmés et reçus.
- [ ] Vérifier les limites de taille et types de fichiers, accès privé et expiration des liens.
- [ ] Vérifier qu'aucune clé service_role ou donnée privée n'est embarquée dans le front.

## Validation obligatoire avant déclaration « prêt »
- [ ] Build TypeScript + Vite Client réussi.
- [ ] Build TypeScript + Vite Gestion réussi.
- [ ] APK debug des deux apps générés et installés pour tests.
- [ ] APK release signés et testés sur appareil Android.
- [ ] Parcours complet client : inscription, commande, fichier, chat, paiement, livraison.
- [ ] Parcours complet admin : réception, prix, traitement, paiement, livrable.
- [ ] Test d'isolation : un client ne voit jamais les données d'un autre.
- [ ] Test : un client ne peut pas accéder à Gestion.
- [ ] Test : un livrable non payé n'est pas téléchargeable.
- [ ] Test des mises à jour PWA et APK.
- [ ] Publication uniquement après tous les contrôles requis.

## État confirmé au dernier audit GitHub
- Workflow de compilation CI : exécution du 2 décembre 2026 terminée avec succès.
- Workflow de génération Android : exécution du 2 décembre 2026 terminée avec succès ; artefacts debug disponibles.
- Ces réussites ne prouvent pas à elles seules le fonctionnement réel des paiements, la signature release, les tests sur téléphone ou la publication de production.
- Le workflow Android prévoit une signature release conditionnelle aux secrets GitHub `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEY_ALIAS`, `ANDROID_KEYSTORE_PASSWORD` et `ANDROID_KEY_PASSWORD`. Leur présence n'a pas été vérifiée.
- La demande de fusion #24 doit rester non fusionnée tant que les contrôles et corrections ne sont pas terminés.

## Audit technique — assistance IA (4 décembre 2026)
- [x] La fonction Supabase `assistant` existe et est ACTIVE (version 2) sur le projet `viqburwdsjdatystlaxf`, avec vérification JWT activée.
- [ ] Le code de cette fonction déployée n'est pas présent dans la branche GitHub `cyber-adaptation` : le dépôt ne contient actuellement que les fonctions `admin-pin` et `admin-pin-login`. Il faut remettre le code source de l'assistant dans Git avant de le modifier durablement.
- [ ] Dans le code Client audité, aucune interface d'assistant IA ni aucun appel à `supabase.functions.invoke("assistant")` n'a été trouvé.
- [ ] La messagerie Client et Gestion actuelle est centrée sur les conversations liées aux commandes ; l'interface Client affiche encore le bouton vocal comme « bientôt disponible ».
- [ ] La fonction IA actuellement déployée traite seulement le fil `ai`, enregistre la réponse en base mais renvoie seulement `{ok:true}` au navigateur ; l'intégration de l'affichage immédiat et du contexte de commande / support reste à réaliser.
- [ ] Le chargement des messages dans le store Client récupère principalement les messages associés aux commandes affichées ; les fils sans commande (`ai` / `support`) doivent être chargés explicitement.
- [ ] Avant de déployer une nouvelle version, tester la présence de `ANTHROPIC_API_KEY` sans jamais afficher sa valeur, vérifier les politiques RLS et tester avec un compte client authentifié.
- [ ] Étapes de réalisation restantes : faire répondre l'Edge Function avec le texte IA et accepter les contextes commande / support ; créer l'interface IA Client ; connecter les événements de création / changement de commande ; permettre la reprise par l'administration ; tester l'isolation entre clients.
- [ ] Les icônes PWA Client et Gestion sont encore des pictogrammes temporaires bleus en forme de C / symbole abstrait, pas les icônes officielles CYBER ; ne pas considérer l'identité visuelle comme terminée.

## Intégration Assistance IA — travail du 4 décembre 2026
- [x] Bouton « Assistance IA » ajouté à l'accueil de CYBER Client.
- [x] Conversation IA dédiée : chargement de l'historique, envoi du message, affichage des réponses IA.
- [x] Après la création d'une commande, un événement appelle l'IA pour accueillir le client et expliquer les prochaines étapes.
- [x] Après un message client dans une conversation de commande, l'IA est appelée pour répondre dans le même fil.
- [x] Les messages IA sont identifiés visuellement dans les fils de commande côté Client et Gestion.
- [x] Les messages liés à une commande sont associés au bon client pour permettre le contexte de conversation et l'isolation.
- [x] Edge Function `assistant` déployée sur le projet CYBER, version 3, statut ACTIVE, vérification JWT activée.
- [ ] Tests réels à faire avec un compte client : premier message IA, commande nouvellement créée, réponse IA dans une commande, réponse de l'administration puis réponse client, contrôle d'isolation entre deux clients.
- [x] Les notifications IA sont déclenchées après changement de statut, changement de montant et confirmation/refus d'un paiement côté Gestion.
- [x] Les réponses IA générées dans les conversations de commande sont visibles dans les fils Client et Gestion.
- [x] Vérification CI GitHub des applications Client et Gestion réussie sur le commit applicatif `4493197726ee7f49d449188a564a6e6efd62c297`.
- [x] APK debug CYBER Gestion généré et téléversé comme artefact GitHub Actions (run 47347251810, artefact `cyber-gestion-android-apk`).
- [ ] APK debug CYBER Client : génération encore en cours au dernier contrôle.
- [ ] Signature de publication non configurée : les étapes de signature ont été ignorées car le keystore et les secrets Android de signature ne sont pas configurés. Ne pas fabriquer ni remplacer une clé de signature sans validation et sauvegarde sûre.
- [ ] Vérifier les secrets serveur sans afficher leur valeur, notamment `ANTHROPIC_API_KEY`, et contrôler les logs de la fonction pendant les tests.
- [x] Lorsqu'un administrateur modifie le statut d'une commande, l'IA prépare un message dans le fil de cette commande pour expliquer le nouveau statut réel.
- [x] Lorsqu'un administrateur modifie le montant, l'IA prépare une explication du montant enregistré sans le présenter comme définitif avant validation.
- [x] Lorsqu'un paiement est confirmé ou refusé par l'administration, l'IA prépare une explication du statut réel du paiement.
- [x] Edge Function assistant redéployée après ces évolutions : version 5, ACTIVE, JWT activé.
- [ ] La messagerie générale de support indépendante d'une commande n'est pas encore intégrée à Gestion ; pour le moment l'IA autonome et les fils de commande sont connectés.


## Audit complémentaire — état réel du projet (4 décembre 2026, après intégration IA)

Cette section est la référence la plus récente et remplace les états de versions antérieures notés plus haut lorsqu'ils se contredisent.

### IA et messagerie
- [x] Edge Function `assistant` ACTIVE, version 5, JWT activé sur le projet `viqburwdsjdatystlaxf`.
- [x] Les modifications Client/Gestion pour l'assistant sont dans la branche `cyber-adaptation` et la PR #24 ; elles ne sont pas encore fusionnées dans `main` ni publiées en production.
- [ ] Présence et fonctionnement de `ANTHROPIC_API_KEY` non vérifiés. Ne jamais afficher la valeur du secret.
- [ ] Tests réels de bout en bout non effectués avec un vrai compte Client et un compte Gestion.
- [ ] Fil général de support indépendant d'une commande non finalisé côté Gestion.
- [ ] L'assistant ne doit pas être considéré comme opérationnel en production avant les tests réels et la vérification du secret.

### Messages vocaux et fichiers
- [x] La table `messages` possède déjà le champ `audio_path`.
- [ ] L'audit du code Client/Gestion n'a trouvé aucun enregistreur vocal `MediaRecorder`, aucune commande d'enregistrement et aucun lecteur audio intégré : l'envoi et la lecture de véritables messages vocaux restent à développer.
- [ ] Les buckets `order-files`, `proofs` et `products` sont privés ; `avatars` et `vitrine` sont publics.
- [ ] Les limites de taille et les types MIME ne sont pas configurés au niveau des buckets Supabase (limites configurées nulles). La validation côté navigateur seule ne suffit pas : imposer aussi les limites côté stockage/serveur.
- [ ] Tester les URL signées, les pièces jointes et les livrables non payés avec deux comptes clients distincts.

### Base de données et sécurité — constat Supabase
- [x] RLS est activé sur les tables publiques inspectées.
- [x] Les commandes, paiements, fichiers et messages utilisent des règles d'accès conditionnées par le propriétaire de la commande ou le rôle administrateur ; les fichiers de commande, preuves de paiement et produits sont stockés dans des buckets privés.
- [x] La fonction RPC `cancel_order` exige une session, un motif d'au moins 3 caractères, vérifie le propriétaire et refuse l'annulation si un paiement est confirmé.
- [x] La fonction RPC `place_order` exige une session, ne prend que des services actifs, calcule le montant côté serveur et enregistre les quantités dans les lignes de commande.
- [ ] Le contrôle Supabase signale une table `admin_pin_credentials` avec RLS activé sans politique. C'est potentiellement intentionnel si l'accès est exclusivement réalisé par une Edge Function privilégiée ; vérifier que le navigateur n'interroge jamais directement cette table.
- [ ] Le contrôle Supabase signale que `public.is_admin()` est une fonction SECURITY DEFINER exécutable par anon et authenticated. Examiner et réduire les droits EXECUTE sans casser les politiques qui l'utilisent.
- [ ] Les RPC `cancel_order` et `place_order` sont aussi signalées comme SECURITY DEFINER exécutables par authenticated ; elles vérifient `auth.uid()` dans leur corps, mais leurs privilèges doivent être limités explicitement aux utilisateurs authentifiés.
- [ ] La protection des mots de passe compromis (Leaked Password Protection) est désactivée dans Supabase Auth.
- [ ] Plusieurs politiques RLS sont déclarées pour le rôle `public` mais reposent sur `auth.uid()` et/ou `is_admin()`. Faire un durcissement contrôlé vers `authenticated` pour les opérations privées, sans retirer l'accès public légitime au catalogue, à la vitrine ou aux actualités.
- [ ] Aucun changement de politique ou de fonction SQL n'a été appliqué pendant cet audit : ne pas considérer les alertes comme corrigées.

### Paiement et APK
- [x] Les fonctions Edge `payment-webhook`, `document-preview`, `admin-pin`, `admin-pin-login` et `assistant` sont listées ACTIVE sur le projet.
- [ ] La présence de `PAYMENT_WEBHOOK_SECRET` et l'intégration réelle Orange Money ne sont pas vérifiées. L'existence d'une fonction webhook ne prouve pas qu'un opérateur de paiement est connecté.
- [x] Workflow Android run `47347251810` terminé avec succès : APK debug Client et Gestion générés.
- [x] Artefacts GitHub Actions : `cyber-client-android-apk` (ID `15848156193`) et `cyber-gestion-android-apk` (ID `15849530149`).
- [ ] Ce sont des APK debug ; la signature release a été ignorée. Aucun APK de publication signé n'est confirmé.
- [ ] Le keystore Android persistant et les secrets de signature ne sont pas vérifiés ; ne jamais générer une nouvelle clé de publication sans procédure de sauvegarde et accord.
- [ ] Le workflow de build Client/Gestion run `47347251945` est réussi, mais ne prouve pas le test sur appareil ni la mise en production.
- [ ] La PR #24 reste draft/non fusionnée. Aucun déploiement de production ne doit être annoncé.

### Prochaines priorités
1. Ajouter l'enregistrement, l'envoi et la lecture des messages vocaux dans Client et Gestion en réutilisant `messages.audio_path` et le stockage privé.
2. Terminer le fil général de support indépendant des commandes.
3. Durcir les permissions RPC/RLS de façon additive et vérifier les politiques Storage.
4. Vérifier les secrets côté serveur sans jamais les exposer, puis tester l'assistant IA de bout en bout.
5. Vérifier la passerelle Orange Money réelle et les signatures webhook.
6. Configurer la signature Android release avec une clé sauvegardée et tester sur un téléphone Android.
7. Ne fusionner/publier qu'après les tests d'isolation, de paiement, de livraison et d'accès privé.


## Messages vocaux — première implémentation (4 décembre 2026)
- [x] Enregistrement vocal depuis les conversations de commande avec autorisation du microphone.
- [x] Durée maximale d'un enregistrement : 60 secondes.
- [x] Encodage compatible selon le navigateur (MP4 ou WebM), normalisation du type MIME et envoi du fichier dans le bucket privé `order-files`.
- [x] Enregistrement du chemin audio dans `messages.audio_path` avec `kind='audio'`, associé à la commande et au client.
- [x] Lecture dans Client et Gestion au moyen d'une URL signée temporaire ; aucun lien public permanent.
- [x] Les contrôles Storage existants autorisent l'envoi par le propriétaire de la commande et la lecture par le propriétaire ou un administrateur, sous les règles existantes du bucket.
- [ ] Tests réels microphone iPhone/Safari et Android/Chrome, envoi, lecture, durée limite et autorisations.
- [ ] Vérifier l'expérience lorsque le navigateur refuse le microphone ou que l'envoi échoue.
- [ ] La transcription automatique des messages vocaux par IA n'est pas incluse.
- [ ] La conversation générale de support indépendante d'une commande reste à développer.
- [ ] Les builds CI de cette implémentation sont en cours ; ne pas déclarer la fonctionnalité testée sur appareil.


## Messagerie générale de support — première intégration (4 décembre 2026)
- [x] Conversation Client « Écrire à CYBER » séparée des commandes.
- [x] Historique support chargé par client authentifié, avec `order_id IS NULL` et `thread='support'`.
- [x] Chaque message client texte déclenche l'Edge Function `assistant` sur le fil support.
- [x] Réponses IA enregistrées dans le fil support et identifiées comme messages IA.
- [x] Boîte de réception « Support général » ajoutée au tableau de bord Gestion, avec sélection du client et réponse humaine.
- [x] L'administration peut envoyer texte et message vocal dans ce fil indépendant.
- [x] Les messages vocaux utilisent la valeur `kind='voice'`, conforme à la contrainte SQL existante (les valeurs `audio` et `voice` ne sont pas interchangeables).
- [x] Les conversations support réutilisent les règles RLS existantes : client limité à son `client_id`, administrateur autorisé selon son rôle.
- [ ] Vérifier en conditions réelles les messages client → IA → administration → client avec deux comptes distincts.
- [ ] Vérifier que le secret Anthropic est configuré et que l'IA répond réellement ; la présence de l'interface ne prouve pas la disponibilité du fournisseur.
- [ ] Les messages vocaux ne sont pas transcrits automatiquement par l'IA.
- [ ] Vérifier que l'actualisation manuelle suffit à rafraîchir la boîte de réception ; temps réel / notifications support à améliorer ensuite.
- [ ] Builds Client/Gestion et APK de cette version à confirmer après exécution CI.


## Panier et création des commandes — sécurisation (4 décembre 2026)
- [x] Le panier Client permet maintenant d'augmenter et de diminuer la quantité de chaque prestation.
- [x] Le récapitulatif calcule le sous-total avec les quantités choisies.
- [x] Le Client envoie les identifiants de prestations et quantités au RPC Supabase `place_order` au lieu de créer lui-même le montant et les lignes de commande.
- [x] Le serveur relit les prestations actives, applique les promotions actives et calcule le total FCFA ; le navigateur ne décide plus du montant enregistré.
- [x] Migration additive `harden_place_order_quantity_limits` appliquée et définition SQL vérifiée.
- [x] Limites côté serveur : 1 à 20 prestations par panier, quantité de chaque prestation limitée à 99.
- [x] Après création serveur, les fichiers sont associés à l'identifiant de commande retourné et l'événement d'accueil IA est déclenché.
- [ ] Tester en réel les quantités, les promotions, une prestation désactivée entre l'affichage et la validation, et le total sauvegardé.
- [ ] Vérifier le comportement si un fichier joint échoue après la création de la commande (éviter une commande sans pièces jointes attendues ou permettre la reprise).
- [ ] Vérifier que les changements de prix définitif faits par l'administration sont bien appliqués avant le paiement.


## Annulation des commandes — branchement de l'interface (4 décembre 2026)
- [x] Le détail d'une commande Client propose une annulation pour les commandes nouvelles ou en cours, si aucun paiement n'est confirmé.
- [x] Le client doit saisir un motif (au moins 3 caractères, limite d'interface 500 caractères).
- [x] L'application appelle le RPC `cancel_order(oid, p_reason)` ; elle ne modifie pas directement le statut.
- [x] Le RPC vérifie la session, le propriétaire, le statut autorisé et l'absence de paiement confirmé, puis enregistre le motif côté serveur.
- [ ] Tester les cas refusés : motif vide, commande d'un autre client, commande terminée, paiement confirmé.
- [ ] Builds CI de cette dernière modification à confirmer.


## Vérification finale de cette séquence (4 décembre 2026)
- [x] Correction appliquée : la base accepte `kind='voice'` (et non `kind='audio'`) pour les messages vocaux.
- [x] L'assistant reçoit maintenant un événement après un vocal Client et accuse réception sans prétendre écouter ou transcrire le fichier audio.
- [x] Edge Function `assistant` redéployée avec succès : version 7, ACTIVE, vérification JWT activée.
- [x] Build checks Client + Gestion + vérification du preview Cloudflare réussis sur le commit applicatif `5a6549f83ad34965258d5572fa0be66004061bc3`.
- [x] Le build Client est aussi réussi après le branchement de l'annulation et les builds Gestion/Client réussissent ensemble sur ce commit.
- [ ] APK debug de la dernière version : génération encore en cours au dernier contrôle.
- [ ] Tests réels micro, support, annulation et commande à faire avec les comptes de test ; aucun test sur appareil n'est encore attesté.
- [ ] Secret `ANTHROPIC_API_KEY` non vérifié ; ne pas annoncer que les réponses IA fonctionnent réellement tant qu'un test authentifié n'a pas confirmé le résultat.


## Mise à jour — messages vocaux, support général et stockage (4 décembre 2026)

### Fonctionnalités présentes dans la branche
- [x] Enregistrement vocal via `MediaRecorder` dans Client et Gestion, avec arrêt manuel et limite automatique de 60 secondes.
- [x] Envoi du vocal dans les conversations liées aux commandes.
- [x] Lecture audio via URL signée temporaire dans les deux applications.
- [x] Conversation de support général indépendante des commandes dans Client.
- [x] Boîte de réception Support général dans Gestion, avec sélection des conversations client et réponse texte/vocale.
- [x] Envoi et stockage des vocaux du support général dans le bucket privé `order-files`.
- [x] Les messages vocaux envoyés par le client déclenchent désormais une réponse IA d'accusé de réception, dans le fil de commande ou le support général.
- [x] L'IA précise honnêtement qu'elle ne peut pas écouter/transcrire le fichier audio et qu'un humain pourra l'écouter ; elle invite le client à ajouter un texte pour une réponse immédiate.
- [x] Une panne IA ne fait plus apparaître un message de support déjà enregistré comme s'il n'avait pas été envoyé.
- [x] Les buckets Supabase disposent maintenant de limites serveur et de listes MIME : `order-files` 10 Mo (documents/images/audio), `proofs` 10 Mo (PDF/images), `avatars` 5 Mo (images), `vitrine` 10 Mo (images), `products` 10 Mo (documents/images).
- [x] Les buckets `order-files` et `proofs` restent privés ; les règles Storage existantes ont été conservées.
- [x] Edge Function `assistant` redéployée version 6, ACTIVE, vérification JWT activée.
- [ ] Les builds GitHub déclenchés par les derniers commits doivent terminer ; le contrôle CI du commit précédent est passé.
- [ ] Tester l'autorisation microphone, l'enregistrement, l'envoi et la lecture sur Safari iPhone et sur Android.
- [ ] Tester le support général entre deux vrais comptes client/admin et vérifier l'isolation des conversations.
- [ ] Les vocaux ne sont pas transcrits ni compris par l'IA : la réponse IA actuelle est seulement un accusé de réception transparent.

### Références des changements
- Branche : `cyber-adaptation`.
- Dernier commit Client : `11eca90687bed8ae822e45658e9c627d90e6bacc`.
- Edge Function assistant : version 6.
- Migration Storage : `set_storage_file_limits_and_mime_types`.
- PR #24 : toujours non fusionnée ; ne pas publier en production avant les tests.


## Correction après relecture des paramètres Storage (4 décembre 2026)
La première note de l'audit indiquant des limites Storage nulles était obsolète. Une nouvelle lecture directe des buckets Supabase confirme :
- [x] `order-files` privé : limite 10 Mo ; types autorisés incluent PDF, Office, images, texte et audio WebM/MP4/MP3.
- [x] `proofs` privé : limite 10 Mo ; PDF et images autorisés.
- [x] `products` privé : limite 10 Mo ; PDF, Word et images autorisés.
- [x] `avatars` public : limite 5 Mo ; images autorisées.
- [x] `vitrine` public : limite 10 Mo ; images autorisées.


## Contrôle complémentaire des permissions RPC (4 décembre 2026)
- [x] Vérification des privilèges PostgreSQL : `cancel_order(uuid,text)` et `place_order(jsonb,text)` sont exécutables par `authenticated` et non exécutables par `anon`.
- [x] Le corps de `cancel_order` contrôle l'identité, le motif, le propriétaire, le statut et l'absence de paiement confirmé.
- [x] Le corps de `place_order` contrôle la session, le panier, les services actifs et calcule le total côté serveur.
- [ ] `is_admin()` reste exécutable par `anon` et `authenticated` ; elle ne renvoie qu'un booléen basé sur le rôle du compte connecté et est utilisée par les politiques RLS/Storage. Examiner si l'accès anonyme est encore nécessaire avant de le retirer.
- [ ] Le paramètre Supabase Auth de protection contre les mots de passe compromis reste à vérifier/configurer dans les paramètres Auth.
- [x] Aucun changement de privilège RPC n'a été appliqué pendant ce contrôle ; les permissions fonctionnelles existantes sont préservées.


### Résultats CI après les corrections vocales
- [x] Build checks Client/Gestion + vérification de l'aperçu Cloudflare : run `47362377088`, succès, commit applicatif `11eca90687bed8ae822e45658e9c627d90e6bacc`.
- [ ] Workflow APK Client/Gestion : run `47362377148`, encore en cours au dernier contrôle. Ne pas annoncer les APK comme générés tant que le workflow n'est pas terminé.
- [x] Dernière mise à jour documentaire de cette liste : commit `be8d4a3b88152adca565a76fa69d8a88390e909c`.


## CI et APK — mise à jour après les corrections (4 décembre 2026)
- [x] Build checks Client + Gestion + vérification Cloudflare preview : réussite sur le commit `05b6a7ff95863e96d6ad4024eef87f25dc85f06e`, run `47362566780`.
- [x] Les deux applications compilent après l'intégration du support, des vocaux, du panier avec quantités et de l'annulation avec motif.
- [x] APK debug Client + Gestion générés avec succès sur le commit `01d0c402783c52c234b78398baff75d0fb0fa6fb`, run `47362213360`.
- [x] Artefact Client : `cyber-client-android-apk`, ID `15854327774`.
- [x] Artefact Gestion : `cyber-gestion-android-apk`, ID `15856011411`.
- [ ] Un nouveau run APK sur le commit `05b6a7ff95863e96d6ad4024eef87f25dc85f06e` est en cours ; les artefacts plus récents remplaceront ceux ci-dessus une fois les deux jobs terminés.
- [ ] Signature release toujours ignorée : les APK confirmés ici sont des APK debug. Ne pas les présenter comme APK officiels signés.


## Vérification complémentaire de l'assistant IA (4 décembre 2026)
- [x] Relecture du code vocal : le même composant d'enregistrement et de lecture est présent dans Client et Gestion ; le vocal est limité à 60 secondes.
- [x] Vérification directe des buckets : order-files et proofs sont privés, avec limite de 10 Mo et types MIME autorisés ; le bucket accepte audio WebM/MP4/MP3.
- [x] Vérification des règles Storage : les fichiers de commande sont soumis à des règles de lecture privées et le téléchargement des livrables est conditionné au paiement confirmé (ou au montant nul) ; les fichiers de support sont isolés dans le dossier du client.
- [x] Correction du code de l'Edge Function : suppression d'une seconde branche vocale dupliquée qui était inaccessible car le même événement était déjà traité juste avant.
- [x] Edge Function assistant redéployée avec succès : version 8, ACTIVE, vérification JWT activée.
- [ ] Test authentifié en conditions réelles des réponses IA, des vocaux et de l'isolation entre clients encore requis ; la présence de ANTHROPIC_API_KEY et le fonctionnement complet de l'appel Anthropic ne sont pas confirmés par un simple déploiement.
- [ ] Le run CI 47362566780 concerne le commit 05b6a7ff95863e96d6ad4024eef87f25dc85f06e, antérieur au correctif de fonction 1c1d5af5d88d882e713263a40ae0295a3ea136ec ; il ne valide donc pas ce dernier commit.

Références : branche cyber-adaptation, commit fonction 1c1d5af5d88d882e713263a40ae0295a3ea136ec, version active de l'assistant 8.


## Bilan de contrôle complémentaire — 4 décembre 2026, 15:16 UTC

### Builds et APK
- [x] Build web Client + Gestion réussi : workflow `47362377088`, commit applicatif `11eca90687bed8ae822e45658e9c627d90e6bacc`.
- [x] Vérification du preview Cloudflare Gestion réussie dans le workflow CI ; cela ne constitue pas un déploiement de production.
- [x] APK Android debug Gestion généré : artefact `cyber-gestion-android-apk`, ID `15855174403`, environ 4,48 Mo.
- [x] APK Android debug Client généré : artefact `cyber-client-android-apk`, ID `15856260981`, environ 4,45 Mo.
- [x] Workflow APK `47362377148` terminé avec succès pour les deux applications.
- [ ] Les étapes de signature release ont été ignorées. Les APK disponibles sont des APK debug, pas des APK de diffusion signés. Les quatre secrets Android de signature ne sont pas tous configurés.
- [ ] Les artefacts GitHub expirent le 18 décembre 2026 ; les télécharger avant cette date si nécessaire.

### Vérifications Supabase
- [x] Edge Functions `assistant` version 7, `admin-pin` version 4, `admin-pin-login` version 1, `payment-webhook` version 1 et `document-preview` version 1 sont ACTIVE.
- [x] La fonction `document-preview` prépare un aperçu PDF filigrané « NON PAYÉ » limité aux deux premières pages.
- [x] La politique Storage `s_priv_r` empêche le client de créer une URL signée pour un livrable tant que le paiement de la commande n'est pas confirmé ; l'administrateur conserve l'accès.
- [x] Les fichiers `order-files` et `proofs` restent dans des buckets privés avec les limites de taille et types MIME déjà enregistrées.
- [!] Défaut identifié à corriger : le trigger `trg_pay_before()` met systématiquement `proof_path` à NULL lors de l'insertion d'un paiement. Le Client téléverse bien le justificatif, mais sa référence n'est pas conservée dans la ligne de paiement ; l'administration risque donc de ne pas pouvoir ouvrir la preuve depuis la commande. Correction et test réel nécessaires avant ouverture publique.
- [ ] Le parcours de paiement reste manuel : le Client envoie une référence et/ou un justificatif, puis l'administration confirme ou refuse. La fonction webhook HMAC existe, mais aucun raccordement opérateur Orange Money ni test de webhook signé n'est confirmé.
- [ ] La présence et le fonctionnement de `ANTHROPIC_API_KEY` et `PAYMENT_WEBHOOK_SECRET` n'ont pas été vérifiés par un test réel. Ne pas annoncer l'IA ou le paiement automatique comme opérationnels avant ces tests.
- [!] Le contrôle Supabase signale que la protection Auth contre les mots de passe compromis est désactivée ; à activer dans les paramètres Auth.
- [ ] `is_admin()` est une fonction SECURITY DEFINER exécutable par anon/authenticated, mais son code ne renvoie qu'un booléen fondé sur `auth.uid()` et renvoie faux pour une session anonyme. Elle est utilisée par les politiques RLS/Storage ; ne pas révoquer anon sans réviser ces politiques.
- [ ] Avertissements non bloquants de performance : appels auth réévalués dans certaines politiques RLS, politiques permissives multiples et clés étrangères sans index. À optimiser après validation fonctionnelle.

### État de publication
- [x] Branche de travail : `cyber-adaptation`.
- [x] Pull request #24 toujours ouverte en brouillon : https://github.com/Tahirkone/Baobab.digital-/pull/24
- [ ] Aucune fusion vers `main`, aucun déploiement de production confirmé.
- [ ] Tests réels sur iPhone/Android (micro, téléversement, lecture vocale, commande, annulation, support, connexion PIN, paiement et accès aux livrables) toujours requis.
- [ ] La création d'un keystore Android unique et persistant reste à faire avant toute APK release signée ; ne jamais remplacer cette clé une fois utilisée.


## Limite d'utilisation de l'assistant IA (4 décembre 2026)
- [x] Correction d'une erreur de seuil : la limite est maintenant strictement de 30 messages client par heure ; le 30e message est refusé lorsque les 30 messages précédents sont déjà comptabilisés dans l'heure.
- [x] Edge Function assistant redéployée : version 9, ACTIVE, vérification JWT activée.
- [ ] Test authentifié de cette limite et des réponses IA encore nécessaire. Aucun log d'appel assistant n'était disponible dans la période consultée ; cela ne prouve ni succès ni échec de la configuration Anthropic.
- [ ] Le dernier changement concerne uniquement la fonction Supabase ; les compilations des applications précédentes ne couvrent pas un test runtime de cette fonction.

Référence code : commit ce5adc744981884894cbdad53c6746ab2c14848e.


## Audit paiements et livraison — 4 décembre 2026
- [x] Vérification des règles RLS : un client ne lit que ses propres commandes, paiements, messages et fichiers ; le rôle admin est contrôlé par is_admin().
- [x] Vérification Storage : les buckets de commandes/preuves sont privés ; l'accès aux fichiers livrables est conditionné au paiement confirmé (ou commande gratuite). Les URL signées restent soumises aux règles Storage lors de leur création.
- [x] Vérification du reçu : le trigger SQL crée un numéro de reçu et confirmed_at lors du passage à confirmé ; les triggers associés créent notification et écriture de portefeuille.
- [x] Renforcement du webhook : signature HMAC obligatoire, limite de taille, statut limité à confirmé/refusé, référence opérateur obligatoire, devise XOF, montant vérifié par rapport au paiement enregistré, traitement uniquement si le paiement est encore non confirmé.
- [x] Ajout d'un index unique partiel sur payments.provider_ref pour empêcher la réutilisation d'une référence opérateur.
- [x] Webhook payment-webhook actif version 3, verify_jwt=false (normal pour un callback fournisseur ; l'authentification repose sur la signature HMAC).
- [ ] Aucun contrat d'intégration Orange Money ou agrégateur n'est encore configuré/validé. Le webhook est une base sécurisée générique ; ne pas annoncer le paiement Orange Money automatique tant qu'un vrai prestataire, ses identifiants et un test réel ne sont pas validés.
- [ ] Tester les cas : signature incorrecte, mauvais montant, devise différente, référence déjà utilisée, paiement déjà traité et callback réel signé.
- [ ] Le contrôle de lecture Storage et l'aperçu PDF ont été audités dans le code ; un test d'accès réel avec deux comptes client reste nécessaire.

Migration appliquée : unique_payment_provider_reference. Source webhook : supabase/functions/payment-webhook/index.ts sur cyber-adaptation.


## Durcissement supplémentaire des conversations — 4 décembre 2026
- [x] Audit du code Client/Gestion : aucune fonction applicative ne modifie les messages déjà envoyés.
- [x] Correction RLS : les clients ne peuvent plus modifier les messages des conversations, y compris les réponses admin/IA ; seules les sessions administrateur autorisées peuvent effectuer une mise à jour.
- [x] Migration appliquée : restrict_message_updates_to_admins.
- [ ] Vérifier par test réel qu'un client ne peut pas modifier un message et que l'administration conserve ses fonctions normales.


## Mise à jour du 4 décembre 2026 — correctifs vérifiés
- [x] Le trigger de paiement conserve maintenant le chemin du justificatif et vérifie qu'il appartient au dossier de la commande.
- [x] Test transactionnel SQL du justificatif : conservation du chemin valide, rejet d'un chemin étranger, reçu confirmé toujours généré ; aucun paiement de test conservé.
- [x] Le bucket proofs reste privé, limité à 10 Mo et accessible via URL signée de 10 minutes dans Gestion.
- [ ] Test réel Client → téléversement → lecture depuis Gestion à faire : aucun objet justificatif n'est actuellement présent dans le bucket.
- [x] Le verrouillage du PIN est désormais atomique via register_admin_pin_failure ; exécution SQL réservée à service_role.
- [x] admin-pin ACTIVE version 5 et admin-pin-login ACTIVE version 2, toutes deux adaptées à l'opération atomique.
- [x] Test SQL transactionnel : le 5e échec verrouille pendant 15 minutes et le verrou persiste ; transaction annulée après test.
- [ ] Test réel du PIN à faire avec l'administrateur ; ne pas confondre test SQL avec authentification réelle.
- [ ] Vérifier les workflows CI sur le dernier commit de la PR #24 avant de valider les builds.
- [ ] La PR #24 reste en brouillon/non fusionnée ; aucun déploiement de production n'est confirmé.


## Contrôle sécurité du 4 décembre 2026 — fonctions SQL
- [x] is_admin, place_order et cancel_order utilisent désormais un search_path vide et des références qualifiées.
- [x] place_order/cancel_order : EXECUTE réservé à authenticated ; anon refusé.
- [x] is_admin reste appelable pour les politiques RLS publiques ; le test anon retourne false.
- [ ] L'alerte sur les mots de passe compromis est toujours à traiter dans Supabase Authentication > Password Security.
- [ ] CI sur la dernière migration en cours : GitHub Actions run 47367286760.


## 4 décembre 2026 — contrôle PIN interne
- [x] Les fonctions SQL internes PIN sont protégées par search_path vide et service_role uniquement.
- [x] La table admin_pin_credentials est inaccessible directement à anon/authenticated.
- [ ] Protection des mots de passe compromis à activer dans Supabase Auth Dashboard.
- [ ] Workflow GitHub Actions run 47367552675 en cours ; le run 47367286760 a réussi pour Client, Gestion et contrôle PWA Gestion.


## 4 décembre 2026 — intégrité des paiements
- [x] L'insertion client ne peut plus imposer un statut confirmé, un numéro de reçu, une date de confirmation, un identifiant d'administrateur ou une référence opérateur.
- [x] Le montant est recalculé côté serveur ; la génération du reçu reste côté base lors de la confirmation.
- [x] Test transactionnel SQL avec faux champs privilégiés réussi, transaction annulée ensuite.
- [ ] Nouveau téléversement réel Client → Gestion à tester.
- [ ] CI run 47367841498 encore en cours au dernier contrôle.


## CI — résultat du 4 décembre 2026
- [x] Run GitHub Actions 47367841498 : build Client réussi.
- [x] Build Gestion réussi.
- [x] Preview Cloudflare Gestion : page, manifest, service worker et icône vérifiés.
- [ ] Aucun test téléphone réel, aucune preuve paiement réelle, aucun APK release signé, aucune mise en production Client confirmée.


## Revue RLS/Storage/Auth — 4 décembre 2026
- [x] Buckets `proofs` et `order-files` privés ; limites 10 Mo ; accès des preuves limité au client propriétaire et aux administrateurs.
- [x] Paiements : insertion par client connecté, lecture limitée, modification admin uniquement ; trigger neutralise les faux champs de confirmation.
- [x] Les clients ne peuvent pas s'attribuer le rôle admin dans `profiles`.
- [x] Pas de droit CREATE sur le schéma public pour anon/authenticated.
- [ ] Protection des mots de passe compromis encore désactivée ; Supabase indique que cette option nécessite Pro ou supérieur et se configure dans Authentication > Password Security.
- [x] CI run 47367841498 : Client et Gestion compilés, preview PWA Gestion vérifiée.
- [ ] Aucun test utilisateur réel, paiement réel, déploiement Client production ou APK release signé confirmé.


## APK Android — 4 décembre 2026
- [x] Capacitor utilise deux identifiants distincts : `bf.cyber.client` et `bf.cyber.gestion`.
- [x] Workflow de build Android ajoute vérification de signature `apksigner`, empreinte SHA-256 et versionCode/versionName progressifs.
- [ ] Keystore persistant et secrets GitHub non encore configurés ; pas d'APK release signé confirmé.
- [ ] Run APK 47368714090 en cours au moment de la mise à jour.


## Résultat APK Android — 4 décembre 2026
- [x] Run 47368714090 réussi pour Client et Gestion.
- [x] APK debug Client généré (artifact 15857627747) et APK debug Gestion généré (artifact 15859221167), disponibles jusqu'au 18 décembre 2026.
- [x] Les deux archives ont été inspectées : elles contiennent chacune `app-debug.apk`.
- [ ] Les étapes de signature release ont été ignorées ; aucun APK de production signé n'est encore généré.
- [ ] Keystore permanent et secrets GitHub à configurer avant diffusion et mises à jour Android fiables.
- [ ] Tests d'installation sur téléphone Android à faire.
