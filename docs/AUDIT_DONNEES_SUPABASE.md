# Audit des données Supabase

## Portée

Audit statique du code, des types et des migrations du dépôt `focomuesiliad-3`. Il décrit les données et flux présents dans le dépôt source. Il ne consulte pas la base en production : la présence d'une table dans les migrations/types ne prouve ni son état courant, ni le volume des données, ni la validité effective des règles RLS.

## Architecture constatée

- Application React/TypeScript utilisant le client Supabase dans `src/integrations/supabase/client.ts` et les types générés `src/integrations/supabase/types.ts`.
- Accès depuis 94 fichiers front environ : requêtes `.from()`, RPC, Storage et Edge Functions réparties entre composants, pages, hooks et espaces d'administration.
- 55 fichiers de migration couvrent le schéma historique et ses évolutions ; le nom de fichier atypique `supabase/migrations/ 20260503000000 create contact messages` contient un espace initial et ne suit pas le format de nommage habituel.
- 22 fonctions Edge fournissent des opérations privilégiées, notifications, envois d'emails, proxys et traitements documentaires.
- Le dépôt contient le schéma/migrations et des ressources statiques, mais pas les lignes des tables de production.

## Domaines de données

| Domaine | Objets principaux repérés | Parcours associés |
|---|---|---|
| Identité et accès | `profiles`, `user_roles`, `admin_role_permissions`, `admin_user_permissions`, `onlyoffice_*_permissions`, `passkey_credentials` | Inscription, profil, rôles, accès admin, passkeys, droits ONLYOFFICE |
| Contenus éditoriaux | `articles`, `news`, `categories`, `site_content`, `flash_banners`, `popups` | Accueil, actualités, publications, campagnes et édition admin |
| Agenda et accompagnement | `events`, `permanences`, `permanence_rdv`, `permanence_demandes`, `formation_requests` | Agenda, prise de rendez-vous, demande de formation |
| Documents | `documents`, `document_categories`, `user_documents`, `document_folders`, `pv_documents`, `document_access_codes`, `upload_diagnostics` et buckets Storage | Documents publics/privés, PV, dépôts utilisateurs, codes d’accès |
| Relations adhérents | `reclamations`, `reclamation_messages`, `reclamation_attachments`, `contact_messages`, `adhesions` | Réclamations, échanges, pièces jointes, contact, adhésion |
| Engagement et communication | `surveys`, `survey_questions`, `survey_options`, `survey_responses`, `newsletter_subscribers`, `notification_preferences`, `notifications`, journaux WhatsApp | Sondages/votes, newsletter, notifications et préférences |
| Outils spécialisés | objets NAO/élections/participation, chat (`chat_sessions`, `chat_feedback`), données Avent, formulaires XLSX, statistiques PV | Campagnes, consultations, assistant juridique, animation saisonnière, formulaires et recherche |

Les noms ci-dessus sont ceux trouvés dans le code ou les migrations ; certains peuvent provenir d’un schéma préexistant à ces migrations. Le schéma généré complet reste la référence côté TypeScript, la base distante la référence d’exécution.

## Fonctions et services à prendre en compte

- RPC principales repérées : `unsubscribe_newsletter`, `pv_document_chunk_counts`, `avent_state`, `avent_leaderboard`, `avent_my_rank`, `avent_play`, `avent_reset`, `avent_set_pseudo`, `avent_login`, `get_survey_results`.
- Edge Functions couvrent notamment création/gestion admin, adhésion/PDF, envoi newsletter et emails, contact, WhatsApp, codage/vote de sondage, documents et K-Drive, import XLSX, recherche juridique Légifrance/Judilibre, chat IA, rappels Avent et indexation de PV.
- Storage comprend des fichiers publics et des fichiers personnels/sensibles ; certaines opérations emploient des URL signées. Vérifier politiques `storage.objects`, durée des URL et contrôle serveur avant de reprendre les flux.
- Le client référence le projet Supabase `qinekdmyycyujsrcsfbe` en fallback pour l’URL. Le choix est confirmé : le nouveau site partagera ce projet avec `focom-ues-iliad2`. L’URL est publique ; la clé anon/publishable reste à configurer dans l’environnement de déploiement. Commencer par des lectures et vérifier RLS avant d’autoriser de nouveaux flux d’écriture.

## Sécurité et cohérence

1. **RLS est la vraie frontière d’autorisation.** Les contrôles d’interface/rôle ne remplacent pas les policies. Vérifier lecture publique des seules données publiées, accès propriétaire aux profils/dossiers, et permissions admin séparées pour chaque table et bucket.
2. **Données particulièrement sensibles :** profils, rôles, réclamations et pièces, rendez-vous, pièces d’adhésion, fichiers personnels, demandes de formation, informations de contact, réponses de sondages, identifiants/codes et journaux.
3. **Clés :** le client public ne doit recevoir que l’URL et la clé anon/publishable. Aucune clé `service_role`, token K-Drive, secret d’email ou clé de fournisseur ne doit apparaître dans `VITE_*`, le dépôt, les builds client ou les logs.
4. **Supabase partagé :** reprendre l’application ne copie pas les lignes, les utilisateurs Auth, buckets, secrets Edge Functions ni paramètres de production. Les migrations reprises dans Git ne doivent pas être appliquées aveuglément à la base actuelle.
5. **Écarts de contrat possibles :** `articles` et `news` coexistent ; l’UI principale lit `articles`, certains composants/dashboard lisent `news`. Cartographier leur rôle et les contenus avant de normaliser ou fusionner.
6. **Données d’affichage :** l’audit d’évolution du projet signale des indicateurs de dashboard codés en dur ; distinguer explicitement chiffres éditoriaux vérifiés, agrégats SQL et placeholders.
7. **Migration de base :** faire l’inventaire réel (`information_schema`, policies RLS, buckets, fonctions RPC/Edge et versions de migration) dans un environnement autorisé avant tout changement. Ne jamais copier/exporter des données personnelles pour la seule refonte visuelle.

## Séquence de vérification recommandée

1. Générer un instantané du schéma distant sans données personnelles et le comparer aux migrations et à `types.ts`.
2. Établir la matrice table × rôle × opération (`select`, `insert`, `update`, `delete`) pour public, adhérent, représentant, gestionnaire et administrateur ; inclure les objets Storage.
3. Faire correspondre chaque requête front, RPC et Edge Function à son usage, son propriétaire et son niveau d’exposition.
4. Réconcilier `articles`/`news`, buckets, données de représentants et indicateurs du dashboard avec l’autre site FOCOM.
5. Valider les variables d’environnement et secrets dans préproduction. Utiliser un projet/branche Supabase isolé pour les essais destructifs et les migrations.
6. Prévoir sauvegarde, procédure de retour arrière et vérifications de droits avant d’activer les écritures du nouveau site sur la base partagée.

## Critères d’organisation du nouveau site

- Centraliser les accès Supabase par domaine (contenus, documents, demandes, agenda, notifications), sans mettre de logique sensible dans les composants visuels.
- Garder les vues/publications lisibles sans session ; exiger une session pour les ressources personnelles et filtrer aussi côté serveur/RLS.
- Afficher uniquement des indicateurs issus d’une requête identifiée, avec date de fraîcheur et état d’erreur/absence de données.
- Préserver les identifiants et contrats partagés jusqu’à décision explicite de migration ; documenter les changements de schéma avant de les déployer.


## Complément — vérification distante de `public.events` (18 décembre 2026)

Une lecture seule de la définition réelle de la table `public.events` dans le projet partagé `qinekdmyycyujsrcsfbe` a confirmé :

| Colonne | Type PostgreSQL | Nullabilité / défaut observé |
|---|---|---|
| `start_date` | `timestamp with time zone` | obligatoire |
| `end_date` | `timestamp with time zone` | nullable |
| `all_day` | `boolean` | nullable, défaut `false` |
| `is_public` | `boolean` | nullable, défaut `false` |
| `event_type` | `text` | défaut `reunion` |
| `organizer_id` | `uuid` | nullable, FK vers `profiles.id` |

La table possède également `id`, `title`, `description`, `location`, `color`, `created_at` et `updated_at`. RLS est activé. Aucun enregistrement de la table n'a été lu. Cette observation corrige l'incertitude précédente sur les types : `event_date` concerne une autre table, pas `public.events`.

Convention applicative adoptée dans le correctif : un événement sans `end_date` est ponctuel ; les bornes de date des événements `all_day` sont interprétées comme des jours inclusifs dans le fuseau `Europe/Paris`.
