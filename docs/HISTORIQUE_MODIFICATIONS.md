# Historique de continuité — FOCOM UES ILIAD 3

## 19 décembre 2026 — Harmonisation visuelle lots A/B/C, téléphone unique et nettoyage
- Objectif : aligner l'ensemble des pages publiques prioritaires sur l'identité visuelle de `/nouvel-espace-preview` (`#14243b → #1d334c → #0d615f`, `rounded-[18px]`, cartes `rounded-[13px] border-[#e9edf2]`, sourcil `#80d5ce`), centraliser le numéro de téléphone FO COM confirmé par l'utilisateur (`01 23 45 67 89`), renforcer la résilience hors ligne (`isSupabaseConfigured`) et supprimer les fichiers `.patch` obsolètes.
- Centralisation contact : création de `src/lib/contact.ts` (`FOCOM_PHONE_DISPLAY = "01 23 45 67 89"`, `FOCOM_PHONE_HREF = "tel:+33123456789"`, `FOCOM_EMAIL = "contact@focomues-iliad.fr"`). Remplacement des anciens numéros `01 87 15 43 11` et `01 84 16 67 54` dans `src/pages/Permanences.tsx`, `src/pages/Contact.tsx`, `src/pages/FAQ.tsx`, `src/pages/VosDroits.tsx`, `src/pages/LeSyndicat.tsx`, `src/pages/MentionsLegales.tsx`, `src/pages/RGPD.tsx`, `src/pages/admin/AdminParametres.tsx`, `src/lib/siteContent.ts` et `src/components/CampaignPopup.tsx`. Les numéros tiers (ex. UD75 dans `FormationPortal.tsx`) et exemples de saisie sont conservés.
- Composant partagé : refonte de `src/components/PortalPageHero.tsx` (dégradé bleu nuit → sarcelle, anneaux géométriques discrets, typographie `text-balance`).
- Lot A (Phase 5) : harmonisation de `src/pages/Permanences.tsx` (sans `as any`, labels explicites, garde `isSupabaseConfigured`, états hors ligne/chargement/erreur/vide) et `src/pages/Agenda.tsx` (garde `isSupabaseConfigured`, cartes `rounded-[13px] border-[#e9edf2]`, conservation de la logique `Europe/Paris` et des blocs `IndiceAvent`).
- Lot B (Phase 6) : harmonisation de `src/pages/DocumentsUtiles.tsx` (téléchargement sûr via `<a>` au lieu de `window.open`, garde `isSupabaseConfigured`, réinitialisation des filtres, conservation d'`IndiceAvent`) et `src/pages/EspaceDocuments.tsx` (gardes `isSupabaseConfigured`, ouverture sécurisée par lien, cartes harmonisées).
- Lot C (héros institutionnels et éditoriaux) : harmonisation de `src/pages/Contact.tsx` (garde `isSupabaseConfigured` à l'envoi), `src/pages/FAQ.tsx`, `src/pages/VosDroits.tsx`, `src/pages/LeSyndicat.tsx`, `src/pages/BilanMandat.tsx`, `src/pages/Adhesion.tsx`, `src/pages/Actualites.tsx`, `src/pages/Publications.tsx` et des cartes latérales sombres de `src/pages/MentionsLegales.tsx` et `src/pages/RGPD.tsx`.
- Lot D (pages secondaires et outils) : harmonisation de `src/pages/ActualiteDetail.tsx`, `src/pages/PublicationDetail.tsx`, `src/pages/Newsletter.tsx`, `src/pages/Elections.tsx`, `src/pages/nao2026/index.tsx`, `src/pages/SondageCse.tsx`, `src/pages/DeclarerEp.tsx` et du bouton d'édition de `src/pages/EspaceDocuments.tsx` (dégradé `#14243b → #1d334c → #0d615f`, `rounded-[18px]`/`rounded-[13px]`, bordures `#e9edf2`, actions sarcelle `#0e756f`).
- Lot E (administration, Phase 7) : harmonisation de `src/components/admin/AdminLayout.tsx` (barre latérale `#14243b`, bandeau supérieur dégradé navy → sarcelle, garde `isSupabaseConfigured`), `src/pages/admin/AdminLogin.tsx`, `src/pages/admin/AdminDocuments.tsx` (téléchargement/kDrive sûrs via `<a>` au lieu de `window.open`), `src/pages/admin/AdminDashboard.tsx`, `src/pages/admin/AdminPermanences.tsx`, `src/pages/admin/AdminPermanenceDemandes.tsx`, ainsi que des gardes hors ligne `isSupabaseConfigured` ajoutés dans `AdminParametres`, `AdminAgenda`, `AdminMessages`, `AdminAdherents` et `AdminReclamations`.
- Outils spécialisés (Phase 8) : alignement du bandeau CTA simulateur de `src/pages/AccordGEPP.tsx` sur le sarcelle unifié (`#0e756f → #104d58`). Les autres outils (`SimulateurMobilite`, `SimulateurPrimeVariable`, `AssistantJuridique`, `Judilibre`, `Legifrance`, `Sondages`, `Don`) utilisaient déjà `PortalPageHero`.
- Préparation audit & recette (Phase 9) : création de `docs/CHECKLIST_RECETTE_ET_SECURITE.md` recensant les faits confirmés, la dette restante (`window.confirm`/`window.open` admin, gardes hors ligne secondaires, limite schéma `permanence_demandes`) et les scénarios de test avant toute bascule.
- Fiabilisation admin (lot complémentaire) : création de `src/components/ConfirmDialog.tsx` (enveloppe `AlertDialog` réutilisable compatible iframe) ; remplacement des `window.confirm`/`confirm` par `ConfirmDialog` dans `AdminPermanences`, `AdminAgenda`, `AdminMessages`, `AdminDocuments`, `AdminHomeEdit`, `AdminFAQ`, `AdminDroits` et `AdminBilan` ; remplacement des `window.open` dans `AdminReclamations` (lien `<a>` sécurisé) et `AdminHomeEdit` (`<Link target="_blank" rel="noopener noreferrer">`) ; ajout du garde hors ligne `isSupabaseConfigured` dans `AdminHomeEdit`.
- Fiabilisation finale (`window.confirm` / `window.open` = 0 dans `src/`) : remplacement par `ConfirmDialog` dans `AdminAdherents`, `AdminSondages`, `AdminCampaigns`, `AdminAccessCodes`, `AdminAutorisations`, `AdminNewsletter`, `AdminPVDepot`, `ArticlesManager`, `NewsManager`, `EventsManager`, `EditArticle` et `Avent` ; remplacement de `window.open` par des liens sécurisés dans `ArticlesManager`, `PDFSearch` et `src/lib/whatsapp.ts`, et par une iframe d'impression cachée dans `CarteAdherent` (palette alignée `#14243b → #0d615f`) ; ajout des gardes `isSupabaseConfigured` sur ces modules.
- Audit statique Phase 9 (lecture seule) : gardes hors ligne `isSupabaseConfigured` complétés sur `AdminAI`, `AssistantIAPage`, `AdminAvent` et `AdminSmartUsers` ; bandeaux explicites de mode démonstration local ajoutés sur `AdminFAQ`, `AdminDroits` et `AdminBilan` ; dernières occurrences minuscules de `#13233a` remplacées par `#14243b` (`src/components/PDFSearch/index.tsx`, `src/index.css`) ; vérification que tous les `dangerouslySetInnerHTML` sur du contenu HTML passent par `DOMPurify.sanitize(...)`.
- Exécution Phase 9 (durcissement sécurité code local) : `bun audit` (591 paquets, 0 vulnérabilité) ; validation `safeLinkUrl`/`safeImageUrl` + `rel="noopener noreferrer"` ajoutée dans `Profile.tsx` (`visio_lien`), `FlashBanner.tsx`, `AdminCampaigns.tsx` (validation à la sauvegarde et à l'affichage), `AdminAI.tsx` et `StudioGitHubAssistant.tsx` ; gardes `isSupabaseConfigured` ajoutés sur `CampaignPopup.tsx` et `StudioGitHubAssistant.tsx` ; lecture seule de `services/onlyoffice-api/src/server.js`, `send-welcome-email` et `notify-formation-request` consignée dans `docs/CHECKLIST_RECETTE_ET_SECURITE.md`. Points externes signalés sans modification de la base partagée : CORS `*` sur plusieurs Edge Functions, restriction HTTP de `VITE_FRONTEND_FORGE_API_KEY`, et audit RLS/Storage/RBAC en préproduction réelle.
- Protocole de vérification hors bac à sable (Phase 9) : création de `docs/AUDIT_HORS_SANDBOX_PHASE9.md` (requêtes SQL en lecture seule RLS/Storage/RBAC, test `curl` CORS sur les 14 Edge Functions encore en `*` vs les 8 déjà restreintes, et procédure pour `VITE_FRONTEND_FORGE_API_KEY`). Deux constats statiques majeurs relevés sans toucher à Supabase : la migration `20261127140000_pv_documents_storage_update.sql` ouvre `UPDATE` sur le bucket `pv-documents` à tout utilisateur authentifié sans contrôle de rôle (à vérifier en priorité en lecture seule sur `qinekdmyycyujsrcsfbe`), et `src/components/Map.tsx` (`MapView`) n'est importé nulle part ailleurs dans `src/`.
- Préparation Phase 10 (documentaire et contrôle local uniquement) : création de `docs/GUIDE_PREPRODUCTION_PHASE10.md` (prérequis bloquants Go/No-Go, Node 22, routage SPA, inventaire des variables d'environnement sans secret, protocole de préproduction, plan de rollback) ; alignement de `theme-color` dans `index.html` sur `#14243b`.
- Nettoyage : suppression des fichiers `.patch` déjà appliqués ou obsolètes (`0001-fix-verrou-auth-r-el-pour-viter-le-spinner-infini-au.patch`, `fix-concretisation-cdi.patch`, `redesign-etape1.patch`, `scripts/redesign-etape1.patch`).
- Aucun changement Supabase, aucune migration, aucune écriture sur la base partagée `qinekdmyycyujsrcsfbe`, aucun déploiement.
- À vérifier : exécuter la checklist de `docs/CHECKLIST_RECETTE_ET_SECURITE.md` puis la grille Go/No-Go de `docs/GUIDE_PREPRODUCTION_PHASE10.md` sur un environnement de préproduction connecté à Supabase avant toute bascule réelle.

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


## 19 décembre 2026 — Phase 3 : modernisation des actualités, publications et administration éditoriale
- Périmètre : `src/lib/editorial.ts` (nouveau helper partagé), `src/pages/Actualites.tsx`, `src/pages/ActualiteDetail.tsx`, `src/pages/Publications.tsx`, `src/pages/PublicationDetail.tsx`, `src/pages/admin/AdminActualites.tsx`.
- Améliorations publiques : filtres par catégorie avec compteurs, recherche plein texte (titre, résumé, contenu), réinitialisation des filtres, article « À la une » sur `/actualites`, temps de lecture estimé, partage WhatsApp et copie sécurisée (sans HTML brut), articles liés sur les pages de détail, états explicites chargement/hors-ligne/erreur/vide.
- Alignement visuel : `/publications` et `/publications/:slug` alignés sur le socle v3 FO COM (`#13233A`, rouge FO `#dc2626`, bleu-vert `#0f766e`).
- Améliorations administration : compteurs (Total, Publiés, Brouillons), filtres par statut et catégorie, correction du lien d’édition avec `adminPath()`, lien d’aperçu public, confirmation de suppression accessible (`AlertDialog` à la place de `window.confirm`), états hors-ligne/erreur.
- Phases 1 et 2 (contrôle statique) : gardes `isSupabaseConfigured` ajoutées dans `src/components/PageHeader.tsx` et `src/pages/Home.tsx` pour éviter les requêtes/canaux temps réel lorsque l’environnement n’est pas connecté à Supabase.
- Point à vérifier sur `Home.tsx` : le numéro affiché dans le bandeau contact (`01 23 45 67 89`) semble être un placeholder à confirmer (comparer avec `01 87 15 43 11` dans `src/lib/siteContent.ts`).
- Aucune modification Supabase (schéma, RLS, données, Edge Functions), aucun déploiement, aucune fusion automatique.


## 19 décembre 2026 — Phase 4 : espace personnel unifié
- Périmètre : `src/components/PersonalSpaceNav.tsx` (nouveau), `src/pages/Profile.tsx`, `src/pages/MesReclamations.tsx`, `src/pages/MesDocuments.tsx`, `src/pages/Notifications.tsx`.
- Navigation commune : création de `PersonalSpaceNav.tsx` reliant `/profil`, `/mes-reclamations`, `/mes-documents`, `/notifications` et `/permanences` avec état actif bleu-vert FO COM (`bg-teal-700 text-white`).
- Correction critique d'authentification : suppression de la redirection automatique `navigate("/")` dans `Profile.tsx` qui renvoyait vers l'accueil les visiteurs non connectés provenant des liens « Se connecter » ; affichage d'un écran explicite avec `AuthModal` sur les quatre pages de l'espace personnel.
- Améliorations fonctionnelles et accessibilité :
  - `Notifications.tsx` : alignement visuel v3 (`PageBreadcrumb`, `PersonalSpaceNav`, `PortalPageHero`), réutilisation de `useAuth()`, assainissement du terme de recherche avant le filtre `.or(...)`, états d'erreur avec réessai et réinitialisation des filtres.
  - `MesReclamations.tsx` : recherche, filtres par statut avec compteurs, réinitialisation, téléchargement de pièces jointes via lien `<a>` sécurisé (`rel="noopener noreferrer"`).
  - `MesDocuments.tsx` : recherche, filtre par visibilité (`Tous`, `Privés`, `Publics`) avec compteurs, réinitialisation, remplacement des `window.confirm` par des `AlertDialog` Radix accessibles, bouton de suppression de dossier visible sur mobile, téléchargement via lien `<a>` sécurisé.
- Compatibilité hors-ligne : gardes `isSupabaseConfigured` ajoutées sur toutes les requêtes et abonnements temps réel de l'espace personnel lorsque `VITE_SUPABASE_ANON_KEY` est absent.
- Vérifications locales : compilation Vite réussie ; `npx eslint` ciblé sur les 5 fichiers sans erreur ni avertissement.
- Aucune modification Supabase (schéma, RLS, données, Edge Functions), aucun déploiement, aucune fusion automatique.


## 19 décembre 2026 — Alignement du shell public et de l'accueil sur `/nouvel-espace-preview`
- Demande utilisateur : aligner l'apparence finale du site sur `https://focomuesiliad-3-a9bf9.kinsta.page/nouvel-espace-preview` (implémentée localement par `StandalonePreview.tsx`).
- Périmètre : `src/config/publicNavigation.ts`, `src/components/Sidebar.tsx`, `src/components/PageHeader.tsx`, `src/components/PublicLayout.tsx`, `src/pages/Home.tsx`.
- Shell partagé :
  - Sidebar blanche (`252px`), marque rouge `FO COM / UES ILIAD`, deux rubriques calmes (`Espace syndical` et `Mon espace`, avec `Mes documents` pour les membres connectés et `Administration` pour les admins), état actif `#fff1f1 / #c91f2b`, bloc `Besoin d'aide ?` et lien `Contacter FO COM →`.
  - Topbar collante avec fil d'Ariane dynamique (`FO COM > page courante`), recherche rapide intégrée (`⌘ K`) avec menu de résultats, cloche de notifications (utilisateurs connectés) et avatar / ouverture de `AuthModal`.
  - Barre de navigation mobile fixe en bas (`Accueil`, `Actus`, `Demandes`, `Mon espace`) avec état actif bleu-vert `#0d817a` et marge inférieure sur `main#main-scroll-area`.
  - Fond global `#f5f7fa` appliqué à toutes les pages publiques.
- Page d'accueil (`src/pages/Home.tsx`) : refonte fidèle au modèle `/nouvel-espace-preview` sans bannière de prévisualisation ni popups à l'arrivée — bannière navy→teal avec illustration géométrique, 3 cartes services, grille 2×2 d'accès directs, bloc 2 colonnes `Prochains événements` (fuseau Europe/Paris) et `Permanences FO COM`, grille inférieure `Les dernières actualités` + carte solidarité bleu-vert, pied de page épuré.
- Toutes les données restent lues depuis Supabase en lecture seule (`articles`, `events`, `permanences`, `site_content`), avec gardes `isSupabaseConfigured` lorsque l'environnement n'est pas connecté.
- Aucune modification Supabase (schéma, RLS, données, Edge Functions), aucun déploiement, aucune fusion automatique.


## 19 décembre 2026 — Préparation sécurité Phase 9 : Storage pv-documents et CORS
- Branche dédiée : `security/phase9-storage-cors-remediation`.
- Lecture seule de Supabase partagé : les quatre politiques Storage de `pv-documents` étaient limitées à tout compte authentifié ; les politiques de `public.pv_documents` réservent INSERT/UPDATE/DELETE à `admin`, `representant`, `gestionnaire_documents`, avec SELECT à tout utilisateur authentifié.
- Ajout d'une proposition SQL non placée dans `supabase/migrations` : lecture authentifiée conservée ; écritures restreintes aux trois rôles métier existants.
- Ajout d'un plan CORS par lots pour les 14 Edge Functions identifiées, avec distinction des opérations admin, flux publics à jeton/code et tâches cron.
- Aucun SQL d'écriture exécuté, aucune migration, aucun changement de fonction, secret, configuration ou déploiement. Revue et validation avant application obligatoires.


## 19 décembre 2026 — Correctif du test Deno chat-juridique (PR à préparer)
- Branche dédiée : `fix/deno-std-assert-dependency`, créée depuis le HEAD de `main` après fusion de la PR #47.
- Le workflow Deno ciblé sur `supabase/functions` passe le lint (23 fichiers), mais le test `supabase/functions/chat-juridique/index_test.ts` échouait car `@std/assert` n'était pas déclaré dans une configuration Deno (aucun `deno.json`/ `deno.jsonc` à la racine ni dans la fonction).
- Correctif : remplacer cette dépendance non déclarée par le module intégré `node:assert/strict` et ses assertions `assert.equal`. Aucun changement de logique Edge Function.
- Tests CI à confirmer sur la PR. Aucun changement Supabase, aucune migration, aucun secret/configuration distante et aucun déploiement.


## 19 décembre 2026 — Correctif autonome des assertions Deno (PR de revue)
- Branche dédiée : `fix/deno-test-assertions-no-node-types`, créée depuis `main` au commit `a9eaa1a7809ac42f2796b36504ad7a3c2110f227` après fusion de la PR #49.
- Diagnostic CI PR #49 : `deno lint supabase/functions` réussit ; `deno test -A supabase/functions` échoue avant l'exécution des tests car la résolution de `node:assert/strict` demande `@types/node`, absent du dépôt et du `node_modules` CI.
- Correctif proposé : supprimer l'import Node et utiliser un helper local `assertEqual` fondé sur une comparaison stricte et une exception en cas d'échec. Les deux tests et leurs cas vérifiés sont conservés ; la séquence `\\n` du test reste littérale, comme dans le test existant.
- Fichier applicatif modifié : `supabase/functions/chat-juridique/index_test.ts` uniquement ; aucune modification de `index.ts` ni de la logique Edge Function.
- PR de revue à ouvrir ; lint/tests CI à confirmer. Aucun changement Supabase, migration, donnée, secret, configuration distante ou déploiement.


## 19 décembre 2026 — PR #50 fusionnée et vérification de l'état global
- HEAD de `main` vérifié : `97e66e9342d466522e4a5c562769c195f9b9deee`.
- PR #50 fusionnée le 19 décembre 2026 (merge commit `97e66e9342d466522e4a5c562769c195f9b9deee`).
- Le test `supabase/functions/chat-juridique/index_test.ts` n'importe plus `node:assert/strict` ni `@std/assert` ; il utilise un helper local `assertEqual` avec comparaison stricte et exception en cas d'échec. Les deux tests sont conservés.
- CI sur le HEAD de PR `f899388bc674f26dc1dd920c8ae20d704f848d73` : Deno, Frontend CI, CodeQL et ExcelJS dependency security : tous `completed/success`.
- Vérification GitHub des PR récentes : PR #34 à #50 fusionnées ; aucune PR ouverte parmi les 20 résultats récents.
- Aucune modification de `supabase/functions/chat-juridique/index.ts`, aucune modification ou redéploiement d'Edge Function, aucun changement Supabase, migration, donnée, secret, configuration distante ou déploiement.
- Les priorités restantes sont la revue Storage `pv-documents`, la cartographie et correction CORS par lots, la recette fonctionnelle réelle, puis la préproduction et le Go/No-Go.

## 19 décembre 2026 — Préparation de la restriction du dépôt PV historique (PR focom-ues-iliad2 #332)
- Audit du dépôt historique : `AdminPVDepot` était protégé uniquement par authentification ; le contexte d'authentification réduisait le rôle Supabase réel à `admin` / `editor`, ce qui ne permettait pas de distinguer les six rôles métier.
- PR dédiée ouverte en brouillon dans le dépôt historique : https://github.com/linux92fr/focom-ues-iliad2/pull/332, branche `security/restrict-historical-pv-depot-roles`.
- Le correctif conserve le rôle Supabase brut dans le contexte, rend le lien « Dépôt des PV » visible uniquement aux rôles `admin`, `representant`, `gestionnaire_documents`, et protège aussi l'accès direct à la page avec `AdminAuthGuard allowedRoles`.
- La PR ne modifie ni les politiques Storage, ni les tables, ni les Edge Functions, ni les secrets, ni les déploiements. La consultation publique des PV n'est pas modifiée.
- CI PR non remontée au moment de la mise à jour ; build et tests runtime par rôles restent à vérifier. Ne pas fusionner sans revue et confirmation explicite.
