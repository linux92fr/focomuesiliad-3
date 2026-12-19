# Guide de préproduction et de lancement — Phase 10 (FOCOM UES ILIAD 3)

Dernière mise à jour : 19 décembre 2026.

> **Statut : PRÉPARATION UNIQUEMENT.**
> Aucune mise en production, modification DNS, écriture sur Supabase (`qinekdmyycyujsrcsfbe`), rotation de secret ni bascule d'hébergement n'a été effectuée. Toute opération distante requiert une **validation Go/No-Go explicite** du responsable du projet.

---

## 1. Prérequis bloquants avant toute bascule (Go / No-Go)

Ne pas basculer le trafic tant que ces points ne sont pas validés :

- [ ] **Branche et PR GitHub** : vérifier directement sur `linux92fr/focomuesiliad-3` l'état de la branche `main`, des PR ouvertes et des checks CI (dépôt `.git` absent du bac à sable local). Aucune fusion automatique.
- [ ] **Phase 9 exécutée avec Supabase réel** : dérouler intégralement `docs/CHECKLIST_RECETTE_ET_SECURITE.md` sur un environnement de préproduction connecté à `qinekdmyycyujsrcsfbe` (lecture seule d'abord, puis comptes de test).
- [ ] **Site historique protégé** : confirmer que `linux92fr/focom-ues-iliad2` et son URL de production actuelle restent intacts et accessibles en secours.
- [ ] **Décision sur les écrans en mode démonstration local** : `AdminFAQ`, `AdminDroits` et `AdminBilan` affichent un bandeau d'avertissement et ne sauvegardent rien dans Supabase. Décider s'ils restent masqués/annoncés en v3.0 ou s'ils doivent être raccordés à Supabase avant le lancement.
- [ ] **Validation des contacts et mentions** : confirmer le numéro officiel affiché (`01 23 45 67 89`, centralisé dans `src/lib/contact.ts`) avant l'ouverture publique.
- [ ] **Validation explicite de bascule** : accord écrit du responsable du projet pour la date et l'heure de mise en ligne.

---

## 2. Environnement de build et hébergement (faits confirmés par le dépôt)

- **Runtime requis** : Node.js `>=22 <23` (`package.json` → `engines.node`).
- **Commandes** :
  - Installation : respecter le gestionnaire et le lockfile retenus sur la plateforme d'hébergement (`bun.lock` est présent dans le dépôt ; ne pas régénérer un lockfile avec un gestionnaire différent sans accord).
  - Build de production : `npm run build` (génère `dist/`).
  - Vérification locale du build : `npm run preview`.
  - Lint : `npm run lint` (baseline actuelle : 108 problèmes préexistants — 85 erreurs, 23 warnings — sans nouvelle erreur introduite).
- **Routage SPA** : configurer la réécriture de toutes les routes inconnues vers `/index.html` (HTTP 200) pour supporter React Router (`/actualites/:slug`, `/publications/:slug`, `/permanences`, `/agenda`, `/admin/*`, etc.).
- **En-tête `theme-color`** : aligné sur `#14243b` dans `index.html`.

---

## 3. Variables d'environnement (noms uniquement — aucune valeur ici)

### Variables publiques côté client (`VITE_*`, intégrées au bundle au build)
Confirmées dans `.env.example` et utilisées dans `src/` :
- `VITE_SUPABASE_URL` — URL du projet Supabase (`qinekdmyycyujsrcsfbe` ou instance dédiée de préproduction).
- `VITE_SUPABASE_ANON_KEY` — clé publique anonyme Supabase (jamais `service_role`).
- `VITE_ADMIN_PREFIX` — préfixe optionnel des routes d'administration (`adminPath()`).
- `VITE_APP_ID`
- `VITE_OAUTH_PORTAL_URL`
- `VITE_ONLYOFFICE_API_URL`
- `VITE_ONLYOFFICE_DOCUMENT_SERVER_URL`
- `VITE_PAYPAL_CLIENT_ID`
- `VITE_PAYPAL_ME_URL`
- `VITE_FRONTEND_FORGE_API_KEY` *(vérifier la portée publique avant mise en ligne)*
- `VITE_FRONTEND_FORGE_API_URL`

### Variables strictement côté serveur / Edge Functions (ne JAMAIS préfixer `VITE_`)
Présentes dans `.env.example` :
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `CORS_ORIGINS` *(ajouter l'URL exacte de préproduction puis de production)*
- `PUBLIC_API_URL`
- `DOCUMENTS_BUCKET`
- `ONLYOFFICE_URL`, `ONLYOFFICE_JWT_SECRET`, `ONLYOFFICE_ALLOWED_ROLES`

> **Contrôle sécurité** : aucune variable `service_role`, SMTP, secret Cloudflare ou secret ONLYOFFICE ne doit apparaître côté navigateur ni dans le dépôt Git.

---

## 4. Procédure de préproduction (sans impact sur la production actuelle)

1. **Déployer sur une URL de préproduction dédiée** (jamais directement sur le domaine principal).
2. **Configurer les variables d'environnement** ci-dessus dans la console de l'hébergeur uniquement (pas dans le dépôt).
3. **Vérifier `CORS_ORIGINS` et URL de redirection Auth Supabase** (uniquement après accord explicite sur le projet Supabase partagé — vérifier que les URLs du site historique `focom-ues-iliad2` restent autorisées).
4. **Exécuter un test de fumée en lecture seule** :
   - Accueil (`/`) : actualités publiées, 3 prochains événements (`Europe/Paris`), permanences publiées.
   - Navigation desktop (`Sidebar`, recherche `⌘ K`) et mobile (barre 4 onglets), défilement sur `main#main-scroll-area`.
   - Pages clés : `/actualites`, `/publications`, `/permanences`, `/agenda`, `/documents-utiles`, `/faq`, `/contact`, `/mentions-legales`, `/rgpd`.
   - Connexion/déconnexion avec un compte de test non-admin (`/profil`, `/mes-reclamations`, `/mes-documents`, `/notifications`).
   - Vérifier qu'un compte non-admin est refusé sur `/admin/*`.
   - Tester les modales `ConfirmDialog` et les téléchargements / aperçus PDF sur l'URL finale.
5. **Vérifier l'absence d'erreurs console/réseau critiques** (HTTP 4xx/5xx, CORS, CSP, polices, logo `/logo-focom.png`, `/bulletin-adhesion.pdf`).
6. **Valider les flux d'écriture uniquement sur des données de test** (formulaire contact, demande de permanence, newsletter vers une adresse de test).

---

## 5. Plan de retour arrière (rollback)

En cas d'anomalie critique après bascule :

1. **Retour immédiat côté hébergement / DNS** : rebasculer le domaine ou la route vers le déploiement historique `focom-ues-iliad2` (ou la version précédente de l'hébergeur v3).
2. **Aucune restauration de base nécessaire** tant qu'aucune migration ni écriture destructive n'a été appliquée sur `qinekdmyycyujsrcsfbe`.
3. **Purger le cache CDN** (ex. Cloudflare, uniquement avec accord explicite) si d'anciens assets HTML/JS restent servis.
4. **Consigner l'incident** (date, symptôme, captures sans données personnelles, action corrective) dans `docs/HISTORIQUE_MODIFICATIONS.md` avant toute nouvelle tentative.

---

## 6. Validation finale avant lancement (Go / No-Go)

- [ ] Phase 9 validée (desktop + mobile + RBAC + lecture/écriture test)
- [ ] Décision prise sur `AdminFAQ` / `AdminDroits` / `AdminBilan`
- [ ] Numéro de téléphone `01 23 45 67 89` confirmé pour la production
- [ ] CI GitHub verte sur le commit cible de `main`
- [ ] `focom-ues-iliad2` vérifié intact et plan de rollback prêt
- [ ] **Accord explicite du responsable pour la mise en production** : _________________ (date : ________)
