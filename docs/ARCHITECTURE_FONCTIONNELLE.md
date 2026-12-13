# Architecture fonctionnelle

## Objectif

Organiser les 79 routes déclarées dans src/App.tsx en trois espaces compréhensibles : découverte publique, services personnels et console de gestion. Cette proposition conserve les routes de compatibilité existantes ; elle ne prétend pas que chaque écran est aujourd’hui accessible ou protégé correctement.

## Sitemap cible

### Public — découvrir et comprendre

- **Accueil** — /
- **Actualités** — /actualites, /actualites/:slug
- **Publications et ressources** — /publications, /publications/:slug, /documents-utiles
- **Le syndicat** — /le-syndicat, /bilan-mandat
- **Négociations et résultats** — /nao2026, /nao2026/formulaire, /elections, /elections/premier-tour, /accords/gepp
- **Vos droits** — /vos-droits, /faq, /assistant-juridique, /legifrance, /judilibre
- **Outils salariés** — /simulateur-mobilite, /simulateur-prime-variable
- **Vie collective** — /agenda, /permanences, /sondages, /newsletter
- **Nous rejoindre / soutenir** — /adhesion, /don, /don-merci
- **Contact et informations légales** — /contact, /mentions-legales, /rgpd, /suppression-donnees
- **Désinscription** — /newsletter/unsubscribe

La navigation principale devrait privilégier Actualités, Vos droits, Documents, Agenda et Adhérer. Les pages de campagne datées restent accessibles depuis une rubrique « Négociations et élections » et depuis leurs articles associés ; elles ne doivent pas encombrer en permanence la barre principale.

### Espace salarié / adhérent — faire et suivre

- **Vue d’ensemble personnelle** — à créer comme destination après authentification, ou comme évolution de /profil
- **Mes demandes** — /mes-reclamations
- **Mes rendez-vous** — /permanences (parcours de prise de rendez-vous)
- **Mes documents** — /mes-documents, /espace-documents
- **Sondages et participation** — /sondages, /sondage-cse
- **Mes notifications** — /notifications
- **Mon profil et mes préférences** — /profil, /parametres
- **Connexion et récupération** — /auth (redirige actuellement vers /), /reset-password
- **Déclarer un événement professionnel** — /declarer-ep
- **Formation** — portail spécifique au domaine formation.focomues-iliad.fr ou mode ?formation-preview=1
- **Modules ponctuels** — /avent, redirection historique /event
- **Espace Smart** — /smart

Les liens destinés aux membres doivent être visibles avec une connexion, mais les droits doivent être appliqués par les pages et par Supabase/RLS ; masquer un lien dans la navigation ne constitue pas un contrôle d’accès.

### Administration — piloter le portail

Le préfixe d’administration est configurable dans src/lib/adminPath.ts avec VITE_ADMIN_PREFIX. Sa valeur par défaut est admin. Dans le sitemap ci-dessous, [préfixe-admin] désigne cette valeur.

- **Connexion et tableau de bord** — /[préfixe-admin]/login, /[préfixe-admin]
- **Publications** — /[préfixe-admin]/actualites, routes de création et édition /[préfixe-admin]/actualites/nouveau, /[préfixe-admin]/actualites/:id/editer
- **Documents et PV** — /[préfixe-admin]/documents, /[préfixe-admin]/pv, /[préfixe-admin]/codes-acces
- **Relation salariés** — /[préfixe-admin]/adherents, /[préfixe-admin]/messages, /[préfixe-admin]/reclamations
- **Permanences et agenda** — /[préfixe-admin]/permanences, /[préfixe-admin]/permanences-demandes, /[préfixe-admin]/agenda
- **Sondages et newsletter** — /[préfixe-admin]/sondages, /[préfixe-admin]/newsletter
- **Contenus du site** — /[préfixe-admin]/home-edit, /[préfixe-admin]/droits, /[préfixe-admin]/faq, /[préfixe-admin]/bilan, /[préfixe-admin]/campagnes
- **Accès et comptes** — /[préfixe-admin]/autorisations, /[préfixe-admin]/utilisateurs-smart, /[préfixe-admin]/parametres
- **Outils IA** — /[préfixe-admin]/ai, /[préfixe-admin]/assistant-ia
- **Modules saisonniers / NAO** — /[préfixe-admin]/avent, /[préfixe-admin]/nao2026, /[préfixe-admin]/participation

L’interface d’administration doit regrouper les modules par tâches (Publier, Répondre, Organiser, Administrer) et afficher les entrées selon les rôles, avec contrôles d’accès serveur conservés.

## Parcours à privilégier

1. **Je cherche une information** : recherche globale → résultats groupés par actualités, documents, droits et PV → filtres simples → page source avec date et catégorie.
2. **J’ai une question ou un problème** : Vos droits / FAQ → assistant ou contact → création d’une demande si nécessaire → suivi de statut et échanges depuis Mes demandes.
3. **Je veux adhérer** : explication des bénéfices → bulletin/préremplissage → confirmation claire → accès guidé à l’espace membre.
4. **Je veux un rendez-vous** : permanence → motif et créneaux disponibles → confirmation → rappel/annulation et rendez-vous à venir dans l’espace membre.
5. **Je publie ou traite un dossier (admin)** : accueil admin avec éléments à traiter → module concerné → statut explicite → journal d’action et notification si applicable.

## Routes et composants sources utiles

- src/App.tsx déclare les routes et les deux zones de mise en page.
- src/components/PublicLayout.tsx enveloppe de nombreuses routes, mais ne garantit pas en soi qu’elles soient publiques.
- src/components/Sidebar.tsx et src/components/PageHeader.tsx portent des listes de navigation distinctes ; le header ajoute recherche rapide et menu mobile.
- src/components/admin/AdminLayout.tsx contient le menu de gestion, les liens sensibles aux rôles et les messages non lus.
- src/lib/adminPath.ts compose le préfixe de gestion.
- src/pages/admin/ contient les écrans de console ; src/components/admin/ contient certains modules de gestion.

## Redondances et points de friction observés

- Navigation répétée entre Sidebar.tsx, PageHeader.tsx et TopBar.tsx : risque de divergence des libellés, routes et règles de visibilité. Centraliser les items dans une configuration typée partagée.
- Recherche de PageHeader.tsx limitée à une liste codée en dur de destinations, sans interrogation des articles/documents ; la recherche de PV est une page séparée aux routes /recherche et /recherche-pv. Prévoir une recherche unifiée et garder éventuellement un filtre PV.
- /profil, /mes-documents, /espace-documents, /mes-reclamations et /notifications sont des routes d’espace personnel sous le layout public ; clarifier les états connecté/non connecté et les renvois vers connexion.
- /nao2026 et /participation apparaissent aussi comme écrans d’administration sous le préfixe admin alors que leurs routes sans préfixe sont publiques : distinguer clairement consultation et édition.
- /permanences est un parcours mixte (consultation publique, réservation personnelle) ; séparer visuellement les actions tout en gardant une source de données commune.
- /sondages et /sondage-cse suggèrent deux parcours de participation qui méritent des libellés et objectifs distincts.
- TopBar.tsx fournit une autre barre d’actions ; décider d’un seul shell public pour éviter trois sources de navigation.
- Le portail de formation dépend d’un hostname/paramètre spécifique : documenter ce déploiement et tester les liens depuis le site principal.
- Les pages de campagnes 2026 doivent être archivées ou remplacées par une page de bilan après leur période active, plutôt que rester des entrées principales.

## Responsive et accessibilité : règles de structure

- Ordinateur : sidebar compacte et persistante, recherche accessible partout, contenu à largeur limitée pour lecture.
- Mobile : barre basse avec 4 à 5 destinations fréquentes (Accueil, Actualités, Demandes, Documents, Profil) ; actions secondaires dans un menu « Plus ». Conserver un lien visible vers Adhérer/Contact selon contexte.
- Ne pas recopier toute la sidebar dans le menu mobile ; utiliser une source de navigation commune et adapter sa présentation.
- La recherche s’ouvre en plein écran sur petit viewport, conserve le focus et peut être fermée au clavier.
- Ajouter titre de page, fil d’Ariane sur les sous-pages, états vides/actions, focus visible et zones tactiles confortables.
- Les badges de statut comportent un libellé, pas seulement une couleur ; respecter la préférence de réduction des animations.
- Les pages et données restent accessibles par permissions validées indépendamment de la présence des liens.

## Séquencement conseillé

1. Valider les publics, les rôles et les modules effectivement maintenus.
2. Définir les routes canoniques et les redirections des anciennes URLs.
3. Centraliser la configuration de navigation et poser les trois shells visuels.
4. Construire la recherche unifiée en lecture seule et les parcours prioritaires.
5. Reprendre les modules et actions d’écriture après vérification des permissions Supabase.
6. Archiver les campagnes datées et retirer les liens historiques seulement après contrôle des usages.
