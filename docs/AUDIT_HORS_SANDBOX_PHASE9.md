# Protocole de vérification hors bac à sable — Phase 9 (FOCOM UES ILIAD 3)

Dernière mise à jour : 19 décembre 2026.

## 0. Statut d'exécution (important)
Depuis le bac à sable local, **aucune vérification en direct n'a pu être exécutée** :
- `VITE_SUPABASE_URL`, `SUPABASE_URL` et `VITE_FRONTEND_FORGE_API_KEY` sont **absentes** de l'environnement.
- Aucun accès n'est ouvert au tableau de bord Supabase `qinekdmyycyujsrcsfbe`, à l'URL de préproduction ni à la console du fournisseur cartographique.

Ce document regroupe les constats confirmés dans le dépôt local et les commandes **strictement en lecture seule** à exécuter hors bac à sable avant tout Go/No-Go.

---

## 1. Alerte statique prioritaire trouvée dans les migrations locales
- **Politique Storage trop large (`pv-documents`)** : `supabase/migrations/20261127140000_pv_documents_storage_update.sql` crée :
  ```sql
  create policy pv_documents_storage_update
    on storage.objects for update to public
    using ((bucket_id = 'pv-documents'::text) and (auth.role() = 'authenticated'::text))
    with check ((bucket_id = 'pv-documents'::text) and (auth.role() = 'authenticated'::text));
  ```
  Alors que `20261121213000_security_hardening.sql` restreint bien les écritures de la table `pv_documents` et l'insertion dans le bucket `documents` aux rôles `admin`, `representant` et `gestionnaire_documents`, cette politique permettrait à **tout compte connecté** de remplacer un objet dans `pv-documents`.
- **Action requise** : vérifier en lecture seule si `pv_documents_storage_update` (ainsi que les politiques `INSERT`/`DELETE`/`SELECT` sur `pv-documents`) est active sur `qinekdmyycyujsrcsfbe`, puis préparer un correctif dédié uniquement après accord explicite.
- **Note `supabase/config.toml`** : `[functions.smart-users-admin]` déclare `verify_jwt = false` (pour laisser passer `OPTIONS` vers le contrôle interne). Vérifier en direct qu'un appel sans JWT valide renvoie bien `401` / `403`.

---

## 2. Requêtes SQL d'audit RLS / Storage / RBAC (lecture seule — SQL Editor Supabase)

À exécuter sur le projet `qinekdmyycyujsrcsfbe` **sans aucune instruction `INSERT`/`UPDATE`/`DELETE`/`ALTER`/`DROP`**.

### A. Tables sans RLS activée dans `public`
```sql
SELECT schemaname, tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY rowsecurity ASC, tablename ASC;
```
Attendu : aucune table sensible avec `rowsecurity = false`.

### B. Toutes les politiques RLS sur `public` (repérer `qual = 'true'`, `roles = {public}`, ou `auth.role() = 'authenticated'`)
```sql
SELECT tablename, policyname, cmd, roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, cmd, policyname;
```

### C. Configuration des buckets Storage (`avatars`, `documents`, `pv-documents`, `reclamations`, `user-documents`)
```sql
SELECT id, name, public, file_size_limit, allowed_mime_types
FROM storage.buckets
ORDER BY id;
```
Attendu : `documents`, `pv-documents`, `reclamations` et `user-documents` en `public = false`.

### D. Politiques Storage sur `storage.objects` (priorité `pv-documents`, `documents`, `reclamations`, `user-documents`)
```sql
SELECT policyname, cmd, roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects'
ORDER BY policyname;
```
Point de contrôle prioritaire : vérifier si `pv_documents_storage_update` (ou toute autre politique sur `pv-documents`) accepte `auth.role() = 'authenticated'` sans contrôle `has_any_role(...)`.

### E. Fonctions `SECURITY DEFINER` et privilèges d'exécution
```sql
SELECT n.nspname AS schema, p.proname AS function_name, pg_get_function_identity_arguments(p.oid) AS args, p.prosecdef AS security_definer
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prosecdef = true
ORDER BY p.proname;
```

### F. Comptes et rôles RBAC (sans afficher d'e-mails complets dans un rapport partagé)
```sql
SELECT role, count(*) AS total
FROM public.user_roles
GROUP BY role
ORDER BY role;
```

### G. Recette RBAC manuelle sur l'URL de préproduction
- [ ] **Anonyme** : lecture limitée aux contenus publics (`articles` publiés, `events` publics, `permanences` publiées, `site_content`, `flash_banners`, `popups`). Accès refusé à `/admin/*`, `reclamations`, `user_documents`, `pv_documents` privés.
- [ ] **Adhérent / utilisateur standard** : lit/modifie uniquement son profil (colonnes sensibles protégées par `protect_profile_admin_columns`), ses `notifications`, ses `reclamations`, ses `user_documents`. Test négatif : `UPDATE` sur `storage.objects` dans `pv-documents` doit échouer (`403`).
- [ ] **Rôles métier (`redacteur`, `representant`, `secretaire`, `tresorier`, `gestionnaire_documents`, `admin`)** : vérifier chaque onglet autorisé/interdit côté interface **et** côté requête directe (RLS / Edge Function).

---

## 3. Audit et plan de restriction CORS `*` sur les Edge Functions

### Déjà restreintes par origine dans le dépôt (8)
`1min-ai`, `chat-juridique`, `generate-adhesion-pdf`, `github-code-pr`, `judilibre-proxy`, `legifrance-proxy`, `notify-formation-request`, `smart-users-admin`.

### Utilisent actuellement `Access-Control-Allow-Origin: *` (14)
| Groupe | Fonctions | Contrôle serveur présent | Action recommandée (sur branche dédiée, après accord) |
|---|---|---|---|
| **Actions authentifiées / admin** (priorité haute) | `admin-create-user`, `documents-kdrive`, `documents-xlsx-form`, `embed-pv`, `send-contact-reply`, `send-newsletter`, `send-newsletter-selected`, `send-whatsapp`, `upload-user-document`, `avent-reminder` (cron secret ou gestionnaire) | JWT + rôles (`user_roles` / `has_any_role`) ou `x-cron-secret` | Remplacer `*` par une liste blanche d'origines (`ALLOWED_ORIGIN` : `https://focomues-iliad.fr`, `https://www.focomues-iliad.fr`, URL de préproduction), et retourner `"null"` (sans `*`) pour toute origine absente. |
| **Points publics protégés par jeton/flux** (priorité moyenne) | `send-welcome-email` (`email + unsubscribe_token`), `send-survey-code`, `submit-external-survey-vote`, `ctn-proxy` | Jeton de désabonnement / code email / proxy public | Remplacer `*` par la liste blanche des domaines autorisés du portail. |

### Test `curl` en lecture seule (préflight `OPTIONS`) depuis un terminal externe
```bash
SUPABASE_REF="qinekdmyycyujsrcsfbe"
for fn in admin-create-user documents-kdrive documents-xlsx-form embed-pv send-contact-reply send-newsletter send-newsletter-selected send-whatsapp upload-user-document avent-reminder send-welcome-email send-survey-code submit-external-survey-vote ctn-proxy smart-users-admin; do
  echo "=== $fn ==="
  curl -sS -o /dev/null -D - -X OPTIONS \
    "https://${SUPABASE_REF}.supabase.co/functions/v1/${fn}" \
    -H "Origin: https://evil.example" \
    -H "Access-Control-Request-Method: POST" | grep -iE "^HTTP/|access-control-allow-origin"
done
```
Attendu après restriction : aucune réponse ne doit retourner `access-control-allow-origin: *` ni refléter `https://evil.example`.

---

## 4. Clé cartographique `VITE_FRONTEND_FORGE_API_KEY`
- Constat confirmé dans le dépôt : `src/components/Map.tsx` (`MapView`) appelle `https://forge.butterfly-effect.dev/v1/maps/proxy/maps/api/js?key=...`, mais **`MapView` n'est importé nulle part ailleurs dans `src/`**.
- **Option recommandée (si aucune carte Google Maps n'est prévue)** : ne pas renseigner `VITE_FRONTEND_FORGE_API_KEY` ni `VITE_FRONTEND_FORGE_API_URL` en préproduction/production (et prévoir éventuellement le retrait du fichier inutilisé `src/components/Map.tsx` sur une branche dédiée).
- **Si la carte venait à être activée** : ouvrir la console fournisseur, activer la restriction par **domaines / referrers HTTP** (`https://focomues-iliad.fr/*`, `https://www.focomues-iliad.fr/*` et l'URL exacte de préproduction), restreindre les API aux seuls services nécessaires (`Maps JavaScript API`, `Places`, `Geocoding`), puis fixer un plafond de quota/facturation.
