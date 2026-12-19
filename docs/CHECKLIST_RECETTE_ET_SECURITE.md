# Checklist de recette et de sécurité — Phase 9 (FOCOM UES ILIAD 3)

Dernière mise à jour : 19 décembre 2026.

Ce document prépare la **Phase 9 — Audit de sécurité et recette complète**.
Il ne vaut pas validation de préproduction : **la Phase 10 (déploiement, DNS, secrets, bascule)** reste soumise à l'accord explicite du responsable du projet.

## 1. Périmètre et garde-fous confirmés
- Dépôt actif : `linux92fr/focomuesiliad-3` (le site historique `focom-ues-iliad2` reste intact).
- Base Supabase partagée : `qinekdmyycyujsrcsfbe`. **Aucune migration, modification de schéma, règle RLS ou écriture de données** n'a été appliquée durant l'harmonisation v3.
- Aucun secret (`service_role`, tokens, clés privées, SMTP, Cloudflare/ONLYOFFICE) n'est exposé côté client ; les appels protégés passent par les Edge Functions.
- Numéro de contact FO COM unifié dans le code source : `01 23 45 67 89` (`tel:+33123456789`) via `src/lib/contact.ts`.

## 2. Faits confirmés côté code (à ne pas confondre avec la recette en conditions réelles)
- Identité visuelle unifiée sur le modèle `/nouvel-espace-preview` : palette `#f5f7fa` / `#17243a`, héros `#14243b → #1d334c → #0d615f` (`rounded-[18px]`), cartes `rounded-[13px] border-[#e9edf2]`, rouge FO `#dc2626`, sarcelle `#0e756f`.
- Plus aucune occurrence de l'ancien bleu `#13233A` / `#13233a` (y compris `--admin-navy` dans `src/index.css` et `PDFSearch`) ni des anciens numéros `01 87 15 43 11` / `01 84 16 67 54` dans `src/`.
- Gardes hors ligne `isSupabaseConfigured` généralisés sur **tous** les écrans publics, personnels et d'administration (y compris `AdminAI`, `AssistantIAPage`, `AdminAvent` et `AdminSmartUsers`).
- Téléchargements et ouvertures externes sécurisés par lien `<a>` (`rel="noopener noreferrer"`) ou `<Link>` (y compris `whatsapp.ts`) ; impression de `CarteAdherent` migrée vers une iframe cachée (0 `window.open` / `window.confirm` / `window.alert` dans `src/`).
- Confirmations natives (`window.confirm` / `confirm`) intégralement remplacées par `ConfirmDialog` (`AlertDialog` Radix compatible iframe) dans tous les modules admin et publics.
- Vérification XSS statique : chaque rendu `dangerouslySetInnerHTML` sur du contenu HTML passe par `DOMPurify.sanitize(...)` (`ActualiteDetail`, `PublicationDetail`, `MesDocuments` — y compris `mammoth` DOCX et `exceljs` XLSX —, `AdminNewsletter`, `Legifrance`, `Judilibre`, `LegifranceContentDialog`).
- Audit statique Phase 9 approfondi (19 décembre 2026) :
  - `bun audit` sur `bun.lock` : **0 vulnérabilité** détectée sur **591 paquets**.
  - Aucun secret, JWT ou `service_role` codé en dur côté navigateur (`src/`, `index.html`) ; `SUPABASE_SERVICE_ROLE_KEY` reste strictement cantonné à `services/onlyoffice-api/` et `supabase/functions/` via variables d'environnement.
  - Validation des URL dynamiques (`safeLinkUrl` / `safeImageUrl`) et `rel="noopener noreferrer"` renforcés dans `Profile.tsx` (`visio_lien`), `FlashBanner.tsx` (repli `<Link>`), `AdminCampaigns.tsx` (sauvegarde + affichage bandeau/popup + aperçu image), `AdminAI.tsx` (image générée) et `StudioGitHubAssistant.tsx` (URL PR).
  - Gardes hors ligne `isSupabaseConfigured` complétés sur `CampaignPopup.tsx` et `StudioGitHubAssistant.tsx`.
  - Filtre de recherche `.or(...)` dans `Notifications.tsx` assaini via `sanitizeSearchTerm`.
  - Contrôles serveur lus (lecture seule) : `services/onlyoffice-api/src/server.js` applique liste blanche CORS, JWT `HS256` et contrôle de rôles ; `send-welcome-email` vérifie `email + unsubscribe_token + is_active` ; `notify-formation-request` applique UUID, origine stricte, limite IP (5/h), fenêtre 15 min et échappement HTML.
- Bandeau d'avertissement explicite (`role="note"`) ajouté sur `AdminFAQ`, `AdminDroits` et `AdminBilan` pour indiquer que ces écrans utilisent des données locales simulées non sauvegardées dans Supabase.
- Quatre fichiers `.patch` obsolètes supprimés.

## 3. Points techniques de vigilance restants (dette connue)
- **Modules d'administration en données locales simulées (non connectés à Supabase)** : `AdminFAQ.tsx`, `AdminDroits.tsx` et `AdminBilan.tsx` manipulent uniquement des tableaux React en mémoire locale sans persistance Supabase (désormais signalés dans l'interface).
- **Schéma `permanence_demandes`** : stocke `date_souhaitee` sans ID ni heure de créneau ; deux créneaux le même jour ne sont pas distinguables côté suivi admin sans évolution de schéma (hors périmètre tant que non autorisée).
- **Baseline ESLint** : 108 problèmes préexistants (85 errors, 23 warnings, principalement `@typescript-eslint/no-explicit-any` et `react-hooks/set-state-in-effect`). Aucune nouvelle erreur introduite.
- **Dépôt Git local absent** dans le bac à sable : l'état exact des branches distantes et PR GitHub doit être revérifié directement sur GitHub avant ouverture/fusion de PR.
- **CORS `*` sur 14 Edge Functions** (`send-welcome-email`, `send-survey-code`, `submit-external-survey-vote`, `send-contact-reply`, `send-newsletter`, `send-newsletter-selected`, `send-whatsapp`, `admin-create-user`, `embed-pv`, `documents-kdrive`, `documents-xlsx-form`, `upload-user-document`, `avent-reminder`, `ctn-proxy`) : laissé intact pour ne pas modifier la base partagée ; inventaire et plan de test `curl` détaillés dans `docs/AUDIT_HORS_SANDBOX_PHASE9.md`.
- **Politique Storage `pv_documents_storage_update` (migration locale `20261127140000`)** : autorise `UPDATE` sur `storage.objects` (`pv-documents`) à tout utilisateur authentifié (`auth.role() = 'authenticated'`) sans contrôle de rôle `has_any_role`. À vérifier en priorité en lecture seule sur `qinekdmyycyujsrcsfbe` via `docs/AUDIT_HORS_SANDBOX_PHASE9.md`.
- **Clé publique cartographique `VITE_FRONTEND_FORGE_API_KEY`** (`src/components/Map.tsx`) : le composant `MapView` n'est importé nulle part ailleurs dans `src/`. Ne pas provisionner la clé si la carte reste inutilisée, ou restreindre les domaines/referrers HTTP dans la console fournisseur si activée.
- **Fichier `SECURITY.md` racine** : contient encore le modèle GitHub par défaut (`5.1.x`) ; à remplacer par la vraie politique de signalement avant ouverture publique.

## 4. Scénarios de recette à exécuter avec Supabase réel (avant toute bascule)

### A. Navigation et responsive (desktop + mobile)
- [ ] Barre latérale desktop, recherche `⌘ K`, fil d'Ariane et barre mobile 4 onglets fonctionnent sur toutes les routes publiques.
- [ ] Aucun blocage de défilement vertical sur `main#main-scroll-area` (pages longues : Permanences, Élections, Documents, Bilan).
- [ ] Contraste, lisibilité et débordements horizontaux vérifiés à 375 px, 768 px et 1280 px+.

### B. Contenus dynamiques publics (lecture seule d'abord)
- [ ] Accueil : actualités publiées réelles, 3 prochains événements (`Europe/Paris`), prochaines permanences, états vide/erreur propres.
- [ ] Actualités & Publications : filtres, recherche, fiches détail (sanitisation `DOMPurify`), images.
- [ ] Agenda : chevauchement de période multi-jours et fuseau `Europe/Paris` (dont événements `all_day`).
- [ ] Documents utiles : recherche, filtrage, réinitialisation, téléchargement sûr.
- [ ] Permanences : affichage des créneaux publiés, masquage du formulaire si aucun créneau publié, états erreur/vide.

### C. Parcours authentifiés (compte de test non-admin)
- [ ] Connexion / déconnexion / rafraîchissement de session sans boucle de redirection (`AuthModal`).
- [ ] Espace personnel : Profil, Notifications, Mes réclamations (création/suivi), Mes documents (suppression via `AlertDialog`).
- [ ] Espace documents / Déclarer EP / Sondage CSE : accès réservé respecté côté serveur.

### D. Administration et contrôle des droits (RBAC)
- [ ] Un utilisateur sans rôle admin est redirigé depuis `/admin/*` et bloqué par RLS/Edge Functions côté serveur.
- [ ] Chaque rôle (`redacteur`, `representant`, `secretaire`, `tresorier`, `gestionnaire_documents`, `admin`) ne voit et n'exécute que son périmètre.
- [ ] Vérifier Tableau de bord, Actualités, Documents (upload/archivage/ONLYOFFICE), Permanences, Agenda, Messages, Réclamations, Paramètres.
- [ ] Vérifier en priorité les envois externes (newsletter, réponses contact, emails d'adhésion) sur une cible de test uniquement.

### E. Vérifications de sécurité pré-lancement (lecture seule)
- [ ] Auditer les politiques RLS de chaque table utilisée sur `qinekdmyycyujsrcsfbe` (aucune lecture/écriture anonyme non voulue).
- [ ] Vérifier les droits des buckets Storage (documents privés signés vs publics).
- [ ] Confirmer la validation des entrées et des JWT dans toutes les Edge Functions actives.
- [ ] Vérifier que le site historique `focom-ues-iliad2` reste 100 % fonctionnel.
