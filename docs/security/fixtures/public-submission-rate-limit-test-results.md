# Résultats de recette isolée — helper de limitation des soumissions

Date : 22 décembre 2026  
Projet : Supabase jetable `ywylksnoepsuhcagcxda` (compte Test, région eu-west-1)  
Branche : `security/formation-notification-hardening`

> Ces résultats concernent uniquement la fixture réduite et le projet jetable.
> Ils ne constituent pas une recette des parcours UI ni une validation de production.
> Aucun objet, donnée ou paramètre du projet UES ILIAD de production n'a été modifié.

## Installation

- Contrôle préalable : les quatre tables, le helper et les fonctions trigger étaient absents.
- Fixture `public-submission-rate-limit-fixture.sql` appliquée avec succès.
- Quatre tables créées : `public_submission_events`, `formation_requests`,
  `contact_messages`, `newsletter_subscribers`.
- Trois triggers créés et actifs.
- Baseline vérifiée : privilèges historiques simulés présents sur helper,
  table et séquence.

## Migration candidate

La migration `20261222090000_harden_public_submission_rate_helper.sql`
a été appliquée avec succès sur le projet jetable.

Contrôles après migration :
- `anon` et `authenticated` : aucun privilège direct table/séquence,
  aucun EXECUTE helper ou fonctions trigger.
- `service_role` : privilèges table/séquence conservés ; EXECUTE helper
  et fonctions trigger retiré.
- `postgres` conserve ses droits de propriétaire.
- Les trois triggers sont toujours actifs.
- Les quatre fonctions ont `search_path` vide.

## Tests réussis

| Test | Résultat |
|---|---|
| Formation : deux insertions sous `anon`, troisième refusée | Réussi |
| Contact : deux insertions sous `anon`, troisième refusée | Réussi |
| Newsletter : trigger actif sous `anon`, doublon refusé par UNIQUE | Réussi |
| Newsletter : trois appels helper, quatrième refusé | Réussi |
| Formation : deux insertions sous `authenticated` | Réussi |
| Contact : deux insertions sous `authenticated` | Réussi |
| Newsletter : insertion sous `authenticated` | Réussi |
| Appel direct helper sous `anon` | Refus permission |
| SELECT direct table sous `anon` | Refus permission |
| INSERT/UPDATE/DELETE/TRUNCATE directs table sous rôles API | Refus permission |
| Accès direct séquence sous rôles API | Refus permission |
| Bucket inconnu | Refus `22023` |
| Fenêtre ou seuil ne correspondant pas au bucket | Refus `22023` |
| Identité vide ou >1024 caractères | Refus `22023` |
| `search_path` de session hostile (`pg_temp, public`) | Appel helper réussi |
| Concurrence : quatre appels simultanés même identité, quota 2 | Deux acceptés, deux refusés ; deux événements persistés |

Le test de concurrence a été réalisé par quatre appels SQL indépendants lancés
simultanément via le connecteur. Deux appels ont réussi et deux ont reçu
l'erreur métier de quota ; le comptage final a confirmé exactement deux
événements.

## Limites

- Les insertions `authenticated` ont été simulées avec `SET ROLE authenticated`
  dans des appels SQL privilégiés. Ce n'est pas un test HTTP/PostgREST avec
  un vrai JWT utilisateur.
- La fixture simplifie les tables, policies et contraintes ; elle ne reproduit
  pas le schéma complet de production.
- Le test de `search_path` hostile confirme le comportement du helper dans
  cette configuration, mais ne constitue pas un audit exhaustif de toutes les
  fonctions et objets SQL.
- Le comportement des parcours frontend et Edge Functions n'a pas été testé.
- Le rollback n'a pas été exécuté ; son fonctionnement reste à vérifier dans
  le même environnement jetable avant toute proposition d'application ailleurs.

## Conclusion

La migration candidate a passé les contrôles SQL principaux dans l'environnement
jetable : continuité des trois triggers après révocation, refus des accès directs,
conservation des quotas, validations des paramètres et concurrence.

Cela justifie de poursuivre la revue de la migration et du rollback. Cela ne
constitue ni une autorisation de migration sur UES ILIAD, ni une recommandation
de déploiement. Toute modification du projet partagé/production exige une
approbation explicite distincte.
