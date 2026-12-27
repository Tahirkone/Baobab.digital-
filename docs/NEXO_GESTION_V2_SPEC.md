# NEXO GESTION V2 — cahier de reconstruction

## Décision d'architecture
- Refaire entièrement l'interface et l'application GESTION dans un nouveau projet isolé.
- Conserver NEXO CLIENT, les données Supabase, les migrations, les fichiers et les fonctions Edge existantes.
- Ne pas supprimer ni écraser l'ancienne GESTION pendant la construction.
- Réutiliser le schéma et les règles métier existants après audit; aucune migration destructive.
- Basculer la production seulement après tests fonctionnels, sécurité, responsive et restauration.

## Navigation principale cible
1. **Accueil** — indicateurs utiles, tâches urgentes et activité récente.
2. **Commandes** — commandes, filtres, détail, prix, fichiers, messagerie dédiée, statuts, annulation, livraison et reçu.
3. **Clients** — profils, recherche, historique, archivage, abonnements et fidélité.
4. **Catalogue** — prestations, produits, matériel, catégories, tarifs fixes/à partir de/sur devis, disponibilité et stock.
5. **Finances** — paiements à confirmer, preuves, recettes, dépenses, portefeuille, demandes de retrait, validations à deux personnes et rapports.
6. **Communication** — boîte de réception, conversations liées aux commandes, messages généraux, notifications, réclamations et avis.
7. **Outils** — CV, documents, bibliothèque personnelle, demandes de révision et livrables.
8. **Organisation** — collaborateurs, missions, partenaires, agences, fournisseurs, livraisons et points de retrait.
9. **Abonnements** — offres, quotas, demandes, activation après vérification du paiement et historique.
10. **Vitrine & paramètres** — identité, logo, couleurs, page d'accueil client, contenus, promotions, moyens de paiement, WhatsApp, icône et livraison.

La navigation visible reste courte : Accueil, Commandes, Clients, Catalogue, Plus. Les espaces secondaires sont regroupés dans Plus avec recherche; aucun doublon dans le menu.

## Fonctionnalités à préserver depuis NEXO CLIENT
- Authentification, profils, coordonnées et paramètres.
- Catalogue prestations, produits et matériel, prix et disponibilités.
- Panier, quantités, description des besoins et création de commandes.
- Fichiers joints, photos, PDF et notes vocales.
- Messagerie de commande avec réponses, fichiers, audio, horodatage et historique.
- Suivi de commande, statuts, demandes d'annulation et décisions.
- Paiement, preuve, vérification, confirmation et reçu.
- Livraison numérique, retrait et livraison physique avec frais, villes et points de retrait.
- CV : création, édition, modèles, sauvegarde automatique/manuelle, versions et livrables.
- Outils PDF/documents, bibliothèque personnelle et demandes de révision.
- Abonnements Freemium, quotas, services couverts, consommation/restauration des quotas et tarifs.
- Notifications, actualités, avis, parrainage et fidélité.
- Réclamations et suivi de résolution.
- Vitrine, contenus, contact WhatsApp et paramètres visuels.

## Règles métier à ne jamais casser
- Tarification et quotas calculés côté serveur; l'interface ne décide pas seule du prix final.
- Les services couverts et quotas suivent les règles Supabase existantes.
- Les frais de livraison restent dus même si une prestation est couverte.
- Une commande payante n'est livrable qu'après confirmation du paiement.
- Une commande à 0 FCFA finalisée peut être livrée sans paiement.
- Une annulation d'une commande non payée restaure le quota selon les fonctions serveur existantes; une commande payée ne restaure pas automatiquement le quota.
- Aucune activation automatique d'abonnement sans validation du paiement.
- Les validations à deux personnes sur retraits/dépenses importantes sont conservées.
- Les droits RLS, RPC sécurisées, journal d'audit et séparation des rôles restent en place.
- Aucune suppression de données ou de migration existante pour refaire l'interface.

## Expérience d'utilisation
- Interface mobile-first, utilisable sur Android et ordinateur.
- Une action principale claire par écran; formulaires courts, libellés concrets.
- Messagerie de type discussion : fil vertical défilable, zone de saisie fixe, pièces jointes visibles et ouvrables, retour à la liste.
- Pas de longs textes explicatifs, slogans, onglets redondants, promotions imposées ou panneaux décoratifs.
- Les détails avancés restent accessibles sans encombrer les écrans principaux.
- États vides, erreurs et confirmations courts et compréhensibles.

## Étapes de réalisation
1. Inventorier les écrans, actions, RPC, tables, politiques RLS et fonctions Edge utilisés par CLIENT et l'ancienne GESTION.
2. Définir les contrats de données et les permissions par rôle.
3. Construire GESTION V2 dans un répertoire/projet isolé et sur une branche dédiée.
4. Tester chaque parcours avec comptes de test : client, administrateur, collaborateur et partenaires/agences si activés.
5. Vérifier mobile, ordinateur, pièces jointes, notifications, paiements, quotas, reçus et livraisons.
6. Déployer en prévisualisation, faire valider, puis remplacer l'URL de production après accord.
7. Garder l'ancienne version en retour arrière pendant la validation.

## Hors périmètre de la première livraison
- Réécrire le backend Supabase sans nécessité démontrée.
- Changer les règles tarifaires, paiement, abonnement ou annulation.
- Supprimer les modules métiers existants avant de confirmer leur usage.
