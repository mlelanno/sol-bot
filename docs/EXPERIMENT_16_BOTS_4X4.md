# Expérimentation #2 — Matrice 4×4 (16 Bots en Parallèle)

> **Statut** : En cours (phase de test 24h · aucune stratégie finale encore figée)  
> **Objectif** : Séparer l'impact du **moteur de décision** (lignes) de l'impact du **mandat de marché** (colonnes) sur `16` portefeuilles isolés de `2.0000 SOL`.  
> **Navigation** : [Retour au README principal](../README.md) · [Expérimentation précédente : Arène 4 Bots](./EXPERIMENT_4_BOTS.md)

---

## 1. Pourquoi passer de 4 à 16 bots ?

Lors du [premier test à 4 bots](./EXPERIMENT_4_BOTS.md), tous les moteurs partageaient une fenêtre unique. Impossible de savoir si un bot gagnait parce que son modèle IA était meilleur ou simplement parce qu'il préférait les tokens déjà migrés aux lancements ultra-récents.

La **Matrice `4 × 4`** teste **4 moteurs × 4 stratégies = 16 concurrents isolés** sur exactement le même flux live Solana (`PumpPortal WS + Helius RPC + GeckoTerminal + DexScreener + RugCheck + Jupiter`).

---

## 2. Les 4 Moteurs (Lignes)

| Moteur | Identifiant | Rôle expérimental |
|---|---|---|
| **Bot 1 · Quant Baseline** | `baseline` | 100 % déterministe (aucun appel LLM, latence minimale, sert de témoin sur chaque stratégie). |
| **Bot 2 · IA + Post-Mortem** | `ai_postmortem` | FreeLLMAPI avec injection de ses propres leçons post-mortem sanitizées. |
| **Bot 3 · Veto IA A/B** | `ai_terminal_veto` | Partage **exactement** le même Risk Guard que Bot 1, puis laisse FreeLLMAPI poser un veto / ajuster le sizing (`A/B test` pur de la couche IA). |
| **Bot 4 · IA Libre Pump** | `ai_pump_free` | Sans verrou de stage Terminal (`NEW/SOON/MIGRATED`), mais soumis aux planchers anti-junk et aux garde-fous RugCheck / Anti-Sybil / Jupiter. |

---

## 3. Les 4 Stratégies Testées (Colonnes)

| Stratégie | Fenêtre ciblée | Seuils d'entrée clés | Plan de sortie (`TP1` / `TP2` / `SL` / `TimeStop`) |
|---|---|---|---|
| **S1 · Migrated Momentum** | `MIGRATED` (`PumpSwap` / post-migration) | `MC $20k–$400k` · `Fees >= 3 SOL` · `Liq >= $10k` · `B/S >= 1.25x` · `Top10 <= 22 %` | `TP1 1.75x (55 %)` · `TP2 $120k` · `SL [-15 %, -26 %]` · `TS 10m` |
| **S2 · Soon Breakout** | `SOON` (`<= 35m` pré-migration) | `MC >= $14k` · `Vol >= $8k` · `Liq >= $6k` · `B/S >= 1.35x` · `Top10 <= 21 %` | `TP1 1.70x (60 %)` · `TP2 $65k` · `SL [-14 %, -24 %]` · `TS 5m` |
| **S3 · Early Sniper** | `NEW` (`<= 2.5m`) | `MC >= $10k` (`$8k` Bot 4) · `Vol >= $5k` · `Liq >= $4.5k` (`$4k` Bot 4) · `B/S >= 1.65x` · `Top10 <= 19 %` | `TP1 1.55x (65 %)` · `TP2 $55k` · `SL [-12 %, -19 %]` · `TS 3m` |
| **S4 · Conviction Runner** | `NEW + SOON + MIGRATED` | `Liq >= $8k` · `Top10 <= 18 %` · `B/S >= 1.30x` · `Score >= 68` | `TP1 2.00x (50 %)` · `TP2 $150k` · `SL [-18 %, -30 %]` · `TS 12m` |

---

## 4. Architecture d'Économie LLM & Équité

Multiplier par 3 le nombre de bots IA (`12` slots IA) impose une discipline stricte sur les appels `FreeLLMAPI` :

- **Découverte multi-stages unifiée (`buildMatrixDiscoveryTerminalFilters`)** : le scanner marché évalue et enrichit simultanément les tokens `NEW`, `SOON` et `MIGRATED` pour ne favoriser aucune colonne.
- **Round-robin cadencé (`max 3` appels réseau / cycle `24s`)** : évite les rafales `HTTP 429` (un tour complet des 12 slots IA s'effectue sur 4 cycles = `~96s`).
- **Cache moteur partagé (`120s`) + réadaptation locale (`adaptSharedEngineAiDecision`)** : un même moteur ne ré-interroge pas le LLM pour un même mint pendant `120s`, mais reclamp `SL`, `TimeStop`, `TP1` et `TP2` dans les bornes propres à la stratégie appelante.
- **Post-Mortem LLM sélectif (`shouldQueryPostMortemLlm`)** : les sorties quasi neutres restent locales ; seuls les vrais gains/pertes (`<= -0.004 SOL`, `<= -12 %`, `>= +35 %` ou `>= +0.025 SOL`) déclenchent une analyse LLM.
- **Backoff conservateur (`2m → 6m → 15m → 45m`)** : respecte `Retry-After` et met en pause équitablement les achats IA sans bascule silencieuse sur des règles locales.

---

## 5. Critères d'Arbitrage à l'Issue du Test

Aucun bot ni stratégie ne sera retenu comme modèle définitif sans réunir au minimum :
1. **Échantillon significatif** : `>= 30` trades clôturés sur le slot gagnant.
2. **Rentabilité nette réaliste** : `Profit Factor >= 1.35` après frais DEX (`1 %`), tips Jito et impact AMM Jupiter.
3. **Validation empirique du slippage** : vérification des écarts `+10s` accumulés dans `data/slippage_calibration.json`.
4. **Biais connus à pondérer** : sur **`S3 · Early Sniper`** (`< 2.5m`), les bots IA subissent un léger retard structurel face à `Bot 1` en raison de la rotation `96s` et de la latence réseau du LLM.
