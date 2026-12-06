import dotenv from 'dotenv';
import crypto from 'node:crypto';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';
import {
  DEFAULT_TRADER_CONFIG,
  analyzeCopytradeWallet,
  classifyTerminalToken,
  cloneTerminalFilters,
  computeCapitalHierarchy,
  computePortfolioMetrics,
  computeRealisticExecutionCost,
  evaluateDeadPoolRugExit,
  evaluateFiveAgentSquad,
  evaluatePositionExits,
  evaluateRiskGuard,
  hasRecentTickerTrade,
  isPumpEcosystemPool,
  isTokenMigratedPool,
  parseTrackedWalletsImport,
  validateBuyEntryPriceFreshness,
  validatePositionPriceTick,
  type ActivePosition,
  type AgentStepReport,
  type ConvictionTier,
  type KolSignal,
  type LivePriceQuote,
  type SquadCycleReport,
  type TerminalFiltersConfig,
  type TradeRecord,
  type TraderConfig,
  type TrenchToken,
  type WalletTradeEvent,
  type WalletTradeSample,
} from './src/lib/engines/tradingEngine';
import {
  IGNORED_MINTS,
  analyzeOhlcvMomentum,
  checkCommonFunderCluster,
  fetchLiveMarketSnapshot,
  fetchLiveTokenPrices,
  fetchLiveWalletSwapsFromRpc,
  fetchPoolOhlcvCandles,
  fetchSingleLiveToken,
  getEffectiveSolPriceUsd,
  refreshLiveSolUsdPrice,
  startPumpPortalStream,
  type LiveSourceStatus,
  type OhlcvMomentumSummary,
} from './src/lib/feeds/liveSolanaFeed';
import {
  FreeLlmBackoffTracker,
  normalizeOpenAiBaseUrl,
  pingFreeLlmApi,
  queryFreeLlmNarrativeJudge,
  requestFreeLlmChat,
} from './src/lib/ai/llmJudge';
import {
  loadPaperLedgerFromDisk,
  savePaperLedgerToDisk,
  type BotSlotSnapshot,
} from './src/lib/telemetry/ledgerPersistence';
import {
  buildFullSessionExportMarkdown,
  parseAiProposedStrategy,
  runSelfLearningCycle,
  updateReplaySamples,
  type EvolutionEvent,
  type LearningState,
  type StrategyParams,
  type TokenReplaySample,
} from './src/lib/engines/selfLearningEngine';
import {
  BOT_COMPETITORS,
  BOT_COMPETITOR_IDS,
  BOT_ENGINE_IDS,
  BOT_STRATEGY_IDS,
  adaptSharedEngineAiDecision,
  buildArenaBotPrompt,
  buildArenaComparativeMarkdown,
  buildArenaSquadReport,
  buildMatrixDiscoveryTerminalFilters,
  buildPostMortemPrompt,
  createArenaV2Config,
  evaluateAiBotPreSafetyGate,
  isBotCompetitorId,
  isBotEngineId,
  makeBotSlotId,
  parseAiArenaDecision,
  parseAiPostMortemLesson,
  resolveAiDecisionSizing,
  resolveBotEngineId,
  resolveBotSlotId,
  sanitizePostMortemLessons,
  shouldQueryPostMortemLlm,
  type AiTradeDecision,
  type ArenaBotSummary,
  type BotSlotId,
  type PostMortemLesson,
} from './src/lib/engines/arenaEngine';
import {
  createApiAuthMiddleware,
  createWebhookAuthMiddleware,
  logSecurityEnvWarnings,
} from './src/lib/security/apiAuth';
import { scheduleSlippageCalibrationCheck } from './src/lib/telemetry/slippageCalibration';
import {
  computeRollingWalletWinrates,
  loadWalletRollingStatsFromDisk,
  saveWalletRollingStatsToDisk,
  type WalletRollingQuality,
} from './src/lib/telemetry/walletQuality';
import {
  checkJupiterRoundTrip,
  type JupiterRoundTripResult,
} from './src/lib/feeds/jupiterQuote';
import { fetchOnChainBondingCurvePrices } from './src/lib/feeds/onChainPoolPrice';
import {
  evaluateFastCopyBuySignal,
  evaluateMirrorSellTrigger,
} from './src/lib/engines/fastCopyTrade';
import { createSetupRouter } from './src/server/setupRoutes';
import {
  loadVetoPnlRecords,
  scheduleVetoPnlPoint,
  summarizeVetoPnlRecords,
  type VetoCategory,
  type VetoPnlTrackingPoint,
} from './src/lib/telemetry/vetoPnlTracker';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BASE_DIR = __dirname;
const ENV_DIR = process.env.TRENCHDESK_ENV_DIR
  ? path.resolve(process.env.TRENCHDESK_ENV_DIR)
  : BASE_DIR;
dotenv.config({ path: path.join(ENV_DIR, '.env') });

const DATA_DIR = path.join(BASE_DIR, 'data');
const WRITABLE_DATA_DIR = process.env.TRENCHDESK_USER_DIR
  ? path.resolve(process.env.TRENCHDESK_USER_DIR, 'data')
  : DATA_DIR;
fs.mkdirSync(WRITABLE_DATA_DIR, { recursive: true });

const SMART_WALLETS_PATH = path.join(DATA_DIR, 'smart_wallets.json');
const BUNDLED_TIER1_PATH = path.join(DATA_DIR, 'smart_wallets_tier1.json');
const TIER1_PATH = path.join(WRITABLE_DATA_DIR, 'smart_wallets_tier1.json');
if (!fs.existsSync(TIER1_PATH) && fs.existsSync(BUNDLED_TIER1_PATH)) {
  try {
    fs.copyFileSync(BUNDLED_TIER1_PATH, TIER1_PATH);
  } catch {
    // Ignore copy error on bootstrap
  }
}
const AUDIT_NARRATIVES_PATH = path.join(DATA_DIR, 'audit_narratives.json');
const ML_WEIGHTS_PATH = path.join(DATA_DIR, 'ml_weights.json');
const PERF_BASELINE_PATH = path.join(DATA_DIR, 'perf_baseline.json');
const PAPER_LEDGER_PATH = path.join(WRITABLE_DATA_DIR, 'paper_ledger.json');
const SLIPPAGE_CALIBRATION_PATH = path.join(WRITABLE_DATA_DIR, 'slippage_calibration.json');
const VETO_PNL_TRACKING_PATH = path.join(WRITABLE_DATA_DIR, 'veto_pnl_tracking.json');
const WALLET_QUALITY_STATS_PATH = path.join(WRITABLE_DATA_DIR, 'wallet_quality_stats.json');

interface RawWallet {
  address?: string;
  wallet?: string;
  name?: string;
  emoji?: string;
  winrate?: number;
  total_pnl_generated?: number;
  total_calls?: number;
  median_hold_seconds?: number;
}

interface RawAuditToken {
  mint: string;
  ticker: string;
  discovered_at: number;
  dex_price?: number;
  dex_mc?: number;
  dex_liq?: number;
  kols?: Array<{ wallet: string; name: string; sol_spent: number }>;
}

interface J7WatchItem {
  id: string;
  xHandle: string;
  walletAddress: string;
  note: string;
  addedAt: string;
}

interface NarrativeAuditEntry {
  id: string;
  timestamp: string;
  provider: string;
  ticker: string;
  mint: string;
  externalCatalyst: boolean;
  shillPatternDetected: boolean;
  narrativeStrength: number;
  keywords: string[];
  summary: string;
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      return (JSON.parse(raw) as T) ?? fallback;
    }
  } catch {
    // Fallback on parse error
  }
  return fallback;
}

function writeJsonSafe(filePath: string, data: unknown): void {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  } catch {
    // Ephemeral container fallback: in-memory state stays authoritative
  }
}

// ── Load Real GitHub Repo Datasets ────────────────────────────────────────────

const rawWallets = readJsonSafe<RawWallet[]>(SMART_WALLETS_PATH, []);
const walletDirectory = new Map<string, { address: string; name: string }>();
const kolNameCounts = new Map<string, number>();
let evmPancakeWalletsTotal = 0;

for (const w of rawWallets) {
  const addr = (w.address || w.wallet || '').trim();
  const name = (w.name || addr.slice(0, 6)).trim();
  if (addr.startsWith('0x')) evmPancakeWalletsTotal += 1;
  if (addr && !walletDirectory.has(addr)) {
    walletDirectory.set(addr, { address: addr, name });
    const normName = name.toLowerCase();
    kolNameCounts.set(normName, (kolNameCounts.get(normName) ?? 0) + 1);
  }
}

const rawTier1 = readJsonSafe<RawWallet[]>(TIER1_PATH, []);
const tier1Wallets: Array<{
  address: string;
  name: string;
  winrate: number;
  totalPnl: number;
  calls: number;
  medianHoldSeconds: number;
}> = Array.isArray(rawTier1)
  ? rawTier1
      .filter((w) => w.address || w.wallet)
      .map((w) => ({
        address: w.address || w.wallet || '',
        name: w.name || (w.address || '').slice(0, 6),
        winrate: Number(w.winrate ?? 54),
        totalPnl: Number(w.total_pnl_generated ?? 12.4),
        calls: Number(w.total_calls ?? 18),
        medianHoldSeconds: Number(w.median_hold_seconds ?? 145),
      }))
  : [];

if (tier1Wallets.length === 0) {
  const defaults = [
    { address: 'CyaE1VxvBrahnPWkqm5VsdCvyS2QmNht2UFrKJHga54o', name: 'Cented', winrate: 64.0, totalPnl: 28.6, calls: 34, medianHoldSeconds: 185 },
    { address: 'suqh5sHtr8HyJ7q8scBimULPkPpA557prMG47xCHQfK', name: 'Cupsey', winrate: 61.5, totalPnl: 24.4, calls: 29, medianHoldSeconds: 168 },
    { address: '89HbgWduLwoxcofWpmn1EiF9wEdpgkNDEyPjzZ72mkDi', name: 'Alex Cooks (alxcooks)', winrate: 58.2, totalPnl: 19.7, calls: 24, medianHoldSeconds: 174 },
    { address: '6tRZkbqwy99hWuExk8TnKYpUHHcQ6jb4FjnNwjh4RkHY', name: 'Keanu', winrate: 57.1, totalPnl: 16.2, calls: 21, medianHoldSeconds: 210 },
    { address: 'BCagckXeMChUKrHEd6fKFA1uiWDtcmCXMsqaheLiUPJd', name: 'Dvces', winrate: 59.0, totalPnl: 15.8, calls: 19, medianHoldSeconds: 160 },
  ];
  for (const d of defaults) {
    tier1Wallets.push(d);
    if (!walletDirectory.has(d.address)) {
      walletDirectory.set(d.address, { address: d.address, name: d.name });
    }
  }
}

const j7Watchlist: J7WatchItem[] = [
  {
    id: 'j7-1',
    xHandle: '@Cented7',
    walletAddress: 'CyaE1VxvBrahnPWkqm5VsdCvyS2QmNht2UFrKJHga54o',
    note: 'Tier S Pump.fun early entries (< 4m)',
    addedAt: new Date(Date.now() - 3600_000).toISOString(),
  },
  {
    id: 'j7-2',
    xHandle: '@cupseyy',
    walletAddress: 'suqh5sHtr8HyJ7q8scBimULPkPpA557prMG47xCHQfK',
    note: 'High velocity <10m runner entries',
    addedAt: new Date(Date.now() - 5400_000).toISOString(),
  },
  {
    id: 'j7-3',
    xHandle: '@keanu_sol',
    walletAddress: '6tRZkbqwy99hWuExk8TnKYpUHHcQ6jb4FjnNwjh4RkHY',
    note: 'Narrative & X community momentum',
    addedAt: new Date(Date.now() - 7200_000).toISOString(),
  },
];

const mlWeights = readJsonSafe<Record<string, unknown>>(ML_WEIGHTS_PATH, {});
const perfBaseline = readJsonSafe<Record<string, number>>(PERF_BASELINE_PATH, {});
const rawAuditTokens = readJsonSafe<Record<string, RawAuditToken>>(AUDIT_NARRATIVES_PATH, {});

const auditEntriesList = Object.values(rawAuditTokens);
const githubAudit = {
  solanaWalletsTotal: walletDirectory.size - evmPancakeWalletsTotal,
  evmPancakeWalletsTotal,
  uniqueKolNames: kolNameCounts.size,
  topClusters: Array.from(kolNameCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name, walletCount]) => ({ name, walletCount })),
  legacyDiscoveriesTotal: auditEntriesList.length,
  legacyZeroMcCount: auditEntriesList.filter((t) => !t.dex_mc || t.dex_mc <= 0).length,
  legacyWinratePct: Number((mlWeights as { global_winrate_pct?: number }).global_winrate_pct ?? 7.69),
  legacyMaxDrawdownPct: Number((perfBaseline as { max_drawdown_pct?: number }).max_drawdown_pct ?? 97.44),
};

// ── Live Real-Time State & 4-Bot Parallel Arena ──────────────────────────────

type RejectedEntry = {
  timestamp: string;
  mint: string;
  ticker: string;
  score: number;
  mcUsd: number;
  reason: string;
};

interface ArenaBotRuntime {
  botId: BotSlotId;
  config: TraderConfig;
  activePositions: Map<string, ActivePosition>;
  tradeHistory: TradeRecord[];
  equityHistory: Array<{ time: string; balanceSol: number; pnlPct: number }>;
  squadCycles: SquadCycleReport[];
  rejectedTokens: RejectedEntry[];
  postMortemLessons: PostMortemLesson[];
  evaluatedLiveMints: Map<string, number>;
  evaluatedLiveStages: Map<string, string>;
  evaluatedRugRetryCounts: Map<string, number>;
  entryReasoningByMint: Map<string, string>;
  apiPausedCycles: number;
  lastDecisionNote: string | null;
  lastAiStatus: 'ACTIVE' | 'PAUSED_API_LIMIT';
  learningState: LearningState;
}

let trenchFeed: TrenchToken[] = [];
const walletTapeFeed: WalletTradeEvent[] = [];
const webhookTapeEvents: WalletTradeEvent[] = [];
const webhookSignalsByMint = new Map<string, KolSignal[]>();
const narrativeAudits: NarrativeAuditEntry[] = [];
let squadAutopilot = true;
const EVALUATED_MINT_TTL_MS = 3_600_000;
const EVALUATED_RUG_RETRY_MS = 45_000;
const EVALUATED_RECOVERABLE_COOLDOWN_MS = 4 * 60_000;

let serverStartedAt = Date.now();
let lastLedgerSavedAt: string | null = null;
let replaySamples: TokenReplaySample[] = [];
let autoEvolveEnabled = false;
let evolutionLog: EvolutionEvent[] = [];
let inFlightTraining = false;

function cloneBotConfig(src?: Partial<TraderConfig> | null, botId?: BotSlotId): TraderConfig {
  const baseDefault = createArenaV2Config(botId);
  return {
    ...baseDefault,
    ...(src || {}),
    initialCapitalSol: 2.0,
    terminalFilters: cloneTerminalFilters(src?.terminalFilters ?? baseDefault.terminalFilters),
  };
}

function createEmptyBotRuntime(botId: BotSlotId, cfg?: Partial<TraderConfig> | null): ArenaBotRuntime {
  const config = cfg ? cloneBotConfig(cfg, botId) : createArenaV2Config(botId);
  return {
    botId,
    config,
    activePositions: new Map<string, ActivePosition>(),
    tradeHistory: [],
    equityHistory: [
      { time: new Date(serverStartedAt).toISOString(), balanceSol: config.initialCapitalSol, pnlPct: 0 },
    ],
    squadCycles: [],
    rejectedTokens: [],
    postMortemLessons: [],
    evaluatedLiveMints: new Map<string, number>(),
    evaluatedLiveStages: new Map<string, string>(),
    evaluatedRugRetryCounts: new Map<string, number>(),
    entryReasoningByMint: new Map<string, string>(),
    apiPausedCycles: 0,
    lastDecisionNote: null,
    lastAiStatus: 'ACTIVE',
    learningState: runSelfLearningCycle({
      activeConfig: config,
      trades: [],
      replaySamples: [],
      trainingCyclesPrev: 0,
      autoEvolveEnabled,
      evolutionLog,
      rejected: [],
      serverStartedAt,
    }),
  };
}

const DEFAULT_ACTIVE_BOT_ID: BotSlotId = 'baseline__s1_migrated';

const arenaBots = Object.fromEntries(
  BOT_COMPETITOR_IDS.map((id) => [id, createEmptyBotRuntime(id)])
) as Record<BotSlotId, ArenaBotRuntime>;

function getPrimaryBaselineBot(): ArenaBotRuntime {
  return arenaBots[DEFAULT_ACTIVE_BOT_ID];
}

function getArenaBot(botId?: string | null): ArenaBotRuntime {
  return arenaBots[resolveBotSlotId(botId)];
}

function pruneBotEvaluatedMints(bot: ArenaBotRuntime, nowMs = Date.now()): void {
  for (const [mint, at] of bot.evaluatedLiveMints.entries()) {
    if (nowMs - at >= EVALUATED_MINT_TTL_MS) {
      bot.evaluatedLiveMints.delete(mint);
      bot.evaluatedLiveStages.delete(mint);
      bot.evaluatedRugRetryCounts.delete(mint);
    }
  }
}

function hasBotRecentlyEvaluatedMint(
  bot: ArenaBotRuntime,
  mint: string,
  currentStage?: string,
  nowMs = Date.now()
): boolean {
  const at = bot.evaluatedLiveMints.get(mint);
  if (at === undefined) return false;
  if (nowMs - at >= EVALUATED_MINT_TTL_MS) {
    bot.evaluatedLiveMints.delete(mint);
    bot.evaluatedLiveStages.delete(mint);
    bot.evaluatedRugRetryCounts.delete(mint);
    return false;
  }
  const prevStage = bot.evaluatedLiveStages.get(mint);
  if (currentStage && prevStage && prevStage !== currentStage && currentStage !== 'OUT_OF_SCOPE') {
    return false;
  }
  return true;
}

function applyRecoverableCooldownIfEligible(
  bot: ArenaBotRuntime,
  mint: string,
  reasonText: string
): void {
  if (
    /OUT_OF_SCOPE|Volume 5m|Activit[eé] 5m|Buy\/Sell|B\/S|Chute libre|Falling knife|score|momentum/i.test(
      reasonText
    )
  ) {
    bot.evaluatedLiveMints.set(
      mint,
      Date.now() - (EVALUATED_MINT_TTL_MS - EVALUATED_RECOVERABLE_COOLDOWN_MS)
    );
  }
}

function hasBotBoughtMintInSession(bot: ArenaBotRuntime, mint: string): boolean {
  return bot.tradeHistory.some((t) => t.action === 'BUY' && t.mint === mint);
}

function appendBotTradeRecord(bot: ArenaBotRuntime, record: TradeRecord): void {
  bot.tradeHistory.push(record);
  if (bot.tradeHistory.length > 2000) {
    bot.tradeHistory.shift();
  }
}

function buildBotSlotSnapshot(bot: ArenaBotRuntime): BotSlotSnapshot {
  pruneBotEvaluatedMints(bot);
  return {
    botId: bot.botId,
    config: bot.config,
    activePositions: Array.from(bot.activePositions.values()),
    tradeHistory: bot.tradeHistory.slice(-2000),
    equityHistory: bot.equityHistory.slice(-1440),
    squadCycles: bot.squadCycles.slice(0, 250),
    rejectedTokens: bot.rejectedTokens.slice(0, 500),
    postMortemLessons: bot.postMortemLessons.slice(0, 120),
    evaluatedMints: Array.from(bot.evaluatedLiveMints.entries()).map(([mint, at]) => ({ mint, at })),
    apiPausedCycles: bot.apiPausedCycles,
    lastDecisionNote: bot.lastDecisionNote,
  };
}

function hydrateBotFromSnapshot(bot: ArenaBotRuntime, snap: BotSlotSnapshot): void {
  bot.config = cloneBotConfig(snap.config, bot.botId);
  bot.activePositions.clear();
  for (const pos of snap.activePositions) {
    bot.activePositions.set(pos.mint, pos);
  }
  bot.tradeHistory.length = 0;
  bot.tradeHistory.push(...snap.tradeHistory);
  if (snap.equityHistory.length > 0) {
    bot.equityHistory.length = 0;
    bot.equityHistory.push(...snap.equityHistory);
  }
  bot.squadCycles.length = 0;
  bot.squadCycles.push(...snap.squadCycles);
  bot.rejectedTokens.length = 0;
  bot.rejectedTokens.push(...snap.rejectedTokens);
  bot.postMortemLessons.length = 0;
  bot.postMortemLessons.push(...sanitizePostMortemLessons(snap.postMortemLessons || []));
  bot.evaluatedLiveMints.clear();
  for (const entry of snap.evaluatedMints || []) {
    bot.evaluatedLiveMints.set(entry.mint, entry.at);
  }
  pruneBotEvaluatedMints(bot);
  bot.apiPausedCycles = snap.apiPausedCycles || 0;
  bot.lastDecisionNote = snap.lastDecisionNote ?? null;
  bot.learningState = runSelfLearningCycle({
    activeConfig: bot.config,
    trades: bot.tradeHistory,
    replaySamples,
    trainingCyclesPrev: 0,
    autoEvolveEnabled,
    evolutionLog,
    rejected: bot.rejectedTokens,
    serverStartedAt,
  });
}

function persistPaperLedger(): void {
  const base = getPrimaryBaselineBot();
  pruneBotEvaluatedMints(base);
  const arenaSnapshot: Partial<Record<BotSlotId, BotSlotSnapshot>> = {};
  for (const id of BOT_COMPETITOR_IDS) {
    arenaSnapshot[id] = buildBotSlotSnapshot(arenaBots[id]);
  }
  const savedAt = new Date().toISOString();
  const ok = savePaperLedgerToDisk(PAPER_LEDGER_PATH, {
    version: 1,
    savedAt,
    sessionStartedAt: serverStartedAt,
    config: base.config,
    squadAutopilot,
    activePositions: Array.from(base.activePositions.values()),
    tradeHistory: base.tradeHistory.slice(-2000),
    equityHistory: base.equityHistory.slice(-1440),
    squadCycles: base.squadCycles.slice(0, 250),
    rejectedTokens: base.rejectedTokens.slice(0, 500),
    narrativeAudits: narrativeAudits.slice(0, 60),
    j7Watchlist,
    replaySamples: replaySamples.slice(0, 400),
    autoEvolveEnabled,
    evolutionLog: evolutionLog.slice(0, 50),
    evaluatedMints: Array.from(base.evaluatedLiveMints.entries()).map(([mint, at]) => ({ mint, at })),
    learningState: base.learningState,
    arenaBots: arenaSnapshot,
  });
  if (ok) {
    lastLedgerSavedAt = savedAt;
  }
}

// Hydrate persisted session from disk if available (Ubuntu server restart resilience)
const hydratedLedger = loadPaperLedgerFromDisk(PAPER_LEDGER_PATH, DEFAULT_TRADER_CONFIG, j7Watchlist);
if (hydratedLedger) {
  if (hydratedLedger.sessionStartedAt) {
    serverStartedAt = hydratedLedger.sessionStartedAt;
  }
  squadAutopilot = hydratedLedger.squadAutopilot;
  narrativeAudits.push(...hydratedLedger.narrativeAudits);
  if (hydratedLedger.j7Watchlist.length > 0) {
    j7Watchlist.length = 0;
    j7Watchlist.push(...hydratedLedger.j7Watchlist);
  }
  replaySamples = hydratedLedger.replaySamples || [];
  autoEvolveEnabled = hydratedLedger.autoEvolveEnabled ?? true;
  evolutionLog = hydratedLedger.evolutionLog || [];

  if (hydratedLedger.arenaBots) {
    const rawArenaMap = hydratedLedger.arenaBots as Record<string, BotSlotSnapshot | undefined>;
    for (const id of BOT_COMPETITOR_IDS) {
      const slot = rawArenaMap[id];
      if (slot) {
        hydrateBotFromSnapshot(arenaBots[id], slot);
      } else {
        arenaBots[id] = createEmptyBotRuntime(id, createArenaV2Config(id));
      }
    }
    // Backwards-compatible migration if disk ledger still held legacy 4 bare keys
    for (const engId of BOT_ENGINE_IDS) {
      const legacySlot = rawArenaMap[engId];
      const targetId = makeBotSlotId(engId, 's1_migrated');
      if (legacySlot && !rawArenaMap[targetId]) {
        hydrateBotFromSnapshot(arenaBots[targetId], { ...legacySlot, botId: targetId });
      }
    }
  } else {
    hydrateBotFromSnapshot(arenaBots[DEFAULT_ACTIVE_BOT_ID], {
      botId: DEFAULT_ACTIVE_BOT_ID,
      config: hydratedLedger.config,
      activePositions: hydratedLedger.activePositions,
      tradeHistory: hydratedLedger.tradeHistory,
      equityHistory: hydratedLedger.equityHistory,
      squadCycles: hydratedLedger.squadCycles,
      rejectedTokens: hydratedLedger.rejectedTokens,
      postMortemLessons: [],
      evaluatedMints: hydratedLedger.evaluatedMints || [],
      apiPausedCycles: 0,
      lastDecisionNote: null,
    });
    for (const id of BOT_COMPETITOR_IDS) {
      if (id === DEFAULT_ACTIVE_BOT_ID) continue;
      arenaBots[id] = createEmptyBotRuntime(id, createArenaV2Config(id));
    }
  }

  const base = getPrimaryBaselineBot();
  if (
    base.config.terminalFilters?.strictOnly !== false &&
    evolutionLog.length > 0 &&
    (base.config.minLiquidityUsd ?? 4000) > 6500
  ) {
    base.config.minLiquidityUsd = 6000;
    base.config.maxTop10Pct = Math.max(20, base.config.maxTop10Pct ?? 22);
    base.config.minBuySellRatio = Math.min(1.25, base.config.minBuySellRatio ?? 1.0);
    base.config.minLiqMcRatioPct = Math.min(12, base.config.minLiqMcRatioPct ?? 8);
  }
  const hasOosFields =
    hydratedLedger.learningState &&
    hydratedLedger.learningState.dailyReport &&
    (hydratedLedger.learningState.validationMode === 'OOS_SPLIT' ||
      hydratedLedger.learningState.validationMode === 'INSUFFICIENT_FOR_OOS');
  base.learningState = hasOosFields
    ? hydratedLedger.learningState!
    : runSelfLearningCycle({
        activeConfig: base.config,
        trades: base.tradeHistory,
        replaySamples,
        trainingCyclesPrev: hydratedLedger.learningState?.trainingCycles ?? 0,
        autoEvolveEnabled,
        evolutionLog,
        rejected: base.rejectedTokens,
        serverStartedAt,
      });
  lastLedgerSavedAt = hydratedLedger.savedAt;
}

function getFreeLlmConfig() {
  const baseUrl = normalizeOpenAiBaseUrl(process.env.FREELLMAPI_URL || 'http://127.0.0.1:3001/v1');
  const apiKey = (process.env.FREELLMAPI_API_KEY || '').trim();
  const model = (process.env.FREELLMAPI_MODEL || 'auto').trim() || 'auto';
  return { baseUrl, apiKey, model };
}

let pumpPortalConnected = false;
let lastMarketSyncMs = 0;
let inFlightMarketSync: Promise<void> | null = null;
let inFlightPriceSync: Promise<string[]> | null = null;
let pendingFastPriceSync = false;

const heliusConfigured = Boolean(process.env.HELIUS_API_KEY || process.env.HELIUS_RPC_URL);

let liveStatus: LiveSourceStatus = {
  geckoTerminalOk: false,
  dexScreenerOk: false,
  rugCheckOk: false,
  pumpPortalConnected: false,
  heliusConfigured,
  lastSyncAt: new Date().toISOString(),
  realTokensCount: 0,
  realTradesCount: 0,
  note: 'Initialisation du flux Solana temps réel...',
};

function getSolanaRpcUrl(): string {
  return (
    process.env.HELIUS_RPC_URL ||
    (process.env.HELIUS_API_KEY
      ? `https://mainnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}`
      : 'https://api.mainnet-beta.solana.com')
  );
}

function updateMlBracketCalibration(mcUsd: number, netPnlSol: number): void {
  const bracket = mcUsd < 100_000 ? 'Micro' : mcUsd < 500_000 ? 'Low' : 'Mid';
  const entry = (mlWeights[bracket] as { count?: number; wins?: number; total_pnl?: number; winrate?: number; avg_pnl?: number }) || {
    count: 0,
    wins: 0,
    total_pnl: 0,
    winrate: 0,
    avg_pnl: 0,
  };
  const nextCount = Number(entry.count || 0) + 1;
  const nextWins = Number(entry.wins || 0) + (netPnlSol > 0 ? 1 : 0);
  const nextTotalPnl = Number(entry.total_pnl || 0) + netPnlSol;
  mlWeights[bracket] = {
    count: nextCount,
    wins: nextWins,
    total_pnl: Number(nextTotalPnl.toFixed(6)),
    winrate: Number(((nextWins / nextCount) * 100).toFixed(2)),
    avg_pnl: Number((nextTotalPnl / nextCount).toFixed(6)),
  };
  writeJsonSafe(ML_WEIGHTS_PATH, mlWeights);
}

function schedulePaperSellSlippageCalibration(params: {
  botId: string;
  mint: string;
  ticker: string;
  poolAddress?: string;
  orderKind: 'AUTO_EXIT' | 'RUG_DEAD_POOL' | 'MANUAL_SELL';
  exitReason: string;
  soldSol: number;
  liquidityUsd: number;
  quotedPriceUsdAtOrder: number;
  simulatedSlippagePct: number;
  simulatedExitPriceUsd: number;
}): void {
  scheduleSlippageCalibrationCheck({
    filePath: SLIPPAGE_CALIBRATION_PATH,
    delayMs: 10_000,
    order: params,
    fetchQuote: async (mint, poolAddress) => {
      const preferred = poolAddress ? new Map([[mint, poolAddress]]) : undefined;
      const quotes = await fetchLiveTokenPrices([mint], preferred);
      const live = quotes.get(mint);
      if (!live || live.priceUsd <= 0) return null;
      return { priceUsd: live.priceUsd, liquidityUsd: live.liquidityUsd };
    },
  });
}

// ── Veto PnL 10-min tracker (task veto-pumpfree-tracking) ──────────────────────
// Pour chaque mint rejeté, on capture le prix 10 min après le veto afin d'étiqueter
// le résultat (le veto était-il bon ?). Seuil de revalidation : 50 points étiquetés.
// Seuls les rejets du moteur ai_pump_free sont suivis (premier rejet par mint par
// fenêtre de 20 min) pour garder le suivi compact et aligné sur l'incident d'origine.
const VETO_PNL_TRACK_MINTS = new Set<string>();
let vetoPnlThresholdAnnounced = false;

function trackVetoPnlPoint(params: {
  botId: string;
  vetoCategory: VetoCategory;
  reason: string;
  token: { mint: string; ticker: string; priceUsd: number; marketCapUsd: number; poolAddress?: string };
}): void {
  if (resolveBotEngineId(params.botId) !== 'ai_pump_free') return;
  if (VETO_PNL_TRACK_MINTS.has(params.token.mint)) return;
  VETO_PNL_TRACK_MINTS.add(params.token.mint);
  // Purge périodique : on ne suit qu'un seul point par mint pendant 20 min.
  setTimeout(() => {
    VETO_PNL_TRACK_MINTS.delete(params.token.mint);
  }, 20 * 60_000).unref?.();
  scheduleVetoPnlPoint({
    filePath: VETO_PNL_TRACKING_PATH,
    delayMs: 600_000,
    input: {
      botId: params.botId,
      mint: params.token.mint,
      ticker: params.token.ticker,
      poolAddress: params.token.poolAddress,
      vetoCategory: params.vetoCategory,
      reason: params.reason,
      priceUsdAtVeto: params.token.priceUsd,
      mcUsdAtVeto: params.token.marketCapUsd,
      fetchQuote: async (mint, poolAddress) => {
        const preferred = poolAddress ? new Map([[mint, poolAddress]]) : undefined;
        const quotes = await fetchLiveTokenPrices([mint], preferred);
        const live = quotes.get(mint);
        if (!live || live.priceUsd <= 0) return null;
        return { priceUsd: live.priceUsd, liquidityUsd: live.liquidityUsd };
      },
      onLabeled: (point: VetoPnlTrackingPoint) => {
        // Journalisation + signal de seuil : dès 50 points étiquetés, la revalidation
        // de l'assouplissement des seuils est débloquée (à trancher avec @Shadow).
        const status = summarizeVetoPnlRecords(loadVetoPnlRecords(VETO_PNL_TRACKING_PATH));
        const thresholdHit = status.labeledCount >= status.threshold && !vetoPnlThresholdAnnounced;
        if (thresholdHit) {
          vetoPnlThresholdAnnounced = true;
        }
        console.info(
          `[VetoPnlTracker] ${point.botId} ${point.ticker} ${point.outcomeLabel} (10m: ${point.pnl10mPct >= 0 ? '+' : ''}${point.pnl10mPct}%) — étiquetés: ${status.labeledCount}/${status.threshold}${thresholdHit ? ' → SEUIL ATTEINT, revalidation des seuils débloquée' : ''}`
        );
      },
    },
  });
}

function getVetoPnlTrackerStatus() {
  const records = loadVetoPnlRecords(VETO_PNL_TRACKING_PATH);
  return { filePath: VETO_PNL_TRACKING_PATH, ...summarizeVetoPnlRecords(records) };
}

let walletRollingStats = loadWalletRollingStatsFromDisk(WALLET_QUALITY_STATS_PATH);

function refreshWalletRollingStats(persist = true): Map<string, WalletRollingQuality> {
  const computed = computeRollingWalletWinrates({
    wallets: Array.from(walletDirectory.values()),
    botTradesList: BOT_COMPETITOR_IDS.map((id) => arenaBots[id].tradeHistory),
    replaySamples,
    signalsByMint: webhookSignalsByMint,
    tapeEvents: walletTapeFeed,
    windowSize: 20,
  });
  walletRollingStats = computed;
  if (persist) {
    saveWalletRollingStatsToDisk(WALLET_QUALITY_STATS_PATH, computed);
  }
  return computed;
}

const pumpPortalLiveQuotes = new Map<
  string,
  {
    priceUsd: number;
    marketCapUsd: number;
    liquidityUsd: number;
    marketCapSol?: number;
    vSolInBondingCurve?: number;
    at: number;
  }
>();
let syncTokenTradeSubscriptions: ((mints: string[]) => void) | null = null;
let lastDexExitPollMs = 0;
const inFlightFastCopyMints = new Set<string>();

function getOpenPositionMintsList(): string[] {
  const mints = new Set<string>();
  for (const id of BOT_COMPETITOR_IDS) {
    for (const m of arenaBots[id].activePositions.keys()) {
      mints.add(m);
    }
  }
  return Array.from(mints);
}

function syncPumpPortalOpenPositionSubscriptions(): void {
  syncTokenTradeSubscriptions?.(getOpenPositionMintsList());
}

function formatKolQualitySummary(signals: KolSignal[]): string | null {
  if (!signals || signals.length === 0) return null;
  const parts: string[] = [];
  for (const sig of signals.slice(0, 3)) {
    const q = walletRollingStats.get(sig.wallet);
    if (q && q.rollingTradesCount > 0 && q.rollingWinratePct !== null) {
      parts.push(`${sig.name} WR ${q.rollingWinratePct}%/${q.rollingTradesCount}t`);
    } else {
      parts.push(sig.name);
    }
  }
  return parts.join(', ');
}

async function executeMirrorSellForKol(ev: {
  wallet: string;
  walletName: string;
  mint: string;
  solAmount: number;
}): Promise<void> {
  await refreshLiveSolUsdPrice(false);
  const solPriceUsd = getEffectiveSolPriceUsd();
  const nowMs = Date.now();
  let matchingPositions = 0;
  for (const id of BOT_COMPETITOR_IDS) {
    if (arenaBots[id].activePositions.has(ev.mint)) {
      matchingPositions += 1;
    }
  }
  if (matchingPositions === 0) return;

  const preferredPools = new Map<string, string>();
  for (const id of BOT_COMPETITOR_IDS) {
    const p = arenaBots[id].activePositions.get(ev.mint);
    if (p?.poolAddress) {
      preferredPools.set(ev.mint, p.poolAddress);
      break;
    }
  }

  let liveQuote: { priceUsd: number; marketCapUsd: number; liquidityUsd: number } | undefined;
  const wsQuote = pumpPortalLiveQuotes.get(ev.mint);
  if (wsQuote && nowMs - wsQuote.at <= 3_500 && wsQuote.priceUsd > 0) {
    const dynMcUsd = wsQuote.marketCapSol ? Math.round(wsQuote.marketCapSol * solPriceUsd) : wsQuote.marketCapUsd;
    const dynPriceUsd = wsQuote.marketCapSol ? dynMcUsd / 1_000_000_000 : wsQuote.priceUsd;
    const dynLiqUsd = wsQuote.vSolInBondingCurve
      ? Math.round(wsQuote.vSolInBondingCurve * 2 * solPriceUsd)
      : wsQuote.liquidityUsd;
    liveQuote = { priceUsd: dynPriceUsd, marketCapUsd: dynMcUsd, liquidityUsd: dynLiqUsd };
  } else {
    const [onChainMap, dexMap] = await Promise.all([
      fetchOnChainBondingCurvePrices([ev.mint], getSolanaRpcUrl(), solPriceUsd),
      fetchLiveTokenPrices([ev.mint], preferredPools),
    ]);
    const chain = onChainMap.get(ev.mint);
    const dex = dexMap.get(ev.mint);
    if (chain && !chain.complete && chain.priceUsd > 0) {
      liveQuote = chain;
    } else if (dex && dex.priceUsd > 0) {
      liveQuote = dex;
    }
  }

  let anySold = false;
  for (const id of BOT_COMPETITOR_IDS) {
    const bot = arenaBots[id];
    const pos = bot.activePositions.get(ev.mint);
    if (!pos) continue;

    const trigger = evaluateMirrorSellTrigger({
      position: pos,
      walletAddress: ev.wallet,
      walletName: ev.walletName,
      solSold: ev.solAmount,
    });
    if (!trigger.shouldSell || trigger.sellFraction <= 0) continue;

    let sellPrice = pos.currentPriceUsd;
    let sellMc = pos.currentMcUsd;
    let sellLiq = pos.liquidityUsd || 4500;
    if (liveQuote && liveQuote.priceUsd > 0) {
      const check = validatePositionPriceTick(
        pos,
        { ...liveQuote, pairAddress: pos.poolAddress },
        nowMs
      );
      if (check.valid) {
        sellPrice = liveQuote.priceUsd;
        sellMc = liveQuote.marketCapUsd > 0 ? liveQuote.marketCapUsd : sellMc;
        sellLiq = liveQuote.liquidityUsd > 0 ? liveQuote.liquidityUsd : sellLiq;
      }
    }

    const soldSol = Number((pos.remainingSol * trigger.sellFraction).toFixed(4));
    if (soldSol <= 0) continue;

    const sellCost = computeRealisticExecutionCost({
      solAmount: soldSol,
      liquidityUsd: sellLiq,
      side: 'SELL',
      isStopLossExit: sellPrice < pos.entryPriceUsd,
      solPriceUsd,
    });
    const realizedExitPrice = sellPrice * sellCost.effectivePriceMult;
    const netPct = ((realizedExitPrice - pos.entryPriceUsd) / pos.entryPriceUsd) * 100;
    const pnlSol = Number((soldSol * (netPct / 100) - sellCost.totalFeeSol).toFixed(4));
    const exitReason = `${trigger.reason} · Slip ${(sellCost.slippagePct * 100).toFixed(1)}% + 1% DEX`;

    appendBotTradeRecord(bot, {
      id: `msell-${bot.botId}-${Date.now()}-${ev.mint.slice(0, 4)}`,
      timestamp: new Date().toISOString(),
      action: 'SELL',
      mint: ev.mint,
      ticker: pos.ticker,
      priceUsd: realizedExitPrice,
      mcUsd: sellMc,
      amountSol: soldSol,
      pnlSol,
      pnlPct: Number(netPct.toFixed(2)),
      feesSol: Number(sellCost.totalFeeSol.toFixed(4)),
      reason: exitReason,
      kols: pos.kols,
      terminalStage: pos.terminalStage,
    });
    if (bot.botId === DEFAULT_ACTIVE_BOT_ID) {
      updateMlBracketCalibration(pos.entryMcUsd, pnlSol);
    }
    schedulePaperSellSlippageCalibration({
      botId: bot.botId,
      mint: ev.mint,
      ticker: pos.ticker,
      poolAddress: pos.poolAddress,
      orderKind: 'AUTO_EXIT',
      exitReason,
      soldSol,
      liquidityUsd: sellLiq,
      quotedPriceUsdAtOrder: sellPrice,
      simulatedSlippagePct: sellCost.slippagePct,
      simulatedExitPriceUsd: realizedExitPrice,
    });

    if (trigger.sellFraction >= 0.99) {
      bot.activePositions.delete(ev.mint);
      const holdSeconds = Math.max(1, (nowMs - pos.openedAt) / 1000);
      if (
        BOT_COMPETITORS[bot.botId].hasPostMortem &&
        !(holdSeconds < 12 && /BREAKEVEN_SHIELD/i.test(exitReason))
      ) {
        void recordPostMortemLesson(bot, {
          mint: ev.mint,
          ticker: pos.ticker,
          terminalStage: pos.terminalStage,
          entryMcUsd: pos.entryMcUsd,
          exitMcUsd: sellMc,
          holdSeconds,
          pnlSol,
          pnlPct: Number(netPct.toFixed(2)),
          exitReason,
        });
      }
    } else {
      pos.remainingSol = Number((pos.remainingSol - soldSol).toFixed(4));
      pos.tp1Hit = true;
    }
    bot.lastDecisionNote = `Mirror Exit $${pos.ticker}: ${trigger.reason}`;
    getBotPortfolioState(bot);
    anySold = true;
  }

  if (anySold) {
    syncPumpPortalOpenPositionSubscriptions();
    persistPaperLedger();
  }
}

async function triggerFastCopyBuyForMint(ev: {
  mint: string;
  wallet: string;
  walletName: string;
  isTier1: boolean;
  solAmount: number;
  signalTsMs: number;
  signalPriceUsd?: number;
}): Promise<void> {
  if (!squadAutopilot || inFlightFastCopyMints.has(ev.mint)) return;
  inFlightFastCopyMints.add(ev.mint);
  try {
    const signals = webhookSignalsByMint.get(ev.mint) || [
      { wallet: ev.wallet, name: ev.walletName, solSpent: ev.solAmount, fromJ7Tracker: true },
    ];
    const fresh = await fetchSingleLiveToken(
      ev.mint,
      signals,
      buildMatrixDiscoveryTerminalFilters(getPrimaryBaselineBot().config.terminalFilters)
    );
    if (!fresh || fresh.priceUsd <= 0) return;

    const chaseCheck = evaluateFastCopyBuySignal({
      mint: ev.mint,
      walletAddress: ev.wallet,
      walletName: ev.walletName,
      isTier1: ev.isTier1,
      solSpent: ev.solAmount,
      signalTsMs: ev.signalTsMs,
      nowMs: Date.now(),
      signalPriceUsd: ev.signalPriceUsd,
      currentPriceUsd: fresh.priceUsd,
      walletQuality: walletRollingStats.get(ev.wallet) ?? null,
    });
    if (!chaseCheck.eligible) return;

    const idx = trenchFeed.findIndex((t) => t.mint === fresh.mint);
    if (idx !== -1) trenchFeed[idx] = fresh;
    else {
      trenchFeed.unshift(fresh);
      if (trenchFeed.length > 80) trenchFeed.pop();
    }

    let fastCopyNetworkLlmCalls = 0;
    const MAX_FAST_COPY_AI_CALLS = 2;
    const totalBots = BOT_COMPETITOR_IDS.length;
    const rotatedOffset = aiRoundRobinCursor % totalBots;
    for (let i = 0; i < totalBots; i++) {
      const id = BOT_COMPETITOR_IDS[(rotatedOffset + i) % totalBots];
      const bot = arenaBots[id];
      const { metrics } = getBotPortfolioState(bot);
      const maxOpen = Math.max(1, bot.config.maxOpenPositions ?? 4);
      if (
        bot.config.botPaused ||
        metrics.dailyKillSwitchTriggered ||
        bot.activePositions.size >= maxOpen ||
        bot.activePositions.has(fresh.mint) ||
        hasBotBoughtMintInSession(bot, fresh.mint) ||
        hasRecentTickerTrade(bot.tradeHistory, bot.activePositions.values(), fresh.ticker) ||
        !isCandidateAllowedForBot(id, fresh, bot.config)
      ) {
        continue;
      }
      if (!BOT_COMPETITORS[id].usesAi) {
        await evaluateBaselineBotCycle(bot, fresh);
      } else {
        const hasCachedEngineVerdict = Boolean(
          getCachedEngineMintDecision(bot.botId, fresh.mint)
        );
        if (
          hasCachedEngineVerdict ||
          (fastCopyNetworkLlmCalls < MAX_FAST_COPY_AI_CALLS &&
            freeLlmTracker.canAttempt() &&
            (await checkFreeLlmCached()))
        ) {
          const cycle = await evaluateAiBotCycle(bot, fresh);
          if (
            cycle &&
            cycle.provider.startsWith('FreeLLMAPI') &&
            !cycle.provider.includes('Cache Moteur')
          ) {
            fastCopyNetworkLlmCalls += 1;
          }
        }
      }
    }
  } catch (err) {
    console.error('[FastCopyBuy]', err);
  } finally {
    inFlightFastCopyMints.delete(ev.mint);
  }
}

async function handleKolTradeEvent(ev: {
  wallet: string;
  mint: string;
  side: 'BUY' | 'SELL';
  solAmount: number;
  at: number;
}): Promise<void> {
  if (!ev.mint || IGNORED_MINTS.has(ev.mint)) return;
  const known = walletDirectory.get(ev.wallet);
  if (!known) return;
  const isTier1 = tier1Wallets.some((w) => w.address === ev.wallet);
  const existingToken = trenchFeed.find((x) => x.mint === ev.mint);

  webhookTapeEvents.unshift({
    id: `kol-${ev.at}-${ev.wallet.slice(0, 4)}`,
    walletAddress: ev.wallet,
    walletName: known.name,
    side: ev.side,
    solAmount: Number(ev.solAmount.toFixed(2)),
    mint: ev.mint,
    ticker: existingToken?.ticker || ev.mint.slice(0, 6),
    mcUsd: existingToken?.marketCapUsd || 0,
    ageMinutes: existingToken?.ageMinutes || 1.0,
    timestamp: new Date(ev.at).toISOString(),
    isTier1,
  });
  if (webhookTapeEvents.length > 30) webhookTapeEvents.pop();

  if (ev.side === 'SELL') {
    await executeMirrorSellForKol({
      wallet: ev.wallet,
      walletName: known.name,
      mint: ev.mint,
      solAmount: ev.solAmount,
    });
    return;
  }

  const list = webhookSignalsByMint.get(ev.mint) || [];
  if (!list.some((s) => s.wallet === ev.wallet)) {
    list.push({
      wallet: ev.wallet,
      name: known.name,
      solSpent: Math.max(0.1, ev.solAmount),
      fromJ7Tracker: true,
    });
    webhookSignalsByMint.set(ev.mint, list);
    if (webhookSignalsByMint.size > 400) {
      const oldestKey = webhookSignalsByMint.keys().next().value;
      if (oldestKey) webhookSignalsByMint.delete(oldestKey);
    }
  }
  if (existingToken) {
    existingToken.kolSignals = list;
    existingToken.agentScore = Math.min(100, existingToken.agentScore + 12);
  }
  const existingReplay = replaySamples.find((s) => s.mint === ev.mint);
  if (existingReplay) {
    existingReplay.kolArrivals = existingReplay.kolArrivals || [];
    if (!existingReplay.kolArrivals.some((a) => a.wallet === ev.wallet)) {
      existingReplay.kolArrivals.push({ at: ev.at, wallet: ev.wallet });
    }
  }

  const decision = evaluateFastCopyBuySignal({
    mint: ev.mint,
    walletAddress: ev.wallet,
    walletName: known.name,
    isTier1,
    solSpent: ev.solAmount,
    signalTsMs: ev.at,
    nowMs: Date.now(),
    signalPriceUsd: existingToken?.priceUsd,
    walletQuality: walletRollingStats.get(ev.wallet) ?? null,
  });

  if (decision.eligible) {
    void triggerFastCopyBuyForMint({
      mint: ev.mint,
      wallet: ev.wallet,
      walletName: known.name,
      isTier1,
      solAmount: ev.solAmount,
      signalTsMs: ev.at,
      signalPriceUsd: existingToken?.priceUsd,
    });
  }
}

function getBotPortfolioState(bot: ArenaBotRuntime) {
  const todayPrefix = new Date().toISOString().slice(0, 10);
  const positionsArr = Array.from(bot.activePositions.values());
  const metrics = computePortfolioMetrics(bot.tradeHistory, positionsArr, bot.config, todayPrefix);

  if (metrics.dailyKillSwitchTriggered && !bot.config.botPaused) {
    bot.config.botPaused = true;
  }

  const unrealizedSol = positionsArr.reduce(
    (sum, p) => sum + p.remainingSol * (p.pnlPct / 100),
    0
  );
  const effectiveBalance = Number((metrics.solBalance + unrealizedSol).toFixed(4));
  const lastPt = bot.equityHistory[bot.equityHistory.length - 1];
  const elapsedMs = lastPt ? Date.now() - Date.parse(lastPt.time) : 999_999;
  if (!lastPt || Math.abs(lastPt.balanceSol - effectiveBalance) >= 0.0005 || elapsedMs >= 60_000) {
    const base = bot.config.initialCapitalSol || 2.0;
    bot.equityHistory.push({
      time: new Date().toISOString(),
      balanceSol: effectiveBalance,
      pnlPct: Number((((effectiveBalance - base) / base) * 100).toFixed(2)),
    });
    if (bot.equityHistory.length > 1440) bot.equityHistory.shift();
  }

  return {
    metrics,
    positionsArr,
    unrealizedSol: Number(unrealizedSol.toFixed(4)),
    effectiveBalance,
  };
}

function buildArenaBotSummary(bot: ArenaBotRuntime): ArenaBotSummary {
  const meta = BOT_COMPETITORS[bot.botId];
  const { metrics, positionsArr, unrealizedSol, effectiveBalance } = getBotPortfolioState(bot);
  const sells = bot.tradeHistory.filter((t) => t.action === 'SELL');
  const buys = bot.tradeHistory.filter((t) => t.action === 'BUY');
  const winsCount = sells.filter((t) => t.pnlSol > 0).length;
  const lossesCount = sells.length - winsCount;
  const totalFeesPaidSol = Number(
    bot.tradeHistory.reduce((sum, t) => sum + (t.feesSol || 0), 0).toFixed(4)
  );

  let status: ArenaBotSummary['status'] = 'ACTIVE';
  if (metrics.dailyKillSwitchTriggered) {
    status = 'KILL_SWITCH';
  } else if (bot.config.botPaused) {
    status = 'PAUSED_USER';
  } else if (meta.usesAi && bot.lastAiStatus === 'PAUSED_API_LIMIT') {
    status = 'PAUSED_API_LIMIT';
  }

  const startCap = bot.config.initialCapitalSol || 2.0;
  const totalPnlPct = Number((((effectiveBalance - startCap) / startCap) * 100).toFixed(2));

  return {
    botId: bot.botId,
    meta,
    status,
    solBalance: metrics.solBalance,
    unrealizedPnlSol: unrealizedSol,
    effectiveEquitySol: effectiveBalance,
    totalPnlSol: metrics.totalPnlSol,
    totalPnlPct,
    dailyDrawdownPct: metrics.dailyDrawdownPct,
    winratePct: metrics.winratePct,
    profitFactor: metrics.profitFactor,
    maxDrawdownPct: metrics.maxDrawdownPct,
    closedTradesCount: sells.length,
    winsCount,
    lossesCount,
    totalBuysCount: buys.length,
    activePositionsCount: positionsArr.length,
    totalFeesPaidSol,
    apiPausedCycles: bot.apiPausedCycles,
    apiPausedMinutesApprox: Math.round((bot.apiPausedCycles * 24) / 60),
    postMortemCount: bot.postMortemLessons.length,
    lastDecisionNote: bot.lastDecisionNote,
    equityHistory: bot.equityHistory.slice(-180),
    recentLessons: bot.postMortemLessons.slice(0, 12),
    metrics,
    positions: positionsArr,
    trades: [...bot.tradeHistory].reverse().slice(0, 250),
    rejectedCount: bot.rejectedTokens.length,
  };
}

let cachedOllamaStatus = { ok: false, checkedAt: 0 };
let cachedFreeLlmStatus = { ok: false, checkedAt: 0 };
const freeLlmTracker = new FreeLlmBackoffTracker();
let freeLlmSerialQueue: Promise<unknown> = Promise.resolve();
let lastFreeLlmCallAt = 0;

const SHARED_ENGINE_DECISION_TTL_MS = 120_000;
const engineMintDecisionCache = new Map<
  string,
  { at: number; decision: AiTradeDecision; modelUsed: string }
>();

const SHARED_POSTMORTEM_TTL_MS = 5 * 60_000;
const postMortemEngineMintCache = new Map<
  string,
  { at: number; rawText: string; modelUsed: string }
>();

function getCachedEngineMintDecision(
  slotOrEngineId: string,
  mint: string
): { decision: AiTradeDecision; modelUsed: string } | null {
  const key = `${slotOrEngineId}:${mint}`;
  const entry = engineMintDecisionCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > SHARED_ENGINE_DECISION_TTL_MS) {
    engineMintDecisionCache.delete(key);
    return null;
  }
  return entry;
}

function setCachedEngineMintDecision(
  slotOrEngineId: string,
  mint: string,
  decision: AiTradeDecision,
  modelUsed: string
): void {
  const key = `${slotOrEngineId}:${mint}`;
  engineMintDecisionCache.set(key, { at: Date.now(), decision, modelUsed });
  if (engineMintDecisionCache.size > 240) {
    const oldest = engineMintDecisionCache.keys().next().value;
    if (oldest) engineMintDecisionCache.delete(oldest);
  }
}

function enqueueFreeLlmTask<T>(fn: () => Promise<T>): Promise<T> {
  const next = freeLlmSerialQueue.then(async () => {
    const gapMs = Date.now() - lastFreeLlmCallAt;
    if (lastFreeLlmCallAt > 0 && gapMs < 2200) {
      await new Promise((r) => setTimeout(r, 2200 - gapMs));
    }
    try {
      return await fn();
    } finally {
      lastFreeLlmCallAt = Date.now();
    }
  });
  freeLlmSerialQueue = next.catch(() => undefined);
  return next;
}

async function pingLocalOllama(): Promise<boolean> {
  const baseUrl = getPrimaryBaselineBot().config.ollamaUrl.replace(/\/api\/generate$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 700);
  try {
    const r = await fetch(`${baseUrl}/api/tags`, { signal: controller.signal });
    return r.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function checkOllamaCached(force = false): Promise<boolean> {
  const now = Date.now();
  if (!force && now - cachedOllamaStatus.checkedAt < 30_000) {
    return cachedOllamaStatus.ok;
  }
  const ok = await pingLocalOllama();
  cachedOllamaStatus = { ok, checkedAt: now };
  return ok;
}

async function checkFreeLlmCached(force = false): Promise<boolean> {
  const now = Date.now();
  if (!force && !freeLlmTracker.canAttempt(now)) {
    cachedFreeLlmStatus = { ok: false, checkedAt: now };
    return false;
  }
  if (!force && now - cachedFreeLlmStatus.checkedAt < 120_000) {
    return cachedFreeLlmStatus.ok;
  }
  const cfg = getFreeLlmConfig();
  const res = await pingFreeLlmApi(cfg);
  const modelsRouteMissing = res.statusCode === 404 || res.statusCode === 405;
  const isOnline = res.reachable || modelsRouteMissing;
  if (isOnline) {
    freeLlmTracker.recordSuccess(now);
    for (const id of BOT_COMPETITOR_IDS) {
      if (BOT_COMPETITORS[id].usesAi && arenaBots[id].lastAiStatus === 'PAUSED_API_LIMIT') {
        arenaBots[id].lastAiStatus = 'ACTIVE';
      }
    }
  } else {
    freeLlmTracker.recordFailure(res.error || 'FreeLLMAPI injoignable', res.statusCode ?? null, now);
  }
  cachedFreeLlmStatus = { ok: isOnline, checkedAt: now };
  return isOnline;
}

async function recordPostMortemLesson(
  bot: ArenaBotRuntime,
  params: {
    mint: string;
    ticker: string;
    terminalStage?: ActivePosition['terminalStage'];
    dexId?: string;
    entryMcUsd: number;
    exitMcUsd: number;
    holdSeconds: number;
    pnlSol: number;
    pnlPct: number;
    exitReason: string;
  }
): Promise<void> {
  if (!BOT_COMPETITORS[bot.botId].hasPostMortem) return;

  const entryReasoning = bot.entryReasoningByMint.get(params.mint);
  const engineId = resolveBotEngineId(bot.botId);
  const pmCacheKey = `${engineId}:${params.mint}`;
  const cachedPm = postMortemEngineMintCache.get(pmCacheKey);
  let rawText = '';
  let provider = 'Post-Mortem Quant (Local Économe)';

  if (cachedPm && Date.now() - cachedPm.at <= SHARED_POSTMORTEM_TTL_MS) {
    rawText = cachedPm.rawText;
    provider = `FreeLLMAPI (Cache Moteur · ${cachedPm.modelUsed})`;
  } else if (
    shouldQueryPostMortemLlm(params) &&
    freeLlmTracker.canAttempt() &&
    (await checkFreeLlmCached())
  ) {
    const cfg = getFreeLlmConfig();
    const promptMessages = buildPostMortemPrompt({
      botId: bot.botId,
      ticker: params.ticker,
      stage: params.terminalStage,
      dexId: params.dexId,
      entryMcUsd: params.entryMcUsd,
      exitMcUsd: params.exitMcUsd,
      holdSeconds: params.holdSeconds,
      pnlSol: params.pnlSol,
      pnlPct: params.pnlPct,
      exitReason: params.exitReason,
      entryReasoning,
    });
    const chatRes = await enqueueFreeLlmTask(() =>
      requestFreeLlmChat(cfg, promptMessages, {
        temperature: 0.2,
        timeoutMs: 8500,
        tracker: freeLlmTracker,
      })
    );
    if (chatRes.ok) {
      rawText = chatRes.content;
      provider = `FreeLLMAPI (${chatRes.modelUsed})`;
      cachedFreeLlmStatus = { ok: true, checkedAt: Date.now() };
      postMortemEngineMintCache.set(pmCacheKey, {
        at: Date.now(),
        rawText,
        modelUsed: chatRes.modelUsed,
      });
      if (postMortemEngineMintCache.size > 100) {
        const oldest = postMortemEngineMintCache.keys().next().value;
        if (oldest) postMortemEngineMintCache.delete(oldest);
      }
    } else {
      cachedFreeLlmStatus = { ok: false, checkedAt: Date.now() };
    }
  }

  const lesson = parseAiPostMortemLesson(rawText, {
    botId: bot.botId,
    mint: params.mint,
    ticker: params.ticker,
    terminalStage: params.terminalStage,
    dexId: params.dexId,
    entryMcUsd: params.entryMcUsd,
    exitMcUsd: params.exitMcUsd,
    holdSeconds: params.holdSeconds,
    pnlSol: params.pnlSol,
    pnlPct: params.pnlPct,
    exitReason: params.exitReason,
    provider,
  });

  bot.postMortemLessons.unshift(lesson);
  if (bot.postMortemLessons.length > 80) {
    bot.postMortemLessons.pop();
  }
  bot.lastDecisionNote = `Post-Mortem $${lesson.ticker} (${lesson.outcome}): ${lesson.nextRule}`;
  persistPaperLedger();
}

async function syncLivePositionPrices(urgent = false): Promise<string[]> {
  if (inFlightPriceSync) {
    if (urgent) pendingFastPriceSync = true;
    return inFlightPriceSync;
  }
  inFlightPriceSync = (async () => {
    const allMintsSet = new Set<string>();
    const preferredPools = new Map<string, string>();
    for (const id of BOT_COMPETITOR_IDS) {
      for (const [mint, pos] of arenaBots[id].activePositions.entries()) {
        allMintsSet.add(mint);
        if (pos.poolAddress && !preferredPools.has(mint)) {
          preferredPools.set(mint, pos.poolAddress);
        }
      }
    }

    const mints = Array.from(allMintsSet);
    if (mints.length === 0) return [];

    await refreshLiveSolUsdPrice(false);
    const nowMs = Date.now();
    const solPriceUsd = getEffectiveSolPriceUsd();
    const livePrices = new Map<
      string,
      { priceUsd: number; marketCapUsd: number; liquidityUsd: number; pairAddress?: string }
    >();

    // 1. Sub-second PumpPortal tokenTrade WS ticks (< 2.5s) normalized against live SOL/USD
    const needRpcOrDex: string[] = [];
    for (const m of mints) {
      const ws = pumpPortalLiveQuotes.get(m);
      if (ws && nowMs - ws.at <= 2_500 && ws.priceUsd > 0) {
        const dynMcUsd = ws.marketCapSol ? Math.round(ws.marketCapSol * solPriceUsd) : ws.marketCapUsd;
        const dynPriceUsd = ws.marketCapSol ? dynMcUsd / 1_000_000_000 : ws.priceUsd;
        const dynLiqUsd = ws.vSolInBondingCurve
          ? Math.round(ws.vSolInBondingCurve * 2 * solPriceUsd)
          : ws.liquidityUsd;
        livePrices.set(m, {
          priceUsd: dynPriceUsd,
          marketCapUsd: dynMcUsd,
          liquidityUsd: dynLiqUsd,
          pairAddress: preferredPools.get(m),
        });
      } else {
        needRpcOrDex.push(m);
      }
    }

    // 2. Direct Solana RPC Bonding Curve reserve decode (~200ms) for Pump.fun pools
    const onChainQuotes =
      needRpcOrDex.length > 0
        ? await fetchOnChainBondingCurvePrices(needRpcOrDex, getSolanaRpcUrl(), solPriceUsd)
        : new Map();
    const needDexMints: string[] = [];
    for (const m of needRpcOrDex) {
      const chain = onChainQuotes.get(m);
      if (chain && !chain.complete && chain.priceUsd > 0) {
        livePrices.set(m, {
          priceUsd: chain.priceUsd,
          marketCapUsd: chain.marketCapUsd,
          liquidityUsd: chain.liquidityUsd,
          pairAddress: preferredPools.get(m),
        });
      } else {
        needDexMints.push(m);
      }
    }

    // 3. DexScreener REST fallback for graduated PumpSwap/Raydium/Meteora pools (throttled >= 2s when any exist)
    const shouldPollDex =
      needDexMints.length > 0 &&
      (nowMs - lastDexExitPollMs >= 2_000 || needDexMints.some((m) => !onChainQuotes.has(m)));
    if (shouldPollDex) {
      lastDexExitPollMs = nowMs;
      const dexPrices = await fetchLiveTokenPrices(needDexMints, preferredPools);
      for (const [m, q] of dexPrices.entries()) {
        livePrices.set(m, q);
      }
    }

    const events: string[] = [];
    const replayUpdatedMintsThisTick = new Set<string>();
    const postMortemQueue: Array<{
      bot: ArenaBotRuntime;
      payload: Parameters<typeof recordPostMortemLesson>[1];
    }> = [];

    for (const id of BOT_COMPETITOR_IDS) {
      const bot = arenaBots[id];
      let botHadEvent = false;

      for (const [mint, pos] of Array.from(bot.activePositions.entries())) {
        const live = livePrices.get(mint);
        let tickValid = false;
        if (!live || live.priceUsd <= 0) {
          pos.stalePriceMisses = (pos.stalePriceMisses ?? 0) + 1;
        } else {
          const tickCheck = validatePositionPriceTick(pos, live, nowMs);
          if (!tickCheck.valid) {
            pos.stalePriceMisses = (pos.stalePriceMisses ?? 0) + 1;
          } else {
            tickValid = true;
            pos.stalePriceMisses = 0;
            if (live.liquidityUsd > 0) {
              pos.liquidityUsd = live.liquidityUsd;
            }
            if (live.pairAddress && live.pairAddress !== pos.poolAddress && live.liquidityUsd >= 1000) {
              pos.poolAddress = live.pairAddress;
            }
          }
        }

        const deadRug = evaluateDeadPoolRugExit(pos, tickValid ? live : undefined, nowMs);
        if (deadRug.triggered) {
          const soldSol = Number(pos.remainingSol.toFixed(4));
          const sellCost = computeRealisticExecutionCost({
            solAmount: soldSol,
            liquidityUsd: Math.max(1500, (tickValid ? live?.liquidityUsd : pos.liquidityUsd) || 1500),
            side: 'SELL',
            isStopLossExit: true,
            solPriceUsd,
          });
          const realizedExitPrice = deadRug.forcedPriceUsd * sellCost.effectivePriceMult;
          const netPct = ((realizedExitPrice - pos.entryPriceUsd) / pos.entryPriceUsd) * 100;
          const pnlSol = Number((soldSol * (netPct / 100) - sellCost.totalFeeSol).toFixed(4));
          const exitMcUsd = (tickValid ? live?.marketCapUsd : pos.currentMcUsd) ?? 0;

          appendBotTradeRecord(bot, {
            id: `sell-${bot.botId}-${Date.now()}-${mint.slice(0, 4)}`,
            timestamp: new Date().toISOString(),
            action: 'SELL',
            mint,
            ticker: pos.ticker,
            priceUsd: realizedExitPrice,
            mcUsd: exitMcUsd,
            amountSol: soldSol,
            pnlSol,
            pnlPct: Number(netPct.toFixed(2)),
            feesSol: Number(sellCost.totalFeeSol.toFixed(4)),
            reason: deadRug.reason,
            kols: pos.kols,
            terminalStage: pos.terminalStage,
          });
          if (bot.botId === DEFAULT_ACTIVE_BOT_ID) {
            updateMlBracketCalibration(pos.entryMcUsd, pnlSol);
          }
          schedulePaperSellSlippageCalibration({
            botId: bot.botId,
            mint,
            ticker: pos.ticker,
            poolAddress: pos.poolAddress,
            orderKind: 'RUG_DEAD_POOL',
            exitReason: deadRug.reason,
            soldSol,
            liquidityUsd: Math.max(1500, (tickValid ? live?.liquidityUsd : pos.liquidityUsd) || 1500),
            quotedPriceUsdAtOrder: deadRug.forcedPriceUsd,
            simulatedSlippagePct: sellCost.slippagePct,
            simulatedExitPriceUsd: realizedExitPrice,
          });
          bot.activePositions.delete(mint);
          syncPumpPortalOpenPositionSubscriptions();
          botHadEvent = true;
          events.push(`[${BOT_COMPETITORS[bot.botId].shortName}] ${pos.ticker}: ${deadRug.reason}`);

          const holdSeconds = Math.max(1, (nowMs - pos.openedAt) / 1000);
          if (
            BOT_COMPETITORS[bot.botId].hasPostMortem &&
            !(holdSeconds < 12 && /BREAKEVEN_SHIELD/i.test(deadRug.reason))
          ) {
            postMortemQueue.push({
              bot,
              payload: {
                mint,
                ticker: pos.ticker,
                terminalStage: pos.terminalStage,
                entryMcUsd: pos.entryMcUsd,
                exitMcUsd,
                holdSeconds,
                pnlSol,
                pnlPct: Number(netPct.toFixed(2)),
                exitReason: deadRug.reason,
              },
            });
          }
          continue;
        }

        if (!live || live.priceUsd <= 0 || !tickValid) continue;

        const newPrice = live.priceUsd;
        const newMc =
          live.marketCapUsd > 0
            ? live.marketCapUsd
            : Math.round(pos.entryMcUsd * (newPrice / pos.entryPriceUsd));
        const mult = pos.entryPriceUsd > 0 ? newPrice / pos.entryPriceUsd : 1;

        pos.currentPriceUsd = newPrice;
        pos.currentMcUsd = newMc;
        pos.pnlPct = Number(((mult - 1) * 100).toFixed(2));
        pos.peakPnlPct = Math.max(pos.peakPnlPct ?? pos.pnlPct, pos.pnlPct);

        if (!replayUpdatedMintsThisTick.has(mint)) {
          replayUpdatedMintsThisTick.add(mint);
          const existingSample = replaySamples.find((s) => s.mint === mint);
          if (existingSample) {
            const lastPt = existingSample.priceSamples[existingSample.priceSamples.length - 1];
            if (!lastPt || nowMs - lastPt.t >= 8_000) {
              existingSample.priceSamples.push({ t: nowMs, priceUsd: newPrice, mcUsd: newMc });
              if (existingSample.priceSamples.length > 60) existingSample.priceSamples.shift();
            }
            existingSample.peakMcUsd = Math.max(existingSample.peakMcUsd, newMc);
            existingSample.minMcUsd = Math.min(existingSample.minMcUsd, newMc);
            existingSample.finalMcUsd = newMc;
          }
        }

        const exit = evaluatePositionExits(pos, newPrice, newMc, nowMs, bot.config);
        if (exit.type !== 'NONE') {
          const soldSol = Number((pos.remainingSol * exit.sellFraction).toFixed(4));
          const sellCost = computeRealisticExecutionCost({
            solAmount: soldSol,
            liquidityUsd: pos.liquidityUsd || 4500,
            side: 'SELL',
            isStopLossExit: exit.type === 'BOT_STOP_LOSS',
            solPriceUsd,
          });
          const realizedExitPrice = newPrice * sellCost.effectivePriceMult;
          const netPct = ((realizedExitPrice - pos.entryPriceUsd) / pos.entryPriceUsd) * 100;
          const pnlSol = Number((soldSol * (netPct / 100) - sellCost.totalFeeSol).toFixed(4));
          const totalFeesRounded = Number(sellCost.totalFeeSol.toFixed(4));
          const exitReason = `${exit.reason} · Slip ${(sellCost.slippagePct * 100).toFixed(1)}% + 1% DEX`;

          appendBotTradeRecord(bot, {
            id: `sell-${bot.botId}-${Date.now()}-${mint.slice(0, 4)}`,
            timestamp: new Date().toISOString(),
            action: 'SELL',
            mint,
            ticker: pos.ticker,
            priceUsd: realizedExitPrice,
            mcUsd: newMc,
            amountSol: soldSol,
            pnlSol,
            pnlPct: Number(netPct.toFixed(2)),
            feesSol: totalFeesRounded,
            reason: exitReason,
            kols: pos.kols,
            terminalStage: pos.terminalStage,
          });
          if (bot.botId === DEFAULT_ACTIVE_BOT_ID) {
            updateMlBracketCalibration(pos.entryMcUsd, pnlSol);
          }
          schedulePaperSellSlippageCalibration({
            botId: bot.botId,
            mint,
            ticker: pos.ticker,
            poolAddress: pos.poolAddress,
            orderKind: 'AUTO_EXIT',
            exitReason,
            soldSol,
            liquidityUsd: pos.liquidityUsd || 4500,
            quotedPriceUsdAtOrder: newPrice,
            simulatedSlippagePct: sellCost.slippagePct,
            simulatedExitPriceUsd: realizedExitPrice,
          });

          if (exit.sellFraction >= 0.99) {
            bot.activePositions.delete(mint);
            syncPumpPortalOpenPositionSubscriptions();
            const holdSeconds = Math.max(1, (nowMs - pos.openedAt) / 1000);
            if (
              BOT_COMPETITORS[bot.botId].hasPostMortem &&
              !(holdSeconds < 12 && /BREAKEVEN_SHIELD/i.test(exitReason))
            ) {
              postMortemQueue.push({
                bot,
                payload: {
                  mint,
                  ticker: pos.ticker,
                  terminalStage: pos.terminalStage,
                  entryMcUsd: pos.entryMcUsd,
                  exitMcUsd: newMc,
                  holdSeconds,
                  pnlSol,
                  pnlPct: Number(netPct.toFixed(2)),
                  exitReason,
                },
              });
            }
          } else {
            pos.remainingSol = Number((pos.remainingSol - soldSol).toFixed(4));
            pos.tp1Hit = true;
          }
          botHadEvent = true;
          events.push(`[${BOT_COMPETITORS[bot.botId].shortName}] ${pos.ticker}: ${exit.reason}`);
        }
      }

      getBotPortfolioState(bot);
      if (botHadEvent && bot.botId !== DEFAULT_ACTIVE_BOT_ID) {
        bot.learningState = runSelfLearningCycle({
          activeConfig: bot.config,
          trades: bot.tradeHistory,
          replaySamples,
          trainingCyclesPrev: Math.max(0, bot.learningState.trainingCycles - 1),
          autoEvolveEnabled: false,
          evolutionLog,
          rejected: bot.rejectedTokens,
          serverStartedAt,
        });
      }
    }

    if (events.length > 0) {
      const base = getPrimaryBaselineBot();
      base.learningState = runSelfLearningCycle({
        activeConfig: base.config,
        trades: base.tradeHistory,
        replaySamples,
        trainingCyclesPrev: Math.max(0, base.learningState.trainingCycles - 1),
        autoEvolveEnabled,
        aiProviderUsed: base.learningState.aiProviderUsed,
        evolutionLog,
        rejected: base.rejectedTokens,
        serverStartedAt,
      });
      persistPaperLedger();
      if (replaySamples.length >= 3) {
        void executeSelfLearningTraining(false);
      }
    }

    if (postMortemQueue.length > 0) {
      void (async () => {
        for (const item of postMortemQueue) {
          await recordPostMortemLesson(item.bot, item.payload);
          await new Promise((r) => setTimeout(r, 900));
        }
      })();
    }

    return events;
  })();

  try {
    return await inFlightPriceSync;
  } finally {
    inFlightPriceSync = null;
    if (pendingFastPriceSync) {
      pendingFastPriceSync = false;
      void syncLivePositionPrices(false).catch((err) => console.error('[FastPriceSyncRetry]', err));
    }
  }
}

async function syncLiveMarketData(force = false): Promise<void> {
  const now = Date.now();
  if (!force && trenchFeed.length > 0 && now - lastMarketSyncMs < 20_000) {
    return;
  }
  if (inFlightMarketSync) {
    return inFlightMarketSync;
  }

  inFlightMarketSync = (async () => {
    try {
      await refreshLiveSolUsdPrice(false);
      const baseCfg = getPrimaryBaselineBot().config;
      const discoveryFilters = buildMatrixDiscoveryTerminalFilters(baseCfg.terminalFilters);
      const tier1Set = new Set(tier1Wallets.map((w) => w.address));
      const snapshot = await fetchLiveMarketSnapshot({
        walletDirectory,
        tier1Addresses: tier1Set,
        existingSignalsByMint: webhookSignalsByMint,
        terminalFilters: discoveryFilters,
      });

      if (snapshot.tokens.length > 0) {
        trenchFeed = snapshot.tokens.map((t) => ({
          ...t,
          terminalStage: classifyTerminalToken(t, discoveryFilters).stage,
        }));
        replaySamples = updateReplaySamples(replaySamples, trenchFeed, Date.now());
      }

      const previousTape = [...walletTapeFeed];
      const merged = [...webhookTapeEvents, ...snapshot.trades, ...previousTape];
      const seen = new Set<string>();
      const deduped: WalletTradeEvent[] = [];
      for (const ev of merged) {
        if (seen.has(ev.id)) continue;
        seen.add(ev.id);
        deduped.push(ev);
      }
      deduped.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
      walletTapeFeed.length = 0;
      walletTapeFeed.push(...deduped.slice(0, 45));

      liveStatus = {
        ...snapshot.status,
        realTokensCount: trenchFeed.length,
        realTradesCount: walletTapeFeed.length,
        pumpPortalConnected,
        heliusConfigured,
      };
      lastMarketSyncMs = Date.now();
      const base = getPrimaryBaselineBot();
      base.learningState = {
        ...base.learningState,
        totalReplayTokens: replaySamples.length,
        totalPricePoints: replaySamples.reduce((s, r) => s + r.priceSamples.length, 0),
      };
      if (snapshot.tokens.length > 0) {
        persistPaperLedger();
      }
    } finally {
      inFlightMarketSync = null;
    }
  })();

  return inFlightMarketSync;
}

function isCandidateAllowedForBot(
  botId: BotSlotId,
  token: TrenchToken,
  config: TraderConfig
): boolean {
  const filters = cloneTerminalFilters(config.terminalFilters);
  if (resolveBotEngineId(botId) === 'ai_pump_free') {
    if (!isPumpEcosystemPool(token)) return false;
    if (filters.hideMayhemMode && token.mayhemMode) return false;
    const maxCap = filters.migrated.maxMarketCapUsd > 0 ? filters.migrated.maxMarketCapUsd : 500_000;
    if (token.marketCapUsd > maxCap) return false;
    return true;
  }
  if (filters.strictOnly === false) {
    return token.ageMinutes <= config.maxTokenAgeMinutes;
  }
  return classifyTerminalToken(token, filters).matched;
}

function findNextCandidateForBot(
  bot: ArenaBotRuntime,
  allowReevaluation = false
): TrenchToken | undefined {
  const unseen = trenchFeed.find(
    (t) =>
      !bot.activePositions.has(t.mint) &&
      !hasBotBoughtMintInSession(bot, t.mint) &&
      !hasRecentTickerTrade(bot.tradeHistory, bot.activePositions.values(), t.ticker) &&
      !hasBotRecentlyEvaluatedMint(
        bot,
        t.mint,
        classifyTerminalToken(t, bot.config.terminalFilters).stage
      ) &&
      isCandidateAllowedForBot(bot.botId, t, bot.config)
  );
  if (unseen || !allowReevaluation) return unseen;

  return trenchFeed.find(
    (t) =>
      !bot.activePositions.has(t.mint) &&
      !hasBotBoughtMintInSession(bot, t.mint) &&
      !hasRecentTickerTrade(bot.tradeHistory, bot.activePositions.values(), t.ticker) &&
      isCandidateAllowedForBot(bot.botId, t, bot.config)
  );
}

async function resolveFresherOnChainEntryQuote(token: TrenchToken): Promise<LivePriceQuote | null> {
  const nowMs = Date.now();
  const solPriceUsd = getEffectiveSolPriceUsd();
  const ws = pumpPortalLiveQuotes.get(token.mint);
  if (ws && nowMs - ws.at <= 3_500 && ws.priceUsd > 0) {
    const dynMcUsd = ws.marketCapSol ? Math.round(ws.marketCapSol * solPriceUsd) : ws.marketCapUsd;
    const dynPriceUsd = ws.marketCapSol ? dynMcUsd / 1_000_000_000 : ws.priceUsd;
    const dynLiqUsd = ws.vSolInBondingCurve
      ? Math.round(ws.vSolInBondingCurve * 2 * solPriceUsd)
      : ws.liquidityUsd;
    return {
      priceUsd: dynPriceUsd,
      marketCapUsd: dynMcUsd,
      liquidityUsd: dynLiqUsd,
      pairAddress: token.poolAddress,
    };
  }

  if (!isTokenMigratedPool(token)) {
    const onChainQuotes = await fetchOnChainBondingCurvePrices(
      [token.mint],
      getSolanaRpcUrl(),
      solPriceUsd
    ).catch(() => new Map());
    const chain = onChainQuotes.get(token.mint);
    if (chain && !chain.complete && chain.priceUsd > 0) {
      return {
        priceUsd: chain.priceUsd,
        marketCapUsd: chain.marketCapUsd,
        liquidityUsd: chain.liquidityUsd,
        pairAddress: token.poolAddress,
      };
    }
  }

  return null;
}

async function verifyCandidateLiveAndAntiSybil(
  bot: ArenaBotRuntime,
  candidate: TrenchToken,
  targetSolHint?: number
): Promise<{ ok: boolean; token: TrenchToken; jupiter?: JupiterRoundTripResult; reason?: string }> {
  const fresh = await fetchSingleLiveToken(
    candidate.mint,
    candidate.kolSignals,
    bot.config.terminalFilters
  );
  if (!fresh || fresh.priceUsd <= 0 || fresh.liquidityUsd < 1500) {
    return {
      ok: false,
      token: candidate,
      reason: 'Cotation live indisponible ou liquidité asséchée (< $1,500) au moment de l’achat',
    };
  }

  if (candidate.rugChecked === true && fresh.rugChecked !== true) {
    // Do NOT overwrite an already-audited trenchFeed entry with a temporary RugCheck 429/miss
    const idx = trenchFeed.findIndex((t) => t.mint === fresh.mint);
    if (idx !== -1) {
      trenchFeed[idx] = {
        ...trenchFeed[idx],
        priceUsd: fresh.priceUsd,
        marketCapUsd: fresh.marketCapUsd,
        liquidityUsd: fresh.liquidityUsd,
        volume5mUsd: fresh.volume5mUsd,
        volume1hUsd: fresh.volume1hUsd,
        volume24hUsd: fresh.volume24hUsd,
        buys5m: fresh.buys5m,
        sells5m: fresh.sells5m,
        priceChange5mPct: fresh.priceChange5mPct,
        poolAddress: fresh.poolAddress || trenchFeed[idx].poolAddress,
      };
    }
    return {
      ok: false,
      token: candidate,
      reason: 'RugCheck temporairement indisponible au rafraîchissement live',
    };
  }

  // Update shared trenchFeed snapshot so other bots in the round don't evaluate stale prices
  const idx = trenchFeed.findIndex((t) => t.mint === fresh.mint);
  if (idx !== -1) {
    trenchFeed[idx] = fresh;
  }

  if (
    candidate.poolAddress &&
    fresh.poolAddress &&
    candidate.poolAddress !== fresh.poolAddress &&
    candidate.marketCapUsd > 0 &&
    fresh.marketCapUsd > candidate.marketCapUsd * 2.0
  ) {
    return {
      ok: false,
      token: fresh,
      reason: `Migration/changement de pool détecté ($${Math.round(candidate.marketCapUsd / 1000)}k -> $${Math.round(fresh.marketCapUsd / 1000)}k) — entrée bloquée`,
    };
  }

  const cluster = await checkCommonFunderCluster(
    fresh.mint,
    fresh.topHolderOwners || candidate.topHolderOwners || []
  );
  if (cluster.suspicious) {
    return {
      ok: false,
      token: fresh,
      reason: cluster.reason || 'Cluster Sybil / Funder commun détecté sur les top holders',
    };
  }

  const jupiter = await checkJupiterRoundTrip({
    mint: fresh.mint,
    solAmount: Math.max(0.05, targetSolHint ?? (bot.config.initialCapitalSol * (bot.config.maxPositionPct / 100)) * 0.6),
    isMigrated: isTokenMigratedPool(fresh),
  });
  if (jupiter.status === 'VETO') {
    return {
      ok: false,
      token: fresh,
      jupiter,
      reason: jupiter.reason || 'Rejeté par simulation aller-retour Jupiter',
    };
  }

  return { ok: true, token: fresh, jupiter };
}

async function evaluateBaselineBotCycle(
  bot: ArenaBotRuntime,
  candidate: TrenchToken
): Promise<SquadCycleReport> {
  const stageInfo = classifyTerminalToken(candidate, bot.config.terminalFilters);
  bot.evaluatedLiveStages.set(candidate.mint, stageInfo.stage);
  bot.evaluatedLiveMints.set(candidate.mint, Date.now());
  pruneBotEvaluatedMints(bot);

  const { metrics } = getBotPortfolioState(bot);
  let effectiveCandidate = candidate;
  let effectiveStageInfo = stageInfo;
  let verdict = evaluateFiveAgentSquad(
    effectiveCandidate,
    bot.config,
    metrics,
    bot.activePositions.has(effectiveCandidate.mint),
    undefined,
    getEffectiveSolPriceUsd()
  );

  let liveGuardVeto: string | null = null;
  let liveJupiter: JupiterRoundTripResult | undefined;
  if (verdict.approved) {
    const liveCheck = await verifyCandidateLiveAndAntiSybil(bot, effectiveCandidate, verdict.allocatedSol);
    effectiveCandidate = liveCheck.token;
    liveJupiter = liveCheck.jupiter;
    effectiveStageInfo = classifyTerminalToken(effectiveCandidate, bot.config.terminalFilters);
    if (!liveCheck.ok) {
      liveGuardVeto = liveCheck.reason || 'Rejet vérification live/Sybil';
    } else {
      verdict = evaluateFiveAgentSquad(
        effectiveCandidate,
        bot.config,
        metrics,
        bot.activePositions.has(effectiveCandidate.mint),
        undefined,
        getEffectiveSolPriceUsd()
      );
      if (!verdict.approved) {
        liveGuardVeto =
          verdict.steps.find((s) => s.verdict === 'VETO')?.summary ||
          'Rejeté après rafraîchissement live';
      } else if (effectiveCandidate.poolAddress) {
        const candles = await fetchPoolOhlcvCandles(effectiveCandidate.poolAddress).catch(() => []);
        const ohlcv = analyzeOhlcvMomentum(candles);
        if (ohlcv?.isFallingKnife) {
          liveGuardVeto = `Chute libre 1m OHLCV (${ohlcv.summary})`;
        }
      }
    }
  }

  if (verdict.approved && !liveGuardVeto) {
    const fresherQuote = await resolveFresherOnChainEntryQuote(effectiveCandidate);
    const entryFreshness = validateBuyEntryPriceFreshness({
      quotedPriceUsd: effectiveCandidate.priceUsd,
      quotedMarketCapUsd: effectiveCandidate.marketCapUsd,
      quotedLiquidityUsd: effectiveCandidate.liquidityUsd,
      fresherOnChainQuote: fresherQuote,
    });
    if (!entryFreshness.valid) {
      liveGuardVeto = entryFreshness.reason || 'Prix on-chain trop décalé vs DexScreener avant achat';
    } else {
      effectiveCandidate = {
        ...effectiveCandidate,
        priceUsd: entryFreshness.effectivePriceUsd,
        marketCapUsd: entryFreshness.effectiveMarketCapUsd,
        liquidityUsd: entryFreshness.effectiveLiquidityUsd,
      };
    }
  }

  let outcome: SquadCycleReport['outcome'] = 'VETOED';

  if (verdict.approved && !liveGuardVeto) {
    const buyCost = computeRealisticExecutionCost({
      solAmount: verdict.allocatedSol,
      liquidityUsd: effectiveCandidate.liquidityUsd,
      side: 'BUY',
      solPriceUsd: getEffectiveSolPriceUsd(),
    });
    const effectiveSlippagePct =
      liveJupiter?.status === 'OK'
        ? Number(Math.max(buyCost.slippagePct, liveJupiter.buyPriceImpactPct / 100 + 0.008).toFixed(4))
        : buyCost.slippagePct;
    const execPrice = effectiveCandidate.priceUsd * (1 + effectiveSlippagePct);
    const netInvested = Number(Math.max(0.01, verdict.allocatedSol - buyCost.totalFeeSol).toFixed(4));
    const buyFeeRounded = Number(buyCost.totalFeeSol.toFixed(4));
    bot.activePositions.set(effectiveCandidate.mint, {
      mint: effectiveCandidate.mint,
      ticker: effectiveCandidate.ticker,
      name: effectiveCandidate.name,
      poolAddress: effectiveCandidate.poolAddress,
      entryPriceUsd: execPrice,
      currentPriceUsd: execPrice,
      entryMcUsd: effectiveCandidate.marketCapUsd,
      currentMcUsd: effectiveCandidate.marketCapUsd,
      investedSol: netInvested,
      remainingSol: netInvested,
      liquidityUsd: effectiveCandidate.liquidityUsd,
      pnlPct: 0,
      tp1Hit: false,
      botStopLossPct: verdict.botStopLossPct,
      score: effectiveCandidate.agentScore,
      kols: effectiveCandidate.kolSignals.map((k) => k.name),
      kolAddresses: effectiveCandidate.kolSignals.map((k) => k.wallet),
      jupiterTokenAmountRaw: liveJupiter?.status === 'OK' ? liveJupiter.outTokenAmountRaw : undefined,
      openedAt: Date.now(),
      exitPlan: `TP1 ${bot.config.tp1Multiple}x (${bot.config.tp1SellPct}%) -> TP2 $${Math.round(bot.config.tp2TargetMcUsd / 1000)}k MC`,
      terminalStage: effectiveStageInfo.stage,
    });
    syncPumpPortalOpenPositionSubscriptions();
    appendBotTradeRecord(bot, {
      id: `sq-buy-${bot.botId}-${Date.now()}`,
      timestamp: new Date().toISOString(),
      action: 'BUY',
      mint: effectiveCandidate.mint,
      ticker: effectiveCandidate.ticker,
      priceUsd: execPrice,
      mcUsd: effectiveCandidate.marketCapUsd,
      amountSol: netInvested,
      pnlSol: 0,
      pnlPct: 0,
      feesSol: buyFeeRounded,
      reason: `[${effectiveStageInfo.stage}] SQUAD_${verdict.convictionTier} (${verdict.allocationPct}% · Slip ${(effectiveSlippagePct * 100).toFixed(1)}%${liveJupiter?.status === 'OK' ? ` [Jup A/R ${liveJupiter.roundTripLossPct.toFixed(1)}%]` : ''} + 1% DEX · SL ${verdict.botStopLossPct}%)`,
      kols: effectiveCandidate.kolSignals.map((k) => k.name),
      terminalStage: effectiveStageInfo.stage,
    });
    bot.lastDecisionNote = `BUY $${effectiveCandidate.ticker} (${verdict.allocationPct}% · ${netInvested.toFixed(4)} SOL)`;
    outcome = 'PAPER_BUY';
  } else {
    if (liveGuardVeto) {
      verdict = {
        ...verdict,
        approved: false,
        allocatedSol: 0,
        allocationPct: 0,
        convictionTier: 'REJECTED',
        steps: [
          ...verdict.steps.filter((s) => s.agentId !== 'risk'),
          {
            agentId: 'risk',
            agentName: '04. Live Quote & Anti-Sybil Guard',
            roleTitle: 'Cotation Live & Funder Cluster',
            verdict: 'VETO',
            metric: 'VETO Live',
            summary: liveGuardVeto,
            checks: [{ label: 'Live & Anti-Sybil', actual: 'VETO', target: 'Clean', passed: false }],
          },
        ],
      };
    }
    const scoutOk = verdict.steps.find((s) => s.agentId === 'scout')?.verdict === 'PASS';
    const prevRetries = bot.evaluatedRugRetryCounts.get(candidate.mint) ?? 0;
    const queuedRugRetry =
      scoutOk &&
      candidate.rugChecked !== true &&
      candidate.ageMinutes <= 20 &&
      candidate.marketCapUsd <= 500_000 &&
      prevRetries < 2;
    if (queuedRugRetry) {
      bot.evaluatedRugRetryCounts.set(candidate.mint, prevRetries + 1);
      bot.evaluatedLiveMints.set(
        candidate.mint,
        Date.now() - (EVALUATED_MINT_TTL_MS - EVALUATED_RUG_RETRY_MS)
      );
    }
    const vetoReason =
      verdict.steps.find((s) => s.verdict === 'VETO')?.summary || 'Squad vetoed launch';
    if (!queuedRugRetry) {
      applyRecoverableCooldownIfEligible(bot, candidate.mint, vetoReason);
    }
    bot.lastDecisionNote = `VETO $${candidate.ticker}: ${vetoReason}`;
    if (!bot.rejectedTokens.some((r) => r.mint === candidate.mint && r.reason === vetoReason)) {
      bot.rejectedTokens.unshift({
        timestamp: new Date().toISOString(),
        mint: candidate.mint,
        ticker: candidate.ticker,
        score: candidate.agentScore,
        mcUsd: candidate.marketCapUsd,
        reason: vetoReason,
      });
      if (bot.rejectedTokens.length > 500) bot.rejectedTokens.pop();
    }
  }

  const cycle: SquadCycleReport = {
    id: `cycle-${bot.botId}-${Date.now()}-${candidate.mint.slice(0, 4)}`,
    timestamp: new Date().toISOString(),
    mint: candidate.mint,
    ticker: candidate.ticker,
    mcUsd: candidate.marketCapUsd,
    ageMinutes: candidate.ageMinutes,
    provider: '5-Agent Squad (Quant Actuel)',
    convictionTier: verdict.convictionTier,
    allocationPct: verdict.allocationPct,
    xMentions5m: candidate.twitterPulse?.mentions5m ?? candidate.buys5m,
    xCaPosted: candidate.twitterPulse?.hasOfficialX ?? false,
    outcome,
    allocatedSol: verdict.allocatedSol,
    steps: verdict.steps,
  };
  bot.squadCycles.unshift(cycle);
  if (bot.squadCycles.length > 250) bot.squadCycles.pop();

  getBotPortfolioState(bot);
  persistPaperLedger();
  return cycle;
}

async function evaluateAiBotCycle(
  bot: ArenaBotRuntime,
  candidate: TrenchToken
): Promise<SquadCycleReport | null> {
  const { metrics, positionsArr } = getBotPortfolioState(bot);
  const preGate = evaluateAiBotPreSafetyGate({
    botId: bot.botId,
    token: candidate,
    config: bot.config,
    metrics: {
      solBalance: metrics.solBalance,
      availableSol: metrics.availableSol,
      dailyDrawdownPct: metrics.dailyDrawdownPct,
      activePositionsCount: positionsArr.length,
      lockedSol: metrics.lockedSol,
    },
    alreadyOpen: bot.activePositions.has(candidate.mint),
    respectsTerminalFilters: BOT_COMPETITORS[bot.botId].respectsTerminalFilters,
  });

  bot.evaluatedLiveStages.set(candidate.mint, preGate.stage);
  bot.evaluatedLiveMints.set(candidate.mint, Date.now());
  pruneBotEvaluatedMints(bot);

  if (!preGate.passed) {
    const prevRetries = bot.evaluatedRugRetryCounts.get(candidate.mint) ?? 0;
    const queuedRugRetry =
      candidate.rugChecked !== true &&
      candidate.ageMinutes <= 20 &&
      candidate.marketCapUsd <= 500_000 &&
      prevRetries < 2;
    if (queuedRugRetry) {
      bot.evaluatedRugRetryCounts.set(candidate.mint, prevRetries + 1);
      bot.evaluatedLiveMints.set(
        candidate.mint,
        Date.now() - (EVALUATED_MINT_TTL_MS - EVALUATED_RUG_RETRY_MS)
      );
    }

    const reason = preGate.reasons.join(' · ');
    if (!queuedRugRetry) {
      applyRecoverableCooldownIfEligible(bot, candidate.mint, reason);
    }
    if (!bot.rejectedTokens.some((r) => r.mint === candidate.mint && r.reason === reason)) {
      bot.rejectedTokens.unshift({
        timestamp: new Date().toISOString(),
        mint: candidate.mint,
        ticker: candidate.ticker,
        score: candidate.agentScore,
        mcUsd: candidate.marketCapUsd,
        reason,
      });
      if (bot.rejectedTokens.length > 500) bot.rejectedTokens.pop();
    }
    bot.lastDecisionNote = `Pre-Gate VETO $${candidate.ticker}: ${reason}`;
    trackVetoPnlPoint({ botId: bot.botId, vetoCategory: 'PRE_GATE', reason, token: candidate });
    const cycle = buildArenaSquadReport({
      token: candidate,
      stage: preGate.stage,
      provider: `${BOT_COMPETITORS[bot.botId].shortName} (Pre-Gate Sécurité)`,
      approved: false,
      allocatedSol: 0,
      allocationPct: 0,
      convictionTier: 'REJECTED',
      steps: [
        {
          agentId: 'risk',
          agentName: 'Anti-Rug & Terminal Pre-Gate',
          roleTitle: 'Contrôle Sécurité & Terminal',
          verdict: 'VETO',
          metric: `${preGate.reasons.length} veto(s)`,
          summary: reason,
          checks: preGate.reasons.map((r) => ({
            label: r,
            actual: 'VETO',
            target: 'PASS',
            passed: false,
          })),
        },
      ],
    });
    bot.squadCycles.unshift(cycle);
    if (bot.squadCycles.length > 250) bot.squadCycles.pop();
    persistPaperLedger();
    return cycle;
  }

  // Live market verification + Helius Sybil funder-cluster + 1m OHLCV check BEFORE calling FreeLLMAPI
  const liveVerify = await verifyCandidateLiveAndAntiSybil(bot, candidate);
  const liveCandidate = liveVerify.token;
  let postLiveVeto: string | null = liveVerify.ok ? null : (liveVerify.reason || 'Rejet live/Sybil');
  let finalStage = preGate.stage;
  let ohlcvSummary: OhlcvMomentumSummary | null = null;
  if (!postLiveVeto) {
    const refreshedGate = evaluateAiBotPreSafetyGate({
      botId: bot.botId,
      token: liveCandidate,
      config: bot.config,
      metrics: {
        solBalance: metrics.solBalance,
        availableSol: metrics.availableSol,
        dailyDrawdownPct: metrics.dailyDrawdownPct,
        activePositionsCount: positionsArr.length,
        lockedSol: metrics.lockedSol,
      },
      alreadyOpen: bot.activePositions.has(liveCandidate.mint),
      respectsTerminalFilters: BOT_COMPETITORS[bot.botId].respectsTerminalFilters,
    });
    finalStage = refreshedGate.stage;
    if (!refreshedGate.passed) {
      postLiveVeto = refreshedGate.reasons.join(' · ');
    } else if (liveCandidate.poolAddress) {
      const candles = await fetchPoolOhlcvCandles(liveCandidate.poolAddress).catch(() => []);
      ohlcvSummary = analyzeOhlcvMomentum(candles);
      if (ohlcvSummary?.isFallingKnife) {
        postLiveVeto = `Chute libre 1m OHLCV (${ohlcvSummary.summary})`;
      }
    }
  }
  if (postLiveVeto) {
    applyRecoverableCooldownIfEligible(bot, liveCandidate.mint, postLiveVeto);
    if (!bot.rejectedTokens.some((r) => r.mint === liveCandidate.mint && r.reason === postLiveVeto)) {
      bot.rejectedTokens.unshift({
        timestamp: new Date().toISOString(),
        mint: liveCandidate.mint,
        ticker: liveCandidate.ticker,
        score: liveCandidate.agentScore,
        mcUsd: liveCandidate.marketCapUsd,
        reason: postLiveVeto,
      });
      if (bot.rejectedTokens.length > 500) bot.rejectedTokens.pop();
    }
    bot.lastDecisionNote = `Live Guard VETO $${liveCandidate.ticker}: ${postLiveVeto}`;
    trackVetoPnlPoint({ botId: bot.botId, vetoCategory: 'LIVE_GUARD', reason: postLiveVeto, token: liveCandidate });
    const cycle = buildArenaSquadReport({
      token: liveCandidate,
      stage: finalStage,
      provider: `${BOT_COMPETITORS[bot.botId].shortName} (Live & Anti-Sybil Guard)`,
      approved: false,
      allocatedSol: 0,
      allocationPct: 0,
      convictionTier: 'REJECTED',
      steps: [
        {
          agentId: 'risk',
          agentName: 'Live Quote & Anti-Sybil Guard',
          roleTitle: 'Cotation Live, OHLCV & Funder Cluster',
          verdict: 'VETO',
          metric: 'VETO Live',
          summary: postLiveVeto,
          checks: [{ label: 'Live, OHLCV & Sybil', actual: 'VETO', target: 'Clean', passed: false }],
        },
      ],
    });
    bot.squadCycles.unshift(cycle);
    if (bot.squadCycles.length > 250) bot.squadCycles.pop();
    persistPaperLedger();
    return cycle;
  }

  const cachedEngineDecision = getCachedEngineMintDecision(bot.botId, liveCandidate.mint);

  let providerLabel: string;
  let parsed: ReturnType<typeof parseAiArenaDecision>;

  if (cachedEngineDecision) {
    bot.lastAiStatus = 'ACTIVE';
    providerLabel = `FreeLLMAPI (Cache Moteur · ${cachedEngineDecision.modelUsed})`;
    parsed = adaptSharedEngineAiDecision(cachedEngineDecision.decision, bot.config);
  } else {
    // Strict fairness rule: if FreeLLMAPI is unavailable or rate-limited, pause AI BUYs cleanly (zero local fallback buys)
    const canCall = freeLlmTracker.canAttempt() && (await checkFreeLlmCached());
    if (!canCall) {
      bot.lastAiStatus = 'PAUSED_API_LIMIT';
      bot.apiPausedCycles += 1;
      bot.evaluatedLiveMints.delete(liveCandidate.mint);
      bot.lastDecisionNote = 'Achats IA en pause (FreeLLMAPI indisponible/limité — aucune bascule locale).';
      persistPaperLedger();
      return null;
    }

    const cfg = getFreeLlmConfig();
    const promptMessages = buildArenaBotPrompt({
      botId: bot.botId,
      token: liveCandidate,
      stage: finalStage,
      lessons: bot.postMortemLessons,
      recentTrades: bot.tradeHistory,
      metrics,
      ohlcv: ohlcvSummary,
      jupiterRoundTripLossPct:
        liveVerify.jupiter?.status === 'OK' ? liveVerify.jupiter.roundTripLossPct : null,
      kolQualitySummary: formatKolQualitySummary(liveCandidate.kolSignals),
      config: bot.config,
    });
    const chatRes = await enqueueFreeLlmTask(() =>
      requestFreeLlmChat(cfg, promptMessages, {
        temperature: 0.2,
        timeoutMs: 11_000,
        tracker: freeLlmTracker,
      })
    );

    if (!chatRes.ok) {
      cachedFreeLlmStatus = { ok: false, checkedAt: Date.now() };
      bot.lastAiStatus = 'PAUSED_API_LIMIT';
      bot.apiPausedCycles += 1;
      bot.evaluatedLiveMints.delete(liveCandidate.mint);
      bot.lastDecisionNote = `Pause API FreeLLMAPI (${chatRes.error || 'timeout/429'})`;
      persistPaperLedger();
      return null;
    }

    cachedFreeLlmStatus = { ok: true, checkedAt: Date.now() };
    bot.lastAiStatus = 'ACTIVE';
    providerLabel = `FreeLLMAPI (${chatRes.modelUsed})`;
    parsed = parseAiArenaDecision(chatRes.content, bot.config);
    if (parsed) {
      setCachedEngineMintDecision(bot.botId, liveCandidate.mint, parsed, chatRes.modelUsed);
    }
  }

  let approved = false;
  let allocatedSol = 0;
  let allocationPct = 0;
  let convictionTier: ConvictionTier = 'REJECTED';
  const steps: AgentStepReport[] = [
    {
      agentId: 'risk',
      agentName: 'Anti-Rug & Anti-Sybil Guard',
      roleTitle: 'Sécurité On-Chain, LP & Live Quote',
      verdict: 'PASS',
      metric: `${finalStage} · Clean`,
      summary: `RugCheck, Helius Cluster & Cotation live validés (${finalStage})`,
      checks: [
        { label: 'RugCheck & Sybil', actual: 'Clean', target: 'Clean', passed: true },
        {
          label: 'Liquidité',
          actual: `$${Math.round(liveCandidate.liquidityUsd).toLocaleString()}`,
          target: '>= $1,500',
          passed: true,
        },
      ],
    },
  ];

  if (!parsed) {
    const vetoReason = 'Réponse FreeLLMAPI illisible (fail-closed)';
    bot.rejectedTokens.unshift({
      timestamp: new Date().toISOString(),
      mint: candidate.mint,
      ticker: candidate.ticker,
      score: candidate.agentScore,
      mcUsd: candidate.marketCapUsd,
      reason: vetoReason,
    });
    if (bot.rejectedTokens.length > 500) bot.rejectedTokens.pop();
    bot.lastDecisionNote = `VETO $${candidate.ticker}: ${vetoReason}`;
    trackVetoPnlPoint({ botId: bot.botId, vetoCategory: 'IA_VETO', reason: vetoReason, token: candidate });
    steps.push({
      agentId: 'narrative',
      agentName: `Juge ${BOT_COMPETITORS[bot.botId].shortName}`,
      roleTitle: 'Arbitre FreeLLMAPI',
      verdict: 'VETO',
      metric: 'JSON invalide',
      summary: vetoReason,
      checks: [{ label: 'JSON FreeLLMAPI', actual: 'Invalide', target: 'JSON valide', passed: false }],
    });
  } else if (!parsed.approved) {
    const vetoReason = `[IA] ${parsed.reasoning}`;
    bot.rejectedTokens.unshift({
      timestamp: new Date().toISOString(),
      mint: candidate.mint,
      ticker: candidate.ticker,
      score: candidate.agentScore,
      mcUsd: candidate.marketCapUsd,
      reason: vetoReason,
    });
    if (bot.rejectedTokens.length > 500) bot.rejectedTokens.pop();
    bot.lastDecisionNote = `VETO $${candidate.ticker}: ${parsed.reasoning}`;
    trackVetoPnlPoint({ botId: bot.botId, vetoCategory: 'IA_VETO', reason: vetoReason, token: candidate });
    steps.push({
      agentId: 'narrative',
      agentName: `Juge ${BOT_COMPETITORS[bot.botId].shortName}`,
      roleTitle: 'Arbitre FreeLLMAPI',
      verdict: 'VETO',
      metric: 'VETO IA',
      summary: parsed.reasoning,
      checks: [{ label: 'Décision IA', actual: 'VETO', target: 'BUY', passed: false }],
    });
  } else {
    // Re-check live price right after FreeLLMAPI latency so sudden migration/pumps during the LLM call cannot create phantom fills
    const postLlmQuotes = await fetchLiveTokenPrices(
      [liveCandidate.mint],
      liveCandidate.poolAddress ? new Map([[liveCandidate.mint, liveCandidate.poolAddress]]) : undefined
    );
    const postLlmLive = postLlmQuotes.get(liveCandidate.mint);
    const postLlmDrained = Boolean(
      postLlmLive && postLlmLive.liquidityUsd > 0 && postLlmLive.liquidityUsd < 1500
    );
    const postLlmMigratedSpike = Boolean(
      postLlmLive &&
      liveCandidate.poolAddress &&
      postLlmLive.pairAddress &&
      postLlmLive.pairAddress !== liveCandidate.poolAddress &&
      liveCandidate.marketCapUsd > 0 &&
      postLlmLive.marketCapUsd > liveCandidate.marketCapUsd * 1.8
    );
    const baseExecCandidate: TrenchToken =
      postLlmLive && postLlmLive.priceUsd > 0
        ? {
            ...liveCandidate,
            priceUsd: postLlmLive.priceUsd,
            marketCapUsd: postLlmLive.marketCapUsd > 0 ? postLlmLive.marketCapUsd : liveCandidate.marketCapUsd,
            liquidityUsd: postLlmLive.liquidityUsd > 0 ? postLlmLive.liquidityUsd : liveCandidate.liquidityUsd,
            poolAddress: postLlmLive.pairAddress || liveCandidate.poolAddress,
          }
        : liveCandidate;

    const fresherOnChain =
      postLlmDrained || postLlmMigratedSpike
        ? null
        : await resolveFresherOnChainEntryQuote(baseExecCandidate);
    const entryFreshness =
      postLlmDrained || postLlmMigratedSpike
        ? { valid: true, effectivePriceUsd: baseExecCandidate.priceUsd, effectiveMarketCapUsd: baseExecCandidate.marketCapUsd, effectiveLiquidityUsd: baseExecCandidate.liquidityUsd }
        : validateBuyEntryPriceFreshness({
            quotedPriceUsd: baseExecCandidate.priceUsd,
            quotedMarketCapUsd: baseExecCandidate.marketCapUsd,
            quotedLiquidityUsd: baseExecCandidate.liquidityUsd,
            fresherOnChainQuote: fresherOnChain,
          });

    const execCandidate: TrenchToken = entryFreshness.valid
      ? {
          ...baseExecCandidate,
          priceUsd: entryFreshness.effectivePriceUsd,
          marketCapUsd: entryFreshness.effectiveMarketCapUsd,
          liquidityUsd: entryFreshness.effectiveLiquidityUsd,
        }
      : baseExecCandidate;

    const sizing = postLlmDrained || postLlmMigratedSpike || !entryFreshness.valid
      ? {
          canExecute: false as const,
          allocatedSol: 0,
          allocationPct: 0,
          convictionTier: 'REJECTED' as const,
          reason: postLlmDrained
            ? 'Liquidité tombée < $1,500 pendant la décision IA'
            : postLlmMigratedSpike
              ? 'Migration/changement de pool pendant la décision IA — entrée bloquée'
              : entryFreshness.reason || 'Prix on-chain trop décalé avant achat IA',
        }
      : resolveAiDecisionSizing({
          decision: parsed,
          token: execCandidate,
          config: bot.config,
          metrics: {
            solBalance: metrics.solBalance,
            availableSol: metrics.availableSol,
            lockedSol: metrics.lockedSol,
          },
          solPriceUsd: getEffectiveSolPriceUsd(),
        });
    if (!sizing.canExecute) {
      const vetoReason = sizing.reason || 'Sizing IA refusé par Reserve Floor';
      bot.rejectedTokens.unshift({
        timestamp: new Date().toISOString(),
        mint: execCandidate.mint,
        ticker: execCandidate.ticker,
        score: execCandidate.agentScore,
        mcUsd: execCandidate.marketCapUsd,
        reason: vetoReason,
      });
      if (bot.rejectedTokens.length > 500) bot.rejectedTokens.pop();
      bot.lastDecisionNote = `VETO $${execCandidate.ticker}: ${vetoReason}`;
      trackVetoPnlPoint({ botId: bot.botId, vetoCategory: 'SIZING_REJECT', reason: vetoReason, token: execCandidate });
      steps.push({
        agentId: 'executor',
        agentName: 'Reserve Floor & AMM Friction',
        roleTitle: 'Protection Capital & Coût AMM',
        verdict: 'VETO',
        metric: 'Rejet Taille',
        summary: vetoReason,
        checks: [{ label: 'Capital / Friction', actual: 'Rejeté', target: 'Valide', passed: false }],
      });
    } else {
      approved = true;
      allocatedSol = sizing.allocatedSol;
      allocationPct = sizing.allocationPct;
      convictionTier = sizing.convictionTier;

      const buyCost = computeRealisticExecutionCost({
        solAmount: allocatedSol,
        liquidityUsd: execCandidate.liquidityUsd,
        side: 'BUY',
        solPriceUsd: getEffectiveSolPriceUsd(),
      });
      const effectiveSlippagePct =
        liveVerify.jupiter?.status === 'OK'
          ? Number(
              Math.max(
                buyCost.slippagePct,
                liveVerify.jupiter.buyPriceImpactPct / 100 + 0.008
              ).toFixed(4)
            )
          : buyCost.slippagePct;
      const execPrice = execCandidate.priceUsd * (1 + effectiveSlippagePct);
      const netInvested = Number(Math.max(0.01, allocatedSol - buyCost.totalFeeSol).toFixed(4));
      const buyFeeRounded = Number(buyCost.totalFeeSol.toFixed(4));

      bot.entryReasoningByMint.set(execCandidate.mint, parsed.reasoning);
      bot.activePositions.set(execCandidate.mint, {
        mint: execCandidate.mint,
        ticker: execCandidate.ticker,
        name: execCandidate.name,
        poolAddress: execCandidate.poolAddress,
        entryPriceUsd: execPrice,
        currentPriceUsd: execPrice,
        entryMcUsd: execCandidate.marketCapUsd,
        currentMcUsd: execCandidate.marketCapUsd,
        investedSol: netInvested,
        remainingSol: netInvested,
        liquidityUsd: execCandidate.liquidityUsd,
        pnlPct: 0,
        tp1Hit: false,
        botStopLossPct: parsed.stopLossPct,
        tp1Multiple: parsed.tp1Multiple,
        tp2TargetMcUsd: parsed.tp2TargetMcUsd,
        timeStopMinutes: parsed.timeStopMinutes,
        score: execCandidate.agentScore,
        kols: execCandidate.kolSignals.map((k) => k.name),
        kolAddresses: execCandidate.kolSignals.map((k) => k.wallet),
        jupiterTokenAmountRaw:
          liveVerify.jupiter?.status === 'OK' ? liveVerify.jupiter.outTokenAmountRaw : undefined,
        openedAt: Date.now(),
        exitPlan: `IA TP1 ${parsed.tp1Multiple}x · TP2 $${Math.round(parsed.tp2TargetMcUsd / 1000)}k · SL ${parsed.stopLossPct}% · TS ${parsed.timeStopMinutes}m`,
        terminalStage: finalStage,
      });
      syncPumpPortalOpenPositionSubscriptions();
      appendBotTradeRecord(bot, {
        id: `sq-buy-${bot.botId}-${Date.now()}`,
        timestamp: new Date().toISOString(),
        action: 'BUY',
        mint: execCandidate.mint,
        ticker: execCandidate.ticker,
        priceUsd: execPrice,
        mcUsd: execCandidate.marketCapUsd,
        amountSol: netInvested,
        pnlSol: 0,
        pnlPct: 0,
        feesSol: buyFeeRounded,
        reason: `[${finalStage}] IA_${convictionTier} (${allocationPct}% · Slip ${(buyCost.slippagePct * 100).toFixed(1)}% + 1% DEX · SL ${parsed.stopLossPct}%) · ${parsed.reasoning.slice(0, 90)}`,
        kols: execCandidate.kolSignals.map((k) => k.name),
        terminalStage: finalStage,
      });
      bot.lastDecisionNote = `BUY $${execCandidate.ticker} (${allocationPct}% · ${netInvested.toFixed(4)} SOL): ${parsed.reasoning}`;
      steps.push({
        agentId: 'executor',
        agentName: `Décideur ${BOT_COMPETITORS[bot.botId].shortName}`,
        roleTitle: 'Exécution Paper & Sizing IA',
        verdict: 'PASS',
        metric: `${allocationPct}% (${allocatedSol.toFixed(3)} SOL)`,
        summary: parsed.reasoning,
        checks: [
          {
            label: 'Allocation',
            actual: `${allocationPct}% (${allocatedSol.toFixed(4)} SOL)`,
            target: `2–${Math.min(25, Math.max(2, bot.config.maxPositionPct || 10))}%`,
            passed: true,
          },
          {
            label: 'Paliers IA',
            actual: `TP1 ${parsed.tp1Multiple}x / SL ${parsed.stopLossPct}%`,
            target: 'Config IA',
            passed: true,
          },
        ],
      });
    }
  }

  const cycle = buildArenaSquadReport({
    token: liveCandidate,
    stage: finalStage,
    provider: providerLabel,
    approved,
    allocatedSol,
    allocationPct,
    convictionTier,
    steps,
  });
  bot.squadCycles.unshift(cycle);
  if (bot.squadCycles.length > 250) bot.squadCycles.pop();

  getBotPortfolioState(bot);
  persistPaperLedger();
  return cycle;
}

async function evaluateAndRecordBotCycle(
  bot: ArenaBotRuntime,
  candidate: TrenchToken
): Promise<SquadCycleReport | null> {
  if (!BOT_COMPETITORS[bot.botId].usesAi) {
    return evaluateBaselineBotCycle(bot, candidate);
  }
  return evaluateAiBotCycle(bot, candidate);
}

let inFlightArenaRound = false;
let aiRoundRobinCursor = 0;
const MAX_AI_LLM_CALLS_PER_ROUND = 3;

const INTERLEAVED_AI_SLOT_IDS: BotSlotId[] = BOT_STRATEGY_IDS.flatMap((strategyId) =>
  (['ai_postmortem', 'ai_terminal_veto', 'ai_pump_free'] as const).map((engineId) =>
    makeBotSlotId(engineId, strategyId)
  )
);

async function runArenaAutopilotRound(forceMarket = false): Promise<Record<string, SquadCycleReport | null>> {
  if (inFlightArenaRound) return {};
  inFlightArenaRound = true;
  const results: Record<string, SquadCycleReport | null> = {};

  try {
    if (forceMarket || trenchFeed.length === 0) {
      await syncLiveMarketData(true);
    }
    if (trenchFeed.length === 0) return results;

    // 1. Run all 4 deterministic Baseline slots first (zero remote LLM calls)
    for (const strategyId of BOT_STRATEGY_IDS) {
      const id = makeBotSlotId('baseline', strategyId);
      const bot = arenaBots[id];
      const { metrics } = getBotPortfolioState(bot);
      const maxOpen = Math.max(1, bot.config.maxOpenPositions ?? 4);
      if (bot.config.botPaused || metrics.dailyKillSwitchTriggered || bot.activePositions.size >= maxOpen) {
        continue;
      }

      const maxLocalAttempts = 20;
      for (let attempt = 0; attempt < maxLocalAttempts; attempt++) {
        const candidate = findNextCandidateForBot(bot, false);
        if (!candidate) break;
        const cycle = await evaluateBaselineBotCycle(bot, candidate);
        results[id] = cycle;
        if (cycle.outcome === 'PAPER_BUY') {
          break;
        }
      }
    }

    // 2. Round-robin paced AI slots (capped at 3 fresh FreeLLMAPI network calls/round; cache hits are free)
    const totalAi = INTERLEAVED_AI_SLOT_IDS.length;
    let llmCallsThisRound = 0;
    let slotsVisited = 0;

    for (let offset = 0; offset < totalAi && llmCallsThisRound < MAX_AI_LLM_CALLS_PER_ROUND; offset++) {
      const idx = (aiRoundRobinCursor + offset) % totalAi;
      slotsVisited = offset + 1;
      const id = INTERLEAVED_AI_SLOT_IDS[idx];
      const bot = arenaBots[id];
      const { metrics } = getBotPortfolioState(bot);
      const maxOpen = Math.max(1, bot.config.maxOpenPositions ?? 4);
      if (bot.config.botPaused || metrics.dailyKillSwitchTriggered || bot.activePositions.size >= maxOpen) {
        continue;
      }

      const maxLocalAttempts = 20;
      let hitApiLimit = false;
      for (let attempt = 0; attempt < maxLocalAttempts; attempt++) {
        const candidate = findNextCandidateForBot(bot, false);
        if (!candidate) break;

        const cycle = await evaluateAiBotCycle(bot, candidate);
        results[id] = cycle;
        const invokedNetworkLlm = Boolean(
          cycle &&
          cycle.provider.startsWith('FreeLLMAPI') &&
          !cycle.provider.includes('Cache Moteur')
        );
        if (invokedNetworkLlm) {
          llmCallsThisRound += 1;
          break;
        }
        if (cycle === null) {
          hitApiLimit = true;
          break;
        }
        if (cycle.outcome === 'PAPER_BUY') {
          break;
        }
      }
      if (hitApiLimit) {
        break;
      }
    }

    if (totalAi > 0) {
      aiRoundRobinCursor = (aiRoundRobinCursor + Math.max(1, slotsVisited)) % totalAi;
    }

    return results;
  } finally {
    inFlightArenaRound = false;
  }
}

function applyBoundedStrategyParams(
  targetConfig: TraderConfig,
  params: StrategyParams,
  respectStrictTerminal = true
): void {
  const strictTerminal =
    respectStrictTerminal && targetConfig.terminalFilters?.strictOnly !== false;
  targetConfig.maxTokenAgeMinutes = strictTerminal
    ? Math.max(45, targetConfig.maxTokenAgeMinutes)
    : Math.min(45, Math.max(2, Math.round(params.maxTokenAgeMinutes)));
  targetConfig.minScore = strictTerminal
    ? Math.min(70, Math.max(55, Math.round(params.minScore)))
    : Math.min(90, Math.max(50, Math.round(params.minScore)));
  targetConfig.minLiquidityUsd = strictTerminal
    ? Math.max(6000, targetConfig.minLiquidityUsd ?? 6000)
    : Math.min(35000, Math.max(4000, Math.round(params.minLiquidityUsd)));
  targetConfig.minBuySellRatio = strictTerminal
    ? Number(Math.min(1.35, Math.max(1.15, params.minBuySellRatio)).toFixed(2))
    : Number(Math.min(3.0, Math.max(1.0, params.minBuySellRatio)).toFixed(2));
  targetConfig.maxTop10Pct = strictTerminal
    ? Math.min(25, Math.max(18, Math.round(params.maxTop10Pct)))
    : Math.min(25, Math.max(12, Math.round(params.maxTop10Pct)));
  targetConfig.minLiqMcRatioPct = strictTerminal
    ? Math.min(14, Math.max(10, Math.round(params.minLiqMcRatioPct)))
    : Math.min(30, Math.max(8, Math.round(params.minLiqMcRatioPct)));
  targetConfig.tp1Multiple = Number(Math.min(4.0, Math.max(1.4, params.tp1Multiple)).toFixed(2));
  targetConfig.tp1SellPct = Math.min(85, Math.max(25, Math.round(params.tp1SellPct)));
  targetConfig.tp2TargetMcUsd = Math.min(200_000, Math.max(30_000, Math.round(params.tp2TargetMcUsd)));
  targetConfig.botSlMinPct = Math.min(-10, Math.max(-28, Math.round(params.botSlMinPct)));
  targetConfig.botSlMaxPct = Math.min(
    targetConfig.botSlMinPct,
    Math.max(strictTerminal ? -30 : -40, Math.round(params.botSlMaxPct))
  );
  targetConfig.timeStopMinutes = Math.min(14, Math.max(4, Math.round(params.timeStopMinutes)));
}

async function executeSelfLearningTraining(
  useAi = true,
  botId: BotSlotId = DEFAULT_ACTIVE_BOT_ID
): Promise<{
  learningState: LearningState;
  appliedStrategyName: string | null;
}> {
  const bot = getArenaBot(botId);
  if (inFlightTraining) {
    return { learningState: bot.learningState, appliedStrategyName: null };
  }
  inFlightTraining = true;

  try {
    let aiCandidate: ReturnType<typeof parseAiProposedStrategy> = null;
    let aiProviderUsed = 'Moteur Quant Replay (Local)';

    const closedSells = bot.tradeHistory.filter((t) => t.action === 'SELL').slice(-15);
    const freeLlmCfg = getFreeLlmConfig();
    const freeLlmOnline = useAi ? await checkFreeLlmCached() : false;

    if (useAi && freeLlmOnline && freeLlmTracker.canAttempt()) {
      const recentLosses = closedSells
        .filter((t) => t.pnlSol <= 0)
        .slice(-5)
        .map((t) => `${t.ticker} ($${Math.round(t.mcUsd)} MC, ${t.pnlSol.toFixed(4)} SOL, ${t.reason})`)
        .join('; ');
      const recentWins = closedSells
        .filter((t) => t.pnlSol > 0)
        .slice(-5)
        .map((t) => `${t.ticker} ($${Math.round(t.mcUsd)} MC, +${t.pnlSol.toFixed(4)} SOL, ${t.reason})`)
        .join('; ');
      const sampleSummary = replaySamples
        .slice(0, 12)
        .map(
          (s) =>
            `${s.ticker}(liq $${Math.round(s.liquidityUsd)}, age ${s.ageMinutesAtDiscovery.toFixed(1)}m, peak $${Math.round(s.peakMcUsd)}, end $${Math.round(s.finalMcUsd)})`
        )
        .join(', ');

      const chatRes = await requestFreeLlmChat(
        freeLlmCfg,
        [
          {
            role: 'system',
            content:
              'Tu es un chercheur quantitatif Solana. Propose UNE amélioration de stratégie bornée en JSON strict : ' +
              '{"strategyName":"nom court","hypothesis":"1-2 phrases en français expliquant le défaut identifié et le réglage proposé",' +
              '"maxTokenAgeMinutes":3-10,"minScore":60-85,"minLiquidityUsd":5000-25000,"minBuySellRatio":1.1-2.5,' +
              '"maxTop10Pct":14-24,"minLiqMcRatioPct":10-24,"tp1Multiple":1.6-2.5,"tp1SellPct":45-75,"tp2TargetMcUsd":40000-120000,' +
              '"botSlMinPct":-25 à -14,"botSlMaxPct":-42 à -26,"timeStopMinutes":4-12}.',
          },
          {
            role: 'user',
            content:
              `Config actuelle: ageMax=${bot.config.maxTokenAgeMinutes}m, minScore=${bot.config.minScore}, ` +
              `minLiq=$${bot.config.minLiquidityUsd ?? 4000}, minBS=${bot.config.minBuySellRatio ?? 1.0}, ` +
              `TP1=${bot.config.tp1Multiple}x (${bot.config.tp1SellPct}%), TP2=$${bot.config.tp2TargetMcUsd}, ` +
              `SL=${bot.config.botSlMinPct}%..${bot.config.botSlMaxPct}%, TimeStop=${bot.config.timeStopMinutes}m.\n` +
              `Pertes récentes: ${recentLosses || 'aucune pour le moment'}.\n` +
              `Gains récents: ${recentWins || 'aucun pour le moment'}.\n` +
              `Tokens observés (${replaySamples.length}): ${sampleSummary || 'collecte initiale'}.`,
          },
        ],
        { temperature: 0.25, timeoutMs: 9500, tracker: freeLlmTracker }
      );

      if (chatRes.ok) {
        const parsed = parseAiProposedStrategy(chatRes.content, bot.config);
        if (parsed) {
          aiCandidate = parsed;
          aiProviderUsed = `FreeLLMAPI (${chatRes.modelUsed})`;
        }
      } else {
        cachedFreeLlmStatus = { ok: false, checkedAt: Date.now() };
      }
    }

    bot.learningState = runSelfLearningCycle({
      activeConfig: bot.config,
      trades: bot.tradeHistory,
      replaySamples,
      trainingCyclesPrev: bot.learningState.trainingCycles,
      autoEvolveEnabled: bot.botId === DEFAULT_ACTIVE_BOT_ID ? autoEvolveEnabled : false,
      aiCandidate,
      aiProviderUsed,
      evolutionLog,
      rejected: bot.rejectedTokens,
      serverStartedAt,
    });

    let appliedStrategyName: string | null = null;
    const baseline = bot.learningState.candidates.find((c) => c.strategyId === 'baseline');
    const best = bot.learningState.bestStrategy;

    if (
      bot.botId === DEFAULT_ACTIVE_BOT_ID &&
      autoEvolveEnabled &&
      best &&
      baseline &&
      best.validationMode === 'OOS_SPLIT' &&
      best.strategyId !== 'baseline' &&
      best.oosTradesCount >= 30 &&
      best.oosVsBaselineDeltaSol >= 0.02 &&
      best.oosProfitFactor >= 1.2 &&
      best.oosMaxDrawdownPct <= baseline.oosMaxDrawdownPct + 3
    ) {
      applyBoundedStrategyParams(bot.config, best.params);
      appliedStrategyName = best.name;
      evolutionLog.unshift({
        timestamp: new Date().toISOString(),
        fromStrategy: baseline.name,
        toStrategy: best.name,
        deltaSol: best.oosVsBaselineDeltaSol,
        tradesCount: best.oosTradesCount,
      });
      if (evolutionLog.length > 30) evolutionLog.pop();

      bot.learningState = runSelfLearningCycle({
        activeConfig: bot.config,
        trades: bot.tradeHistory,
        replaySamples,
        trainingCyclesPrev: bot.learningState.trainingCycles - 1,
        autoEvolveEnabled,
        aiCandidate,
        aiProviderUsed,
        evolutionLog,
        rejected: bot.rejectedTokens,
        serverStartedAt,
      });
    }

    persistPaperLedger();
    return { learningState: bot.learningState, appliedStrategyName };
  } finally {
    inFlightTraining = false;
  }
}

// ── Express API ───────────────────────────────────────────────────────────────

const app = express();
const bootstrapSetupToken = crypto.randomBytes(16).toString('hex');
app.use(express.json({ limit: '2mb' }));
app.use('/api', createApiAuthMiddleware(() => process.env.DASHBOARD_API_KEY));
app.use(
  '/api/setup',
  createSetupRouter({
    baseDir: ENV_DIR,
    exampleBaseDir: BASE_DIR,
    bootstrapSetupToken,
    onEnvUpdated: () => {
      freeLlmTracker.reset();
      cachedFreeLlmStatus = { ok: false, checkedAt: 0 };
      cachedOllamaStatus = { ok: false, checkedAt: 0 };
      for (const id of BOT_COMPETITOR_IDS) {
        if (BOT_COMPETITORS[id].usesAi && arenaBots[id].lastAiStatus === 'PAUSED_API_LIMIT') {
          arenaBots[id].lastAiStatus = 'ACTIVE';
        }
      }
    },
  })
);

function resolveRequestedBotId(req: Request): BotSlotId {
  const q = typeof req.query.botId === 'string' ? req.query.botId : undefined;
  const b =
    req.body && typeof (req.body as { botId?: unknown }).botId === 'string'
      ? String((req.body as { botId?: unknown }).botId)
      : undefined;
  const raw = q || b;
  return resolveBotSlotId(raw);
}

function isCandidateAllowedByTerminal(token: TrenchToken, config: TraderConfig): boolean {
  const filters = cloneTerminalFilters(config.terminalFilters);
  if (filters.strictOnly === false) {
    return token.ageMinutes <= config.maxTokenAgeMinutes;
  }
  return classifyTerminalToken(token, filters).matched;
}

app.get('/api/state', async (req: Request, res: Response) => {
  const activeBotId = resolveRequestedBotId(req);
  const bot = getArenaBot(activeBotId);

  if (trenchFeed.length === 0) {
    await syncLiveMarketData(true);
    if (getPrimaryBaselineBot().squadCycles.length === 0 && trenchFeed.length > 0) {
      await runArenaAutopilotRound(false);
    }
  }

  const { metrics, positionsArr } = getBotPortfolioState(bot);
  const capitalHierarchy = computeCapitalHierarchy(metrics, bot.config);
  const freeLlmCfg = getFreeLlmConfig();
  const [ollamaOnline, freeLlmOnline] = await Promise.all([
    checkOllamaCached(),
    checkFreeLlmCached(),
  ]);

  const arenaBotSummaries = BOT_COMPETITOR_IDS.map((id) => buildArenaBotSummary(arenaBots[id]));
  const freeLlmPausedBotsCount = arenaBotSummaries.filter(
    (b) => b.meta.usesAi && b.status === 'PAUSED_API_LIMIT'
  ).length;

  res.json({
    timestamp: new Date().toISOString(),
    serverStartedAt,
    activeBotId: bot.botId,
    config: bot.config,
    capitalHierarchy,
    githubAudit,
    liveStatus: {
      ...liveStatus,
      pumpPortalConnected,
      heliusConfigured,
    },
    squadAutopilot,
    squadCycles: bot.squadCycles.slice(0, 20),
    metrics,
    equityHistory: bot.equityHistory.slice(-180),
    trenches: trenchFeed,
    walletTapeFeed: walletTapeFeed.slice(0, 40),
    positions: positionsArr,
    trades: [...bot.tradeHistory].reverse().slice(0, 40),
    rejected: bot.rejectedTokens.slice(0, 30),
    postMortemLessons: bot.postMortemLessons.slice(0, 40),
    tier1Wallets,
    trackedWalletsCount: walletDirectory.size,
    j7Watchlist,
    mlWeights,
    perfBaseline,
    narrativeAudits: narrativeAudits.slice(0, 20),
    learningState: bot.learningState,
    arena: {
      activeBotId: bot.botId,
      bots: arenaBotSummaries,
      freeLlmPausedBotsCount,
    },
    hardwareStatus: (() => {
      const llmStatus = freeLlmTracker.getStatus(Boolean(freeLlmCfg.apiKey));
      return {
        orchestrator: 'Ubuntu Server 192.168.1.42 (24/7)',
        freeLlmReachable: freeLlmOnline,
        freeLlmConfigured: Boolean(freeLlmCfg.apiKey),
        freeLlmModel: freeLlmCfg.model,
        freeLlmUrl: freeLlmCfg.baseUrl,
        freeLlmState: llmStatus.state,
        freeLlmConsecutiveFailures: llmStatus.consecutiveFailures,
        freeLlmBackoffUntil: llmStatus.backoffUntil,
        freeLlmLastError: llmStatus.lastError,
        ollamaReachable: ollamaOnline,
        ollamaModel: bot.config.ollamaModel,
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
        grokConfigured: Boolean(process.env.XAI_API_KEY),
        ledgerPersisted: Boolean(lastLedgerSavedAt),
        ledgerSavedAt: lastLedgerSavedAt,
      };
    })(),
  });
});

app.get('/api/veto-pnl-tracker', async (_req: Request, res: Response) => {
  try {
    const status = getVetoPnlTrackerStatus();
    res.json({
      timestamp: new Date().toISOString(),
      ...status,
    });
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

app.post('/api/config', (req: Request, res: Response) => {
  const body = (req.body || {}) as Partial<TraderConfig> & { botId?: BotSlotId | string };
  const targetBots: ArenaBotRuntime[] =
    body.botId && isBotCompetitorId(body.botId)
      ? [arenaBots[body.botId]]
      : body.botId && isBotEngineId(body.botId)
        ? BOT_STRATEGY_IDS.map((s) => arenaBots[makeBotSlotId(body.botId as typeof BOT_ENGINE_IDS[number], s)])
        : BOT_COMPETITOR_IDS.map((id) => arenaBots[id]);

  for (const bot of targetBots) {
    const cfg = bot.config;
    if (typeof body.botPaused === 'boolean') cfg.botPaused = body.botPaused;
    if (typeof body.maxPositionPct === 'number' && !Number.isNaN(body.maxPositionPct)) {
      cfg.maxPositionPct = Math.min(25, Math.max(1, body.maxPositionPct));
    }
    if (typeof body.reserveFloorPct === 'number' && !Number.isNaN(body.reserveFloorPct)) {
      cfg.reserveFloorPct = Math.min(80, Math.max(10, body.reserveFloorPct));
    }
    if (typeof body.maxOpenPositions === 'number' && !Number.isNaN(body.maxOpenPositions)) {
      cfg.maxOpenPositions = Math.min(10, Math.max(1, Math.round(body.maxOpenPositions)));
    }
    if (typeof body.dailyKillSwitchPct === 'number' && !Number.isNaN(body.dailyKillSwitchPct)) {
      cfg.dailyKillSwitchPct = Math.min(-5, Math.max(-80, body.dailyKillSwitchPct));
    }
    if (typeof body.maxTokenAgeMinutes === 'number' && !Number.isNaN(body.maxTokenAgeMinutes)) {
      cfg.maxTokenAgeMinutes = Math.min(60, Math.max(1, body.maxTokenAgeMinutes));
    }
    if (typeof body.minScore === 'number' && !Number.isNaN(body.minScore)) {
      cfg.minScore = Math.min(100, Math.max(0, body.minScore));
    }
    if (typeof body.tp1Multiple === 'number' && !Number.isNaN(body.tp1Multiple)) {
      cfg.tp1Multiple = Math.min(10, Math.max(1.2, body.tp1Multiple));
    }
    if (typeof body.tp1SellPct === 'number' && !Number.isNaN(body.tp1SellPct)) {
      cfg.tp1SellPct = Math.min(90, Math.max(10, body.tp1SellPct));
    }
    if (typeof body.tp2TargetMcUsd === 'number' && !Number.isNaN(body.tp2TargetMcUsd)) {
      cfg.tp2TargetMcUsd = Math.max(20000, body.tp2TargetMcUsd);
    }
    if (typeof body.timeStopMinutes === 'number' && !Number.isNaN(body.timeStopMinutes)) {
      cfg.timeStopMinutes = Math.min(45, Math.max(2, body.timeStopMinutes));
    }
    if (typeof body.minLiquidityUsd === 'number' && !Number.isNaN(body.minLiquidityUsd)) {
      cfg.minLiquidityUsd = Math.min(50000, Math.max(1000, Math.round(body.minLiquidityUsd)));
    }
    if (typeof body.minBuySellRatio === 'number' && !Number.isNaN(body.minBuySellRatio)) {
      cfg.minBuySellRatio = Number(Math.min(5.0, Math.max(0.5, body.minBuySellRatio)).toFixed(2));
    }
    if (typeof body.maxTop10Pct === 'number' && !Number.isNaN(body.maxTop10Pct)) {
      cfg.maxTop10Pct = Math.min(60, Math.max(5, Math.round(body.maxTop10Pct)));
    }
    if (typeof body.minLiqMcRatioPct === 'number' && !Number.isNaN(body.minLiqMcRatioPct)) {
      cfg.minLiqMcRatioPct = Math.min(40, Math.max(2, Math.round(body.minLiqMcRatioPct)));
    }
    if (typeof body.ollamaUrl === 'string' && body.ollamaUrl.trim()) {
      cfg.ollamaUrl = body.ollamaUrl.trim();
    }
    if (typeof body.ollamaModel === 'string' && body.ollamaModel.trim()) {
      cfg.ollamaModel = body.ollamaModel.trim();
    }
    if (body.terminalFilters && typeof body.terminalFilters === 'object') {
      const prevTf = cloneTerminalFilters(cfg.terminalFilters);
      const inc = body.terminalFilters as Partial<TerminalFiltersConfig>;
      cfg.terminalFilters = cloneTerminalFilters({
        ...prevTf,
        ...inc,
        enabledStages: { ...prevTf.enabledStages, ...(inc.enabledStages || {}) },
        newPairs: { ...prevTf.newPairs, ...(inc.newPairs || {}) },
        soon: { ...prevTf.soon, ...(inc.soon || {}) },
        migrated: { ...prevTf.migrated, ...(inc.migrated || {}) },
      });
    }
  }

  if (body.terminalFilters && typeof body.terminalFilters === 'object') {
    const discoveryTf = buildMatrixDiscoveryTerminalFilters(
      getPrimaryBaselineBot().config.terminalFilters
    );
    trenchFeed = trenchFeed.map((t) => ({
      ...t,
      terminalStage: classifyTerminalToken(t, discoveryTf).stage,
    }));
  }

  const returnBot =
    body.botId && isBotCompetitorId(body.botId) ? arenaBots[body.botId] : getPrimaryBaselineBot();
  persistPaperLedger();
  res.json({ status: 'ok', config: returnBot.config });
});

// Real-Time Market Scan (GeckoTerminal new_pools + DexScreener + RugCheck)
app.post('/api/trenches/scan', async (_req: Request, res: Response) => {
  await syncLiveMarketData(true);
  const token = trenchFeed[0] || null;
  if (!token) {
    res.status(503).json({ error: 'Aucun nouveau token Solana récupéré pour le moment.' });
    return;
  }
  res.json({ status: 'ok', token, count: trenchFeed.length });
});

// Real 1m OHLCV Candlesticks from GeckoTerminal for the selected token
app.get('/api/candles/:mint', async (req: Request, res: Response) => {
  const bot = getArenaBot(resolveRequestedBotId(req));
  const mint = String(req.params.mint || '').trim();
  let token = trenchFeed.find((t) => t.mint === mint);
  if (!token) {
    token = (await fetchSingleLiveToken(mint, webhookSignalsByMint.get(mint) || [])) || undefined;
    if (token) {
      trenchFeed = [token, ...trenchFeed.filter((t) => t.mint !== mint)].slice(0, 25);
    }
  }
  const poolAddress = token?.poolAddress || '';
  const candles = poolAddress ? await fetchPoolOhlcvCandles(poolAddress) : [];
  const markers = bot.tradeHistory
    .filter((t) => t.mint === mint)
    .map((t) => ({
      time: Math.floor(Date.parse(t.timestamp) / 1000),
      action: t.action,
      priceUsd: t.priceUsd,
      reason: t.reason,
    }));

  res.json({
    mint,
    ticker: token?.ticker || mint.slice(0, 6),
    poolAddress,
    candles,
    markers,
  });
});

// Paper buy through RiskGuard (10% max size, -30% daily kill switch)
app.post('/api/trenches/:mint/buy', async (req: Request, res: Response) => {
  const bot = getArenaBot(resolveRequestedBotId(req));
  const mint = String(req.params.mint || '');
  let token = trenchFeed.find((t) => t.mint === mint);
  if (!token) {
    const fetched = await fetchSingleLiveToken(mint, webhookSignalsByMint.get(mint) || []);
    if (fetched) {
      token = fetched;
      trenchFeed = [fetched, ...trenchFeed.filter((t) => t.mint !== mint)].slice(0, 25);
    }
  }
  if (!token) {
    res.status(404).json({ error: 'Token introuvable sur DexScreener pour le moment.' });
    return;
  }

  const liveCheck = await verifyCandidateLiveAndAntiSybil(bot, token);
  token = liveCheck.token;
  if (!liveCheck.ok) {
    const vetoReason = liveCheck.reason || 'Rejet vérification live/Sybil';
    bot.rejectedTokens.unshift({
      timestamp: new Date().toISOString(),
      mint: token.mint,
      ticker: token.ticker,
      score: token.agentScore,
      mcUsd: token.marketCapUsd,
      reason: vetoReason,
    });
    if (bot.rejectedTokens.length > 500) bot.rejectedTokens.pop();
    persistPaperLedger();
    res.status(400).json({ approved: false, reasons: [vetoReason] });
    return;
  }

  const { metrics } = getBotPortfolioState(bot);
  const decision = evaluateRiskGuard(
    token,
    bot.config,
    metrics,
    bot.activePositions.has(mint)
  );

  if (!decision.approved) {
    bot.rejectedTokens.unshift({
      timestamp: new Date().toISOString(),
      mint: token.mint,
      ticker: token.ticker,
      score: token.agentScore,
      mcUsd: token.marketCapUsd,
      reason: decision.reasons.join(' · '),
    });
    if (bot.rejectedTokens.length > 500) bot.rejectedTokens.pop();
    persistPaperLedger();
    res.status(400).json({ approved: false, reasons: decision.reasons });
    return;
  }

  const stageInfo = classifyTerminalToken(token, bot.config.terminalFilters);
  const buyCost = computeRealisticExecutionCost({
    solAmount: decision.allocatedSol,
    liquidityUsd: token.liquidityUsd,
    side: 'BUY',
    solPriceUsd: getEffectiveSolPriceUsd(),
  });
  const execPrice = token.priceUsd * buyCost.effectivePriceMult;
  const netInvested = Number(Math.max(0.01, decision.allocatedSol - buyCost.totalFeeSol).toFixed(4));
  const buyFeeRounded = Number(buyCost.totalFeeSol.toFixed(4));

  const pos: ActivePosition = {
    mint: token.mint,
    ticker: token.ticker,
    name: token.name,
    poolAddress: token.poolAddress,
    entryPriceUsd: execPrice,
    currentPriceUsd: execPrice,
    entryMcUsd: token.marketCapUsd,
    currentMcUsd: token.marketCapUsd,
    investedSol: netInvested,
    remainingSol: netInvested,
    liquidityUsd: token.liquidityUsd,
    pnlPct: 0,
    tp1Hit: false,
    botStopLossPct: decision.botStopLossPct,
    score: token.agentScore,
    kols: token.kolSignals.map((k) => k.name),
    kolAddresses: token.kolSignals.map((k) => k.wallet),
    openedAt: Date.now(),
    exitPlan: `TP1 ${bot.config.tp1Multiple}x (${bot.config.tp1SellPct}%) -> TP2 $${Math.round(bot.config.tp2TargetMcUsd / 1000)}k MC`,
    terminalStage: stageInfo.stage,
  };

  bot.activePositions.set(token.mint, pos);
  syncPumpPortalOpenPositionSubscriptions();
  appendBotTradeRecord(bot, {
    id: `buy-${bot.botId}-${Date.now()}`,
    timestamp: new Date().toISOString(),
    action: 'BUY',
    mint: token.mint,
    ticker: token.ticker,
    priceUsd: execPrice,
    mcUsd: token.marketCapUsd,
    amountSol: netInvested,
    pnlSol: 0,
    pnlPct: 0,
    feesSol: buyFeeRounded,
    reason: `[${stageInfo.stage}] MANUAL_BUY_${decision.convictionTier} (Slip ${(buyCost.slippagePct * 100).toFixed(1)}% + 1% DEX · SL ${decision.botStopLossPct}%)`,
    kols: pos.kols,
    terminalStage: stageInfo.stage,
  });

  getBotPortfolioState(bot);
  persistPaperLedger();
  res.json({ approved: true, position: pos, allocatedSol: decision.allocatedSol });
});

// Sync open positions with REAL live DexScreener prices (NO random simulation)
app.post('/api/positions/sync-prices', async (_req: Request, res: Response) => {
  const events = await syncLivePositionPrices();
  res.json({ status: 'ok', events, updatedAt: new Date().toISOString() });
});

// Manual sell (partial 50% or full 100%) at real current price + realistic exit friction
app.post('/api/positions/:mint/sell', async (req: Request, res: Response) => {
  const bot = getArenaBot(resolveRequestedBotId(req));
  const mint = String(req.params.mint || '');
  const pos = bot.activePositions.get(mint);
  if (!pos) {
    res.status(404).json({ error: 'Position not found' });
    return;
  }

  const preferredPools = pos.poolAddress ? new Map([[mint, pos.poolAddress]]) : undefined;
  const livePrices = await fetchLiveTokenPrices([mint], preferredPools);
  const live = livePrices.get(mint);
  if (live && live.priceUsd > 0 && validatePositionPriceTick(pos, live).valid) {
    pos.currentPriceUsd = live.priceUsd;
    if (live.marketCapUsd > 0) pos.currentMcUsd = live.marketCapUsd;
    pos.pnlPct = Number((((live.priceUsd - pos.entryPriceUsd) / pos.entryPriceUsd) * 100).toFixed(2));
  }

  const ratio = Math.min(1, Math.max(0.1, Number((req.body as { ratio?: number })?.ratio ?? 1)));
  const soldSol = Number((pos.remainingSol * ratio).toFixed(4));
  const sellCost = computeRealisticExecutionCost({
    solAmount: soldSol,
    liquidityUsd: pos.liquidityUsd || 4500,
    side: 'SELL',
    solPriceUsd: getEffectiveSolPriceUsd(),
  });
  const realizedExitPrice = pos.currentPriceUsd * sellCost.effectivePriceMult;
  const netPct =
    pos.entryPriceUsd > 0
      ? ((realizedExitPrice - pos.entryPriceUsd) / pos.entryPriceUsd) * 100
      : pos.pnlPct;
  const pnlSol = Number((soldSol * (netPct / 100) - sellCost.totalFeeSol).toFixed(4));
  const totalFeesRounded = Number(sellCost.totalFeeSol.toFixed(4));
  const exitReason =
    (ratio >= 0.99 ? 'MANUAL_EXIT_100%' : `MANUAL_PARTIAL_${Math.round(ratio * 100)}%`) +
    ` · Slip ${(sellCost.slippagePct * 100).toFixed(1)}% + 1% DEX`;

  appendBotTradeRecord(bot, {
    id: `manual-${bot.botId}-${Date.now()}`,
    timestamp: new Date().toISOString(),
    action: 'SELL',
    mint,
    ticker: pos.ticker,
    priceUsd: realizedExitPrice,
    mcUsd: pos.currentMcUsd,
    amountSol: soldSol,
    pnlSol,
    pnlPct: Number(netPct.toFixed(2)),
    feesSol: totalFeesRounded,
    reason: exitReason,
    kols: pos.kols,
    terminalStage: pos.terminalStage,
  });
  if (bot.botId === DEFAULT_ACTIVE_BOT_ID) {
    updateMlBracketCalibration(pos.entryMcUsd, pnlSol);
  }
  schedulePaperSellSlippageCalibration({
    botId: bot.botId,
    mint,
    ticker: pos.ticker,
    poolAddress: pos.poolAddress,
    orderKind: 'MANUAL_SELL',
    exitReason,
    soldSol,
    liquidityUsd: pos.liquidityUsd || 4500,
    quotedPriceUsdAtOrder: pos.currentPriceUsd,
    simulatedSlippagePct: sellCost.slippagePct,
    simulatedExitPriceUsd: realizedExitPrice,
  });

  if (ratio >= 0.99) {
    bot.activePositions.delete(mint);
    if (BOT_COMPETITORS[bot.botId].hasPostMortem) {
      void recordPostMortemLesson(bot, {
        mint,
        ticker: pos.ticker,
        terminalStage: pos.terminalStage,
        entryMcUsd: pos.entryMcUsd,
        exitMcUsd: pos.currentMcUsd,
        holdSeconds: Math.max(1, (Date.now() - pos.openedAt) / 1000),
        pnlSol,
        pnlPct: Number(netPct.toFixed(2)),
        exitReason,
      });
    }
  } else {
    pos.remainingSol = Number((pos.remainingSol - soldSol).toFixed(4));
    pos.tp1Hit = true;
  }

  syncPumpPortalOpenPositionSubscriptions();
  getBotPortfolioState(bot);
  persistPaperLedger();
  res.json({ status: 'ok', pnlSol });
});

// Solscan & Copytrade Wallet X-Ray Analyzer (Real RPC + Real Repo Audit)
app.get('/api/wallet/:address', async (req: Request, res: Response) => {
  const address = String(req.params.address || '').trim();
  if (address.length < 24 || address.length > 52) {
    res.status(400).json({ error: 'Invalid Solana wallet address length' });
    return;
  }

  const known = walletDirectory.get(address) || tier1Wallets.find((w) => w.address === address);
  const label = known?.name || `${address.slice(0, 4)}...${address.slice(-4)}`;

  const rpcRes = await fetchLiveWalletSwapsFromRpc(address, getSolanaRpcUrl());
  let samples: WalletTradeSample[] = rpcRes.samples;
  let source: 'live-rpc' | 'local-index' = rpcRes.source;

  if (samples.length === 0) {
    // Fallback strictly to real swaps already captured on-chain in walletTapeFeed or audit_narratives.json
    const fromTape = walletTapeFeed.filter((w) => w.walletAddress === address);
    if (fromTape.length > 0) {
      samples = fromTape.map((w) => ({
        mint: w.mint,
        ticker: w.ticker,
        buySol: w.side === 'BUY' ? w.solAmount : 0,
        sellSol: w.side === 'SELL' ? w.solAmount : 0,
        holdSeconds: Math.round(w.ageMinutes * 60),
        isRug: false,
        timestamp: w.timestamp,
      }));
      source = 'live-rpc';
    } else {
      const fromAudit = Object.values(rawAuditTokens).filter((t) =>
        (t.kols || []).some((k) => k.wallet === address)
      );
      samples = fromAudit.slice(0, 12).map((m) => {
        const kol = (m.kols || []).find((k) => k.wallet === address);
        const buySol = Number((kol?.sol_spent || 0.5).toFixed(2));
        return {
          mint: m.mint,
          ticker: m.ticker,
          buySol,
          sellSol: (m.dex_mc || 0) > 0 ? Number((buySol * 1.1).toFixed(2)) : 0,
          holdSeconds: 180,
          isRug: (m.dex_mc || 0) <= 0,
          timestamp: m.discovered_at
            ? new Date(m.discovered_at * 1000).toISOString()
            : new Date().toISOString(),
        };
      });
      source = 'local-index';
    }
  }

  const analysis = analyzeCopytradeWallet(address, label, samples, source);
  if (samples.length === 0 && rpcRes.note) {
    analysis.verdictReason = rpcRes.note;
  }

  let rollingQuality = walletRollingStats.get(address);
  if (!rollingQuality) {
    const refreshed = refreshWalletRollingStats(false);
    rollingQuality = refreshed.get(address);
  }

  res.json({
    analysis,
    rollingWinratePct: rollingQuality?.rollingWinratePct ?? null,
    rollingQuality: rollingQuality ?? {
      address,
      name: label,
      rollingWinratePct: null,
      rollingTradesCount: 0,
      rollingWinsCount: 0,
      windowSize: 20,
      updatedAt: new Date().toISOString(),
    },
    solscanUrl: `https://solscan.io/account/${address}`,
    isTier1: tier1Wallets.some((w) => w.address === address),
  });
});

app.post('/api/wallets/tier1', (req: Request, res: Response) => {
  const body = (req.body || {}) as {
    address?: string;
    name?: string;
    winrate?: number;
    totalPnl?: number;
    calls?: number;
    medianHoldSeconds?: number;
    action?: 'add' | 'remove';
  };
  const address = String(body.address || '').trim();
  if (!address) {
    res.status(400).json({ error: 'Wallet address required' });
    return;
  }

  if (body.action === 'remove') {
    const idx = tier1Wallets.findIndex((w) => w.address === address);
    if (idx !== -1) tier1Wallets.splice(idx, 1);
  } else {
    const existing = tier1Wallets.find((w) => w.address === address);
    if (!existing) {
      tier1Wallets.unshift({
        address,
        name: body.name || walletDirectory.get(address)?.name || address.slice(0, 6),
        winrate: Number(body.winrate ?? 55),
        totalPnl: Number(body.totalPnl ?? 5.0),
        calls: Number(body.calls ?? 10),
        medianHoldSeconds: Number(body.medianHoldSeconds ?? 120),
      });
    }
  }
  writeJsonSafe(TIER1_PATH, tier1Wallets);
  res.json({ status: 'ok', tier1Wallets });
});

app.post('/api/wallets/import', (req: Request, res: Response) => {
  const rawText = String((req.body as { rawText?: string })?.rawText || '');
  const { imported, skipped, evmSkipped } = parseTrackedWalletsImport(rawText);
  if (imported.length === 0) {
    res.status(400).json({
      error:
        evmSkipped > 0
          ? `${evmSkipped} adresse(s) BSC/PancakeSwap (0x...) détectée(s) mais aucune adresse Solana valide.`
          : 'No valid Solana wallet addresses found in file or text.',
    });
    return;
  }

  let addedToTier1 = 0;
  for (const w of imported) {
    walletDirectory.set(w.address, { address: w.address, name: w.name });
    if (!tier1Wallets.some((t) => t.address === w.address) && tier1Wallets.length < 50) {
      tier1Wallets.unshift({
        address: w.address,
        name: w.name,
        winrate: 56.0,
        totalPnl: 8.5,
        calls: 12,
        medianHoldSeconds: 145,
      });
      addedToTier1 += 1;
    }
  }

  writeJsonSafe(TIER1_PATH, tier1Wallets);
  res.json({
    status: 'ok',
    importedCount: imported.length,
    skippedCount: skipped,
    evmSkipped,
    addedToTier1,
    totalTracked: walletDirectory.size,
  });
});

// Refresh REAL live wallet swaps from active Solana pools
app.post('/api/tape/refresh', async (_req: Request, res: Response) => {
  await syncLiveMarketData(true);
  const event = walletTapeFeed[0] || null;
  if (!event) {
    res.status(503).json({ error: 'Aucun swap on-chain récent capturé pour le moment.' });
    return;
  }
  res.json({ status: 'ok', event, count: walletTapeFeed.length });
});

app.post('/api/ollama/test', async (req: Request, res: Response) => {
  const targetUrl = String(
    (req.body as { ollamaUrl?: string })?.ollamaUrl || getPrimaryBaselineBot().config.ollamaUrl
  ).trim();
  const baseUrl = targetUrl.replace(/\/api\/generate$/, '').replace(/\/$/, '');
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1800);
  try {
    const r = await fetch(`${baseUrl}/api/tags`, { signal: controller.signal });
    const latencyMs = Date.now() - started;
    if (!r.ok) {
      res.status(502).json({ reachable: false, latencyMs, error: `HTTP ${r.status} from ${baseUrl}` });
      return;
    }
    const data = (await r.json()) as { models?: Array<{ name: string }> };
    const models = (data.models || []).map((m) => m.name);
    res.json({ reachable: true, latencyMs, models });
  } catch (err) {
    res.json({
      reachable: false,
      latencyMs: Date.now() - started,
      models: [],
      error: err instanceof Error ? err.message : 'LAN endpoint unreachable',
    });
  } finally {
    clearTimeout(timer);
  }
});

app.post('/api/freellm/test', async (_req: Request, res: Response) => {
  const cfg = getFreeLlmConfig();
  const result = await pingFreeLlmApi(cfg);
  const now = Date.now();
  if (result.reachable) {
    freeLlmTracker.recordSuccess(now);
  } else {
    freeLlmTracker.recordFailure(result.error || 'FreeLLMAPI injoignable', result.statusCode ?? null, now);
  }
  cachedFreeLlmStatus = { ok: result.reachable, checkedAt: now };
  res.json({
    ...result,
    configured: Boolean(cfg.apiKey),
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    backoffStatus: freeLlmTracker.getStatus(Boolean(cfg.apiKey), now),
  });
});

app.post('/api/ledger/reset', (req: Request, res: Response) => {
  const resetConfig = (req.body as { resetConfig?: boolean } | undefined)?.resetConfig !== false;
  serverStartedAt = Date.now();
  narrativeAudits.length = 0;
  evolutionLog.length = 0;
  engineMintDecisionCache.clear();
  postMortemEngineMintCache.clear();
  aiRoundRobinCursor = 0;
  if (resetConfig) {
    autoEvolveEnabled = false;
    squadAutopilot = true;
  }

  for (const id of BOT_COMPETITOR_IDS) {
    const prevCfg = arenaBots[id].config;
    const v2Cfg = createArenaV2Config(id);
    const nextCfg: Partial<TraderConfig> = resetConfig
      ? {
          ...v2Cfg,
          ollamaUrl: prevCfg.ollamaUrl,
          ollamaModel: prevCfg.ollamaModel,
        }
      : {
          ...prevCfg,
          botPaused: false,
          initialCapitalSol: 2.0,
        };
    arenaBots[id] = createEmptyBotRuntime(id, nextCfg);
  }

  persistPaperLedger();
  const base = getPrimaryBaselineBot();
  res.json({
    status: 'ok',
    balanceSol: base.config.initialCapitalSol,
    serverStartedAt,
    config: base.config,
    botsCount: BOT_COMPETITOR_IDS.length,
  });
});

app.get('/api/session/export', (req: Request, res: Response) => {
  const format = String(req.query.format || 'md').toLowerCase() === 'json' ? 'json' : 'md';
  const rawBotId = String(req.query.botId || DEFAULT_ACTIVE_BOT_ID);
  const generatedAt = new Date().toISOString();
  const stamp = generatedAt.slice(0, 16).replace(/:/g, '-');
  const freeLlmCfg = getFreeLlmConfig();
  const llmStatus = freeLlmTracker.getStatus(Boolean(freeLlmCfg.apiKey));

  if (rawBotId === 'arena') {
    const botSummaries = BOT_COMPETITOR_IDS.map((id) => buildArenaBotSummary(arenaBots[id]));
    if (format === 'json') {
      const payload = {
        generatedAt,
        sessionStartedAt: serverStartedAt,
        elapsedHours: Number(((Date.now() - serverStartedAt) / 3_600_000).toFixed(3)),
        squadAutopilot,
        freeLlm: {
          model: freeLlmCfg.model,
          state: llmStatus.state,
          lastError: llmStatus.lastError,
        },
        liveStatus: {
          ...liveStatus,
          pumpPortalConnected,
          heliusConfigured,
        },
        bots: botSummaries,
        replaySamplesCount: replaySamples.length,
      };
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="trenchdesk-arena-24h-${stamp}.json"`
      );
      res.send(JSON.stringify(payload, null, 2));
      return;
    }

    const md = buildArenaComparativeMarkdown({
      generatedAt,
      sessionStartedAt: serverStartedAt,
      bots: botSummaries,
      freeLlmModel: freeLlmCfg.model,
      freeLlmState: llmStatus.state,
    });
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="trenchdesk-arena-recap-24h-${stamp}.md"`
    );
    res.send(md);
    return;
  }

  const bot = getArenaBot(rawBotId);
  const meta = BOT_COMPETITORS[bot.botId];
  const { metrics, positionsArr } = getBotPortfolioState(bot);

  const refreshedLearning = runSelfLearningCycle({
    activeConfig: bot.config,
    trades: bot.tradeHistory,
    replaySamples,
    trainingCyclesPrev: Math.max(0, bot.learningState.trainingCycles - 1),
    autoEvolveEnabled: bot.botId === DEFAULT_ACTIVE_BOT_ID ? autoEvolveEnabled : false,
    aiProviderUsed: bot.learningState.aiProviderUsed,
    evolutionLog,
    rejected: bot.rejectedTokens,
    serverStartedAt,
  });
  bot.learningState = refreshedLearning;

  if (format === 'json') {
    const payload = {
      generatedAt,
      botId: bot.botId,
      botName: meta.name,
      botDescription: meta.description,
      apiPausedCycles: bot.apiPausedCycles,
      apiPausedMinutesApprox: Math.round((bot.apiPausedCycles * 24) / 60),
      sessionStartedAt: serverStartedAt,
      elapsedHours: Number(((Date.now() - serverStartedAt) / 3_600_000).toFixed(3)),
      squadAutopilot,
      config: bot.config,
      liveStatus: {
        ...liveStatus,
        pumpPortalConnected,
        heliusConfigured,
      },
      metrics,
      positions: positionsArr,
      trades: bot.tradeHistory,
      squadCycles: bot.squadCycles,
      rejectedTokens: bot.rejectedTokens,
      postMortemLessons: bot.postMortemLessons,
      equityHistory: bot.equityHistory,
      learningState: refreshedLearning,
      replaySamplesCount: replaySamples.length,
    };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="trenchdesk-${bot.botId}-24h-${stamp}.json"`
    );
    res.send(JSON.stringify(payload, null, 2));
    return;
  }

  const markdown = buildFullSessionExportMarkdown({
    generatedAt,
    sessionStartedAt: serverStartedAt,
    config: bot.config,
    metrics,
    positions: positionsArr,
    trades: bot.tradeHistory,
    squadCycles: bot.squadCycles,
    rejectedTokens: bot.rejectedTokens,
    equityHistory: bot.equityHistory,
    learningState: refreshedLearning,
    liveStatus: {
      ...liveStatus,
      pumpPortalConnected,
      heliusConfigured,
    },
    squadAutopilot,
    botId: bot.botId,
    botName: meta.name,
    botDescription: meta.description,
    apiPausedCycles: bot.apiPausedCycles,
    apiPausedMinutesApprox: Math.round((bot.apiPausedCycles * 24) / 60),
    postMortemLessons: bot.postMortemLessons,
  });

  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="trenchdesk-${bot.botId}-24h-${stamp}.md"`
  );
  res.send(markdown);
});

app.get('/api/learning/report', (req: Request, res: Response) => {
  const bot = getArenaBot(resolveRequestedBotId(req));
  bot.learningState = runSelfLearningCycle({
    activeConfig: bot.config,
    trades: bot.tradeHistory,
    replaySamples,
    trainingCyclesPrev: Math.max(0, bot.learningState.trainingCycles - 1),
    autoEvolveEnabled: bot.botId === DEFAULT_ACTIVE_BOT_ID ? autoEvolveEnabled : false,
    aiProviderUsed: bot.learningState.aiProviderUsed,
    evolutionLog,
    rejected: bot.rejectedTokens,
    serverStartedAt,
  });
  res.json({
    report: bot.learningState.dailyReport,
    markdown: bot.learningState.dailyReport.markdownReport,
  });
});

app.post('/api/learning/train', async (req: Request, res: Response) => {
  const useAi = (req.body as { useAi?: boolean })?.useAi !== false;
  const botId = resolveRequestedBotId(req);
  const result = await executeSelfLearningTraining(useAi, botId);
  res.json({
    status: 'ok',
    learningState: result.learningState,
    appliedStrategyName: result.appliedStrategyName,
  });
});

app.post('/api/learning/apply', (req: Request, res: Response) => {
  const bot = getArenaBot(resolveRequestedBotId(req));
  const strategyId = String((req.body as { strategyId?: string })?.strategyId || '').trim();
  const candidate = bot.learningState.candidates.find((c) => c.strategyId === strategyId);
  if (!candidate) {
    res.status(404).json({ error: 'Stratégie introuvable dans les derniers backtests.' });
    return;
  }
  applyBoundedStrategyParams(bot.config, candidate.params, false);
  evolutionLog.unshift({
    timestamp: new Date().toISOString(),
    fromStrategy: 'Stratégie Active',
    toStrategy: candidate.name,
    deltaSol: candidate.vsBaselineDeltaSol,
    tradesCount: candidate.tradesCount,
  });
  if (evolutionLog.length > 30) evolutionLog.pop();

  bot.learningState = runSelfLearningCycle({
    activeConfig: bot.config,
    trades: bot.tradeHistory,
    replaySamples,
    trainingCyclesPrev: Math.max(0, bot.learningState.trainingCycles - 1),
    autoEvolveEnabled: bot.botId === DEFAULT_ACTIVE_BOT_ID ? autoEvolveEnabled : false,
    aiProviderUsed: bot.learningState.aiProviderUsed,
    evolutionLog,
    rejected: bot.rejectedTokens,
    serverStartedAt,
  });
  persistPaperLedger();
  res.json({
    status: 'ok',
    appliedName: candidate.name,
    config: bot.config,
    learningState: bot.learningState,
  });
});

app.post('/api/learning/auto-evolve', (req: Request, res: Response) => {
  const enabled = (req.body as { enabled?: boolean })?.enabled;
  autoEvolveEnabled = typeof enabled === 'boolean' ? enabled : !autoEvolveEnabled;
  const base = getPrimaryBaselineBot();
  base.learningState = {
    ...base.learningState,
    autoEvolveEnabled,
  };
  persistPaperLedger();
  res.json({
    status: 'ok',
    autoEvolveEnabled,
    learningState: base.learningState,
  });
});

app.post('/api/j7tracker', (req: Request, res: Response) => {
  const body = (req.body || {}) as {
    action?: 'add' | 'remove';
    id?: string;
    xHandle?: string;
    walletAddress?: string;
    note?: string;
  };

  if (body.action === 'remove' && body.id) {
    const idx = j7Watchlist.findIndex((j) => j.id === body.id);
    if (idx !== -1) j7Watchlist.splice(idx, 1);
    persistPaperLedger();
    res.json({ status: 'ok', j7Watchlist });
    return;
  }

  const xHandle = String(body.xHandle || '').trim();
  const walletAddress = String(body.walletAddress || '').trim();
  if (!xHandle || !walletAddress) {
    res.status(400).json({ error: 'Both X handle and Solana wallet address are required' });
    return;
  }

  j7Watchlist.unshift({
    id: `j7-${Date.now()}`,
    xHandle: xHandle.startsWith('@') ? xHandle : `@${xHandle}`,
    walletAddress,
    note: String(body.note || 'J7Tracker custom signal').trim(),
    addedAt: new Date().toISOString(),
  });
  persistPaperLedger();
  res.json({ status: 'ok', j7Watchlist });
});

app.post('/api/squad/autopilot', (req: Request, res: Response) => {
  const enabled = (req.body as { enabled?: boolean })?.enabled;
  if (typeof enabled === 'boolean') {
    squadAutopilot = enabled;
  } else {
    squadAutopilot = !squadAutopilot;
  }
  persistPaperLedger();
  res.json({ status: 'ok', squadAutopilot });
});

// Parallel 4-Bot Arena Cycle
app.post('/api/arena/run-cycle', async (_req: Request, res: Response) => {
  await syncLiveMarketData(true);
  await syncLivePositionPrices();
  const cycles = await runArenaAutopilotRound(false);
  const bots = BOT_COMPETITOR_IDS.map((id) => buildArenaBotSummary(arenaBots[id]));
  res.json({ status: 'ok', cycles, bots });
});

// Single-Bot Autonomous Cycle on REAL live Solana tokens
app.post('/api/squad/run-cycle', async (req: Request, res: Response) => {
  const bot = getArenaBot(resolveRequestedBotId(req));
  const targetMint = String((req.body as { mint?: string })?.mint || '').trim();
  await syncLiveMarketData(!targetMint);

  const candidate = targetMint
    ? trenchFeed.find((t) => t.mint === targetMint)
    : findNextCandidateForBot(bot, true);

  if (!candidate) {
    res.status(409).json({
      error:
        'Aucun nouveau token live disponible pour les filtres de ce moteur pour le moment.',
    });
    return;
  }

  await syncLivePositionPrices();
  const cycle = await evaluateAndRecordBotCycle(bot, candidate);
  if (!cycle) {
    res.status(503).json({
      error:
        'FreeLLMAPI temporairement indisponible ou limité : achats IA mis en pause équitablement sans bascule locale.',
      apiPaused: true,
    });
    return;
  }
  res.json({ status: 'ok', cycle, botId: bot.botId });
});

// Server-side AI Judge (Local Ollama qwen3.5:9b first, automatic @google/genai fallback)
app.post('/api/judge/evaluate', async (req: Request, res: Response) => {
  const body = (req.body || {}) as { mint?: string; ticker?: string; contextText?: string };
  const mint = String(body.mint || '');
  const token = trenchFeed.find((t) => t.mint === mint);
  const ticker = String(body.ticker || token?.ticker || 'UNKNOWN');
  const contextText =
    String(body.contextText || '').trim() ||
    (token
      ? `Live Solana token ${token.ticker} (${token.name}), age ${token.ageMinutes}m on ${token.dexId || token.launchpad}, MC $${token.marketCapUsd}, liquidity $${token.liquidityUsd}, 5m vol $${token.volume5mUsd}, buys/sells ${token.buys5m}/${token.sells5m}, X link: ${token.twitterPulse?.xUrl || 'none'}, KOLs: ${token.kolSignals.map((k) => `${k.name} (${k.solSpent} SOL)`).join(', ') || 'none'}.`
      : '');

  if (!contextText) {
    res.status(400).json({ error: 'Token mint or narrative context text is required' });
    return;
  }

  const systemPrompt =
    'You are a Solana ultra-early (<10m) memecoin quantitative Judge. ' +
    'Evaluate whether the token narrative is an authentic organic catalyst or coordinated shill spam. ' +
    'Respond strictly in JSON matching the requested schema.';

  const freeLlmCfg = getFreeLlmConfig();
  const freeLlmOnline = await checkFreeLlmCached();
  if (freeLlmOnline) {
    const freeResult = await queryFreeLlmNarrativeJudge(
      freeLlmCfg,
      systemPrompt,
      `Evaluate this live Solana <10m trench signal and summarize risk/catalyst concisely in French:\n\n${contextText}`,
      ticker,
      freeLlmTracker
    );
    if (freeResult) {
      const strength = freeResult.verdict.narrativeStrength;
      if (token) {
        token.narrativeScore = strength;
        token.agentScore = Math.min(100, Math.round(45 + strength + token.kolSignals.length * 8));
      }
      const audit: NarrativeAuditEntry = {
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString(),
        provider: `FreeLLMAPI (${freeResult.modelUsed})`,
        ticker,
        mint,
        externalCatalyst: freeResult.verdict.externalCatalyst,
        shillPatternDetected: freeResult.verdict.shillPatternDetected,
        narrativeStrength: strength,
        keywords: freeResult.verdict.keywords,
        summary: freeResult.verdict.summary,
      };
      narrativeAudits.unshift(audit);
      if (narrativeAudits.length > 30) narrativeAudits.pop();
      persistPaperLedger();
      res.json({ audit });
      return;
    }
  }

  const ollamaOnline = await checkOllamaCached();
  const baseCfg = getPrimaryBaselineBot().config;
  if (ollamaOnline) {
    try {
      const r = await fetch(baseCfg.ollamaUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: baseCfg.ollamaModel,
          prompt: `${systemPrompt}\n\nData:\n${contextText}`,
          stream: false,
          format: 'json',
        }),
      });
      if (r.ok) {
        const data = (await r.json()) as { response?: string };
        const parsed = JSON.parse(data.response || '{}') as Record<string, unknown>;
        const audit: NarrativeAuditEntry = {
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString(),
          provider: `ollama:${baseCfg.ollamaModel}`,
          ticker,
          mint,
          externalCatalyst: Boolean(parsed.externalCatalyst),
          shillPatternDetected: Boolean(parsed.shillPatternDetected),
          narrativeStrength: Math.min(45, Math.max(0, Math.round(Number(parsed.narrativeStrength ?? 25)))),
          keywords: Array.isArray(parsed.keywords) ? parsed.keywords.map(String) : [ticker],
          summary: String(parsed.summary || 'Evaluated by local Ollama Judge.'),
        };
        narrativeAudits.unshift(audit);
        persistPaperLedger();
        res.json({ audit });
        return;
      }
    } catch {
      // Fall through to Gemini cloud fallback
    }
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(503).json({
      error:
        'FreeLLMAPI (port 3001) et Ollama sont hors-ligne, et GEMINI_API_KEY n’est pas configuré en secours.',
    });
    return;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Evaluate this live Solana <10m trench signal and summarize risk/catalyst concisely in French:\n\n${contextText}`,
      config: {
        systemInstruction: systemPrompt,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            externalCatalyst: { type: Type.BOOLEAN },
            shillPatternDetected: { type: Type.BOOLEAN },
            narrativeStrength: {
              type: Type.INTEGER,
              description: 'Score from 0 to 45 based on organic narrative strength.',
            },
            keywords: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            summary: { type: Type.STRING },
          },
          required: ['externalCatalyst', 'shillPatternDetected', 'narrativeStrength', 'keywords', 'summary'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}') as {
      externalCatalyst?: boolean;
      shillPatternDetected?: boolean;
      narrativeStrength?: number;
      keywords?: string[];
      summary?: string;
    };

    const strength = Math.min(45, Math.max(0, Math.round(Number(parsed.narrativeStrength ?? 0))));
    if (token) {
      token.narrativeScore = strength;
      token.agentScore = Math.min(100, Math.round(45 + strength + token.kolSignals.length * 8));
    }

    const audit: NarrativeAuditEntry = {
      id: `aud-${Date.now()}`,
      timestamp: new Date().toISOString(),
      provider: 'gemini-4-hydrogen',
      ticker,
      mint,
      externalCatalyst: Boolean(parsed.externalCatalyst),
      shillPatternDetected: Boolean(parsed.shillPatternDetected),
      narrativeStrength: strength,
      keywords: Array.isArray(parsed.keywords) ? parsed.keywords : [ticker],
      summary: String(parsed.summary || 'Analyse terminée.'),
    };
    narrativeAudits.unshift(audit);
    if (narrativeAudits.length > 30) narrativeAudits.pop();
    persistPaperLedger();

    res.json({ audit });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gemini Judge evaluation failed';
    res.status(502).json({ error: message });
  }
});

// Helius Webhook Ingestion (same contract as agents/helius_listener.py)
app.post(
  '/webhook',
  createWebhookAuthMiddleware(() => process.env.HELIUS_WEBHOOK_SECRET),
  (req: Request, res: Response) => {
  const events = Array.isArray(req.body) ? req.body : req.body ? [req.body] : [];
  let ingested = 0;

  for (const ev of events) {
    if (!ev || typeof ev !== 'object') continue;
    const feePayer = typeof ev.feePayer === 'string' ? ev.feePayer : '';
    const knownKol = walletDirectory.get(feePayer);
    if (!knownKol) continue;

    const tokenTransfers = Array.isArray(ev.tokenTransfers) ? ev.tokenTransfers : [];
    for (const t of tokenTransfers) {
      const tm = String(t?.mint || '');
      if (!tm || IGNORED_MINTS.has(tm)) continue;
      if (t.toUserAccount === feePayer) {
        ingested += 1;
        void handleKolTradeEvent({
          wallet: feePayer,
          mint: tm,
          side: 'BUY',
          solAmount: 1.0,
          at: Date.now(),
        });
      } else if (t.fromUserAccount === feePayer) {
        ingested += 1;
        void handleKolTradeEvent({
          wallet: feePayer,
          mint: tm,
          side: 'SELL',
          solAmount: 1.0,
          at: Date.now(),
        });
      }
    }
  }
  res.json({ status: 'ok', ingested });
});

app.get('/health', async (_req: Request, res: Response) => {
  const [ollamaOnline, freeLlmOnline] = await Promise.all([
    checkOllamaCached(),
    checkFreeLlmCached(),
  ]);
  const totalOpenPositions = BOT_COMPETITOR_IDS.reduce(
    (sum, id) => sum + arenaBots[id].activePositions.size,
    0
  );
  res.json({
    status: 'ok',
    botPaused: getPrimaryBaselineBot().config.botPaused,
    trackedWallets: walletDirectory.size,
    activePositions: totalOpenPositions,
    arenaBotsCount: BOT_COMPETITOR_IDS.length,
    pumpPortalConnected,
    freeLlmOnline,
    ollamaOnline,
    ledgerPersisted: Boolean(lastLedgerSavedAt),
    realTokensCount: trenchFeed.length,
    setupConfigured: Boolean(
      (process.env.HELIUS_RPC_URL || '').trim() ||
        (process.env.PUMPPORTAL_API_KEY || '').trim() ||
        (process.env.DASHBOARD_API_KEY || '').trim()
    ),
  });
});

// ── Vite Dev Middleware / Production Static Serving ───────────────────────────

async function startServer() {
  const PORT = 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(BASE_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `TrenchDesk 4x4 (16-Bot) Arena live server on http://0.0.0.0:${PORT} (${walletDirectory.size} real KOL wallets)`
    );
    logSecurityEnvWarnings();
    if (!(process.env.HELIUS_RPC_URL || '').trim() && !(process.env.PUMPPORTAL_API_KEY || '').trim()) {
      console.log('[Setup] Assistant graphique prêt sur http://127.0.0.1:3000/?setup=1');
    }

    startPumpPortalStream({
      onStatusChange: (connected) => {
        pumpPortalConnected = connected;
        liveStatus.pumpPortalConnected = connected;
      },
      onNewToken: (ev) => {
        if (ev.traderPublicKey && ev.solAmount && ev.solAmount >= 0.15) {
          const known = walletDirectory.get(ev.traderPublicKey);
          webhookTapeEvents.unshift({
            id: `pp-create-${ev.signature || ev.mint}`,
            walletAddress: ev.traderPublicKey,
            walletName: known
              ? known.name
              : `${ev.traderPublicKey.slice(0, 4)}...${ev.traderPublicKey.slice(-4)}`,
            side: 'BUY',
            solAmount: Number(ev.solAmount.toFixed(2)),
            mint: ev.mint,
            ticker: ev.ticker,
            mcUsd: ev.mcUsd,
            ageMinutes: 0.1,
            timestamp: new Date().toISOString(),
            isTier1: Boolean(known && tier1Wallets.some((w) => w.address === ev.traderPublicKey)),
          });
          if (webhookTapeEvents.length > 30) webhookTapeEvents.pop();
        }
        if (Date.now() - lastMarketSyncMs > 30_000) {
          void syncLiveMarketData(true);
        }
      },
      onMigrationToken: () => {
        if (Date.now() - lastMarketSyncMs > 15_000) {
          void syncLiveMarketData(true);
        }
      },
      onAccountTrade: (ev) => {
        void handleKolTradeEvent(ev);
      },
      onTokenTrade: (ev) => {
        pumpPortalLiveQuotes.set(ev.mint, {
          priceUsd: ev.priceUsd,
          marketCapUsd: ev.marketCapUsd,
          liquidityUsd: ev.liquidityUsd,
          marketCapSol: ev.marketCapSol,
          vSolInBondingCurve: ev.vSolInBondingCurve,
          at: ev.at,
        });
        if (pumpPortalLiveQuotes.size > 200) {
          const oldest = pumpPortalLiveQuotes.keys().next().value;
          if (oldest) pumpPortalLiveQuotes.delete(oldest);
        }
        // Trigger sub-second exit evaluation when an open position sees a sharp WS swing or crosses SL/TP/Breakeven
        let shouldTriggerFastExit = false;
        for (const id of BOT_COMPETITOR_IDS) {
          const bot = arenaBots[id];
          const pos = bot.activePositions.get(ev.mint);
          if (!pos || pos.currentPriceUsd <= 0 || ev.priceUsd <= 0) continue;
          const pctMoveFromLast = ((ev.priceUsd - pos.currentPriceUsd) / pos.currentPriceUsd) * 100;
          const impliedMult = pos.entryPriceUsd > 0 ? ev.priceUsd / pos.entryPriceUsd : 1;
          const impliedPnlPct = (impliedMult - 1) * 100;
          const crossesSl = impliedPnlPct <= pos.botStopLossPct + 1.5;
          const crossesTp1 = !pos.tp1Hit && impliedMult >= (bot.config.tp1Multiple ?? 2) * 0.96;
          const crossesBreakeven = pos.tp1Hit && impliedMult <= 1.13;
          if (pctMoveFromLast <= -4 || pctMoveFromLast >= 8 || crossesSl || crossesTp1 || crossesBreakeven) {
            shouldTriggerFastExit = true;
            break;
          }
        }
        if (shouldTriggerFastExit) {
          void syncLivePositionPrices(true).catch(() => undefined);
        }
      },
      getSolPriceUsd: getEffectiveSolPriceUsd,
      getSubscribedMints: getOpenPositionMintsList,
      onStreamControls: (ctrl) => {
        syncTokenTradeSubscriptions = ctrl.syncTokenSubscriptions;
        syncPumpPortalOpenPositionSubscriptions();
      },
      trackedKeys: Array.from(
        new Set([
          ...tier1Wallets.map((w) => w.address),
          ...Array.from(walletDirectory.keys()).filter((addr) => addr && !addr.startsWith('0x')),
        ])
      ).slice(0, 500),
      pumpPortalApiKey: process.env.PUMPPORTAL_API_KEY,
    });

    // 2. Immediately fetch live Solana launches & run initial parallel 4x4 Arena cycle on boot
    void (async () => {
      try {
        await syncLiveMarketData(true);
        if (getPrimaryBaselineBot().squadCycles.length === 0 && trenchFeed.length > 0 && squadAutopilot) {
          await runArenaAutopilotRound(false);
        }
        if (replaySamples.length >= 2) {
          await executeSelfLearningTraining(false);
        }
      } catch (err) {
        console.error('[BootSync]', err);
      }
    })();

    // 3. Fast 2s exit polling (PumpPortal WS + on-chain RPC Bonding Curve + DexScreener fallback)
    setInterval(() => {
      const hasOpen = BOT_COMPETITOR_IDS.some((id) => arenaBots[id].activePositions.size > 0);
      if (hasOpen) {
        void syncLivePositionPrices().catch((err) => console.error('[PriceSyncLoop]', err));
      }
    }, 2_000);

    // 4. Background live market scan & 4-Bot Parallel Arena Auto-Pilot every 24s
    setInterval(() => {
      void (async () => {
        try {
          await syncLiveMarketData(false);
          if (squadAutopilot && trenchFeed.length > 0) {
            await runArenaAutopilotRound(false);
          }
        } catch (err) {
          console.error('[ArenaAutopilotLoop]', err);
        }
      })();
    }, 24_000);

    // 5. Continuous Autonomous Self-Learning Replay loop every 3 minutes (local OOS backtest on Bot 1)
    setInterval(() => {
      if (replaySamples.length >= 2) {
        void executeSelfLearningTraining(false).catch((err) =>
          console.error('[SelfLearningLoop]', err)
        );
      }
    }, 180_000);

    // 6. Hourly rolling winrate calculation across last 20 trades initiated by each KOL wallet (no auto-removal)
    refreshWalletRollingStats(true);
    setInterval(() => {
      try {
        refreshWalletRollingStats(true);
      } catch (err) {
        console.error('[WalletQualityLoop]', err);
      }
    }, 3_600_000);
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('[UnhandledRejection]', reason);
});

startServer();
