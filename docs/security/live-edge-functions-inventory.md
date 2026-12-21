# Inventaire des Edge Functions déployées — audit de sécurité

Date de contrôle : 21 décembre 2026  
Projet Supabase : `qinekdmyycyujsrcsfbe`  
Branche de travail : `security/live-edge-functions-inventory`

## Périmètre et méthode

Inventaire obtenu depuis Supabase MCP sur le projet principal. 49 fonctions sont déclarées actives. Comparaison avec l'inventaire de 22 fonctions du dépôt GitHub FOCOM3 établi sur la branche `security/supabase-api-key-migration`.

Cet écart de 27 fonctions supplémentaires signifie que le dépôt ne représente pas encore tout le périmètre déployé. L'inventaire seul ne permet pas de conclure que toutes ces fonctions sont encore utilisées.

## Fonctions supplémentaires prioritaires repérées

- `send-user-credentials`
- `delete-user`
- `create-superadmin`
- `webauthn-authenticate`
- `webauthn-register`
- `send-password-reset-custom`
- `send-adhesion-email`
- `send-notification-email`
- `newsletter-unsubscribe`
- `send-contact-email`
- `send-password-reset-custom`
- Fonctions Nextcloud, notifications et gestion des PV.

## Résultats de l'examen ciblé du code déployé

Les fonctions ci-dessous ont été récupérées depuis Supabase et examinées sur les usages de clés et CORS :

| Fonction | Ancienne clé service role | Nouvelle clé secrète | CORS `*` |
|---|---:|---:|---:|
| send-user-credentials | Oui | Non | Oui |
| delete-user | Oui | Non | Oui |
| webauthn-authenticate | Oui | Non | Oui |
| webauthn-register | Oui | Non | Oui |
| send-password-reset-custom | Oui | Non | Oui |
| send-notification-email | Oui | Non | Oui |
| newsletter-unsubscribe | Oui | Non | Oui |
| send-contact-email | Oui | Non | Oui |
| create-admin-user | Oui | Non | Oui |

Ces constats indiquent que les fonctions utilisent encore `SUPABASE_SERVICE_ROLE_KEY` et n'ont pas été migrées vers `SUPABASE_SECRET_KEYS`. Ils nécessitent une revue fonctionnelle et de sécurité avant toute modification.

### Points particuliers

- `send-user-credentials` est appelée par `admin-create-user` dans le dépôt. Elle est bien active côté Supabase, mais absente du dépôt. Son code déployé utilise encore l'ancienne clé service role.
- `delete-user` réalise une suppression de rôles, de profil et de compte Auth. Son comportement doit être préservé et revu avant migration.
- `webauthn-authenticate` et `webauthn-register` utilisent la clé service role. Leur logique d'authentification/passkeys mérite un audit dédié, notamment les contrôles d'identité, d'origine et de challenge.
- `send-password-reset-custom` utilise la clé service role et un CORS permissif. La logique anti-énumération et la limitation de débit devront être vérifiées intégralement.
- `create-superadmin` n'a pas pu être récupérée : Supabase signale que les métadonnées du déploiement sont manquantes. Ne pas redéployer uniquement pour résoudre cette erreur sans analyse préalable.
- `send-adhesion-email` présente la même erreur de métadonnées manquantes.
- `temp-admin-password-reset` est listée active, mais son code renvoie systématiquement HTTP 410 avec `disabled`.

## Limites

- L'examen du code a été ciblé sur les fonctions listées, pas un audit complet des 49 fonctions.
- Les secrets Edge Functions ne sont pas lisibles par les outils MCP disponibles. La présence effective des variables `SUPABASE_SECRET_KEYS` et `SUPABASE_PUBLISHABLE_KEYS` dans l'environnement de chaque fonction reste donc à confirmer depuis le tableau de bord Supabase.
- Aucun test d'exécution, aucun changement de secret et aucun redéploiement n'ont été effectués.
- Aucune fonction n'a été supprimée ou désactivée.

## Plan de remédiation

1. Mettre sous contrôle de version les fonctions actives absentes du dépôt, après récupération et revue de leur code.
2. Prioriser les fonctions d'administration, de gestion des comptes, de réinitialisation de mot de passe et WebAuthn.
3. Migrer les accès Supabase vers les nouvelles variables de clés en préservant les JWT utilisateurs et les intégrations tierces.
4. Remplacer les CORS génériques par une liste d'origines autorisées lorsque le modèle d'accès le permet.
5. Ajouter des tests ciblés et comparer les versions avant tout déploiement.
6. Ne retirer aucune fonction sans confirmation de ses usages et dépendances.

**Aucun déploiement ou changement de production n'est autorisé par ce rapport.**
