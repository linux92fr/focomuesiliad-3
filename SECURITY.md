# Politique de sécurité — FOCOM UES ILIAD 3

## Versions prises en charge

Seule la branche principale (`main`) du dépôt `linux92fr/focomuesiliad-3` est activement maintenue et bénéficie des correctifs de sécurité.

| Branche / Version | Prise en charge |
| ----------------- | --------------- |
| `main` (v3)       | :white_check_mark: |
| Autres branches   | :x: |

## Signaler une vulnérabilité

Si vous découvrez une vulnérabilité de sécurité dans cette application, son infrastructure ou ses fonctions Supabase :

1. **Ne créez pas d'issue publique** et ne publiez pas de preuve d'exploitation ou de données personnelles publiquement.
2. Utilisez le signalement privé GitHub (*Security Advisories* / *Report a vulnerability* dans l'onglet **Security** du dépôt) ou contactez l'équipe technique via `contact@focomues-iliad.fr` en précisant `[SÉCURITÉ]` dans l'objet.
3. Décrivez clairement :
   - le composant, la route, la fonction Edge ou la politique RLS concernée ;
   - les étapes de reproduction (sans exécuter de test destructif sur la production ni exfiltrer de données personnelles) ;
   - l'impact potentiel estimé.

## Traitement et délais indicatifs

- **Accusé de réception** : sous 72 heures ouvrées.
- **Évaluation initiale** : sous 7 jours ouvrés.
- **Correction et divulgation coordonnée** : priorisée selon la sévérité (Critique / Élevée / Moyenne / Faible), en tenant compte du partage de la base Supabase avec `focom-ues-iliad2`.

## Règles de confidentialité

- Ne jamais commiter ni transmettre de secrets (`SUPABASE_SERVICE_ROLE_KEY`, mots de passe SMTP, tokens API, clés privées ou secrets ONLYOFFICE).
- Les données personnelles des adhérents et salariés sont soumises au RGPD et ne doivent jamais être copiées dans les rapports d'audit ou les tickets.
