# Prochaines étapes — FOCOM UES ILIAD 3

Dernière vérification : 19 décembre 2026.

## État au 19 décembre 2026 (sandbox local)
- Harmonisation visuelle lots A/B/C terminée sur le modèle `/nouvel-espace-preview` : `PortalPageHero`, `Permanences`, `Agenda`, `DocumentsUtiles`, `EspaceDocuments`, `Contact`, `FAQ`, `VosDroits`, `LeSyndicat`, `BilanMandat`, `Adhesion`, `Actualites`, `Publications`, et cartes sombres `MentionsLegales`/`RGPD`.
- Numéro de téléphone FO COM unifié à `01 23 45 67 89` (`tel:+33123456789`) via `src/lib/contact.ts` sur tout le périmètre public, paramètres admin par défaut, Mentions légales, RGPD et popup de campagne.
- Gardes `isSupabaseConfigured` ajoutés sur `Permanences`, `Agenda`, `DocumentsUtiles`, `EspaceDocuments` et `Contact` pour éviter toute erreur réseau lorsque l'environnement n'est pas configuré.
- Téléchargements sécurisés par lien `<a>` dans `DocumentsUtiles` et `EspaceDocuments` (suppression des `window.open`).
- Quatre fichiers `.patch` obsolètes supprimés (`0001-fix-verrou-auth-r-el...patch`, `fix-concretisation-cdi.patch`, `redesign-etape1.patch`, `scripts/redesign-etape1.patch`).
- Pages secondaires et outils harmonisés (`ActualiteDetail`, `PublicationDetail`, `Newsletter`, `Elections`, `nao2026/index`, `SondageCse`, `DeclarerEp`, `EspaceDocuments`, `AccordGEPP`) ainsi que le socle d'administration (`AdminLayout`, `AdminLogin`, `AdminDocuments`, `AdminDashboard`, `AdminPermanences`, `AdminPermanenceDemandes`).
- Confirmations natives (`window.confirm` / `confirm`) et appels `window.open` intégralement éliminés dans `src/` : `ConfirmDialog` déployé sur tous les modules admin, `ArticlesManager`, `NewsManager`, `EventsManager`, `EditArticle` et `Avent` ; liens `<a>`/`<Link>` sécurisés sur `DocumentsUtiles`, `EspaceDocuments`, `MesDocuments`, `AdminDocuments`, `AdminReclamations`, `AdminHomeEdit`, `ArticlesManager` et `PDFSearch` ; impression par iframe cachée sur `CarteAdherent`.
- Gardes hors ligne `isSupabaseConfigured` complétés sur **tous** les modules admin (y compris `AdminAI`, `AssistantIAPage`, `AdminAvent` et `AdminSmartUsers`).
- Bandeaux explicites de mode démonstration local ajoutés sur `AdminFAQ.tsx`, `AdminDroits.tsx` et `AdminBilan.tsx` (en attente d'un éventuel raccordement Supabase autorisé).
- Audit statique Phase 9 réalisé (`DOMPurify.sanitize` confirmé sur chaque HTML dynamique ; 0 `window.confirm`/`window.alert`/`window.open` et 0 `#13233A`/`#13233a` restants dans `src/`) et consigné dans `docs/CHECKLIST_RECETTE_ET_SECURITE.md`.
- Préparation Phase 10 formalisée dans `docs/GUIDE_PREPRODUCTION_PHASE10.md` (Go/No-Go, variables d'environnement sans secret, routage SPA, test de fumée et rollback) ; `theme-color` aligné sur `#14243b` dans `index.html`.
- Aucun dépôt `.git` présent dans le bac à sable local : vérification directe des branches distantes impossible depuis cet environnement.
- Aucun changement Supabase, DNS, secret ni déploiement effectué : la bascule effective reste soumise à la validation de la Phase 9 réelle et à l'accord Go/No-Go final.

## État au 18 décembre 2026
- Les PR #34 à #38 sont fusionnées dans `main`.
- Dernier commit de fusion vérifié : `6e888f3933ba94de28ee5d06f1750af7f1059c5d` (PR #38).
- Le défilement jusqu'au calendrier de l'Avent sur la page Permanences de production a été testé et confirmé fonctionnel par l'utilisateur le 18 décembre.
- La PR #38 dynamise l'accueil : seuls les articles publiés sont affichés et trois prochains événements publics sont présentés.
- La prévisualisation de branche a été signalée déployée par Sevalla ; le déploiement de `main` après fusion reste à vérifier.
- Aucun changement Supabase, aucune migration ni écriture nouvelle dans la PR #38.
- Les workflows GitHub pour le SHA de fusion n'ont pas été remontés par l'outil de consultation ; ne pas conclure à une CI réussie à partir de cette absence de résultat.

## Accueil dynamique — PR #38 fusionnée
- `src/pages/Home.tsx` : suppression des trois actualités de repli codées en dur ; affichage des seuls articles `is_published = true`, avec chargement et état vide.
- Ajout d'un aperçu des trois prochains événements publics à venir depuis `events`, triés par `start_date`, avec états chargement/erreur/vide.
- Liens, parcours, bandeaux, newsletter et popups existants conservés.
- Aucun changement de schéma, RLS, droits ou données Supabase.
- Revue Gitar : 5 suggestions non bloquantes à évaluer séparément. Voir les points détaillés dans `docs/CONTEXTE_PROJET.md` et la PR #38.
- Ne pas modifier le commit fusionné directement ; tout correctif éventuel doit partir de `main` sur une nouvelle branche/PR.

## Priorités suivantes
1. Finaliser la revue du correctif `fix/home-query-error-handling` (erreur actualités, clé `article.id`, `catch/finally` articles/événements) ; vérifier build/CI sur le HEAD de la PR.
2. Établir le contrat réel de la table `events` à partir des migrations et du schéma vérifié avant de traiter les filtres temporels et les dates `all_day`.
3. Vérifier le déploiement de `main` et contrôler visuellement l'accueil sur l'environnement concerné.
4. Vérifier la navigation publique desktop/mobile, les états chargement/erreur/vide/succès et l'accessibilité des pages prioritaires.
5. Cartographier précisément les parcours et rôles qui restent nécessaires au lancement, en s'appuyant sur l'inventaire fonctionnel existant.
6. Pour chaque évolution applicative, créer une branche dédiée, faire revue statique et CI, vérifier l'aperçu ; fusion uniquement après confirmation explicite.
7. Maintenir à part l'audit de sécurité Supabase partagé et la préparation d'une préproduction : pas de migration, activation d'écriture ou déploiement sans autorisation explicite.

## Points de vigilance conservés
- Le schéma actuel de `permanence_demandes` ne stocke que `date_souhaitee`, pas l'ID ni l'heure du créneau ; plusieurs créneaux le même jour ne sont pas distinguables dans le suivi admin sans évolution du schéma, hors périmètre actuel.
- La suggestion Gitar concernant la priorité de l'état `sent` et les erreurs de refetch dans `Permanences.tsx` n'a pas été appliquée ; ne pas la rouvrir sans demande.
- Le libellé « A définir » n'est pas un problème signalé par l'utilisateur ; ne pas le réintroduire comme anomalie.
- Supabase `qinekdmyycyujsrcsfbe` reste partagé avec le site source : toute opération distante est à considérer comme à risque.
- Les documents fonctionnels existants doivent être complétés, pas recréés.

## Documents existants à compléter, pas à refaire
INVENTAIRE_FONCTIONNEL.md, PLAN_DE_REPRISE.md, ARCHITECTURE_FONCTIONNELLE.md, AUDIT_DONNEES_SUPABASE.md, IDENTITE_VISUELLE.md.

## Rappels critiques
- v3 est un nouveau front ; le dépôt source reste séparé.
- Supabase est partagé : toute écriture/migration peut impacter le site existant.
- Le README précise qu'aucun déploiement n'est configuré.
- Les maquettes utilisent des données fictives.
- Recharger GitHub avant chaque intervention.

## Correctif en cours — libellés des événements de l'aperçu
- Branche dédiée : `fix/preview-event-type-labels`.
- Objectif : remplacer les lieux « A définir » et reconnaître les variantes de types CSE/CSSCT.
- Étape suivante : contrôler la CI et l'affichage sur la prévisualisation après ouverture de la PR.
- Aucun changement Supabase ni déploiement sans autorisation explicite.


## Refonte des permanences — en cours sur feat/rebuild-permanences-workflow
- [x] Refaire l’administration des créneaux selon le schéma distant existant.
- [x] Faire dépendre le formulaire public des créneaux publiés.
- [x] Conserver le suivi des demandes dans permanence_demandes, sans les convertir en réservations authentifiées.
- [x] Revue statique : correction du typage de permanence_demandes et des dates locales ; build/lint local restent à exécuter.
- [x] PR #34 ouverte ; les workflows du premier HEAD ont réussi. Vérifier la CI après les commits de correction.
- [ ] Contrôle fonctionnel navigateur (création/publication, sélection du créneau, soumission, suivi admin).
- Limite connue : permanence_demandes ne stocke que la date souhaitée, pas l’ID ni l’heure du créneau ; deux créneaux le même jour ne sont pas distinguables dans le suivi admin sans évolution du schéma Supabase (hors périmètre et non autorisée).
- Aucun merge, déploiement ou changement Supabase autorisé à ce stade.


## Correctif du formulaire public des permanences — branche dédiée
- [x] Masquer les champs du formulaire pendant le chargement, en cas d'erreur de chargement et lorsqu'aucun créneau publié n'est disponible.
- [x] Afficher un état explicite et conserver le contact téléphonique dans ces trois situations.
- [x] Conserver le formulaire existant lorsque des créneaux sont disponibles, ainsi que les blocs confidentialité et calendrier de l'Avent.
- [ ] Vérifier la CI et le build sur la PR.
- [x] Cause du problème de défilement identifiée dans `PublicLayout` : le conteneur public était limité à `h-screen`/`overflow-hidden` sans zone de scroll pour les routes classiques.
- [ ] Correctif de défilement sur branche dédiée : encapsuler le contenu public classique dans une zone `overflow-y-auto` avec `min-h-0` et `flex-1` ; vérifier build/CI et comportement sur aperçu desktop/mobile.
- Aucun changement Supabase ni déploiement ; ne pas fusionner sans confirmation explicite.


## Correctif du calendrier — 18 décembre 2026
- Le contrat de `public.events` a été confirmé par lecture seule du schéma distant. Les dates sont des `timestamptz`, y compris pour `all_day`.
- Branche active : `fix/event-date-range-and-timezone`.
- `Home.tsx` : sélection des événements futurs ou en cours, y compris les événements multi-jours et les événements toute la journée jusqu'à leur date de fin à Paris ; présentation des dates en fuseau `Europe/Paris`.
- `Agenda.tsx` : requête par chevauchement de période mensuelle et présence d'un événement sur chaque jour couvert, au lieu de ne retenir que le jour de début.
- Les événements sans date de fin sont traités comme ponctuels ; pour les événements toute la journée, la date de fin est incluse.
- Aucun changement Supabase ni déploiement. Build, CI et validation navigateur : à vérifier.


## Correctif complémentaire calendrier — PR #42 en préparation
- Traiter les deux remarques de revue restées ouvertes après la fusion de la PR #41.
- Accueil : appliquer `formatEventDate(event)` à tous les événements, y compris `all_day`, pour ne pas contourner le formatage Paris et la plage de dates.
- Agenda : construire la clé de jour et les bornes de la journée à partir des composants locaux année/mois/jour des cellules, pour éviter le décalage d'un jour lié à la conversion de minuit local en Europe/Paris.
- Branche : `fix/event-calendar-timezone-review`. Aucun changement Supabase ni déploiement.
- Vérifier CI, build et comportement en fuseaux Europe/Paris et à l'est de Paris avant toute fusion ; fusion uniquement après confirmation explicite.


## Navigation publique unifiée — branche `feat/unified-public-navigation` (en préparation)
- Périmètre engagé : source commune des liens et règles de visibilité ; consommation par la sidebar desktop et le menu mobile ; intégration du shell dans `PublicLayout`.
- Fichiers applicatifs : `src/config/publicNavigation.ts`, `src/components/Sidebar.tsx`, `src/components/PageHeader.tsx`, `src/components/PublicLayout.tsx`.
- Le scroll public reste assuré par `main#main-scroll-area`. La prévisualisation `?preview=maquette` est conservée à part.
- `TopBar.tsx` n'est pas modifié : ses usages n'ont pas pu être confirmés par la recherche disponible.
- Les règles de visibilité des liens ne remplacent pas les protections des routes ; aucune garde ni autorisation backend n'est changée.
- Étape suivante : vérifier compilation/lint et comparer toutes les routes publiques ; vérifier la cohérence responsive et les éventuels doublons visuels sur aperçu. Ouvrir une PR après contrôles.
- Fusion et déploiement interdits sans confirmation explicite.


## Phase 3 — Modernisation des actualités et publications (socle livré localement)
- [x] Mutualiser les utilitaires éditoriaux dans `src/lib/editorial.ts`.
- [x] Moderniser `Actualites.tsx`, `ActualiteDetail.tsx`, `Publications.tsx` et `PublicationDetail.tsx` (filtres, recherche plein texte, temps de lecture, partage propre, états explicites).
- [x] Harmoniser `AdminActualites.tsx` (indicateurs, filtres statut/catégorie, `adminPath()`, aperçu public, `AlertDialog`).
- [x] Garder `PageHeader.tsx` et `Home.tsx` compatibles hors-ligne quand `VITE_SUPABASE_ANON_KEY` est absent.
- [ ] Vérifier visuellement desktop/mobile avec les vraies données Supabase dans un environnement configuré.
- [ ] Confirmer le numéro de téléphone de contact affiché sur `Home.tsx` (`01 23 45 67 89` vs `01 87 15 43 11` dans `siteContent.ts`).
- Aucun changement Supabase, aucune migration et aucun déploiement sans accord explicite.


## Phase 4 — Construire l'espace personnel (socle livré localement)
- [x] Créer `src/components/PersonalSpaceNav.tsx` pour unifier la navigation entre profil, demandes, documents, notifications et permanences.
- [x] Corriger la boucle de redirection vers l'accueil et afficher `AuthModal` sur `Profile.tsx`, `MesReclamations.tsx`, `MesDocuments.tsx` et `Notifications.tsx`.
- [x] Aligner `Notifications.tsx` sur le socle v3 (avec `useAuth()`, assainissement de la recherche `.or(...)`, états d'erreur et réessai).
- [x] Ajouter recherche, filtres avec compteurs, réinitialisation et téléchargements sécurisés sur `MesReclamations.tsx` et `MesDocuments.tsx`, et remplacer les `window.confirm` par des `AlertDialog`.
- [x] Ajouter les gardes hors-ligne `isSupabaseConfigured` sur toutes les requêtes et canaux temps réel de l'espace personnel.
- [ ] Vérifier le rendu desktop/mobile et les parcours authentifiés avec les vraies données Supabase dans un environnement configuré.
- Prochaine étape de la feuille de route : **Phase 5 — Finaliser les permanences et l'agenda**.
- Aucun changement Supabase, aucune migration et aucun déploiement sans accord explicite.


## Alignement visuel global sur `/nouvel-espace-preview` (livré localement)
- [x] Aligner `publicNavigation.ts`, `Sidebar.tsx`, `PageHeader.tsx` et `PublicLayout.tsx` sur la maquette `/nouvel-espace-preview` (sidebar blanche, topbar fil d'Ariane + recherche `⌘ K`, fond `#f5f7fa`, navigation mobile basse).
- [x] Refondre `Home.tsx` selon le gabarit `/nouvel-espace-preview`, branché aux vraies requêtes Supabase en lecture seule (`articles`, `events`, `permanences`, `site_content`) avec gardes `isSupabaseConfigured`.
- [ ] Vérifier le rendu desktop/mobile avec les vraies données Supabase dans un environnement configuré.
- [ ] Poursuivre avec la **Phase 5 — Finaliser les permanences et l'agenda** pour harmoniser `/permanences` et `/agenda` avec ce nouveau shell.
- Aucun changement Supabase, aucune migration et aucun déploiement sans accord explicite.


## Phase 9 — préparation du correctif Storage et CORS (PR de revue)
- Branche : `security/phase9-storage-cors-remediation`.
- Proposition de politiques `pv-documents` dans `docs/security/proposed-pv-documents-storage-policies.sql` (document de revue uniquement, hors migrations) : SELECT authentifié conservé ; INSERT/UPDATE/DELETE limités à `admin`, `representant`, `gestionnaire_documents`.
- Plan de traitement CORS en deux lots dans `docs/security/edge-functions-cors-remediation-plan.md` ; les origines v3 et historique doivent être confirmées avant toute liste blanche.
- Les contrôles d'authentification existants doivent rester intacts ; préflight, rôles, flux invités, tokens email, tâches cron et clients des deux applications à tester.
- Aucun SQL d'écriture, aucune migration Supabase, aucune modification ou redéploiement d'Edge Function, aucun secret/configuration modifié.
- Revue de la proposition avant application ; fusion de la PR et toute action distante restent soumises à confirmation explicite.


## Correctif Deno — test chat-juridique
- Branche dédiée : `fix/deno-std-assert-dependency`.
- Le lint Deno ciblé passe ; le test échouait sur l'import `@std/assert` non déclaré.
- Le test utilise désormais `node:assert/strict`, intégré à Deno 2, afin d'éviter l'ajout d'une dépendance ou d'un fichier de configuration global.
- PR et CI : à vérifier. Ne pas fusionner sans confirmation explicite.
- Aucun changement des Edge Functions en production, de Supabase, de migration, de secret ou de déploiement.


## Correctif Deno sans types Node — PR de revue
- Branche dédiée : `fix/deno-test-assertions-no-node-types`, basée sur le `main` après fusion de la PR #49.
- Le run Deno de la PR #49 a confirmé que le remplacement par `node:assert/strict` échoue car `@types/node` n'est pas disponible dans l'environnement CI.
- Le nouveau correctif remplace l'import Node par un helper local `assertEqual`, sans dépendance externe ni configuration Deno/Node supplémentaire.
- Les deux tests restent présents et couvrent les mêmes conditions ; aucun fichier de l'Edge Function déployée n'est modifié.
- CI de la nouvelle PR à vérifier. Fusion uniquement après revue et confirmation explicite.
- Aucun changement Supabase, aucune migration, aucun secret/configuration distante et aucun déploiement.


## État consolidé vérifié sur GitHub — 19 décembre 2026 (mise à jour après PR #50)

Cette section prévaut sur les anciennes listes de tâches et mentions « en préparation » conservées plus haut à titre d'historique.

- HEAD de `main` vérifié : `97e66e9342d466522e4a5c562769c195f9b9deee`.
- PR #34 à #50 : toutes fusionnées ; aucune PR ouverte parmi les 20 PR récentes retournées par GitHub.
- PR #50 (« Supprimer la dépendance Node des tests Deno chat-juridique ») fusionnée le 19 décembre 2026. Le fichier `supabase/functions/chat-juridique/index_test.ts` utilise désormais un helper local `assertEqual`, sans import Node ni `@std/assert`. Aucun changement de `index.ts` ou de logique Edge Function.
- CI PR #50 sur le HEAD `f899388bc674f26dc1dd920c8ae20d704f848d73` : Deno, Frontend CI, CodeQL et ExcelJS dependency security terminés avec succès.
- PR #47 est fusionnée mais reste strictement documentaire : la proposition SQL Storage n'a pas été appliquée ; les Edge Functions n'ont pas été modifiées/redéployées.
- Les chantiers de sécurité Phase 9 restent ouverts : validation puis éventuelle application contrôlée des politiques Storage `pv-documents`, et cartographie/correction CORS des 14 Edge Functions par lots.
- Les recettes navigateur desktop/mobile avec les vraies données, les tests de comptes/roles, la validation des intégrations et la préproduction restent à exécuter. CI verte ne vaut pas recette runtime.
- Les écrans `AdminFAQ.tsx`, `AdminDroits.tsx` et `AdminBilan.tsx` sont explicitement signalés comme démonstration locale, sans persistance Supabase.
- La limite de `permanence_demandes` reste : seule `date_souhaitee` est enregistrée, sans identifiant ni heure de créneau.
- Aucun changement Supabase, migration, donnée, secret, configuration distante, DNS, hébergement ou déploiement n'a été effectué par cette mise à jour documentaire.

### Ordre de suite retenu
1. Revue de sécurité Storage `pv-documents` : confirmer le modèle de lecture/écriture et vérifier les politiques effectives avant toute application.
2. Cartographier les origines et clients des 14 Edge Functions, puis préparer les corrections CORS par lots avec tests de non-régression.
3. Exécuter la recette fonctionnelle publique, personnelle et admin avec des comptes de test.
4. Décider si les trois écrans simulés doivent être raccordés à Supabase.
5. Compléter la préparation de préproduction et le Go/No-Go, sans déployer avant accord explicite.

## Mise en cohérence du dépôt PV historique — 19 décembre 2026
- PR brouillon dans le dépôt historique : https://github.com/linux92fr/focom-ues-iliad2/pull/332.
- Périmètre : conserver le rôle Supabase réel dans le contexte d'authentification, afficher le lien du dépôt PV uniquement aux trois rôles autorisés et bloquer l'accès direct à la page pour les autres rôles.
- La page de gestion PV historique était auparavant protégée seulement par authentification ; les actions de dépôt/remplacement/suppression et les commandes de maintenance étaient donc visibles à des rôles qui seront exclus par la future politique Storage.
- Étapes avant application des politiques Storage : revue de la PR #332, CI/build, tests de navigation et d'accès direct avec les six rôles, puis vérification des parcours d'upload/remplacement/suppression avec les trois rôles autorisés.
- La PR #332 est encore en brouillon et n'est pas fusionnée. Aucune politique Storage n'a été appliquée ; aucun changement Supabase, Edge Function, secret ou déploiement n'a été effectué.


## Audit en lecture seule des politiques PV effectives — 22 décembre 2026

Cette mise à jour prévaut sur les mentions historiques ci-dessus qui indiquent que les politiques Storage PV restent à appliquer.

- Projet Supabase partagé `qinekdmyycyujsrcsfbe`, état `ACTIVE_HEALTHY`; audit effectué uniquement par des requêtes SELECT et consultation des migrations.
- Bucket `pv-documents` : privé (`public = false`), PDF uniquement, limite de 50 MiB.
- `storage.objects` contient exactement quatre politiques ciblant `pv-documents` : SELECT, INSERT, UPDATE et DELETE. Les quatre sont limitées à `admin`, `representant` et `gestionnaire_documents`. Aucune autre politique Storage retournée ne cible ce bucket.
- La table `public.pv_documents` possède également des politiques SELECT/INSERT/UPDATE/DELETE réservées aux mêmes trois rôles (et une politique ALL pour `service_role`).
- L'historique des migrations distantes contient `20261220115115` (`restrict_pv_documents_access_to_approved_roles`). Les politiques restrictives sont donc déjà présentes en base ; ne pas réexécuter la proposition SQL documentaire.
- Écart important : `docs/security/proposed-pv-documents-storage-policies.sql` décrivait encore un SELECT pour tous les utilisateurs authentifiés. Ce contrat ne correspond plus à l'état effectif et serait moins restrictif que la politique actuellement installée. Le fichier est désormais marqué comme obsolète et ne contient plus de SQL exécutable.
- PR #332 du dépôt historique `focom-ues-iliad2` est fusionnée depuis le 19 décembre 2026 (merge commit `c910cbbc6a3ab81f7288f38a2230e3df1a2eaff8`). Elle restreint le lien et la page d'administration PV aux trois rôles. Cela ne remplace pas les contrôles Storage.
- Les tests runtime avec des comptes réels des six rôles et les parcours upload/remplacement/suppression/téléchargement dans les deux applications restent à exécuter. L'inspection des politiques ne prouve pas à elle seule le comportement complet des parcours.
- Aucun SQL d'écriture, changement de politique, migration, donnée, Edge Function, secret ou déploiement n'a été effectué pendant cet audit.

### Suite
1. Exécuter les tests runtime par rôle, en particulier refus d'écriture pour `redacteur`, `secretaire`, `tresorier` et un compte authentifié sans rôle privilégié.
2. Vérifier upload, remplacement/upsert, suppression et téléchargement via le site historique et v3, y compris les routes `embed-pv`.
3. Conserver les politiques effectives en l'état tant que les tests n'ont pas établi un défaut concret et qu'une autorisation explicite de correction n'a pas été donnée.
