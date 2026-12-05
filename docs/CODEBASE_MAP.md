# TrenchDesk Codebase Map (`AI & Developer Reference`)

This document maps every domain folder and critical runtime boundary so both developers and AI code reviewers (Claude, ChatGPT, Codex) can locate logic without scanning the entire repository blindly.

## Directory Architecture

```text
sol-bot/
├── server.ts                         # Express + Vite/dist entrypoint, loops (2s exits, 24s arena, 3m learning, 1h wallet WR)
├── src/
│   ├── App.tsx                       # Main desktop/mobile terminal shell + view router + SetupModal trigger
│   ├── types.ts                      # Re-exported frontend TypeScript contracts
│   ├── components/                   # React 19 + Tailwind CSS v4 views
│   │   ├── ArenaView.tsx             # 4x4 (16-bot) matrix leaderboard, comparative equity chart & exports
│   │   ├── AgentSquadView.tsx        # 5-agent orbit telemetry & active bot deep inspection
│   │   ├── TrenchesView.tsx          # Live <10m Pump.fun/PumpSwap scanner + candle chart
│   │   ├── PositionsView.tsx         # Open positions (2s live ticks), tiered TP/SL & manual cash-out
│   │   ├── CopytradeSolscanView.tsx  # KOL wallet X-Ray & bulk JSON/CSV/TXT wallet import
│   │   ├── J7NarrativeView.tsx       # X handle -> Solana watch & LLM narrative audit
│   │   ├── LearningLabView.tsx       # Walk-forward 60/40 OOS replay & challenger auto-evolution
│   │   ├── AgentsConfigView.tsx      # Terminal stage filters, Risk Guard sliders & server health
│   │   ├── WalletTapeSidebar.tsx     # Real-time 1897+ KOL wallet swap tape
│   │   ├── LiveCandleChart.tsx       # Lightweight 1m OHLCV chart with entry/exit markers
│   │   └── SetupModal.tsx            # Native TrenchDesk .env configuration modal & provider tester
│   ├── lib/
│   │   ├── engines/                  # Core trading, competition, learning & copytrade math
│   │   │   ├── tradingEngine.ts      # Risk Guard, Tier S/A/B sizing, 50% Reserve Floor, SL/TP1/TP2/Profit Lock
│   │   │   ├── arenaEngine.ts        # 4 engines x 4 strategies (16 slots), AI prompts, prompt-injection sanitizer
│   │   │   ├── selfLearningEngine.ts # Lookahead-free replay engine (60/40 OOS), challengers & readiness gate
│   │   │   └── fastCopyTrade.ts      # Sub-second KOL copy gate (<=12s latency, <=+25% chase) & Mirror Sell
│   │   ├── feeds/                    # External Solana market data & on-chain readers
│   │   │   ├── liveSolanaFeed.ts     # PumpPortal WS, GeckoTerminal, DexScreener, RugCheck, OHLCV momentum
│   │   │   ├── jupiterQuote.ts       # Round-trip SOL->Token->SOL honeypot & real price-impact quotes
│   │   │   └── onChainPoolPrice.ts   # Pure-TS Ed25519 BondingCurve PDA decoder + pre-RugCheck mint audit
│   │   ├── telemetry/                # Persistence, quality scoring, slippage audit & exports
│   │   │   ├── ledgerPersistence.ts  # Atomic disk persistence for 16-bot ledger (data/paper_ledger.json)
│   │   │   ├── walletQuality.ts      # Exact-address 20-trade rolling winrate tracker
│   │   │   ├── slippageCalibration.ts# +10s delayed post-trade execution calibration log
│   │   │   └── downloadSessionExport.ts # Browser client downloader for .md/.json session reports
│   │   ├── ai/
│   │   │   └── llmJudge.ts           # FreeLLMAPI / Ollama / Gemini / OpenRouter / xAI client + backoff
│   │   └── security/
│   │       └── apiAuth.ts            # Timing-safe x-api-key & HELIUS_WEBHOOK_SECRET middlewares
│   └── server/                       # Modular Express handlers extracted from server.ts
│       ├── setupHelpers.ts           # Pure .env serializer/masking, SSRF URL guards & setup auth checks
│       └── setupRoutes.ts            # /api/setup/* graphical installer endpoints
├── tests/                            # Independent node:test suites (executed via `npm test`)
├── docs/
│   ├── CODEBASE_MAP.md               # This file
│   ├── EXPERIMENT_4_BOTS.md          # Historical Campaign #1 (4 engines, 49h13m)
│   ├── EXPERIMENT_16_BOTS_4X4.md     # Active Campaign #2 (4x4 matrix, 16 isolated bots)
│   └── sessions/                     # Drop exported session .md/.json recaps here for `npm run analyze:pack`
├── scripts/
│   ├── run-tests.mjs                 # Cross-platform test runner
│   ├── setup.mjs                     # Interactive CLI setup wizard for Ubuntu/headless VPS (`npm run setup`)
│   └── pack-analysis.mjs             # Generates `analysis-bundle.md` combining code map + latest session stats
├── desktop/                          # Native Windows Electron wrapper (tray, splash, NSIS & portable .exe build)
│   ├── main.cjs                      # Electron main process (bundled Node server, %APPDATA% storage, system tray)
│   ├── preload.cjs                   # Context-isolated desktop bridge (IPC open-setup event)
│   ├── splash.html                   # Native startup splash screen
│   ├── electron-builder.yml          # NSIS installer & portable .exe configuration
│   └── assets/                       # Multi-size Windows .ico & high-res .png brand assets
├── installers/
│   └── windows/                      # PowerShell / .bat source installer building desktop NSIS .exe
└── install.sh                        # One-line Linux/macOS/VPS installer
```

## Critical Runtime Loops (`server.ts`)

1. **PumpPortal Event-Driven Stream (`startPumpPortalStream`)**:
   - Subscribes to `subscribeNewToken`, `subscribeMigration`, `subscribeAccountTrade` (up to 500 tracked KOLs), and dynamically synced `subscribeTokenTrade` for currently open positions.
   - `onTokenTrade` queues an immediate sub-second price sync whenever an open position moves `<= -4%`, `>= +8%`, or approaches SL/TP1/Breakeven.
2. **Fast Exit Loop (`2 000 ms` — `syncLivePositionPrices`)**:
   - Resolves open-position price in strict priority: PumpPortal WS (<2.5s) -> RPC Bonding Curve PDA (`206B`) -> DexScreener (>=4s throttled + `validatePositionPriceTick`).
   - Evaluates SL, Early Bleed Cut, Breakeven Shield, TP1, Profit Lock (`58%`/`72%`), Time-Stop, and Dead Pool Rug Exit.
3. **Market Scan & 4x4 Arena Autopilot (`24 000 ms` — `runArenaAutopilotRound`)**:
   - Evaluates all 16 slots independently; caches AI decisions per `(engineId, mint, bucket)` and respects global FreeLLMAPI backoff equitably.
4. **Walk-Forward Learning Loop (`180 000 ms` — `executeSelfLearningTraining`)**:
   - Runs 60/40 OOS replay on Bot 1 samples without lookahead.

## Fast Context Packing for External LLMs

To send a focused, noise-free bundle to an external reviewer (such as Claude):
1. Copy your exported `trenchdesk-arena-24h-*.md` / `.json` into `docs/sessions/`.
2. Run `npm run analyze:pack`.
3. Upload the generated `analysis-bundle.md` (automatically excluded by `.gitignore`).
