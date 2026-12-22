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
