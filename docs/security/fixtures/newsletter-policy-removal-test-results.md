# Résultats de recette — retrait de la policy Newsletter permissive

Date : 22 décembre 2026  
Projet : Supabase de test `ywylksnoepsuhcagcxda`  
PR : #67 — `security/newsletter-remove-permissive-insert-policy`

## Portée

La migration candidate `20261222130000_remove_redundant_newsletter_insert_policy.sql` a été appliquée au projet de test uniquement, après préparation d'une fixture Newsletter minimale contenant les deux policies représentatives :
- `Allow public to subscribe` : INSERT, rôle PUBLIC, `WITH CHECK (true)` ;
- `newsletter_sub_insert` : INSERT, rôles anon/authenticated, contrôle de `is_active`, longueur et forme élémentaire de l'adresse.

La fixture a dû être adaptée car le schéma initial de test ne comportait pas `unsubscribed_at`. Elle ne reproduit donc pas intégralement la table et les parcours de production.

## Résultats

Après application de la migration :
- `Allow public to subscribe` est absente ;
- `newsletter_sub_insert` est toujours présente ;
- la RLS de la table est activée ;
- les droits SQL INSERT de anon et authenticated sont présents dans la fixture ;
- le trigger de limitation `fixture_guard_newsletter` est actif ;
- le trigger appelle `enforce_public_submission_rate` via une fonction `SECURITY DEFINER` détenue par postgres ; l'EXECUTE direct du helper reste refusé à anon.

Tests exécutés sous `SET LOCAL ROLE anon`, avec rollback des insertions de test :
- adresse valide et `is_active=true` : INSERT accepté ;
- `is_active=false` : refus RLS (42501) ;
- adresse mal formée : refus RLS (42501).

Les insertions de test valides ont été annulées dans leur transaction ; aucune donnée de recette n'a été conservée.

## Limites

- Les tests sont des requêtes SQL avec changement de rôle, pas des appels HTTP via PostgREST avec un vrai JWT anon.
- La fixture ne reproduit pas toutes les colonnes, contraintes, index, policies et fonctions du projet UES ILIAD.
- Le test ne couvre pas l'authentification administrateur, la réactivation/désactivation dans l'interface, ni la RPC réelle de désinscription par token.
- Le test ne valide pas les e-mails de bienvenue ni l'intégration frontend.
- Le contrôle du doublon n'est pas documenté comme recette fonctionnelle complète dans ce passage.

## Conclusion

Le test isolé confirme le comportement attendu de la policy INSERT après suppression de la policy permissive : une insertion conforme passe, les valeurs non conformes sont refusées. Il ne constitue pas une recette complète du parcours Newsletter de production et ne justifie aucune application sur le projet partagé.

Aucune modification n'a été effectuée sur le projet Supabase UES ILIAD. Aucune fusion ou aucun déploiement n'a été effectué.
