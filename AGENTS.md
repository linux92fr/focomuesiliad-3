# Consignes pour les assistants IA — FOCOM UES ILIAD 3

Avant toute intervention, lire docs/README_CONTINUITE.md, docs/CONTEXTE_PROJET.md, docs/CONFIGURATION_SECURITE.md et docs/PROCHAINES_ETAPES.md.

1. Vérifier que le dépôt actif est linux92fr/focomuesiliad-3. Ne pas le confondre avec linux92fr/focom-ues-iliad2, qui est le projet source/référence.
2. Ne pas modifier le dépôt source sans demande explicite.
3. Vérifier branche, dernier commit, changements locaux, PR ouvertes et fichiers concernés avant chaque intervention.
4. Le README indique qu'aucun déploiement v3 n'est configuré. Ne jamais supposer le contraire sans vérification.
5. Le projet partage le projet Supabase qinekdmyycyujsrcsfbe avec le site source. Toute modification du schéma, des données ou des droits peut affecter les deux applications.
6. Commencer les nouveaux parcours par des lectures non destructives. Ne jamais appliquer aveuglément une migration provenant du projet source.
7. Ne jamais enregistrer ou afficher de secrets : service_role, mots de passe, tokens, clés privées, SMTP, secrets Cloudflare/ONLYOFFICE.
8. Respecter RLS, les vérifications de rôle côté serveur, les contrôles Storage et les validations des Edge Functions.
9. Ne pas traiter les données fictives de maquette comme des données de production.
10. Préserver l'identité visuelle FO COM : rouge FO pour mobilisation/CTA majeurs, bleu-vert pour accompagnement et services, interface responsive.
11. Ne pas activer les écritures sur la base partagée, ni toucher DNS, secrets, hébergement, Cloudflare ou services externes sans demande explicite.
12. Avant une modification, identifier fichiers, impacts, dépendances et tests. Après validation, mettre à jour les documents de continuité.
13. Distinguer les faits confirmés par le dépôt, les informations rapportées par l'utilisateur et les éléments à vérifier.

## Commandes
- Node >=22 <23 (.nvmrc = 22).
- npm run build
- npm run lint
- npm run dev
- npm run preview

Respecter le gestionnaire de paquets et le lockfile réellement employés. Ne pas régénérer un lockfile avec un gestionnaire différent. Ne pas fusionner automatiquement les PR Dependabot.
