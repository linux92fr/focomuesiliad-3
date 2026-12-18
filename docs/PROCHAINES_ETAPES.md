# Prochaines étapes — FOCOM UES ILIAD 3

Dernière vérification : 18 décembre 2026.

## État au 18 décembre 2026
- Les PR #34 à #38 sont fusionnées dans `main`.
- Dernier commit de fusion vérifié : `6e888f3933ba94de28ee5d06f1750af7f1059c5d` (PR #38).
- Le défilement jusqu'au calendrier de l'Avent sur la page Permanences de production a été testé et confirmé fonctionnel par l'utilisateur le 18 décembre.
- La PR #38 dynamise l'accueil : seuls les articles publiés sont affichés et trois prochains événements publics sont présentés.
- La prévisualisation de branche a été signalée déployée par Sevalla ; le déploiement de `main` après fusion reste à vérifier.
- Aucun changement Supabase, aucune migration ni écriture nouvelle dans la PR #38.
- Les workflows GitHub pour le SHA de fusion n'ont pas été remontés par l'outil de consultation ; ne pas conclure à une CI réussie à partir de cette absence de résultat.

## Accueil dynamique — PR #38 fusionnée
- `src/pages/Home.tsx` : suppression des trois actualités de repli codées en dur ; affichage des seuls articles `is_published = true`, avec chargement et état vide.
- Ajout d'un aperçu des trois prochains événements publics à venir depuis `events`, triés par `start_date`, avec états chargement/erreur/vide.
- Liens, parcours, bandeaux, newsletter et popups existants conservés.
- Aucun changement de schéma, RLS, droits ou données Supabase.
- Revue Gitar : 5 suggestions non bloquantes à évaluer séparément. Voir les points détaillés dans `docs/CONTEXTE_PROJET.md` et la PR #38.
- Ne pas modifier le commit fusionné directement ; tout correctif éventuel doit partir de `main` sur une nouvelle branche/PR.

## Priorités suivantes
1. Finaliser la revue du correctif `fix/home-query-error-handling` (erreur actualités, clé `article.id`, `catch/finally` articles/événements) ; vérifier build/CI sur le HEAD de la PR.
2. Établir le contrat réel de la table `events` à partir des migrations et du schéma vérifié avant de traiter les filtres temporels et les dates `all_day`.
3. Vérifier le déploiement de `main` et contrôler visuellement l'accueil sur l'environnement concerné.
4. Vérifier la navigation publique desktop/mobile, les états chargement/erreur/vide/succès et l'accessibilité des pages prioritaires.
5. Cartographier précisément les parcours et rôles qui restent nécessaires au lancement, en s'appuyant sur l'inventaire fonctionnel existant.
6. Pour chaque évolution applicative, créer une branche dédiée, faire revue statique et CI, vérifier l'aperçu ; fusion uniquement après confirmation explicite.
7. Maintenir à part l'audit de sécurité Supabase partagé et la préparation d'une préproduction : pas de migration, activation d'écriture ou déploiement sans autorisation explicite.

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


## Correctif du calendrier — 18 décembre 2026
- Le contrat de `public.events` a été confirmé par lecture seule du schéma distant. Les dates sont des `timestamptz`, y compris pour `all_day`.
- Branche active : `fix/event-date-range-and-timezone`.
- `Home.tsx` : sélection des événements futurs ou en cours, y compris les événements multi-jours et les événements toute la journée jusqu'à leur date de fin à Paris ; présentation des dates en fuseau `Europe/Paris`.
- `Agenda.tsx` : requête par chevauchement de période mensuelle et présence d'un événement sur chaque jour couvert, au lieu de ne retenir que le jour de début.
- Les événements sans date de fin sont traités comme ponctuels ; pour les événements toute la journée, la date de fin est incluse.
- Aucun changement Supabase ni déploiement. Build, CI et validation navigateur : à vérifier.


## Correctif complémentaire calendrier — PR #42 en préparation
- Traiter les deux remarques de revue restées ouvertes après la fusion de la PR #41.
- Accueil : appliquer `formatEventDate(event)` à tous les événements, y compris `all_day`, pour ne pas contourner le formatage Paris et la plage de dates.
- Agenda : construire la clé de jour et les bornes de la journée à partir des composants locaux année/mois/jour des cellules, pour éviter le décalage d'un jour lié à la conversion de minuit local en Europe/Paris.
- Branche : `fix/event-calendar-timezone-review`. Aucun changement Supabase ni déploiement.
- Vérifier CI, build et comportement en fuseaux Europe/Paris et à l'est de Paris avant toute fusion ; fusion uniquement après confirmation explicite.


## Navigation publique unifiée — branche `feat/unified-public-navigation` (en préparation)
- Périmètre engagé : source commune des liens et règles de visibilité ; consommation par la sidebar desktop et le menu mobile ; intégration du shell dans `PublicLayout`.
- Fichiers applicatifs : `src/config/publicNavigation.ts`, `src/components/Sidebar.tsx`, `src/components/PageHeader.tsx`, `src/components/PublicLayout.tsx`.
- Le scroll public reste assuré par `main#main-scroll-area`. La prévisualisation `?preview=maquette` est conservée à part.
- `TopBar.tsx` n'est pas modifié : ses usages n'ont pas pu être confirmés par la recherche disponible.
- Les règles de visibilité des liens ne remplacent pas les protections des routes ; aucune garde ni autorisation backend n'est changée.
- Étape suivante : vérifier compilation/lint et comparer toutes les routes publiques ; vérifier la cohérence responsive et les éventuels doublons visuels sur aperçu. Ouvrir une PR après contrôles.
- Fusion et déploiement interdits sans confirmation explicite.
