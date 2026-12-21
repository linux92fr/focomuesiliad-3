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

Le projet de référence est [`linux92fr/focom-ues-iliad2`](https://github.com/linux92fr/focom-ues-iliad2). La nouvelle application reprend ses parcours, contenus et capacités utiles, tout en réévaluant leur organisation. Elle utilisera le même projet Supabase (`qinekdmyycyujsrcsfbe`) afin que les deux sites accèdent aux mêmes données.

Pour configurer l’application, définir explicitement `VITE_SUPABASE_URL` et `VITE_SUPABASE_PUBLISHABLE_KEY` (ou, pendant la transition, `VITE_SUPABASE_ANON_KEY`) avec les valeurs du même projet. Définir aussi `VITE_SUPABASE_EXPECTED_PROJECT_REF` pour vérifier que l’URL cible correspond au projet attendu (par exemple `qinekdmyycyujsrcsfbe` en production, ou la référence du projet de test dans une preview isolée). En l’absence d’URL ou de clé valide, l’application utilise un stub hors ligne et ne se rabat jamais sur le projet de production. Ne jamais utiliser ni publier la clé `service_role`. Le branchement de l’interface commence en lecture seule ; vérifier les policies RLS avant d’activer de nouvelles écritures. Les migrations ne doivent pas être appliquées aveuglément à la base partagée.

Voir [`docs/INVENTAIRE_FONCTIONNEL.md`](docs/INVENTAIRE_FONCTIONNEL.md), [`docs/IDENTITE_VISUELLE.md`](docs/IDENTITE_VISUELLE.md) et [`docs/PLAN_DE_REPRISE.md`](docs/PLAN_DE_REPRISE.md).

L’architecture cible et l’audit des données sont décrits dans [`docs/ARCHITECTURE_FONCTIONNELLE.md`](docs/ARCHITECTURE_FONCTIONNELLE.md) et [`docs/AUDIT_DONNEES_SUPABASE.md`](docs/AUDIT_DONNEES_SUPABASE.md).

## Aperçu de la nouvelle interface

La première proposition responsive est accessible sur `/nouvel-espace-preview`. Elle est isolée de l’accueil actuel et utilise uniquement des contenus fictifs, sans connexion aux données de production.

## Stack de départ proposée

Réutiliser l’écosystème éprouvé du projet source : React, TypeScript, Vite, Tailwind, composants Radix/shadcn, React Router, TanStack Query et Supabase. Actualiser les versions et la configuration en contrôlant la compatibilité au moment d’implémenter.

## Statut

Phase de cadrage et d’amorçage. Le dépôt GitHub est [`linux92fr/focomuesiliad-3`](https://github.com/linux92fr/focomuesiliad-3). Aucun déploiement n’est configuré.
