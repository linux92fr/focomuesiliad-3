# FOCOM3 — corrections de sécurité des sondages externes

Ce paquet contient quatre migrations SQL et deux Edge Functions corrigées.

## Secret de hachage obligatoire

Les deux Edge Functions exigent `SURVEY_EMAIL_HASH_SECRET`, sans repli sur `SUPABASE_SERVICE_ROLE_KEY`. Configurer le même secret aléatoire dédié dans les deux fonctions et le conserver identique entre leurs déploiements. Si le secret est absent, la fonction concernée répond 503.

## Contenu
- `202612170001_atomic_external_survey_votes.sql` : transaction de vote, validation des réponses et verrou par sondage/e-mail.
- `202612170002_survey_code_rate_limits.sql` : limitation atomique (3 demandes/e-mail par sondage et 15 demandes/IP globalement tous sondages confondus, par fenêtre fixe de 15 minutes démarrant à la première demande), empreintes uniquement; fonction de purge des compteurs inactifs depuis 24 h.
- `202612170003_secure_survey_results.sql` : résultats agrégés réservés à `admin`, `representant`, `secretaire` (et service_role); le rôle technique est lu depuis les claims JWT vérifiés, sans appel à `auth.role()`.
- `202612170004_atomic_survey_code_issuance.sql` : émission atomique d'un code, validation SQL de l'existence et de l'accessibilité du sondage (actif, dates valides, non réservé aux adhérents), verrou partagé avec la soumission du vote, contrôle SQL de l'absence de participation existante lorsque les votes multiples sont désactivés et durée maximale de validité SQL de 10 minutes.
- `send-survey-code/index.ts` : HMAC de l'IP, utilisation exclusive de `cf-connecting-ip` (sans repli sur `x-real-ip`/`x-forwarded-for`), refus temporaire si l’en-tête est absent/invalide, validation des littéraux IPv4/IPv6, limitation IP/e-mail exécutée avant toute lecture métier du sondage, invalidation atomique des codes précédents non utilisés lors de l’émission et activation du nouveau code uniquement après acceptation de l’e-mail par Resend; si l’émission SQL échoue ensuite, le code reçu par e-mail n’est pas activé. La présence et la valeur de cet en-tête doivent être confirmées par un test d’intégration sur l’endpoint Supabase hébergé avant mise en service; la documentation publique consultée ne garantit pas explicitement ce contrat pour les Edge Functions.
- `submit-external-survey-vote/index.ts` : validation des entrées et messages d'erreur génériques. Les deux endpoints exigent le type MIME exact `application/json` (avec paramètres facultatifs tels que `charset=utf-8`), rejettent les JSON invalides (400) et les corps de plus de 64 Kio (413), et vérifient la configuration Supabase avant tout accès métier. Le titre du sondage est échappé avant son insertion dans le HTML de l’e-mail.

## Ordre et précautions
1. Examiner les diffs avec les fichiers de `main`.
2. Vérifier les types SQL, les policies et les signatures RPC sur une copie de test.
3. Appliquer les migrations dans l'ordre `001`, `002`, `003`, `004` uniquement après validation explicite.
4. Déployer ensuite les deux Edge Functions correspondantes.
5. Planifier l’appel périodique de `public.purge_survey_code_rate_limits()` avec un ordonnanceur (par exemple quotidiennement via Supabase Cron si disponible); la fonction n’est pas planifiée automatiquement par cette migration.
6. Tester : vote simple, vote multiple autorisé, code expiré, code déjà utilisé, échec Resend sans création/activation de nouveau code, échec RPC après acceptation Resend, rate limit e-mail par sondage et IP globalement tous sondages confondus, purge des compteurs de plus de 24 h, réponses invalides, accès résultats selon les trois rôles et refus des autres rôles.

## Important
Les fichiers de correction sont déposés sur la branche `security/harden-external-surveys`. Aucune migration n'a été appliquée et aucune Edge Function n'a été déployée en production.

Le contrôle métier des questions obligatoires n'est pas ajouté : le schéma fourni ne permet pas de confirmer une règle `required` sur les questions.