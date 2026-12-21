# Plan de validation — helper de limitation des soumissions

> **Environnement jetable uniquement.** Ce plan complète
> `public-submission-rate-limit-fixture.sql`. Ne pas exécuter les commandes
> de révocation sur le projet UES ILIAD, un projet partagé ou la production.
> La fixture est volontairement réduite : elle ne reproduit pas tout le schéma,
> les grants, les policies ni les parcours UI de production.

## 1. Installer et contrôler la baseline

1. Créer un projet Supabase jetable neuf.
2. Vérifier deux fois son identifiant dans le dashboard.
3. Exécuter la fixture en tant que propriétaire `postgres`.
4. Capturer les privilèges avant toute révocation :

```sql
SELECT
  has_function_privilege('anon',
    'public.enforce_public_submission_rate(text,text,integer,integer)', 'EXECUTE') AS anon_exec,
  has_function_privilege('authenticated',
    'public.enforce_public_submission_rate(text,text,integer,integer)', 'EXECUTE') AS authenticated_exec,
  has_function_privilege('service_role',
    'public.enforce_public_submission_rate(text,text,integer,integer)', 'EXECUTE') AS service_role_exec;

SELECT
  has_table_privilege('anon', 'public.public_submission_events', 'SELECT') AS anon_select,
  has_table_privilege('anon', 'public.public_submission_events', 'INSERT') AS anon_insert,
  has_table_privilege('authenticated', 'public.public_submission_events', 'UPDATE') AS authenticated_update,
  has_table_privilege('service_role', 'public.public_submission_events', 'SELECT') AS service_role_select;

SELECT
  has_sequence_privilege('anon', 'public.public_submission_events_id_seq', 'USAGE') AS anon_sequence_usage,
  has_sequence_privilege('anon', 'public.public_submission_events_id_seq', 'SELECT') AS anon_sequence_select,
  has_sequence_privilege('anon', 'public.public_submission_events_id_seq', 'UPDATE') AS anon_sequence_update,
  has_sequence_privilege('authenticated', 'public.public_submission_events_id_seq', 'USAGE') AS authenticated_sequence_usage,
  has_sequence_privilege('authenticated', 'public.public_submission_events_id_seq', 'SELECT') AS authenticated_sequence_select,
  has_sequence_privilege('authenticated', 'public.public_submission_events_id_seq', 'UPDATE') AS authenticated_sequence_update;

SELECT
  p.proname,
  p.prosecdef,
  p.proconfig,
  pg_get_userbyid(p.proowner) AS owner
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'enforce_public_submission_rate',
    'guard_formation_submission',
    'guard_contact_submission',
    'guard_newsletter_submission'
  )
ORDER BY p.proname;

SELECT
  has_function_privilege('anon', 'public.guard_formation_submission()', 'EXECUTE') AS anon_formation_trigger_exec,
  has_function_privilege('authenticated', 'public.guard_formation_submission()', 'EXECUTE') AS authenticated_formation_trigger_exec,
  has_function_privilege('service_role', 'public.guard_formation_submission()', 'EXECUTE') AS service_role_formation_trigger_exec,
  has_function_privilege('anon', 'public.guard_contact_submission()', 'EXECUTE') AS anon_contact_trigger_exec,
  has_function_privilege('authenticated', 'public.guard_contact_submission()', 'EXECUTE') AS authenticated_contact_trigger_exec,
  has_function_privilege('service_role', 'public.guard_contact_submission()', 'EXECUTE') AS service_role_contact_trigger_exec,
  has_function_privilege('anon', 'public.guard_newsletter_submission()', 'EXECUTE') AS anon_newsletter_trigger_exec,
  has_function_privilege('authenticated', 'public.guard_newsletter_submission()', 'EXECUTE') AS authenticated_newsletter_trigger_exec,
  has_function_privilege('service_role', 'public.guard_newsletter_submission()', 'EXECUTE') AS service_role_newsletter_trigger_exec;

SELECT
  c.relname,
  t.tgname,
  pg_get_triggerdef(t.oid) AS trigger_definition
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND NOT t.tgisinternal
  AND t.tgname LIKE 'fixture_guard_%'
ORDER BY c.relname;
```

La baseline attendue pour cette fixture est que le helper est exécutable par
`anon`, `authenticated` et `service_role`, et que les privilèges directs
historiques simulés sur `public_submission_events` sont présents. Vérifier
les résultats réellement obtenus, ne pas présumer que les grants implicites
de l'environnement sont identiques.

## 2. Vérifier les quotas métier avant révocation

Exécuter chaque scénario dans une transaction séparée, avec des identités
synthétiques inédites. Les insertions acceptées doivent être validées
(`COMMIT`) pour que les compteurs restent visibles aux requêtes suivantes.
Une tentative rejetée par le trigger doit être isolée dans sa propre
transaction ou son propre appel, puis suivie d'un `ROLLBACK`.

### Formation — deux demandes par identité composite et par heure

La clé de limitation est l'adresse e-mail + intitulé + date de début.

- Insérer deux demandes avec les mêmes valeurs de ces trois champs : elles
  doivent réussir.
- Insérer une troisième demande avec exactement la même clé : elle doit
  échouer avec le message de limitation.
- Refaire le test avec une date de début différente : le quota doit être
  indépendant.

Exemple de données synthétiques : `focom-test-formation-01@example.invalid`,
`Formation test A`, `2030-01-15`. Compléter les autres champs obligatoires
avec des valeurs fictives valides et `fo_member_current = true`.

### Contact — deux messages par e-mail sur quinze minutes

- Deux insertions avec la même adresse e-mail doivent réussir.
- La troisième avec cette même adresse doit échouer au trigger.
- Utiliser une nouvelle adresse pour chaque répétition indépendante.

### Newsletter — interprétation tenant compte de l'unicité de l'e-mail

Le quota du trigger est de trois tentatives par e-mail et par heure. La table
possède une contrainte UNIQUE sur `email`. PostgreSQL exécute le trigger
BEFORE INSERT, mais si l'INSERT échoue ensuite sur la contrainte UNIQUE,
toute la commande est annulée, y compris l'insertion de l'événement de
limitation effectuée par le trigger.

- Première insertion avec une adresse synthétique : doit réussir et créer
  un événement de limitation.
- Deuxième et troisième insertions avec le même e-mail : doivent échouer
  sur la contrainte UNIQUE ; leurs événements de limitation sont annulés
  avec la commande. Le compteur ne doit donc pas augmenter.
- Une nouvelle insertion après ces doublons doit encore être limitée par
  la contrainte UNIQUE, pas par le quota.
- Pour tester précisément le seuil de trois appels du helper Newsletter,
  appeler le helper directement en tant que propriétaire dans des
  transactions distinctes avec le bucket `newsletter`, la même identité,
  une fenêtre de 3600 secondes et un seuil de 3 : trois appels validés
  doivent réussir, le quatrième doit être rejeté.

Ce test direct valide le helper, tandis que le test d'insertion valide
l'interaction réelle entre trigger et contrainte UNIQUE. Ne pas prétendre
que les doublons échoués consomment le quota.

## 3. Appliquer les révocations dans le projet jetable seulement

Après avoir sauvegardé la baseline et terminé les tests initiaux, exécuter
en tant que propriétaire :

```sql
REVOKE EXECUTE
ON FUNCTION public.enforce_public_submission_rate(text, text, integer, integer)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL PRIVILEGES
ON TABLE public.public_submission_events
FROM PUBLIC, anon, authenticated;

REVOKE ALL PRIVILEGES
ON SEQUENCE public.public_submission_events_id_seq
FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.guard_formation_submission()
FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.guard_contact_submission()
FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.guard_newsletter_submission()
FROM PUBLIC, anon, authenticated, service_role;
```

Le propriétaire `postgres` conserve ses droits de propriétaire. Les
fonctions trigger `SECURITY DEFINER` de la fixture appartiennent au rôle
qui les a créées ; elles doivent continuer à appeler le helper avec les
droits de leur propriétaire. Cela doit être démontré par les tests, pas
simplement supposé.

Ne pas révoquer les privilèges de `service_role` sur la table ni sur la
séquence dans cette étape : la proposition ci-dessus ne les révoque pas.
Les trois révocations EXECUTE des fonctions trigger sont incluses pour
reproduire exactement la migration candidate ; vérifier leur effet sur les
INSERT déclenchant les triggers.

## 4. Vérifier les refus directs et le fonctionnement des formulaires

Après révocation, relancer les contrôles de la section 1. Attendus :

- `anon` et `authenticated` n'ont plus EXECUTE sur le helper ;
- `service_role` n'a plus EXECUTE direct sur le helper dans cette proposition ;
- `anon` et `authenticated` n'ont plus les privilèges SQL directs sur
  `public_submission_events` ni sur sa séquence ;
- `anon`, `authenticated` et `service_role` n'ont plus EXECUTE direct sur
  les trois fonctions trigger ;
- les trois triggers restent présents et actifs.

Puis, dans des sessions distinctes, tester les appels directs au helper :

```sql
SET ROLE anon;
SELECT public.enforce_public_submission_rate(
  'formation', 'focom-direct-test@example.invalid', 3600, 2
);
RESET ROLE;
```

Répéter avec `SET ROLE authenticated`. Les appels doivent échouer pour
permission insuffisante. Exécuter chaque appel dans une session/transaction
isolée, car une erreur SQL place la transaction courante en état d'échec
jusqu'au rollback.

Tester aussi, sous `anon` puis `authenticated`, les opérations directes
SELECT, INSERT, UPDATE, DELETE et TRUNCATE sur
`public.public_submission_events` : elles doivent être refusées. Pour
`TRUNCATE`, utiliser une commande séparée. Ne pas confondre absence de
privilège SQL et refus RLS : vérifier les deux couches.

Enfin, refaire les scénarios Formation, Contact et Newsletter via les
insertions publiques autorisées. Les quotas attendus doivent rester
respectivement 2/heure, 2/15 minutes et 3/heure. Le bon fonctionnement des
trois triggers après révocation est le critère central.

## 5. Contrôles complémentaires avant toute proposition de migration

- Tester deux sessions concurrentes avec la même identité : le verrou
  advisory doit empêcher le dépassement du quota.
- Vérifier identité vide, bucket inattendu, fenêtre négative ou excessive,
  seuil nul ou excessif. La fixture baseline reproduit volontairement
  l'absence de validation de ces paramètres ; elle ne doit pas être présentée
  comme testée/durcie sur ces points.
- Tester le comportement sous un `search_path` hostile après préparation
  d'une version durcie séparée. La fixture baseline utilise
  `search_path = public` et ne valide pas une variante `search_path = ''`.
- Comparer les grants de tables, séquences, fonctions et schémas avec
  l'état de production relevé en lecture seule.
- Vérifier que les formulaires publics Formation, Contact et Newsletter
  restent fonctionnels de bout en bout.
- Documenter les résultats observés, versions, identifiant du projet test,
  rôles utilisés et éventuelles divergences.

## 6. Limites et critères de sortie

Ce plan SQL ne valide pas les politiques complètes de production, les
frontends, les fonctions Edge, les contrôles anti-spam externes ni les
parcours utilisateur. La fixture ne doit pas être utilisée comme migration.

Aucune modification de production ne doit être proposée avant :
1. réussite des tests des trois parcours et des refus directs ;
2. vérification des ACL effectives, propriétaires, triggers, séquences et
   schémas exposés ;
3. validation des cas de concurrence et paramètres invalides ;
4. revue de la migration réversible et de son rollback ;
5. approbation explicite avant toute écriture sur le projet partagé.
