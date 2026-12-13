# FOCOM UES ILIAD 3

Nouvelle génération du portail FO COM UES ILIAD : une expérience numérique plus claire, plus rapide et adaptée au mobile, construite autour des usages salariés et adhérents.

## Intention

Créer une identité d’interface inspirée de la précision et de la lisibilité de Linear, avec une expression propre à FO COM : rouge FO pour les appels à l’action et les alertes, bleu-vert Iliad pour l’accompagnement et les services, fonds clairs et structure bleu nuit.

## Direction visuelle

- Navigation latérale compacte sur ordinateur, navigation mobile adaptée aux petits écrans.
- Interface éditoriale et fonctionnelle : actualités à la une, prochaines permanences, demandes suivies et accès rapides.
- Typographie sans empattement, cartes à bordures discrètes, états et statuts compréhensibles.
- Mouvement sobre, états de chargement explicites, navigation clavier et contraste lisible.
- Les contenus de démonstration sont clairement distincts des données réelles.

Palette de départ : rouge FO `#dc2626`, rouge foncé `#991b1b`, bleu-vert `#0d9488`, bleu-vert foncé `#0f766e`, fond `#f8fafc`, texte `#0f172a`, texte secondaire `#64748b`.

## Référence visuelle

Voir [`public/maquette-accueil-focom.png`](public/maquette-accueil-focom.png). Cette image est une proposition de direction et non une capture de l’application finale.

## Source fonctionnelle

Le projet de référence est [`linux92fr/focom-ues-iliad2`](https://github.com/linux92fr/focom-ues-iliad2). La nouvelle application doit reprendre les parcours, contenus et capacités utiles, tout en réévaluant leur organisation. Elle partagera à terme la même source Supabase lorsque cela sera validé, sans recopier de secrets ni modifier la base de production pendant cette phase de cadrage.

Voir [`docs/INVENTAIRE_FONCTIONNEL.md`](docs/INVENTAIRE_FONCTIONNEL.md), [`docs/IDENTITE_VISUELLE.md`](docs/IDENTITE_VISUELLE.md) et [`docs/PLAN_DE_REPRISE.md`](docs/PLAN_DE_REPRISE.md).

L’architecture cible et l’audit des données sont décrits dans [`docs/ARCHITECTURE_FONCTIONNELLE.md`](docs/ARCHITECTURE_FONCTIONNELLE.md) et [`docs/AUDIT_DONNEES_SUPABASE.md`](docs/AUDIT_DONNEES_SUPABASE.md).

## Aperçu de la nouvelle interface

La première proposition responsive est accessible sur `/nouvel-espace-preview`. Elle est isolée de l’accueil actuel et utilise uniquement des contenus fictifs, sans connexion aux données de production.

## Stack de départ proposée

Réutiliser l’écosystème éprouvé du projet source : React, TypeScript, Vite, Tailwind, composants Radix/shadcn, React Router, TanStack Query et Supabase. Actualiser les versions et la configuration en contrôlant la compatibilité au moment d’implémenter.

## Statut

Phase de cadrage et d’amorçage. Le dépôt GitHub est [`linux92fr/focomuesiliad-3`](https://github.com/linux92fr/focomuesiliad-3). Aucun déploiement n’est configuré.
