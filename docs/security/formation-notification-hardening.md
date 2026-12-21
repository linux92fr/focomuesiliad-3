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
