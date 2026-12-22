# Durcissement de la notification des demandes de formation

> Document de conception — proposition non appliquée. Aucun changement Supabase distant n'est autorisé par ce document.

## Contexte vérifié

Le portail Formation enregistre d'abord la ligne dans `public.formation_requests`, puis appelle `notify-formation-request` avec son identifiant. L'échec de notification est journalisé côté navigateur et ne doit pas annuler l'inscription.

La fonction actuelle utilise `SUPABASE_SERVICE_ROLE_KEY` pour relire la demande et Resend pour envoyer un e-mail à l'équipe Formation. Elle limite les appels avec une lecture suivie d'un `upsert` ou d'un `update` sur `public.rate_limits`. Cette séquence n'est pas atomique ; ses erreurs sont journalisées sans bloquer l'envoi. Le même identifiant peut déclencher plusieurs e-mails pendant la fenêtre de quinze minutes.

La table `public.rate_limits` existante possède une contrainte unique sur `(ip_address, endpoint)`, un index sur `window_start` et une politique RLS réservée à `service_role`. La migration `202612170002_survey_code_rate_limits.sql` fournit un exemple de compteur atomique par `INSERT ... ON CONFLICT DO UPDATE`.

## Objectifs

- Conserver l'inscription publique et son comportement actuel.
- Conserver l'e-mail comme notification secondaire : une panne e-mail ne supprime ni ne bloque l'enregistrement de la demande.
- Empêcher qu'un identifiant de demande connu suffise à provoquer des envois répétés.
- Rendre les limites de débit atomiques et fail-closed.
- Ne pas exposer de clé privilégiée ni de secret durable dans le navigateur.
- Permettre une reprise contrôlée si Resend échoue ou si la fonction s'arrête pendant l'envoi.

## Architecture proposée

### 1. État de notification persistant

Ajouter à la demande un état dédié, ou une table de suivi séparée, avec au minimum :
- identifiant de demande (clé unique) ;
- état `pending`, `processing`, `sent` ou `failed` ;
- horodatages de création, prise en charge et envoi ;
- identifiant de tentative et date d'expiration du verrou de traitement ;
- code d'erreur technique expurgé, sans PII ni secret.

La décision entre colonnes dans `formation_requests` et table dédiée doit être prise après vérification des usages, des droits et des contraintes de rétention. Préférer une table dédiée si cela évite d'élargir l'exposition des données personnelles du formulaire.

### 2. Prise en charge atomique et anti-rejeu

Le navigateur ne doit plus pouvoir déclencher librement un envoi répétable avec le seul UUID. La prise en charge doit être atomique côté PostgreSQL : une seule tentative peut obtenir le verrou d'une demande à la fois. Une demande déjà marquée `sent` est toujours refusée comme doublon.

La fonction SQL doit être strictement limitée à `service_role` : `SECURITY DEFINER` uniquement si nécessaire, `SET search_path = ''`, noms de tables qualifiés, révocation explicite de `EXECUTE` à `PUBLIC`, `anon` et `authenticated`, puis autorisation explicite de `service_role`. Aucun droit direct supplémentaire sur la table de suivi ne doit être accordé au navigateur.

### 3. Limitation atomique

Réutiliser `public.rate_limits` avec des espaces de noms dédiés, sans réutiliser le compteur des sondages :
- clé IP pour le débit global de l'endpoint ;
- clé demande pour empêcher les tentatives répétées sur une même demande.

La fonction de consommation doit faire l'incrémentation et le contrôle de seuil dans une seule transaction. Une erreur SQL ou un résultat indéterminé doit interrompre l'envoi (fail-closed). Le seuil exact et la durée de fenêtre seront documentés dans la migration et testés.

Ne faire confiance à `cf-connecting-ip` que si l'Edge Runtime/gateway garantit que l'en-tête est remplacé par le proxy de confiance. Les en-têtes `x-forwarded-for` et `x-real-ip` ne doivent pas être considérés comme fiables sans confirmation de leur provenance. À défaut d'IP fiable, ne pas fabriquer une identité IP ; conserver une limite par demande et ajouter une protection anti-automatisation adaptée.

### 4. Envoi et reprise

Flux recommandé :
1. Valider strictement la méthode, le JSON et l'UUID.
2. Charger la demande et vérifier qu'elle existe et respecte la fenêtre d'éligibilité définie.
3. Consommer atomiquement la limite de débit.
4. Acquérir atomiquement le verrou anti-doublon.
5. Envoyer l'e-mail via Resend.
6. Marquer `sent` uniquement après une réponse positive du fournisseur.
7. En cas d'échec certain, marquer `failed` et autoriser une reprise contrôlée.
8. En cas d'issue ambiguë (timeout après acceptation possible par Resend), ne pas relancer automatiquement sans mécanisme d'idempotence fournisseur ou procédure de réconciliation, afin d'éviter les doublons.

L'e-mail et PostgreSQL ne forment pas une transaction distribuée. Un verrou expirant permet la reprise après crash, mais ne garantit pas à lui seul l'absence absolue de doublon après un timeout réseau. Cette limite doit être explicitée.

## Points à ne pas modifier

- Ne pas exiger de connexion pour soumettre une demande de formation.
- Ne pas rendre la notification e-mail bloquante pour l'inscription.
- Ne pas exposer `service_role`, Resend API key, jeton interne ou secret dans le frontend.
- Ne pas ajouter de CAPTCHA sans vérifier son impact sur l'accessibilité et le parcours d'inscription.
- Ne pas modifier les politiques RLS existantes de `formation_requests` dans le cadre de la correction sans audit séparé.
- Ne pas déployer, appliquer de migration ou modifier les secrets/configurations Supabase sans autorisation explicite.

## Plan d'implémentation et de validation

1. Auditer les usages de `formation_requests`, les droits et la rétention des données avant de choisir la forme du suivi.
2. Créer une migration locale/revue avec contraintes, index, RLS et privilèges minimaux.
3. Ajouter une RPC atomique de prise en charge et une RPC de finalisation contrôlée.
4. Adapter l'Edge Function pour échouer fermé et ne jamais renvoyer de PII.
5. Adapter le frontend seulement si le contrat d'appel change ; préserver l'inscription en cas d'échec de notification.
6. Tests SQL : appels concurrents, demande déjà envoyée, verrou en cours, verrou expiré, échec et reprise, rôle non autorisé.
7. Tests Edge : UUID invalide, demande absente/ancienne, dépassement de débit, échec RPC, Resend 4xx/5xx, timeout et envoi réussi.
8. Tests de non-régression du formulaire public sur mobile et desktop.

## Statut

- Conception uniquement.
- Aucune migration ajoutée ou appliquée.
- Aucune Edge Function modifiée ou déployée.
- Aucune donnée, politique, secret ou configuration distante modifiée.


## Audit complémentaire Supabase — lecture seule (21 décembre 2026)

Projet examiné : UES ILIAD `qinekdmyycyujsrcsfbe`. Les requêtes exécutées étaient des lectures de catalogues PostgreSQL uniquement.

### Schémas

- Aucun schéma applicatif `private` n'existe actuellement.
- Le schéma `public` existe et accorde `USAGE` à `anon`, `authenticated` et `service_role`.
- Les schémas internes `supabase_migrations` et `cron` ne sont pas accessibles en `USAGE` aux rôles API examinés.
- Conclusion : la proposition de table de suivi dans un schéma privé nécessite d'abord la création et la configuration de ce schéma ; elle ne peut pas être considérée comme déjà disponible.

### Privilèges SQL et RLS

L'inventaire `information_schema.role_table_grants` montre des privilèges SQL directs très larges sur `public.formation_requests` et `public.rate_limits` pour `anon` et `authenticated` (notamment SELECT, INSERT, UPDATE et DELETE), en plus de `service_role`.

Cela ne prouve pas à lui seul un accès effectif aux lignes : les politiques RLS limitent les opérations. En particulier, l'état précédemment relevé de `rate_limits` ne prévoit qu'une politique réservée à `service_role`, et les politiques de `formation_requests` restreignent les opérations de lecture/modification. Toutefois, les privilèges SQL sont une couche distincte de RLS : cette attribution large est un point de durcissement à examiner séparément, sans révocation improvisée qui pourrait casser le formulaire public ou des clients existants.

Les fonctions `update_formation_updated_at` et `decrement_places_formation` sont des fonctions ordinaires (`SECURITY INVOKER`) avec EXECUTE public selon leur ACL actuelle. `guard_formation_submission` est `SECURITY DEFINER` et son ACL observée inclut PUBLIC, anon, authenticated et service_role. Son corps, son search_path, ses appels et ses effets doivent être audités avant toute décision ; ce constat ne justifie pas une révocation immédiate.

### Décision d'architecture

Avant de créer la table de suivi :
1. confirmer la liste exacte des schémas exposés par la Data API/PostgREST et le rôle de configuration correspondant ;
2. proposer un schéma dédié non exposé, puis vérifier ses privilèges `USAGE` et ceux des objets ;
3. limiter les privilèges de table au strict nécessaire, indépendamment de RLS ;
4. restreindre les fonctions RPC à `service_role` avec ACL explicite ;
5. vérifier séparément les droits hérités, les ACL de séquence éventuelles et les politiques RLS.

L'audit actuel n'a pas permis de confirmer la configuration Data API des schémas exposés ; ne pas assimiler l'absence de `USAGE` à une preuve complète de non-exposition API. Aucun privilège, schéma, fonction, rôle ou paramètre distant n'a été modifié.


## Audit complémentaire — trigger et limitation publique (lecture seule, 21 décembre 2026)

### Chaîne de déclenchement

Le trigger live est :
`BEFORE INSERT ON public.formation_requests FOR EACH ROW EXECUTE FUNCTION public.guard_formation_submission()`.

La fonction `guard_formation_submission()` est `SECURITY DEFINER`, avec `search_path = public`. Elle appelle :
`public.enforce_public_submission_rate('formation', NEW.email || ':' || NEW.formation_title || ':' || NEW.session_start::text, 3600, 2)`.

La fonction appelée `enforce_public_submission_rate(text,text,integer,integer)` est elle aussi `SECURITY DEFINER`, avec `search_path = public`. Elle :
- calcule un hash MD5 de l'identité normalisée ;
- prend un advisory transaction lock ;
- supprime les événements vieux de plus de deux jours ;
- compte les événements de la fenêtre ;
- refuse à partir du seuil ;
- insère un événement de soumission.

La table `public.public_submission_events` a RLS activée, sans politique retournée par `pg_policies`. Les privilèges SQL catalogués pour anon/authenticated/service_role sont toutefois larges, comme pour les deux autres tables inspectées ; RLS sans policy empêche normalement ces rôles de lire/écrire directement les lignes, mais ne neutralise pas une fonction `SECURITY DEFINER` autorisée à les manipuler.

### Point de sécurité prioritaire

L'ACL actuelle de `enforce_public_submission_rate` autorise EXECUTE à `PUBLIC`, `anon`, `authenticated` et `service_role`. Or cette fonction accepte des paramètres contrôlables par son appelant : bucket, identité, durée et seuil. Elle n'est pas limitée à l'usage interne du trigger.

Cela ouvre au minimum une surface d'abus de la fonction privilégiée : création d'événements artificiels pour des identités/buckets choisis, consommation des quotas de vraies demandes, ou travail coûteux via des paramètres de fenêtre/seuil non contraints. L'impact exact dépend de l'exposition RPC et doit être confirmé par les réglages Data API, mais l'ACL SQL est déjà un constat suffisant pour classer le point en priorité haute.

La fonction trigger `guard_formation_submission` a elle aussi une ACL EXECUTE publique. L'exécution directe d'une fonction trigger est généralement refusée par PostgreSQL hors contexte trigger ; ce n'est pas le vecteur principal. Le point prioritaire est la fonction helper ordinaire `enforce_public_submission_rate`.

### Recommandation, sans application

- Révoquer EXECUTE de `PUBLIC`, `anon` et `authenticated` sur la fonction helper, et accorder seulement au rôle interne strictement requis après analyse du propriétaire et du contexte trigger. Vérifier si l'appel depuis la fonction trigger SECURITY DEFINER continue de fonctionner avec les ACL retenues.
- Si l'appel interne par trigger impose une stratégie de privilèges différente, encapsuler le contrôle dans une fonction privée non exposée, avec paramètres constants/validés et `search_path` sûr (`pg_catalog` + qualification complète des objets).
- Définir un `search_path` vide ou minimal et qualifier tous les objets par schéma pour les fonctions SECURITY DEFINER. `search_path=public` n'est pas le choix le plus défensif.
- Ajouter des tests de non-régression : INSERT public autorisé dans les conditions prévues, seuil de deux demandes par identité/formation/fenêtre, troisième refus, impossible d'appeler la fonction helper depuis anon/authenticated, impossibilité de polluer d'autres buckets/identités.
- Examiner aussi les ACL des tables `public_submission_events`, `formation_requests`, `rate_limits` et réduire les privilèges SQL inutiles dans une migration séparée, après cartographie des consommateurs.

### RLS de Formation

Les politiques live observées sur `formation_requests` sont cohérentes avec le modèle métier :
- INSERT public pour `anon` et `authenticated`, seulement si `status='nouvelle'`, `efo_status='a_faire'`, `fo_member_current=true`, `notes IS NULL`.
- SELECT et UPDATE pour `authenticated` avec rôle `gestionnaire_formation`.
- Pas de policy DELETE observée.

Sur `formations` :
- SELECT pour public selon rôle admin, représentant ou adhérent ;
- ALL pour admin.

Le trigger de limitation s'exécute avant l'insertion publique et doit être conservé dans toute correction. Ne pas supprimer la protection existante en durcissant les fonctions.

Aucune fonction, ACL, policy, trigger, table, rôle ou donnée n'a été modifié.


## Audit des dépendances du helper de limitation — lecture seule (21 décembre 2026)

Un contrôle complémentaire des catalogues PostgreSQL a identifié que le helper n'est pas utilisé uniquement par Formation. Trois fonctions trigger `SECURITY DEFINER`, toutes détenues par `postgres`, l'appellent :

| Fonction appelante | Table protégée | Paramètres actuels |
|---|---|---|
| `guard_formation_submission()` | `public.formation_requests` | bucket `formation`, fenêtre 3600 s, seuil 2 |
| `guard_contact_submission()` | `public.contact_messages` | bucket `contact`, fenêtre 900 s, seuil 2 |
| `guard_newsletter_submission()` | `public.newsletter_subscribers` | bucket `newsletter`, fenêtre 3600 s, seuil 3 |

Les trois triggers sont actifs. Le helper `public.enforce_public_submission_rate(text,text,integer,integer)` appartient à `postgres`, est `SECURITY DEFINER`, et son ACL live accorde EXECUTE à `PUBLIC`, `anon`, `authenticated` et `service_role`. Les trois fonctions trigger ont également ces ACL larges. Le `search_path` observé est `public` pour les quatre fonctions.

**Conséquence importante :** ne pas restreindre le helper au seul bucket `formation` et ne pas modifier son contrat sans traiter simultanément les parcours Contact et Newsletter. Le helper est un point commun de protection à trois parcours publics.

### Proposition SQL de revue — non appliquée

Le propriétaire des trois fonctions appelantes et du helper est `postgres`. Une fonction `SECURITY DEFINER` s'exécute avec les privilèges de son propriétaire ; l'appel interne au helper peut donc être conservé après révocation des droits d'appel direct aux rôles API, sous réserve d'une validation en environnement de test. La proposition minimale à évaluer est :

```sql
-- Réduire l'exposition RPC du helper partagé.
REVOKE EXECUTE ON FUNCTION public.enforce_public_submission_rate(text, text, integer, integer)
  FROM PUBLIC, anon, authenticated, service_role;

-- Les fonctions SECURITY DEFINER propriétaires (postgres) continuent
-- d'appeler le helper en tant que propriétaire.
-- Ne pas accorder EXECUTE à anon/authenticated pour rétablir les appels.

-- Réduire l'accès SQL direct à la table interne de comptage.
REVOKE ALL PRIVILEGES ON TABLE public.public_submission_events
  FROM PUBLIC, anon, authenticated;

-- service_role et postgres ne sont pas modifiés par cette seconde instruction.
```

Cette proposition ne doit pas être exécutée telle quelle en production. Avant migration :
1. reproduire la révocation dans un projet/branche de test et confirmer que les trois INSERT publics légitimes continuent de fonctionner via leurs triggers ;
2. confirmer que `anon` et `authenticated` ne peuvent plus appeler directement le helper ni manipuler la table ;
3. vérifier les éventuels droits hérités par appartenance à d'autres rôles et les privilèges accordés à `PUBLIC` ;
4. examiner les ACL des trois fonctions trigger : leur révocation directe peut être envisagée séparément, mais ne pas la confondre avec l'ACL du helper ;
5. définir une migration réversible et des tests de non-régression pour Formation, Contact et Newsletter.

### Durcissement complémentaire du corps

Lors de la migration, remplacer `SET search_path = public` des fonctions `SECURITY DEFINER` par un chemin minimal sûr, idéalement `SET search_path = ''`, puis qualifier explicitement les objets applicatifs par leur schéma. Les fonctions intégrées peuvent être qualifiées `pg_catalog` si nécessaire. Pour le helper, valider aussi les paramètres (`p_bucket` parmi les trois buckets constatés, durée et seuil dans des bornes explicites, identité non vide et de longueur limitée) sans modifier les seuils métier existants.

Le contrôle live des ACL de `public.public_submission_events` confirme des privilèges SQL directs très larges accordés à `anon` et `authenticated` (dont SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES et TRIGGER). La table a RLS activée sans policy. Le `REVOKE ALL` proposé vise cette couche SQL distincte de RLS ; il doit être testé avec les triggers avant toute application.

Aucune requête d'écriture n'a été exécutée. Aucun privilège, trigger, fonction, table ou donnée live n'a été modifié.


## Plan de test reproductible pour le helper partagé

### Environnement requis

Le projet de test actuellement disponible ne contient pas les tables ni les fonctions concernées. Il ne constitue donc pas une base de validation. Le test doit être réalisé dans une branche Supabase de développement issue d'un schéma de référence cohérent, ou dans un projet isolé restauré depuis une structure contrôlée. Ne pas copier de données personnelles de production : seules la structure, les fonctions, triggers, policies et grants nécessaires doivent être reproduits, avec données synthétiques.

Préconditions avant toute migration :
- versions exactes des trois fonctions trigger, du helper, des trois tables et de public_submission_events documentées ;
- propriétaires, proconfig, ACL de fonctions, grants de tables, RLS et policies exportés ;
- rôles de test anon, authenticated et service_role, sans secret de production ;
- méthode d'accès identique à celle des formulaires publics (Data API / client Supabase), pas seulement exécution SQL en tant que propriétaire.

### Matrice de non-régression

| Cas | Contexte | Résultat attendu |
|---|---|---|
| F1 | Première inscription Formation valide | INSERT accepté, événement de limitation créé |
| F2 | Deuxième inscription de même identité/bucket dans la fenêtre | INSERT accepté |
| F3 | Troisième inscription dans la fenêtre | INSERT refusé par le trigger, message métier conservé |
| C1–C3 | Même séquence pour Contact | 2 acceptées, troisième refusée |
| N1–N4 | Même séquence pour Newsletter | 3 acceptées, quatrième refusée |
| S1 | Appel RPC direct du helper par anon | refus d'autorisation |
| S2 | Appel RPC direct du helper par authenticated | refus d'autorisation |
| S3 | Appel direct par service_role | résultat conforme à la décision d'ACL documentée ; aucun usage applicatif ne doit être présumé |
| S4 | SELECT/INSERT/UPDATE/DELETE/TRUNCATE direct sur public_submission_events par anon et authenticated | refus d'autorisation |
| S5 | Appel des trois formulaires via les vrais endpoints publics | même comportement fonctionnel qu'avant la correction |
| S6 | Deux demandes simultanées pour la même identité | verrouillage et seuil respectés, pas de dépassement |
| S7 | Identité vide, bucket inconnu, fenêtre/seuil hors bornes | refus contrôlé sans insertion d'événement |
| S8 | search_path hostile / objets homonymes dans un schéma contrôlé | aucune résolution vers un objet non approuvé |

Les essais de seuil doivent utiliser une identité synthétique neuve par cas, ou nettoyer uniquement les données synthétiques dans l'environnement isolé. Ne jamais purger les événements réels pour faciliter un test.

### Contrôles de sécurité après migration candidate

1. Rejouer les tests ci-dessus après application de la migration candidate.
2. Comparer les ACL avant/après et confirmer que les droits hérités par appartenance à des rôles n'ouvrent pas l'accès.
3. Vérifier has_function_privilege pour anon, authenticated, service_role et le propriétaire sur le helper et les fonctions trigger.
4. Vérifier les privilèges effectifs sur public_submission_events, en plus de RLS.
5. Vérifier que les trois fonctions trigger restent attachées et actives.
6. Contrôler que les compteurs et seuils métier restent inchangés : Formation 2/3600 s, Contact 2/900 s, Newsletter 3/3600 s.
7. Documenter le rollback et confirmer qu'il restaure précisément les ACL antérieures sans supprimer les événements.

### Critère de sortie

Aucune migration ne doit être proposée à la production tant que tous les tests F, C, N et S ne sont pas passés dans un environnement isolé, que les ACL effectives ne sont pas vérifiées, et que le responsable métier a validé le maintien des trois parcours publics. Les tests de concurrence doivent être exécutés avec des requêtes réellement concurrentes, pas séquentiellement.

Ce plan décrit des tests à exécuter ; aucun de ces tests n'a été exécuté dans le projet de production ni dans le projet de test vierge. Il ne constitue pas une preuve de recette.


### Référence exacte des fonctions live (lecture seule, 21/12/2026)

Le relevé `pg_get_functiondef` du projet UES ILIAD confirme les corps suivants. Ils sont reproduits ici comme référence d'audit, pas comme script à exécuter :

- `guard_formation_submission()` appelle le helper avec le bucket `formation`, l'identité concaténée `NEW.email || ':' || NEW.formation_title || ':' || NEW.session_start::text`, une fenêtre de 3600 secondes et un seuil de 2.
- `guard_contact_submission()` appelle le helper avec `NEW.email`, le bucket `contact`, 900 secondes et un seuil de 2.
- `guard_newsletter_submission()` appelle le helper avec `NEW.email`, le bucket `newsletter`, 3600 secondes et un seuil de 3.
- Ces trois fonctions sont `SECURITY DEFINER`, avec `search_path = public`, et appellent toutes le helper qualifié `public.enforce_public_submission_rate`.
- Le helper est `SECURITY DEFINER`, `search_path = public`, calcule `md5(lower(trim(coalesce(p_identity, ''))))`, prend un verrou transactionnel via `pg_advisory_xact_lock(hashtext(p_bucket || ':' || v_identity_hash))`, purge les événements de plus de deux jours, compte les événements récents et insère un nouvel événement si le seuil n'est pas atteint.

La fixture de test devra reprendre ces paramètres et la structure exacte de la table d'événements (id bigint, bucket text, identity_hash text, created_at timestamptz), mais ne doit pas créer des tables publiques factices aux noms des tables de production dans un projet partagé. Les tables minimales de test doivent être isolées dans un schéma ou une base jetable, avec les mêmes colonnes utilisées par les triggers. Il faudra également reprendre les contraintes et valeurs par défaut nécessaires à chaque INSERT de test, sans données réelles.

Point de vigilance : le helper actuel ne valide pas explicitement `p_bucket`, `p_window_seconds` ou `p_max_requests`. Les tests S7 doivent donc d'abord caractériser le comportement actuel, puis vérifier que les validations proposées refusent les valeurs hors contrat, sans changer les trois paramètres métier des triggers. Le verrou utilise `hashtext` ; les essais de concurrence doivent confirmer le résultat fonctionnel malgré les collisions possibles de hash, sans supposer une unicité cryptographique du verrou.


## Migration candidate — helper public de limitation (22 décembre 2026)

Deux fichiers de travail ont été ajoutés, sans exécution :

- `supabase/migrations/20261222090000_harden_public_submission_rate_helper.sql`
- `docs/security/fixtures/rollback-public-submission-rate-helper.sql`

La migration candidate :
- vérifie en précondition le propriétaire `postgres`, les trois fonctions appelantes `SECURITY DEFINER` et leurs `search_path=public`, ainsi que la présence de leurs triggers actifs ;
- remplace le helper avec `search_path = ''`, noms d'objets qualifiés, identité normalisée non vide et limitée à 1024 caractères ;
- autorise uniquement les trois buckets constatés et impose exactement les fenêtres/seuils actuels (Formation 3600/2, Contact 900/2, Newsletter 3600/3) ;
- révoque EXECUTE du helper et des trois fonctions trigger à `PUBLIC`, `anon`, `authenticated` et `service_role` ;
- retire les privilèges SQL directs de `PUBLIC`, `anon` et `authenticated` sur la table d'événements et sa séquence, sans retirer les droits de `service_role` ;
- conserve les triggers et leur logique métier, en passant leurs fonctions à `search_path = ''`.

Le retrait d'EXECUTE à `service_role` sur le helper est volontaire : les trois triggers l'appellent depuis des fonctions `SECURITY DEFINER` détenues par `postgres`. Ce comportement doit être prouvé sur un environnement isolé fidèle au schéma live. La migration échoue volontairement si les propriétaires ou configurations observés ne correspondent pas aux préconditions ; elle ne doit pas être forcée.

Le rollback restaure les corps et `search_path=public` relevés lors de l'audit, ainsi que les grants historiques observés sur helper, fonctions trigger, table et séquence. Il conserve les événements déjà enregistrés. Il ne constitue pas un rollback universel si les ACL ont changé indépendamment depuis l'audit.

**Points restant à valider avant toute application, même en test :**
1. La fixture actuelle est réduite et ne permet pas de prouver les propriétaires PostgreSQL réels ni les privilèges implicites de l'environnement.
2. Restaurer un schéma de test fidèle avec les noms réels des fonctions, triggers, contraintes, propriétaires, grants, RLS et séquences.
3. Vérifier le comportement PostgreSQL des fonctions trigger après révocation EXECUTE et le fonctionnement des trois INSERT publics.
4. Tester les valeurs de paramètres invalides, les limites de longueur, les appels concurrents et le rollback.
5. Revoir les ACL effectives par héritage de rôles et les privilèges de schéma.
6. Faire relire la migration et son rollback avant toute exécution.

Aucun SQL de cette migration ou du rollback n'a été exécuté. Aucun objet Supabase, privilège, trigger, fonction, donnée ou configuration distante n'a été modifié.


### Revue SQL complémentaire — séquence et signature (lecture seule, 22 décembre 2026)

Un contrôle supplémentaire des catalogues du projet UES ILIAD a confirmé :
- la séquence de la colonne `id` de `public.public_submission_events` est bien `public.public_submission_events_id_seq` ;
- le helper live expose les arguments avec valeurs par défaut `p_window_seconds DEFAULT 900` et `p_max_requests DEFAULT 3` ;
- son `proconfig` est exactement `search_path=public` ;
- les index de la table sont `public_submission_events_lookup` et `public_submission_events_pkey`.

La migration candidate a été ajustée dans le commit `42b92e8a697bd8933a7e6f0ee7986ff2d5ad8324` :
- le préflight vérifie maintenant que la séquence attendue existe et est bien celle de la colonne `id` ;
- les valeurs par défaut du helper sont conservées dans sa nouvelle signature, pour éviter une modification inutile du contrat SQL, même si les appels directs doivent être révoqués.

Cette vérification reste une lecture de catalogues ; elle ne compile pas et n'exécute pas la migration candidate. Les tests de syntaxe et de comportement PostgreSQL, en particulier l'appel du helper depuis les fonctions trigger après révocation EXECUTE, restent à réaliser sur un environnement isolé fidèle au schéma live. Aucun objet Supabase distant n'a été modifié.
