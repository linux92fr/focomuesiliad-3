# Revue ciblée — fonctions d'administration et WebAuthn déployées

Date : 21 décembre 2026  
Projet : `qinekdmyycyujsrcsfbe`  
Branche : `security/live-edge-functions-inventory`

## Synthèse

Le code des quatre fonctions actives suivantes a été récupéré depuis le projet Supabase principal et examiné :

- `send-user-credentials` — version déployée 273, `verify_jwt=true`
- `delete-user` — version déployée 400, `verify_jwt=false`
- `webauthn-authenticate` — version déployée 275, `verify_jwt=true`
- `webauthn-register` — version déployée 267, `verify_jwt=true`

Aucune fonction n'a été modifiée ni redéployée. Le code n'a pas été copié tel quel dans le dépôt : la revue a mis en évidence des défauts de sécurité qui nécessitent une correction avant mise sous contrôle versionné comme code de référence.

## 1. send-user-credentials

### Constats
- Utilise encore `SUPABASE_SERVICE_ROLE_KEY`, sans prise en charge de `SUPABASE_SECRET_KEYS`.
- CORS autorise toutes les origines (`*`).
- Accepte soit un JWT utilisateur, soit la clé service role placée dans le bearer token comme mécanisme d'appel interne.
- Le contrôle de rôle admin est réalisé via `user_roles` pour les appels utilisateur.
- Génère un lien de récupération Auth puis envoie un courriel Resend.
- Des valeurs dynamiques (`userName`, `email`, `accessKey`, etc.) sont concaténées dans du HTML sans échappement HTML visible dans le code examiné. Cela peut permettre une injection HTML dans le courriel si les valeurs sont contrôlables par l'appelant.

### Remédiation proposée
- Remplacer le bearer service-role interne par une authentification inter-fonctions dédiée, courte durée et limitée, ou une autre identité de service explicitement vérifiable. Une secret key Supabase n'est pas un JWT et ne doit pas être utilisée comme bearer.
- Migrer le client admin vers `SUPABASE_SECRET_KEYS.default`, avec fallback legacy transitoire uniquement.
- Restreindre CORS aux origines exactes nécessaires.
- Échapper les valeurs insérées dans le HTML et valider les champs d'entrée.
- Conserver le contrôle admin et les liens de récupération à usage unique.

## 2. delete-user

### Constats
- `verify_jwt=false` au niveau de la fonction ; la fonction effectue toutefois une vérification manuelle via `auth.getUser(token)`.
- Le bearer token est extrait avec `replace('Bearer ', '')`, sans analyse stricte du schéma.
- Utilise `SUPABASE_SERVICE_ROLE_KEY` et CORS `*`.
- Vérifie le rôle admin et interdit l'auto-suppression.
- Supprime les rôles puis le profil avant le compte Auth. Si la suppression du profil ou du compte Auth échoue, l'opération peut laisser un état partiel. L'erreur de suppression des rôles est journalisée mais l'opération continue.
- L'erreur SQL/Auth est parfois renvoyée telle quelle au client.
- La fonction écrit ensuite dans `audit_logs`, mais le résultat de cet insert n'est pas vérifié.

### Remédiation proposée
- Garder une authentification stricte par JWT utilisateur et vérifier le rôle admin à chaque appel.
- Évaluer le passage à `verify_jwt=true` après validation du mode d'appel réel.
- Migrer vers la secret key Supabase côté serveur, restreindre CORS et valider strictement `userId`.
- Reconcevoir la suppression pour garantir un état cohérent (transaction/RPC dédiée ou stratégie compensatoire), sans ignorer les erreurs.
- Ne pas exposer les messages internes des fournisseurs au client.

## 3. webauthn-authenticate

### Constats critiques
- Utilise la clé service role et CORS `*`.
- Le code récupéré vérifie le challenge, le type de cérémonie et l'origine déclarée dans `clientDataJSON`.
- Dans la branche de vérification examinée, aucune vérification cryptographique visible de la signature WebAuthn, des données authentificateur (`authenticatorData`), du RP ID hash, des flags UP/UV ou du compteur authentificateur n'a été identifiée.
- Le compteur est simplement incrémenté côté serveur ; ce n'est pas une validation du compteur fourni par l'authentificateur.
- Le challenge recherché est le dernier challenge d'authentification non expiré, sans liaison visible à un identifiant de session/transaction unique fourni au client. Un challenge global récent peut créer des ambiguïtés ou des possibilités de concurrence.
- Le contrôle d'origine utilise des tests `includes('lovable.app')` et `includes('focomues-iliad.fr')`, plus larges qu'une liste stricte d'origines exactes.
- L'origine utilisée pour le magic link doit être validée par rapport à une liste exacte, pas simplement reprise d'une valeur de requête.

### Remédiation proposée
- Ne pas considérer le flux actuel comme une authentification WebAuthn cryptographiquement validée.
- Implémenter une validation WebAuthn complète avec une bibliothèque maintenue : signature, challenge à usage unique lié à la transaction, type, origine exacte, RP ID hash, flags UP/UV, clé publique et compteur.
- Faire échouer le flux fermé tant que la validation complète n'est pas en place.
- Restreindre les origines et les redirections à une liste exacte.
- Ajouter des tests négatifs : signature invalide, challenge réutilisé, origine non autorisée, RP ID incorrect, credential inconnu et rejeu.

## 4. webauthn-register

### Constats critiques
- Utilise la clé service role et CORS `*`.
- La phase `generate-options` accepte un `userId` ou un email transmis dans le corps. Aucun lien visible entre ces valeurs et l'identité authentifiée par le JWT.
- La phase `verify-registration` reprend `userId` et `email` du corps et recherche le challenge à partir de ces valeurs.
- Le code vérifie le challenge et l'origine déclarée dans `clientDataJSON`, mais aucune validation cryptographique complète de l'attestation, du RP ID hash, des données authentificateur et de la clé publique n'a été identifiée.
- Le champ `public_key` reçoit `credential.response.attestationObject` directement, sans extraction/validation visible de la clé publique.
- La liste d'origines est construite avec `includes`, et contient des conditions dupliquées.
- L'insertion du challenge est journalisée en cas d'erreur, mais la génération des options semble continuer.

### Remédiation proposée
- Exiger une session utilisateur et lier l'identifiant de compte à `auth.getUser(jwt)` ; ne jamais faire confiance au `userId` envoyé par le client.
- Valider cryptographiquement l'attestation avec une bibliothèque WebAuthn maintenue et extraire la clé publique selon le format attendu par le schéma.
- Lier chaque challenge à un utilisateur, une cérémonie et un identifiant de transaction ; le consommer atomiquement une seule fois.
- Rejeter immédiatement les erreurs de stockage de challenge.
- Restreindre origines et RP ID à des valeurs exactes et testées.

## Priorité et décision

| Priorité | Fonction | Décision |
|---|---|---|
| Critique | webauthn-authenticate | Ne pas migrer les clés seule ; corriger d'abord la validation cryptographique |
| Critique | webauthn-register | Corriger l'association utilisateur et la validation de l'attestation avant déploiement |
| Élevée | delete-user | Corriger la cohérence de suppression et durcir l'authentification |
| Élevée | send-user-credentials | Remplacer le bearer service-role interne, échapper le HTML et migrer les clés |

## Limites de l'audit

Cette revue est statique et ciblée. Elle ne constitue pas un test d'intrusion ni une validation des comportements en production. Les tables, policies RLS, triggers, contraintes, clients frontend et appels réels doivent être examinés avant toute correction. Les fonctions ne doivent pas être redéployées sans tests de compatibilité et autorisation explicite.

**Aucune action de production n'a été réalisée.**
