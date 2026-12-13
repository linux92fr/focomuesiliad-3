# Plan de reprise

## Principes

- Repartir des fonctionnalités utiles de `focom-ues-iliad2`, sans casser ni modifier le site existant.
- Conserver les identifiants des contenus et relations lorsque le partage des mêmes tables est retenu.
- Ne jamais copier de clé `service_role`, secrets de déploiement ou données personnelles dans Git.
- Le nouveau site utilisera le même projet Supabase que `focom-ues-iliad2` (référence `qinekdmyycyujsrcsfbe`). Commencer en lecture seule et vérifier les policies RLS avant d’activer les écritures.
- Ne pas appliquer les migrations reprises dans le dépôt sans comparer le schéma distant, préparer une sauvegarde et valider un retour arrière.
- Distinguer les données réelles, les exemples et les valeurs statiques de démonstration.

## Étapes

### 0 — Cadrage (en cours)
- [x] Confirmer le dépôt source et sa stack générale.
- [x] Capturer l’inventaire initial des modules et routes.
- [x] Définir la direction de marque et sauvegarder la maquette.
- [x] Proposer un sitemap cible et les parcours prioritaires.
- [x] Réaliser un audit statique initial des données, migrations, fonctions Edge et risques d’accès.
- [x] Créer un aperçu responsive autonome, isolé de l’accueil existant.
- [ ] Confirmer les périmètres qui doivent être disponibles au lancement public.

### 1 — Audit des données
- [x] Cartographier statiquement tables, vues, RPC, Storage et Edge Functions présentes dans le dépôt.
- [ ] Comparer cette cartographie au schéma distant réel et aux appels exécutés en production.
- [ ] Relier chaque écran au modèle de données et au rôle correspondant.
- [ ] Vérifier RLS en lecture/écriture et les flux de fichiers.
- [ ] Identifier les données codées en dur, obsolètes et sensibles.
- [ ] Établir une matrice de compatibilité de schéma avec le site source.

### 2 — Fondation produit
- [ ] Initialiser React/TypeScript/Tailwind et définir le système de design.
- [ ] Construire navigation desktop/mobile, recherche, layouts public/adhérent/admin.
- [x] Prototyper le shell visuel public en données fictives sur `/nouvel-espace-preview`.
- [ ] Ajouter états de chargement, erreur, vide, succès et hors-ligne quand applicable.
- [ ] Mettre en place accessibilité, journalisation et stratégie de performance.

### 3 — Tranche verticale
- [ ] Réaliser l’accueil dynamique : articles publiés, événements et accès adaptés au rôle.
- [ ] Brancher d’abord une lecture Supabase non destructive.
- [ ] Comparer résultats et droits avec le site source.

### 4 — Modules, par priorité d’usage
- [ ] Actualités et publications
- [ ] Documents et recherche
- [ ] Profil et authentification
- [ ] Réclamations et permanences
- [ ] Agenda et sondages
- [ ] Administration et indicateurs fiables
- [ ] Newsletter, campagnes et modules secondaires

### 5 — Migration et lancement
- [x] Confirmer l’utilisation du projet Supabase partagé `qinekdmyycyujsrcsfbe`.
- [ ] Valider la sauvegarde, le plan de retour et les permissions avant tout changement de schéma ou activation d’écritures.
- [ ] Faire revue des accès RLS et des contenus personnels.
- [ ] Vérifier parcours mobile, claviers, lecteurs d’écran et performances.
- [ ] Déployer sur environnement de préproduction avant toute bascule.
