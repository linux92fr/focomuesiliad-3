# Revue préparatoire — Storage pv-documents et CORS

Date : 19 décembre 2026  
Dépôt : linux92fr/focomuesiliad-3  
Branche : docs/confirm-pv-storage-role-contract

## 1. Storage — faits distants confirmés en lecture seule

Le bucket `pv-documents` est privé. Les quatre politiques Storage observées sont limitées à `bucket_id = 'pv-documents'` et `auth.role() = 'authenticated'`, mais ne vérifient aucun rôle métier.

Les politiques de la table `public.pv_documents` ont un contrat plus strict :
- SELECT : `authenticated_read`, tout utilisateur authentifié ;
- INSERT, UPDATE, DELETE : `admin`, `representant`, `gestionnaire_documents`.

### Décision métier confirmée

Le 19 décembre 2026, l'utilisateur a confirmé explicitement que le dépôt des PV (création, remplacement et suppression des objets) doit être réservé aux trois rôles suivants :
- `admin`
- `representant`
- `gestionnaire_documents`

Les autres utilisateurs authentifiés conservent la lecture des PV. Les rôles historiques `secretaire`, `redacteur` et `tresorier` ne disposent donc pas des droits d'écriture Storage sur ce bucket, même s'ils peuvent accéder à d'autres fonctions de l'administration historique.

La proposition SQL de `docs/security/proposed-pv-documents-storage-policies.sql` correspond à cette décision :
- SELECT pour tout utilisateur authentifié, limité au bucket `pv-documents` ;
- INSERT/UPDATE/DELETE réservés aux trois rôles confirmés ;
- `USING` et `WITH CHECK` sur UPDATE pour contrôler l'objet source et la destination.

Le contrôle reste à compléter sur les parcours historiques et v3 : upload, remplacement/upsert, téléchargement/consultation et suppression. En particulier, il faut vérifier que les écrans et appels clients ne présentent pas aux trois autres rôles des actions d'écriture qui échoueront côté Storage.

Le SQL est placé sous `docs/security/` et n'est pas une migration Supabase. Il ne sera pas exécuté automatiquement par le pipeline de migrations. La décision métier ne constitue pas une autorisation d'application distante.

## 2. CORS — constats et risques

Les 14 fonctions identifiées par le protocole ont un CORS `*` dans le code déployé. Les contrôles d'authentification diffèrent : JWT gateway, JWT vérifié manuellement, code d'accès, jeton de désabonnement ou secret cron. Une correction commune sans cartographie des clients pourrait casser des parcours invités, le site historique ou les tâches cron.

Le plan sépare les fonctions sensibles (Lot A) des fonctions publiques à jeton/code (Lot B). Il exige de confirmer les origines v3 et historique avant de définir la liste blanche. Aucun domaine supplémentaire n'est inventé.

## 3. Périmètre de cette PR documentaire

Inclus :
- consignation de la décision métier sur les rôles Storage PV ;
- clarification de la correspondance avec la proposition SQL existante ;
- rappel des vérifications de compatibilité à réaliser avant application.

Exclus :
- toute migration Supabase ;
- toute exécution SQL d'écriture ;
- toute modification ou redéploiement d'Edge Function ;
- tout secret / variable d'environnement ;
- toute modification du site historique ;
- tout déploiement.

## 4. Points restant à vérifier avant application

1. Vérifier les usages upload/upsert/download/delete dans les deux applications et l'affichage des actions selon les rôles.
2. Confirmer que SELECT de `pv-documents` doit rester ouvert à tout utilisateur authentifié, conformément au contrat actuel de la table.
3. Reconfirmer les politiques effectives Storage au moment de l'intervention, y compris toute autre politique qui pourrait autoriser des écritures.
4. Confirmer toutes les origines clientes exactes, notamment préproduction et site historique.
5. Valider les méthodes et en-têtes fonction par fonction pour le chantier CORS.
6. Préparer les tests négatifs RBAC et CORS ainsi que le plan de retour arrière.

## 5. État de validation

- Décision métier sur les rôles d'écriture PV : confirmée par l'utilisateur le 19 décembre 2026.
- Correspondance statique entre cette décision et la proposition SQL : vérifiée.
- Vérification complète des parcours upload/remplacement/téléchargement/suppression dans les deux applications : à terminer.
- Tests HTTP / navigateur : non effectués.
- Tests RBAC avec comptes réels : non effectués.
- Application Supabase : non effectuée.
- Déploiement Edge Functions : non effectué.
- Approbation technique finale avant application : en attente.
