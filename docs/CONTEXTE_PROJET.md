# Contexte du projet — FOCOM UES ILIAD 3

Dernière vérification GitHub : 18 décembre 2026.

## Identification
- Dépôt : https://github.com/linux92fr/focomuesiliad-3
- Branche par défaut : main.
- Branche documentaire initiale : docs/continuite-projet.
- Dépôt public, non archivé.
- Référence fonctionnelle : https://github.com/linux92fr/focom-ues-iliad2
- Nouveau front v3 destiné à réorganiser l'expérience et les parcours sans casser le site source.
- Domaine cible historique : https://focomues-iliad.fr ; domaine de production v3 à confirmer.

## Intention produit confirmée par README
Nouvelle expérience numérique FO COM UES ILIAD, plus claire, rapide et adaptée au mobile, avec actualités, permanences, demandes suivies, services salariés/adhérents et console de gestion à terme.

Direction visuelle : inspiration de la lisibilité de Linear, avec identité FO COM propre :
- rouge FO #dc2626 / rouge profond #991b1b pour appels à l'action et alertes ;
- bleu-vert #0d9488 / #0f766e pour accompagnement et services ;
- fonds clairs, structure bleu nuit, typographie sans empattement ;
- navigation latérale compacte sur desktop et navigation mobile dédiée ;
- contenus de démonstration distingués des données réelles.

## Architecture technique observée
Vérifiée dans package.json, .nvmrc et la structure GitHub :
- React ^19.3.0
- TypeScript ^6.0.3
- Vite ^8.3.7
- Tailwind CSS ^4.3.3
- Radix UI et composants shadcn
- React Router DOM ^7.18.7
- TanStack Query ^5.104.1
- Supabase JS ^2.117.3
- Recharts, Tiptap, ExcelJS, pdfjs-dist, Zod
- Node >=22 <23 ; .nvmrc contient 22.
- Scripts : dev, build, build:dev, lint, preview, commit:auto.

Le README décrit le projet en phase de cadrage/amorcage et indique explicitement : aucun déploiement n'est configuré.

## Supabase partagé — point critique
Le README et AUDIT_DONNEES_SUPABASE.md confirment l'intention d'utiliser le même projet Supabase que le site source :
- Référence projet : qinekdmyycyujsrcsfbe
- URL publique : https://qinekdmyycyujsrcsfbe.supabase.co
- Variables frontend : VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY.

La base est partagée avec l'application existante. Toute modification de schéma, données, Storage, RLS ou fonctions Edge doit être considérée comme susceptible d'impacter les deux sites. La documentation ne confirme pas l'état courant de la base distante.

## Pages et expérience v3
- Aperçu responsive initial isolé sur /nouvel-espace-preview.
- Le README précise que cet aperçu utilise des contenus fictifs, sans connexion aux données de production.
- src/components/v3/FocomWorkspacePreview.tsx et son CSS sont présents.
- L'inventaire fonctionnel détaille les domaines public, adhérent et administration à reprendre progressivement. Ne pas présumer que toutes les fonctionnalités du site source sont déjà intégrées à la v3.

## Documents fonctionnels existants
- docs/INVENTAIRE_FONCTIONNEL.md : modules et axes d'amélioration.
- docs/PLAN_DE_REPRISE.md : cadrage, audit des données, fondation produit, tranche verticale, modules et lancement.
- docs/ARCHITECTURE_FONCTIONNELLE.md : sitemap cible et parcours.
- docs/AUDIT_DONNEES_SUPABASE.md : audit statique du schéma, migrations, fonctions et risques.
- docs/IDENTITE_VISUELLE.md : direction de marque.
- AUDIT_EVOLUTION_SITE.md : audit de départ ; certaines parties sont anciennes ou contradictoires, lire avec les documents v3 et vérifier les faits.

## État GitHub et produit au 18 décembre 2026
- Branche par défaut : `main`.
- Dernier commit de fusion vérifié : `6e888f3933ba94de28ee5d06f1750af7f1059c5d` (PR #38).
- PR #34 à #38 sont fusionnées.
- PR #38 : actualités réellement publiées et aperçu des trois prochains événements publics sur l'accueil, avec états de chargement/erreur/vide.
- La prévisualisation de branche Sevalla/Kinsta a été signalée comme déployée par le bot Sevalla ; cela ne confirme pas à lui seul le déploiement de `main`.
- Les suggestions Gitar de PR #38 restent à évaluer dans une PR corrective distincte : état d'erreur des actualités, clé React basée sur l'ID, filtrage temporel des événements (y compris les événements terminés le jour même), date des événements toute la journée, et nettoyage des états de chargement en cas de promesse rejetée.
- Aucun changement Supabase n'a été effectué dans la PR #38.
- Correctif ciblé en préparation sur `fix/home-query-error-handling` : erreurs de chargement des actualités distinguées d'une liste vide, clés React basées sur `article.id`, et finalisation des états de chargement même si les requêtes articles/événements rejettent. Les remarques temporelles sur les événements restent en attente de vérification du contrat réel.

Recharger GitHub et vérifier les environnements avant toute nouvelle intervention : cet état est un instantané au 18 décembre 2026.

## Limites de l'audit
L'audit repose sur les fichiers du dépôt. Il ne confirme pas l'état du PC, le schéma Supabase distant, les variables d'hébergement, la configuration réelle RLS, un déploiement v3, ni la validation utilisateur des parcours.


## Correctif ciblé accueil — branche `fix/home-query-error-handling`
- Les remarques Gitar 1, 2 et 5 sont traitées dans une branche dédiée : état d'erreur distinct pour les actualités, clé React stable `article.id`, `catch` et `finally` sur les requêtes articles et événements.
- Les remarques 3 et 4 (événements déjà commencés/terminés et dates `all_day`) ne sont pas modifiées : les types Supabase générés du dépôt décrivent `events` avec `event_date` et `event_type`, alors que `Home.tsx` interroge `start_date`, `end_date`, `all_day` et `is_public`. Ce décalage ne permet pas de déduire de façon fiable les types SQL ni la sémantique temporelle. Vérifier les migrations et le schéma réel avant de changer le filtre ou le formatage.
- Aucun accès en écriture à Supabase et aucune modification de schéma/données.


## Vérification du contrat réel de `public.events` et correctif temporel — 18 décembre 2026
- Lecture seule du schéma distant Supabase `qinekdmyycyujsrcsfbe` : `start_date` et `end_date` sont des `timestamp with time zone`, `all_day` et `is_public` des booléens ; les autres colonnes fonctionnelles attendues par l'accueil et l'agenda existent.
- Le décalage précédemment signalé avec `event_date`/`event_type` provenait de la confusion avec une autre table ; il ne décrit pas `public.events`.
- Branche `fix/event-date-range-and-timezone` : `Home.tsx` inclut les événements en cours, exclut les événements terminés et formate les événements toute la journée en heure de Paris ; `Agenda.tsx` charge les événements chevauchant le mois et les affiche pour chaque jour couvert, avec bornes calendaires Europe/Paris.
- La convention retenue pour un événement sans `end_date` est celle d'un événement ponctuel à `start_date`. Pour `all_day`, les dates de début et de fin sont traitées comme des jours calendaires inclusifs.
- Aucun accès aux lignes de données, aucune modification Supabase, aucune migration, aucune écriture et aucun déploiement. Build/CI et revue de la PR : à vérifier.


## Correctif de revue des fuseaux du calendrier — PR #42 en préparation
- Branche dédiée : `fix/event-calendar-timezone-review`, créée depuis le HEAD de `main` après fusion de la PR #41 (`0863895c2a5469c19f96130e3cb950ae38b09f0b`).
- `src/pages/Home.tsx` : toutes les dates d'événements passent désormais par `formatEventDate(event)`, y compris les événements `all_day`, afin d'appliquer le formatage Europe/Paris et d'afficher les plages de jours inclusives.
- `src/pages/Agenda.tsx` : la date de chaque cellule est dérivée des composants année/mois/jour locaux de la grille ; les bornes minuit Paris sont calculées à partir de ces composants, sans réinterpréter l'instant minuit local comme une date Paris.
- Correctif limité à l'affichage/calcul des dates côté frontend. Aucun changement Supabase, aucune migration, aucune lecture/écriture de lignes, aucun déploiement.
- Build, CI et validation navigateur multi-fuseaux : à vérifier sur la PR.


## État vérifié sur GitHub — 19 décembre 2026 (après PR #50)
- HEAD de `main` : `97e66e9342d466522e4a5c562769c195f9b9deee`.
- Les PR #34 à #50 sont fusionnées. La PR #50 corrige les tests Deno de `chat-juridique` en utilisant un helper local `assertEqual`, sans dépendance Node ; Deno, Frontend CI, CodeQL et ExcelJS dependency security sont tous réussis sur le HEAD de la PR.
- Les sections historiques datées du 18 décembre ci-dessus ne décrivent plus l'état courant ; les correctifs accueil, calendrier et navigation ont été intégrés dans les PR ultérieures (#40 à #46).
- La PR #47 ne fait qu'ajouter des propositions et un plan de revue : aucune politique Storage n'a été appliquée et aucun CORS d'Edge Function n'a été modifié/redéployé.
- La validation fonctionnelle avec de vraies données, les tests RBAC et la préproduction restent à faire. Une CI verte ne prouve pas le comportement runtime.
- Supabase partagé, Edge Functions, secrets, hébergement, DNS et déploiement restent inchangés par les interventions documentaires et la PR #50.

## Alignement du dépôt PV historique — 19 décembre 2026
- La décision métier confirmée est : gestion du dépôt PV réservée à `admin`, `representant`, `gestionnaire_documents` ; lecture aux utilisateurs authentifiés selon le contrat Storage proposé.
- Audit du dépôt historique : le garde de `AdminPVDepot` vérifiait seulement l'authentification. Le contexte conservait un rôle d'affichage `admin`/`editor` sans exposer le rôle Supabase exact.
- PR #332 ouverte en brouillon dans le dépôt historique pour exposer le rôle Supabase exact au garde, restreindre le lien de navigation et protéger l'accès direct à la page : https://github.com/linux92fr/focom-ues-iliad2/pull/332.
- Ce correctif frontend n'est pas une frontière de sécurité serveur et ne remplace pas les politiques Storage. Il n'a pas été fusionné ; aucun changement Supabase ni déploiement.
