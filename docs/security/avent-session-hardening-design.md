# Calendrier de l’Avent — conception de sessions anonymes sécurisées

## Statut

Conception et contrat de tests préparatoires uniquement. Cette branche est isolée de la branche XLSX et de `main`.

Aucune migration, fonction SQL, Edge Function, ACL ou interface n'est modifiée dans cette étape. Le mécanisme décrit ci-dessous ne doit pas être considéré comme implémenté.

## 1. Modèle de menace et constats source

Le client actuel crée un UUID dans le navigateur (`localStorage.avent_player_id`) et le transmet aux RPC. Cet UUID est modifiable et ne prouve pas la possession du joueur.

Les RPC actuelles acceptent notamment :
- `avent_state(player_id)` : lecture de progression et, depuis la migration contact, email de contact ;
- `avent_play(player_id, day, correct)` : la réponse correcte est calculée côté client ;
- `avent_reset(player_id)` : suppression de progression par UUID ;
- `avent_set_pseudo(player_id, pseudo)` : peut régénérer le code de reprise ;
- `avent_set_contact(player_id, email)` : mutation de contact ;
- `avent_login(pseudo, code)` : retourne un UUID après vérification du code de reprise ;
- `avent_my_rank(player_id)` : rang d'un identifiant arbitraire.

Le code de reprise actuel est un code de 8 caractères généré par `random()`, haché par SHA-256 sans sel ni ralentissement et sans limite d'essais visible dans les migrations. Il représente environ 40 bits avant prise en compte du générateur non cryptographique ; ce n'est pas une authentification robuste.

Les questions, choix et bonnes réponses sont présents dans le bundle frontend. Déplacer uniquement le calcul de `p_correct` dans une RPC ne suffit pas : tant que les bonnes réponses sont publiées au navigateur avant la soumission, un client modifié peut les lire.

## 2. Architecture cible recommandée

### 2.1 Frontière serveur

Utiliser des Edge Functions comme unique façade des opérations privées Avent. Le navigateur ne doit plus appeler les RPC privées directement.

Endpoints conceptuels :
- `avent-session`: créer/reprendre une session, renouveler/révoquer ;
- `avent-state`: état de la session courante, sans contact ;
- `avent-submit-answer`: soumettre un identifiant de question et une réponse ;
- `avent-profile`: définir pseudo et gérer le contact du joueur courant ;
- `avent-reset`: supprimer la progression du joueur courant après confirmation ;
- `avent-leaderboard`: endpoint public ne renvoyant que pseudo, score et jours.

La clé service role reste exclusivement dans les secrets Edge Function. Toute opération serveur valide les entrées, applique des limites de débit et journalise uniquement des identifiants techniques non sensibles.

### 2.2 Session anonyme

Créer une table privée `avent_player_sessions` avec, au minimum :
- `id uuid primary key` ;
- `player_id uuid not null references avent_players(player_id) on delete cascade` ;
- `token_hash bytea/text not null unique` ;
- `created_at`, `expires_at`, `last_seen_at`, `revoked_at` ;
- éventuellement `recovery_version` ou un champ de rotation pour invalider toutes les sessions après récupération.

Le secret brut doit être généré par un CSPRNG côté serveur avec au moins 256 bits d'entropie. Seul un hash cryptographique (SHA-256 sur secret uniformément aléatoire, ou HMAC avec secret serveur) est stocké. Les jetons ne sont jamais inclus dans les logs, réponses d'erreur, traces ou tables lisibles côté client.

La table est placée dans un schéma privé non exposé à PostgREST, ou protégée par RLS sans policy client. Les RPC internes sont réservées au rôle serveur et ne sont pas des endpoints directs anon/authenticated.

**Transport à trancher avant implémentation :**
- Option préférée : cookie `HttpOnly; Secure; SameSite` émis et validé par une Edge Function, avec politique CORS/CSRF explicite. Il faut vérifier le domaine effectif du site et du endpoint Supabase, car un cookie cross-site peut être bloqué par les navigateurs.
- Alternative si le cookie ne peut pas fonctionner : jeton bearer opaque conservé côté client. Cela augmente l'impact d'une XSS ; il faut alors réduire la durée, rotation, CSP et éviter tout stockage persistant non protégé. Ne pas adopter cette alternative sans documenter le risque.

La session est expirante et révocable. La durée exacte doit être fixée selon la durée de vie du jeu et les besoins de reprise multi-appareil. Les sessions actives sont invalidées après une récupération réussie si la politique métier le demande.

### 2.3 Création et reprise

- Nouvelle session : le serveur génère le player UUID, le secret de session et le code de récupération. Il ne fait jamais confiance à un UUID proposé par le navigateur.
- Reprise : pseudo + code de récupération sont soumis uniquement à l'Edge Function. La réponse doit être identique pour pseudo/code inconnus et code incorrects, hors erreurs génériques.
- Ajouter limitation de débit par IP, pseudo normalisé et empreinte de tentative, avec délais progressifs et quotas globaux ; éviter le verrouillage permanent exploitable en déni de service.
- Migrer les codes vers un secret plus robuste (recommandation : 12–16 caractères aléatoires d'un alphabet clair, générés CSPRNG) ou un code long affiché à usage de récupération. Un hash rapide seul n'est pas une protection suffisante contre un code court : préférer HMAC avec clé serveur et limitation forte, ou KDF adaptée si disponible.
- Ne pas réémettre un code de reprise à chaque changement de pseudo. La rotation du code doit être une action dédiée, authentifiée par session et confirmée.
- Après récupération, créer une nouvelle session et révoquer les sessions précédentes selon la politique retenue.

### 2.4 Réponses et score

Le serveur doit être la source d'autorité :
- Le navigateur envoie `question_id` et `answer_id`, jamais `p_correct`.
- Les bonnes réponses ne doivent pas être envoyées dans le bundle frontend ni dans la réponse de chargement initiale.
- Stocker le contenu de question/choix et la bonne réponse côté serveur, ou utiliser un catalogue public des choix sans réponse, avec la clé correcte exclusivement côté serveur.
- Valider jour ouvert selon l'heure `Europe/Paris`, existence de la question, cohérence des choix, statut banni, session et absence de partie déjà enregistrée.
- Enregistrer la première réponse de façon atomique ; les doubles soumissions ne changent jamais le résultat.
- Le serveur retourne le résultat et l'explication après validation. Il faut éviter de révéler la bonne réponse avant la première soumission.
- Le mode de secours local actuel ne doit jamais incrémenter un score officiel. Afficher un état réseau indisponible et permettre de réessayer ; ne pas synchroniser ultérieurement un score calculé localement.

### 2.5 Données personnelles et profil

- `avent-state` ne renvoie pas `contact_email`.
- Le contact est lu/écrit via une opération séparée authentifiée par session, avec validation serveur et réponse minimale.
- Le classement public ne renvoie que pseudo, score, jours ; ne jamais y inclure player UUID, email ou identifiants internes.
- La consultation du rang individuel doit être liée à la session, ou explicitement documentée comme publique si un identifiant public non secret est introduit.
- La réinitialisation serveur exige une session valide, vérifie l'appartenance par session et ne prend aucun UUID client comme autorité.

## 3. Contrat de tests préparatoires

Les tests d'intégration doivent tourner contre une base locale reconstruite depuis les migrations complètes et des données synthétiques. Ne pas exécuter de test destructif contre Production.

### Session et reprise
1. Création d'un joueur crée un UUID côté serveur et une session avec secret de 256 bits minimum.
2. Le hash est présent en base, le secret brut absent des tables et logs.
3. Session valide donne accès uniquement au joueur associé.
4. Jeton aléatoire, expiré, révoqué ou altéré est refusé.
5. Le jeton du joueur A ne permet pas de lire/modifier/supprimer B.
6. Récupération avec mauvais pseudo/code donne une réponse générique et ne révèle pas l'existence d'un joueur.
7. Rafales de tentatives dépassant le quota sont limitées ; aucune possibilité de contournement simple en changeant la casse ou les séparateurs du pseudo.
8. Une récupération réussie crée une nouvelle session et applique la politique de révocation.
9. Rotation de code requiert une session valide ; ancien code invalidé après rotation.

### Score et progression
10. Le client ne peut pas soumettre `p_correct=true` ni aucun champ équivalent de résultat.
11. Une réponse falsifiée ou un `answer_id` inexistant est rejeté.
12. La bonne réponse n'est absente ni du bundle frontend ni des réponses d'état préalables.
13. Jour futur, joueur banni, question inconnue et session invalide sont rejetés.
14. Une double soumission concurrente pour la même journée ne crée qu'un résultat immuable.
15. Le mode hors ligne ne peut jamais publier ni synchroniser un score autoritatif.

### Profil, vie privée et administration
16. État de jeu et classement n'exposent jamais l'email.
17. Un joueur A ne peut pas consulter ou modifier le contact de B.
18. La réinitialisation A ne touche que les lignes de A.
19. Les fonctions admin de bannissement restent accessibles uniquement aux rôles administrateurs autorisés.
20. Aucun jeton, code de reprise, email ou secret ne figure dans les logs.

### Tests de compatibilité
21. Création, pseudo, jeu quotidien, classement, reprise multi-appareil et réinitialisation fonctionnent sur préproduction.
22. Les anciennes RPC sont bloquées seulement après migration de tous les clients et validation d'un plan de rollback.
23. Les parcours existants sont testés sur les navigateurs mobiles et desktop.

## 4. Séquence d'implémentation

1. Décider transport de session (cookie HttpOnly ou bearer) et durée de session.
2. Déplacer les questions/réponses dans une source serveur versionnée ; identifier un `question_id` stable par jour.
3. Concevoir migration table sessions, table catalogue questions et policies/ACL.
4. Créer Edge Functions de session/reprise, puis tests unitaires et intégration.
5. Migrer le frontend pour utiliser uniquement la façade serveur.
6. Ajouter réponses serveur et score atomique.
7. Protéger profil/contact/reset et ajouter tests inter-joueurs.
8. Tester localement puis sur préproduction représentative.
9. Révoquer les anciennes signatures publiques seulement après vérification des clients déployés et plan de retour arrière.

## 5. Conditions bloquantes avant codage

- Pas de décision prise sur le transport du secret de session.
- La configuration de domaine/CORS des Edge Functions n'a pas été vérifiée.
- La banque de questions est aujourd'hui côté frontend ; son extraction et l'identification des réponses côté serveur nécessitent une revue complète de la source.
- L'environnement de test Supabase n'est pas représentatif du schéma de production.
- Aucun test Deno/Edge Function n'a encore été exécuté dans cette session.

Ces points sont explicitement bloquants : ne pas créer une migration ou remplacer les RPC tant qu'ils ne sont pas résolus.

## 6. Périmètre et sécurité

Cette conception ne modifie pas les RPC existantes et ne réduit pas la sécurité actuelle. Elle n'autorise aucun déploiement, fusion, modification du projet Supabase principal ou suppression de données.
