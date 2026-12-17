# Prochaines étapes — FOCOM UES ILIAD 3

Dernière vérification : 17 décembre 2026.

## État de cette opération
- Branche créée : docs/continuite-projet.
- Documentation initiale préparée dans cette branche.
- Aucune modification du code applicatif.
- Aucun déploiement v3 confirmé ; README indique qu'aucun déploiement n'est configuré.
- Aucun accès en écriture à Supabase effectué.

## Priorités
1. Récupérer la dernière tâche du chat précédent : le dépôt ne contient pas tout l'historique ChatGPT. Ajouter la dernière demande utilisateur, les décisions récentes, les tests et le résultat attendu.
2. Confirmer l'état du dépôt local : branche, commits non poussés, modifications non commitées, gestionnaire de paquets et lockfile.
3. Vérifier la PR #27 « Sécuriser la chaîne ExcelJS avec glob 14 » : objectif, changements, tests et compatibilité avant fusion.
4. Clarifier le périmètre v3 du lancement : pages, rôles et parcours requis.
5. Comparer Supabase distant à l'audit statique : schéma, RLS, Storage, RPC, Edge Functions et historique de migration ; ne pas effectuer de mutation.
6. Définir la préproduction : hébergement, domaine, variables, build, sortie et accès de test.
7. Valider le shell v3 : aperçu /nouvel-espace-preview, navigation desktop/mobile, identité visuelle et accessibilité.
8. Construire une première tranche verticale : accueil dynamique en lecture seule, avec articles et événements existants et RLS vérifiée.
9. Planifier les modules : actualités, documents, authentification/profil, réclamations, permanences, agenda/sondages, administration, newsletter.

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
