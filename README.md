<div align="center">

<img src="docs/images/hero-banner.jpg" alt="TrenchDesk — Solana Autonomous Quant Fund" width="100%" />

# TrenchDesk — Solana Autonomous Quant Fund

**Terminal quantitatif autonome pour les micro-caps Pump.fun & PumpSwap sur Solana**  
*Arène expérimentale multi-moteurs & stratégies · Validation Jupiter Round-Trip · Décodage Bonding Curve on-chain · Copy-trading sub-seconde & Mirror Sell · Auto-apprentissage Walk-Forward 60/40 OOS*

[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](tsconfig.json)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](package.json)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](src/App.tsx)
[![Tests](https://img.shields.io/badge/Tests_Unitaires-93_Pass%C3%A9s-10B981?style=for-the-badge)](src/lib)
[![Mode](https://img.shields.io/badge/Ex%C3%A9cution-Paper_Trading_R%C3%A9aliste-F59E0B?style=for-the-badge)](#clause-de-simulation--s%C3%A9curit%C3%A9)

</div>

---

> [!WARNING]
> **Données de marché réelles, exécution simulée.**  
> TrenchDesk consomme des flux Solana en temps réel (**PumpPortal WebSocket**, **RPC Solana / Helius**, **Jupiter Quote API**, **DexScreener**, **GeckoTerminal**, **RugCheck**) et simule les entrées/sorties avec friction réaliste (**impact prix AMM Jupiter / liquidité, frais DEX 1 %, tips Jito, latence et calibration post-trade à +10 s**) dans un ledger paper (`data/paper_ledger.json`). **Aucune clé privée de wallet n'est stockée ni utilisée pour signer on-chain.**

---

## Sommaire

1. [Vue d'ensemble & Captures de l'interface](#vue-densemble--captures-de-linterface)
2. [Phase d'Expérimentation & Pages de Tests](#phase-dexp%C3%A9rimentation--pages-de-tests)
3. [Architecture & Pipeline Temps Réel](#architecture--pipeline-temps-r%C3%A9el)
4. [Moteur d'Exécution Réaliste, Anti-Honeypot & Capture des Runners](#moteur-dex%C3%A9cution-r%C3%A9aliste-anti-honeypot--capture-des-runners)
5. [Copy-Trading Événementiel, Qualité KOL & Mirror Sell](#copy-trading-%C3%A9v%C3%A9nementiel-qualit%C3%A9-kol--mirror-sell)
6. [Lab Auto-IA : Backtest Chronologique 60/40 OOS](#lab-auto-ia--backtest-chronologique-6040-oos)
7. [Cartographie Complète des Modules](#cartographie-compl%C3%A8te-des-modules)
8. [Installation, Configuration (`.env`) & Déploiement](#installation-configuration-env--d%C3%A9ploiement)
9. [Référence Complète de l'API REST & Webhook](#r%C3%A9f%C3%A9rence-compl%C3%A8te-de-lapi-rest--webhook)
10. [Sécurité, Tests (`93/93`) & Limites Actuelles](#s%C3%A9curit%C3%A9-tests-9393--limites-actuelles)

---

## Vue d'ensemble & Captures de l'interface

TrenchDesk réunit dans un cockpit unique le suivi de **1 897+ wallets KOL Solana**, le filtrage multi-sources des lancements Pump.fun / PumpSwap (`New`, `Soon`, `Migrated`), une arène de compétition à **portefeuilles isolés** (`2.00 SOL` chacun par défaut) pour tester moteurs et stratégies en parallèle, et un laboratoire d'auto-évolution quantitative.

### Arène 4 Bots — Classement Live, Équité & Tape KOL

<p align="center">
  <img src="docs/images/ui-arena-dark.png" alt="TrenchDesk Arène 4 Bots (Dark Mode)" width="100%" />
</p>

<details>
<summary>Voir la galerie complète des autres vues du terminal (Agent Orbit, Trenches &lt;10m, Lab Auto-IA, Agents &amp; Risk Guard, Mode Clair)</summary>

<br />

| Agent Orbit (5 Agents & Capital Hierarchy) | Scanner Trenches `<10m` (New · Soon · Migrated) |
|---|---|
| <img src="docs/images/ui-agent-orbit.png" alt="Agent Orbit" width="100%" /> | <img src="docs/images/ui-trenches.png" alt="Trenches Live" width="100%" /> |

| Lab Auto-IA (Split 60% Train / 40% OOS) | Agents & Risk Guard (Filtres Terminal & Backoff LLM) |
|---|---|
| <img src="docs/images/ui-learning-lab.png" alt="Lab Auto-IA" width="100%" /> | <img src="docs/images/ui-agents-config.png" alt="Agents et Risk Guard" width="100%" /> |

| Arène 4 Bots (Thème Clair) |
|---|
| <img src="docs/images/ui-arena-light.png" alt="Arène Thème Clair" width="100%" /> |

</details>

---

## Phase d'Expérimentation & Pages de Tests

> [!NOTE]
> **Projet en phase active de R&D :** aucune stratégie ni moteur définitif n'est encore retenu. TrenchDesk sert actuellement d'arène de test en paper-trading réaliste pour comparer plusieurs architectures et fenêtres de marché avant de sélectionner la meilleure combinaison.

Pour garder ce `README` principal stable, chaque campagne de test dispose de sa propre fiche dédiée :

| Campagne | Statut | Scope | Page dédiée |
|---|---|---|---|
| **Test #1 — Arène 4 Moteurs** | Terminé (`49h 13m`) | Comparaison initiale des 4 moteurs (`Baseline`, `IA+Post-Mortem`, `Veto IA`, `IA Libre`) sur profil commun + bilan des correctifs | [**Lire le bilan 4 Bots →**](docs/EXPERIMENT_4_BOTS.md) |
| **Test #2 — Matrice 4×4 (`16` Bots)** | **En cours (`24h`)** | Croisement des **4 moteurs** × **4 stratégies** (`Migrated`, `Soon`, `Early Sniper <2.5m`, `Conviction Runner`) sur `16 × 2.00 SOL` | [**Voir le protocole 16 Bots (4×4) →**](docs/EXPERIMENT_16_BOTS_4X4.md) |

En résumé, les 4 familles de moteurs comparées reposent toujours sur le même tronc commun :
- **Bot 1 (`baseline`)** : 100 % déterministe sur les filtres Terminal et la hiérarchie de capital (`Tier S/A/B`).
- **Bot 2 (`ai_postmortem`)** : décideur `FreeLLMAPI` enrichi par ses propres leçons post-mortem sanitizées.
- **Bot 3 (`ai_terminal_veto`)** : A/B test pur ajoutant un veto et un sizing IA au-dessus des règles exactes de Bot 1.
- **Bot 4 (`ai_pump_free`)** : exploration Pump.fun / PumpSwap hors verrou de stage strict, tout en conservant RugCheck, Anti-Sybil et Jupiter.

*(Si `FreeLLMAPI` atteint un quota ou un `429`, `freeLlmTracker` active un backoff progressif et met équitablement les achats IA en pause sans bascule silencieuse vers du déterministe.)*

---

## Architecture & Pipeline Temps Réel

```mermaid
flowchart LR
    subgraph Feeds["Flux Solana Temps Réel"]
        PP["PumpPortal WS\n(NewToken / AccountTrade / TokenTrade)"]
        HEL["Helius Webhook\n(/webhook BUY & SELL)"]
        GT["GeckoTerminal + DexScreener\n(Scan 24s / Bougies 1m)"]
        RC["RugCheck API\n(Holders / Bundlers / LP)"]
    end

    subgraph Guard["Pré-Exécution & Anti-Honeypot"]
        FAST["fastCopyTrade.ts\nLatency <=12s · Anti-Chase <=+25%\nWallet WR 20t >= 40%"]
        JUP["jupiterQuote.ts\nRound-Trip SOL->Tok->SOL\nVeto Honeypot & Impact Réel"]
        SYB["Audit On-Chain / Sybil\nExclusion Meteora DYN2\nRatio Liq/MC <= 115%"]
    end

    subgraph Arena["Arène Parallèle (Portefeuilles Isolés 2.00 SOL)"]
        B1["Bot 1 · Baseline\nDéterministe + ML Brackets"]
        B2["Bot 2 · IA + Post-Mortem\nLeçons réflexives"]
        B3["Bot 3 · Terminal + Veto IA\nJuge LLM + Sizing"]
        B4["Bot 4 · IA Libre Pump\nHors fenêtre stricte"]
    end

    subgraph Monitor["Surveillance 2s & Sorties"]
        PRC["Prix Prioritaires (2s)\n1. PumpPortal TokenTrade (<2.5s)\n2. PDA BondingCurve RPC (206B)\n3. DexScreener fallback"]
        EXIT["Sorties & Protections\nTP1 · Breakeven · Profit Lock 0.72\nRunners jusqu'à 20x · Mirror KOL Sell"]
        CAL["Calibration Slippage (+10s)\nslippage_calibration.json"]
    end

    subgraph Lab["Lab Auto-IA (3m + Post-Trade)"]
        REP["Replay Chronologique\nkolArrivals sans lookahead\n4 slots concurrents"]
        OOS["Split 60% Train / 40% OOS\nChallengers dont asymmetric_runner"]
    end

    PP --> FAST
    HEL --> FAST
    GT --> SYB
    RC --> SYB
    FAST --> JUP
    SYB --> JUP
    JUP --> Arena
    Arena --> PRC
    PRC --> EXIT
    EXIT --> CAL
    EXIT --> Lab
    OOS -.->|"Promotion si OOS >= 30 trades"| B1
```

---

## Moteur d'Exécution Réaliste, Anti-Honeypot & Capture des Runners

<p align="center">
  <img src="docs/images/runner-shield.jpg" alt="Protection des Runners et Paliers de Sortie" width="100%" />
</p>

### 1. Double validation Jupiter Round-Trip (`src/lib/jupiterQuote.ts`)
Avant tout achat réel ou paper, TrenchDesk interroge l'API Jupiter (`lite-api.jup.ag/swap/v1/quote` avec fallback `quote-api.jup.ag/v6/quote`, cache TTL `10 s`) :
- Simule **`SOL -> Token`** sur la taille envisagée, puis **`Token -> SOL`** sur la quantité exacte de tokens reçus.
- **Veto Honeypot asymétrique** : si l'achat cote mais que la revente ne trouve aucune route (`NO_ROUTE`).
- **Veto Pool Mort** : si un token déjà `MIGRATED` ne possède aucune route Jupiter.
- **Plafond de friction aller-retour** : rejet au-delà de **`9.5 %`** de perte aller-retour sur `MIGRATED` (ou **`14.5 %`** sur `BONDING_CURVE`), hors frais fixes Jito.
- **Calibrage réel du slippage d'entrée** : le prix d'entrée paper applique `Math.max(slippageHeuristique, buyPriceImpactPct + 0.8%)`.

### 2. Prix On-Chain Directs & Boucle Rapide `2 secondes` (`src/lib/onChainPoolPrice.ts`)
La boucle de surveillance des positions ouvertes tourne toutes les **`2 000 ms`** selon une chaîne de priorité stricte :
1. **PumpPortal WebSocket `subscribeTokenTrade`** (abonnements dynamiques synchronisés sur les positions ouvertes, fraîcheur `< 2.5 s`).
2. **Décodage binaire on-chain de la Bonding Curve Pump.fun** : dérivation Ed25519 pure TypeScript du PDA `["bonding-curve", mint]` et lecture batchée `getMultipleAccounts` des **206 octets** du compte (discriminateur `17b7f83760d8ac60`, `virtualTokenReserves`, `virtualSolReserves`, flag `complete`).
3. **DexScreener en repli** (throttlé `>= 4 s` et filtré par `validatePositionPriceTick` pour écarter les anomalies multi-paires).

### 3. Capture Asymétrique des Runners (`src/lib/tradingEngine.ts`)
Pour éviter de couper les `10x–20x` prématurément tout en sécurisant les gains :
- **TP1 partiel** (`1.75x`, vente de `60 %` par défaut) puis activation immédiate d'un **Breakeven Stop** sur le reste de la position.
- **Plafond moonbag relevé à `20x`** (au lieu d'une coupe brutale à `5x`) pour laisser le reliquat atteindre `TP2` (`$55k`–`$110k+` MC).
- **Peak Giveback Lock adaptatif** : conserve `58 %` du pic au-dessus de `+120 %`, puis resserre automatiquement à **`72 %` du pic** dès que `peakPnl >= +350 %`.
- **Early Bleed Cut & Time-Stop** : coupe rapide des positions inertes ou en hémorragie avant dérive vers le Stop-Loss maximal.

### 4. Calibration Empirique du Slippage (`src/lib/slippageCalibration.ts`)
Après chaque vente paper (auto, manuelle ou mirror sell), un contrôle différé de **`+10 secondes`** compare le prix de sortie simulé à la trajectoire réelle du marché et journalise les écarts dans `data/slippage_calibration.json`.

---

## Copy-Trading Événementiel, Qualité KOL & Mirror Sell

Le module `src/lib/fastCopyTrade.ts` combiné à `src/lib/walletQuality.ts` transforme chaque alerte **PumpPortal `accountTrade`** ou **Helius `/webhook`** en décision sous la seconde :

| Garde-fou | Règle appliquée | Objectif |
|---|---|---|
| **Latency Kill Switch** | Rejet si le signal a plus de **`12 secondes`** de retard | Éviter d'acheter le sommet après diffusion publique |
| **Anti-Chase Kill Switch** | Rejet si le prix a déjà pris **`> +25 %`** depuis le fill du KOL | Ne pas servir d'exit liquidity |
| **Mise KOL minimale** | Exige **`>= 0.15 SOL`** (Tier 1) ou **`>= 0.25 SOL`** | Filtrer les achats poussière / appâts |
| **Qualité Glissante (`20 trades`)** | Rejet si `rollingTradesCount >= 4` et **`WR < 40 %`** | Couper automatiquement les wallets *farmers* |
| **Mirror KOL Sell** | Correspondance stricte par adresse (`kolAddresses`) — vend **`100 %`** si seul KOL ou post-TP1, **`60 %`** si multi-KOL pré-TP1 | Sortir avant le dump en cascade |

---

## Lab Auto-IA : Backtest Chronologique 60/40 OOS

Le moteur `src/lib/selfLearningEngine.ts` rejoue les tokens réellement observés toutes les **3 minutes** et après clôture de trade :
- **Anti-Lookahead strict (`kolArrivals`)** : chaque arrivée KOL est horodatée puis reconstruite uniquement avec les signaux antérieurs à chaque point de prix (`reconstructKolSignalsAt`).
- **Simulation réaliste à 4 slots concurrents** : utilise la même hiérarchie de capital (`computeCapitalHierarchy`) et les mêmes paliers (`classifyConvictionTier`) que le live, en mesurant le **Max Drawdown corrélé** sur positions simultanées.
- **Découpage Walk-Forward `60 % Train / 40 % Out-of-Sample (OOS)`** dès `>= 10` tokens rejouables.
- **Stratégies Challengers intégrées** : `tight_sniper`, `runner_breath`, **`asymmetric_runner`** (Liquidité `>= $8k`, `B/S >= 1.35x`, `TP2 $110k MC`), `sniper_fresh`, `fast_derisk`, et un **Mutant Continu**.
- **Garde de promotion** : l'auto-promotion sur le live exige au moins **`30` trades OOS** et un gain composite positif après frais.

---

## Cartographie Complète des Modules

### Backend & Moteurs Quant (`server.ts` & `src/lib/`)

| Fichier | Responsabilité |
|---|---|
| `server.ts` | Serveur Express port `3000`, Vite dev / `dist/` prod, boucle scan `24s`, surveillance `2s`, Lab `3m`, arène parallèle, webhook Helius |
| `src/lib/tradingEngine.ts` | Risk Guard, hiérarchie du capital (réserve `50 %`), `maxPositionPct`, SL dynamique, paliers TP1/TP2/Profit Lock `20x`, métriques portefeuille |
| `src/lib/arenaEngine.ts` | Orchestration de l'arène, configuration des moteurs/stratégies, prompts IA enrichis, sanitisation anti-injection de prompt (`ticker` / `name`) |
| `src/lib/jupiterQuote.ts` | Cotation aller-retour `SOL -> Token -> SOL` via Jupiter API, détection honeypot & calcul du `priceImpactPct` réel |
| `src/lib/onChainPoolPrice.ts` | Dérivation PDA Ed25519 pure JS/Node et décodage binaire `206B` des réserves Bonding Curve Pump.fun via RPC |
| `src/lib/fastCopyTrade.ts` | Filtre sub-seconde (`Latency <= 12s`, `Anti-Chase <= +25%`, quality gate) et logique `Mirror KOL Sell` |
| `src/lib/walletQuality.ts` | Calcul du winrate glissant sur les `20` derniers trades par adresse exacte (sans confusion d'alias homonymes) |
| `src/lib/liveSolanaFeed.ts` | PumpPortal WebSocket (`NewToken`, `Migration`, `AccountTrade`, `TokenTrade`), GeckoTerminal, DexScreener, RugCheck, X-Ray RPC |
| `src/lib/selfLearningEngine.ts` | Capture de trajectoires `kolArrivals`, simulateur 4 slots, split 60/40 OOS, challengers (`asymmetric_runner`), rapports Markdown |
| `src/lib/slippageCalibration.ts` | Audit post-exécution à `+10 s` comparant slippage simulé et prix observé (`data/slippage_calibration.json`) |
| `src/lib/llmJudge.ts` | Client unifié FreeLLMAPI / Ollama / Gemini / OpenRouter / xAI + backoff progressif automatique |
| `src/lib/apiAuth.ts` | Middleware d'authentification `x-api-key` (`DASHBOARD_API_KEY`) et validation secret webhook (`HELIUS_WEBHOOK_SECRET`) |
| `src/lib/ledgerPersistence.ts` | Chargement & écriture atomique de `data/paper_ledger.json` (positions, trades, equity, replay samples, arène) |

### Frontend (`src/App.tsx` & `src/components/`)

- `ArenaView.tsx` — Classement live de l'arène, courbe d'équité comparative, exports `.md` / `.json` & reset des portefeuilles (`2.00 SOL` chacun)
- `AgentSquadView.tsx` — Visualisation **Agent Orbit** (5 agents de décision connectés au cœur) & courbe de réserve `50 %`
- `TrenchesView.tsx` — Scanner `New / Soon / Migrated`, détail audit holders/sybil, graphique `LiveCandleChart.tsx` & achat manuel paper
- `PositionsView.tsx` — Positions ouvertes en temps réel (ticks `2s`), PnL net, paliers & ventes partielles/totales
- `CopytradeSolscanView.tsx` — X-Ray on-chain des wallets Solana, gestion Tier 1, import JSON/CSV/TXT
- `J7NarrativeView.tsx` — Watchlist X ↔ Solana & juge narratif IA
- `LearningLabView.tsx` — Métriques Walk-Forward 60/40 OOS, comparaison challengers, diagnostic par bracket MC & `Auto-Evolve`
- `AgentsConfigView.tsx` — Configuration Risk Guard, filtres Terminal, statut serveurs LLM & reset session
- `WalletTapeSidebar.tsx` — Flux temps réel des `1 897+` wallets suivis avec bouton `Paper Buy` direct

---

## Installation, Configuration (`.env`) & Déploiement

### Prérequis
- **Node.js 22+** et **npm**

### 1. Installation

```bash
git clone https://github.com/mlelanno/sol-bot.git
cd sol-bot
npm install
cp .env.example .env
```

### 2. Variables d'environnement (`.env`)

<details>
<summary>Voir toutes les variables supportées par <code>.env.example</code> et leur rôle</summary>

| Variable | Recommandée | Rôle |
|---|---|---|
| `PUMPPORTAL_API_KEY` | **Oui (Copy-Trade)** | Active l'abonnement WebSocket `accountTrade` sur les wallets suivis |
| `HELIUS_RPC_URL` | **Oui (RPC 2s)** | RPC Solana dédié pour éviter le rate-limit du endpoint public sur les appels `2s` |
| `HELIUS_API_KEY` | Optionnelle | Clé API Helius pour parsing et enrichissement |
| `HELIUS_WEBHOOK_SECRET` | **Recommandée en prod** | Secret vérifié sur `POST /webhook` (`x-helius-webhook-secret` / `authorization`) |
| `DASHBOARD_API_KEY` | **Recommandée en prod** | Protège toutes les routes `/api/*` via le header `x-api-key` (ouvert en localhost si vide) |
| `SOL_PRICE_USD` | Optionnelle (`185`) | Prix de référence SOL utilisé pour les conversions et seuils USD |
| `FREELLMAPI_URL` | Optionnelle | URL OpenAI-compatible pour l'arène IA (`http://127.0.0.1:3001/v1`) |
| `FREELLMAPI_API_KEY` | Optionnelle | Clé d'accès FreeLLMAPI |
| `FREELLMAPI_MODEL` | Optionnelle (`auto`) | Modèle sélectionné sur FreeLLMAPI |
| `OLLAMA_URL` / `OLLAMA_MODEL` | Optionnelle | Inférence locale de secours (`http://localhost:11434/api/generate`) |
| `GEMINI_API_KEY` | Optionnelle | Juge narratif / fallback cloud Gemini |
| `XAI_API_KEY` / `OPENROUTER_API_KEY` / `OPENROUTER_MODEL` | Optionnelle | Fournisseurs IA alternatifs |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHANNEL_ID` / `TG_*` | Optionnelle | Alertes ou ingestion canaux Telegram |
| `CLOUDFLARE_TUNNEL_URL` | Optionnelle | URL publique de tunnel pour exposition webhook |

</details>

### 3. Lancement Développement & Production

```bash
# Développement (Express + Vite sur http://localhost:3000)
npm run dev

# Build production & démarrage
npm run build
npm start
```

> [!TIP]
> Pour un test long de 24h sur serveur Ubuntu (PM2), lancez `npm run build` puis `pm2 start npm --name trenchdesk -- start` afin d'exécuter `server.ts` sur le port `3000` avec persistance automatique dans `data/paper_ledger.json`.

---

## Référence Complète de l'API REST & Webhook

Toutes les routes `/api/*` sont protégées par `DASHBOARD_API_KEY` (si définie) via le header `x-api-key`. La route `/health` reste publique pour le monitoring.

<details>
<summary>Afficher les 26 endpoints HTTP disponibles</summary>

| Méthode | Route | Description |
|---|---|---|
| `GET` | `/health` | Santé serveur, état PumpPortal WS, nombre de wallets trackés, statut LLM et persistance |
| `GET` | `/api/state` | État complet (arène complète, portefeuille actif, trenches live, positions, trades, Lab Auto-IA) |
| `POST` | `/api/config` | Mise à jour des règles Risk Guard (`maxPositionPct` jusqu'à `25 %`, filtres Terminal, `botPaused`) |
| `POST` | `/api/trenches/scan` | Déclenche un scan manuel GeckoTerminal + DexScreener + RugCheck |
| `GET` | `/api/candles/:mint` | Bougies 1m GeckoTerminal + marqueurs d'exécution paper |
| `POST` | `/api/trenches/:mint/buy` | Exécute un achat paper manuel validé par Jupiter + RugCheck + Risk Guard |
| `POST` | `/api/positions/sync-prices` | Force une synchronisation immédiate des positions ouvertes (WS / RPC / DexScreener) |
| `POST` | `/api/positions/:mint/sell` | Vente manuelle partielle ou totale (`ratio`) avec friction réaliste |
| `GET` | `/api/wallet/:address` | Audit X-Ray on-chain RPC + classification `TIER_1_COPIABLE` / `WATCHLIST` / `FARMER` |
| `POST` | `/api/wallets/tier1` | Ajout / retrait de wallets prioritaires Tier 1 |
| `POST` | `/api/wallets/import` | Import en masse JSON / CSV / TXT (avec détection et filtrage EVM `0x...`) |
| `POST` | `/api/tape/refresh` | Rafraîchissement du flux des wallets suivis |
| `POST` | `/api/ollama/test` | Test de connectivité Ollama |
| `POST` | `/api/freellm/test` | Probe `/v1/models` FreeLLMAPI et réinitialisation du backoff si disponible |
| `POST` | `/api/ledger/reset` | Réinitialisation complète du ledger paper (`2.00 SOL` par portefeuille) |
| `GET` | `/api/session/export` | Export complet de session en Markdown ou JSON (par bot ou comparatif `arena`) |
| `GET` | `/api/learning/report` | Rapport Markdown de la session du Lab Auto-IA |
| `POST` | `/api/learning/train` | Déclenche un cycle d'entraînement 60/40 OOS |
| `POST` | `/api/learning/apply` | Applique manuellement une stratégie challenger (`asymmetric_runner`, etc.) |
| `POST` | `/api/learning/auto-evolve` | Active/désactive la promotion automatique OOS (`>= 30` trades requis) |
| `POST` | `/api/j7tracker` | Gestion de la watchlist X ↔ Solana |
| `POST` | `/api/squad/autopilot` | Active/met en pause la boucle autonome |
| `POST` | `/api/arena/run-cycle` | Déclenche un cycle d'évaluation parallèle de l'arène |
| `POST` | `/api/squad/run-cycle` | Exécute un cycle 5-agents sur un bot spécifique |
| `POST` | `/api/judge/evaluate` | Évaluation narrative IA ponctuelle d'un token |
| `POST` | `/webhook` | Réception des événements Helius (`BUY` & `SELL` · protégé par `HELIUS_WEBHOOK_SECRET`) |

</details>

---

## Sécurité, Tests (`93/93`) & Limites Actuelles

### Tests & Qualité
```bash
npm test        # 93/93 tests unitaires (node:test via tsx)
npm run lint    # Vérification TypeScript stricte (tsc --noEmit)
npm run build   # Build Vite client + vérification TypeScript serveur
```

### Mesures de sécurité en place
- **Authentification API & Webhook (`src/lib/apiAuth.ts`)** : vérification en temps constant (`timingSafeEqual`) pour `DASHBOARD_API_KEY` sur `/api/*` et `HELIUS_WEBHOOK_SECRET` sur `/webhook` (avec avertissement explicite au démarrage si non définis).
- **Protection Anti-Injection de Prompt (`src/lib/arenaEngine.ts`)** : nettoyage des caractères de contrôle, troncature à 40 caractères et neutralisation des directives (`ignore`, `system:`, `###`) sur `token.ticker` et `token.name` avant envoi aux LLM.

### Limites à connaître avant un run de 24h
1. **Signaux KOL instantanés** : sans `PUMPPORTAL_API_KEY` ni webhook Helius actif, la détection KOL repose sur le polling et perd l'avantage sub-seconde de `fastCopyTrade.ts`.
2. **RPC Public Solana** : le suivi toutes les `2 s` fonctionne sur `api.mainnet-beta.solana.com` mais peut subir des `429` sous forte charge ; renseignez `HELIUS_RPC_URL` pour des ticks constants.
3. **Validation statistique** : ne jugez jamais une stratégie avant d'avoir accumulé au moins **`30` trades clôturés** dans le Lab Auto-IA et vérifié l'écart réel dans `data/slippage_calibration.json`.
