# Security Policy

## Modèle de sécurité TrenchDesk

1. **Aucune clé privée wallet** : TrenchDesk ne signe et n'exécute aucune transaction réelle on-chain. Toutes les opérations simulées sont journalisées dans `data/paper_ledger.json`.
2. **Protection des endpoints API (`/api/*`)** : Définissez `DASHBOARD_API_KEY` dans `.env` dès que l'instance est exposée hors `127.0.0.1` (Nginx, Cloudflare Tunnel, VPS public).
3. **Protection du webhook (`/webhook`)** : Définissez `HELIUS_WEBHOOK_SECRET` dans `.env` et transmettez-le via le header `x-helius-webhook-secret` ou `Authorization: Bearer ...`.
4. **Assistant graphique de configuration (`/api/setup/*`)** :
   - Les secrets existants ne sont **jamais** renvoyés en clair au navigateur (aperçu masqué uniquement).
   - La sauvegarde `.env` est restreinte aux requêtes locales initiales avant configuration ou authentifiées via `DASHBOARD_API_KEY`.
   - Les URLs fournies pour les probes de connectivité sont filtrées contre les accès métadonnées cloud (`169.254.169.254`, etc.).

## Signaler une vulnérabilité

Ne publiez jamais de secret ni d'exploit actif dans une Issue publique. Ouvrez un signalement privé via **GitHub Security Advisories** sur le dépôt ou contactez directement les mainteneurs avec :
- La route / le fichier concerné ;
- Les étapes minimales de reproduction ;
- L'impact estimé.
