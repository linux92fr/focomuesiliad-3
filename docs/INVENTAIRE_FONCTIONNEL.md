# Inventaire fonctionnel — focom-ues-iliad3

Cet inventaire est établi à partir de la structure et des routes du dépôt source. Il sert de base à la reprise ; chaque fonctionnalité devra être vérifiée dans son usage réel et ses droits d’accès avant bascule.

## Expérience publique

- Accueil éditorial dynamique, actualités et détails d’articles
- Publications et documents utiles
- Présentation du syndicat, représentants, bilan de mandat
- Droits, FAQ, contact, accord GEPP
- Agenda et événements
- Adhésion, dons et confirmation de don
- Newsletter et désinscription
- Campagnes NAO, résultats d’élections et participation
- Simulateurs mobilité et prime variable
- Assistant IA et assistant juridique
- Recherche documentaire et recherche dans PV
- Pages légales, RGPD et suppression des données

## Espace salarié / adhérent

- Authentification, profil, paramètres et réinitialisation du mot de passe
- Réclamations : création et suivi
- Demande et gestion de permanences
- Documents personnels et espace documents
- Notifications et préférences de contact
- Sondages, votes et sondages CSE
- Portail de formation
- Modules saisonniers/événementiels (Avent)
- Dépôt et recherche de procès-verbaux

## Administration

- Tableau de bord
- Actualités et articles : création, édition, publication
- Documents et dépôt de PV
- Gestion des adhérents, rôles, autorisations et codes d’accès
- Messages, réclamations et demandes de permanences
- Agenda, sondages, newsletter
- Contenus d’accueil, droits, FAQ, campagnes, bilan de mandat
- Paramètres et administration de modules événementiels
- Outils IA et assistant de développement

## Capacités techniques / services

- Supabase Auth, Postgres, Storage, Edge Functions et politiques RLS
- Envoi d’emails transactionnels et newsletter
- Intégrations OnlyOffice, K-Drive, WhatsApp, Play Store
- Proxys/services pour Légifrance, Judilibre et recherche juridique
- Formulaires Excel, génération PDF et dépôt de fichiers
- Analytique de tableaux de bord et activité à fiabiliser en données réelles

## Axes d’amélioration à instruire

1. Une recherche globale unique pour actualités, documents, droits et PV, avec filtres pertinents.
2. Un accueil qui priorise tâches en cours, contenus importants et prochains rendez-vous selon le rôle.
3. Des composants d’état communs : brouillon, publié, à traiter, en cours, terminé, indisponible.
4. Un tableau de bord admin alimenté par des requêtes vérifiées, avec fraîcheur des données visible.
5. Une meilleure séparation des espaces public, adhérent et administration, sans dupliquer les contenus.
6. Une stratégie d’accessibilité, de performance mobile et de gestion des erreurs intégrée aux composants.
7. Des parcours plus courts et formulaires progressifs, avec sauvegarde de brouillon quand le contexte le permet.
8. Un journal d’activité exploitable, uniquement après validation du modèle de données et de ses permissions.

## Éléments à vérifier avant développement

- Schéma effectif de la base et couverture des types générés
- RLS table par table, Storage et Edge Functions
- Rôles réellement utilisés et matrice des permissions
- Chiffres actuellement codés en dur ou données de démonstration
- Services externes, clés, domaines et responsabilités de chaque site
- Statut des contenus liés aux élections/NAO 2026 avant réutilisation
- Modèles de données des représentants, événements, articles, documents et activité
