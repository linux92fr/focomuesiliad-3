# Prochaines étapes — FOCOM UES ILIAD 3

Dernière vérification : 18 décembre 2026.

## État au 18 décembre 2026
- Les PR #34, #35, #36 et #37 sont fusionnées dans `main`.
- Dernier commit `main` vérifié : `e50f0feb29ff9c4e66443c514d39637c9fc2a1ca`.
- Le défilement jusqu'au calendrier de l'Avent sur la page Permanences de production a été testé et confirmé fonctionnel par l'utilisateur le 18 décembre.
- Aucun changement Supabase n'a été effectué dans ces PR.
- L'audit statique de l'accueil a été réalisé ; une première tranche en lecture seule est en cours sur `feat/home-live-news-events`.

## Tranche accueil dynamique — en cours
- `src/pages/Home.tsx` : supprimer les trois actualités de repli codées en dur ; afficher uniquement les articles `is_published = true`, avec états de chargement et vide neutre.
- Ajouter un aperçu des trois prochains événements `is_public = true` à partir de la table `events`, triés par date ascendante, avec états chargement/erreur/vide.
- Conserver les liens et parcours existants, les bandeaux actifs, la newsletter, les popups et leurs comportements inchangés.
- Aucun changement Supabase, aucune écriture de données, aucun déploiement.
- CI/build et revue de la PR à vérifier ; aucune fusion sans confirmation explicite.
- Les PR #34, #35 et #36 sont fusionnées dans `main`.
- Dernier commit `main` vérifié : `ea0fb134c615c24cc9efa543d9db07ed5a676872`.
- Les trois PR concernent la refonte des permanences, le masquage du formulaire sans créneau exploitable et le rétablissement du défilement vertical des pages publiques.
- Le défilement jusqu'au calendrier de l'Avent sur la page Permanences de production a été testé et confirmé fonctionnel par l'utilisateur le 18 décembre.
- Aucun changement Supabase n'a été effectué dans ces trois PR.
- Aucune PR ouverte n'a été détectée au dernier contrôle.
- La mise à jour documentaire actuelle est isolée sur `docs/update-continuity-after-pr-34-36`. Aucun changement applicatif.

## Priorités suivantes
1. Faire un état des lieux du shell public actuel et du parcours d'accueil : distinguer clairement les contenus réellement connectés, les contenus de démonstration et les zones encore statiques.
2. Préparer une tranche verticale en lecture seule pour l'accueil dynamique (actualités publiées et événements), après vérification des requêtes existantes, du schéma documenté et des règles RLS. Aucun changement de données ou de schéma.
3. Vérifier la navigation publique desktop/mobile, les états chargement/erreur/vide/succès et l'accessibilité des pages prioritaires.
4. Cartographier précisément les parcours et rôles qui restent nécessaires au lancement, en s'appuyant sur l'inventaire fonctionnel existant.
5. Pour chaque évolution applicative, créer une branche dédiée, faire revue statique et CI, vérifier l'aperçu ; fusion uniquement après confirmation explicite.
6. Maintenir à part l'audit de sécurité Supabase partagé et la préparation d'une préproduction : pas de migration, activation d'écriture ou déploiement sans autorisation explicite.

## Points de vigilance conservés
- Le schéma actuel de `permanence_demandes` ne stocke que `date_souhaitee`, pas l'ID ni l'heure du créneau ; plusieurs créneaux le même jour ne sont pas distinguables dans le suivi admin sans évolution du schéma, hors périmètre actuel.
- La suggestion Gitar concernant la priorité de l'état `sent` et les erreurs de refetch dans `Permanences.tsx` n'a pas été appliquée ; ne pas la rouvrir sans demande.
- Le libellé « A définir » n'est pas un problème signalé par l'utilisateur ; ne pas le réintroduire comme anomalie.
- Supabase `qinekdmyycyujsrcsfbe` reste partagé avec le site source : toute opération distante est à considérer comme à risque.
- Les documents fonctionnels existants doivent être complétés, pas recréés.

## Documents existants à compléter, pas à refaire
INVENTAIRE_FONCTIONNEL.md, PLAN_DE_REPRISE.md, ARCHITECTURE_FONCTIONNELLE.md, AUDIT_DONNEES_SUPABASE.md, IDENTITE_VISUELLE.md.

## Rappels critiques
- v3 est un nouveau front ; le dépôt source reste séparé.
- Supabase est partagé : toute écriture/migration peut impacter le site existant.
- Le README précise qu'aucun déploiement n'est configuré.
- Les maquettes utilisent des données fictives.
- Recharger GitHub avant chaque intervention.

## Correctif en cours — libellés des événements de l'aperçu
- Branche dédiée : `fix/preview-event-type-labels`.
- Objectif : remplacer les lieux « A définir » et reconnaître les variantes de types CSE/CSSCT.
- Étape suivante : contrôler la CI et l'affichage sur la prévisualisation après ouverture de la PR.
- Aucun changement Supabase ni déploiement sans autorisation explicite.


## Refonte des permanences — en cours sur feat/rebuild-permanences-workflow
- [x] Refaire l’administration des créneaux selon le schéma distant existant.
- [x] Faire dépendre le formulaire public des créneaux publiés.
- [x] Conserver le suivi des demandes dans permanence_demandes, sans les convertir en réservations authentifiées.
- [x] Revue statique : correction du typage de permanence_demandes et des dates locales ; build/lint local restent à exécuter.
- [x] PR #34 ouverte ; les workflows du premier HEAD ont réussi. Vérifier la CI après les commits de correction.
- [ ] Contrôle fonctionnel navigateur (création/publication, sélection du créneau, soumission, suivi admin).
- Limite connue : permanence_demandes ne stocke que la date souhaitée, pas l’ID ni l’heure du créneau ; deux créneaux le même jour ne sont pas distinguables dans le suivi admin sans évolution du schéma Supabase (hors périmètre et non autorisée).
- Aucun merge, déploiement ou changement Supabase autorisé à ce stade.


## Correctif du formulaire public des permanences — branche dédiée
- [x] Masquer les champs du formulaire pendant le chargement, en cas d'erreur de chargement et lorsqu'aucun créneau publié n'est disponible.
- [x] Afficher un état explicite et conserver le contact téléphonique dans ces trois situations.
- [x] Conserver le formulaire existant lorsque des créneaux sont disponibles, ainsi que les blocs confidentialité et calendrier de l'Avent.
- [ ] Vérifier la CI et le build sur la PR.
- [x] Cause du problème de défilement identifiée dans `PublicLayout` : le conteneur public était limité à `h-screen`/`overflow-hidden` sans zone de scroll pour les routes classiques.
- [ ] Correctif de défilement sur branche dédiée : encapsuler le contenu public classique dans une zone `overflow-y-auto` avec `min-h-0` et `flex-1` ; vérifier build/CI et comportement sur aperçu desktop/mobile.
- Aucun changement Supabase ni déploiement ; ne pas fusionner sans confirmation explicite.
