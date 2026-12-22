# SQL RPC access hardening — audit and remediation plan

Date: 2026-12-21
Scope: read-only audit of the production Supabase project's catalog metadata and function definitions. This document is a plan only. It does not authorize or perform any production change.

## Executive summary

The catalog review found several `SECURITY DEFINER` RPCs whose EXECUTE ACL includes `anon` and/or `PUBLIC`. A number of those functions accept a caller-supplied player or document identifier and do not bind it to an authenticated identity inside the function. This is a material authorization risk.

The findings are source/catalog-level. No live exploitation, data modification, or permission-change test was performed.

## Findings

### Critical — Advent game RPCs

The following functions were observed with EXECUTE granted to `anon` and `authenticated` (and in several cases `PUBLIC`):

- `public.avent_play(p_player_id uuid, p_day integer, p_correct boolean)`
- `public.avent_reset(p_player_id uuid)`
- `public.avent_set_contact(p_player_id uuid, p_email text)`
- `public.avent_set_pseudo(p_player_id uuid, p_pseudo text)`
- `public.avent_state(p_player_id uuid)`
- `public.avent_my_rank(p_player_id uuid)`
- `public.avent_login(p_pseudo text, p_code text)`
- `public.avent_leaderboard(p_limit integer)`
- `public.avent_current_day()`

Specific issues visible in the definitions:
- `avent_play`, `avent_reset`, `avent_set_contact`, `avent_set_pseudo`, `avent_state` and `avent_my_rank` trust a caller-provided `p_player_id` and do not establish caller ownership.
- `avent_reset` deletes a player's progress with no authorization check.
- `avent_set_contact` can update a contact email for the supplied player identifier.
- `avent_set_pseudo` can replace the pseudo and recovery-code hash for the supplied player identifier.
- `avent_state` returns the player's contact email and progress state.
- `avent_play` accepts `p_correct` from the caller, so the server-side RPC itself does not establish correctness of an answer.
- `avent_login` validates a pseudo/recovery-code pair and returns a player UUID. The recovery-code flow needs rate limiting and secure session/token binding; do not remove this public login entry point without designing a compatible replacement.
- `avent_my_rank` returns rank, score, pseudo and completion details for a supplied player UUID.

The public game may intentionally support anonymous participants. Therefore, simply revoking all `anon` execution would break the game and is not an approved remediation by itself. A dedicated, unforgeable player-session mechanism is required before keeping anonymous write operations available.

### High — XLSX lock RPCs

- `public.try_xlsx_lock(p_document_id uuid, p_seconds integer)`
- `public.release_xlsx_lock(p_document_id uuid)`

Both are SECURITY DEFINER and the catalog ACL includes PUBLIC/anon/authenticated execution. The definitions operate on `xlsx_write_locks` using a caller-supplied document ID and do not check document ownership or role. This can allow unauthorized lock contention or release of another user's lock.

Required design: derive identity from a verified JWT; check access to the target document; bind lock ownership to the user/session; only allow release by the lock owner or an explicitly authorized administrator; clamp the lease duration to a safe server-side range.

### High — survey aggregate RPC

- `public.get_survey_results(p_survey_id uuid)`

The function is SECURITY DEFINER and executable by anon/authenticated. It returns counts grouped by question and option, plus participant count, without an authorization check in its body. Confirm the intended publication policy. If results are private, require an authorized survey manager/admin and revoke public execution. If public aggregate results are intentional, verify that the survey is published and that aggregates cannot expose sensitive small cohorts.

### Medium — function hardening / search_path

Some SECURITY DEFINER functions have no explicit fixed search_path, including:
- `avent_reset`
- `release_xlsx_lock`
- `try_xlsx_lock`
- `update_app_config`

Set a safe, fixed search_path (and schema-qualify referenced relations/functions) after checking dependencies. This is defense-in-depth and should be handled alongside privilege/authorization fixes.

### Positive controls observed

- `assign_role` checks `has_role(auth.uid(), 'admin')` before assigning roles and writes an audit entry.
- `update_app_config` checks that `auth.uid()` has the admin role before changing configuration. Its EXECUTE ACL includes authenticated, but the body has an admin check.
- `document_access_codes` has an authenticated-only RLS policy requiring the admin role, although catalog-level table grants should still be narrowed where practical.

## Remediation sequence

1. **Do not apply blanket revokes yet.** Confirm the intended anonymous Advent gameplay and survey publication behavior.
2. Design a player session/token that cannot be chosen or forged by the caller. Bind every write/read RPC to that verified player identity; never accept `p_player_id` as proof of ownership.
3. For Advent, add server-side answer validation. Do not accept `p_correct` from the client as authoritative. Add rate limiting to recovery-code login and sensitive mutations.
4. For XLSX locks, add lock owner identity and document permission checks. Clamp `p_seconds`; make release owner/admin-only.
5. For survey results, choose and document public-vs-admin access, then enforce it inside the SECURITY DEFINER function and via EXECUTE ACL.
6. Revoke EXECUTE from PUBLIC/anon on sensitive RPCs only after replacement flows are implemented and tested. Grant only the minimum required role.
7. Add explicit safe search_path to all SECURITY DEFINER functions and schema-qualify object references.
8. Add automated SQL/RPC tests for anonymous, ordinary authenticated, other-user, authorized role and admin cases.
9. Validate on the isolated Supabase test project before any production change.

## Candidate SQL patterns — illustrative only, not a migration

For a sensitive RPC after its replacement flow is ready:

```sql
REVOKE ALL ON FUNCTION public.avent_reset(uuid) FROM PUBLIC, anon, authenticated;
-- Grant only after the replacement caller identity model is implemented:
-- GRANT EXECUTE ON FUNCTION public.avent_reset(uuid) TO authenticated;
```

For a function intended for authenticated administrators only:

```sql
REVOKE ALL ON FUNCTION public.get_survey_results(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_survey_results(uuid) TO authenticated;
-- The function body must still verify auth.uid() and the admin/survey-manager role.
```

These examples are not ready to run. The second example is unsafe until the function body itself performs the authorization check. Existing signatures and dependencies must be verified before writing any migration.

## Validation checklist

- [ ] Confirm intended anonymous Advent user journey and recovery model.
- [ ] Confirm whether survey aggregate results are public.
- [ ] Inventory all callers of each affected RPC in the repository.
- [ ] Design authenticated player identity/session and server-side answer validation.
- [ ] Add XLSX lock ownership and document permission checks.
- [ ] Implement fixed search_path for SECURITY DEFINER functions.
- [ ] Create migrations only after the behavior contract is agreed.
- [ ] Run tests against the isolated Supabase test project.
- [ ] Review grants, policies and RPC behavior after migration.
- [ ] Obtain explicit production authorization before any production change.

## Safety boundary

No SQL was executed that changes schema, policies, grants, data, or functions. No production function was redeployed. This branch contains documentation only at this stage.


## Production catalog verification — 2026-12-21

A read-only catalog query was run against the linked production project. It confirmed the live definitions, owners, SECURITY DEFINER flags, function configuration and effective EXECUTE privileges for the three RPCs below. No function was invoked.

| Function | Owner | SECURITY DEFINER | anon EXECUTE | authenticated EXECUTE | search_path |
|---|---|---:|---:|---:|---|
| get_survey_results(uuid) | postgres | yes | yes | yes | public |
| try_xlsx_lock(uuid, integer) | postgres | yes | yes | yes | not explicitly set |
| release_xlsx_lock(uuid) | postgres | yes | yes | yes | not explicitly set |

### Exact live definition: get_survey_results

The live function selects all responses for the supplied survey ID, groups by question and option, and returns total response counts plus a distinct participant count. Its body has no check of auth.uid(), survey visibility, publication status, or manager/admin role. Because anon and authenticated both have EXECUTE, the aggregate is currently callable by unauthenticated clients. Whether this is a policy defect depends on the intended publication contract, but the access is confirmed rather than hypothetical.

### Exact live definitions: XLSX locks

The live try_xlsx_lock inserts or updates a lock by document ID and lease end time. It does not record an owner, validate the caller, verify document access, or clamp the supplied duration. The live release_xlsx_lock deletes by document ID alone. Both remain executable by anon and authenticated. This confirms the direct-RPC lock contention/release risk at catalog level; no live RPC call or lock manipulation was attempted.

### Required next design decisions

- Decide whether survey aggregates are public, authenticated-member-only, or admin/manager-only. If public, define a publication gate and minimum cohort threshold to reduce small-group disclosure.
- Replace direct client-facing lock RPC access with a narrowly scoped server-mediated contract. Prefer making the lock functions service-role-only and ensuring the Edge Function remains the sole caller; additionally bind release to a unique lock token/owner so an unrelated operation cannot release another operation's lock.
- Set an explicit safe search_path on both lock functions and schema-qualify all references.
- For get_survey_results, add an authorization/publication check inside the SECURITY DEFINER body; EXECUTE ACL narrowing must match the chosen product contract.

This verification is catalog/definition inspection only. It does not demonstrate a successful external exploit, and no production privileges, definitions, data, or configuration were changed.


## XLSX lock remediation design — proposal only

### Current caller contract

The deployed documents-xlsx-form Edge Function calls try_xlsx_lock(document_id, 45) before workbook writes and release_xlsx_lock(document_id) in a finally block. Both calls use its server-side service-role client. No direct browser call to either RPC was identified in the frontend review. This means the public EXECUTE grants are not needed by the currently inspected application path, but removing them must be validated against every deployed caller and operational script first.

### Proposed replacement contract

Use a new migration and coordinated Edge Function change; do not alter the current production functions in isolation.

1. Add an opaque lock token (UUID) and owner metadata to each lock row. The token must be generated server-side, not supplied by an untrusted browser.
2. Replace acquisition with a service-role-only RPC that atomically acquires an expired/unlocked document row and returns a fresh token only on success. Use a server-defined lease duration or clamp any accepted duration to a narrow documented range; reject null, zero, negative and excessive values.
3. Replace release with a service-role-only RPC taking both document ID and lock token. Delete/update only when both match. A stale operation must not release a newer operation's lock.
4. Keep document authorization in the Edge Function before acquisition: resolve the document through the fixed allowlisted file names and require the existing authenticated member/guest identity flow. Do not expose service-role credentials to clients.
5. Set an explicit safe search_path (prefer an empty search_path with fully qualified object references) on each SECURITY DEFINER function. Revoke EXECUTE from PUBLIC, anon and authenticated; grant only service_role.
6. Handle acquisition errors distinctly from contention. On write failure, release only with the token returned by that acquisition. Keep lease expiry as crash recovery.
7. Consider lease renewal only if measured workbook operations can exceed the selected lease; if implemented, renewal must also require the matching token.

### Edge Function change outline

- acquireLock(docId) should return a token or null, not a boolean.
- Pass the returned token to releaseLock(docId, token) in the finally block.
- Never call release when acquisition returned no token.
- Keep the token in local server memory only; do not return it in HTTP responses or log it.
- Verify the RPC error field as well as data; a failed RPC must not be interpreted as a successful acquisition.

### Test matrix before deployment

- anon and authenticated direct EXECUTE denied for both RPCs.
- service_role can acquire an unlocked document and receives a token.
- concurrent acquisition: exactly one caller succeeds.
- release with wrong token or another document ID does not release the lock.
- release with matching token succeeds; repeated release is harmless.
- expired lock can be reacquired with a new token; old token cannot release the new lock.
- invalid or excessive lease values are rejected/clamped as specified.
- Edge Function releases the exact lock it acquired on success, validation error after acquisition, storage error and unexpected exception.
- existing guest and member form flows still work; no direct client dependency on the old RPC signatures remains.

### Rollout constraint

Implement the replacement RPCs and Edge Function changes together on an isolated test project first. Do not revoke the existing production RPC privileges or deploy either component until all callers, concurrency tests and guest/member regression tests pass. Production changes require separate explicit authorization.

## Survey results policy — decision pending

The live function currently publishes aggregate counts to anon and authenticated callers without checking survey status or manager role. The repository frontend's showResults condition is a UI condition and is not server authorization. No policy decision is inferred here. Before remediation, the product owner must choose one of: (a) public aggregates only for explicitly published surveys, with a small-cohort disclosure rule; (b) authenticated members only; or (c) survey managers/admins only. The chosen rule must be enforced inside the SECURITY DEFINER function and mirrored by EXECUTE ACL. Until then, do not revoke access in production because it may break intended survey publication.


## Token-bound XLSX lock implementation — isolated test validation

Branch: security/xlsx-lock-token-hardening.

The branch now contains:
- Migration `20261221120000_xlsx_lock_token_hardening.sql` adding an operation token and two new service-role-only RPCs.
- `documents-xlsx-form/index.ts` updated to acquire a token and pass the same token to release in both workbook write paths.

Implementation details:
- `acquire_xlsx_lock(uuid, integer)` returns a fresh UUID on success or NULL on contention; lease is restricted to 15–120 seconds.
- `release_xlsx_lock_v2(uuid, uuid)` deletes only the row matching both document ID and lock token and returns a boolean.
- Both new SECURITY DEFINER functions use an empty search_path and fully qualified table references.
- PUBLIC, anon and authenticated EXECUTE are revoked; service_role is granted EXECUTE.
- Legacy RPC ACL cleanup is conditional so the migration also works in a clean environment where the older RPCs are absent. If the legacy functions exist, their PUBLIC/anon/authenticated access is revoked. They are retained for service-role rollback compatibility.
- The Edge Function checks RPC errors and only releases when acquisition returned a token.

Isolated test project validation:
- The test project did not contain `public.xlsx_write_locks`; a minimal empty fixture table with the expected two legacy columns was created in the test project only.
- The migration then applied successfully to the test project.
- A test acquisition returned a token; release with a different token returned false; release with the matching token returned true.
- Catalog verification confirmed both new functions are SECURITY DEFINER, have empty search_path, deny EXECUTE to anon and authenticated, and allow EXECUTE to service_role.
- No production database or deployed Edge Function was changed.

Limitations still open:
- No Deno type-check/build or automated Edge Function test was run in this environment.
- No concurrent multi-session contention test was run; the upsert path is designed to serialize on the document primary key but still needs a concurrency test.
- The test project did not have the full XLSX application schema or documents; validation covered the lock table and RPC contract only.
- The migration file was added through the repository API because a local Supabase CLI workspace was not available. Before merge, run `supabase migration new`/local migration workflow and `supabase db advisors` in the repository's normal development environment, then reconcile the generated migration naming/history as needed.
- Keep the existing deployed Edge Function and production RPCs untouched until the updated function is tested end-to-end on the isolated project.


### Additional contention check — sequential calls (2026-12-21)

On the isolated Supabase test project, a single SQL statement called the acquisition RPC twice for the same fixture document before releasing the first lock:
- First acquisition succeeded.
- Second acquisition was blocked and returned NULL.
- Release using the first acquisition token succeeded.

This confirms the RPC's basic occupied-lock behavior in a sequential call sequence. It is **not** a multi-session concurrency test and does not replace the pending simultaneous-session test. No production project or deployed Edge Function was touched.

### CI/test harness inspection

The repository's .github/workflows/deno.yml runs deno lint supabase/functions and deno test -A supabase/functions on pushes and pull requests targeting main. The package.json has no Deno-specific script. No local Deno runtime or project checkout was available in this session, so no type-check, lint, or automated test result is claimed for this branch. A PR has not been opened and the workflow has not been triggered for this branch.


### Deno unit-test scaffold — pure validation helpers

Added `documents-xlsx-form/validation.ts` and `validation_test.ts`, then changed the Edge Function to import the shared `norm`, `parseDateInput` and `MEETING_SHEET_RE` helpers. The tests cover accent/apostrophe/dash normalization, nullish input handling, ISO date parsing and meeting-sheet naming. The handler retains the same helper behavior; this is a first testable seam, not yet coverage of HTTP identity, storage, workbook writes or lock-release paths.

The repository Deno workflow will discover the new test file through `deno test -A supabase/functions`. It has **not** been run in this session; no passing CI or runtime result is claimed. The branch remains isolated and no function has been deployed.


Date validation was tightened in the extracted helper: syntactically ISO-shaped but impossible calendar dates (for example 30 February or an invalid month) now return `null`. Tests include leap-year acceptance and non-leap-year rejection. This is a deliberate validation improvement; the Deno suite still requires execution in CI or a Deno-enabled environment.


### Review complémentaire — durée de bail et écriture XLSX

Revue statique de `documents-xlsx-form/index.ts` et de la migration, sans exécution de l'Edge Function :

- Les deux parcours (`epSubmit` et `sondageSubmit`) acquièrent un bail fixe de **45 secondes**.
- Le bail n'est ni renouvelé pendant le téléchargement, le traitement ExcelJS et l'upload, ni vérifié atomiquement au moment de l'écriture Storage.
- Si une opération dépasse 45 secondes, une seconde requête peut acquérir le verrou expiré. La première requête peut ensuite poursuivre et téléverser son ancien classeur après la seconde : le verrou à jeton empêche un ancien propriétaire de libérer le nouveau verrou, mais **n'empêche pas à lui seul une écriture tardive dans Storage**.
- Le `finally` libère correctement avec le jeton acquis, y compris après une exception, mais cela ne résout pas le scénario d'expiration en cours d'opération.
- `saveWorkbook` téléverse le classeur puis met à jour `documents.file_size/updated_at`. Si cette seconde mise à jour échoue, l'erreur est seulement journalisée ; le fichier peut donc être enregistré avec des métadonnées obsolètes.

**Risque prioritaire avant fusion/déploiement :** l'expiration du bail pendant une écriture peut permettre une perte de mise à jour (écrasement par un classeur plus ancien). La durée de 45 secondes n'est pas justifiée par une mesure de durée maximale dans les éléments disponibles.

**Remédiation à concevoir et tester avant toute mise en production :**
1. Ajouter une RPC de renouvellement atomique du bail, conditionnée par le couple document_id + lock_token, et renouveler suffisamment tôt pendant les opérations longues ; rejeter toute opération dont le renouvellement échoue.
2. Ajouter un contrôle du jeton juste avant l'upload comme défense complémentaire. Ce contrôle seul ne supprime toutefois pas la course entre la vérification et l'upload.
3. Étudier une stratégie de fencing/versionnement qui empêche réellement un écrivain périmé de remplacer une version plus récente dans Storage, ou sérialiser l'écriture via un mécanisme transactionnel adapté.
4. Rendre explicite le traitement d'échec de la mise à jour des métadonnées après upload et ajouter des tests d'échec/expiration.

**Statut :** constat issu de la revue statique ; aucun scénario de perte de données n'a été reproduit. Aucun code de production, déploiement ou configuration Supabase n'a été modifié.


### Inventaire des consommateurs de `documents.file_path` — branche dédiée

Inspection statique du code de la branche `security/xlsx-lock-token-hardening` (sans exécution) :

- `documents-xlsx-form` résout les deux classeurs par nom, télécharge via `storage.from("documents").download(doc.file_path)`, puis téléverse par-dessus le même chemin avec `upsert: true`.
- `src/pages/DocumentsUtiles.tsx` lit `file_path` pour construire une URL publique du bucket `documents`.
- `src/pages/MesDocuments.tsx` utilise `file_path` pour les URLs signées et la suppression du fichier Storage.
- `src/pages/EspaceDocuments.tsx` affiche les actions de formulaire XLSX selon `file_name`; il ne constitue pas un registre complet des lecteurs du chemin.
- `supabase/functions/documents-kdrive` utilise aussi `file_path`, mais pour les documents dont `storage_provider` est KDrive.
- `supabase/functions/upload-user-document` crée des chemins de stockage pour les documents utilisateurs.

**Conséquence de conception :** changer `documents.file_path` vers un chemin versionné peut impacter les URLs publiques, les URLs signées, les suppressions, les téléchargements et les intégrations KDrive si le changement n'est pas strictement limité aux documents Supabase concernés. Un schéma de versionnement ne peut donc pas être introduit uniquement dans l'Edge Function XLSX sans audit et adaptation coordonnée de tous les lecteurs/écrivains.

**Recommandation retenue pour la suite :** ne pas modifier `file_path` globalement à ce stade. Étudier une solution ciblée pour les deux classeurs XLSX, avec un champ/versionnement dédié ou un mécanisme de publication contrôlée, et inventorier les consommateurs exacts des deux noms de fichiers avant migration. Le renouvellement du bail doit être token-bound ; toute perte de bail doit faire échouer le traitement avant publication. Une simple vérification du jeton suivie d'un upload sur le chemin partagé reste vulnérable à une course entre vérification et upload.

**Limites :** la recherche de code GitHub utilisée pour cet inventaire porte sur le contenu indexé du dépôt par défaut ; les constats cités proviennent des fichiers explicitement lus sur la branche dédiée. Aucun changement de code, de stockage, de base de données ou de production n'a été effectué dans cette étape.


### Conception proposée — publication versionnée et verrou clôturé par jeton

L'inventaire confirme que les lecteurs ordinaires de documents Supabase consultent déjà `documents.file_path` au moment du téléchargement. Cela permet une publication versionnée ciblée sans modifier leurs mécanismes : le chemin courant reste dans `documents.file_path`, mais il ne change qu'après une publication atomique réussie. Les lignes KDrive restent hors périmètre.

#### Cycle d'écriture proposé

1. Identifier le document XLSX par son nom et son fournisseur, puis acquérir le verrou.
2. **Relire la ligne `documents` après acquisition** : la résolution initiale ne doit pas servir de référence si une autre opération a terminé juste avant l'acquisition.
3. Télécharger le chemin courant, traiter le classeur en mémoire.
4. Renouveler périodiquement le bail via une RPC qui exige le même `document_id`, le même `lock_token` et un bail encore valide. Un bail expiré ne doit jamais être ressuscité.
5. Téléverser le résultat vers un chemin immuable unique, par exemple `xlsx-versions/<document-id>/<operation-token>.xlsx`, avec `upsert: false`.
6. Appeler une RPC de publication transactionnelle qui :
   - vérifie que le verrou appartient encore au jeton et n'est pas expiré ;
   - met à jour `documents.file_path`, `file_size` et `updated_at` dans la même transaction ;
   - ne publie rien si le verrou n'est plus détenu.
7. Libérer le verrou avec le jeton exact dans `finally`. En cas de perte du bail ou d'échec de publication, le chemin temporaire reste non référencé et pourra être nettoyé par une tâche dédiée.

#### Garanties et limites

- Le stockage versionné empêche une opération tardive d'écraser directement le fichier actuellement publié.
- La publication du pointeur DB est le point de linéarisation : une opération ne peut publier que si son jeton détient encore un bail valide au moment de la transaction.
- Les lecteurs qui résolvent `documents.file_path` obtiennent soit l'ancienne version, soit la nouvelle ; ils ne voient pas un upload partiel.
- Les téléchargements déjà engagés sur l'ancien chemin continuent de fonctionner tant que les anciennes versions ne sont pas supprimées.
- La suppression des versions obsolètes doit être différée et tenir compte des téléchargements en cours ; elle ne doit pas être couplée à la publication.
- Il faut vérifier que le bucket `documents` accepte les chemins de versions et que les politiques Storage n'imposent pas de convention de chemin spécifique. Aucun nettoyage automatique ne doit être ajouté avant définition d'une durée de rétention et d'un mécanisme sûr.

#### Changements techniques nécessaires avant implémentation

- RPC `renew_xlsx_lock` : renouvellement conditionnel, sans reprise d'un bail expiré.
- RPC `publish_xlsx_document_version` : vérification du jeton et mise à jour atomique de la ligne `documents`.
- Ajuster `acquire_xlsx_lock` / `release_xlsx_lock_v2` pour garantir que le verrou expiré ne peut pas publier.
- Dans l'Edge Function, déplacer la lecture de la ligne document après acquisition, introduire le heartbeat, écrire sous chemin unique et publier par RPC.
- Gérer les deux parcours (EP et sondage) avec le même service de verrou/publication.
- Ajouter des tests SQL de transitions (renouvellement valide, jeton erroné, bail expiré, publication refusée après expiration, publication acceptée sous bail valide) et tests Deno des chemins d'erreur/arrêt.
- Ajouter un processus de nettoyage séparé uniquement après avoir fixé une politique de rétention et validé les permissions Storage.

**État : conception uniquement.** Aucun code ni migration n'a été modifié pour cette conception. Les politiques Storage, le comportement exact du bucket et la faisabilité d'une vraie concurrence multi-session restent à valider sur le projet de test avant toute proposition de déploiement.


### Prototype RPC de renouvellement/publication — validation isolée sur projet Supabase Test

Un prototype SQL a été installé et exercé sur le projet Supabase de test uniquement.

Fonctions prototypées :
- `renew_xlsx_lock(document_id, lock_token, seconds)` : renouvelle uniquement si le document, le jeton correspondent et le bail est encore valide ; durée acceptée 15–120 secondes.
- `publish_xlsx_document_version(document_id, lock_token, file_path, file_size)` : modifie `documents.file_path`, `file_size`, `updated_at` uniquement si le jeton détient encore un bail non expiré ; le chemin doit respecter `xlsx-versions/<document-id>/<lock-token>.xlsx`.
- Exécution révoquée pour `PUBLIC`, `anon`, `authenticated`, accordée à `service_role`.

**Résultats des tests SQL isolés :**
- renouvellement avec mauvais jeton refusé ;
- renouvellement avec bon jeton accepté ;
- publication avec mauvais jeton refusée ;
- publication avec bon jeton acceptée et pointeur vérifié ;
- renouvellement après expiration refusé ;
- publication après expiration refusée.

Les tests ont été exécutés dans un bloc transactionnel de test et les lignes temporaires créées ont été supprimées.

**Limite importante du projet Test :** la table `public.documents` n'existe pas dans son schéma. Une table fixture minimale `public.documents(id, file_path, file_size, updated_at)` a donc été créée sur ce projet isolé pour tester le contrat de la RPC. Elle ne représente pas le schéma complet de production et ne valide ni les contraintes réelles, ni les politiques Storage, ni les consommateurs applicatifs. Le projet Test conserve cette table fixture vide et les deux fonctions prototypes. Aucun objet n'a été créé dans Storage.

**État du dépôt :** aucune migration n'a encore été créée ou appliquée dans le dépôt. Le prototype SQL n'est pas encore intégré à l'Edge Function. Il faut d'abord intégrer le code d'application, prévoir le heartbeat pendant les phases longues (téléchargement, traitement, sérialisation et upload), et effectuer des tests multi-session réels. La publication doit intervenir après l'upload du chemin immuable ; un échec de publication doit laisser l'ancien chemin courant inchangé.

**Réserve de sécurité :** la fonction de publication effectue un UPDATE conditionné par EXISTS sur le verrou dans la même instruction SQL. Avant de figer la migration, renforcer/valider explicitement le verrouillage transactionnel de la ligne de verrou (par exemple `SELECT ... FOR UPDATE`) afin d'empêcher qu'une libération/réacquisition concurrente se glisse entre la vérification et la mise à jour. Le prototype ne prétend donc pas encore démontrer une garantie de fencing en concurrence multi-session.


### Renforcement transactionnel du fencing — prototype sur Supabase Test

Le prototype de `publish_xlsx_document_version` a été renforcé :
- verrouille la ligne `xlsx_write_locks` correspondante avec `SELECT ... FOR UPDATE` ;
- vérifie le jeton et l'expiration après obtention du verrou de ligne ;
- utilise `clock_timestamp()` plutôt que `now()` pour évaluer/mettre à jour les échéances, afin d'éviter l'horodatage figé au début d'une transaction qui aurait attendu un verrou ;
- met à jour le pointeur `documents` dans la même transaction SQL.

La RPC `renew_xlsx_lock` a également été ajustée pour employer `clock_timestamp()` lors du contrôle et du renouvellement.

**Vérifications réalisées sur Supabase Test :**
- publication sous jeton valide acceptée et pointeur vérifié ;
- publication après expiration refusée ;
- catalogue : les deux fonctions sont SECURITY DEFINER, `search_path=""`, EXECUTE refusé à anon/authenticated et accordé à service_role.

**Interprétation de la sérialisation :** le verrou de ligne maintenu pendant la transaction de publication sérialise la publication avec les opérations qui modifient/suppriment la même ligne de verrou. Une acquisition concurrente via l'UPSERT attendra la fin de la transaction puis réévaluera la condition d'expiration. Cela doit encore être confirmé par un vrai test à deux sessions simultanées ; aucun test multi-session n'a été exécuté ici.

**Limites restantes :**
- le schéma `documents` du projet Test est une fixture minimale, pas le schéma réel ;
- aucun test Storage n'a été réalisé ;
- l'Edge Function n'appelle pas encore ces RPC et ne réalise pas encore le versionnement ;
- aucun heartbeat n'a été ajouté au code applicatif ;
- aucun test Deno, typecheck ou E2E n'a été exécuté ;
- le prototype SQL n'est pas encore dans une migration versionnée du dépôt.

Aucun changement n'a été appliqué au projet Supabase principal ou à la production.


### Audit Storage pour le versionnement XLSX — lecture seule

Inspection des politiques et métadonnées du projet Supabase principal (aucune écriture) :

- Le bucket `documents` existe et est configuré **public**.
- Le bucket n'a pas de limite de taille ni de restriction MIME déclarée.
- La lecture Storage des objets `documents` est autorisée aux utilisateurs authentifiés ; le caractère public du bucket permet également l'accès public direct aux objets.
- Les politiques d'INSERT et UPDATE du bucket `documents` ciblent les rôles élevés `admin`, `representant` et `gestionnaire_documents`, et les politiques DELETE autorisent ces rôles ou le propriétaire du chemin courant.
- Aucun objet sous `xlsx-versions/` n'existe actuellement.

L'Edge Function `documents-xlsx-form` utilise le client `service_role` côté serveur pour download/upload et accès DB. Les appels Storage effectués par ce client contournent les politiques RLS Storage ; il n'est donc pas nécessaire d'élargir les politiques utilisateur pour permettre à la fonction de créer des versions immuables. La skill Supabase rappelle qu'un `upsert` nécessite INSERT + SELECT + UPDATE ; la stratégie versionnée doit au contraire employer `upsert: false` et un chemin unique, afin d'éviter l'écrasement d'un objet existant.

**Point de sécurité à résoudre avant activation :** le bucket `documents` étant public, un chemin `xlsx-versions/<id>/<token>.xlsx` serait publiquement téléchargeable si l'URL est connue. Le caractère aléatoire du token n'est pas une politique d'accès. Il faut donc décider si le bucket doit rester public et si les versions historiques peuvent l'être, ou basculer vers un bucket privé avec adaptation contrôlée des lecteurs et de leurs URL. Aucune politique ni visibilité du bucket n'a été modifiée.

**Conclusion :** l'upload serveur vers un chemin versionné peut techniquement utiliser `upsert: false` avec le client de service, sans ajouter de policy Storage. Toutefois, la confidentialité des versions historiques doit être clarifiée avant toute implémentation active. Le test Storage isolé n'a pas été lancé : le projet Test ne reproduit pas encore les buckets et policies de production.


### Politique de rétention — proposition conservatrice, non activée

Le versionnement ne doit pas déclencher de suppression automatique tant que le modèle de confidentialité et les consommateurs de fichiers n'ont pas été validés.

Proposition de cycle de vie, à valider avant implémentation :

1. **Version courante** : le seul objet désigné par `documents.file_path` est considéré comme courant. Il ne doit jamais être supprimé par le nettoyage.
2. **Versions précédentes** : conservation pendant 30 jours après leur remplacement, afin de permettre une restauration opérationnelle limitée.
3. **Fenêtre de sécurité** : avant suppression, vérifier dans une transaction/lecture cohérente que le chemin n'est référencé par aucune ligne `documents`, puis attendre une marge supplémentaire de 24 heures pour éviter de perturber un lecteur ayant récupéré le chemin juste avant la publication.
4. **Nettoyage** : tâche serveur dédiée, idempotente et limitée à un préfixe strict `xlsx-versions/`; ne jamais parcourir/supprimer les autres documents du bucket.
5. **Échec partiel** : si la vérification DB ou la suppression Storage échoue, conserver l'objet et journaliser un identifiant d'opération non sensible. Ne jamais supprimer d'abord le pointeur DB.
6. **Traçabilité** : enregistrer les résultats du nettoyage (objets examinés/supprimés/ignorés/erreurs) sans exposer de jetons d'accès ni d'URL signées.

**Point de confidentialité bloquant :** le bucket actuel `documents` est public. Toute version archivée placée dans ce bucket restera accessible publiquement pendant sa période de rétention, si son chemin est connu. Une durée de rétention plus courte ne remplace pas un contrôle d'accès. Avant de coder le stockage historique, le choix recommandé est d'utiliser un bucket d'archives privé dédié, puis de vérifier les impacts sur les éventuels besoins de restauration et les opérations serveur. Ne pas basculer le bucket `documents` existant en privé dans ce chantier : cela pourrait casser les lecteurs publics déjà en place.

**Aucune durée de rétention n'est encore approuvée par le produit.** Les 30 jours + 24 heures constituent une proposition de conception uniquement ; aucun cron, job de nettoyage, bucket ou objet Storage n'a été créé.


### Décision produit — bucket privé dédié aux archives XLSX

Le choix est confirmé : créer un bucket privé dédié nommé `documents-archives`. Le bucket public existant `documents` ne doit pas être rendu privé ni modifié globalement.

Cette décision fixe la cible de confidentialité, mais **n'autorise pas encore la création du bucket sur Supabase ni un déploiement**.

#### Architecture cible à valider en préproduction

- Les deux classeurs courants restent servis depuis le bucket public `documents`, afin de préserver les lecteurs et URL publiques existants.
- À chaque publication, l'ancienne version courante est copiée côté serveur vers `documents-archives`, sous un chemin immuable et déterministe lié au document et à l'opération.
- Le nouveau classeur est téléversé sous un nouveau chemin immuable dans `documents` (pas d'écrasement du chemin partagé, `upsert: false`).
- La RPC de publication vérifie le bail et son jeton sous verrou transactionnel, puis met à jour `documents.file_path` et les métadonnées de version dans une même transaction. Elle ne publie jamais un chemin non conforme.
- Les archives ne sont jamais accessibles aux clients ordinaires. L'Edge Function serveur utilise son client privilégié pour copier/télécharger les archives, et aucune policy publique ou authentifiée ne sera ajoutée au bucket privé.
- Les archives ne sont supprimées qu'après la période de conservation approuvée, avec vérification qu'elles ne sont pas la version courante et qu'aucune référence métier ne les protège.

#### Ordre d'opérations et reprise sur incident

1. Acquérir le verrou, relire la ligne du document et télécharger le classeur courant.
2. Renouveler le bail pendant les phases longues ; toute perte de bail interrompt le traitement.
3. Produire le nouveau classeur en mémoire.
4. Copier l'ancien fichier courant vers le bucket privé, avec une clé d'archive unique.
5. Téléverser le nouveau fichier vers un chemin unique du bucket public, sans upsert.
6. Publier atomiquement le nouveau chemin et enregistrer la référence de l'archive.
7. Si la publication échoue, l'ancien chemin courant reste inchangé ; les objets non référencés sont traités ultérieurement par un nettoyage contrôlé, jamais supprimés à chaud.

Une table de métadonnées d'archives (document, ancien chemin, chemin privé, date d'archivage, opération) est à prévoir pour permettre la rétention et l'audit sans exposer le contenu privé. Le schéma exact doit être établi à partir du schéma réel de production avant migration.

#### Décisions restant ouvertes

- La durée de conservation proposée de 30 jours et la marge de sécurité de 24 heures restent à approuver séparément.
- Il faut confirmer si une restauration d'archive sera nécessaire et quels rôles métier pourront la demander.
- Le nettoyage automatique reste désactivé jusqu'aux tests d'idempotence, de référence et de reprise.

#### Compatibilité et risques

Le versionnement natif Storage annoncé en public alpha le 1er décembre 2026 n'est pas retenu pour cette architecture : il ne remplace pas le cloisonnement entre bucket public et archives privées. Le mécanisme explicite de copie vers un bucket privé est retenu pour conserver une frontière de confidentialité claire.

**État : décision d'architecture enregistrée ; aucune migration, aucun bucket, aucun objet Storage, aucun changement d'Edge Function et aucune modification du projet Supabase principal ou du projet Test n'ont été effectués à cette étape.**


### Vérification du schéma réel avant intégration (lecture seule)

Inspection en lecture seule du projet Supabase principal le 22 décembre 2026 :

- `public.documents.id` est bien un UUID ; `file_path` et `file_name` sont NOT NULL ; `file_size` est un entier ; `updated_at` est NOT NULL ; `storage_provider` et `is_archived` sont présents.
- `public.xlsx_form_submissions` existe avec `document_id`, `kind`, `payload`, `submitted_by`, `submitter_name` et `created_at`.
- `public.xlsx_write_locks` existe, mais le relevé de colonnes du projet principal ne montre que `document_id` et `locked_until` : la colonne `lock_token` n'y est pas encore présente. Le durcissement du verrou n'est donc pas appliqué au projet principal.
- Le bucket `documents` a été confirmé public lors de l'audit Storage précédent.

Le projet Supabase Test utilisé pour les prototypes ne contient pas le schéma réel `public.documents` ni `public.xlsx_form_submissions` ; il ne constitue donc pas encore une préproduction représentative. Les tables fixtures créées pour les essais précédents ne suffisent pas à valider une migration complète.

#### Garde-fous avant de poursuivre le code

- Reconstituer le schéma de test par une méthode contrôlée et sans données personnelles, puis rejouer les migrations dans leur ordre réel.
- Créer la migration avec `supabase migration new` via la CLI du dépôt ; cette session ne dispose pas d'un terminal/CLI Supabase utilisable pour générer et vérifier le fichier de migration. Ne pas inventer un nom de migration ni contourner l'historique.
- Dans cette migration, ajouter la table de métadonnées d'archives avec RLS activée et aucun accès direct `anon`/`authenticated`, ainsi que les RPC réservées au rôle serveur. Les fonctions doivent valider les chemins, le document cible, le jeton et le bail ; elles ne doivent pas accepter un chemin arbitraire.
- Créer `documents-archives` privé uniquement sur l'environnement de test après préparation du schéma et des policies ; aucune policy client ne doit ouvrir l'accès au bucket.
- Adapter l'Edge Function pour renouveler le bail, archiver l'ancien objet et téléverser une nouvelle version sous chemin unique avant publication transactionnelle. Interrompre le traitement dès que le renouvellement échoue.
- Vérifier les advisors et les politiques Storage avant toute validation d'intégration.

**État de cette étape :** le schéma de production a été consulté en lecture seule et les prérequis réels sont documentés. Aucun changement de schéma, aucun bucket ni objet Storage n'a été créé sur le projet principal ou le projet Test. L'intégration applicative reste bloquée jusqu'à la disponibilité d'un environnement de test représentatif et de la CLI de migration.


### État réel de l'environnement Supabase Test — contrôle du 22 décembre 2026

Un nouvel inventaire en lecture seule confirme que le projet Test n'est toujours pas une copie représentative du schéma de production :

- Tables publiques présentes : `contact_messages`, `documents`, `formation_requests`, `newsletter_resubscription_requests`, `newsletter_subscribers`, `public_submission_events`, `user_roles`, `xlsx_write_locks`.
- `public.documents` est une fixture minimale : seulement `id`, `file_path`, `file_size`, `updated_at`. Elle ne reproduit pas les colonnes métier de production (`title`, `file_name`, `storage_provider`, archivage, etc.).
- `public.xlsx_write_locks` contient `lock_token`, mais `public.xlsx_form_submissions` est absente.
- Les prototypes de RPC sont présents dans le projet Test ; les essais précédents restent limités à des fixtures et à des appels SQL séquentiels.

Les Security Advisors du projet Test signalent également des alertes qui ne doivent pas être ignorées :
- 6 fonctions `SECURITY DEFINER` exécutables par `anon` et 6 par `authenticated` (fonctions de garde de formulaires, `has_role`, `rls_auto_enable`, `unsubscribe_newsletter`). Certaines peuvent être intentionnelles, mais chaque droit doit être justifié par son contrat d'accès et comparé à la production.
- 5 tables avec RLS activée sans policy : `documents`, `newsletter_resubscription_requests`, `public_submission_events`, `user_roles`, `xlsx_write_locks`. L'absence de policy bloque normalement les accès via les rôles soumis à RLS ; ce constat doit être rapproché des usages service-role et des attentes applicatives, pas corrigé à l'aveugle.

#### Décision de préparation

Ne pas ajouter artificiellement des tables métier minimales sur Test pour simuler le schéma complet. La voie reproductible recommandée est de reconstituer un environnement local à partir d'une baseline de schéma complète et versionnée, puis de rejouer toutes les migrations dans l'ordre avec Supabase CLI v3, en alimentant uniquement des données synthétiques. Le schéma Auth/Storage et les policies personnalisées doivent être inclus après examen ; aucun dump de données de production ne doit être réutilisé.

La documentation Supabase confirme que le workflow local s'appuie sur les migrations versionnées et un seed synthétique ; le reset local rejoue les migrations et le seed. Attention au breaking change CLI v3 : les commandes DB ciblent le local par défaut, et une action distante nécessite explicitement `--remote`. Ne pas exécuter de reset distant sur Test ou Production dans ce chantier.

**Limite opérationnelle :** l'environnement d'exécution actuel ne fournit pas de terminal/CLI Supabase permettant de lancer `supabase --version`, `supabase migration new`, `supabase db pull` ou `supabase db reset`. Aucune migration n'a donc été créée et aucun schéma n'a été modifié. La suite exige un espace de travail local avec le dépôt, Docker et une version CLI épinglée ; les étapes exactes doivent être vérifiées avec `supabase --help` et les sous-commandes correspondantes avant exécution.

Sources de référence : workflow local Supabase et migration CLI v3 (breaking change du ciblage local par défaut).


### Préparation concrète du dépôt pour un environnement local reproductible

Inspection du dépôt sur la branche de travail :

- `supabase/config.toml` existe, mais son `project_id` pointe sur le projet Supabase principal. Toute commande CLI doit donc être explicitement limitée au local ; ne pas lancer de commande distante depuis cette configuration sans contrôle de cible.
- Aucun `supabase/seed.sql` ni `supabase/seed/seed.sql` n'existe actuellement.
- `package.json` ne déclare pas la CLI Supabase dans les dépendances de développement. Le projet exige Node.js `>=22 <23`.
- Le dossier migrations contient une longue suite de migrations historiques ; il comporte aussi au moins un chemin de migration non standard avec un espace initial dans son nom. Cette anomalie doit être examinée avant d'automatiser un reset complet, car le tri et le chargement CLI doivent être vérifiés.
- La documentation Supabase recommande une baseline de schéma complète, un seed synthétique et une validation par `supabase start` puis `supabase db reset`. Pour le schéma déjà existant, elle décrit `supabase db pull` pour établir la baseline, puis un examen manuel des SQL générés. Les schémas Auth/Storage personnalisés et policies doivent être récupérés séparément si nécessaire.
- La CLI v3 est désormais local-first pour les commandes DB ; la cible distante requiert `--remote`. Le guide de migration CLI v3, mis à jour le 16 décembre 2026, confirme ce comportement. Les migrations locales doivent donc être exécutées avec une cible locale explicite et vérifiée.

#### Plan d'exécution dès qu'un poste de travail est disponible

1. Cloner la branche dédiée dans un environnement isolé avec Node 22, Docker et une version CLI Supabase épinglée.
2. Examiner `supabase/config.toml`, le nommage/tri de toutes les migrations, les extensions et les rôles requis ; corriger les anomalies dans une PR dédiée après revue.
3. Établir la baseline depuis le schéma distant en lecture seule, sans exporter de données utilisateur ; inspecter chaque migration générée et comparer les objets couverts.
4. Capturer séparément les personnalisations Auth/Storage pertinentes et leurs policies ; configurer le bucket privé local `documents-archives` sans données de production.
5. Écrire un seed entièrement synthétique (utilisateurs de test et documents fictifs), sans secrets ni données personnelles.
6. Lancer le stack local, puis un reset local complet ; vérifier la chaîne de migrations, les fonctions, triggers, policies et bucket.
7. Exécuter les advisors locaux et comparer leurs résultats aux constats du projet Test.
8. Seulement après cette validation, préparer la migration d'archives XLSX et les tests Edge Function.

**Limite de cette session :** aucun terminal, Docker ou exécuteur CLI n'est disponible via les connecteurs actifs. Je ne peux donc pas cloner le dépôt, lancer `supabase --version`, inspecter le tri réel sur disque, démarrer Postgres local ou certifier un reset. Je n'ai pas tenté de simuler ces validations par des requêtes SQL sur un projet hébergé.

**Aucune modification de base de données, bucket, objet Storage ou Edge Function n'a été effectuée.**


### Inventaire exact des noms de migrations — branche de travail

Un inventaire du répertoire GitHub `supabase/migrations` a été effectué en lecture seule le 22 décembre 2026 :

- Nombre de fichiers SQL recensés : 58.
- Fichier(s) non conforme(s) au motif attendu `YYYYMMDDHHMMSS_description.sql` : ` 20260503000000 create contact messages`, `20260108111046_a4aa0ca9-59ce-48b6-9f85-0593b03640bd.sql`, `20260110010308_c24bf82e-436b-400e-8977-028eb2835337.sql`, `20260114214148_344c37d0-8534-4f74-9cfc-38557eeebeee.sql`, `20260430153000_create_site_content.sql`, `20260508120000_create_permanences.sql`, `20260509100000_create_surveys.sql`, `20260509200000_create_newsletter.sql`, `20260509220000_create_reclamations.sql`, `20260518235900_add_has_any_role.sql`, `20260519233000_fix_reclamations_admin_roles.sql`, `20260519234500_reclamation_notifications.sql`, `20260520000000_create_reclamations_safe.sql`, `20260520120000_survey_external_email_verification.sql`, `20260520120001_create_pv_documents.sql`, `20260627120000_restrict_pv_documents_to_authenticated.sql`, `20260706120000_add_gestionnaire_documents_role.sql`, `20260706120100_documents_archive_and_permissions.sql`, `20260706130000_documents_public_read.sql`, `20260706140000_documents_storage_provider.sql`, `20260706150000_documents_storage_provider_kdrive.sql`, `20260706160000_kdrive_oauth_tokens.sql`, `20260706170000_drop_kdrive_oauth_tokens.sql`, `20260715120000_add_cr_document_category.sql`, `20260719120000_create_user_documents.sql`, `20260723095800_add_document_folders.sql`, `20260723232809_create_upload_diagnostics.sql`, `20261004092500_secure_newsletter_unsubscribe.sql`, `20261022190000_create_admin_permissions.sql`, `20261022200000_add_utilisateur_ia_role.sql`, `20261022210000_ensure_utilisateur_ia_role.sql`, `202611060002_add_popup_newsletter_toggle.sql`, `20261114120000_create_formation_portal.sql`, `20261114160000_create_permanence_demandes.sql`, `20261121213000_security_hardening.sql`, `20261123190000_create_onlyoffice_permissions.sql`, `20261126120000_create_chat_feedback.sql`, `20261126143000_recherche_pv_pertinence.sql`, `20261126161500_pv_document_chunk_counts.sql`, `20261126170000_pv_access.sql`, `20261126180000_avent_reminders.sql`, `20261126210000_avent_progress.sql`, `20261126230000_avent_pseudo.sql`, `20261126235000_avent_contact.sql`, `20261127010000_handle_new_user_oauth_metadata.sql`, `20261127090000_recherche_pv_booleenne.sql`, `20261127140000_pv_documents_storage_update.sql`, `20261127160000_avent_classement.sql`, `20261127180000_avent_pseudo_obligatoire.sql`, `20261127190000_avent_code_reprise.sql`, `20261130100000_avent_admin_stats.sql`, `20261201000000_add_whatsapp_notification_preferences.sql`, `20261202000000_create_whatsapp_notifications_log.sql`, `20261203200000_document_access_codes.sql`, `20261203210000_xlsx_form_tables.sql`, `202612170001_atomic_external_survey_votes.sql`, `202612170002_survey_code_rate_limits.sql`, `20261221120000_xlsx_lock_token_hardening.sql`.
- Le fichier non standard commence par un espace et n'a pas de suffixe `.sql` dans son nom. Il ne faut pas le renommer sans vérifier son contenu, sa date logique et son éventuelle présence dans l'historique `supabase_migrations.schema_migrations` des environnements déployés.
- L'ordre lexical des noms doit être comparé à l'historique de migrations appliquées avant toute correction ; le tri du dépôt seul ne prouve pas l'ordre d'exécution effectif.

**Recommandation :** traiter ce fichier comme une anomalie de migration distincte du chantier XLSX. Vérifier son contenu, son empreinte et son état dans les environnements ; si déjà appliqué, préserver l'identifiant historique et utiliser une migration corrective au nom valide plutôt que renommer rétroactivement. S'il n'a jamais été appliqué, corriger son nom dans une PR dédiée après validation de la CLI et du pipeline CI.

Aucune migration n'a été renommée, supprimée ou appliquée à cette étape.


### Analyse du fichier de migration au nom atypique — 22 décembre 2026

Fichier examiné : `supabase/migrations/ 20260503000000 create contact messages` (SHA Git `9c03af75921761ddbfbced11787bbd1940258b56`).

Contenu :
- crée `public.contact_messages` avec contraintes de longueur et statut ;
- active RLS ;
- autorise INSERT à `anon` et `authenticated` ;
- réserve SELECT/UPDATE/DELETE au rôle admin via `public.has_role` ;
- crée un trigger appelant `public.update_updated_at_column()`.

Contrôles en lecture seule sur le projet Supabase principal :
- `public.contact_messages` existe et ses 11 colonnes correspondent à la structure décrite dans le fichier ;
- l'entrée `20260503000000` et les noms contenant `contact messages` ne figurent pas dans `supabase_migrations.schema_migrations` ;
- la table existante indique donc que le schéma a été créé autrement ou que l'historique de migrations n'est pas synchronisé ; l'absence d'entrée ne permet pas de conclure que la migration n'a jamais été appliquée.
- La fonction de trigger et les politiques n'ont pas encore été comparées à la définition exacte en production.

#### Conclusion et action recommandée

Ne pas renommer ce fichier et ne pas le rejouer automatiquement. Le nom invalide et l'absence d'entrée d'historique, combinés à l'existence de la table, rendent un reset/replay dangereux sans baseline et vérification supplémentaire.

Avant toute correction :
1. comparer la définition complète de la table, ses contraintes, index, triggers et policies avec le SQL du fichier ;
2. vérifier l'historique de migrations sur chaque environnement cible ;
3. établir si la table a été créée manuellement, par dashboard, ou par une migration non présente dans le dépôt ;
4. décider d'une stratégie de baseline pour le nouvel environnement local.

Aucune modification de migration, table, policy, trigger ou fonction n'a été effectuée. Cette vérification est strictement en lecture seule.


### Comparaison détaillée de `contact_messages` en production — lecture seule

Contrôles effectués le 22 décembre 2026 sur les catalogues PostgreSQL du projet principal.

#### Structure et contraintes

La table possède bien les 11 colonnes attendues par la migration atypique. Les contraintes observées sont :
- clé primaire UUID ;
- statut limité à `non-lu`, `lu`, `repondu` ;
- longueurs maximales : nom 100, email 255, sujet 200, message 2000.

L'index observé est uniquement la clé primaire. Aucun index secondaire sur `created_at`, `status` ou `email` n'est présent. Cela peut affecter les listes/tri et certaines recherches à mesure que le volume croît ; ne pas ajouter d'index sans vérifier les requêtes applicatives et leur plan.

#### RLS et politiques réelles

RLS est activée, non forcée. Les politiques réellement présentes ne correspondent pas au fichier atypique :

- INSERT : `Anyone can send a validated contact message`, accessible à anon et authenticated ; impose le statut initial `non-lu`, l'absence de réponse administrative et un format email de base.
- SELECT : `Staff can read messages`, pour les rôles `admin`, `secretaire`, `representant`, `redacteur`, `tresorier`.
- UPDATE : `Staff can update messages`, mêmes rôles métier.
- DELETE : `Admins can delete messages`, réservé à admin.

Le fichier atypique ne prévoyait qu'une lecture/gestion admin ; il ne décrit donc pas l'état réel actuellement déployé. Ne pas le rejouer, ni l'utiliser comme baseline de vérité.

#### Triggers

Trois triggers sont présents :
- `guard_contact_submission` avant INSERT : appelle `enforce_public_submission_rate('contact', NEW.email, 900, 2)` ;
- `on_new_contact_message` après INSERT : crée une notification pour chaque admin ;
- `update_contact_messages_updated_at` avant UPDATE : actualise `updated_at`.

Les deux premiers triggers appellent des fonctions `SECURITY DEFINER` avec `search_path = public`. C'est un point de revue de sécurité : un schéma `public` modifiable par des rôles non privilégiés peut rendre la résolution des objets plus risquée. Il faut vérifier les privilèges CREATE sur les schémas, les propriétaires et les dépendances des fonctions avant de recommander un durcissement. Aucun changement de search_path ne doit être fait sans analyse, car ces fonctions dépendent d'objets publics.

#### Privilèges SQL

Le relevé `information_schema.role_table_grants` montre des privilèges de table larges pour anon/authenticated, alors que RLS filtre les lignes. Cette défense en profondeur n'est pas idéale : les droits SQL devraient être réduits aux opérations réellement utilisées (INSERT public ; SELECT/UPDATE selon rôle ; DELETE admin), après inventaire des appels applicatifs et vérification des droits hérités de `PUBLIC`. Aucun REVOKE n'a été exécuté.

#### Conclusion

La table existe et son schéma de colonnes/contraintes est proche du fichier, mais les politiques et triggers ont évolué indépendamment. Cela confirme une dérive entre migrations versionnées et production. La baseline devra refléter l'état réel, puis les migrations historiques seront réconciliées explicitement ; le fichier atypique reste un artefact historique à ne pas rejouer.

Points à examiner dans un chantier dédié :
1. vérifier les droits CREATE sur `public`, propriétaires et ACL exactes des fonctions SECURITY DEFINER des triggers ;
2. confirmer les rôles métier autorisés à lire/modifier les messages avec le responsable fonctionnel ;
3. réduire les privilèges de table superflus uniquement après audit des appels frontend/Edge Functions ;
4. évaluer les index secondaires à partir des requêtes réelles ;
5. réconcilier la migration avec l'historique sans altérer rétroactivement les environnements.

Aucune table, policy, fonction, trigger, ACL ou donnée n'a été modifiée.


### Audit des fonctions `SECURITY DEFINER` — constats critiques (lecture seule)

Audit catalogue du projet Supabase principal le 22 décembre 2026. La revue a porté sur les définitions, propriétaires, `search_path`, ACL effectives et exécution possible par `anon`/`authenticated`.

#### Priorité critique — fonctions Avent accessibles sans authentification

Les fonctions suivantes sont dans le schéma exposé `public`, en `SECURITY DEFINER`, et exécutables par `anon` :

- `avent_reset(uuid)` : supprime les lignes de progression du joueur arbitraire fourni en paramètre. Aucun contrôle d'identité ou de propriété n'est visible dans le corps.
- `avent_play(uuid, integer, boolean)` : accepte un `player_id` arbitraire et un résultat `p_correct` fourni par le client ; peut donc enregistrer une réponse déclarée correcte pour un autre identifiant, sous réserve des validations jour/pseudo/banni.
- `avent_set_pseudo(uuid, text)` : peut créer/modifier le pseudo et le code de récupération d'un `player_id` arbitraire ; aucun secret ou preuve de possession du joueur n'est vérifié dans le corps.
- `avent_set_contact(uuid, text)` : peut modifier l'adresse de contact d'un joueur arbitraire.
- `avent_state(uuid)` et `avent_my_rank(uuid)` : exposent les données de profil/progression associées à un identifiant arbitraire ; `avent_state` renvoie notamment le contact.
- `avent_login(text,text)` : vérifie un pseudo et un code de récupération, mais le mécanisme de récupération et sa résistance aux essais doivent être examinés séparément.

Ces constats constituent un **risque élevé de modification non autorisée, falsification de scores, suppression de progression et exposition d'adresses de contact**. Les RPC Avent semblent conçues pour un parcours public sans compte Supabase ; une simple révocation de `anon` casserait ce parcours sans fournir de solution de remplacement. Il faut concevoir une preuve de possession robuste (session serveur/jeton opaque à durée limitée, lié au joueur, ou autre mécanisme vérifiable côté serveur) avant de restreindre ou remplacer ces endpoints. Ne pas considérer le UUID comme un secret.

#### Priorité élevée — exposition d'informations de rôle et de sondages

- `get_user_role(uuid)`, `has_role(uuid, enum)` et `has_any_role(uuid, enum[])` sont exécutables par `anon` et `authenticated`, acceptent un identifiant arbitraire et lisent `user_roles` via `SECURITY DEFINER`. Elles permettent au minimum de sonder les rôles d'autres utilisateurs. Les appels frontend/RLS qui en dépendent doivent être inventoriés avant de réduire leur signature ou leur ACL.
- `get_survey_results(uuid)` est accessible à `anon` et `authenticated` et renvoie des agrégats pour tout identifiant de sondage fourni. Il faut confirmer si les résultats sont volontairement publics et si l'état du sondage (ouverture/clôture, visibilité) doit conditionner la réponse.

#### Priorité élevée — RPC XLSX historiques exposées

- `try_xlsx_lock(uuid, integer)` et `release_xlsx_lock(uuid)` sont accessibles à `anon` et `authenticated`.
- `release_xlsx_lock` supprime le verrou de n'importe quel document fourni.
- `try_xlsx_lock` peut créer/renouveler un verrou pour un document arbitraire ; la fonction ne vérifie pas de jeton propriétaire.
- Ces anciennes RPC peuvent compromettre la disponibilité ou la cohérence des écritures XLSX. Le chantier de verrouillage tokenisé prévoit de les révoquer, mais cela doit être testé avec les usages applicatifs et les possibilités de rollback.

#### Fonctions dont l'exposition est mieux contrôlée, mais à durcir

- `assign_role(uuid, user_role)` n'est pas exécutable par anon ; authenticated peut l'appeler, mais le corps exige `has_role(auth.uid(),'admin')` et interdit l'auto-promotion. Son contrôle doit être conservé et testé.
- `enforce_public_submission_rate(...)` est réservé au service_role, mais les fonctions trigger `guard_contact_submission` et `guard_formation_submission` sont exécutables par anon/authenticated sans argument et n'ont pas besoin d'être exposées comme RPC directes.
- `notify_admins_new_message()` est un trigger function avec EXECUTE accordé à PUBLIC par défaut ; elle devrait être révoquée aux rôles API si aucun appel direct n'est requis.
- Plusieurs fonctions utilisent `search_path=public`, et `avent_current_day` / `avent_reset` / RPC XLSX historiques héritent du search_path de session. Le schéma `public` n'accorde actuellement pas CREATE à anon/authenticated/PUBLIC, ce qui réduit un vecteur d'attaque, mais ne remplace pas `search_path = ''` et la qualification complète.
- Les triggers ne nécessitent généralement pas que leurs fonctions soient appelables directement par les rôles API ; l'ACL EXECUTE doit être vérifiée pour les appels SQL directs, tout en préservant les droits nécessaires au propriétaire et au service_role.

#### Méthode de correction recommandée

1. Ne pas appliquer de REVOKE massif : plusieurs RPC publiques sont des contrats fonctionnels (jeu Avent, résultats de sondage, helpers de rôles).
2. Inventorier les appels frontend/Edge Functions et les parcours anonymes, puis définir des contrats de remplacement pour les RPC Avent.
3. Corriger d'abord les opérations mutantes Avent pour qu'elles exigent une preuve de possession validée côté serveur, puis les lectures qui exposent des contacts.
4. Limiter les helpers de rôles à l'identité de l'appelant, ou les déplacer dans un schéma privé et adapter les policies de manière testée.
5. Conditionner les résultats de sondage à la politique métier de visibilité.
6. Révoquer les anciennes RPC XLSX dès que le nouveau flux tokenisé est déployé et vérifié, avec rollback documenté.
7. Remplacer les search_path mutables par `search_path = ''` et qualifier chaque référence, après tests de fonctions/triggers.
8. Exécuter les Security Advisors et tests anon/authenticated/admin après chaque lot.

**Aucune fonction, ACL, trigger ou politique n'a été modifiée.** Ces constats sont des résultats d'audit, pas une preuve d'exploitation active. La priorité est de concevoir les protections sans interrompre les parcours anonymes légitimes.


### Plan de remédiation des RPC Avent — conception sans changement de production

La priorité retenue est de protéger les mutations et les données de contact sans supprimer le parcours de jeu anonyme.

#### Modèle de confiance cible

Un UUID de joueur est un identifiant, pas un secret ni une preuve de possession. Les RPC ne doivent plus accepter un `player_id` arbitraire comme autorisation suffisante.

Proposition de flux :
1. À la création ou à la récupération d'un joueur, le serveur vérifie le code de récupération existant et émet un secret de session aléatoire à forte entropie, distinct du `player_id`.
2. Seul un hash du secret de session est conservé côté base ; le secret brut est remis au navigateur une fois et stocké dans un emplacement adapté au modèle de menace (idéalement cookie HttpOnly via un endpoint serveur si l'architecture le permet).
3. Chaque mutation Avent vérifie côté serveur le hash, l'expiration, la révocation et l'association à un seul joueur. Les paramètres `player_id` fournis par le client sont supprimés ou comparés à l'identité issue de la session.
4. `p_correct` ne doit plus être une valeur de confiance envoyée par le client : la correction doit être calculée côté serveur à partir de la réponse et de la configuration de la question, ou d'un jeton de question signé et à usage unique.
5. Les fonctions de lecture retournent uniquement les données nécessaires au joueur authentifié par cette session. L'adresse de contact n'est jamais incluse dans l'état public ; sa lecture ou sa modification nécessite une vérification distincte.
6. Les fonctions d'administration exigent un rôle vérifié côté serveur et ne réutilisent pas le jeton joueur.

Le code de récupération existant doit être audité (stockage, entropie, limitation d'essais, comparaison constante, renouvellement, réinitialisation) avant de le conserver comme facteur de récupération. Aucun secret brut ne doit être écrit dans les logs.

#### Lots de migration recommandés

- **Lot A — inventaire fonctionnel :** identifier tous les appels frontend et Edge Functions aux RPC Avent, les structures de stockage navigateur, les usages du code de récupération, et les attentes de données des écrans.
- **Lot B — primitives de session :** table privée de sessions avec hash, expiration, révocation, index et RLS sans accès direct client ; fonctions serveur étroites de création/récupération/validation.
- **Lot C — mutations :** remplacer `avent_play`, `avent_set_pseudo`, `avent_set_contact` et `avent_reset` par des opérations qui dérivent le joueur de la session et valident toutes les entrées. L'opération de score doit calculer la justesse côté serveur.
- **Lot D — lectures :** remplacer `avent_state` et `avent_my_rank` par des lectures limitées à la session ; séparer les informations personnelles et les données de classement publiques.
- **Lot E — fermeture :** révoquer les anciennes signatures publiques seulement après migration de tous les clients, tests de compatibilité et stratégie de rollback.

#### Tests de sécurité requis

- Joueur A ne peut ni lire, ni modifier, ni supprimer les données de B en connaissant son UUID.
- Un jeton expiré, révoqué, aléatoire ou associé à un autre joueur est rejeté.
- Une réponse `p_correct=true` forgée par le client ne peut pas augmenter le score.
- Le pseudo, le contact et la progression ne peuvent pas être modifiés sans session valide.
- Les limites de tentatives de récupération résistent au brute force et ne révèlent pas l'existence d'un joueur.
- Les données personnelles ne figurent pas dans les réponses publiques, classements, erreurs ou logs.
- Les parcours existants (nouveau joueur, retour, récupération, jeu quotidien, classement, contact) fonctionnent sur préproduction.

#### État d'avancement et limite d'inspection

Les tentatives de recherche GitHub de cette session n'ont pas renvoyé les fichiers d'appel Avent (index de code non exploitable pour ces symboles). Il reste donc à localiser les composants et modules concernés par inspection du dépôt cloné ou par recherche locale avant de modifier les contrats RPC. Le plan ci-dessus est une architecture de référence, pas une implémentation validée.

**Aucune table de session, fonction, migration, Edge Function, ACL ou donnée n'a été créée ou modifiée. Aucune action sur le projet Supabase principal ou Test.**


### Cartographie des appels frontend Avent — 22 décembre 2026

Inspection du code source de `src/pages/Avent.tsx` et des migrations associées sur la branche de travail. Cette cartographie confirme que les signatures RPC vulnérables sont directement utilisées par le navigateur.

#### Appels réellement effectués par le navigateur

| RPC | Paramètres actuels | Usage frontend |
|---|---|---|
| `avent_state` | `p_player_id` | Chargement progression, pseudo et statut |
| `avent_play` | `p_player_id, p_day, p_correct` | Enregistrement d'une réponse |
| `avent_reset` | `p_player_id` | Réinitialisation de la progression |
| `avent_set_pseudo` | `p_player_id, p_pseudo` | Création/modification pseudo et émission code |
| `avent_login` | `p_pseudo, p_code` | Récupération du player UUID |
| `avent_leaderboard` | `p_limit` | Classement public |
| `avent_my_rank` | `p_player_id` | Rang individuel |

Le navigateur crée `playerId` avec `crypto.randomUUID()` puis le conserve dans `localStorage` sous `avent_player_id`. Il constitue donc une donnée contrôlée et modifiable par l'utilisateur, pas une authentification. Le code de reprise `pseudo + code` appelle `avent_login`, puis le UUID retourné est également stocké dans ce même `localStorage`.

Aucun appel direct à `avent_set_contact` n'a été trouvé dans `Avent.tsx` ; cette RPC reste exposée côté base et son éventuelle utilisation par d'autres clients doit être recherchée.

#### Points précis de rupture de confiance

- `avent_play` reçoit `p_correct` calculé dans le navigateur à partir de la réponse choisie. Le client peut donc fabriquer une réponse correcte sans répondre au quiz.
- `avent_reset` est déclenchée depuis l'interface et envoie un UUID choisi par le navigateur ; elle supprime les lignes de progression sans preuve de possession.
- `avent_set_pseudo` reçoit l'UUID et peut générer un nouveau code de reprise pour un joueur existant ; cela peut permettre de prendre le contrôle du pseudo et de sa progression.
- `avent_state` renvoie `contact` dans le JSON de réponse lorsque le joueur a renseigné un email, sans preuve de possession.
- `avent_my_rank` reçoit un UUID arbitraire, mais ne renvoie pas l'email. Le classement public `avent_leaderboard` ne renvoie que pseudo, score et nombre de jours.
- Le code de reprise est un code de 8 caractères généré avec `random()` SQL, hashé en SHA-256 sans sel ni limitation d'essais visible dans la migration. Ce n'est pas un secret suffisamment robuste pour protéger à lui seul un compte joueur.
- Le frontend possède un repli local en cas d'erreur réseau de `avent_play`. Ce mode peut afficher une progression locale non confirmée par le serveur ; il ne doit jamais être interprété comme un score autoritatif ni fusionné plus tard sans validation serveur.

#### Implications de conception client/serveur

Le changement ne peut pas se limiter à révoquer les anciennes RPC. Il faudra :
1. remplacer la création d'identité locale par une session anonyme serveur ;
2. faire de la récupération `pseudo + code` une opération qui émet une session à usage authentifié, avec limitation de tentatives, rotation et réponse uniforme ;
3. modifier les appels frontend pour ne plus transmettre de `player_id` dans les opérations privées ;
4. déplacer la validation de réponse et le calcul du score côté serveur, avec un contrat de question/jour qui ne révèle pas la bonne réponse avant soumission ;
5. retirer `contact` de `avent_state` et créer une lecture/écriture séparée protégée par session ;
6. clarifier le bouton de réinitialisation : réinitialisation locale de l'affichage/cache seulement, ou suppression serveur authentifiée avec confirmation et protection CSRF/anti-abus ;
7. conserver `avent_leaderboard` comme endpoint public limité aux champs non personnels, avec borne stricte de `p_limit` ;
8. remplacer `avent_my_rank(uuid)` par une variante liée à la session, ou accepter explicitement que le rang individuel soit public et non confidentiel.

#### Limites de l'audit

L'inspection a couvert le composant principal `Avent.tsx`, le composant admin `AdminAvent.tsx` (aucun appel RPC direct détecté dans ce fichier) et les migrations Avent versionnées. Il reste à rechercher d'éventuels consommateurs dans d'autres branches, scripts externes, versions mobiles ou anciens bundles. Les résultats décrivent les sources de la branche inspectée, pas nécessairement tous les clients déjà déployés.

**Aucun fichier applicatif, contrat RPC, migration, fonction ou ACL n'a été modifié.** Cette étape est une cartographie de dépendances préalable à la mise en œuvre.


### Cartographie du contenu des questions Avent — 22 décembre 2026

Fichier inspecté : `src/pages/Avent.tsx`, blob SHA `53677ee00938d5ea945d5a7bb20fbe6b106a0524`.

Le tableau `ADVENT_DAYS` est déclaré directement dans le module React. Chaque entrée contient :
- `quiz.question` : texte de la question ;
- `quiz.options` : choix affichés ;
- `quiz.answer` : index de la bonne réponse ;
- `quiz.explain` : explication de correction ;
- `surprise` : fait, citation ou anecdote.

Le composant utilise le tableau pour la grille, le contenu de la fenêtre, la vérification locale de la réponse et l'explication après réponse. Les champs `answer` et `explain` sont donc inclus dans le JavaScript livré au navigateur. La sécurité ne sera pas acquise en remplaçant seulement le paramètre `p_correct` par un calcul SQL : les réponses sont déjà extractibles depuis le bundle.

#### Séparation de contenu nécessaire

1. **Public avant réponse :** numéro du jour, question, options et surprise.
2. **Privé serveur :** identifiant de la bonne réponse et explication.
3. **Révélé après soumission :** résultat et explication renvoyés par le serveur uniquement après validation et enregistrement atomique de la réponse.

Les surprises peuvent rester publiques si le produit souhaite les afficher sans condition. Elles ne doivent pas être couplées à la source privée des réponses.

#### Migration du frontend

- Remplacer `ADVENT_DAYS` par une source publique sans champs `answer` ni `explain`.
- Remplacer `openData = ADVENT_DAYS[openDay - 1]` par un chargement de contenu public indexé par un identifiant stable de question.
- Supprimer les comparaisons locales avec `quiz.answer`.
- Afficher le résultat et l'explication exclusivement à partir de la réponse du serveur.
- Garder le nombre de cases et les surprises disponibles sans importer la source secrète.
- Le serveur contrôle le jour ouvrable en heure `Europe/Paris` ; le client ne décide pas lui-même du jour autorisé.

#### Extraction fidèle à réaliser

Avant implémentation, extraire les 24 entrées sans reformulation éditoriale et comparer chaque question, option, réponse, explication et surprise au fichier source. Attribuer des identifiants stables `question_id` indépendants de l'index du tableau.

La source privée ne doit pas être intégrée dans le bundle frontend. Si elle est stockée en SQL, les tables doivent être dans un schéma privé et toutes les lectures doivent passer par des fonctions serveur réservées. Si elle est stockée dans une Edge Function, le fichier ne doit pas être importé par un module frontend ni être publié dans un artefact public.

Ajouter un test de build qui inspecte les bundles et échoue si les bonnes réponses ou explications y sont présentes. Le contrôle doit être sémantique ou fondé sur une liste de marqueurs stable, car une simple recherche du mot `answer` peut produire des faux positifs.

**Aucun contenu n'a été extrait ou déplacé dans cette étape.** Aucun fichier applicatif, migration, RPC ou ACL n'a été modifié.


### Stockage privé Supabase pour les réponses du calendrier Avent — conception

Documentation Supabase consultée le 22 décembre 2026 :
- les grants déterminent quels rôles peuvent atteindre une table ; RLS détermine quelles lignes ils peuvent lire ou modifier ;
- un schéma privé non exposé n'est pas accessible via la Data API par défaut ;
- les Edge Functions peuvent lire les secrets via `Deno.env.get` ; la clé secrète/service role contourne RLS et ne doit jamais être envoyée au navigateur.
- aucune breaking change récente du changelog ne modifie directement le modèle de table privée et de secrets Edge Function retenu ici. Le changement de décembre sur l'expiration des signed URLs Storage n'est pas pertinent pour ce stockage SQL.

#### Option proposée

Catalogue privé dans PostgreSQL, schéma `private`, lecture exclusivement depuis les Edge Functions.

Structure logique proposée (pas encore créée) :
- `private.avent_questions` : `question_id`, `day_number`, `question`, `options jsonb`, `surprise jsonb`, `correct_option_index`, `explanation`, `active`, `content_version`.
- contraintes uniques sur `day_number` et `question_id`, contrôle de l'index correct dans les options.
- RLS activée par défense en profondeur, aucune policy pour `anon` ou `authenticated`.
- aucun GRANT de lecture/écriture à `anon` ou `authenticated`; droits minimum pour le rôle serveur.
- aucun endpoint RPC public permettant de lire les champs secrets.
- les Edge Functions ne renvoient jamais `correct_option_index` ni `explanation` au chargement initial ; ces champs sont renvoyés après soumission validée.

#### Flux de soumission

L'Edge Function `avent-submit-answer` devra :
1. valider la session opaque et la limite de débit ;
2. vérifier le jour ouvert en heure `Europe/Paris` ;
3. charger la question par `question_id` depuis `private.avent_questions` ;
4. comparer `answer_id` à `correct_option_index` côté serveur ;
5. enregistrer la réponse de manière atomique et idempotente ;
6. renvoyer le résultat et l'explication après validation seulement.

La validation et l'enregistrement doivent être dans une transaction atomique (fonction SQL interne non exposée ou opération transactionnelle dédiée). Une lecture puis une écriture indépendantes laisseraient une course entre soumissions concurrentes.

#### Risques à éviter

- Ne pas mettre les réponses dans `src/`, un fichier Edge Function versionné dans le dépôt public, les logs, les métadonnées publiques ou un endpoint de contenu public.
- Ne pas supposer que le schéma `private` suffit si des privilèges SQL sont accordés manuellement : vérifier les ACL et l'exposition effective.
- Ne jamais exposer la clé service role au navigateur ; son usage reste dans les Edge Functions.
- Éviter `SECURITY DEFINER` sauf nécessité démontrée ; si une fonction interne en a besoin, la placer dans `private`, définir `search_path = ''`, qualifier tous les objets et révoquer EXECUTE à PUBLIC/anon/authenticated.

#### Limites de validation

Le projet Supabase Test relié est un environnement de fixtures, pas une copie du schéma de production : il ne contient pas les tables Avent ni le schéma complet des joueurs. Une migration du catalogue ne pourrait donc pas être validée de façon représentative sans reconstruire d'abord le schéma complet depuis les migrations du dépôt.

**Aucune table, donnée, policy, fonction ou secret n'a été créé/modifié sur Supabase Test ou Production.** Cette étape documente l'architecture et les contrôles requis sans stocker les réponses réelles dans un environnement distant.


### Préparation de la base de validation Avent — inventaire des dépendances

Inspection des migrations Avent du dépôt et contrôle en lecture seule du projet Supabase Test `ywylksnoepsuhcagcxda` le 22 décembre 2026.

#### Objets requis par le jeu existant

| Objet | Dépendances / rôle |
|---|---|
| `public.avent_players` | `player_id`, pseudo unique insensible à la casse, bannissement, contact email, hash du code de reprise |
| `public.avent_progress` | progression unique par joueur et jour, résultat correct et date |
| `public.avent_current_day()` | horloge métier `Europe/Paris` pour la période Avent 2026 |
| `public.user_roles` | consultation des rôles pour les politiques du tableau admin |
| `public.avent_reminders` | abonnements email, tokens de désinscription et consentement |
| `public.avent_cron` | secret d'appel du job de rappel |
| `pg_cron` / configuration de rappels | dépendances éventuelles du job de purge/envoi, à inspecter avant replay |
| fonctions Avent | état, jeu, pseudo, contact, classement, reprise et statistiques admin |

Les migrations existantes créent certaines fonctions `SECURITY DEFINER` dans `public` sans fixer un `search_path` vide et accordent explicitement EXECUTE à `anon` et `authenticated`. Les fonctions nouvellement créées ne doivent pas reproduire ces signatures publiques permissives.

La migration de statistiques admin crée des policies dépendant de `public.user_roles` et de la valeur de rôle `secretaire`. La reconstruction isolée doit reprendre la définition exacte de cette table, ses contraintes, RLS et fonctions de rôle depuis les migrations antérieures, plutôt que créer une fixture approximative.

#### Contrôle Supabase Test effectué (lecture seule)

Résultat :
- PostgreSQL `17.12`.
- `public.user_roles` existe.
- `public.avent_players` absent.
- `public.avent_progress` absent.
- `private.avent_questions` absent.

Ce projet Test contient déjà des fixtures utilisées par les validations précédentes (notamment XLSX) et ne constitue pas un clone vierge de Production. Il ne faut donc pas rejouer toutes les migrations du dépôt sur ce projet partagé : cela risquerait des collisions avec les objets existants, des migrations non idempotentes et des effets de bord sans rapport avec Avent.

#### Décision de validation

La voie sûre est de créer un environnement Supabase isolé et éphémère, reconstruit depuis le dépôt complet, ou de démarrer un stack Supabase local avec CLI version explicitement vérifiée. Le schéma Avent doit être reconstruit dans l'ordre des migrations avec les vraies définitions de `user_roles`, rôles, extensions et politiques. Utiliser uniquement des joueurs et emails synthétiques.

La reconstruction doit aussi vérifier les dépendances hors migration : `pg_cron`, secrets de rappels, Edge Functions, templates de contenu et tâches planifiées. Les secrets ne sont pas copiés depuis Production ; des valeurs factices dédiées aux tests sont utilisées.

#### Tests de reconstruction avant toute migration du catalogue privé

1. Rejouer les migrations sur environnement vierge dans l'ordre et vérifier l'absence d'erreurs.
2. Vérifier les colonnes, contraintes, index et policies des tables Avent.
3. Vérifier les fonctions, propriétaires, `proconfig`, SECURITY DEFINER et ACL effectives.
4. Confirmer que le rôle anon ne peut pas lire les tables privées ni appeler les fonctions internes.
5. Confirmer que le rôle authenticated sans rôle admin ne peut pas lire les données d'administration.
6. Confirmer que les rôles admin/secretaire conservent le tableau de bord attendu.
7. Vérifier qu'aucune donnée personnelle réelle ni secret de production n'est présent.
8. Seulement après cela, intégrer le catalogue privé et les fonctions d'accès serveur.

**Aucune table, migration, fonction ou policy n'a été créée sur Supabase Test ou Production dans cette étape.** Le contrôle a été strictement en lecture seule.


### Inventaire détaillé des migrations Avent et dépendances — 22 décembre 2026

Inspection du contenu exact des neuf migrations Avent et de la migration `has_any_role`.

#### Ordre fonctionnel et objets créés

1. `20261126180000_avent_reminders.sql`
   - `public.avent_reminders` (email, token de désinscription, consentement, statut, dates d'envoi).
   - `public.avent_cron` (secret d'appel du job).
   - RLS activée, mais aucun accès client requis.
   - Cette migration seule ne crée pas le job pg_cron : il faut identifier séparément le mécanisme de programmation/envoi et ses secrets.

2. `20261126210000_avent_progress.sql`
   - `public.avent_progress`, clé primaire `(player_id, day)`, day 1–24.
   - `public.avent_current_day()`, basé sur `Europe/Paris`.
   - `public.avent_state(uuid)`, `public.avent_play(uuid,int,boolean)`, `public.avent_reset(uuid)`.
   - Les trois RPC sont accordées à anon/authenticated ; `avent_play` fait confiance au booléen `p_correct`.

3. `20261126230000_avent_pseudo.sql`
   - `public.avent_players` avec UUID, pseudo, pseudo_lower généré, banned, timestamps.
   - `avent_set_pseudo(uuid,text)`, remplace `avent_state` et `avent_play`.
   - `search_path = public` dans les fonctions SECURITY DEFINER ; grants anon/authenticated sur `avent_set_pseudo`.

4. `20261126235000_avent_contact.sql`
   - Ajoute `contact_email` à `avent_players`.
   - Crée `avent_set_contact(uuid,text)`.
   - Remplace `avent_state` pour inclure `contact` dans le JSON ; grant anon/authenticated à `avent_set_contact`.

5. `20261127160000_avent_classement.sql`
   - `avent_leaderboard(int)` et `avent_my_rank(uuid)`.
   - Les fonctions sont SECURITY DEFINER, `search_path = public`, accessibles à anon/authenticated.
   - Le classement public ne retourne que pseudo, score, jours ; la fonction individuelle prend un UUID client.

6. `20261127180000_avent_pseudo_obligatoire.sql`
   - Remplace `avent_play` pour exiger un pseudo et bloquer les joueurs bannis.

7. `20261127190000_avent_code_reprise.sql`
   - Ajoute `recovery_code_hash`.
   - Remplace `avent_set_pseudo` : code de 8 caractères généré par `random()`, hash SHA-256, régénéré lors de la modification du pseudo.
   - Crée `avent_login(text,text)`, qui retourne `player_id`.
   - Grant anon/authenticated à `avent_login`.

8. `20261130100000_avent_admin_stats.sql`
   - Policies SELECT sur `avent_players` et `avent_progress` pour les rôles `admin` et `secretaire`, en s'appuyant sur `public.user_roles`.

#### Dépendances transverses

- `public.user_roles` et la structure exacte de son enum/type `role`, créée par des migrations antérieures non Avent.
- `auth.uid()` et les rôles Supabase standards.
- `pgcrypto` ou fonctions PostgreSQL natives disponibles pour UUID/hash (à confirmer dans une reconstruction vierge).
- `pg_cron` / `pg_net` / configuration de job et secrets uniquement si le job de rappels est inclus dans le périmètre.
- Tables et fonctions de gestion des rôles et policies globales issues des migrations antérieures.
- Frontend `Avent.tsx`, fonction d'envoi de rappels et fonctions Edge associées, à inventorier avant un replay complet.

#### Risques identifiés pour une reconstruction

- Les migrations Avent utilisent `CREATE TABLE IF NOT EXISTS`, mais ne sont pas un script de bootstrap autonome : elles supposent des rôles, extensions et objets antérieurs.
- La migration admin suppose que `public.user_roles` existe et que `role` accepte les valeurs `admin` et `secretaire`.
- La migration rappels crée un emplacement de secret mais ne renseigne aucune valeur ; il ne faut jamais recopier un secret de production.
- Un replay sur le projet Test partagé est déconseillé, car des objets de fixtures XLSX existent déjà et la migration globale de 58 fichiers contient des opérations qui ne sont pas nécessairement idempotentes.
- Le calendrier est millésimé 2026 dans `avent_current_day()`. Pour les tests après la période, le comportement doit être déterministe et ne pas être contourné par le navigateur ; utiliser une horloge injectée dans les tests unitaires ou des fixtures, pas une modification de la fonction de production.

#### Plan de reconstruction isolée

1. Choisir un Supabase local/éphémère, non lié au projet principal ou au projet Test partagé.
2. Vérifier la version CLI et démarrer un stack vierge ; ne pas supposer que le CLI est installé.
3. Rejouer les migrations depuis le début dans l'ordre exact, en contrôlant chaque échec ; si une migration pré-Avent échoue, résoudre sa dépendance dans le stack de test sans changer le contenu de production à l'aveugle.
4. Si l'objectif est seulement de tester le catalogue privé, créer d'abord une base minimale explicitement déclarée comme fixture et ne pas la présenter comme reconstruction complète.
5. Pour une reconstruction complète, inspecter et documenter toutes les dépendances des migrations antérieures, notamment `user_roles`, extensions, triggers, policies et secrets.
6. Ajouter les tests du schéma privé et vérifier les ACL depuis des rôles anon/authenticated réels.
7. Utiliser uniquement des joueurs, emails et secrets synthétiques.

**Étape effectuée : inventaire statique uniquement.** Aucun outil CLI local n'a été exécuté, aucun stack n'a été démarré, aucune migration appliquée et aucun objet Supabase modifié.


### Faisabilité de la validation locale et CI — vérification du dépôt

Inspection de `package.json`, `supabase/config.toml` et des workflows GitHub Actions le 22 décembre 2026.

#### Outils et configuration observés

- Le projet déclare Node.js `>=22 <23`.
- Les scripts npm disponibles sont `build`, `lint`, `preview` et `dev`. Aucun script de test Supabase local ou de reconstruction DB n'est déclaré.
- Aucun `supabase/seed.sql` ni `supabase/tests/` n'a été repéré dans l'arbre du dépôt inspecté.
- `supabase/config.toml` ne contient que le `project_id` et une surcharge de configuration pour `smart-users-admin`. Il ne définit pas encore les ports, la base locale, les migrations de seed ou les fonctions Avent.
- Le dépôt contient un workflow Deno qui installe Deno 2.x et exécute `deno lint supabase/functions` puis `deno test -A supabase/functions`. Il se déclenche sur push vers `main` et sur pull request ciblant `main`.
- Le workflow frontend exécute `npm ci`, un test ExcelJS, `npm audit` et `npm run build`. Il ne lance pas de test SQL, de test RLS ni de test d'intégration Avent.
- Le workflow frontend ne déclenche pas de push sur `security/**`, mais un pull request vers `main` le déclencherait. Aucun pull request n'est créé dans le cadre de ce travail.

#### Limites

L'inspection GitHub ne prouve pas que Docker, Supabase CLI ou PostgreSQL local sont installés sur un poste de développement. Aucun terminal local ni exécution de CLI n'a été disponible/utilisé dans cette étape. Il serait incorrect d'affirmer que la reconstruction locale est opérationnelle ou que les migrations ont été rejouées.

#### Plan CI recommandé

Créer un workflow de test DB dédié, exécuté sur pull request vers `main` et manuellement :
1. Installer une version Supabase CLI explicitement épinglée et compatible avec la configuration du dépôt.
2. Démarrer une stack Supabase locale vierge avec PostgreSQL/Auth/REST nécessaires.
3. Exécuter `supabase db reset` et vérifier que toutes les migrations du dépôt passent.
4. Exécuter des tests SQL de catalogue, ACL, RLS et fonctions internes avec rôles anon/authenticated/service_role.
5. Exécuter les tests Deno d'Edge Functions et les tests frontend.
6. Injecter uniquement des secrets factices CI, jamais de secrets Supabase réels.
7. Publier des rapports de test sans dumps, emails, jetons ou réponses secrètes.
8. Ajouter ensuite le jeu de tests Avent et les données de test synthétiques, sans incorporer les réponses privées dans le dépôt public.

Avant d'ajouter `supabase start` au workflow, valider la version CLI et la disponibilité des images Docker dans le runner. Le workflow ne doit pas se connecter au projet Supabase principal ni au projet Test partagé.

#### État

La faisabilité CI est documentée, mais aucun workflow n'a été créé ou modifié et aucune commande de reconstruction n'a été exécutée. Aucun changement Supabase distant.
