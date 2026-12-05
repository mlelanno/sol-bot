# Contributing to TrenchDesk

Merci pour votre intérêt pour **TrenchDesk** ! Le projet suit une architecture modulaire stricte et reste exclusivement dédié à l'exécution **paper-trading sur données de marché Solana réelles**.

## Prérequis

- **Node.js 22+** & **npm**
- Connaissance de TypeScript strict (`tsc --noEmit`)

## Architecture & Où modifier quoi

Consultez [docs/CODEBASE_MAP.md](docs/CODEBASE_MAP.md) et [llms.txt](llms.txt) :
- **Moteurs quant & Risk Guard** : `src/lib/engines/`
- **Flux Solana, Jupiter & PDA on-chain** : `src/lib/feeds/`
- **Persistance, qualité wallets & calibration** : `src/lib/telemetry/`
- **Routes API & Configuration** : `src/server/` et `server.ts`
- **Interface React** : `src/components/`
- **Tests unitaires (`node:test`)** : `tests/`

## Workflow de Pull Request

1. Créez une branche dédiée depuis `main` (`feat/...` ou `fix/...`).
2. Ajoutez ou mettez à jour des tests unitaires dans `tests/` pour toute logique métier ou sécurité.
3. Vérifiez localement avant de pousser :
   ```bash
   npm run lint
   npm test
   npm run build
   ```
4. Assurez-vous qu'aucun fichier secret (`.env`, `data/paper_ledger.json`, `*.session`) n'est indexé par Git.
