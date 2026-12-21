# Plan de recette — policy INSERT Newsletter renforcée

Branche : `security/newsletter-strict-insert-policy`

## Changement proposé

La migration `20261221120000_harden_newsletter_public_insert.sql` :
- remplace la policy `newsletter_sub_insert` par une policy explicite pour les rôles `anon` et `authenticated` ;
- supprime, si elle existe, la policy historique `Allow public to subscribe`, mais uniquement après vérification qu'il s'agit bien d'une policy INSERT permissive inconditionnelle ;
- échoue en cas de définition inattendue de cette policy ou si la policy admin attendue est absente.

Cette suppression dans la même transaction est nécessaire : PostgreSQL combine les policies RLS permissives par OR. Conserver une policy publique avec `WITH CHECK (true)` neutraliserait donc le nouveau contrôle.

La policy `newsletter_sub_admin` est vérifiée avant modification et n'est pas modifiée par cette migration.

La nouvelle policy publique exige :
- une adresse comprise entre 6 et 254 caractères ;
- une adresse déjà normalisée en minuscules, sans espaces ;
- une forme élémentaire `local@domaine.extension` ;
- `is_active = true` ;
- `unsubscribed_at IS NULL`.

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
| Policy historique absente | migration | Migration acceptée |
| Policy historique présente avec définition attendue | migration | Policy historique supprimée |
| Policy historique présente avec définition inattendue | migration | Migration annulée avec erreur |

## Limites et précautions

- Le contrôle de format est volontairement élémentaire ; il ne prétend pas valider toutes les adresses acceptées par les standards e-mail.
- Le contrôle d'unicité reste assuré par la contrainte UNIQUE existante sur `email`.
- Une policy RLS ne remplace pas les privilèges SQL, les validations applicatives ni la protection anti-robot / limitation de débit.
- Cette migration n'a pas été exécutée sur Supabase de production.
- Aucun test HTTP avec JWT réel n'est revendiqué à ce stade.
- La PR #67 doit être revue à la lumière de cette suppression atomique : sa migration de retrait peut constater que la policy historique est déjà absente, mais ses préconditions doivent rester cohérentes avec la définition réelle des policies dans chaque environnement.
