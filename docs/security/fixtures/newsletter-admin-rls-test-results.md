# Recette RLS — actions administrateur Newsletter

Date : 22 décembre 2026  
Projet : Supabase de test `ywylksnoepsuhcagcxda`  
PR : #67

## Fixture ajoutée

Pour compléter la fixture Newsletter, un sous-ensemble isolé du mécanisme de rôles a été créé dans le projet de test :
- table `public.user_roles` minimale (UUID utilisateur + rôle texte) ;
- fonction `public.has_role(uuid,text)` de test, `SECURITY DEFINER`, `search_path=''` ;
- policy SELECT admin et policy UPDATE admin sur `newsletter_subscribers` ;
- un identifiant UUID synthétique avec rôle `admin`.

Cette fixture ne reproduit pas le schéma exact de production, notamment l'éventuel type enum `user_role`, les autres politiques de la table et les autres contrôles de l'application. Elle sert uniquement à tester le chemin RLS admin correspondant au contrôle `has_role(auth.uid(),'admin')`.

## Tests

Les requêtes utilisent `SET LOCAL ROLE authenticated` et le claim de session `request.jwt.claim.sub`, pas un JWT signé ni PostgREST.

- Admin synthétique : réactivation de l'abonnement réussie ; `is_active=true` et `unsubscribed_at=NULL`.
- Admin synthétique : désactivation réussie ; `is_active=false` et `unsubscribed_at` renseigné.
- Utilisateur authentifié sans rôle admin : UPDATE ne touche aucune ligne ; l'abonnement reste inactif.
- Les tests sont effectués dans une transaction annulée par `ROLLBACK`.

## Limites

- Il ne s'agit pas d'une session Supabase Auth réelle ; le claim JWT est injecté au niveau SQL.
- La policy admin a été reconstruite dans la fixture et n'est pas la policy production copiée depuis la base live.
- Le test ne valide pas le rendu React, le guard frontend, le rafraîchissement React Query ni les appels réseau navigateur.
- Aucune recette UI avec compte administrateur n'a été exécutée.

## Conclusion

Le test SQL isolé valide la logique de bascule actif/inactif sous un rôle admin synthétique et le refus d'UPDATE pour un utilisateur sans rôle admin. La recette complète nécessite encore un compte de test et un vrai JWT/PostgREST, ou une préproduction autorisée.

Aucune modification n'a été effectuée sur le projet Supabase UES ILIAD. Aucune fusion ni aucun déploiement n'a été effectué.
