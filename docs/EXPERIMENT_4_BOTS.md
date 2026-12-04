# Expérimentation #1 — Arène 4 Moteurs (Session 49h 13m)

> **Statut** : Terminé (archivée · session du `2026-12-02` au `2026-12-04`)  
> **Objectif** : Comparer 4 approches de décision (déterministe vs LLM) sur une configuration commune avant de spécialiser les stratégies par fenêtre de marché.  
> **Navigation** : [Retour au README principal](../README.md) · [Expérimentation suivante : Matrice 4×4 (16 Bots)](./EXPERIMENT_16_BOTS_4X4.md)

---

## 1. Protocole du Test

- **Capital isolé** : `4 × 2.0000 SOL` (`Reserve Floor 50 %`, `max 4` positions ouvertes simultanées, `maxPositionPct = 10 %`).
- **Moteurs en compétition** :
  1. **Bot 1 (`baseline`)** — Moteur 100 % déterministe sur filtres Terminal stricts.
  2. **Bot 2 (`ai_postmortem`)** — Décideur LLM (`FreeLLMAPI`) enrichi par sa mémoire réflexive Post-Mortem.
  3. **Bot 3 (`ai_terminal_veto`)** — Mêmes filtres Terminal que Bot 1, avec couche de Veto & Sizing IA par-dessus.
  4. **Bot 4 (`ai_pump_free`)** — Exploration IA Pump.fun / PumpSwap hors verrou d'âge strict (tout en gardant RugCheck, Jupiter et Risk Guard).

---

## 2. Résultats Observés (49h 13m · Données Réelles)

| Rang | Concurrent | Équité Finale | PnL % | Achats | Fermés (W/L) | Winrate | Profit Factor | Max Drawdown | Frais Payés | Pause API |
| ---: | --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| **#1** | **Bot 2 · IA + Journal Post-Mortem** | **2.0385 SOL** | **+1.92 %** | 9 | 13 (`7W / 6L`) | **53.8 %** | **1.46** | **-5.1 %** | 0.0537 SOL | 0m |
| **#2** | **Bot 4 · IA Libre Pump** | **1.9428 SOL** | `-2.86 %` | 3 | 3 (`0W / 3L`) | 0.0 % | 0.00 | -2.9 % | 0.0162 SOL | 2m |
| **#3** | **Bot 3 · Terminal + Veto IA** | **1.7515 SOL** | `-12.42 %` | 25 | 33 (`8W / 25L`) | 24.2 % | 0.67 | -14.9 % | 0.1530 SOL | 2m |
| **#4** | **Bot 1 · Quant Baseline** | **0.8643 SOL** | `-56.78 %` | 71 | 86 (`20W / 66L`) | 23.3 % | 0.31 | -58.1 % | 0.4056 SOL | 0m |

*(Note statistique de l'export : Bot 2 et Bot 4 étaient sous le seuil de `30` trades clôturés ; seul le signal directionnel et les modes d'échec étaient exploitables à ce stade.)*

---

## 3. Analyse Critique : Ce qui a fonctionné et ce qui a cassé

### Ce qui a fonctionné
- **Sélectivité & Mémoire de Bot 2** : en filtrant la majorité des faux départs (`9` achats seulement en 49h), Bot 2 a conservé un Profit Factor positif (`1.46`), un winrate de `53.8 %` et un drawdown contenu à `-5.1 %` (meilleur trade : `$JAM`, `+0.0392 SOL`, `2.57x`).
- **Le Veto IA de Bot 3 a divisé les pertes par 4,5 vs Bot 1** (`-12.42 %` vs `-56.78 %` et `25` achats au lieu de `71`), validant l'intérêt d'un filtre qualitatif au-dessus des règles fixes.

### Défauts identifiés lors du post-mortem
1. **Sur-trading micro-cap sur Bot 1 (`87 %` des pertes)** : trop d'entrées sous `$9k–$12k` MC avec faible liquidité, érodées par **`0.4056 SOL` de frais et slippage** sur `86` trades.
2. **Spikes fictifs et changements de pool** : quelques ticks isolés (`< 12s`) lors de migrations `Pump.fun -> PumpSwap` ont déclenché de faux paliers ou des sorties décalées.
3. **Hallucinations de règles Post-Mortem** : certains textes générés par le LLM inventaient des seuils absurdes (`"Exiger MC > $80k"`, `"SL à 0.7x"` ou `"liquidité < 12k$"`) capables d'auto-bloquer le bot.
4. **Comparaison mono-profil insuffisante** : un seul jeu de paramètres ne permettait pas de savoir si un bot performait grâce à son **moteur** ou grâce au **segment de marché** (`New`, `Soon`, `Migrated`).

---

## 4. Correctifs Appliqués avant de Lancer le Test #2 (16 Bots)

- **Strategy V2 & Anti-Rug durci** : exclusion des dumps `5m <= -25 %`, détection de chute libre `1m OHLCV`, rejet des changements de pool/migrations pendant l'évaluation, blocage des clones de tickers (`25m`), et `Breakeven Shield (+8 %)` après TP1.
- **Sanitisation des leçons (`sanitizePostMortemRule`)** : neutralisation automatique des règles LLM contenant des seuils MC/liquidité inventés ou des SL inversés.
- **Passage à la Matrice `4 × 4` (`16` bots)** : chaque moteur est désormais testé en parallèle sur **4 stratégies de marché distinctes** décrites dans [Expérimentation #2 — Matrice 4×4](./EXPERIMENT_16_BOTS_4X4.md).
