# Revue préparatoire — Storage pv-documents et CORS

Date : 19 décembre 2026  
Dépôt : linux92fr/focomuesiliad-3  
Branche : security/phase9-storage-cors-remediation

## 1. Storage — faits distants confirmés en lecture seule

Le bucket `pv-documents` est privé. Les quatre politiques Storage actuelles sont limitées par `bucket_id = 'pv-documents'` et `auth.role() = 'authenticated'`, mais ne vérifient aucun rôle métier.

Les politiques de la table `public.pv_documents` ont un contrat plus strict :
- SELECT : `authenticated_read`, tout utilisateur authentifié ;
- INSERT, UPDATE, DELETE : `admin`, `representant`, `gestionnaire_documents`.

La proposition conserve volontairement la lecture à tous les utilisateurs authentifiés afin de ne pas casser le comportement existant de consultation des PV. Elle restreint INSERT/UPDATE/DELETE aux trois rôles déjà autorisés par la table. Le contrôle `WITH CHECK` sur UPDATE empêche de déplacer un objet vers un autre bucket.

Le SQL est placé sous `docs/security/` et n'est pas une migration Supabase. Il ne sera pas exécuté automatiquement par le pipeline de migrations. Il reste à vérifier que les deux applications utilisent bien ces mêmes rôles pour upload, remplacement et suppression.

## 2. CORS — constats et risques

Les 14 fonctions identifiées par le protocole ont un CORS `*` dans le code déployé. Les contrôles d'authentification diffèrent : JWT gateway, JWT vérifié manuellement, code d'accès, jeton de désabonnement ou secret cron. Une correction commune sans cartographie des clients pourrait casser des parcours invités, le site historique ou les tâches cron.

Le plan sépare les fonctions sensibles (Lot A) des fonctions publiques à jeton/code (Lot B). Il exige de confirmer les origines v3 et historique avant de définir la liste blanche. Aucun domaine supplémentaire n'est inventé.

## 3. Périmètre de cette PR

Inclus :
- proposition SQL non exécutable automatiquement ;
- plan de correction CORS par lots ;
- critères de tests et de rollback.

Exclus :
- toute migration Supabase ;
- toute exécution SQL d'écriture ;
- toute modification ou redéploiement d'Edge Function ;
- tout secret / variable d'environnement ;
- toute modification du site historique ;
- tout déploiement.

## 4. Points à faire examiner avant application

1. Confirmer que SELECT de `pv-documents` doit rester ouvert à tout utilisateur authentifié, comme aujourd'hui.
2. Confirmer les trois rôles autorisés en écriture PV (ils correspondent aux politiques de la table distante).
3. Vérifier les usages upload/upsert/download/delete dans les deux applications.
4. Confirmer toutes les origines clientes exactes, notamment préproduction et site historique.
5. Valider les méthodes et en-têtes fonction par fonction.
6. Valider les tests négatifs RBAC et CORS avant tout déploiement.

## 5. État de validation

- Lecture du code et des politiques : effectuée partiellement en lecture seule.
- Tests HTTP / navigateur : non effectués.
- Tests RBAC avec comptes réels : non effectués.
- Application Supabase : non effectuée.
- Déploiement Edge Functions : non effectué.
- Approbation sécurité finale : en attente.
