# Historique de continuité — FOCOM UES ILIAD 3

## 17 décembre 2026 — Initialisation
- Identification du bon dépôt : linux92fr/focomuesiliad-3.
- Vérification de la branche par défaut main.
- Lecture README, package.json, .nvmrc et .env.example.
- Lecture des documents fonctionnels : inventaire, plan de reprise, architecture, audit Supabase et identité visuelle.
- Vérification des branches, commits et PR récentes.
- Confirmation documentaire du projet Supabase partagé qinekdmyycyujsrcsfbe.
- README indique qu'aucun déploiement v3 n'est configuré.
- Création de la branche docs/continuite-projet depuis main.
- Création des documents de continuité initiaux.
- Aucun code applicatif, migration SQL, secret, configuration Supabase distante ou déploiement modifié.

## 18 décembre 2026 — Accueil dynamique en lecture seule (PR en préparation)
- Branche : `feat/home-live-news-events`, créée depuis `main` au commit `e50f0feb29ff9c4e66443c514d39637c9fc2a1ca`.
- Fichier applicatif : `src/pages/Home.tsx`.
- Les actualités de repli statiques ont été supprimées ; l'accueil affiche désormais uniquement les articles réellement publiés, avec états de chargement et absence d'actualité.
- Ajout d'un aperçu des trois prochains événements publics à venir, lu depuis `events`, avec états chargement, erreur et absence d'événement.
- Newsletter et ses écritures, campagnes, bandeaux, popups, liens et parcours existants conservés hors périmètre.
- Aucun changement Supabase, aucune écriture de données, aucun déploiement.
- CI/build et revue de la PR : à vérifier.

## 18 décembre 2026 — Fusion de la dynamisation de l'accueil (PR #38)
- PR #38 fusionnée le 18 décembre 2026 à 08:46:08 UTC.
- Branche : `feat/home-live-news-events`.
- Merge commit : `6e888f3933ba94de28ee5d06f1750af7f1059c5d`.
- `src/pages/Home.tsx` : suppression des actualités statiques de repli ; affichage des seuls articles publiés ; ajout d'un aperçu des trois prochains événements publics, avec états chargement/erreur/vide.
- Newsletter, campagnes, bandeaux, popups, liens et parcours existants conservés.
- Aucun changement Supabase, aucune nouvelle écriture, aucun déploiement manuel.
- Le bot Sevalla a confirmé la prévisualisation de branche déployée avant la fusion ; le déploiement de `main` après fusion reste à vérifier.
- Les cinq suggestions Gitar sont non bloquantes et restent à évaluer dans une branche corrective séparée : erreur de chargement des articles, clé React des articles, filtre des événements déjà terminés, format de date des événements toute la journée, gestion des promesses rejetées.
- La consultation des workflows du SHA de fusion n'a pas renvoyé de runs ; CI de fusion non confirmée par cette vérification.

## Format des prochaines entrées
Date, objectif, décisions, fichiers, commit/PR, tests et résultats, état de migration/déploiement (uniquement si exécuté), éléments à vérifier et risques.


## 17 décembre 2026 — Correctif de libellés de l'aperçu (PR en préparation)
- Branche : `fix/preview-live-content-labels`, créée depuis le commit `350c1554e111f5d81f2b37044c43093595cccbed`.
- Objectif : ne plus présenter des actualités fictives comme réelles lorsque la requête publique réussit sans résultat ; clarifier le pied de page et les libellés des événements sans lieu défini.
- Fichiers : `src/pages/StandalonePreview.tsx`, `src/pages/standalone-preview.css`, documentation de continuité.
- Aucun changement Supabase, aucune écriture de données, aucun déploiement.
- Tests automatisés : à exécuter par la CI de la PR ; vérification visuelle complémentaire à faire après publication de la branche sur la prévisualisation.


## 17 décembre 2026 — Normalisation des libellés d'événements publics
- Branche : `fix/preview-event-type-labels`, basée sur le commit fusionné de la PR #32 (`ec7df2907541bf94957e3b4e368f8e217acdee38`).
- Constat : un événement réel affichait encore « A définir » et le type `event_type` n'était pas toujours exactement égal à `cse` ou `cssct`.
- Correctif : normaliser les accents et la casse, reconnaître CSE/CSSCT à partir du type et du titre, et remplacer les lieux génériques « à définir » par un libellé de réunion lisible.
- Fichier applicatif : `src/pages/StandalonePreview.tsx`.
- Vérifications : revue statique effectuée ; CI et contrôle visuel après PR à confirmer.
- Aucun accès en écriture à Supabase, aucune modification de données, de droits, de déploiement ou de configuration d'hébergement.


## 17 décembre 2026 — Refonte du parcours des permanences (en cours)
- Branche dédiée : `feat/rebuild-permanences-workflow`, basée sur `main`.
- Décision produit : conserver les types individuelle et collective ; utiliser les créneaux publiés comme source des dates proposées ; garder le formulaire public et le suivi séparé dans `permanence_demandes`.
- `src/pages/admin/AdminPermanences.tsx` : réécriture de la gestion des créneaux en utilisant les colonnes réellement présentes (`places_total`, `delegue_nom`, `lieu`, `visio_lien`, `type`, `published`, `statut`), sans champs absents.
- `src/pages/Permanences.tsx` : chargement des créneaux publiés à venir ; le salarié choisit un créneau et transmet toujours une demande dans `permanence_demandes`. Aucune écriture dans `permanence_rdv`.
- `src/pages/StandalonePreview.tsx` : libellés lisibles pour les types de permanence.
- Aucun changement de schéma, RLS, droits ou données Supabase ; aucune donnée personnelle consultée ni modifiée.
- Tests build/lint, revue de la PR et contrôle navigateur : à faire.
- Point à vérifier : la colonne `type` est textuelle sans CHECK confirmé ; le code conserve les valeurs fonctionnelles `individuelle` et `collective` convenues.

- Revue complémentaire : correction du typage TypeScript de la table `permanence_demandes` (non déclarée dans les types générés, cast limité à cette insertion) et calcul des dates minimales en date locale plutôt qu'en UTC.
- Limite fonctionnelle confirmée : le schéma actuel de `permanence_demandes` ne contient ni `permanence_id` ni heure ; seule `date_souhaitee` est persistée. Si plusieurs créneaux existent le même jour, l'écran de suivi ne permet donc pas d'identifier le créneau exact. Aucun changement de schéma n'est inclus.
- CI GitHub sur le commit initial de la PR : les 4 workflows remontés (Frontend CI, CodeQL, ExcelJS dependency security, Deno) sont terminés avec succès. Après les corrections complémentaires, la CI doit être relancée/vérifiée sur le nouveau HEAD.


## 17 décembre 2026 — Masquage du formulaire sans créneau publié
- Correctif sur la branche `fix/hide-permanence-form-without-slots`, à partir de `main` après intégration de la refonte des permanences.
- `src/pages/Permanences.tsx` : le formulaire n'est rendu que lorsque le chargement est terminé, sans erreur et qu'au moins un créneau publié est disponible.
- Pendant le chargement, un état de chargement est affiché ; en cas d'erreur, le formulaire reste indisponible avec le numéro de téléphone ; sans créneau, seuls le message d'indisponibilité et le téléphone sont affichés.
- Le formulaire et la confirmation de demande restent inchangés lorsqu'un créneau est disponible. Le bloc confidentialité et le calendrier de l'Avent sont conservés.
- Aucun changement Supabase, aucune écriture de données, aucun déploiement. Contrôles build/CI et vérification navigateur à confirmer sur la PR.


## 17 décembre 2026 — Correctif du défilement des pages publiques (en cours)
- Branche dédiée : `fix/public-layout-vertical-scroll`, créée depuis `main`.
- Constat confirmé par lecture du code et retour utilisateur : le shell `PublicLayout` utilise `h-screen max-h-screen overflow-hidden`, mais les routes publiques classiques rendaient directement `Outlet` sans conteneur scrollable ; le bas de page, dont le calendrier de l'Avent, devient inaccessible.
- Correctif proposé dans `src/components/PublicLayout.tsx` : placer l'`Outlet` classique dans un élément `main#main-scroll-area` avec `min-h-0 flex-1 overflow-y-auto overscroll-y-contain`. La variante `FocomWorkspacePreview` reste inchangée.
- Aucun changement dans `Permanences.tsx`, aucune modification Supabase, aucune écriture de données et aucun déploiement.
- Build, lint, CI et test navigateur sur desktop/mobile : à confirmer.


## 18 décembre 2026 — Validation de la refonte des permanences et du défilement public
- Vérification GitHub : branche `main` sur `ea0fb134c615c24cc9efa543d9db07ed5a676872`.
- PR #34 fusionnée : refonte de l'administration des créneaux et du parcours public des permanences. Le formulaire continue d'enregistrer les demandes dans `permanence_demandes` ; aucune écriture dans `permanence_rdv`.
- PR #35 fusionnée : formulaire masqué pendant le chargement, en cas d'erreur et lorsqu'aucun créneau publié n'est disponible ; message d'état et contact téléphonique conservés.
- PR #36 fusionnée : `src/components/PublicLayout.tsx` enveloppe le contenu des routes publiques classiques dans `main#main-scroll-area` avec `min-h-0 flex-1 overflow-y-auto overscroll-y-contain`. La variante `FocomWorkspacePreview` reste inchangée.
- Validation fonctionnelle : l'utilisateur a testé la page Permanences sur l'URL de production et confirmé que le défilement jusqu'au calendrier de l'Avent fonctionne.
- Déploiement de `main` signalé comme effectué avant ce test utilisateur.
- Aucun changement de schéma, RLS, droits ou données Supabase dans ces interventions.
- Point de revue non appliqué : Gitar a signalé un risque potentiel d'ordre des états (`sent`, erreur de refetch) dans `Permanences.tsx`. À traiter uniquement sur demande, dans une nouvelle branche/PR.
- Prochaine priorité proposée : état des lieux du shell public et préparation d'une tranche d'accueil dynamique en lecture seule (actualités publiées et événements).

## 18 décembre 2026 — Correctif ciblé de l'accueil (PR à préparer)
- Branche dédiée : `fix/home-query-error-handling`, créée depuis `main` après vérification que la PR #39 est fusionnée et qu'aucune PR ouverte n'était remontée.
- `src/pages/Home.tsx` : ajout d'un état d'erreur explicite pour les actualités ; clé React des actualités basée sur `article.id` ; gestion des rejets réseau et finalisation systématique du chargement pour les requêtes articles et événements.
- Les remarques temporelles sur les événements ne sont pas modifiées : les types générés `events` ne correspondent pas aux champs interrogés par l'accueil (`event_date`/`event_type` dans les types, contre `start_date`/`end_date`/`all_day`/`is_public` dans la requête). Le contrat réel doit être vérifié avant tout ajustement.
- Aucun changement Supabase, aucune migration, aucune écriture de données, aucun déploiement.
- Commit applicatif : `8d21be7113c4eb959318cd9eadefe79166f5d8cc`. Build, lint et CI : à vérifier.


## 18 décembre 2026 — Correction des périodes d'événements
- Branche dédiée : `fix/event-date-range-and-timezone`, créée depuis `main` après vérification de l'absence de PR ouverte.
- Schéma distant `public.events` consulté en lecture seule : `start_date`/`end_date` en `timestamptz`, `all_day`/`is_public` en booléens, RLS activé. Aucun contenu de ligne n'a été consulté.
- `src/pages/Home.tsx` : filtre des événements ponctuels à venir et multi-jours encore en cours ; prise en compte des événements toute la journée sur leur date locale Europe/Paris ; affichage sans heure pour les événements toute la journée et avec plage horaire pour les événements datés.
- `src/pages/Agenda.tsx` : sélection des événements dont la période chevauche le mois affiché ; rattachement d'un événement à chaque journée couverte ; calcul des bornes calendaires en Europe/Paris.
- Règles : sans `end_date`, événement ponctuel ; pour `all_day`, date de fin inclusive.
- Documentation mise à jour dans CONTEXTE_PROJET, PROCHAINES_ETAPES et AUDIT_DONNEES_SUPABASE.
- Aucun changement Supabase, aucune migration, aucune écriture de données, aucun déploiement. Build/CI/revue : à vérifier.


## 18 décembre 2026 — Correctif des deux remarques de revue calendrier (PR #42 en préparation)
- Branche dédiée : `fix/event-calendar-timezone-review`, créée depuis le HEAD de `main` après fusion de la PR #41 (`0863895c2a5469c19f96130e3cb950ae38b09f0b`).
- `src/pages/Home.tsx` : suppression de la branche JSX qui formatte les événements `all_day` séparément ; tous les événements utilisent désormais `formatEventDate(event)`.
- `src/pages/Agenda.tsx` : `parisDateKey` prend la date calendaire locale de la cellule ; `parisStartOfDay` construit minuit Paris depuis les composants locaux Y/M/D, sans convertir d'abord minuit local en jour Paris.
- Documentation de continuité mise à jour.
- Aucun changement Supabase, aucune migration, aucune écriture de données, aucun déploiement.
- Build, CI et test navigateur dans plusieurs fuseaux horaires : à vérifier.


## 18 décembre 2026 — Première tranche de navigation publique unifiée (en préparation)
- Branche dédiée : `feat/unified-public-navigation`, basée sur le HEAD de `main` vérifié avant intervention.
- Création de `src/config/publicNavigation.ts` comme source commune des rubriques, liens, icônes et règles de visibilité (authentification / administration).
- `src/components/Sidebar.tsx` et le menu mobile de `src/components/PageHeader.tsx` consomment désormais cette configuration ; les liens protégés par visibilité sont cohérents entre desktop et mobile.
- `src/components/PublicLayout.tsx` intègre la sidebar desktop et le header global ; le contenu public conserve son conteneur scrollable `main#main-scroll-area`.
- La branche `?preview=maquette` conserve son rendu `FocomWorkspacePreview` isolé. `TopBar.tsx` reste inchangé faute d'usage confirmé.
- Aucune route, règle d'accès serveur, logique d'authentification, donnée ou configuration Supabase n'a été modifiée. Aucun déploiement.
- Build, lint, contrôle responsive et CI : à vérifier avant PR.
