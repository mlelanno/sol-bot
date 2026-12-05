import type {
  ActivePosition,
  AgentCheckItem,
  AgentStepReport,
  CapitalHierarchy,
  ConvictionTier,
  PortfolioMetrics,
  SquadCycleReport,
  TerminalFiltersConfig,
  TerminalStage,
  TradeRecord,
  TraderConfig,
  TrenchToken,
  TwitterPulse,
  WalletAnalysis,
  WalletTradeEvent,
} from './lib/engines/tradingEngine';

import type { LiveSourceStatus, OhlcvCandle } from './lib/feeds/liveSolanaFeed';
import type {
  BacktestReport,
  BracketInsight,
  DailyDebriefReport,
  EvolutionEvent,
  LearningState,
  ReadinessCriterion,
  StrategyParams,
} from './lib/engines/selfLearningEngine';
import type {
  AnyBotId,
  ArenaBotSummary,
  BotCompetitorMeta,
  BotEngineId,
  BotEngineMeta,
  BotSlotId,
  BotStrategyId,
  BotStrategyMeta,
  PostMortemLesson,
} from './lib/engines/arenaEngine';

export type {
  ActivePosition,
  AgentCheckItem,
  AgentStepReport,
  CapitalHierarchy,
  ConvictionTier,
  PortfolioMetrics,
  SquadCycleReport,
  TerminalFiltersConfig,
  TerminalStage,
  TradeRecord,
  TraderConfig,
  TrenchToken,
  TwitterPulse,
  WalletAnalysis,
  WalletTradeEvent,
  LiveSourceStatus,
  OhlcvCandle,
  BacktestReport,
  BracketInsight,
  DailyDebriefReport,
  EvolutionEvent,
  LearningState,
  ReadinessCriterion,
  StrategyParams,
  AnyBotId,
  ArenaBotSummary,
  BotCompetitorMeta,
  BotEngineId,
  BotEngineMeta,
  BotSlotId,
  BotStrategyId,
  BotStrategyMeta,
  PostMortemLesson,
};

export interface RejectedEntry {
  timestamp: string;
  mint: string;
  ticker: string;
  score: number;
  mcUsd: number;
  reason: string;
}

export interface Tier1Wallet {
  address: string;
  name: string;
  winrate: number;
  totalPnl: number;
  calls: number;
  medianHoldSeconds: number;
}

export interface J7WatchItem {
  id: string;
  xHandle: string;
  walletAddress: string;
  note: string;
  addedAt: string;
}

export interface NarrativeAuditEntry {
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

export interface GithubAuditSummary {
  solanaWalletsTotal: number;
  evmPancakeWalletsTotal: number;
  uniqueKolNames: number;
  topClusters: Array<{ name: string; walletCount: number }>;
  legacyDiscoveriesTotal: number;
  legacyZeroMcCount: number;
  legacyWinratePct: number;
  legacyMaxDrawdownPct: number;
}

export interface EquityPoint {
  time: string;
  balanceSol: number;
  pnlPct: number;
}

export interface DashboardState {
  timestamp: string;
  serverStartedAt: number;
  activeBotId?: BotSlotId;
  config: TraderConfig;
  capitalHierarchy: CapitalHierarchy;
  githubAudit: GithubAuditSummary;
  liveStatus: LiveSourceStatus;
  squadAutopilot: boolean;
  squadCycles: SquadCycleReport[];
  metrics: PortfolioMetrics;
  equityHistory: EquityPoint[];
  trenches: TrenchToken[];
  walletTapeFeed: WalletTradeEvent[];
  positions: ActivePosition[];
  trades: TradeRecord[];
  rejected: RejectedEntry[];
  postMortemLessons?: PostMortemLesson[];
  tier1Wallets: Tier1Wallet[];
  trackedWalletsCount: number;
  j7Watchlist: J7WatchItem[];
  mlWeights: Record<string, unknown>;
  perfBaseline: Record<string, number>;
  narrativeAudits: NarrativeAuditEntry[];
  learningState: LearningState;
  arena?: {
    activeBotId: BotSlotId;
    bots: ArenaBotSummary[];
    freeLlmPausedBotsCount: number;
  };
  hardwareStatus: {
    orchestrator: string;
    freeLlmReachable: boolean;
    freeLlmConfigured: boolean;
    freeLlmModel: string;
    freeLlmUrl: string;
    freeLlmState: 'unconfigured' | 'online' | 'backoff' | 'offline';
    freeLlmConsecutiveFailures: number;
    freeLlmBackoffUntil: number | null;
    freeLlmLastError: string | null;
    ollamaReachable: boolean;
    ollamaModel: string;
    geminiConfigured: boolean;
    grokConfigured: boolean;
    ledgerPersisted: boolean;
    ledgerSavedAt: string | null;
  };
}
