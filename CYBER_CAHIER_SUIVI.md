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
