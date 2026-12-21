# Audit de préparation à la cryptographie post-quantique (PQC)

**Date :** 21 décembre 2026  
**Périmètre :** audit documentaire et statique, sans changement applicatif, base de données ou configuration de production.  
**Branche de travail :** `security/post-quantum-readiness-audit`  
**Commit de base :** `a2f456060716725a2966067bc6c07ecf6d88baa5` (`main`).

## 1. Synthèse

FOCOM3 bénéficie potentiellement de l'échange de clés hybride post-quantique sur les appels HTTPS vers les API Supabase lorsque le navigateur ou runtime client le propose. Cela ne signifie pas que l'ensemble de la chaîne est post-quantique : les connexions PostgreSQL directes/poolers, les signatures des JWT, les certificats TLS et les services tiers doivent être évalués séparément.

Aucune bibliothèque PQC applicative ne doit être ajoutée à ce stade. Supabase indique que ses API projet (Data API, Auth, Storage, Edge Functions, Realtime) négocient X25519MLKEM768 sur TLS 1.3 avec les clients compatibles; les clients non compatibles retombent sur un échange classique. Supabase évalue encore la couverture hybride de PostgreSQL direct et des poolers. ES256 reste le défaut de signature des tokens des nouveaux projets, et ML-DSA est encore en évaluation côté Auth.

## 2. État observé dans le dépôt

Inspection du dépôt sur `main` au commit indiqué :

- Application React/Vite, runtime Node déclaré `>=22 <23`.
- `@supabase/supabase-js` déclaré en `^2.120.1`.
- Aucune dépendance explicitement dédiée à ML-KEM, ML-DSA ou SLH-DSA repérée dans `package.json`.
- Le script de développement dans `package.json` lance Vite avec `--host 0.0.0.0`. Ce point relève de l'exposition du serveur de développement et doit être corrigé/contrôlé dans le chantier sécurité Vite distinct; il ne constitue pas un réglage PQC.
- L'analyse précédente du chatbot juridique a identifié un stockage de messages de conversation dans Supabase et des appels API directs depuis le navigateur. Cette architecture doit être réexaminée sur le HEAD courant avant toute conception de chiffrement applicatif.

## 3. Couche transport

### 3.1 API HTTP Supabase

Selon la publication Supabase du 4 décembre 2026, les API projet acceptent TLS 1.2/1.3 et les clients compatibles négocient par défaut l'échange hybride TLS 1.3 `X25519MLKEM768`. Les navigateurs, runtimes et bibliothèques clientes doivent rester à jour. Le projet utilise `supabase-js` 2.120.1 et un runtime Node 22 déclaré, mais les versions exactes des navigateurs des utilisateurs ne sont pas contrôlées par le dépôt.

**Conclusion : compatibilité plausible, négociation effective non vérifiée pour les clients FOCOM3.** Un test depuis un poste avec DNS/réseau fonctionnels est nécessaire sur les hôtes réellement utilisés, notamment le domaine de production et le sous-domaine Supabase du projet. Le test OpenSSL précédent n'a pas atteint le serveur car la résolution DNS échouait dans l'environnement de test; il ne prouve ni succès ni échec de négociation.

### 3.2 Hébergement Kinsta / Cloudflare

La documentation Kinsta consultée confirme TLS 1.3 et l'intégration CDN Cloudflare, mais ne prouve pas à elle seule que le domaine FOCOM3 négocie `X25519MLKEM768`. Le domaine doit être testé depuis un client TLS récent. Il faut relever le protocole, le groupe d'échange et le certificat séparément : un échange de clés hybride ne rend pas automatiquement l'authentification par certificat post-quantique.

### 3.3 PostgreSQL et poolers

Ne pas présumer que les connexions SQL directes ou via pooler sont post-quantiques. Supabase indique que TLS est disponible mais que la négociation hybride de ces chemins est encore à l'étude. Inventorier les clients SQL, vérifier TLS et le mode de validation de certificat. Tester `sslmode=verify-full` avec le certificat CA Supabase avant toute activation de l'enforcement SSL. Aucun changement de configuration n'a été appliqué.

## 4. Authentification et signatures

- Distinguer confidentialité du transport et authenticité des JWT.
- Supabase indique ES256 comme algorithme par défaut pour les nouveaux projets; l'évolution vers ES384/ES512 et ML-DSA est évaluée.
- Inventorier les vérificateurs JWT personnalisés et s'assurer qu'ils découvrent les clés publiques via le JWKS du projet (`/auth/v1/.well-known/jwks.json`) plutôt que par clé copiée en dur.
- Vérifier les algorithmes acceptés explicitement dans chaque vérificateur et tester une rotation de clés en staging avant toute évolution.
- Ne pas effectuer de rotation précipitée et ne pas basculer vers HS256 pour une prétendue résistance quantique.

## 5. Données au repos et chatbot juridique

Le chiffrement symétrique AES-256 au repos documenté par Supabase n'exige pas de remplacement par ML-KEM. ML-KEM sert à établir des clés; ML-DSA/SLH-DSA concernent les signatures. Les données stockées et les clés de chiffrement applicatif nécessitent une politique de gestion/rotation séparée.

Pour le chatbot, un chiffrement navigateur-avant-stockage peut protéger les conversations persistées contre une lecture directe de la base, sous réserve d'une gestion robuste des clés. Toutefois, si le contenu est envoyé à une Edge Function ou à un modèle d'IA pour produire une réponse, le serveur de traitement doit recevoir le texte en clair à ce moment-là. Un chiffrement de bout en bout dans lequel le serveur ne peut jamais déchiffrer est incompatible avec un traitement IA serveur classique. Il faut donc choisir explicitement entre :
1. chiffrement transport + chiffrement au repos géré par le fournisseur;
2. chiffrement applicatif des conversations stockées, avec déchiffrement contrôlé pour le traitement IA;
3. véritable E2EE, qui implique de renoncer au traitement serveur du contenu en clair ou de changer radicalement l'architecture.

Les capability tokens envisagés pour contrôler l'accès aux sessions chatbot sont des mécanismes d'autorisation, pas du chiffrement et pas une mesure PQC.

## 6. Référentiel cryptographique

- **ML-KEM (FIPS 203)** : établissement de clés post-quantique.
- **ML-DSA (FIPS 204)** et **SLH-DSA (FIPS 205)** : signatures post-quantiques.
- **AES-256-GCM** : chiffrement symétrique authentifié pour les données applicatives, avec gestion rigoureuse des clés et des nonces.

Ne pas implémenter ces primitives directement sans besoin précis, bibliothèque maintenue, compatibilité vérifiée, stratégie de migration et analyse des tailles/performance. Pour le transport, privilégier les capacités hybrides standardisées des navigateurs, runtimes, CDN et fournisseurs.

## 7. Actions recommandées (ordre proposé)

1. Depuis un environnement avec accès DNS/réseau, tester TLS 1.3 et `X25519MLKEM768` sur `focomues-iliad.fr`, les hôtes Supabase du projet et les endpoints effectivement utilisés; archiver les résultats horodatés.
2. Confirmer avec Kinsta/Cloudflare le comportement du domaine FOCOM3, sans déduire PQC de la seule présence de TLS 1.3.
3. Inventorier les connexions PostgreSQL directes/poolers, leurs pilotes et les options TLS; tester `verify-full` en environnement de test.
4. Auditer la configuration Auth du projet Supabase principal en lecture seule : algorithme de signature, JWKS public, durée/rotation des clés et éventuels vérificateurs personnalisés. Ne jamais copier de secrets dans le rapport.
5. Mettre à jour et maintenir les navigateurs, Node et `supabase-js`; vérifier la version réellement déployée et le lockfile.
6. Revoir l'architecture de stockage du chatbot et décider du niveau de confidentialité souhaité avant toute implémentation.
7. Réévaluer périodiquement les annonces Supabase concernant PostgreSQL/poolers et la signature ML-DSA.

## 8. Limites et statut des vérifications

- Audit du code : inspection statique limitée aux fichiers et commit explicitement mentionnés; pas d'exécution de l'application.
- TLS FOCOM3 : non vérifié, l'essai précédent a échoué avant connexion en raison d'une résolution DNS indisponible.
- Kinsta : TLS 1.3 documenté, échange hybride du domaine FOCOM3 non démontré.
- Supabase API : comportement fournisseur documenté; négociation effective du projet et de chaque client FOCOM3 non démontrée.
- PostgreSQL/poolers : pas de preuve de négociation hybride.
- Paramètres Auth du projet Supabase : non inspectés dans cette étape; aucune clé ni secret n'est inclus.
- Aucun changement de code applicatif, migration, configuration Supabase/Kinsta ou déploiement n'a été effectué.

## 9. Sources

- Supabase, *Post-quantum cryptography and your Supabase project: what to do, and what not to do*, 4 décembre 2026 : https://supabase.com/blog/post-quantum-cryptography-and-your-supabase-project
- Supabase changelog, dépréciation de certaines suites TLS 1.2 CBC sur les API HTTP, 12 octobre 2026 : https://supabase.com/changelog/cbc-tls-ciphers-deprecated
- NIST, FIPS 203 (ML-KEM) : https://csrc.nist.gov/pubs/fips/203/final
- NIST, FIPS 204 (ML-DSA) : https://csrc.nist.gov/pubs/fips/204/final
- NIST, FIPS 205 (SLH-DSA) : https://csrc.nist.gov/pubs/fips/205/final
- Kinsta, documentation SSL : https://kinsta.com/docs/wordpress-hosting/ssl/
- Cloudflare, documentation post-quantum : https://developers.cloudflare.com/ssl/post-quantum-cryptography/

---
**Décision :** rapport préparatoire uniquement. Aucune modification de production ni mise en œuvre cryptographique autorisée par ce document.
