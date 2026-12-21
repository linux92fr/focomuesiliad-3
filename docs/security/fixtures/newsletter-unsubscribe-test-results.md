# Recette complémentaire — désinscription Newsletter

Date : 22 décembre 2026  
Projet : Supabase de test `ywylksnoepsuhcagcxda`  
PR : #67

## Préparation

La fixture minimale ne contenait pas `unsubscribed_at`, colonne utilisée par la fonction de désinscription de production. Elle a été ajoutée au projet de test.

La fixture contenait une adresse synthétique qui ne satisfaisait pas la contrainte de format e-mail. Pour éviter toute suppression de donnée de test, la contrainte de format a été remplacée dans cette fixture par un contrôle élémentaire équivalent pour les cas testés (présence de `@` et d'un point dans le domaine), ajouté `NOT VALID` afin de ne pas revalider la ligne synthétique préexistante. Ce n'est pas une copie de la contrainte de production.

La fonction `public.unsubscribe_newsletter(uuid)` a été installée dans le projet de test avec le corps de la migration versionnée `20261004092500_secure_newsletter_unsubscribe.sql`, puis les droits EXECUTE ont été accordés à anon/authenticated comme dans cette migration.

## Résultats

1. Un abonnement synthétique actif, créé dans une transaction de test avec un token connu, a été soumis à la RPC sous `SET LOCAL ROLE anon`.
2. Après appel, le contrôle dans la même transaction a constaté `is_active=false` et `unsubscribed_at IS NOT NULL`.
3. La transaction a été annulée (`ROLLBACK`) : aucune ligne de test n'a été conservée.
4. Un token inconnu retourne zéro ligne.
5. Une tentative directe de mise à jour par anon ne modifie aucune ligne (aucune policy UPDATE anon dans la fixture).

## Limites

- Ces tests SQL n'utilisent pas un vrai JWT Supabase ni PostgREST.
- Le comportement HTTP de la page `NewsletterUnsubscribe.tsx` n'a pas été testé dans un navigateur.
- La fixture ne contient pas le système `user_roles`, la fonction `has_role` ni la policy admin de production. Le parcours de réactivation/désactivation par un vrai administrateur n'a donc pas été exécuté.
- Le contrôle de réactivation admin est documenté statiquement dans `AdminNewsletter.tsx` : mise à jour de `is_active` et de `unsubscribed_at`, sous `AdminAuthGuard allowedRoles={["admin"]}`. Cela ne remplace pas une recette avec JWT admin et policy RLS live.
- La structure et les contraintes de la fixture ne sont pas un clone intégral de production.

## Conclusion

La RPC de désinscription fonctionne dans le scénario SQL isolé et ne permet pas de modifier une ligne avec un token inconnu. La recette administrateur reste ouverte et nécessite une fixture d'authentification/RLS plus fidèle ou un environnement de test avec un compte admin dédié.

Aucune modification n'a été effectuée sur le projet Supabase UES ILIAD. Aucun déploiement ni aucune fusion n'a été effectué.
