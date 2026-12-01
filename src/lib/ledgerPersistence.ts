import fs from 'node:fs';
import path from 'node:path';
import type {
  ActivePosition,
  SquadCycleReport,
  TradeRecord,
  TraderConfig,
} from './tradingEngine';
import type { EvolutionEvent, LearningState, TokenReplaySample } from './selfLearningEngine';

export interface PersistedEquityPoint {
  time: string;
  balanceSol: number;
  pnlPct: number;
}

export interface PersistedRejectedEntry {
  timestamp: string;
  mint: string;
  ticker: string;
  score: number;
  mcUsd: number;
  reason: string;
}

export interface PersistedNarrativeAudit {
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

export interface PersistedJ7WatchItem {
  id: string;
  xHandle: string;
  walletAddress: string;
  note: string;
  addedAt: string;
}

export interface PaperLedgerSnapshot {
  version: 1;
  savedAt: string;
  config: TraderConfig;
  squadAutopilot: boolean;
  activePositions: ActivePosition[];
  tradeHistory: TradeRecord[];
  equityHistory: PersistedEquityPoint[];
  squadCycles: SquadCycleReport[];
  rejectedTokens: PersistedRejectedEntry[];
  narrativeAudits: PersistedNarrativeAudit[];
  j7Watchlist: PersistedJ7WatchItem[];
  replaySamples?: TokenReplaySample[];
  autoEvolveEnabled?: boolean;
  evolutionLog?: EvolutionEvent[];
  learningState?: LearningState | null;
}

export function sanitizeLoadedLedger(
  raw: unknown,
  defaultConfig: TraderConfig,
  defaultJ7Watchlist: PersistedJ7WatchItem[]
): PaperLedgerSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const rawCfg =
    obj.config && typeof obj.config === 'object'
      ? (obj.config as Partial<TraderConfig>)
      : {};
  const config: TraderConfig = {
    ...defaultConfig,
    ...rawCfg,
  };

  const activePositions = Array.isArray(obj.activePositions)
    ? (obj.activePositions as ActivePosition[]).filter(
        (p) => p && typeof p.mint === 'string' && p.mint.length > 0
      )
    : [];

  const tradeHistory = Array.isArray(obj.tradeHistory)
    ? (obj.tradeHistory as TradeRecord[]).filter(
        (t) => t && typeof t.mint === 'string' && (t.action === 'BUY' || t.action === 'SELL')
      )
    : [];

  const equityHistory = Array.isArray(obj.equityHistory)
    ? (obj.equityHistory as PersistedEquityPoint[])
        .filter((pt) => pt && typeof pt.time === 'string' && Number.isFinite(Number(pt.balanceSol)))
        .slice(-60)
    : [];

  const squadCycles = Array.isArray(obj.squadCycles)
    ? (obj.squadCycles as SquadCycleReport[]).slice(0, 25)
    : [];

  const rejectedTokens = Array.isArray(obj.rejectedTokens)
    ? (obj.rejectedTokens as PersistedRejectedEntry[]).slice(0, 40)
    : [];

  const narrativeAudits = Array.isArray(obj.narrativeAudits)
    ? (obj.narrativeAudits as PersistedNarrativeAudit[]).slice(0, 30)
    : [];

  const j7Watchlist =
    Array.isArray(obj.j7Watchlist) && obj.j7Watchlist.length > 0
      ? (obj.j7Watchlist as PersistedJ7WatchItem[])
      : defaultJ7Watchlist;

  const replaySamples = Array.isArray(obj.replaySamples)
    ? (obj.replaySamples as TokenReplaySample[])
        .filter((s) => s && typeof s.mint === 'string' && Array.isArray(s.priceSamples))
        .slice(0, 160)
    : [];

  const autoEvolveEnabled =
    typeof obj.autoEvolveEnabled === 'boolean' ? obj.autoEvolveEnabled : true;

  const evolutionLog = Array.isArray(obj.evolutionLog)
    ? (obj.evolutionLog as EvolutionEvent[]).slice(0, 30)
    : [];

  const learningState =
    obj.learningState && typeof obj.learningState === 'object'
      ? (obj.learningState as LearningState)
      : null;

  return {
    version: 1,
    savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : new Date().toISOString(),
    config,
    squadAutopilot: typeof obj.squadAutopilot === 'boolean' ? obj.squadAutopilot : true,
    activePositions,
    tradeHistory,
    equityHistory,
    squadCycles,
    rejectedTokens,
    narrativeAudits,
    j7Watchlist,
    replaySamples,
    autoEvolveEnabled,
    evolutionLog,
    learningState,
  };
}

export function loadPaperLedgerFromDisk(
  filePath: string,
  defaultConfig: TraderConfig,
  defaultJ7Watchlist: PersistedJ7WatchItem[]
): PaperLedgerSnapshot | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const rawText = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(rawText) as unknown;
    return sanitizeLoadedLedger(parsed, defaultConfig, defaultJ7Watchlist);
  } catch {
    return null;
  }
}

export function savePaperLedgerToDisk(
  filePath: string,
  snapshot: PaperLedgerSnapshot
): boolean {
  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), 'utf-8');
    fs.renameSync(tmpPath, filePath);
    return true;
  } catch {
    return false;
  }
}
