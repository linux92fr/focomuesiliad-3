# Plan de recette — policy INSERT Newsletter renforcée

Branche : `security/newsletter-strict-insert-policy`

## Changement proposé

La migration `20261221120000_harden_newsletter_public_insert.sql` remplace la policy dédiée `newsletter_sub_insert` par une policy explicite pour les rôles `anon` et `authenticated`.

Elle exige :
- une adresse comprise entre 6 et 254 caractères ;
- une adresse déjà normalisée en minuscules, sans espaces ;
- une forme élémentaire `local@domaine.extension` ;
- `is_active = true) ;
- `unsubscribed_at IS NULL`.

La policy `newsletter_sub_admin` est vérifiée avant modification et n'est pas modifiée par cette migration. La migration échoue si la table ou cette policy admin attendue est absente.

## Recette SQL à effectuer sur une base de test fidèle

| Cas | Rôle | Résultat attendu |
|---|---|---|
| Adresse valide normalisée | anon | INSERT accepté |
| Adresse avec majuscules ou espaces | anon | INSERT refusé |
| Adresse sans domaine/extension | anon | INSERT refusé |
| Adresse vide ou trop longue | anon | INSERT refusé |
| `is_active = false` | anon | INSERT refusé |
| `unsubscribed_at` non NULL | anon | INSERT refusé |
| Adresse déjà existante | anon | violation de l'unicité, sans doublon |
| Insertion publique valide | authenticated non-admin | INSERT accepté |
| Gestion administrative | admin | À vérifier selon la policy et les privilèges existants |

## Limites et précautions

- Le contrôle de format est volontairement élémentaire ; il ne prétend pas valider toutes les adresses acceptées par les standards e-mail.
- Le contrôle d'unicité reste assuré par la contrainte UNIQUE existante sur `email`.
- Une policy RLS ne remplace pas les privilèges SQL, les validations applicatives ni la protection anti-robot / limitation de débit.
- Cette migration n'a pas été exécutée sur Supabase de production.
- Aucun test HTTP avec JWT réel n'est revendiqué à ce stade.
- La migration de retrait de l'ancienne policy permissive (PR #67) reste séparée et ne doit pas être fusionnée avant validation de cette migration et de la compatibilité effective des policies sur une base de test fidèle.
