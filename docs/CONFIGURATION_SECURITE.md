# Configuration et sécurité — FOCOM UES ILIAD 3

Dernière vérification : 17 décembre 2026.

## Variables documentées dans .env.example
- VITE_SUPABASE_URL : URL publique du projet Supabase.
- VITE_SUPABASE_ANON_KEY : clé anon/publishable du client.
- VITE_ONLYOFFICE_API_URL : URL publique du service de signature ONLYOFFICE.
- VITE_ONLYOFFICE_DOCUMENT_SERVER_URL : URL publique ONLYOFFICE Docs.
- VITE_ADMIN_PREFIX : préfixe des routes admin, défaut admin.

Valeurs ONLYOFFICE actuellement documentées :
- https://api.focomues-iliad.fr
- https://docs.focomues-iliad.fr

Le dépôt ne montre pas de déploiement v3 configuré. Ne pas recopier ces variables dans un hébergeur avant validation de l'environnement cible.

## Supabase partagé
La v3 est conçue pour utiliser le même projet Supabase que focom-ues-iliad2 : qinekdmyycyujsrcsfbe.

Règles :
1. Commencer en lecture seule.
2. Vérifier RLS pour les tables et buckets nécessaires.
3. Vérifier chaque rôle et chaque action select/insert/update/delete.
4. Les contrôles UI ne constituent pas une frontière de sécurité.
5. Ne pas appliquer de migration sans comparaison au schéma distant, sauvegarde vérifiée et plan de retour.
6. Ne jamais utiliser service_role dans le navigateur, une variable VITE_* ou le dépôt.
7. Toute modification des données ou du schéma peut affecter le site source.

## Secrets interdits dans Git / chats / logs
Clés service_role, tokens, secrets OAuth, mots de passe SQL et SMTP, clés privées, certificats, clés de signature, secrets Cloudflare/hébergement/GitHub Actions/ONLYOFFICE et données personnelles.

La clé anon/publishable est conçue pour le client public ; la sécurité des données repose sur RLS et les contrôles côté serveur.

## Hébergement
Le README de v3 indique qu'aucun déploiement n'est configuré à la date de sa rédaction. Hébergeur cible, domaine, branche, commande de build, répertoire publié, variables et préproduction restent à confirmer.

## Contrôles avant lancement
- [ ] Auditer RLS et rôles pour tables, vues et RPC utilisées.
- [ ] Auditer Storage et URL signées.
- [ ] Auditer Edge Functions : JWT, autorisations, validations et secrets.
- [ ] Vérifier absence de clés privées dans le bundle frontend et le dépôt.
- [ ] Tester parcours public, authentifié, adhérent et admin.
- [ ] Tester accès directs aux routes et changements de rôle.
- [ ] Prévoir sauvegarde et retour arrière avant migration.
- [ ] Préproduction avant mise en service.


## Mise à jour Phase 9 — 19 décembre 2026

- La PR #47 a documenté une proposition de restriction du bucket privé `pv-documents` : lecture conservée aux utilisateurs authentifiés ; écritures réservées aux rôles `admin`, `representant` et `gestionnaire_documents`, en cohérence avec les politiques de la table `public.pv_documents` observées en lecture seule.
- Cette proposition n'a pas été appliquée. Les quatre politiques Storage effectives doivent être revérifiées, y compris toute autre politique qui pourrait autoriser des écritures, avant une éventuelle exécution SQL.
- Quatorze Edge Functions ont été identifiées avec `Access-Control-Allow-Origin: *` dans le code inspecté. Ce constat ne démontre pas à lui seul une absence d'authentification ; les contrôles serveur doivent être conservés et les origines clientes v3/historique/préproduction confirmées avant correction.
- Aucun changement Supabase, SQL d'écriture, migration, Edge Function, secret, variable distante ou déploiement n'a été effectué dans cette phase de préparation.
- La recette de sécurité réelle (tests HTTP, comptes et rôles, parcours historiques et v3) reste à exécuter avant Go/No-Go.

## Compatibilité des rôles du dépôt PV historique — 19 décembre 2026
- La page historique `AdminPVDepot` était accessible à tout utilisateur authentifié admis dans l'administration ; les rôles métier exclus pouvaient voir les commandes de gestion.
- PR #332 du dépôt historique prépare une restriction de la navigation et de la garde de page aux rôles `admin`, `representant`, `gestionnaire_documents` : https://github.com/linux92fr/focom-ues-iliad2/pull/332.
- La PR est encore en brouillon ; ne pas appliquer les politiques Storage proposées en PR #47 avant revue/fusion du correctif historique et tests réels de rôles. Le contrôle frontend n'est pas un substitut à RLS/Storage.
- Aucun SQL d'écriture, aucune politique Storage, aucune donnée, Edge Function, secret ou déploiement modifié.


## Vérification effective du bucket PV — 22 décembre 2026

Audit en lecture seule de Supabase `qinekdmyycyujsrcsfbe` :
- Le bucket `pv-documents` est privé, accepte les PDF et limite les fichiers à 50 MiB.
- Les quatre politiques Storage effectives (SELECT/INSERT/UPDATE/DELETE) ciblent ce bucket et autorisent uniquement `admin`, `representant`, `gestionnaire_documents`.
- Les politiques RLS de `public.pv_documents` limitent également les opérations métier aux mêmes trois rôles ; `service_role` conserve sa politique technique ALL.
- La migration distante `20261220115115` (`restrict_pv_documents_access_to_approved_roles`) est enregistrée. Les politiques sont donc déjà appliquées : aucune migration supplémentaire n'est à exécuter sur la base de l'ancienne proposition.
- L'ancienne proposition SQL prévoyait SELECT pour tout utilisateur authentifié ; elle est obsolète et a été neutralisée dans le dépôt afin d'éviter une réouverture involontaire de la lecture Storage.
- La PR historique #332 est fusionnée (19 décembre 2026) et restreint la navigation/la page d'administration PV aux trois rôles. Les tests runtime par rôle et parcours de fichiers restent à faire.
- Aucun changement de base, migration, donnée, secret ou déploiement n'a été effectué lors de cet audit.
