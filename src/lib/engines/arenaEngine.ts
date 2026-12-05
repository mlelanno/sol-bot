import {
  DEFAULT_TRADER_CONFIG,
  classifyTerminalToken,
  cloneTerminalFilters,
  computeCapitalHierarchy,
  computeRealisticExecutionCost,
  evaluateRiskGuard,
  isPumpEcosystemPool,
  isTokenMigratedPool,
  type ActivePosition,
  type AgentStepReport,
  type ConvictionTier,
  type PortfolioMetrics,
  type SquadCycleReport,
  type TerminalFiltersConfig,
  type TerminalStage,
  type TradeRecord,
  type TraderConfig,
  type TrenchToken,
} from './tradingEngine';
import type { OhlcvMomentumSummary } from '../feeds/liveSolanaFeed';

export type BotEngineId =
  | 'baseline'
  | 'ai_postmortem'
  | 'ai_terminal_veto'
  | 'ai_pump_free';

export type BotStrategyId =
  | 's1_migrated'
  | 's2_soon_breakout'
  | 's3_early_sniper'
  | 's4_conv_runner';

export type BotSlotId = `${BotEngineId}__${BotStrategyId}`;
export type AnyBotId = BotSlotId | BotEngineId;

export interface BotEngineMeta {
  id: BotEngineId;
  shortName: string;
  name: string;
  modeLabel: string;
  description: string;
  usesAi: boolean;
  respectsTerminalFilters: boolean;
  hasPostMortem: boolean;
  colorHex: string;
}

export interface BotStrategyMeta {
  id: BotStrategyId;
  shortName: string;
  name: string;
  badge: string;
  description: string;
  colorHex: string;
  freeAiMinMcUsd: number;
  freeAiMinLiqUsd: number;
  freeAiPromptRule: string;
}

export interface BotCompetitorMeta {
  id: BotSlotId;
  engineId: BotEngineId;
  strategyId: BotStrategyId;
  shortName: string;
  name: string;
  modeLabel: string;
  strategyLabel: string;
  description: string;
  usesAi: boolean;
  respectsTerminalFilters: boolean;
  hasPostMortem: boolean;
  colorHex: string;
}

export const BOT_ENGINE_IDS: BotEngineId[] = [
  'baseline',
  'ai_postmortem',
  'ai_terminal_veto',
  'ai_pump_free',
];

export const BOT_STRATEGY_IDS: BotStrategyId[] = [
  's1_migrated',
  's2_soon_breakout',
  's3_early_sniper',
  's4_conv_runner',
];

export const BOT_ENGINES: Record<BotEngineId, BotEngineMeta> = {
  baseline: {
    id: 'baseline',
    shortName: 'Bot 1 · Quant',
    name: 'Bot 1 · Moteur Actuel (Quant Terminal)',
    modeLabel: 'Déterministe · Filtres Terminal',
    description:
      'Moteur témoin déterministe : filtres de stratégie stricts, RugCheck fail-closed et paliers TP/SL fixes sans veto IA.',
    usesAi: false,
    respectsTerminalFilters: true,
    hasPostMortem: false,
    colorHex: '#0f172a',
  },
  ai_postmortem: {
    id: 'ai_postmortem',
    shortName: 'Bot 2 · IA + PM',
    name: 'Bot 2 · Décideur IA + Journal Post-Mortem',
    modeLabel: 'FreeLLMAPI · Mémoire Réflexive',
    description:
      'Mêmes filtres de stratégie & anti-rug, piloté par FreeLLMAPI avec journal post-mortem persistant par slot.',
    usesAi: true,
    respectsTerminalFilters: true,
    hasPostMortem: true,
    colorHex: '#2563eb',
  },
  ai_terminal_veto: {
    id: 'ai_terminal_veto',
    shortName: 'Bot 3 · Veto IA',
    name: 'Bot 3 · Stratégie + Veto & Sizing IA',
    modeLabel: 'FreeLLMAPI · Juge A/B',
    description:
      'Reçoit exactement les mêmes candidats validés que Bot 1 sur la même stratégie, puis FreeLLMAPI tranche (BUY/VETO, sizing, TP/SL).',
    usesAi: true,
    respectsTerminalFilters: true,
    hasPostMortem: false,
    colorHex: '#059669',
  },
  ai_pump_free: {
    id: 'ai_pump_free',
    shortName: 'Bot 4 · IA Libre',
    name: 'Bot 4 · IA Libre Pump.fun / PumpSwap',
    modeLabel: 'FreeLLMAPI · Sans Verrou Stage',
    description:
      'Évalue librement tout token Pump.fun / PumpSwap audité RugCheck sans verrou strict d’âge/stage, guidé par le mandat de sa stratégie et son journal post-mortem.',
    usesAi: true,
    respectsTerminalFilters: false,
    hasPostMortem: true,
    colorHex: '#d97706',
  },
};

export const BOT_STRATEGIES: Record<BotStrategyId, BotStrategyMeta> = {
  s1_migrated: {
    id: 's1_migrated',
    shortName: 'S1 · Migrated',
    name: 'S1 · Migrated Momentum',
    badge: 'MIGRATED',
    description:
      'Pools PumpSwap/Raydium migrées >= $20k MC, Liq >= $10k, B/S >= 1.25x. TP1 1.75x (55%), TP2 $120k, SL [-15%,-26%], TimeStop 10m.',
    colorHex: '#0284c7',
    freeAiMinMcUsd: 18_000,
    freeAiMinLiqUsd: 7_000,
    freeAiPromptRule:
      'Mandat S1 Migrated Momentum : privilégier la continuité après migration (>= $18k MC, liquidité épaisse) et viser TP2 $120k.',
  },
  s2_soon_breakout: {
    id: 's2_soon_breakout',
    shortName: 'S2 · Soon',
    name: 'S2 · Soon Breakout',
    badge: 'SOON',
    description:
      'Courbe pré-migration 2–35m, MC >= $14k, Liq >= $6k, B/S >= 1.35x, Top10 <= 21%. TP1 1.70x (60%), TP2 $65k, SL [-14%,-24%], 5m.',
    colorHex: '#7c3aed',
    freeAiMinMcUsd: 12_000,
    freeAiMinLiqUsd: 5_000,
    freeAiPromptRule:
      'Mandat S2 Soon Breakout : cibler les cassures pré-migration (>= $12k MC, B/S >= 1.35x, Top10 <= 21%) avec sortie disciplinée 5m.',
  },
  s3_early_sniper: {
    id: 's3_early_sniper',
    shortName: 'S3 · Sniper',
    name: 'S3 · Early Sniper',
    badge: 'NEW <2.5m',
    description:
      'Ultra-early <= 2.5m, MC >= $10k, Liq >= $4.5k, Vol >= $5k, B/S >= 1.65x, Top10 <= 19%. TP1 1.55x (65%), TP2 $55k, SL [-12%,-19%], 3m.',
    colorHex: '#dc2626',
    freeAiMinMcUsd: 8_000,
    freeAiMinLiqUsd: 4_000,
    freeAiPromptRule:
      'Mandat S3 Early Sniper : capturer l’impulsion initiale nette (B/S >= 1.65x, Liq >= $4.5k) et sécuriser TP1 rapide 1.55x (65%) sous 3 minutes.',
  },
  s4_conv_runner: {
    id: 's4_conv_runner',
    shortName: 'S4 · Runner',
    name: 'S4 · Conviction Runner',
    badge: 'RUNNER',
    description:
      'Multi-stages sélectif Top10 <= 18%, Score >= 68, Liq >= $8k. TP1 2.00x (50%), TP2 $150k, SL [-18%,-30%], 12m.',
    colorHex: '#0d9488',
    freeAiMinMcUsd: 14_000,
    freeAiMinLiqUsd: 6_500,
    freeAiPromptRule:
      'Mandat S4 Conviction Runner : exiger distribution propre (Top10 <= 18%) et laisser courir les vrais runners jusqu’à TP2 $150k.',
  },
};

export function makeBotSlotId(engineId: BotEngineId, strategyId: BotStrategyId): BotSlotId {
  return `${engineId}__${strategyId}`;
}

export const BOT_COMPETITOR_IDS: BotSlotId[] = BOT_ENGINE_IDS.flatMap((engineId) =>
  BOT_STRATEGY_IDS.map((strategyId) => makeBotSlotId(engineId, strategyId))
);

const STRATEGY_SHADES: Record<BotEngineId, Record<BotStrategyId, string>> = {
  baseline: {
    s1_migrated: '#0f172a',
    s2_soon_breakout: '#334155',
    s3_early_sniper: '#475569',
    s4_conv_runner: '#64748b',
  },
  ai_postmortem: {
    s1_migrated: '#1d4ed8',
    s2_soon_breakout: '#2563eb',
    s3_early_sniper: '#3b82f6',
    s4_conv_runner: '#60a5fa',
  },
  ai_terminal_veto: {
    s1_migrated: '#047857',
    s2_soon_breakout: '#059669',
    s3_early_sniper: '#10b981',
    s4_conv_runner: '#34d399',
  },
  ai_pump_free: {
    s1_migrated: '#b45309',
    s2_soon_breakout: '#d97706',
    s3_early_sniper: '#f59e0b',
    s4_conv_runner: '#fbbf24',
  },
};

export const BOT_COMPETITORS: Record<BotSlotId, BotCompetitorMeta> = Object.fromEntries(
  BOT_ENGINE_IDS.flatMap((engineId) => {
    const engine = BOT_ENGINES[engineId];
    const engineNum = BOT_ENGINE_IDS.indexOf(engineId) + 1;
    return BOT_STRATEGY_IDS.map((strategyId) => {
      const strat = BOT_STRATEGIES[strategyId];
      const id = makeBotSlotId(engineId, strategyId);
      const meta: BotCompetitorMeta = {
        id,
        engineId,
        strategyId,
        shortName: `B${engineNum} · ${strat.shortName}`,
        name: `${engine.name} × ${strat.name}`,
        modeLabel: `${engine.modeLabel} · ${strat.badge}`,
        strategyLabel: strat.name,
        description: `${engine.description} | ${strat.description}`,
        usesAi: engine.usesAi,
        respectsTerminalFilters: engine.respectsTerminalFilters,
        hasPostMortem: engine.hasPostMortem,
        colorHex: STRATEGY_SHADES[engineId][strategyId],
      };
      return [id, meta];
    });
  })
) as Record<BotSlotId, BotCompetitorMeta>;

export interface PostMortemLesson {
  id: string;
  timestamp: string;
  botId: AnyBotId;
  mint: string;
  ticker: string;
  terminalStage?: TerminalStage;
  dexId?: string;
  entryMcUsd: number;
  exitMcUsd: number;
  holdSeconds: number;
  pnlSol: number;
  pnlPct: number;
  exitReason: string;
  outcome: 'WIN' | 'LOSS';
  cause: string;
  patternToAvoidOrRepeat: string;
  nextRule: string;
  provider: string;
}

export interface AiTradeDecision {
  approved: boolean;
  allocationPct: number;
  tp1Multiple: number;
  tp2TargetMcUsd: number;
  stopLossPct: number;
  timeStopMinutes: number;
  reasoning: string;
}

export interface ArenaBotSummary {
  botId: AnyBotId;
  meta: BotCompetitorMeta | BotEngineMeta;
  status: 'ACTIVE' | 'PAUSED_API_LIMIT' | 'KILL_SWITCH' | 'PAUSED_USER';
  solBalance: number;
  unrealizedPnlSol: number;
  effectiveEquitySol: number;
  totalPnlSol: number;
  totalPnlPct: number;
  dailyDrawdownPct: number;
  winratePct: number;
  profitFactor: number;
  maxDrawdownPct: number;
  closedTradesCount: number;
  winsCount: number;
  lossesCount: number;
  totalBuysCount: number;
  activePositionsCount: number;
  totalFeesPaidSol: number;
  apiPausedCycles: number;
  apiPausedMinutesApprox: number;
  postMortemCount: number;
  lastDecisionNote: string | null;
  equityHistory: Array<{ time: string; balanceSol: number; pnlPct: number }>;
  recentLessons: PostMortemLesson[];
  metrics: PortfolioMetrics;
  positions: ActivePosition[];
  trades: TradeRecord[];
  rejectedCount: number;
}

export function isBotEngineId(val: string | undefined | null): val is BotEngineId {
  return (
    val === 'baseline' ||
    val === 'ai_postmortem' ||
    val === 'ai_terminal_veto' ||
    val === 'ai_pump_free'
  );
}

export function isBotStrategyId(val: string | undefined | null): val is BotStrategyId {
  return (
    val === 's1_migrated' ||
    val === 's2_soon_breakout' ||
    val === 's3_early_sniper' ||
    val === 's4_conv_runner'
  );
}

export function isBotCompetitorId(val: string | undefined | null): val is BotSlotId {
  return typeof val === 'string' && Object.prototype.hasOwnProperty.call(BOT_COMPETITORS, val);
}

export function resolveBotEngineId(botId: string | undefined | null): BotEngineId {
  if (isBotCompetitorId(botId)) return BOT_COMPETITORS[botId].engineId;
  if (isBotEngineId(botId)) return botId;
  return 'baseline';
}

export function resolveBotStrategyId(botId: string | undefined | null): BotStrategyId {
  if (isBotCompetitorId(botId)) return BOT_COMPETITORS[botId].strategyId;
  return 's1_migrated';
}

export function resolveBotSlotId(botId: string | undefined | null): BotSlotId {
  if (isBotCompetitorId(botId)) return botId;
  if (isBotEngineId(botId)) return makeBotSlotId(botId, 's1_migrated');
  return 'baseline__s1_migrated';
}

/**
 * Strategy V2 calibrated from 24h Arena audit:
 * - Cuts sub-$9k/$12k micro-cap bleeders where 87% of Bot 1 losses occurred
 * - Takes TP1 earlier at 1.75x (60% sold -> >100% principal recovered + post-TP1 breakeven shield)
 * - Tightens SL band to [-15%, -28%] and stagnant time-stop to 6m
 * - Bot 3 shares exact baseline config for clean A/B comparison
 */
export function createMatrixBotConfig(
  engineId: BotEngineId,
  strategyId: BotStrategyId
): TraderConfig {
  const defaultNewPairs = { maxAgeMinutes: 3, minVolumeUsd: 4000, minMarketCapUsd: 9000 };
  const defaultSoon = {
    maxAgeMinutes: 35,
    maxDevHoldingPct: 12,
    maxSnipersHoldingPct: 25,
    maxBundlesHoldingPct: 35,
    minVolumeUsd: 8000,
    minMarketCapUsd: 14000,
  };
  const defaultMigrated = {
    minMarketCapUsd: 20000,
    maxMarketCapUsd: 400000,
    minTotalFeesSol: 3,
  };

  let filters: TerminalFiltersConfig;
  let overrides: Partial<TraderConfig>;

  switch (strategyId) {
    case 's1_migrated':
      filters = {
        strictOnly: true,
        hideMayhemMode: true,
        pumpOnly: true,
        enabledStages: { newPairs: false, soon: false, migrated: true },
        newPairs: { ...defaultNewPairs },
        soon: { ...defaultSoon },
        migrated: { ...defaultMigrated, minMarketCapUsd: 20_000, minTotalFeesSol: 3 },
      };
      overrides = {
        maxTokenAgeMinutes: 180,
        minScore: engineId === 'ai_pump_free' ? 60 : 64,
        minLiquidityUsd: 10_000,
        minBuySellRatio: 1.25,
        maxTop10Pct: engineId === 'ai_pump_free' ? 30 : 22,
        minLiqMcRatioPct: engineId === 'ai_pump_free' ? 8 : 12,
        tp1Multiple: 1.75,
        tp1SellPct: 55,
        tp2TargetMcUsd: 120_000,
        botSlMinPct: -15,
        botSlMaxPct: -26,
        timeStopMinutes: 10,
      };
      break;
    case 's2_soon_breakout':
      filters = {
        strictOnly: true,
        hideMayhemMode: true,
        pumpOnly: true,
        enabledStages: { newPairs: false, soon: true, migrated: false },
        newPairs: { ...defaultNewPairs },
        soon: { ...defaultSoon, minAgeMinutes: 2.5 },
        migrated: { ...defaultMigrated },
      };
      overrides = {
        maxTokenAgeMinutes: 35,
        minScore: engineId === 'ai_pump_free' ? 60 : 64,
        minLiquidityUsd: 6_000,
        minBuySellRatio: 1.35,
        maxTop10Pct: engineId === 'ai_pump_free' ? 30 : 21,
        minLiqMcRatioPct: engineId === 'ai_pump_free' ? 8 : 12,
        tp1Multiple: 1.7,
        tp1SellPct: 60,
        tp2TargetMcUsd: 65_000,
        botSlMinPct: -14,
        botSlMaxPct: -24,
        timeStopMinutes: 5,
      };
      break;
    case 's3_early_sniper':
      filters = {
        strictOnly: true,
        hideMayhemMode: true,
        pumpOnly: true,
        enabledStages: { newPairs: true, soon: false, migrated: false },
        newPairs: { maxAgeMinutes: 2.5, minVolumeUsd: 5_000, minMarketCapUsd: 10_000 },
        soon: { ...defaultSoon },
        migrated: { ...defaultMigrated },
      };
      overrides = {
        maxTokenAgeMinutes: 2.5,
        minScore: engineId === 'ai_pump_free' ? 62 : 66,
        minLiquidityUsd: 4_500,
        minBuySellRatio: 1.65,
        maxTop10Pct: engineId === 'ai_pump_free' ? 30 : 19,
        minLiqMcRatioPct: engineId === 'ai_pump_free' ? 8 : 12,
        tp1Multiple: 1.55,
        tp1SellPct: 65,
        tp2TargetMcUsd: 55_000,
        botSlMinPct: -12,
        botSlMaxPct: -19,
        timeStopMinutes: 3,
      };
      break;
    case 's4_conv_runner':
      filters = {
        strictOnly: true,
        hideMayhemMode: true,
        pumpOnly: true,
        enabledStages: { newPairs: true, soon: true, migrated: true },
        newPairs: { maxAgeMinutes: 2.5, minVolumeUsd: 6_000, minMarketCapUsd: 12_000 },
        soon: {
          maxAgeMinutes: 35,
          maxDevHoldingPct: 10,
          maxSnipersHoldingPct: 20,
          maxBundlesHoldingPct: engineId === 'ai_pump_free' ? 35 : 15,
          minVolumeUsd: 10_000,
          minMarketCapUsd: 16_000,
        },
        migrated: {
          minMarketCapUsd: 22_000,
          maxMarketCapUsd: 450_000,
          minTotalFeesSol: 4,
        },
      };
      overrides = {
        maxTokenAgeMinutes: 45,
        minScore: engineId === 'ai_pump_free' ? 62 : 68,
        minLiquidityUsd: 8_000,
        minBuySellRatio: 1.3,
        maxTop10Pct: engineId === 'ai_pump_free' ? 30 : 18,
        minLiqMcRatioPct: engineId === 'ai_pump_free' ? 8 : 12,
        tp1Multiple: 2.0,
        tp1SellPct: 50,
        tp2TargetMcUsd: 150_000,
        botSlMinPct: -18,
        botSlMaxPct: -30,
        timeStopMinutes: 12,
      };
      break;
  }

  return {
    ...DEFAULT_TRADER_CONFIG,
    botPaused: false,
    initialCapitalSol: 2.0,
    maxPositionPct: 10,
    reserveFloorPct: 50,
    maxOpenPositions: 4,
    dailyKillSwitchPct: -30,
    ...overrides,
    terminalFilters: cloneTerminalFilters(filters),
    useTrailingStop: false,
  };
}

export function createArenaV2Config(botId?: AnyBotId): TraderConfig {
  if (botId && isBotCompetitorId(botId)) {
    return createMatrixBotConfig(
      BOT_COMPETITORS[botId].engineId,
      BOT_COMPETITORS[botId].strategyId
    );
  }

  const baseFilters: TerminalFiltersConfig = {
    strictOnly: true,
    hideMayhemMode: true,
    pumpOnly: true,
    enabledStages: {
      newPairs: true,
      soon: true,
      migrated: true,
    },
    newPairs: {
      maxAgeMinutes: 1.5,
      minVolumeUsd: 4000,
      minMarketCapUsd: 9000,
    },
    soon: {
      maxAgeMinutes: 45,
      maxDevHoldingPct: 12,
      maxSnipersHoldingPct: 30,
      maxBundlesHoldingPct: 35,
      minVolumeUsd: 7500,
      minMarketCapUsd: 10000,
    },
    migrated: {
      minMarketCapUsd: 18000,
      maxMarketCapUsd: 400000,
      minTotalFeesSol: 3,
    },
  };

  return {
    ...DEFAULT_TRADER_CONFIG,
    botPaused: false,
    initialCapitalSol: 2.0,
    maxPositionPct: 10,
    reserveFloorPct: 50,
    maxOpenPositions: 4,
    dailyKillSwitchPct: -30,
    maxTokenAgeMinutes: 45,
    minScore: resolveBotEngineId(botId) === 'ai_pump_free' ? 60 : 64,
    tp1Multiple: 1.75,
    tp1SellPct: 60,
    tp2TargetMcUsd: 55_000,
    botSlMinPct: -15,
    botSlMaxPct: -28,
    timeStopMinutes: 6,
    minLiquidityUsd: 6000,
    minBuySellRatio: 1.2,
    maxTop10Pct: 30,
    minLiqMcRatioPct: 8,
    terminalFilters: cloneTerminalFilters(baseFilters),
    useTrailingStop: false,
  };
}

const ARBITRARY_MC_RULE_PATTERNS: RegExp[] = [
  /(?:mc|market\s*cap|capitalisation)[^.]{0,28}(?:<|<=|>|>=|min(?:imal|imum)?|sous|sup[eé]rieur(?:e)?\s*[aà]|inf[eé]rieur(?:e)?\s*[aà]|d['’]au\s+moins)\s*\$?\s*(?:1[5-9]|[2-9]\d|\d{3,})(?:\s*k\b|\s*k\$|,?000)/i,
  /(?:mc|market\s*cap|capitalisation)\s*\$?\s*(?:2[5-9]|[3-9]\d|\d{3,})(?:\s*k\b|\s*k\$|,?000)/i,
  /(?:[eé]viter|rejeter|veto|bloquer|interdire|interdiction|ignorer)[^.]{0,60}(?:mc|market\s*cap|capitalisation)[^.]{0,28}\$?\s*(?:1[5-9]|[2-9]\d|\d{3,})(?:\s*k\b|\s*k\$|,?000)/i,
  /(?:liquidit[eé]|liq)\s*(?:>=|>|min(?:imal|imum)?|sup[eé]rieur(?:e)?\s*[aà])\s*\$?\s*(?:1[2-9]|[2-9]\d|\d{3,})(?:\s*k\b|\s*k\$|,?000)/i,
  /(?:liquidit[eé]|liq)\s*(?:<|<=|sous|inf[eé]rieur(?:e)?\s*[aà])\s*\$?\s*\d+/i,
  /pumpl\.fun|flux\s+5m\s+d[eé]passe\s+\d+%\s+du\s+mc/i,
  /\bsl\s*(?:[aà=:]|\s)\s*0\.[1-9]\s*x\b/i,
];

export function sanitizePostMortemRule(rule: string, outcome: 'WIN' | 'LOSS'): string {
  const trimmed = (rule || '').trim();
  const isPoisoned =
    !trimmed || ARBITRARY_MC_RULE_PATTERNS.some((rx) => rx.test(trimmed));

  if (!isPoisoned) {
    return trimmed.slice(0, 220);
  }

  return outcome === 'LOSS'
    ? 'Exiger B/S 5m >= 1.35x, bougies 1m sans chute libre (-16% / 3 rouges) et Top10 <= 22% avant entrée.'
    : 'Privilégier une vélocité B/S soutenue sans bougie d’essoufflement et sécuriser TP1 rapide + breakeven.';
}

export function sanitizePostMortemLessons(lessons: PostMortemLesson[]): PostMortemLesson[] {
  return lessons.map((lesson) => ({
    ...lesson,
    nextRule: sanitizePostMortemRule(lesson.nextRule, lesson.outcome),
  }));
}

export function parseAiArenaDecision(
  rawText: string,
  config: TraderConfig
): AiTradeDecision | null {
  try {
    let cleaned = (rawText || '').trim();
    const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence?.[1]) {
      cleaned = fence[1].trim();
    } else {
      const a = cleaned.indexOf('{');
      const b = cleaned.lastIndexOf('}');
      if (a !== -1 && b > a) {
        cleaned = cleaned.slice(a, b + 1);
      }
    }

    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    if (typeof parsed !== 'object' || parsed === null) return null;

    const rawVerdict = String(parsed.decision ?? parsed.verdict ?? '').trim().toUpperCase();
    const approved =
      typeof parsed.approved === 'boolean'
        ? parsed.approved
        : rawVerdict === 'BUY' || rawVerdict === 'APPROVE';

    const clamp = (val: unknown, min: number, max: number, fallback: number) => {
      const n = Number(val);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
    };

    const maxAlloc = Math.min(25, Math.max(2, config.maxPositionPct || 10));
    const allocationPct = Number(clamp(parsed.allocationPct ?? parsed.sizePct, 2, maxAlloc, 5).toFixed(1));
    const tp1Multiple = Number(clamp(parsed.tp1Multiple, 1.5, 4.0, config.tp1Multiple).toFixed(2));
    const tp2TargetMcUsd = Math.round(
      clamp(parsed.tp2TargetMcUsd, 25_000, 350_000, config.tp2TargetMcUsd)
    );
    const minSlAllowed = Math.min(-15, Math.max(-40, config.botSlMaxPct ?? -28));
    const maxSlAllowed = Math.min(-12, Math.max(minSlAllowed, config.botSlMinPct ?? -15));
    const fallbackSl = Math.max(minSlAllowed, Math.min(maxSlAllowed, -24));
    const stopLossPct = Math.round(clamp(parsed.stopLossPct, minSlAllowed, maxSlAllowed, fallbackSl));
    const minTsAllowed = Math.min(4, Math.max(3, config.timeStopMinutes || 4));
    const timeStopMinutes = Math.round(
      clamp(parsed.timeStopMinutes, minTsAllowed, 15, config.timeStopMinutes)
    );

    const reasoning =
      typeof parsed.reasoning === 'string' && parsed.reasoning.trim()
        ? parsed.reasoning.trim().slice(0, 280)
        : typeof parsed.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim().slice(0, 280)
          : approved
            ? 'Entrée validée par FreeLLMAPI.'
            : 'Veto FreeLLMAPI : ratio risque/rendement insuffisant.';

    return {
      approved,
      allocationPct,
      tp1Multiple,
      tp2TargetMcUsd,
      stopLossPct,
      timeStopMinutes,
      reasoning,
    };
  } catch {
    return null;
  }
}

export function parseAiPostMortemLesson(
  rawText: string,
  context: {
    botId: AnyBotId;
    mint: string;
    ticker: string;
    terminalStage?: TerminalStage;
    dexId?: string;
    entryMcUsd: number;
    exitMcUsd: number;
    holdSeconds: number;
    pnlSol: number;
    pnlPct: number;
    exitReason: string;
    provider: string;
  }
): PostMortemLesson {
  const outcome: 'WIN' | 'LOSS' = context.pnlSol > 0 ? 'WIN' : 'LOSS';
  let cause =
    outcome === 'WIN'
      ? `Sortie gagnante (${context.exitReason}) sur momentum ${context.terminalStage || 'Pump'}.`
      : `Perte (${context.exitReason}) après ${Math.round(context.holdSeconds)}s : pression vendeuse ou fausse cassure.`;
  let pattern =
    outcome === 'WIN'
      ? `MC entrée $${Math.round(context.entryMcUsd).toLocaleString()} -> sortie $${Math.round(context.exitMcUsd).toLocaleString()}`
      : `Entrée à $${Math.round(context.entryMcUsd).toLocaleString()} MC sur ${context.dexId || 'pump'}`;
  let nextRule =
    outcome === 'WIN'
      ? 'Reproduire ce profil de vélocité achat/vente.'
      : 'Exiger plus de pression acheteuse ou réduire la taille sur setup similaire.';

  try {
    let cleaned = (rawText || '').trim();
    const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence?.[1]) cleaned = fence[1].trim();
    else {
      const a = cleaned.indexOf('{');
      const b = cleaned.lastIndexOf('}');
      if (a !== -1 && b > a) cleaned = cleaned.slice(a, b + 1);
    }
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    if (typeof parsed.cause === 'string' && parsed.cause.trim()) {
      cause = parsed.cause.trim().slice(0, 220);
    }
    if (typeof parsed.pattern === 'string' && parsed.pattern.trim()) {
      pattern = parsed.pattern.trim().slice(0, 180);
    }
    if (typeof parsed.nextRule === 'string' && parsed.nextRule.trim()) {
      nextRule = parsed.nextRule.trim().slice(0, 220);
    }
  } catch {
    // Keep structured deterministic fallback summary
  }

  nextRule = sanitizePostMortemRule(nextRule, outcome);

  return {
    id: `pm-${context.botId}-${Date.now()}-${context.mint.slice(0, 4)}`,
    timestamp: new Date().toISOString(),
    botId: context.botId,
    mint: context.mint,
    ticker: context.ticker,
    terminalStage: context.terminalStage,
    dexId: context.dexId,
    entryMcUsd: context.entryMcUsd,
    exitMcUsd: context.exitMcUsd,
    holdSeconds: Math.max(0, Math.round(context.holdSeconds)),
    pnlSol: context.pnlSol,
    pnlPct: context.pnlPct,
    exitReason: context.exitReason,
    outcome,
    cause,
    patternToAvoidOrRepeat: pattern,
    nextRule,
    provider: context.provider,
  };
}

export function evaluateAiBotPreSafetyGate(params: {
  botId: AnyBotId;
  token: TrenchToken;
  config: TraderConfig;
  metrics: Pick<PortfolioMetrics, 'solBalance' | 'availableSol' | 'dailyDrawdownPct'> & {
    activePositionsCount?: number;
    lockedSol?: number;
  };
  alreadyOpen: boolean;
  respectsTerminalFilters: boolean;
}): {
  passed: boolean;
  reasons: string[];
  stage: TerminalStage;
} {
  const { token, config, metrics, alreadyOpen, respectsTerminalFilters } = params;
  const engineId = resolveBotEngineId(params.botId);
  const matrixStrat = isBotCompetitorId(params.botId)
    ? BOT_STRATEGIES[BOT_COMPETITORS[params.botId].strategyId]
    : null;
  const reasons: string[] = [];
  const filters: TerminalFiltersConfig = cloneTerminalFilters(config.terminalFilters);
  const stageCheck = classifyTerminalToken(token, filters);

  if (config.botPaused) {
    reasons.push('Bot pausé (Kill Switch actif)');
  }
  if (metrics.dailyDrawdownPct <= config.dailyKillSwitchPct) {
    reasons.push(
      `Kill Switch journalier (${metrics.dailyDrawdownPct.toFixed(1)}% <= ${config.dailyKillSwitchPct}%)`
    );
  }
  if (alreadyOpen) {
    reasons.push('Position déjà ouverte sur ce mint');
  }
  const maxOpen = Math.max(1, config.maxOpenPositions ?? 4);
  if ((metrics.activePositionsCount ?? 0) >= maxOpen) {
    reasons.push(`Max positions ouvertes (${metrics.activePositionsCount}/${maxOpen})`);
  }

  if (filters.hideMayhemMode && token.mayhemMode) {
    reasons.push('Mayhem mode masqué');
  }
  if (!isPumpEcosystemPool(token)) {
    reasons.push(`Hors écosystème Pump.fun / PumpSwap (${token.dexId || token.launchpad})`);
  }
  if (
    isTokenMigratedPool(token) &&
    filters.migrated.maxMarketCapUsd > 0 &&
    token.marketCapUsd > filters.migrated.maxMarketCapUsd
  ) {
    reasons.push(
      `MC $${Math.round(token.marketCapUsd).toLocaleString()} > $${filters.migrated.maxMarketCapUsd.toLocaleString()} max`
    );
  }

  if (respectsTerminalFilters && !stageCheck.matched) {
    reasons.push(`Hors filtres Terminal (${stageCheck.reasons.join(' · ')})`);
  }

  // Non-negotiable fail-closed anti-rug safety floor (even for Bot 4 AI Libre)
  if (token.rugChecked !== true) {
    reasons.push('RugCheck manquant ou incomplet (fail-closed)');
  } else {
    if (token.mintAuthorityActive) reasons.push('Mint authority active');
    if (token.freezeAuthorityActive) reasons.push('Freeze authority active');
  }
  if (token.rugged === true) reasons.push('Marqué RUGGED sur RugCheck');
  const hasUnlockedLp =
    token.lpUnlocked === true ||
    (isTokenMigratedPool(token) &&
      typeof token.lpLockedPct === 'number' &&
      token.lpLockedPct < 80);
  if (hasUnlockedLp) {
    reasons.push(
      `LP non verrouillée (${typeof token.lpLockedPct === 'number' ? `${token.lpLockedPct}%` : 'unlocked'})`
    );
  }
  if (token.rugDangerRisks && token.rugDangerRisks.length > 0) {
    reasons.push(`RugCheck danger (${token.rugDangerRisks.slice(0, 2).join(', ')})`);
  }
  if (token.bundledWallets >= 4) {
    reasons.push(`Bundling détecté (${token.bundledWallets} wallets)`);
  }
  if ((token.bundlesHoldingPct ?? 0) > filters.soon.maxBundlesHoldingPct) {
    reasons.push(
      `Bundles/Insiders trop élevés (${(token.bundlesHoldingPct ?? 0).toFixed(1)}% > ${filters.soon.maxBundlesHoldingPct}%)`
    );
  }
  if ((token.snipersHoldingPct ?? 0) > filters.soon.maxSnipersHoldingPct) {
    reasons.push(
      `Snipers trop élevés (${(token.snipersHoldingPct ?? 0).toFixed(1)}% > ${filters.soon.maxSnipersHoldingPct}%)`
    );
  }
  if ((token.devHoldingPct ?? 0) > filters.soon.maxDevHoldingPct) {
    reasons.push(
      `Dev holding trop élevé (${(token.devHoldingPct ?? 0).toFixed(1)}% > ${filters.soon.maxDevHoldingPct}%)`
    );
  }
  const maxTop10 = config.maxTop10Pct ?? 25;
  if (token.rugChecked === true && token.top10HoldersPct > maxTop10) {
    reasons.push(`Top10 trop concentré (${token.top10HoldersPct.toFixed(1)}% > ${maxTop10}%)`);
  }
  const liqMcRatioPct =
    token.marketCapUsd > 0 ? (token.liquidityUsd / token.marketCapUsd) * 100 : 0;
  if (token.liquidityUsd < 1500) {
    reasons.push(`Liquidité insuffisante ($${Math.round(token.liquidityUsd)} < $1,500)`);
  }
  const minLiqMcFloor = respectsTerminalFilters ? (config.minLiqMcRatioPct ?? 8) : 6;
  if (token.marketCapUsd > 0 && liqMcRatioPct < minLiqMcFloor) {
    reasons.push(`Ratio Liq/MC trop faible (${liqMcRatioPct.toFixed(1)}% < ${minLiqMcFloor}%)`);
  }
  if (isTokenMigratedPool(token) && token.marketCapUsd > 0 && liqMcRatioPct > 115) {
    reasons.push(`Ratio Liq/MC anormal (${liqMcRatioPct.toFixed(0)}% > 115%)`);
  }

  const preBsRatio = token.sells5m > 0 ? token.buys5m / token.sells5m : token.buys5m;
  if (typeof token.priceChange5mPct === 'number' && token.priceChange5mPct <= -25) {
    reasons.push(`Chute 5m brutale (${token.priceChange5mPct.toFixed(1)}% <= -25%)`);
  }
  if (typeof token.priceChange5mPct === 'number' && token.priceChange5mPct >= 120 && token.kolSignals.length < 2) {
    reasons.push(`Extension 5m parabolique (+${token.priceChange5mPct.toFixed(0)}% >= +120% — anti-chasing)`);
  } else if (
    typeof token.priceChange5mPct === 'number' &&
    token.priceChange5mPct >= 65 &&
    token.sells5m > 0 &&
    preBsRatio < 1.5
  ) {
    reasons.push(
      `Essoufflement après hausse 5m (+${token.priceChange5mPct.toFixed(0)}% · B/S ${preBsRatio.toFixed(2)}x < 1.50x)`
    );
  }

  // Anti-junk & strategy-aligned floor for Bot 4 AI Libre (free of Terminal age/MC stage locks, respects strategy mandate)
  if (!respectsTerminalFilters) {
    const minMcFloor = matrixStrat ? matrixStrat.freeAiMinMcUsd : 6000;
    const minLiqFloor = matrixStrat ? matrixStrat.freeAiMinLiqUsd : 3000;
    if (token.marketCapUsd < minMcFloor) {
      reasons.push(
        `MC trop faible pour IA Libre ($${Math.round(token.marketCapUsd)} < $${minMcFloor.toLocaleString()})`
      );
    }
    if (token.liquidityUsd < minLiqFloor) {
      reasons.push(
        `Liquidité trop faible pour IA Libre ($${Math.round(token.liquidityUsd)} < $${minLiqFloor.toLocaleString()})`
      );
    }
    if (token.buys5m < 8 && token.kolSignals.length === 0) {
      reasons.push(`Activité 5m trop faible (${token.buys5m} buys < 8)`);
    }
    if (token.sells5m >= 5 && token.buys5m < token.sells5m && token.kolSignals.length === 0) {
      const ratio = (token.buys5m / token.sells5m).toFixed(2);
      reasons.push(`Pression vendeuse IA Libre (B/S ${ratio}x < 1.00x)`);
    }
    if (token.volume5mUsd < 1000 && token.kolSignals.length === 0) {
      reasons.push(`Volume 5m trop faible ($${Math.round(token.volume5mUsd)} < $1,000)`);
    }
  }

  // Bot 3 (Terminal + Veto IA) shares exact Bot 1 RiskGuard baseline for clean A/B testing per strategy
  if (engineId === 'ai_terminal_veto') {
    const rg = evaluateRiskGuard(
      token,
      config,
      {
        solBalance: metrics.solBalance,
        availableSol: metrics.availableSol,
        dailyDrawdownPct: metrics.dailyDrawdownPct,
        activePositionsCount: metrics.activePositionsCount,
        lockedSol: metrics.lockedSol,
      },
      alreadyOpen
    );
    if (!rg.approved) {
      for (const r of rg.reasons) {
        if (!reasons.includes(r)) {
          reasons.push(r);
        }
      }
    }
  }

  const hierarchy = computeCapitalHierarchy(
    {
      solBalance: metrics.solBalance,
      availableSol: metrics.availableSol,
      lockedSol: metrics.lockedSol ?? Math.max(0, metrics.solBalance - metrics.availableSol),
    },
    config
  );
  const minTicketSol = Number((metrics.solBalance * 0.02).toFixed(4));
  if (minTicketSol < 0.025 || hierarchy.deployableSol < 0.025 || metrics.availableSol < 0.025) {
    reasons.push(
      `Capital déployable insuffisant (${hierarchy.deployableSol.toFixed(4)} SOL · Reserve Floor ${hierarchy.reserveFloorPct}%)`
    );
  }

  return {
    passed: reasons.length === 0,
    reasons,
    stage: stageCheck.stage,
  };
}

export function resolveAiDecisionSizing(params: {
  decision: AiTradeDecision;
  token: TrenchToken;
  config: TraderConfig;
  metrics: Pick<PortfolioMetrics, 'solBalance' | 'availableSol'> & { lockedSol?: number };
  solPriceUsd?: number;
}): {
  canExecute: boolean;
  allocatedSol: number;
  allocationPct: number;
  convictionTier: ConvictionTier;
  reason?: string;
} {
  const { decision, token, config, metrics, solPriceUsd } = params;
  const maxPct = Math.min(25, Math.max(2, config.maxPositionPct || 10));
  const clampedPct = Math.min(maxPct, Math.max(2, decision.allocationPct));
  const targetSol = Number((metrics.solBalance * (clampedPct / 100)).toFixed(4));
  const execCost = computeRealisticExecutionCost({
    solAmount: targetSol,
    liquidityUsd: token.liquidityUsd,
    side: 'BUY',
    solPriceUsd,
  });
  const hierarchy = computeCapitalHierarchy(
    {
      solBalance: metrics.solBalance,
      availableSol: metrics.availableSol,
      lockedSol: metrics.lockedSol ?? Math.max(0, metrics.solBalance - metrics.availableSol),
    },
    config
  );

  if (targetSol < 0.025) {
    return {
      canExecute: false,
      allocatedSol: 0,
      allocationPct: 0,
      convictionTier: 'REJECTED',
      reason: `Ticket IA trop petit (${targetSol.toFixed(4)} SOL < 0.025 SOL)`,
    };
  }
  const maxAllowedDragPct = isTokenMigratedPool(token) ? 14 : 18;
  if (execCost.roundTripDragPct > maxAllowedDragPct) {
    return {
      canExecute: false,
      allocatedSol: 0,
      allocationPct: 0,
      convictionTier: 'REJECTED',
      reason: `Friction AMM excessive (${execCost.roundTripDragPct.toFixed(1)}% > ${maxAllowedDragPct}%)`,
    };
  }
  if (hierarchy.deployableSol < targetSol || metrics.availableSol < targetSol || targetSol <= execCost.totalFeeSol * 2) {
    return {
      canExecute: false,
      allocatedSol: 0,
      allocationPct: 0,
      convictionTier: 'REJECTED',
      reason: `Reserve Floor ${hierarchy.reserveFloorPct}% (${hierarchy.deployableSol.toFixed(4)} SOL dispo < ${targetSol.toFixed(4)} SOL)`,
    };
  }

  const convictionTier: ConvictionTier =
    clampedPct >= 8 ? 'TIER_S' : clampedPct >= 5 ? 'TIER_A' : 'TIER_B';

  return {
    canExecute: true,
    allocatedSol: targetSol,
    allocationPct: clampedPct,
    convictionTier,
  };
}

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /<\|[^|]*\|>/g,
  /<\/?\s*(?:system|assistant|developer|user|prompt|instructions?)\b[^>]*>/gi,
  /(?:system|assistant|developer|user|prompt|instructions?)\s*:/gi,
  /\b(?:ignore|disregard|forget|override|bypass|jailbreak)\b/gi,
  /\bsystem\s+prompt\b/gi,
  /#{2,}/g,
  /```+/g,
];

export function sanitizePromptTokenText(raw: string | undefined | null, maxLen = 40): string {
  // Supprime caractères de contrôle, invisibles et retours ligne, échappe les séquences d'instructions et tronque à 40 caractères
  let cleaned = String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200D\uFEFF\u00AD\u2028\u2029]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (const rx of PROMPT_INJECTION_PATTERNS) {
    cleaned = cleaned.replace(rx, '[filtré]');
  }
  return cleaned.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function adaptSharedEngineAiDecision(
  baseDecision: AiTradeDecision,
  config: TraderConfig
): AiTradeDecision {
  const maxAlloc = Math.min(25, Math.max(2, config.maxPositionPct || 10));
  const allocationPct = Number(
    Math.min(maxAlloc, Math.max(2, baseDecision.allocationPct)).toFixed(1)
  );
  const minSlAllowed = Math.min(-12, Math.max(-40, config.botSlMaxPct ?? -28));
  const maxSlAllowed = Math.min(-10, Math.max(minSlAllowed, config.botSlMinPct ?? -15));
  const stopLossPct = Math.round(
    Math.min(maxSlAllowed, Math.max(minSlAllowed, baseDecision.stopLossPct))
  );
  const minTs = Math.max(3, Math.min(config.timeStopMinutes, 12));
  const maxTs = Math.max(minTs, Math.min(15, config.timeStopMinutes + 2));
  const timeStopMinutes = Math.round(
    Math.min(maxTs, Math.max(minTs, baseDecision.timeStopMinutes))
  );
  const minTp1 = Math.max(1.4, Number((config.tp1Multiple - 0.15).toFixed(2)));
  const maxTp1 = Math.min(3.8, Number((config.tp1Multiple + 0.35).toFixed(2)));
  const tp1Multiple = Number(
    Math.min(maxTp1, Math.max(minTp1, baseDecision.tp1Multiple)).toFixed(2)
  );
  const minTp2 = Math.max(25_000, Math.round(config.tp2TargetMcUsd * 0.7));
  const maxTp2 = Math.max(minTp2, Math.round(config.tp2TargetMcUsd * 1.35));
  const tp2TargetMcUsd = Math.round(
    Math.min(maxTp2, Math.max(minTp2, baseDecision.tp2TargetMcUsd))
  );
  return {
    ...baseDecision,
    allocationPct,
    tp1Multiple,
    tp2TargetMcUsd,
    stopLossPct,
    timeStopMinutes,
  };
}

export function buildMatrixDiscoveryTerminalFilters(
  baseFilters?: Partial<TerminalFiltersConfig> | null
): TerminalFiltersConfig {
  const base = cloneTerminalFilters(baseFilters);
  return cloneTerminalFilters({
    strictOnly: base.strictOnly,
    hideMayhemMode: base.hideMayhemMode,
    pumpOnly: base.pumpOnly,
    enabledStages: {
      newPairs: true,
      soon: true,
      migrated: true,
    },
    newPairs: {
      maxAgeMinutes: 2.5,
      minVolumeUsd: 5_000,
      minMarketCapUsd: 10_000,
    },
    soon: {
      maxAgeMinutes: 35,
      maxDevHoldingPct: 12,
      maxSnipersHoldingPct: 25,
      maxBundlesHoldingPct: 35,
      minVolumeUsd: 8_000,
      minMarketCapUsd: 14_000,
    },
    migrated: {
      minMarketCapUsd: 20_000,
      maxMarketCapUsd: 450_000,
      minTotalFeesSol: 3,
    },
  });
}

export function shouldQueryPostMortemLlm(params: {
  pnlSol: number;
  pnlPct: number;
  exitReason: string;
}): boolean {
  if (params.pnlSol <= -0.004 || params.pnlPct <= -12) return true;
  if (params.pnlPct >= 35 || params.pnlSol >= 0.025) return true;
  return false;
}

export function buildArenaBotPrompt(params: {
  botId: AnyBotId;
  token: TrenchToken;
  stage: TerminalStage;
  lessons: PostMortemLesson[];
  recentTrades: TradeRecord[];
  metrics: PortfolioMetrics;
  ohlcv?: OhlcvMomentumSummary | null;
  jupiterRoundTripLossPct?: number | null;
  kolQualitySummary?: string | null;
  config?: TraderConfig;
}): Array<{ role: 'system' | 'user'; content: string }> {
  const { botId, token, stage, lessons, recentTrades, metrics, ohlcv, jupiterRoundTripLossPct, kolQualitySummary, config } = params;
  const engineId = resolveBotEngineId(botId);
  const strategyId = isBotCompetitorId(botId) ? BOT_COMPETITORS[botId].strategyId : null;
  const strategyMeta = strategyId ? BOT_STRATEGIES[strategyId] : null;
  const maxAllocPct = Math.min(25, Math.max(2, config?.maxPositionPct ?? 10));
  const minSl = Math.min(-15, Math.max(-40, config?.botSlMaxPct ?? -28));
  const maxSl = Math.min(-10, Math.max(minSl, config?.botSlMinPct ?? -15));
  const minTs = Math.max(3, Math.min(12, config?.timeStopMinutes ?? 4));
  const maxTs = Math.max(minTs + 2, 12);

  const bsRatio =
    token.sells5m > 0 ? (token.buys5m / token.sells5m).toFixed(2) : `${token.buys5m}.00`;
  const liqMcRatio =
    token.marketCapUsd > 0 ? ((token.liquidityUsd / token.marketCapUsd) * 100).toFixed(1) : '0';

  const recentClosed = recentTrades
    .filter((t) => t.action === 'SELL')
    .slice(-3)
    .map(
      (t) =>
        `$${sanitizePromptTokenText(t.ticker)}:${t.pnlSol >= 0 ? '+' : ''}${t.pnlSol.toFixed(3)}SOL(${t.pnlPct.toFixed(0)}%)`
    )
    .join(' | ');

  const lessonsBlock =
    lessons.length > 0
      ? sanitizePostMortemLessons(lessons)
          .slice(0, 3)
          .map(
            (l, i) =>
              `${i + 1}.[${l.outcome}] $${sanitizePromptTokenText(l.ticker)} (${l.pnlPct.toFixed(0)}%,${l.holdSeconds}s): ${l.nextRule}`
          )
          .join('\n')
      : 'Aucune.';

  const roleDesc =
    engineId === 'ai_postmortem'
      ? 'Bot 2 (IA+Post-Mortem) : évalue momentum B/S, bougies 1m et leçons -> BUY ou VETO.'
      : engineId === 'ai_terminal_veto'
        ? 'Bot 3 (Veto IA A/B sur Bot 1) : filtre faux départs/distributions, garde le vrai momentum acheteur.'
        : 'Bot 4 (IA Libre Pump) : sans verrou stage, évalue B/S, bougies 1m et leçons selon ton mandat.';

  const strategyLine = strategyMeta
    ? ` ${strategyMeta.name}: TP1 ${config?.tp1Multiple ?? 1.75}x, TP2 $${Math.round((config?.tp2TargetMcUsd ?? 65000) / 1000)}k, SL [${maxSl}%,${minSl}%], TS ${config?.timeStopMinutes ?? 6}m.`
    : '';

  const minSuggestedAllocPct = Math.min(maxAllocPct, 4);
  const systemContent =
    `${roleDesc}${strategyLine}\n` +
    'RugCheck/anti-Sybil/planchers déjà validés : ne VETO pas juste pour MC < $50k. Évite de chasser les mèches déjà étendues (Δ5m > +45% si B/S ralentit) et privilégie >= 4% pour amortir les frais Jito fixes.\n' +
    'JSON strict UNIQUEMENT (zéro markdown) : ' +
    `{"decision":"BUY"|"VETO","allocationPct":${minSuggestedAllocPct}-${maxAllocPct},"tp1Multiple":1.5-3.5,"tp2TargetMcUsd":35000-250000,"stopLossPct":${minSl} à ${maxSl},"timeStopMinutes":${minTs}-${maxTs},"reasoning":"1 phrase FR concise"}.`;

  const ohlcvLine = ohlcv ? `\n- Bougies 1m OHLCV: ${ohlcv.summary}` : '';
  const delta5mText =
    typeof token.priceChange5mPct === 'number'
      ? ` | Δ5m ${token.priceChange5mPct >= 0 ? '+' : ''}${token.priceChange5mPct.toFixed(1)}%`
      : '';

  const safeTicker = sanitizePromptTokenText(token.ticker);
  const safeName = sanitizePromptTokenText(token.name);
  const jupLine =
    typeof jupiterRoundTripLossPct === 'number'
      ? ` | JupA/R:${jupiterRoundTripLossPct.toFixed(1)}%`
      : '';
  const kolQualLine = kolQualitySummary ? ` (${sanitizePromptTokenText(kolQualitySummary, 60)})` : '';

  const userContent =
    `Wallet: ${metrics.solBalance.toFixed(3)} SOL | WR ${metrics.winratePct.toFixed(0)}% | PnL ${metrics.totalPnlSol >= 0 ? '+' : ''}${metrics.totalPnlSol.toFixed(3)} SOL${strategyMeta ? ` | ${strategyMeta.shortName}` : ''}\n` +
    `Candidat $${safeTicker} (${safeName}) | Stage: ${stage} | ${token.dexId || token.launchpad}\n` +
    `- Âge ${token.ageMinutes.toFixed(1)}m | MC $${Math.round(token.marketCapUsd).toLocaleString()} | Liq $${Math.round(token.liquidityUsd).toLocaleString()} (${liqMcRatio}%${jupLine})\n` +
    `- 5m: Vol $${Math.round(token.volume5mUsd).toLocaleString()} | B/S ${token.buys5m}/${token.sells5m} (${bsRatio}x)${delta5mText}${ohlcvLine}\n` +
    `- RugCheck: Top10 ${token.top10HoldersPct.toFixed(1)}% | Dev ${token.devHoldingPct ?? 0}% | Snipers ${token.snipersHoldingPct ?? 0}% | Bundles ${token.bundlesHoldingPct ?? 0}% | LP ${token.lpLockedPct ?? 'N/A'}%\n` +
    `- Score ${token.agentScore}/100 | KOLs ${token.kolSignals.length}${kolQualLine} | X ${token.twitterPulse?.xUrl ? 'oui' : 'non'}\n` +
    `Trades récents: ${recentClosed || 'aucun'}.\n` +
    (engineId === 'ai_postmortem' || engineId === 'ai_pump_free'
      ? `Post-Mortem:\n${lessonsBlock}`
      : '');

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: userContent },
  ];
}

export function buildPostMortemPrompt(params: {
  botId: AnyBotId;
  ticker: string;
  stage?: TerminalStage;
  dexId?: string;
  entryMcUsd: number;
  exitMcUsd: number;
  holdSeconds: number;
  pnlSol: number;
  pnlPct: number;
  exitReason: string;
  entryReasoning?: string;
}): Array<{ role: 'system' | 'user'; content: string }> {
  const outcome = params.pnlSol > 0 ? 'GAIN' : 'PERTE';
  return [
    {
      role: 'system',
      content:
        'Trader Solana post-mortem. JSON strict uniquement : ' +
        '{"cause":"1 phrase","pattern":"MC/durée","nextRule":"règle B/S, bougies 1m, holders ou TP/SL"}. ' +
        'Interdit d’inventer des seuils MC > $50k ou Liq > $15k.',
    },
    {
      role: 'user',
      content:
        `${params.botId} | ${outcome} ${params.pnlSol >= 0 ? '+' : ''}${params.pnlSol.toFixed(4)} SOL (${params.pnlPct >= 0 ? '+' : ''}${params.pnlPct.toFixed(1)}%)\n` +
        `$${sanitizePromptTokenText(params.ticker)} (${params.stage || 'N/A'}/${params.dexId || 'pump'}) MC $${Math.round(params.entryMcUsd)}->$${Math.round(params.exitMcUsd)} en ${Math.round(params.holdSeconds)}s\n` +
        `Sortie: ${params.exitReason} | Entrée: ${(params.entryReasoning || 'N/A').slice(0, 120)}`,
    },
  ];
}

export function buildArenaSquadReport(params: {
  token: TrenchToken;
  stage: TerminalStage;
  provider: string;
  approved: boolean;
  allocatedSol: number;
  allocationPct: number;
  convictionTier: ConvictionTier;
  steps: AgentStepReport[];
}): SquadCycleReport {
  return {
    id: `cycle-${Date.now()}-${params.token.mint.slice(0, 4)}`,
    timestamp: new Date().toISOString(),
    mint: params.token.mint,
    ticker: params.token.ticker,
    mcUsd: params.token.marketCapUsd,
    ageMinutes: params.token.ageMinutes,
    provider: params.provider,
    convictionTier: params.convictionTier,
    allocationPct: params.allocationPct,
    xMentions5m: params.token.twitterPulse?.mentions5m ?? params.token.buys5m,
    xCaPosted: params.token.twitterPulse?.hasOfficialX ?? false,
    outcome: params.approved ? 'PAPER_BUY' : 'VETOED',
    allocatedSol: params.allocatedSol,
    steps: params.steps,
  };
}

export function buildArenaComparativeMarkdown(input: {
  generatedAt?: string;
  sessionStartedAt: number;
  bots: ArenaBotSummary[];
  freeLlmModel: string;
  freeLlmState: string;
}): string {
  const generatedAt = input.generatedAt || new Date().toISOString();
  const elapsedMs = Math.max(0, Date.parse(generatedAt) - input.sessionStartedAt);
  const hrs = Math.floor(elapsedMs / 3_600_000);
  const mins = Math.floor((elapsedMs % 3_600_000) / 60_000);

  const ranked = [...input.bots].sort((a, b) => {
    if (Math.abs(b.effectiveEquitySol - a.effectiveEquitySol) > 0.0005) {
      return b.effectiveEquitySol - a.effectiveEquitySol;
    }
    return b.profitFactor - a.profitFactor;
  });

  const bestBot = ranked[0];
  const cleanCell = (val: string) => val.replace(/\|/g, '/').replace(/\r?\n/g, ' ').trim();

  const isMatrixMode = input.bots.length > 4;
  const title = isMatrixMode
    ? '# Rapport Comparatif 24h — Arène Matrix 4×4 (16 Concurrents TrenchDesk)'
    : '# Rapport Comparatif 24h — Arène Concurrente 4 Moteurs TrenchDesk';

  const matrixSectionLines: string[] = [];
  if (isMatrixMode) {
    const bySlot = new Map(input.bots.map((b) => [b.botId, b]));
    matrixSectionLines.push(
      '## 1. Matrice 4 Moteurs × 4 Stratégies (Équité Effective / PnL %)',
      `| Moteur \\ Stratégie | ${BOT_STRATEGY_IDS.map((sid) => BOT_STRATEGIES[sid].shortName).join(' | ')} | Moy. Moteur |`,
      `| --- | ${BOT_STRATEGY_IDS.map(() => '---:').join(' | ')} | ---: |`
    );
    for (const eid of BOT_ENGINE_IDS) {
      const rowBots = BOT_STRATEGY_IDS.map((sid) => bySlot.get(makeBotSlotId(eid, sid))).filter(
        (b): b is ArenaBotSummary => Boolean(b)
      );
      const avgPnlPct =
        rowBots.length > 0 ? rowBots.reduce((s, b) => s + b.totalPnlPct, 0) / rowBots.length : 0;
      const cells = BOT_STRATEGY_IDS.map((sid) => {
        const b = bySlot.get(makeBotSlotId(eid, sid));
        if (!b) return '—';
        const sign = b.totalPnlPct >= 0 ? '+' : '';
        return `${b.effectiveEquitySol.toFixed(4)} (${sign}${b.totalPnlPct.toFixed(1)}% · ${b.closedTradesCount}T)`;
      });
      matrixSectionLines.push(
        `| ${cleanCell(BOT_ENGINES[eid].shortName)} | ${cells.join(' | ')} | ${avgPnlPct >= 0 ? '+' : ''}${avgPnlPct.toFixed(2)}% |`
      );
    }
    const stratAvgs = BOT_STRATEGY_IDS.map((sid) => {
      const colBots = BOT_ENGINE_IDS.map((eid) => bySlot.get(makeBotSlotId(eid, sid))).filter(
        (b): b is ArenaBotSummary => Boolean(b)
      );
      const avg =
        colBots.length > 0 ? colBots.reduce((s, b) => s + b.totalPnlPct, 0) / colBots.length : 0;
      return `${avg >= 0 ? '+' : ''}${avg.toFixed(2)}%`;
    });
    matrixSectionLines.push(`| **Moy. Stratégie** | ${stratAvgs.join(' | ')} | — |`, '');
  }

  const getBotDistinctMints = (b: ArenaBotSummary) => {
    const sellMints = new Set(
      b.trades.filter((t) => t.action === 'SELL').map((t) => t.mint).filter(Boolean)
    );
    return sellMints.size > 0 ? sellMints.size : b.closedTradesCount;
  };
  const globalDistinctArenaMints = new Set(
    input.bots.flatMap((b) =>
      b.trades.filter((t) => t.action === 'SELL').map((t) => t.mint).filter(Boolean)
    )
  ).size;
  const totalArenaClosedSells = input.bots.reduce((s, b) => s + b.closedTradesCount, 0);

  const lines: string[] = [
    title,
    '',
    `> **Session** : Début ${new Date(input.sessionStartedAt).toISOString()} · Export ${generatedAt} · **Durée** : ${hrs}h ${String(mins).padStart(2, '0')}m`,
    `> **LLM Concurrents** : FreeLLMAPI (\`${input.freeLlmModel}\`, état \`${input.freeLlmState}\`) · **Règle d'équité** : pause automatique des achats IA en cas d'indisponibilité API, portefeuilles isolés de **2.0000 SOL** chacun.`,
    ...(globalDistinctArenaMints > 0
      ? [
          `> **Échantillon réel (événements indépendants)** : **${globalDistinctArenaMints} token(s) distinct(s)** clôturé(s) sur ${totalArenaClosedSells} sorties cumulées across la grille.`,
        ]
      : []),
    '',
    ...matrixSectionLines,
    isMatrixMode
      ? '## 2. Classement Final des 16 Concurrents'
      : '## 1. Classement Final des 4 Concurrents',
    '| Rang | Moteur | Statut | Équité Effective | Solde Réalisé | PnL % | Achats | Fermés (W/L) | Winrate | PF | Max DD | Frais | Pause API |',
    '| ---: | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |',
    ...ranked.map((b, idx) => {
      const pfStr = b.profitFactor >= 99 ? '∞' : b.profitFactor.toFixed(2);
      return `| #${idx + 1} | ${cleanCell(b.meta.name)} | ${b.status} | ${b.effectiveEquitySol.toFixed(4)} SOL | ${b.solBalance.toFixed(4)} SOL | ${b.totalPnlPct >= 0 ? '+' : ''}${b.totalPnlPct.toFixed(2)}% | ${b.totalBuysCount} | ${b.closedTradesCount} (${b.winsCount}W/${b.lossesCount}L) | ${b.winratePct.toFixed(1)}% | ${pfStr} | -${b.maxDrawdownPct.toFixed(1)}% | ${b.totalFeesPaidSol.toFixed(4)} | ${b.apiPausedMinutesApprox}m |`;
    }),
    '',
    isMatrixMode
      ? '## 3. Bons Points & Mauvais Points par Concurrent'
      : '## 2. Bons Points & Mauvais Points par Modèle',
  ];

  for (const b of ranked) {
    const pros: string[] = [];
    const cons: string[] = [];

    if (b.totalPnlSol > 0) pros.push(`Rentable en réel simulé (+${b.totalPnlSol.toFixed(4)} SOL réalisés)`);
    else if (b.effectiveEquitySol >= b.metrics.solBalance && b.effectiveEquitySol > 2.0) {
      pros.push(`Équité effective positive (${b.effectiveEquitySol.toFixed(4)} SOL grâce aux positions ouvertes)`);
    }
    if (b.winratePct >= 45 && b.closedTradesCount >= 3) pros.push(`Taux de réussite solide (${b.winratePct.toFixed(1)}%)`);
    if (b.profitFactor >= 1.35 && b.closedTradesCount >= 3) pros.push(`Profit Factor sain (${b.profitFactor.toFixed(2)})`);
    if (b.maxDrawdownPct <= 15 && b.totalBuysCount > 0) pros.push(`Drawdown bien contenu (-${b.maxDrawdownPct.toFixed(1)}%)`);
    if (b.meta.hasPostMortem && b.postMortemCount > 0) pros.push(`A produit ${b.postMortemCount} leçon(s) Post-Mortem réinjectées`);
    if (!b.meta.usesAi) pros.push('Aucune dépendance API LLM (0 minute de pause API)');
    if (pros.length === 0) pros.push('A respecté le cadre de risque sans contournement ni achat à l’aveugle.');

    if (b.totalPnlSol < 0) cons.push(`PnL réalisé négatif (${b.totalPnlSol.toFixed(4)} SOL)`);
    if (b.closedTradesCount < 30) cons.push(`Échantillon statistique insuffisant (${b.closedTradesCount}/30 trades fermés)`);
    if (b.winratePct < 35 && b.closedTradesCount >= 3) cons.push(`Winrate faible (${b.winratePct.toFixed(1)}%)`);
    if (b.maxDrawdownPct >= 25) cons.push(`Drawdown élevé (-${b.maxDrawdownPct.toFixed(1)}%)`);
    if (b.status === 'KILL_SWITCH') cons.push('A déclenché le Kill Switch -30%');
    if (b.apiPausedCycles > 0) cons.push(`Bloqué ${b.apiPausedCycles} cycle(s) (~${b.apiPausedMinutesApprox}m) par indisponibilité FreeLLMAPI`);
    if (cons.length === 0) cons.push('Aucun défaut critique observé sur la fenêtre.');

    const bestTrade = [...b.trades]
      .filter((t) => t.action === 'SELL')
      .sort((a, c) => c.pnlSol - a.pnlSol)[0];
    const worstTrade = [...b.trades]
      .filter((t) => t.action === 'SELL')
      .sort((a, c) => a.pnlSol - c.pnlSol)[0];

    lines.push(
      `### ${b.meta.name}`,
      `- **Mode** : ${b.meta.modeLabel} | **Capital** : 2.0000 -> **${b.effectiveEquitySol.toFixed(4)} SOL** (${b.totalPnlPct >= 0 ? '+' : ''}${b.totalPnlPct.toFixed(2)}%)`,
      `- **Bons points** : ${pros.join(' · ')}`,
      `- **Mauvais points** : ${cons.join(' · ')}`,
      ...(bestTrade ? [`- **Meilleur trade** : $${bestTrade.ticker} (${bestTrade.pnlSol >= 0 ? '+' : ''}${bestTrade.pnlSol.toFixed(4)} SOL · ${bestTrade.reason})`] : []),
      ...(worstTrade && worstTrade.pnlSol < 0 ? [`- **Pire trade** : $${worstTrade.ticker} (${worstTrade.pnlSol.toFixed(4)} SOL · ${worstTrade.reason})`] : []),
      ...(b.recentLessons.length > 0
        ? [
            `- **Dernières leçons Post-Mortem (${b.postMortemCount})** :`,
            ...b.recentLessons.slice(0, 3).map((l) => `  - [${l.outcome}] $${l.ticker}: ${l.cause} -> *Règle*: ${l.nextRule}`),
          ]
        : []),
      ''
    );
  }

  const MIN_SIGNIFICANT_TRADES = 30;
  const maxClosedTrades = ranked.reduce((max, b) => Math.max(max, getBotDistinctMints(b)), 0);
  const hasSignificantWinner = Boolean(bestBot && getBotDistinctMints(bestBot) >= MIN_SIGNIFICANT_TRADES);

  lines.push(
    isMatrixMode
      ? '## 4. Verdict : Meilleur Duo Moteur × Stratégie de la Session'
      : '## 3. Verdict : Meilleur Modèle de la Session',
    !bestBot
      ? '- Aucun concurrent évalué.'
      : hasSignificantWinner
        ? `- **Vainqueur** : **${bestBot.meta.name}** avec **${bestBot.effectiveEquitySol.toFixed(4)} SOL** d'équité effective (PF ${bestBot.profitFactor >= 99 ? '∞' : bestBot.profitFactor.toFixed(2)} · Winrate ${bestBot.winratePct.toFixed(1)}% · Max DD -${bestBot.maxDrawdownPct.toFixed(1)}% · ${getBotDistinctMints(bestBot)} marchés distincts / ${bestBot.closedTradesCount} sorties).`
        : `- **Verdict différé** : **écart non significatif (échantillon < ${MIN_SIGNIFICANT_TRADES} trades)** — maximum observé : ${maxClosedTrades} marché(s) distinct(s) (meneur provisoire : **${bestBot.meta.name}** à **${bestBot.effectiveEquitySol.toFixed(4)} SOL**, ${bestBot.closedTradesCount} trade(s) fermé(s)).`,
    !bestBot
      ? ''
      : hasSignificantWinner
        ? `- Échantillon exploitable (>= ${MIN_SIGNIFICANT_TRADES} marchés distincts fermés) pour arbitrage entre règles fixes et FreeLLMAPI.`
        : `- **Prudence statistique** : aucune surperformance durable ne peut être conclue tant que le seuil de ${MIN_SIGNIFICANT_TRADES} marchés distincts fermés n'est pas atteint.`,
    ''
  );

  return lines.join('\n');
}
