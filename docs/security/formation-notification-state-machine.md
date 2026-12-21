# Modèle d'état et transitions — notification Formation

> Complément de conception à `formation-notification-hardening.md`. Proposition non appliquée. Aucun changement Supabase distant n'est autorisé.

## Décision de flux

La préinscription publique et la notification restent deux opérations distinctes :

1. Le navigateur insère la demande dans `public.formation_requests` selon les politiques publiques existantes.
2. Après confirmation de l'insertion, il appelle `notify-formation-request` avec l'identifiant de la demande.
3. La fonction serveur vérifie la demande, applique les limites, puis réclame atomiquement le droit d'envoyer.
4. L'e-mail est envoyé à l'équipe Formation.
5. Le résultat est enregistré dans la table de suivi.

L'échec des étapes 2 à 5 ne doit jamais annuler l'insertion de la demande. Il peut donc exister une demande sans notification : c'est un compromis assumé du flux non bloquant. La surveillance et une procédure de rapprochement sont nécessaires pour repérer ces cas.

Aucun trigger synchrone sur `formation_requests` n'est retenu : un trigger qui écrit l'outbox dans la transaction d'insertion ferait échouer la préinscription si l'écriture de notification échouait.

## Table de suivi proposée

Créer une table dédiée dans un schéma non exposé par la Data API (schéma à confirmer dans l'environnement du projet), plutôt que d'ajouter des colonnes à la table contenant les coordonnées personnelles.

Champs proposés :

| Champ | Rôle |
|---|---|
| `id` | UUID de la tentative logique |
| `formation_request_id` | FK vers `public.formation_requests(id)`, UNIQUE, NOT NULL |
| `status` | `processing`, `sent`, `failed` ou `unknown` |
| `attempt_count` | Nombre de prises en charge |
| `attempt_token` | Jeton aléatoire de fencing pour invalider un ancien worker |
| `lease_expires_at` | Fin du verrou de traitement |
| `provider_message_id` | Identifiant Resend si une réponse positive le fournit |
| `last_error_code` | Code technique expurgé, jamais de PII, corps de réponse ou secret |
| `created_at`, `updated_at`, `sent_at` | Horodatages |

La contrainte UNIQUE sur `formation_request_id` garantit une seule notification logique par demande. La clé étrangère doit définir explicitement le comportement de suppression ; aucune suppression en cascade des demandes ne doit être introduite sans revue de rétention.

Les états `pending` et `queued` ne sont pas retenus dans ce modèle minimal : la ligne de suivi est créée au premier appel serveur, après l'insertion publique. L'absence de ligne signifie « notification non encore prise en charge », pas « notification envoyée ».

## Transitions autorisées

| État courant | Événement | Nouvel état | Action |
|---|---|---|---|
| Absente | Première prise en charge valide | `processing` | Créer la ligne et verrouiller atomiquement |
| `processing` | Réponse positive Resend | `sent` | Enregistrer l'identifiant fournisseur et `sent_at` |
| `processing` | Échec fournisseur certain avant acceptation | `failed` | Enregistrer un code expurgé |
| `processing` | Timeout, connexion coupée ou crash après appel potentiellement accepté | `unknown` | Bloquer tout renvoi automatique |
| `processing` | Verrou expiré sans preuve que l'appel fournisseur n'a pas eu lieu | `unknown` | Ne pas réattribuer automatiquement l'envoi |
| `failed` | Reprise explicitement autorisée après diagnostic | `processing` | Nouvelle tentative avec nouveau jeton |
| `unknown` | Réconciliation prouvant l'absence d'envoi | `failed` | Reprise manuelle ensuite possible |
| `unknown` | Réconciliation prouvant l'envoi | `sent` | Enregistrer la preuve fournisseur |
| `sent` | Toute nouvelle invocation | `sent` | Répondre « déjà traité », ne jamais renvoyer |

Un état `unknown` n'est jamais réinitialisé automatiquement par expiration du verrou. Cette règle privilégie l'absence de doublon à la relance automatique.

## Prise en charge atomique

Une RPC de prise en charge, exécutable uniquement par `service_role`, doit réaliser dans une seule transaction :

- vérifier l'existence de la demande et son éligibilité temporelle ;
- créer la ligne si elle n'existe pas ;
- verrouiller la ligne concernée ;
- refuser `sent`, `processing` non expiré et `unknown` ;
- accepter une première prise en charge ou une reprise `failed` explicitement permise ;
- incrémenter `attempt_count`, générer un nouveau `attempt_token` et fixer `lease_expires_at` ;
- renvoyer uniquement le résultat minimal nécessaire au worker.

La RPC de finalisation doit exiger le même `attempt_token` que celui de la prise en charge. Un worker ancien ne peut ainsi écraser le résultat d'une tentative plus récente. Les transitions sont conditionnelles à l'état `processing` et au jeton courant.

Ne pas implémenter ces opérations par une séquence de lectures et mises à jour séparées dans TypeScript : la concurrence doit être arbitrée en base.

## Privilèges et exposition

- Schéma de suivi non exposé par la Data API, si l'organisation du projet le permet.
- RLS activée par défense en profondeur.
- Aucun accès direct `anon` ou `authenticated`.
- RPC de prise en charge et finalisation : exécution réservée à `service_role`, avec révocation explicite des privilèges par défaut.
- Si une fonction `SECURITY DEFINER` est indispensable : `SET search_path = ''`, noms d'objets entièrement qualifiés, validation stricte des paramètres et propriétaire maîtrisé.
- La clé `service_role` et la clé Resend restent exclusivement dans les secrets Edge.
- Ne pas renvoyer de coordonnées personnelles dans la réponse HTTP.

Les droits SQL, les privilèges de schéma, l'exposition Data API et RLS doivent être audités ensemble ; RLS seule ne suffit pas.

## Limitation de débit

La limite IP actuelle ne doit pas être considérée fiable tant que la provenance de l'adresse client n'est pas confirmée par la passerelle Edge. Les valeurs `x-forwarded-for` et `x-real-ip` fournies par le client ne sont pas une identité fiable.

La future implémentation doit :
- utiliser un compteur atomique distinct pour cet endpoint ;
- échouer fermé si le contrôle de débit échoue ;
- limiter aussi les tentatives par demande ;
- ne pas réutiliser les espaces de noms du flux de codes de sondage ;
- définir les seuils et fenêtres après vérification des volumes réels ;
- éviter d'enregistrer l'adresse IP brute si un identifiant pseudonymisé à durée de vie limitée suffit.

La limitation ne remplace pas l'anti-rejeu : la contrainte unique et la prise en charge atomique restent obligatoires.

## Reprise et supervision

- `failed` : reprise manuelle après examen du code d'erreur et confirmation qu'aucune acceptation fournisseur n'a eu lieu.
- `unknown` : rapprochement avec le tableau de bord ou l'API Resend à l'aide de l'identifiant fournisseur/corrélation disponible ; pas de retry aveugle.
- `processing` expiré : basculer en `unknown` via un traitement contrôlé, jamais directement en `failed`.
- Demande sans ligne de suivi : détectable par une requête de rapprochement sur les demandes récentes ; toute relance doit passer par le même mécanisme de claim.
- Journalisation : identifiant de demande, état, code technique et horodatages uniquement ; aucune adresse, aucun nom, aucun e-mail, aucune clé.

La durée de conservation des lignes de suivi et des journaux doit être fixée après revue des obligations de conservation et des besoins opérationnels.

## Questions à trancher avant migration

1. Confirmer le schéma privé retenu et son statut d'exposition Data API.
2. Vérifier les grants effectifs sur les schémas et fonctions concernés.
3. Confirmer les possibilités de réconciliation Resend et la présence éventuelle d'une clé d'idempotence fournisseur utilisable.
4. Définir les seuils de débit à partir des usages réels.
5. Définir qui peut autoriser une reprise manuelle et comment elle est auditée.
6. Définir la rétention et la purge des métadonnées.

## Tests obligatoires avant toute mise en service

- Deux appels concurrents pour le même UUID : un seul obtient le claim.
- Appel répété après `sent` : aucun second e-mail.
- Appel pendant `processing` : aucun second worker.
- Expiration du verrou après issue ambiguë : passage à `unknown`, aucun renvoi.
- Échec fournisseur certain : `failed`, puis reprise contrôlée.
- Ancien `attempt_token` : finalisation refusée.
- Échec RPC ou rate limit : aucun appel Resend.
- Utilisateur `anon`/authentifié : aucun accès direct à la table ni aux RPC privilégiées.
- Échec complet de notification après insertion : la demande reste consultable par le gestionnaire Formation.
- Formulaire public desktop/mobile : aucune régression d'inscription.

## Hors périmètre

Aucune modification de la politique d'insertion publique, des rôles gestionnaires, des données existantes, des secrets, des Edge Functions déployées ou de la configuration Supabase. Toute implémentation et tout déploiement feront l'objet d'une étape distincte et d'une autorisation explicite.


## Complément vérifié — idempotence native Resend

La documentation officielle Resend confirme que `POST /emails` accepte l'en-tête `Idempotency-Key` :
- clé de 1 à 256 caractères ;
- fenêtre de conservation de 24 heures ;
- même clé et même payload : Resend renvoie le résultat initial sans nouvel envoi ;
- même clé avec payload différent : réponse `409` ;
- requête concurrente avec même clé : réponse `409` dédiée, réessayable avec la même clé ;
- les erreurs non acceptées ne sont pas mémorisées comme succès.

Sources officielles : [documentation Resend sur les clés d'idempotence](https://resend.com/docs/dashboard/emails/idempotency-keys), [article technique Resend](https://resend.com/blog/engineering-idempotency-keys), [changelog Resend](https://resend.com/changelog/idempotency-keys).

### Conséquence pour le modèle

Utiliser une clé déterministe et stable par événement métier, par exemple `formation-request-notification/<formation_request_id>`. La clé ne doit pas être renouvelée à chaque tentative. Le corps envoyé à Resend doit rester strictement identique lors d'une reprise avec cette clé.

- Pendant les 24 heures de validité, une reprise après timeout peut réutiliser la même clé et exactement le même payload. Cela réduit fortement le risque de double envoi.
- Un `409 concurrent_idempotent_requests` doit conduire à un délai puis à une nouvelle tentative avec la même clé et le même payload, dans la fenêtre valide.
- Un `409 invalid_idempotent_request` est une erreur de cohérence : arrêter et investiguer, ne pas générer une nouvelle clé automatiquement.
- Après 24 heures, ne pas considérer la clé Resend comme une protection. Une issue ambiguë reste `unknown` et nécessite une réconciliation ou une décision manuelle.
- La clé Resend ne remplace pas le verrou PostgreSQL, la contrainte unique par demande, ni le jeton de fencing.

Le modèle de transition `processing` expiré vers `unknown` reste donc prudent : un worker de reprise peut tenter une réconciliation ou une relance strictement identique dans la fenêtre Resend, mais ne doit jamais changer le payload ou la clé. La procédure après expiration des 24 heures reste manuelle.

Cette capacité est documentée publiquement ; sa disponibilité effective sur le compte Resend du projet, les limites de rétention exactes en pratique et les règles de payload doivent être confirmées lors d'un test contrôlé avant activation.
