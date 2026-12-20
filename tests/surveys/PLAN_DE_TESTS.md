# Plan de tests reproductibles — sondages externes

## Statut

Plan préparatoire uniquement. Aucun test n'a été exécuté et aucun environnement Supabase n'a été utilisé pour ce plan.

**Interdiction de lancer ces tests sur la production.** Utiliser un projet Supabase de test isolé, avec données fictives, clés dédiées et services e-mail de test. Ne pas utiliser le projet Proto Linux92 sans accord distinct.

## 1. Pré-requis et garde-fous

- [ ] Projet Supabase de test dédié, distinct de UES ILIAD et Proto Linux92.
- [ ] Schéma de test contenant les tables et types attendus par les quatre migrations.
- [ ] Sauvegarde/export du schéma de test avant application.
- [ ] Variables locales : `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY` de test, `SURVEY_EMAIL_HASH_SECRET` aléatoire dédié, `SURVEY_FROM_EMAIL`.
- [ ] Configurer exactement le même `SURVEY_EMAIL_HASH_SECRET` dans les deux Edge Functions; ne jamais utiliser `SUPABASE_SERVICE_ROLE_KEY` comme secret de hachage de repli.
- [ ] Sans `SURVEY_EMAIL_HASH_SECRET`, les deux fonctions refusent la requête avec une réponse 503 avant tout accès métier ou appel Resend.
- [ ] Compte Resend sandbox/test ou endpoint simulé; aucun e-mail réel à un adhérent.
- [ ] Données synthétiques uniquement.
- [ ] Confirmer que les commandes pointent vers le projet de test avant chaque migration ou déploiement.

## 2. Contrôles statiques

Depuis une copie locale de la branche `security/harden-external-surveys` :

```sh
git status --short
git diff --check main...security/harden-external-surveys
deno check supabase/functions/send-survey-code/index.ts
deno check supabase/functions/submit-external-survey-vote/index.ts
```

Résultat attendu : aucun whitespace error et deux vérifications Deno sans erreur. Vérifier également que les payloads sont convertis en `Record<string, unknown>` uniquement après le contrôle d'objet JSON.

Tests HTTP complémentaires :
- [ ] Méthode autre que POST/OPTIONS : 405.
- [ ] POST sans `Content-Type: application/json` : 415.
- [ ] POST avec un type MIME seulement similaire (par exemple `application/jsonp`) : 415.
- [ ] POST avec `application/json; charset=utf-8` : accepté pour les contrôles suivants.
- [ ] JSON malformé, vide, `null`, tableau ou valeur primitive : 400.
- [ ] Corps JSON supérieur à 64 Kio, avec ou sans `Content-Length` fiable : 413.
- [ ] Variables Supabase obligatoires absentes : 503 sans appel à la base.
- [ ] Le titre du sondage contenant des caractères HTML est échappé dans l’e-mail; les caractères CR/LF ne sont pas repris tels quels dans l’objet. `deno check` peut nécessiter l'accès réseau initial pour résoudre les imports; utiliser un cache contrôlé si nécessaire.

## 3. Application en environnement isolé

Appliquer strictement dans cet ordre, après confirmation du projet cible :

1. `202612170001_atomic_external_survey_votes.sql`
2. `202612170002_survey_code_rate_limits.sql`
3. `202612170003_secure_survey_results.sql`
4. `202612170004_atomic_survey_code_issuance.sql`

Après chaque migration, vérifier qu'elle est enregistrée et que la transaction s'est terminée sans erreur. Ne pas poursuivre si une étape échoue.

## 4. Vérifications SQL après migration

Exécuter dans le projet de test :

- [ ] Les fonctions suivantes existent avec les signatures attendues :
  - `submit_external_survey_vote(uuid,text,text,text,text,jsonb)`
  - `consume_survey_code_rate_limit(text,text,uuid)`
  - `purge_survey_code_rate_limits()`
  - `get_survey_results(uuid)`
  - `issue_survey_email_verification(uuid,text,text,timestamptz)`
- [ ] `anon` et `authenticated` ne peuvent pas exécuter les RPC internes de vote, de rate-limit et d'émission.
- [ ] `service_role` peut exécuter les RPC internes.
- [ ] `get_survey_results` est exécutable par `authenticated` et `service_role`, mais l'appel authenticated est refusé pour un utilisateur sans rôle autorisé; la branche `service_role` est déterminée par le claim JWT vérifié, sans `auth.role()`.
- [ ] RLS reste activée sur `survey_code_rate_limits`; aucun accès direct anon/authenticated n'est accordé.
- [ ] Le retour de `get_survey_results` conserve les quatre colonnes attendues.

## 5. Tests fonctionnels — émission de code

Avec un sondage actif de test et un e-mail du domaine autorisé :

- [ ] Demande valide : un code à six chiffres est envoyé et stocké uniquement sous forme hachée.
- [ ] Deux demandes successives pour le même sondage/e-mail : le second code est le seul code non consommé; le premier est refusé.
- [ ] La RPC SQL refuse une expiration passée, immédiate ou supérieure à 10 minutes à partir de l'exécution; une expiration inférieure ou égale à 10 minutes est acceptée.
- [ ] Appel direct de `issue_survey_email_verification` pour un sondage inexistant, inactif, pas encore ouvert, clôturé ou réservé aux adhérents : refus; aucun ancien code n'est invalidé et aucun nouveau code n'est inséré.
- [ ] Lorsque `allow_multiple_votes=false` et qu'une participation existe déjà pour le même sondage/e-mail, l'appel direct à `issue_survey_email_verification` est refusé avec `23505`; aucun ancien code non utilisé n'est invalidé et aucun nouveau code n'est inséré.
- [ ] Simuler la course entre le précontrôle HTTP et une participation concurrente : si le vote est enregistré avant l'acquisition du verrou par la RPC d'émission, aucun nouveau code n'est activé; si l'émission acquiert le verrou en premier, la soumission concurrente attend puis applique la règle de participation au moment du vote.
- [ ] Fermer/désactiver le sondage en concurrence avec l'émission : le verrou `FOR SHARE` et la validation dans la RPC empêchent l'émission si la modification du sondage a été validée avant la lecture verrouillée; vérifier l'ordre des transactions.
- [ ] Deux demandes simultanées : après leur achèvement, un seul code reste utilisable. Vérifier également l'ordre d'arrivée des e-mails simulés.
- [ ] Code expiré : refusé.
- [ ] Réponse Resend non-2xx : aucun nouveau code n'est créé ou activé; un code antérieur non expiré reste utilisable.
- [ ] Erreur réseau Resend : aucun nouveau code n'est créé ou activé; un code antérieur non expiré reste utilisable.
- [ ] Resend accepte l'e-mail mais le RPC d'émission échoue : le code envoyé n'est pas activé; la réponse indique que l'utilisateur doit demander un nouveau code.
- [ ] E-mail hors domaine, sondage inactif, avant ouverture, après clôture ou réservé aux adhérents : refus.
- [ ] Sur l’endpoint Supabase hébergé, confirmer par un test d’intégration que `cf-connecting-ip` est bien présent et correspond à l’adresse IP attendue; la documentation publique consultée ne garantit pas explicitement ce contrat pour les Edge Functions. Si l’en-tête est absent ou invalide : réponse 503; aucun repli sur `x-real-ip` ou `x-forwarded-for`.
- [ ] IPv4 valide et IPv6 valide acceptées; valeurs malformées rejetées.
- [ ] Le contrôle de rate limit est exécuté avant la première lecture du sondage et avant la recherche d'un participant existant.
- [ ] Une requête avec un UUID de sondage valide mais inconnu consomme aussi le quota IP/e-mail, sans effectuer de lecture métier avant le contrôle.
- [ ] 3 demandes e-mail dans une fenêtre fixe : acceptées; la 4e est limitée.
- [ ] 15 demandes IP globales, tous sondages confondus, dans une fenêtre fixe : acceptées; la 16e est limitée même si elle vise un autre sondage.
- [ ] Les compteurs e-mail restent indépendants d'un sondage à l'autre : 3 demandes par e-mail et par sondage; la 4e sur le même sondage est limitée.
- [ ] Après expiration de la fenêtre fixe, une nouvelle demande est comptée dans une nouvelle fenêtre.

## 6. Tests fonctionnels — soumission du vote

Préparer un sondage avec au moins une question de chaque type et des options associées :

- [ ] Vote valide avec question texte, choix simple et choix multiples : insertion atomique du participant et des réponses; code marqué utilisé.
- [ ] Code erroné, expiré ou déjà utilisé : refus; aucune ligne participant/réponse créée.
- [ ] Deux soumissions concurrentes avec le même code : une seule réussit.
- [ ] Deux votes concurrents pour le même e-mail lorsque `allow_multiple_votes=false` : un seul réussit.
- [ ] Lorsque `allow_multiple_votes=true`, deux participations sont possibles avec deux codes distincts, à condition de consommer le premier code (soumettre le premier vote) avant de demander le second : toute nouvelle émission invalide les anciens codes non utilisés pour ce sondage/e-mail.
- [ ] Question appartenant à un autre sondage : refus sans insertion partielle.
- [ ] Option appartenant à une autre question : refus sans insertion partielle.
- [ ] Question dupliquée, option dupliquée, option JSON `null` dans `option_ids`, tableau vide, tableau trop long, JSON de mauvais type : refus sans insertion partielle.
- [ ] Texte vide ou dépassant 10 000 caractères : refus.
- [ ] Vérifier qu'une erreur à n'importe quelle étape ne laisse ni participant partiel, ni réponse partielle, ni code consommé.

## 7. Résultats et rôles

Créer des utilisateurs de test ayant les rôles `admin`, `representant`, `secretaire` et un rôle non autorisé :

- [ ] Les trois rôles autorisés obtiennent les résultats agrégés.
- [ ] Le rôle non autorisé reçoit une erreur d'autorisation.
- [ ] `anon` est refusé.
- [ ] `service_role` peut exécuter la fonction pour les appels serveur.
- [ ] La forme et les valeurs des agrégats sont comparées à un jeu de réponses connu.

## 8. Purge et concurrence

- [ ] Insérer des compteurs synthétiques avec `updated_at` de plus de 24 h et de moins de 24 h.
- [ ] Appeler `purge_survey_code_rate_limits()` avec service_role : seuls les compteurs inactifs depuis plus de 24 h sont supprimés.
- [ ] Vérifier le nombre de lignes retourné.
- [ ] Exécuter les scénarios de demandes de codes et de soumission en concurrence, plusieurs fois, pour détecter les courses.

## 9. Rapport de validation

Pour chaque test, consigner : date, environnement (identifiant non secret), commit testé, migration/version, préconditions, résultat attendu, résultat obtenu, logs expurgés et statut PASS/FAIL/BLOCKED.

Ne jamais joindre de clé, code de vérification, adresse e-mail réelle, IP brute ou donnée personnelle au rapport.

**Critère de sortie :** aucun FAIL; tous les tests critiques PASS; aucun test critique BLOCKED. Les résultats doivent être revus avant toute demande d'autorisation de déploiement en production.
