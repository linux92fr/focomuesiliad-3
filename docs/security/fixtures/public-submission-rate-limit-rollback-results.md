# Résultats de test du rollback — helper de limitation

Date : 22 décembre 2026  
Projet : Supabase jetable `ywylksnoepsuhcagcxda` (compte Test, eu-west-1)

> Test effectué uniquement sur le projet jetable après application de la fixture
> puis de la migration candidate. Aucun changement de production.

## Exécution

Le script `rollback-public-submission-rate-helper.sql` a été appliqué avec
succès dans le même projet isolé.

## Vérifications après rollback

- Les droits EXECUTE historiques du helper sont restaurés pour
  `anon`, `authenticated` et `service_role`.
- Les privilèges historiques SELECT/INSERT sur la table d'événements et
  USAGE sur sa séquence sont restaurés pour les rôles vérifiés.
- Les droits EXECUTE historiques des trois fonctions trigger sont restaurés.
- Les quatre fonctions sont de nouveau détenues par `postgres`, restent
  `SECURITY DEFINER` et ont `search_path=public`.
- Les trois triggers sont toujours actifs.
- Une insertion Contact sous le rôle `anon` a réussi après rollback,
  démontrant que le trigger restauré continue de fonctionner.

## Conclusion et limites

Le rollback candidat a été exécuté avec succès dans le projet de test et les
contrôles ciblés confirment la restauration des ACL, des configurations de
fonctions et du fonctionnement du trigger Contact.

Ce résultat ne garantit pas un rollback universel sur un projet dont les grants
ou objets auraient évolué depuis l'audit du 21/12/2026. Avant toute utilisation
sur un autre environnement, comparer les ACL et définitions actuelles à la
baseline documentée. Le rollback restaure volontairement les privilèges
historiques exposés et ne doit pas être exécuté en production sans décision
explicite.

Les données synthétiques accumulées dans le projet jetable ont été conservées
pendant le test ; aucune donnée de production n'a été concernée.
