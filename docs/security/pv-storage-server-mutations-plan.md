# Plan de sécurisation des mutations Storage des PV

## Statut

Document de conception uniquement. Cette branche ne modifie ni les politiques Storage, ni les migrations, ni le déploiement Supabase. Aucun parcours utilisateur n'est modifié par ce document.

## Constat vérifié dans l'application v3

Le composant `src/pages/admin/AdminPVDepot.tsx` effectue encore directement depuis le navigateur des mutations sur le bucket privé `pv-documents` :

- upload d'un fichier temporaire ;
- déplacement de la cible vers une sauvegarde ;
- déplacement du temporaire vers la cible ;
- suppression de sauvegardes et de temporaires ;
- restauration par déplacement ;
- suppression lors du nettoyage des orphelins, de la purge des doublons et de la suppression manuelle.

Le même composant utilise également Storage pour les lectures (`list` et `download`). Ces lectures ne sont pas concernées par le transfert des mutations.

L'Edge Function `supabase/functions/embed-pv/index.ts` authentifie déjà les utilisateurs et réserve les actions de gestion aux rôles `admin`, `representant` et `gestionnaire_documents`. Elle vérifie aussi le verrou distribué avant l'indexation et la suppression de l'index. Elle n'expose pas encore d'opérations serveur pour upload, move et remove de Storage.

## Objectifs de conception

1. Faire exécuter toutes les mutations du bucket `pv-documents` par une Edge Function authentifiée, avec clé service conservée exclusivement côté serveur.
2. Exiger un rôle métier autorisé pour chaque mutation.
3. Valider chaque chemin côté serveur et limiter toutes les opérations au bucket `pv-documents`.
4. Exiger la possession du verrou du document cible pour les opérations de remplacement, restauration et suppression.
5. Conserver le comportement actuel de remplacement avec staging, sauvegarde, réconciliation après réponse incertaine et restauration prudente.
6. Ne pas modifier les opérations de lecture ni les parcours de consultation.
7. Ne restreindre les politiques Storage qu'après migration de tous les consommateurs identifiés, y compris l'application historique.

## Contrat API envisagé

Les actions sont des propositions et ne sont pas encore implémentées.

### `storage-upload-staging`

- Requête multipart/form-data afin d'éviter l'encodage base64 et ses surcoûts mémoire.
- Champs attendus : fichier et chemin temporaire.
- Authentification obligatoire et rôle métier autorisé.
- Le serveur impose une limite de taille configurable, vérifie le type attendu (PDF), valide le chemin et refuse tout écrasement (`upsert: false`).
- Le chemin temporaire doit être unique et associé à l'opération.
- Réponse : chemin créé et taille constatée ; aucune donnée sensible.

### `storage-move`

- Champs : `sourcePath`, `destinationPath`, `filename` (cible verrouillée), `token`.
- Authentification, rôle et format du token vérifiés côté serveur.
- Le serveur vérifie la possession du verrou sur `filename`.
- Les chemins source/destination doivent appartenir au périmètre PV et ne pas permettre de traversée de répertoires.
- Les mouvements de sauvegarde, installation et restauration utilisent cette même action et le même verrou.
- Pas de déplacement arbitraire vers un autre bucket.

### `storage-remove`

- Champs : `path`, `filename` (cible verrouillée), `token`.
- Authentification, rôle et verrou vérifiés.
- Suppression limitée au fichier explicite et au bucket PV.
- Les chemins de sauvegarde/temporaire doivent être associés au même identifiant d'opération et au même document cible.
- L'API ne doit pas accepter de suppression en masse arbitraire.

## Traitement multipart

Le handler actuel lit le JSON pour les actions de gestion. Le traitement multipart doit donc être ajouté comme branche dédiée, sans appeler `req.json()` au préalable. Le serveur doit :

- vérifier la méthode POST et le type de contenu ;
- analyser le formulaire avec une limite de taille stricte ;
- rejeter les champs inattendus, fichiers absents ou fichiers multiples ;
- éviter de journaliser le contenu du PDF ou les jetons ;
- renvoyer des erreurs structurées sans exposer de détails internes.

Le navigateur doit transmettre le jeton Supabase dans `Authorization`. Il ne doit pas fixer manuellement le header `Content-Type` pour multipart, afin que le navigateur ajoute la boundary.

## Invariants de sécurité et de fiabilité

- Le service-role key ne quitte jamais l'Edge Function.
- Aucune action Storage d'écriture n'est autorisée par le seul fait que l'interface masque un bouton.
- La vérification du verrou porte sur le chemin final canonique, pas uniquement sur le chemin temporaire.
- Une opération échouée ou dont le résultat est incertain ne doit jamais déclencher une suppression destructive non réconciliée.
- Une sauvegarde n'est supprimée qu'après confirmation de l'indexation et du fichier cible.
- Les erreurs de nettoyage et de libération du verrou sont visibles et traçables.
- Les actions sont idempotentes autant que possible ; une répétition ne doit pas supprimer une version valide.
- Les limites de taille doivent être compatibles avec la taille maximale réelle des PV et les limites de l'Edge Runtime.

## Migration de l'interface v3

Après implémentation et tests de l'API :

1. Remplacer l'upload direct par `storage-upload-staging`.
2. Remplacer chaque `move` par `storage-move`, en transmettant la cible verrouillée et le token.
3. Remplacer chaque `remove` par `storage-remove`.
4. Garder `list` et `download` en lecture seule.
5. Rechercher à nouveau dans tout le dépôt les mutations sur `pv-documents` et confirmer qu'il ne reste aucun `upload`, `move` ou `remove` côté client.
6. Vérifier les flux dépôt, remplacement, OCR en échec, indexation en échec, timeout réseau, restauration, purge, nettoyage et suppression manuelle.

## Application historique et politiques Storage

La revue documentaire de sécurité du projet a fixé la règle métier : écriture réservée à `admin`, `representant` et `gestionnaire_documents`; les autres utilisateurs authentifiés conservent la lecture.

Le code de l'application historique n'a pas encore été identifié et audité dans le dépôt consulté. Aucune politique Storage ne doit être durcie avant d'avoir :

- identifié tous les clients et scripts qui écrivent dans `pv-documents` ;
- migré leurs mutations vers le serveur ou démontré leur compatibilité avec les politiques de rôle ;
- vérifié les politiques Storage réellement déployées ;
- exécuté les tests positifs et négatifs avec les trois rôles autorisés et des rôles non autorisés ;
- préparé et validé un plan de retour arrière.

Le SQL proposé dans `docs/security/proposed-pv-documents-storage-policies.sql` reste une proposition documentaire : il ne doit pas être exécuté dans le cadre de cette branche sans validation et fenêtre de déploiement dédiées.

## Tests requis avant toute mise en production

### Edge Function

- absence/invalidité du bearer token : refus ;
- utilisateur sans rôle autorisé : refus ;
- rôle autorisé avec token absent, invalide ou appartenant à un autre verrou : refus ;
- chemins vides, trop longs, avec segments `.`/`..`, caractères interdits ou hors périmètre : refus ;
- mauvais type MIME, fichier vide, fichier trop volumineux, multipart mal formé : refus ;
- upload staging sans écrasement ;
- move vers destination existante et source absente ;
- remove répété et fichier absent ;
- erreurs Storage simulées et réponses réseau perdues.

### Parcours de bout en bout

- nouveau dépôt ;
- remplacement d'un PV existant ;
- erreur OCR avant acquisition du verrou ;
- erreur d'indexation après installation du nouveau PDF ;
- perte de réponse après commit SQL ;
- échec de déplacement, de restauration et de nettoyage ;
- purge doublons et nettoyage orphelins ;
- suppression manuelle ;
- consultation et téléchargement inchangés.

## Hors périmètre de cette étape

- fusion de la PR #96 ;
- application de migrations en production ;
- déploiement de l'Edge Function ;
- changement de politiques Storage ;
- modification de l'application historique avant identification de son code ;
- modification des règles métier des trois rôles autorisés.


## Audit de l'application historique (dépôt focom-ues-iliad2)

Le dépôt historique identifié est `linux92fr/focom-ues-iliad2`, branche `main`. L'audit du code a trouvé les consommateurs suivants du bucket `pv-documents` :

- `src/pages/admin/AdminPVDepot.tsx` : dépôt direct avec `upload(..., { upsert: true })`, lecture via `download` et `list`, suppression Storage en purge groupée et suppression manuelle.
- `src/components/PDFSearch/index.tsx` : génération d'URL signée pour consultation/téléchargement ; aucun besoin d'écriture Storage trouvé dans les résultats de recherche.
- `supabase/functions/embed-pv/index.ts` : création d'URL signée pour téléchargement, téléchargement Storage pour extraction serveur, et indexation SQL. La fonction historique n'a pas les actions de mutation Storage du plan v3.
- `src/App.tsx` : référence de routage vers `AdminPVDepot`.

Le composant historique `AdminPVDepot` est lui aussi protégé par `AdminAuthGuard` avec les rôles `admin`, `representant`, `gestionnaire_documents`. Cela confirme l'alignement du contrôle d'accès de l'interface avec la règle métier, mais ne constitue pas un contrôle Storage serveur.

### Écarts historiques à traiter

1. L'upload historique écrit directement dans le bucket et utilise `upsert: true`, donc il dépend des politiques INSERT et UPDATE Storage.
2. La purge des doublons et la suppression manuelle appellent directement `storage.remove`.
3. Le code historique supprime aussi directement les lignes `pv_documents` depuis le navigateur lors de ces suppressions. Ce comportement sera bloqué par le durcissement DB server-only introduit dans la PR #96 si les versions historiques et v3 partagent le même projet Supabase. Il faut remplacer ces suppressions par l'action serveur `delete-index` déjà introduite dans la PR #96, ou une API équivalente, avant d'appliquer les migrations.
4. Le parcours historique de dépôt appelle l'ancienne forme d'indexation `embed-pv` sans jeton de verrouillage. Il sera incompatible avec la version de l'Edge Function de la PR #96, qui exige maintenant un token de verrou pour indexer. Les versions frontend et Edge Function doivent donc être déployées de façon coordonnée, après adaptation du client historique.
5. Les lectures historiques (`list`, `download`, URL signées) doivent rester disponibles pour les utilisateurs authentifiés et les mécanismes de consultation prévus.

### Conclusion de l'audit historique

Le site historique n'est pas simplement un lecteur : il contient encore un parcours complet de dépôt et de suppression qui écrit directement dans Storage et dans la table d'index. Le plan de migration doit donc couvrir les deux interfaces. Le durcissement des politiques Storage et la mise en production des migrations de la PR #96 ne doivent pas précéder la mise à niveau du client historique, sous peine de casser ses parcours de dépôt/suppression.

### Limites de vérification

L'audit porte sur les fichiers et résultats de recherche du dépôt historique `focom-ues-iliad2`, branche `main`, au moment de la consultation. Il ne prouve pas quelle version est actuellement déployée sur le site historique, ni si d'autres clients externes/scripts écrivent dans le bucket. Ces points restent à confirmer avant migration.


## Contrat commun aux applications historique et v3

Les deux interfaces doivent appeler un contrat serveur identique, versionné et documenté. Les noms ci-dessous constituent le contrat cible ; ils ne sont pas encore implémentés.

### Authentification et autorisation

- Toutes les actions de mutation utilisent `POST /functions/v1/embed-pv` avec un JWT Supabase valide dans `Authorization: Bearer ...`.
- Chaque action vérifie côté serveur que l'utilisateur détient l'un des rôles `admin`, `representant` ou `gestionnaire_documents`.
- Le rôle UI reste une aide ergonomique ; le contrôle Edge Function fait autorité.
- Les actions de modification d'un document existant exigent un verrou distribué détenu par le même utilisateur/opération. Le token est UUID v4 et le verrou porte sur le chemin final canonique.
- Le serveur ne fait jamais confiance au nom de bucket, au rôle, au chemin ou au type MIME fournis par le client.

### Opérations API cibles

| Action | Champs | Préconditions | Résultat |
|---|---|---|---|
| `storage-upload-staging` | multipart : `file`, `filename`, `stagingPath` | JWT, rôle élevé, PDF valide, taille sous limite | objet temporaire créé sans écrasement |
| `storage-move` | `sourcePath`, `destinationPath`, `filename`, `token` | JWT, rôle élevé, verrou de `filename` | déplacement confirmé |
| `storage-remove` | `path`, `filename`, `token` | JWT, rôle élevé, verrou de `filename` | suppression confirmée ou état absent explicite |
| `delete-index` | `filename`, `token` | JWT, rôle élevé, verrou de `filename` | index supprimé |
| `index-pv` | `text`, `filename`, `original_filename`, `lockToken` | JWT, rôle élevé, verrou de `filename` | chunks remplacés atomiquement |

Les noms `delete-index` et `lockToken` doivent rester compatibles avec le contrat déjà introduit dans la PR #96, sauf évolution versionnée coordonnée.

### Réponses HTTP

Toutes les actions retournent un JSON homogène :
- succès : `{ "success": true, "action": "...", ... }` ;
- entrée invalide : HTTP 400 ;
- authentification absente/invalide : HTTP 401 ;
- rôle insuffisant : HTTP 403 ;
- verrou absent ou détenu par une autre opération : HTTP 409 ;
- fichier trop volumineux : HTTP 413 ;
- type de contenu non pris en charge : HTTP 415 ;
- erreur Storage/DB : HTTP 5xx avec message utilisateur générique et identifiant de corrélation non sensible.

Le serveur ne renvoie jamais de service key, de contenu PDF, de JWT, de token de verrou ou de stack trace.

### Canonicalisation et validation des chemins

- Limite de 500 caractères pour les chemins, sous réserve d'une limite Storage plus restrictive.
- Refuser chaîne vide, chemin absolu, antislash, segments vides, `.`, `..`, caractères de contrôle et caractères hors alphabet autorisé.
- Refuser les chemins réservés qui ne correspondent pas aux conventions de staging/sauvegarde.
- Les chemins temporaires et de sauvegarde sont liés à une opération unique et à un chemin final connu.
- Aucune action ne reçoit un identifiant de bucket : le bucket est fixé côté serveur à `pv-documents`.
- Les chemins de suppression doivent être exacts ; aucun wildcard ni préfixe n'est accepté.

### Protocole commun de remplacement

1. Le client valide localement le PDF et prépare le texte OCR, sans écrire encore dans le chemin final.
2. Le client crée un identifiant d'opération aléatoire et un chemin de staging unique.
3. Le serveur reçoit le PDF en multipart, vérifie les limites et crée le staging avec `upsert: false`.
4. Le client acquiert le verrou sur le chemin final.
5. Le serveur vérifie le verrou avant chaque mutation affectant le document.
6. Si un PDF final existe, il est déplacé vers un chemin de sauvegarde propre à l'opération.
7. Le staging est déplacé vers le chemin final.
8. Le client appelle l'indexation avec le même token de verrou ; l'Edge Function remplace les chunks dans une transaction SQL atomique.
9. Après confirmation certaine de l'indexation, le serveur supprime la sauvegarde et le staging résiduel.
10. En cas d'échec certain, le serveur restaure la sauvegarde sous le même verrou.
11. En cas de résultat incertain (timeout après requête), le client ne supprime ni sauvegarde ni verrou ; une réconciliation vérifie le fichier final et l'index avant tout nettoyage.

L'upload de staging avant acquisition du verrou est acceptable uniquement parce que son chemin est unique, non final, inaccessible aux autres opérations et nettoyé de manière contrôlée si l'acquisition échoue.

### Protocole commun de suppression

1. Acquérir le verrou du chemin final.
2. Vérifier côté serveur que le fichier ciblé est bien dans le périmètre PV et qu'il n'est pas un chemin staging/sauvegarde.
3. Supprimer l'index via `delete-index` et supprimer le fichier Storage sous le même verrou.
4. Si une étape échoue, retourner un état explicite et conserver les informations nécessaires à la reprise ; ne pas annoncer une suppression complète.
5. Libérer le verrou uniquement si l'état final est certain.

L'ordre exact Storage/index devra être implémenté avec une stratégie de reprise documentée : Storage et Postgres ne partagent pas une transaction distribuée.

### Compatibilité des clients

- Le client v3 et le client historique doivent adopter le même contrat avant tout durcissement des politiques Storage.
- L'ancienne forme d'indexation sans verrou ne doit pas être réintroduite comme fallback.
- Les clients doivent traiter 401/403/409/413 et les réponses 5xx sans masquer les erreurs.
- Les appels multipart ne fixent pas manuellement le header `Content-Type` ; le navigateur ajoute la boundary.
- Les opérations de lecture `list`, `download` et URL signées restent distinctes des actions de mutation.

### Déploiement coordonné — ordre cible

1. Implémenter et tester les nouvelles actions Edge Function sur une branche de travail.
2. Adapter les deux clients et ajouter tests unitaires/intégration.
3. Déployer l'Edge Function compatible avec les deux clients, en conservant temporairement les politiques actuelles.
4. Publier les deux interfaces compatibles.
5. Vérifier les logs, les tests de rôles et les parcours réels avec les trois rôles autorisés.
6. Appliquer les politiques Storage restreintes dans une fenêtre validée.
7. Vérifier les refus pour les autres rôles et la lecture autorisée.
8. Conserver un plan de rollback : rétablir les politiques précédentes si les parcours de lecture ou d'écriture autorisés sont affectés, sans réintroduire de mutations client non contrôlées.

Aucune de ces étapes de déploiement n'est autorisée par la présente documentation.


### Implémentation initiale de l'upload multipart

L'action multipart est maintenant présente dans `embed-pv` :
- authentification et rôle élevé vérifiés avant lecture du formulaire ;
- bucket fixé à `pv-documents` ;
- chemin staging lié au nom final et au suffixe UUID v4 de l'opération ;
- taille limitée à 25 Mio ;
- vérification du type MIME lorsqu'il est fourni et de la signature `%PDF-` ;
- création sans écrasement (`upsert: false`).

Le client doit transmettre les champs multipart `file`, `filename` (chemin final cible) et `stagingPath`. Il ne doit pas définir lui-même l'en-tête `Content-Type`.

Cette première validation ne remplace pas l'analyse antivirus/antimalware, ni une validation complète de la structure PDF. La limite de 25 Mio doit être confrontée à la configuration réelle de Supabase Storage et aux contraintes des deux applications avant déploiement.


### Migration de l'interface v3 — première passe

Le composant `src/pages/admin/AdminPVDepot.tsx` appelle désormais les actions serveur :
- upload multipart vers le chemin staging ;
- déplacement final/backup/restauration via `storage-move` ;
- suppressions staging/backup/fichier final via `storage-remove` ;
- suppression de l'index conservée via `delete-index`.

Les lectures Storage (`list`, `download`) restent côté client. Le nettoyage d'un staging après échec tente d'abord d'acquérir le verrou ; si le verrou n'est pas disponible, le temporaire est conservé plutôt que de contourner le contrôle serveur.

Vérification statique après commit :
- aucun appel direct client `.upload()`, `.move()` ou `.remove()` restant dans ce composant ;
- les actions serveur d'upload, déplacement et suppression sont référencées ;
- la limite affichée dans l'interface est alignée sur 25 Mo.

Cette vérification n'est pas une compilation ni un test d'intégration. Aucun workflow GitHub n'a été retourné pour le commit de la branche au moment du contrôle.


### Déclenchement CI sur la branche de sécurité

Les workflows `.github/workflows/deno.yml` et `.github/workflows/frontend-ci.yml` incluent désormais `security/**` dans leurs branches de déclenchement `push`. Cela permet de valider la branche de travail sans ouvrir prématurément une PR empilée sur la PR #96.

Commits de configuration CI :
- Deno : `28917ca`
- Frontend CI : `98306bf`

Au contrôle immédiatement après le commit, GitHub n'a retourné aucun workflow associé à ce SHA. Le déclenchement et les résultats CI restent donc à confirmer. La PR #96 est toujours ouverte, en brouillon, et non fusionnée ; cette branche reste basée sur son HEAD.


### Revue complémentaire — limite d'upload et politiques Storage

Contrôles statiques effectués après la CI verte :

- Le proxy multipart impose `MAX_PDF_BYTES = 25 * 1024 * 1024` (25 MiB) et vérifie le type MIME déclaré lorsqu'il est présent ainsi que la signature `%PDF-`.
- Aucun réglage de bucket `pv-documents` (`file_size_limit`, configuration Storage) n'est versionné dans `supabase/config.toml` ni dans les migrations examinées. La limite effective du bucket n'est donc pas établie par le dépôt ; le plafond applicatif de 25 MiB ne prouve pas que le bucket accepte cette taille.
- La documentation Supabase actuelle consultée indique une mémoire maximale de 256 MB par worker Edge Function et un délai d'inactivité de 150 s ; elle ne permet pas de confirmer le paramètre de taille du bucket de ce projet. L'upload traverse l'Edge Function : il faudra un test réel contrôlé avec un PDF proche de la limite et la vérification de la configuration Storage avant validation.
- La migration historique `20261121213000_security_hardening.sql` ne durcit que l'INSERT Storage du bucket `documents`, pas celui de `pv-documents`. La migration `20261127140000_pv_documents_storage_update.sql` ajoute une policy UPDATE sur `pv-documents` pour tout utilisateur authentifié. La revue distante du 19 décembre rapporte quatre policies sur `pv-documents` limitées à l'authentification, sans rôle métier.
- Le SQL proposé dans `docs/security/proposed-pv-documents-storage-policies.sql` reste une proposition non appliquée. Il faudra relire les policies réellement présentes juste avant migration : PostgreSQL combine les policies permissives avec OR, donc supprimer uniquement les quatre noms anticipés ne garantit pas l'absence d'une autre policy d'écriture permissive.

État : limite effective du bucket et policies distantes actuelles non confirmées dans cette étape. Aucun accès en écriture ni aucune modification distante n'a été effectué.


### Vérification distante en lecture seule — 23 décembre 2026

Connexion au projet Supabase FOCOM3 `qinekdmyycyujsrcsfbe`, compte Primary, requêtes SELECT uniquement.

**Bucket `pv-documents` :**
- `public = false` (bucket privé).
- `file_size_limit = 52 428 800` octets, soit 50 MiB.
- `allowed_mime_types = ['application/pdf']`.
- Le plafond applicatif de 25 MiB est donc inférieur au plafond du bucket ; aucun conflit de taille n'est visible dans la configuration actuelle.

**Politiques Storage observées sur `storage.objects` pour `pv-documents` :**
- exactement quatre policies dédiées : SELECT, INSERT, UPDATE et DELETE ;
- toutes sont PERMISSIVE, pour `authenticated` ;
- les quatre utilisent `has_any_role(auth.uid(), ['admin','representant','gestionnaire_documents'])` ;
- aucune autre policy relevée dans l'inventaire complet ne cible `pv-documents`.

**Écart important avec la proposition documentaire :**
La policy SELECT actuellement en production est réservée aux trois rôles privilégiés. Or `docs/security/proposed-pv-documents-storage-policies.sql` propose un SELECT pour tout utilisateur authentifié, et la revue phase 9 indique que les autres utilisateurs authentifiés conservent la lecture des PV. Ces deux éléments ne correspondent pas à l'état distant observé. Il faut décider explicitement du contrat de lecture avant de modifier ou de conserver la policy SELECT. Aucune modification n'a été effectuée.

**Conséquence pour la migration des clients :**
Les parcours de lecture de l'application historique et de v3 doivent être testés avec un compte authentifié non privilégié. Le bucket est privé et sa policy SELECT actuelle ne lui accorde pas l'accès. Ne pas déduire qu'un rôle peut consulter les PV sur la seule base de l'accès à l'écran.

Aucun SQL DDL/DML, changement de policy, changement de bucket ou déploiement n'a été effectué pendant cette vérification.


### Correction du parcours de téléchargement PDF

L'audit des consommateurs a confirmé un défaut de compatibilité : `PDFSearch` utilisait encore `storage.createSignedUrl()` directement pour tout utilisateur connecté. Avec la policy SELECT actuelle, les utilisateurs authentifiés hors des trois rôles privilégiés ne peuvent pas obtenir ce lien depuis le client, même si l'Edge Function autorise la consultation après authentification.

Correction sur la branche `security/pv-storage-server-mutations` :
- tous les téléchargements passent désormais par `POST /download` de `embed-pv` ;
- le client transmet le jeton de session lorsqu'il existe et le code d'accès lorsqu'il est utilisé ;
- l'Edge Function génère le lien signé avec service_role après contrôle de l'authentification ou du code d'accès ;
- aucun appel direct `createSignedUrl` ne subsiste dans `PDFSearch`.

Commit : `c46c72c`.

Contrôle statique après commit : appel Edge Function présent, en-tête de session transmis, appel direct Storage absent. Les workflows de ce commit n'étaient pas encore visibles au moment du contrôle ; validation CI à confirmer. Le test avec un compte non privilégié reste à exécuter en environnement de test. Aucun déploiement.


## 23 décembre 2026 — contrôle du téléchargement serveur

- Revue de `POST /download` dans `supabase/functions/embed-pv/index.ts` : authentification par session valide ou code d'accès partagé, validation stricte du chemin Storage, génération d'un lien signé de 120 secondes.
- Correction : avant de signer, la fonction vérifie désormais que le nom de fichier existe dans `public.pv_documents`. Un chemin arbitraire ou non indexé reçoit HTTP 404.
- Le client `PDFSearch` envoie le nom de fichier à cette route et n'appelle plus directement `createSignedUrl` côté navigateur.
- CI vérifiée sur le commit `624c289366caaa796b2629b8b78a34e7d607d68b` : Deno et Frontend CI terminés avec succès.
- Limite de validation : les tests CI ne constituent pas un test d'intégration avec comptes authentifiés/non authentifiés ni un test réel de téléchargement. Ces tests négatifs restent à exécuter dans un environnement de préproduction disposant de comptes de test.
- Aucun changement appliqué au projet Supabase distant et aucun déploiement.


## 23 décembre 2026 — matrice des tests négatifs de téléchargement

Préconditions : environnement de préproduction isolé, Edge Function déployée sur cet environnement, bucket privé, un PDF de test réellement indexé et un chemin inexistant. Utiliser uniquement des comptes et un code d'accès de test ; ne jamais copier de jeton ou de code dans les journaux ou le dépôt.

| Cas | Requête | Résultat attendu |
|---|---|---|
| Sans session ni code | `POST /download`, filename valide | HTTP 401 |
| Session invalide et code absent/invalide | Authorization Bearer invalide + code invalide | HTTP 401 |
| Code d'accès valide | Pas de session, code valide, PDF indexé | HTTP 200 et URL signée utilisable |
| Utilisateur authentifié non privilégié | Session valide, PDF indexé | HTTP 200 et URL signée utilisable, conformément au contrat actuel de consultation |
| Utilisateur authentifié privilégié | Session valide, PDF indexé | HTTP 200 et URL signée utilisable |
| Fichier non indexé | Accès valide, chemin Storage plausible mais absent de `pv_documents` | HTTP 404 |
| Chemin invalide | Accès valide, chemin vide, traversal ou caractères interdits | HTTP 400 |
| Fichier indexé mais absent du Storage | Accès valide, entrée DB conservée mais objet absent | HTTP 404 « lien indisponible » |
| Expiration du lien | Réutilisation après 120 secondes | Accès refusé par Storage après expiration |

**Point de contrat à confirmer en test :** le code actuel autorise le téléchargement à tout utilisateur dont la session Supabase est valide, sans exiger l'un des trois rôles de gestion. C'est cohérent avec le contrôle d'accès de `/search` et avec l'accès partagé par code. Le bucket privé ne doit donc pas être consulté directement par le navigateur ; seul le serveur émet le lien signé après validation.

**Critères de clôture :** consigner pour chaque cas le statut HTTP, le résultat observé et la date, sans enregistrer les secrets ; confirmer qu'aucune URL n'est émise pour les cas 401/400/404 ; vérifier le téléchargement réel et l'expiration. Ces tests ne sont pas exécutés à ce stade : ils nécessitent le déploiement de la branche dans une préproduction et des identifiants de test.

Aucune migration, modification de policy, déploiement ou requête de mutation Supabase n'a été effectuée pour établir cette matrice.


## 23 décembre 2026 — audit statique des mutations Storage serveur

Revue des branches `storage-upload-staging`, `storage-move`, `storage-remove`, `delete-index` et du verrou distribué dans `supabase/functions/embed-pv/index.ts`, ainsi que de leur orchestration dans `AdminPVDepot.tsx`.

**Contrôles confirmés dans le code :**
- Toutes les actions de mutation arrivent après le contrôle serveur d'un compte porteur de l'un des rôles `admin`, `representant`, `gestionnaire_documents`.
- Upload staging : chemin temporaire strictement lié au chemin final et à un UUID v4 ; nom unique ; `upsert:false` ; taille maximale 25 MiB ; type MIME PDF lorsqu'il est fourni ; signature binaire `%PDF-` vérifiée.
- Déplacements : seules les transitions final→backup, staging→final et backup→final sont acceptées ; le verrou du document est vérifié avant l'opération.
- Suppressions : seuls le chemin final, son staging ou son backup associé sont acceptés ; le verrou est vérifié avant suppression.
- Suppression de l'index : chemin contrôlé et verrou détenu requis.
- Acquisition/libération du verrou : chemin contrôlé, UUID v4 requis ; la libération est conditionnée au token correspondant dans la fonction SQL.
- Le client téléverse le staging avant l'acquisition du verrou, puis effectue les déplacements et l'indexation sous verrou. Cela réduit la durée de verrouillage pendant l'extraction/OCR ; le staging reste isolé et ne remplace pas le fichier final avant acquisition du verrou.

**Limites / risques résiduels à tester :**
- Un gestionnaire autorisé peut créer plusieurs objets staging avant verrouillage ; les objets abandonnés doivent être récupérables par le nettoyage des orphelins. Une limite de fréquence/quota applicative n'est pas implémentée dans ce flux.
- Les vérifications de chemins et de transitions sont statiques ; elles ne prouvent pas le comportement Storage réel en cas de conflits, d'objet absent, de timeout ou de requête concurrente.
- Vérifier en préproduction les transitions autorisées/interdites, l'impossibilité d'agir avec un token absent ou appartenant à un autre document, la restauration après échec d'indexation et le nettoyage des staging/backup orphelins.
- Le contrôle de signature PDF confirme le marqueur initial, pas l'intégrité structurelle complète du document ; l'extraction/OCR reste une étape distincte.

Aucune modification de code n'a été nécessaire lors de cette revue statique. Aucun test d'intégration, déploiement ou changement Supabase distant n'a été effectué.


## 23 décembre 2026 — audit concurrence et restauration des remplacements

Revue statique de la séquence `AdminPVDepot.uploadAndIndex`, des actions serveur Storage et de la migration `pv_document_lock`.

**Séquence observée :** upload vers un staging UUID unique, extraction/OCR avant verrouillage, acquisition du verrou, relecture de l'état du fichier cible, déplacement de l'ancien fichier vers backup, déplacement du staging vers le chemin final, indexation atomique, puis suppression du backup. Les opérations de déplacement/suppression revalident le verrou côté Edge Function.

**Gestion des erreurs :**
- Si l'indexation renvoie une erreur 4xx, le client considère que l'écriture RPC n'a pas été exécutée et tente une réconciliation Storage puis une restauration.
- Si l'issue de l'indexation est incertaine (erreur réseau/5xx ou réponse 2xx incohérente), le client conserve le nouveau fichier et le backup éventuel, ne fait pas de rollback destructif et ne libère pas le verrou ; le bail expirera au plus tard après deux heures sans renouvellement.
- Si le déplacement ancien→backup a abouti malgré une réponse perdue, la réconciliation par listing tente de restaurer le backup.
- Si la restauration échoue, le code conserve la sauvegarde et signale une intervention manuelle.
- Si le verrou ne peut pas être acquis, le staging est conservé plutôt que supprimé sans verrou ; le nettoyage ultérieur doit traiter cet orphelin.

**Points de vigilance :**
- Le bail SQL est de deux heures et n'a pas de heartbeat ; une opération anormalement longue peut perdre son verrou avant la fin. Les appels suivants échoueront alors à la vérification du verrou, ce qui évite une mutation non verrouillée, mais peut laisser des objets à réconcilier.
- Le résultat de listing utilisé pour réconcilier le même nom est limité à 100 objets et filtré par nom ; il est ciblé, mais les conflits et délais Storage ne sont pas validés par un test d'intégration.
- Une réponse 4xx d'indexation est traitée comme antérieure à la RPC ; vérifier que toutes les validations susceptibles de renvoyer 4xx se produisent effectivement avant toute mutation DB dans l'Edge Function.

**Matrice préproduction requise :**
1. Deux remplacements simultanés du même PDF : un seul acquiert le verrou ; l'autre ne doit jamais déplacer le fichier final.
2. Deux remplacements de PDF différents : les opérations doivent pouvoir progresser indépendamment.
3. Échec après sauvegarde de l'ancien fichier mais avant staging→final : l'ancien PDF doit être restauré.
4. Échec après staging→final et avant indexation : l'ancien PDF doit être restauré et le staging nettoyé.
5. Erreur 4xx d'indexation : vérifier rollback et cohérence Storage/index.
6. Timeout/5xx après soumission de l'indexation : aucun rollback destructif ; nouveau fichier et backup conservés ; verrou conservé jusqu'à expiration.
7. Échec de suppression du backup après indexation confirmée : nouveau fichier/index conservés, backup signalé pour nettoyage.
8. Échec de libération du verrou : alerte visible et expiration automatique du bail.
9. Verrou expiré ou token différent : déplacement/suppression refusé avec HTTP 409.

**Conclusion statique :** les protections de concurrence et la stratégie de conservation en cas d'issue d'indexation incertaine sont présentes. Aucun défaut certain justifiant une modification de code n'a été établi par cette revue. Les scénarios ci-dessus ne sont pas encore exécutés : il faut une préproduction et des fichiers/comptes de test. Aucun déploiement ni changement Supabase distant n'a été effectué.



## 23 décembre 2026 — audit des suppressions définitives et des orphelins

Revue statique de `cleanOrphanedEntries`, `purgeRootDuplicates`, `deleteFile` et des actions serveur `storage-remove` / `delete-index`.

**Constats :**
- Le nettoyage des entrées orphelines construit d'abord un inventaire Storage et une carte des index. Chaque candidat est ensuite verrouillé et le Storage est relisté sous verrou ; si l'objet existe encore, la suppression d'index est ignorée. La suppression ne cible donc que les références DB dont l'objet est absent au moment du contrôle.
- La suppression manuelle et la purge des doublons effectuaient initialement la suppression Storage avant la suppression de l'index. En cas d'échec de la seconde opération, un index pouvait continuer à référencer un objet déjà supprimé.
- Correction appliquée : sous le même verrou, supprimer d'abord l'index, puis supprimer l'objet Storage. Si la suppression Storage échoue, le fichier reste présent mais non indexé et peut être réconcilié ; on évite ainsi de supprimer un PDF encore référencé par `pv_documents`.
- Les opérations incertaines conservent le verrou jusqu'à expiration ; les suppressions réussies libèrent le verrou.

Commit correctif : `8d6c7fd1a3bb8b8cb82a71f0e2a165a142f85ab0`.

**Risque résiduel important — purge des doublons :**
La détection `findRootDuplicates` se fonde sur un nom canonique (minuscules, accents, suffixe hexadécimal et ponctuation retirés), et non sur une empreinte du contenu PDF. Deux documents différents peuvent donc être classés comme doublons sur la seule similarité de leurs noms. La présence simultanée des deux objets est revalidée sous verrou, mais cela ne prouve pas leur identité. Ne pas exécuter la purge automatique des doublons en production tant qu'une vérification d'identité du contenu (hash calculé côté serveur) ou une validation humaine explicite n'est pas ajoutée.

**Limites de l'audit :**
- La revalidation d'un orphelin repose sur l'absence de l'objet Storage ; elle ne protège pas contre un producteur historique qui écrirait directement dans Storage sans prendre le verrou. Le verrou ne protège que les clients migrés et les mutations serveur.
- Les listes de candidats sont des instantanés paginés ; le contrôle sous verrou réduit la fenêtre de course, mais les mutations d'un ancien client ne sont pas coordonnées.
- Aucun test d'intégration de suppression concurrente, aucune suppression réelle et aucun déploiement n'ont été effectués. CI du nouveau commit à vérifier séparément.

**Conclusion :** l'ordre de suppression a été corrigé pour retirer la référence d'index avant l'objet Storage. La purge par nom canonique reste à suspendre jusqu'à preuve d'identité du contenu. Aucun changement Supabase distant n'a été effectué.


## 23 décembre 2026 — validation CI et suspension de la purge heuristique

- CI du commit `8d6c7fd1a3bb8b8cb82a71f0e2a165a142f85ab0` : workflows Deno (#358) et Frontend CI (#465) terminés avec succès.
- La purge des doublons détectés uniquement par nom canonique est maintenant explicitement suspendue dans l'interface. Une correspondance de nom ne constitue pas une preuve d'identité du contenu ; aucune suppression destructive ne doit s'appuyer sur cette seule heuristique.
- La purge restera indisponible jusqu'à l'ajout d'une comparaison SHA-256 des octets côté serveur, avec verrouillage des deux chemins, puis tests de concurrence et d'erreurs Storage.
- Commit de suspension : `7be7ed9aa020f5775b2987ac6fcf6feb70477a3d`.

Cette suspension est une mesure de sûreté ; elle ne constitue pas encore l'implémentation du comparateur d'empreintes. CI du commit de suspension à vérifier. Aucun déploiement, aucune suppression réelle et aucun changement Supabase distant.



## 23 décembre 2026 — audit des objets staging et backup

Contrôle statique de l'inventaire Storage, du flux `uploadAndIndex` et du nettoyage `cleanOrphanedEntries`.

**Constats :**
- Les objets temporaires sont nommés avec un préfixe caché et un UUID : `.nom.upload-UUID` et `.nom.backup-UUID`. L'interface les exclut de la liste des PDF métier.
- `cleanOrphanedEntries` construit un ensemble de tous les objets Storage, y compris les objets cachés, puis compare cet ensemble aux chemins indexés. Il ne supprime donc pas les staging/backup non indexés.
- Ce comportement évite une suppression automatique dangereuse, mais aucun inventaire dédié ni procédure de récupération de ces objets n'est encore fourni. Des fichiers temporaires abandonnés peuvent donc persister.
- Les backups peuvent être indispensables après une issue d'indexation incertaine. Leur âge seul ne constitue pas un critère suffisant de suppression.
- Les staging peuvent être créés avant acquisition du verrou, notamment si l'extraction/OCR échoue ou si le verrou est détenu par une autre opération. Ils peuvent donc rester sans entrée d'index.

**Décision de sûreté :**
- Ne pas étendre le nettoyage automatique actuel aux objets cachés.
- La prochaine évolution doit d'abord fournir un inventaire en lecture seule des staging/backup, avec date, taille, chemin et catégorie.
- Toute réconciliation devra prendre le verrou du document cible et vérifier l'état du chemin final, l'index et les objets associés. En cas d'état ambigu, conserver l'objet et signaler une intervention.
- La suppression d'un backup ne sera autorisée qu'après preuve que le nouvel objet et son index sont cohérents, ou après décision humaine documentée. La suppression d'un staging ne sera autorisée qu'après vérification qu'aucune opération active ne le référence.
- Prévoir des tests de concurrence, de perte de réponse et de restauration avant d'autoriser une suppression automatique.

**CI :** les workflows Deno (#360) et Frontend CI (#467) du commit de suspension `7be7ed9aa020f5775b2987ac6fcf6feb70477a3d` sont terminés avec succès.

**Conclusion :** aucun défaut de suppression automatique n'a été ajouté ; le manque actuel est l'absence d'un outil de diagnostic/récupération dédié aux objets temporaires. Aucun objet n'a été supprimé, aucun déploiement ni changement Supabase distant n'a été effectué.

## 23 décembre 2026 — audit de récupérabilité des objets temporaires

Audit statique du flux `uploadAndIndex`, des actions Storage de `embed-pv` et de la migration `pv_document_lock` :

- **Staging sans fichier final** : un objet `.upload-UUID` peut rester après échec OCR, indisponibilité du verrou ou erreur de nettoyage. Il est conservé sans risque de suppression automatique ; il faut confirmer qu'aucune opération active ne le référence avant toute suppression.
- **Backup avec fichier final** : peut correspondre à un remplacement dont l'indexation a échoué ou dont la réponse réseau est incertaine. Ne pas supprimer le backup sur la seule présence du fichier final.
- **Backup sans fichier final** : candidat à restauration, mais uniquement après vérification du verrou et de l'état de l'index. Aucune restauration automatique n'est autorisée à ce stade.
- **Index absent** : l'absence de ligne d'index ne suffit pas à prouver qu'un backup est inutile ; un PDF peut être en cours de remplacement ou une requête peut avoir un résultat incertain.
- **Verrou actif** : les opérations de mutation valident/renouvellent le bail via `pv_document_lock`. La table ne permet pas de lecture directe aux rôles client. L'inventaire actuel ne connaît pas le statut du verrou.
- **Verrou expiré** : un bail expire après deux heures ; une opération très longue peut donc perdre son exclusivité. Aucun heartbeat n'est implémenté. Le délai et l'absence de renouvellement doivent être traités dans les tests de préproduction.

Limite identifiée : l'inventaire ajouté dans l'interface est un relevé Storage en lecture seule, pas encore un diagnostic de récupérabilité. Il n'affiche pas l'existence du fichier final associé, le nombre de chunks indexés, ni l'état du verrou. Il ne doit donc pas proposer de bouton de suppression ou de restauration.

Prochaine évolution avant toute action de récupération : déplacer l'inventaire dans une action Edge Function réservée aux trois rôles autorisés, puis enrichir chaque artefact avec les états vérifiés (fichier final, index, verrou). Prévoir des états « inconnu » en cas d'erreur plutôt que de conclure à l'absence. Ajouter des tests de concurrence et d'expiration du bail. Aucun changement de Storage, index ou verrou distant n'a été effectué pendant cet audit.

## 23 décembre 2026 — diagnostic serveur des artefacts temporaires

Ajout d'une action Edge Function `storage-artifacts-diagnostic`, appelée après le contrôle d'authentification et de rôle élevé (admin, representant, gestionnaire_documents). L'interface ne liste plus directement les objets temporaires depuis le navigateur ; elle consomme le diagnostic serveur.

Pour chaque staging/backup détecté, le diagnostic rapporte :
- chemin de l'objet temporaire et chemin final associé ;
- taille et date de création si disponibles ;
- présence ou absence du PDF final ;
- nombre de sections indexées pour le chemin final ;
- présence d'un verrou non expiré.

Le diagnostic est strictement en lecture seule : aucune acquisition de verrou, suppression, déplacement, restauration ou écriture en base. Les erreurs d'une requête interrompent le diagnostic et sont remontées, plutôt que de présenter un état partiel comme complet. Les valeurs d'index sont des nombres de chunks, pas une validation du contenu du PDF.

Validation restante : attendre les workflows Deno et Frontend CI sur les commits de code `235bcff`, `a45bf15` et `02b869a` ; exécuter des tests d'intégration en environnement de préproduction avec objets factices et verrous actifs/expirés. Aucune opération distante de mutation ni déploiement n'a été exécuté.


## 23 décembre 2026 — extraction et tests du parseur d'artefacts

Le motif de détection staging/backup a été extrait dans `supabase/functions/embed-pv/storage-artifacts.ts` (`parseTemporaryArtifactName`) puis réutilisé par l'action de diagnostic. Le parseur :
- n'accepte que les suffixes `upload` et `backup` associés à un UUIDv4 ;
- reconstitue le chemin final en tenant compte du dossier Storage ;
- rejette les segments vides, `.`, `..`, les caractères hors liste et les chemins de plus de 500 caractères.

Des tests Deno ont été ajoutés dans `storage-artifacts_test.ts` : staging racine, backup imbriqué, UUID en majuscules, UUID non-v4, suffixes invalides, traversal et longueur excessive.

Le contrôle du dernier commit sur GitHub Actions n'a retourné aucun workflow pour l'événement push au moment de la vérification. **Les tests ne sont donc pas encore déclarés exécutés ni réussis** ; il faut obtenir un résultat CI explicite avant d'aller plus loin. Aucun test d'intégration Storage/Supabase, déploiement ou changement distant n'a été effectué.
