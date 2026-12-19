# Plan de correction CORS des Edge Functions — Phase 9

## Statut et limites

Document de préparation et de revue uniquement. Aucune Edge Function n'a été modifiée ni redéployée. Aucun secret ou paramètre de projet n'a été changé.

Le projet Supabase est partagé par v3 et le site historique. Une liste d'origines ne doit donc pas être réduite aux seules URLs v3 sans inventaire des appels du site historique et des environnements de préproduction.

## Principes de correction

- CORS n'est pas une authentification. Conserver intégralement les contrôles JWT, rôles, jetons de désabonnement, codes invités et secrets cron.
- Refuser une origine inconnue en n'émettant pas de valeur `Access-Control-Allow-Origin` (ou en répondant `null` si la stratégie commune retenue le demande). Ne jamais refléter aveuglément l'en-tête Origin.
- Répondre aux préflights `OPTIONS` avec les méthodes et en-têtes strictement nécessaires à chaque fonction.
- Ajouter `Vary: Origin` lorsque l'origine autorisée est reflétée.
- Ne pas définir une variable `ALLOWED_ORIGIN` globale partagée sans vérifier que toutes les fonctions et les deux applications l'utilisent de façon compatible.
- Les domaines autorisés doivent être confirmés à partir des appels effectifs du site v3, du site historique, de la préproduction et des outils automatisés. Les URLs de preview temporaires ne doivent pas être ajoutées en bloc.

## Inventaire des fonctions actuellement en CORS '*'

Les extraits du code déployé ont été inspectés en lecture seule le 19 décembre 2026. La présence de CORS '*' ne prouve pas une faille d'autorisation si le serveur applique une authentification indépendante.

### Lot A — opérations sensibles authentifiées (priorité haute)

| Fonction | État observé | Contrôle serveur observé | Vérifications avant correction |
|---|---|---|---|
| `admin-create-user` | `verify_jwt=true` | récupération utilisateur et contrôle administrateur dans la fonction | appel depuis chaque interface admin, préflight, rôles non-admin |
| `documents-kdrive` | `verify_jwt=true` | `getCaller`, actions sur kDrive | upload, lecture, suppression, méthodes et en-têtes utilisés |
| `documents-xlsx-form` | `verify_jwt=false` | authentification manuelle et résolution d'identité ; flux membre/invité | cartographier chaque action GET/POST et les codes invités avant de restreindre |
| `embed-pv` | `verify_jwt=false` | JWT ou code d'accès sur recherche/téléchargement ; rôle élevé pour opérations de gestion | tester accès code partagé, téléchargement signé et actions admin |
| `send-contact-reply` | `verify_jwt=true` | JWT puis RPC `has_any_role` | tester réponse admin et refus des rôles non autorisés |
| `send-newsletter` | `verify_jwt=true` | présence Bearer et appels authentifiés ; confirmer contrôle de rôle complet | vérifier le contrôle métier complet et le flux d'envoi test |
| `send-newsletter-selected` | `verify_jwt=false` | Bearer vérifié dans le code ; confirmer le contrôle de rôle complet | vérifier sélection de destinataires, rôle, et envoi de test |
| `send-whatsapp` | `verify_jwt=true` | vérification de l'utilisateur appelant via Supabase observée | confirmer contrôle de rôle, action et en-têtes |
| `upload-user-document` | `verify_jwt=true` | `auth.getUser` | tester upload membre, taille/type, propriété et bucket |
| `avent-reminder` | `verify_jwt=false` | branche cron `x-cron-secret` ou authentification utilisateur/role | identifier les appels cron réels et appels navigateur avant changement |

**Ordre proposé :** A1 fonctions d'administration et documents ; A2 newsletter, WhatsApp et réponse contact ; A3 flux de formulaires XLSX et Avent après caractérisation des clients invités/cron.

### Lot B — flux publics avec jeton, code ou contenu public (priorité moyenne)

| Fonction | État observé | Contrôle serveur observé | Risque de compatibilité |
|---|---|---|---|
| `send-welcome-email` | `verify_jwt=false` | valide email + unsubscribe token + statut actif | appel public de cycle d'adhésion ; préserver les liens email |
| `send-survey-code` | `verify_jwt=false` | envoi de code par email ; vérifier validation/limitation côté serveur | parcours de sondage externe |
| `submit-external-survey-vote` | `verify_jwt=false` | endpoint public de vote ; audit complet de validation à faire | site historique et formulaires externes potentiellement clients |
| `ctn-proxy` | `verify_jwt=false` | proxy de consultation du Code du travail, paramètres de recherche publics | peut être appelé depuis des pages publiques et outils non navigateur |

Pour ce lot, CORS doit rester compatible avec les pages publiques autorisées. Les protections anti-abus, validation de paramètres et limites de débit sont à vérifier séparément ; CORS ne les remplace pas.

## Stratégie technique proposée

Créer un helper commun par fonction (ou une petite bibliothèque partagée si les fonctions utilisent le même mécanisme de déploiement) :

1. Lire une liste d'origines exactes depuis une configuration serveur dédiée.
2. Parser et normaliser les origines avec `new URL(origin).origin`, refuser les valeurs invalides et les jokers.
3. Ne renvoyer `Access-Control-Allow-Origin` que si l'origine reçue est dans la liste.
4. Retourner `Vary: Origin`.
5. Répondre à `OPTIONS` avant tout traitement métier, mais ne pas considérer OPTIONS comme un test d'authentification.
6. Autoriser seulement les méthodes/en-têtes réellement nécessaires par fonction.
7. Conserver le comportement de réponse des méthodes et les codes 401/403 existants.

Ne pas appliquer un même helper aveuglément aux 14 fonctions : certaines ont GET, d'autres POST, certaines utilisent des codes invités, des liens email ou un secret cron.

## Tests de non-régression obligatoires par fonction

- Préflight avec chaque origine client connue : réponse correcte, origine exacte renvoyée, méthodes et en-têtes suffisants.
- Préflight avec `https://evil.example` : aucune autorisation CORS pour cette origine.
- Requête sans JWT / avec JWT invalide : refus identique au comportement attendu.
- Requête avec JWT valide mais rôle insuffisant : 403.
- Parcours valide : résultat métier inchangé.
- Test depuis le site historique et le site v3, desktop et mobile.
- Pour les flux spéciaux : code invité, jeton email, lien de désabonnement, cron et appels serveur-à-serveur.
- Aucun secret dans les réponses, logs ou fichiers versionnés.

## Conditions préalables à l'application

- Établir la liste des origines réellement utilisées par v3 et le site historique.
- Confirmer l'URL de préproduction active et les URLs de preview à supporter.
- Vérifier les en-têtes réellement envoyés par le client (Authorization, apikey, Content-Type, x-access-code, x-cron-secret).
- Examiner les sources des deux dépôts pour chaque fonction.
- Définir un plan de déploiement séquentiel et un rollback par fonction.
- Exécuter les tests OPTIONS et les tests fonctionnels avant/après chaque lot.

Aucune modification de code source des Edge Functions, aucun changement de configuration, aucune modification Supabase et aucun déploiement ne sont inclus dans cette proposition.
