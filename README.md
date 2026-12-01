# TrenchDesk — Solana Autonomous Quant Fund (Paper Desk)

> **Avertissement exécution :** **données de marché réelles, exécution simulée**. Ce terminal consomme des flux Solana temps réel (GeckoTerminal, DexScreener, RugCheck, PumpPortal, RPC Helius) et simule la prise de position, le slippage AMM, les frais DEX 1 % et les tips Jito en **paper trading** uniquement. Aucune clé privée de wallet et aucune transaction on-chain signée ne sont exécutées.

---

## Architecture Réelle (TypeScript / Express / React)

Le projet repose sur un monorepo Node.js + TypeScript exécuté sur le port **`3000`** :

- **`server.ts`** : serveur Express HTTP + middleware Vite (dev) / static `dist/` (prod), WebSocket PumpPortal, boucle de scan live 24s, surveillance rapide des positions ouvertes 10s, boucle Lab Auto-IA toutes les 3 minutes + post-trade, et persistance atomique sur `data/paper_ledger.json`.
- **`src/lib/tradingEngine.ts`** : Risk Guard, hiérarchie du capital (Tier S / A / B + réserve verrouillée 50 %), Stop-Loss dynamique, paliers de sortie (TP1/TP2/Time-Stop, sans trailing stop), coût d'exécution AMM + Jito, validation de cohérence prix/MC multi-paires (`validatePositionPriceTick`), et calcul de métriques portefeuille.
- **`src/lib/liveSolanaFeed.ts`** : agrégation GeckoTerminal (`new_pools`, `trending_pools`, `ohlcv/minute`, `trades`), DexScreener (`tokens/v1/solana`), RugCheck (`>= 5` détenteurs valides requis), PumpPortal WebSocket (avec backoff exponentiel), et lecture RPC Solana (`getSignaturesForAddress` + `getTransaction`).
- **`src/lib/selfLearningEngine.ts`** : capture des trajectoires **sans lookahead** (caractéristiques figées à `t=0`), découpage chronologique **60 % Train / 40 % Out-of-Sample (OOS)**, simulation réaliste de stratégies challengers, diagnostic par tranche de Market Cap, et rapport quotidien Markdown.
- **`src/lib/llmJudge.ts`** : client OpenAI-compatible pour FreeLLMAPI (`http://127.0.0.1:3001/v1`), normalisation JSON stricte et tracker de **backoff progressif (`6m -> 12m -> 24m -> 60m`)** en cas de HTTP 429 ou d'indisponibilité, sans jamais bloquer le moteur quantitatif local.
- **`src/lib/ledgerPersistence.ts`** : chargement/sauvegarde atomique de `data/paper_ledger.json`, incluant la persistance des mints évalués (TTL 1h).
- **`src/App.tsx` & `src/components/*`** : interface React 19 + Tailwind CSS v4 (Orbit 5-Agents, Trenches `<10m`, Positions & Paliers, Copytrade & Solscan, J7Tracker & AI, Lab Auto-IA Train/OOS, Config & Backoff FreeLLMAPI).

---

## Installation & Démarrage

### Prérequis

- **Node.js 22+** et **npm**

### 1. Installer les dépendances

```bash
npm install
```

### 2. Configurer les variables d'environnement

Copier `.env.example` vers `.env` et renseigner uniquement les services souhaités (ne jamais commiter `.env`) :

```ini
HELIUS_API_KEY=
HELIUS_RPC_URL=
PUMPPORTAL_API_KEY=
SOL_PRICE_USD=185
FREELLMAPI_URL=http://127.0.0.1:3001/v1
FREELLMAPI_API_KEY=
FREELLMAPI_MODEL=auto
OLLAMA_URL=http://localhost:11434/api/generate
OLLAMA_MODEL=qwen3.5:9b
GEMINI_API_KEY=
XAI_API_KEY=
```

### 3. Lancer en développement

```bash
npm run dev
```

Le terminal est accessible sur `http://localhost:3000`.

### 4. Compiler & lancer en production (ex: Ubuntu + PM2)

```bash
npm run build
NODE_ENV=production ./node_modules/.bin/tsx server.ts
```

> **Note runtime :** `server.ts` utilise des imports TypeScript ESM sans extension ; exécutez-le via `tsx` (`npm run dev` ou `./node_modules/.bin/tsx server.ts`).

---

## Endpoints API (`server.ts`)

| Méthode | Route | Rôle |
|---|---|---|
| `GET` | `/health` | Statut serveur, positions, PumpPortal, FreeLLMAPI, Ollama et persistance disque |
| `GET` | `/api/state` | État complet du dashboard, métriques, positions, trades, tokens live et état FreeLLMAPI/Lab |
| `POST` | `/api/config` | Mise à jour des règles de risque et du Kill Switch (`botPaused`) |
| `POST` | `/api/trenches/scan` | Rafraîchissement forcé du flux GeckoTerminal + DexScreener + RugCheck |
| `POST` | `/api/trenches/:mint/buy` | Ouverture d'un paper trade filtré par `evaluateRiskGuard` |
| `GET` | `/api/candles/:mint` | Bougies 1m GeckoTerminal + marqueurs d'exécution paper |
| `POST` | `/api/positions/sync-prices` | Synchronisation des prix DexScreener sur la pool d'entrée et évaluation des sorties |
| `POST` | `/api/positions/:mint/sell` | Vente manuelle partielle ou totale (données de marché réelles, exécution simulée) |
| `GET` | `/api/wallet/:address` | Analyse copytrade on-chain RPC + index local (`TIER_1_COPIABLE` / `WATCHLIST` / `FARMER`) |
| `POST` | `/api/wallets/import` | Import JSON/CSV/TXT de wallets Solana (filtrage EVM `0x...`) |
| `POST` | `/api/wallets/tier1` | Ajout / retrait de wallets Tier 1 |
| `POST` | `/api/j7tracker` | Gestion de la watchlist X ↔ Solana |
| `POST` | `/api/squad/autopilot` | Activation / pause de la boucle autonome 24s |
| `POST` | `/api/squad/run-cycle` | Exécution d'un cycle d'évaluation 5 agents sur un token live |
| `POST` | `/api/judge/evaluate` | Évaluation narrative IA (FreeLLMAPI → Ollama → Gemini) |
| `POST` | `/api/learning/train` | Cycle manuel/auto du Lab Auto-IA (Split 60 % Train / 40 % OOS + backoff FreeLLMAPI) |
| `POST` | `/api/learning/apply` | Application manuelle d'une stratégie challengée |
| `POST` | `/api/learning/auto-evolve` | Activation / pause de la promotion automatique OOS (`>= 30` trades OOS requis) |
| `GET` | `/api/learning/report` | Génération du rapport Markdown de session |
| `POST` | `/api/freellm/test` | Probe directe `/v1/models` et mise à jour du statut backoff |
| `POST` | `/api/ollama/test` | Test de connectivité Ollama LAN |
| `POST` | `/api/ledger/reset` | Réinitialisation de la session paper sur disque |
| `POST` | `/webhook` | Réception des webhooks Helius |

---

## Tests & Vérifications

```bash
npm run lint
npm run build
npx tsx --test src/lib/*.test.ts
```

---

## Sécurité & Clause de Simulation

- **données de marché réelles, exécution simulée** : toutes les décisions, tailles, frais, sorties TP/SL et courbes d'équité concernent exclusivement le portefeuille simulé (`data/paper_ledger.json`).
- Aucun secret ou fichier de session (`.env`, `*.session`) ne doit être présent dans le dépôt ou servi dans `public/` / `dist/`.
