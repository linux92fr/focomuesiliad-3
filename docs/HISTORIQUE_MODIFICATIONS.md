# Historique de continuité — FOCOM UES ILIAD 3

## 17 décembre 2026 — Initialisation
- Identification du bon dépôt : linux92fr/focomuesiliad-3.
- Vérification de la branche par défaut main.
- Lecture README, package.json, .nvmrc et .env.example.
- Lecture des documents fonctionnels : inventaire, plan de reprise, architecture, audit Supabase et identité visuelle.
- Vérification des branches, commits et PR récentes.
- Confirmation documentaire du projet Supabase partagé qinekdmyycyujsrcsfbe.
- README indique qu'aucun déploiement v3 n'est configuré.
- Création de la branche docs/continuite-projet depuis main.
- Création des documents de continuité initiaux.
- Aucun code applicatif, migration SQL, secret, configuration Supabase distante ou déploiement modifié.

## Format des prochaines entrées
Date, objectif, décisions, fichiers, commit/PR, tests et résultats, état de migration/déploiement (uniquement si exécuté), éléments à vérifier et risques.


## 17 décembre 2026 — Correctif de libellés de l'aperçu (PR en préparation)
- Branche : `fix/preview-live-content-labels`, créée depuis le commit `350c1554e111f5d81f2b37044c43093595cccbed`.
- Objectif : ne plus présenter des actualités fictives comme réelles lorsque la requête publique réussit sans résultat ; clarifier le pied de page et les libellés des événements sans lieu défini.
- Fichiers : `src/pages/StandalonePreview.tsx`, `src/pages/standalone-preview.css`, documentation de continuité.
- Aucun changement Supabase, aucune écriture de données, aucun déploiement.
- Tests automatisés : à exécuter par la CI de la PR ; vérification visuelle complémentaire à faire après publication de la branche sur la prévisualisation.


## 17 décembre 2026 — Normalisation des libellés d'événements publics
- Branche : `fix/preview-event-type-labels`, basée sur le commit fusionné de la PR #32 (`ec7df2907541bf94957e3b4e368f8e217acdee38`).
- Constat : un événement réel affichait encore « A définir » et le type `event_type` n'était pas toujours exactement égal à `cse` ou `cssct`.
- Correctif : normaliser les accents et la casse, reconnaître CSE/CSSCT à partir du type et du titre, et remplacer les lieux génériques « à définir » par un libellé de réunion lisible.
- Fichier applicatif : `src/pages/StandalonePreview.tsx`.
- Vérifications : revue statique effectuée ; CI et contrôle visuel après PR à confirmer.
- Aucun accès en écriture à Supabase, aucune modification de données, de droits, de déploiement ou de configuration d'hébergement.
