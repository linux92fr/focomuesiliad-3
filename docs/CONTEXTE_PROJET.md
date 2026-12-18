# Contexte du projet — FOCOM UES ILIAD 3

Dernière vérification GitHub : 18 décembre 2026.

## Identification
- Dépôt : https://github.com/linux92fr/focomuesiliad-3
- Branche par défaut : main.
- Branche documentaire initiale : docs/continuite-projet.
- Dépôt public, non archivé.
- Référence fonctionnelle : https://github.com/linux92fr/focom-ues-iliad2
- Nouveau front v3 destiné à réorganiser l'expérience et les parcours sans casser le site source.
- Domaine cible historique : https://focomues-iliad.fr ; domaine de production v3 à confirmer.

## Intention produit confirmée par README
Nouvelle expérience numérique FO COM UES ILIAD, plus claire, rapide et adaptée au mobile, avec actualités, permanences, demandes suivies, services salariés/adhérents et console de gestion à terme.

Direction visuelle : inspiration de la lisibilité de Linear, avec identité FO COM propre :
- rouge FO #dc2626 / rouge profond #991b1b pour appels à l'action et alertes ;
- bleu-vert #0d9488 / #0f766e pour accompagnement et services ;
- fonds clairs, structure bleu nuit, typographie sans empattement ;
- navigation latérale compacte sur desktop et navigation mobile dédiée ;
- contenus de démonstration distingués des données réelles.

## Architecture technique observée
Vérifiée dans package.json, .nvmrc et la structure GitHub :
- React ^19.3.0
- TypeScript ^6.0.3
- Vite ^8.3.7
- Tailwind CSS ^4.3.3
- Radix UI et composants shadcn
- React Router DOM ^7.18.7
- TanStack Query ^5.104.1
- Supabase JS ^2.117.3
- Recharts, Tiptap, ExcelJS, pdfjs-dist, Zod
- Node >=22 <23 ; .nvmrc contient 22.
- Scripts : dev, build, build:dev, lint, preview, commit:auto.

Le README décrit le projet en phase de cadrage/amorcage et indique explicitement : aucun déploiement n'est configuré.

## Supabase partagé — point critique
Le README et AUDIT_DONNEES_SUPABASE.md confirment l'intention d'utiliser le même projet Supabase que le site source :
- Référence projet : qinekdmyycyujsrcsfbe
- URL publique : https://qinekdmyycyujsrcsfbe.supabase.co
- Variables frontend : VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY.

La base est partagée avec l'application existante. Toute modification de schéma, données, Storage, RLS ou fonctions Edge doit être considérée comme susceptible d'impacter les deux sites. La documentation ne confirme pas l'état courant de la base distante.

## Pages et expérience v3
- Aperçu responsive initial isolé sur /nouvel-espace-preview.
- Le README précise que cet aperçu utilise des contenus fictifs, sans connexion aux données de production.
- src/components/v3/FocomWorkspacePreview.tsx et son CSS sont présents.
- L'inventaire fonctionnel détaille les domaines public, adhérent et administration à reprendre progressivement. Ne pas présumer que toutes les fonctionnalités du site source sont déjà intégrées à la v3.

## Documents fonctionnels existants
- docs/INVENTAIRE_FONCTIONNEL.md : modules et axes d'amélioration.
- docs/PLAN_DE_REPRISE.md : cadrage, audit des données, fondation produit, tranche verticale, modules et lancement.
- docs/ARCHITECTURE_FONCTIONNELLE.md : sitemap cible et parcours.
- docs/AUDIT_DONNEES_SUPABASE.md : audit statique du schéma, migrations, fonctions et risques.
- docs/IDENTITE_VISUELLE.md : direction de marque.
- AUDIT_EVOLUTION_SITE.md : audit de départ ; certaines parties sont anciennes ou contradictoires, lire avec les documents v3 et vérifier les faits.

## ## État GitHub et produit au 18 décembre 2026
- Branche par défaut : `main`.
- Dernier commit vérifié sur `main` : `e50f0feb29ff9c4e66443c514d39637c9fc2a1ca`, mise à jour documentaire après PR #34 à #36.
- PR #34, #35, #36 et #37 fusionnées.
- PR #37 : mise à jour de la continuité après validation du défilement public.
- Aucune PR ouverte détectée lors du contrôle du 18 décembre 2026.
- La tranche accueil actualités/événements est en préparation sur `feat/home-live-news-events` ; voir `docs/PROCHAINES_ETAPES.md`.
- Déploiement de `main` signalé comme effectué le 18 décembre ; la page Permanences a été testée avec succès par l'utilisateur.

Recharger GitHub et vérifier les environnements avant toute nouvelle intervention : cet état est un instantané au 18 décembre 2026.
- Branche par défaut : `main`.
- Dernier commit vérifié sur `main` : `ea0fb134c615c24cc9efa543d9db07ed5a676872`, merge de la PR #36 (« Rétablir le défilement vertical des pages publiques »).
- PR #34, #35 et #36 : fermées et fusionnées.
- PR #34 : refonte du parcours des permanences, merge commit `dcf809019f07d138878aaa67730ac3b09a91329e`.
- PR #35 : masquage du formulaire de permanence lorsqu'aucun créneau n'est disponible ou que le chargement échoue, merge commit `23da6e3237ea0b1249ce3becace54093e0691619`.
- PR #36 : ajout d'une zone scrollable pour les routes publiques classiques dans `PublicLayout`, merge commit `ea0fb134c615c24cc9efa543d9db07ed5a676872`.
- Aucune PR ouverte détectée lors de la vérification du 18 décembre.
- Retour utilisateur : le défilement jusqu'au calendrier de l'Avent fonctionne sur la page Permanences de production. Validation fonctionnelle utilisateur acquise.
- Déploiement de `main` signalé comme effectué le 18 décembre ; la page de production a ensuite été testée par l'utilisateur avec succès.
- La proposition de revue Gitar sur la priorité de l'état `sent` et le traitement d'une erreur de refetch dans `Permanences.tsx` n'a pas été appliquée ; ne pas la traiter sans demande explicite.

Recharger GitHub et vérifier les environnements avant toute nouvelle intervention : cet état est un instantané au 18 décembre 2026.

## Limites de l'audit
L'audit repose sur les fichiers du dépôt. Il ne confirme pas l'état du PC, le schéma Supabase distant, les variables d'hébergement, la configuration réelle RLS, un déploiement v3, ni la validation utilisateur des parcours.
