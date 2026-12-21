# Recette CORS — proxies juridiques publics

> Plan de test uniquement. Ces tests n'ont pas été exécutés contre Supabase en production.
> La modification CORS de la PR #62 ne doit être déployée qu'après validation et accord explicite.

## Périmètre

- `chat-juridique`
- `judilibre-proxy`
- `legifrance-proxy`

Les trois fonctions restent des endpoints publics au niveau applicatif. CORS limite la lecture des réponses par les navigateurs selon l'origine ; ce n'est ni une authentification, ni un pare-feu, ni une protection contre les appels serveur-à-serveur, curl ou les abus.

## Origines attendues

| Origine | Attendu |
|---|---|
| `https://focomues-iliad.fr` | Autorisée, ACAO identique à l'origine |
| `https://www.focomues-iliad.fr` | Autorisée, ACAO identique à l'origine |
| `http://localhost:3000` | Autorisée en développement |
| `http://localhost:5173` | Autorisée en développement |
| `http://localhost:8080` | Autorisée en développement |
| `http://127.0.0.1:3000` | Autorisée en développement |
| `http://127.0.0.1:5173` | Autorisée en développement |
| `http://127.0.0.1:8080` | Autorisée en développement |
| `http://[::1]:3000`, `:5173`, `:8080` | Autorisée en développement |
| `https://focomues-iliad.fr.attacker.example` | Refusée |
| `https://attacker.example` | Refusée |
| `http://localhost:3001` | Refusée |
| `https://localhost:5173` | Refusée |
| Origine opaque `null` | Refusée ; aucun en-tête ACAO ne doit être renvoyé |

Les domaines de prévisualisation Kinsta et tout éventuel domaine de production v3 ne sont pas inclus : leur usage comme origine frontend publique n'a pas été confirmé. Ne pas les ajouter sans validation explicite.

## Tests OPTIONS (préflight)

Pour chaque fonction, envoyer une requête OPTIONS avec une origine autorisée et les en-têtes réellement utilisés par le client :

```sh
curl -i -X OPTIONS "$SUPABASE_URL/functions/v1/chat-juridique" \
  -H 'Origin: https://focomues-iliad.fr' \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: authorization,apikey,content-type,x-client-info'
```

Répéter pour `judilibre-proxy` et `legifrance-proxy`, puis avec `http://localhost:5173`.

Vérifier :
- réponse OPTIONS réussie ;
- `Access-Control-Allow-Origin` exactement égal à l'origine envoyée ;
- `Access-Control-Allow-Methods` contient POST et OPTIONS ;
- `Access-Control-Allow-Headers` contient authorization, x-client-info, apikey et content-type ;
- `Vary: Origin` est présent.

Répéter avec chaque origine refusée. L'en-tête `Access-Control-Allow-Origin` doit être absent. Ne pas considérer le seul code HTTP comme preuve de blocage CORS.

## Tests POST

Après déploiement autorisé seulement, utiliser les clients applicatifs ou des corps de requête de test non sensibles et valides :

- `chat-juridique` : payload de messages minimal conforme au contrat de la fonction.
- `judilibre-proxy` : action `healthcheck` si elle est encore disponible, sinon une recherche de test à faible volume.
- `legifrance-proxy` : action `ping` si elle est encore disponible, sinon une recherche de test à faible volume.

Depuis les deux origines de production historiques et localhost, confirmer que la réponse métier fonctionne et que l'en-tête ACAO correspond exactement à l'origine.
Depuis une origine externe, confirmer que le navigateur bloque l'accès à la réponse. Un appel curl peut tout de même atteindre le handler : c'est attendu, car CORS ne bloque pas les clients non navigateurs.

## Non-régression fonctionnelle

- Le chatbot et l'outil de reformulation continuent d'appeler `chat-juridique`.
- Les recherches et consultations Judilibre continuent d'appeler `judilibre-proxy`.
- Les références et recherches Légifrance continuent d'appeler `legifrance-proxy`.
- Les actions autorisées, les formats de payload et les réponses métier restent inchangés.
- Les erreurs API restent affichées ou traitées comme actuellement par les clients.
- Aucun JWT ne doit être imposé par cette correction CORS seule.

## Critères de sortie

La recette est acceptable uniquement si :
1. toutes les origines autorisées réussissent les préflights et appels POST ;
2. les origines externes et les variantes trompeuses ne reçoivent aucun ACAO ;
3. les trois parcours applicatifs sont testés dans un navigateur ;
4. les résultats sont consignés avec date, environnement, navigateur et captures/logs expurgés de tout secret.

Tant que le déploiement Edge Functions n'est pas autorisé, seuls la revue statique et les contrôles CI peuvent être réalisés. Aucun test runtime de production n'est réputé effectué.
