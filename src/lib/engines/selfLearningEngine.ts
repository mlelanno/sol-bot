import {
  DEFAULT_TERMINAL_FILTERS,
  classifyConvictionTier,
  classifyTerminalToken,
  cloneTerminalFilters,
  computeBotDynamicStopLoss,
  computeCapitalHierarchy,
  computeRealisticExecutionCost,
  evaluatePositionExits,
  type ActivePosition,
  type KolSignal,
  type PortfolioMetrics,
  type SquadCycleReport,
  type TerminalFiltersConfig,
  type TerminalStage,
  type TradeRecord,
  type TraderConfig,
  type TrenchToken,
} from './tradingEngine';
import type { PostMortemLesson } from './arenaEngine';

export interface ReplayPricePoint {
  t: number; // epoch ms
  priceUsd: number;
  mcUsd: number;
}

export interface TokenReplaySample {
  mint: string;
  ticker: string;
  name: string;
  launchpad: 'pump.fun' | 'raydium' | 'other';
  dexId?: string;
  isMigrated?: boolean;
  discoveredAt: number;
  ageMinutesAtDiscovery: number;
  initialPriceUsd: number;
  initialMcUsd: number;
  peakMcUsd: number;
  minMcUsd: number;
  finalMcUsd: number;
  liquidityUsd: number;
  volume5mUsd?: number;
  volume1hUsd?: number;
  volume24hUsd?: number;
  totalFeesSol?: number;
  buys5m: number;
  sells5m: number;
  top10HoldersPct: number;
  bundledWallets: number;
  devHoldingPct?: number;
  snipersHoldingPct?: number;
  bundlesHoldingPct?: number;
  mayhemMode?: boolean;
  mintAuthorityActive: boolean;
  freezeAuthorityActive: boolean;
  rugged?: boolean;
  lpLockedPct?: number;
  lpUnlocked?: boolean;
  rugChecked: boolean;
  narrativeScore: number;
  agentScore: number;
  hasOfficialX: boolean;
  kolCount: number;
  kolArrivals?: Array<{ at: number; wallet: string }>;
  priceSamples: ReplayPricePoint[];
}

export interface StrategyParams {
  maxTokenAgeMinutes: number;
  minScore: number;
  minLiquidityUsd: number;
  minBuySellRatio: number;
  maxTop10Pct: number;
  minLiqMcRatioPct: number;
  tp1Multiple: number;
  tp1SellPct: number;
  tp2TargetMcUsd: number;
  botSlMinPct: number;
  botSlMaxPct: number;
  timeStopMinutes: number;
}

export interface StrategyCandidate {
  id: string;
  name: string;
  description: string;
  source: 'baseline' | 'quant-evolution' | 'ai-freellm';
  params: StrategyParams;
}

export interface BacktestReport {
  strategyId: string;
  name: string;
  description: string;
  source: 'baseline' | 'quant-evolution' | 'ai-freellm';
  params: StrategyParams;
  tradesCount: number;
  winsCount: number;
  winratePct: number;
  netPnlSol: number;
  expectancySol: number;
  profitFactor: number;
  maxDrawdownPct: number;
  correlatedMaxDrawdownPct: number;
  scoreComposite: number;
  vsBaselineDeltaSol: number;
  sampleTickers: string[];
  validationMode: 'OOS_SPLIT' | 'INSUFFICIENT_FOR_OOS';
  trainTradesCount: number;
  trainNetPnlSol: number;
  trainWinratePct: number;
  trainScoreComposite: number;
  oosTradesCount: number;
  oosWinsCount: number;
  oosWinratePct: number;
  oosNetPnlSol: number;
  oosProfitFactor: number;
  oosMaxDrawdownPct: number;
  oosCorrelatedMaxDrawdownPct?: number;
  oosVsBaselineDeltaSol: number;
}

export interface ReadinessCriterion {
  id: string;
  label: string;
  actual: string;
  target: string;
  progressPct: number;
  passed: boolean;
}

export interface BracketInsight {
  bracket: 'Micro (<$20k)' | 'Low ($20k-$60k)' | 'Mid (>$60k)';
  tradesCount: number;
  winratePct: number;
  netPnlSol: number;
  verdict: 'PROFITABLE' | 'NEUTRE' | 'TOXIQUE';
}

export interface EvolutionEvent {
  timestamp: string;
  fromStrategy: string;
  toStrategy: string;
  deltaSol: number;
  tradesCount: number;
}

export interface DailyDebriefReport {
  generatedAt: string;
  sessionHours: number;
  closedTradesCount: number;
  winsCount: number;
  lossesCount: number;
  winratePct: number;
  netPnlSol: number;
  profitFactor: number;
  maxDrawdownPct: number;
  totalFeesPaidSol: number;
  topWinners: Array<{ ticker: string; mcUsd: number; pnlSol: number; reason: string }>;
  topLosers: Array<{ ticker: string; mcUsd: number; pnlSol: number; reason: string }>;
  topVetoReasons: Array<{ reason: string; count: number }>;
  recommendedTweaks: string[];
  markdownReport: string;
}

export interface LearningState {
  lastTrainedAt: string | null;
  trainingCycles: number;
  totalReplayTokens: number;
  totalPricePoints: number;
  validationMode: 'OOS_SPLIT' | 'INSUFFICIENT_FOR_OOS';
  trainTokensCount: number;
  oosTokensCount: number;
  activeStrategyId: string;
  autoEvolveEnabled: boolean;
  readinessScore: number;
  isViableForMainnet: boolean;
  readinessVerdict: string;
  readinessCriteria: ReadinessCriterion[];
  candidates: BacktestReport[];
  bestStrategy: BacktestReport | null;
  aiHypothesisSummary: string;
  aiProviderUsed: string;
  bracketInsights: BracketInsight[];
  evolutionLog: EvolutionEvent[];
  dailyReport: DailyDebriefReport;
}

export function extractStrategyParams(config: TraderConfig): StrategyParams {
  return {
    maxTokenAgeMinutes: config.maxTokenAgeMinutes,
    minScore: config.minScore,
    minLiquidityUsd: config.minLiquidityUsd ?? 4000,
    minBuySellRatio: config.minBuySellRatio ?? 1.0,
    maxTop10Pct: config.maxTop10Pct ?? 25,
    minLiqMcRatioPct: config.minLiqMcRatioPct ?? 8,
    tp1Multiple: config.tp1Multiple,
    tp1SellPct: config.tp1SellPct,
    tp2TargetMcUsd: config.tp2TargetMcUsd,
    botSlMinPct: config.botSlMinPct,
    botSlMaxPct: config.botSlMaxPct,
    timeStopMinutes: config.timeStopMinutes,
  };
}

export function updateReplaySamples(
  existing: TokenReplaySample[],
  liveTokens: TrenchToken[],
  nowMs: number,
  maxTokens = 400,
  maxPointsPerToken = 60
): TokenReplaySample[] {
  const byMint = new Map<string, TokenReplaySample>();
  for (const item of existing) {
    byMint.set(item.mint, {
      ...item,
      kolArrivals: Array.isArray(item.kolArrivals)
        ? item.kolArrivals.map((k) => ({ ...k }))
        : [],
      priceSamples: [...item.priceSamples],
    });
  }

  for (const tok of liveTokens) {
    if (!tok.mint || tok.priceUsd <= 0 || tok.marketCapUsd <= 0) continue;
    const prev = byMint.get(tok.mint);
    if (!prev) {
      const initialArrivals: Array<{ at: number; wallet: string }> = [];
      const seenWallets = new Set<string>();
      for (const sig of tok.kolSignals || []) {
        const wallet = (sig?.wallet || '').trim();
        if (!wallet || seenWallets.has(wallet)) continue;
        seenWallets.add(wallet);
        initialArrivals.push({ at: nowMs, wallet });
      }
      byMint.set(tok.mint, {
        mint: tok.mint,
        ticker: tok.ticker,
        name: tok.name,
        launchpad: tok.launchpad,
        dexId: tok.dexId,
        isMigrated: tok.isMigrated,
        discoveredAt: tok.discoveredAt || nowMs,
        ageMinutesAtDiscovery: tok.ageMinutes,
        initialPriceUsd: tok.priceUsd,
        initialMcUsd: tok.marketCapUsd,
        peakMcUsd: tok.marketCapUsd,
        minMcUsd: tok.marketCapUsd,
        finalMcUsd: tok.marketCapUsd,
        liquidityUsd: tok.liquidityUsd,
        volume5mUsd: tok.volume5mUsd,
        volume1hUsd: tok.volume1hUsd,
        volume24hUsd: tok.volume24hUsd,
        totalFeesSol: tok.totalFeesSol,
        buys5m: tok.buys5m,
        sells5m: tok.sells5m,
        top10HoldersPct: tok.top10HoldersPct,
        bundledWallets: tok.bundledWallets,
        devHoldingPct: tok.devHoldingPct,
        snipersHoldingPct: tok.snipersHoldingPct,
        bundlesHoldingPct: tok.bundlesHoldingPct,
        mayhemMode: tok.mayhemMode,
        mintAuthorityActive: tok.mintAuthorityActive,
        freezeAuthorityActive: tok.freezeAuthorityActive,
        rugged: tok.rugged,
        lpLockedPct: tok.lpLockedPct,
        lpUnlocked: tok.lpUnlocked,
        rugChecked: tok.rugChecked === true,
        narrativeScore: tok.narrativeScore,
        agentScore: tok.agentScore,
        hasOfficialX: Boolean(tok.twitterPulse?.hasOfficialX),
        kolCount: tok.kolSignals.length,
        kolArrivals: initialArrivals,
        priceSamples: [{ t: nowMs, priceUsd: tok.priceUsd, mcUsd: tok.marketCapUsd }],
      });
    } else if (!prev.rugChecked && tok.rugChecked === true) {
      // Promote previously unaudited sample cleanly at the first audited tick (zero lookahead)
      const arrivals: Array<{ at: number; wallet: string }> = [];
      const seenWallets = new Set<string>();
      for (const sig of tok.kolSignals || []) {
        const wallet = (sig?.wallet || '').trim();
        if (!wallet || seenWallets.has(wallet)) continue;
        seenWallets.add(wallet);
        arrivals.push({ at: nowMs, wallet });
      }
      byMint.set(tok.mint, {
        mint: tok.mint,
        ticker: tok.ticker,
        name: tok.name,
        launchpad: tok.launchpad,
        dexId: tok.dexId,
        isMigrated: tok.isMigrated,
        discoveredAt: nowMs,
        ageMinutesAtDiscovery: tok.ageMinutes,
        initialPriceUsd: tok.priceUsd,
        initialMcUsd: tok.marketCapUsd,
        peakMcUsd: tok.marketCapUsd,
        minMcUsd: tok.marketCapUsd,
        finalMcUsd: tok.marketCapUsd,
        liquidityUsd: tok.liquidityUsd,
        volume5mUsd: tok.volume5mUsd,
        volume1hUsd: tok.volume1hUsd,
        volume24hUsd: tok.volume24hUsd,
        totalFeesSol: tok.totalFeesSol,
        buys5m: tok.buys5m,
        sells5m: tok.sells5m,
        top10HoldersPct: tok.top10HoldersPct,
        bundledWallets: tok.bundledWallets,
        devHoldingPct: tok.devHoldingPct,
        snipersHoldingPct: tok.snipersHoldingPct,
        bundlesHoldingPct: tok.bundlesHoldingPct,
        mayhemMode: tok.mayhemMode,
        mintAuthorityActive: tok.mintAuthorityActive,
        freezeAuthorityActive: tok.freezeAuthorityActive,
        rugged: tok.rugged,
        lpLockedPct: tok.lpLockedPct,
        lpUnlocked: tok.lpUnlocked,
        rugChecked: true,
        narrativeScore: tok.narrativeScore,
        agentScore: tok.agentScore,
        hasOfficialX: Boolean(tok.twitterPulse?.hasOfficialX),
        kolCount: tok.kolSignals.length,
        kolArrivals: arrivals,
        priceSamples: [{ t: nowMs, priceUsd: tok.priceUsd, mcUsd: tok.marketCapUsd }],
      });
    } else {
      // Zero-lookahead guarantee: entry-time features stay strictly frozen at t=0 discovery.
      // Reject corrupted multi-pair price jumps whose Price/MC ratio diverges > 2.5x from entry.
      let tickValid = true;
      if (prev.initialPriceUsd > 0 && prev.initialMcUsd > 0) {
        const priceRatio = tok.priceUsd / prev.initialPriceUsd;
        const mcRatio = tok.marketCapUsd / prev.initialMcUsd;
        if (mcRatio > 0) {
          const supplyRatio = priceRatio / mcRatio;
          if (supplyRatio > 2.5 || supplyRatio < 0.4) {
            tickValid = false;
          }
        }
      }
      if (!tickValid) continue;

      // Enregistre l'horodatage réel des nouveaux signaux KOL arrivés pendant la vie du token
      const arrivals = prev.kolArrivals || [];
      for (const sig of tok.kolSignals || []) {
        const wallet = (sig?.wallet || '').trim();
        if (!wallet) continue;
        if (!arrivals.some((a) => a.wallet === wallet)) {
          arrivals.push({ at: nowMs, wallet });
        }
      }
      prev.kolArrivals = arrivals;

      prev.peakMcUsd = Math.max(prev.peakMcUsd, tok.marketCapUsd);
      prev.minMcUsd = Math.min(prev.minMcUsd, tok.marketCapUsd);
      prev.finalMcUsd = tok.marketCapUsd;

      const lastPt = prev.priceSamples[prev.priceSamples.length - 1];
      if (!lastPt || nowMs - lastPt.t >= 8_000) {
        prev.priceSamples.push({ t: nowMs, priceUsd: tok.priceUsd, mcUsd: tok.marketCapUsd });
        if (prev.priceSamples.length > maxPointsPerToken) {
          prev.priceSamples.shift();
        }
      }
    }
  }

  return Array.from(byMint.values())
    .sort((a, b) => {
      const aQuality = a.rugChecked && a.liquidityUsd >= 1500 ? 1 : 0;
      const bQuality = b.rugChecked && b.liquidityUsd >= 1500 ? 1 : 0;
      if (bQuality !== aQuality) return bQuality - aQuality;
      return b.discoveredAt - a.discoveredAt;
    })
    .slice(0, maxTokens);
}

/**
 * Reconstruit les signaux KOL connus à l'instant `atMs` (sans fuite du futur).
 * Conserve un fallback compatible si un ancien échantillon ne contient pas encore `kolArrivals`.
 */
export function reconstructKolSignalsAt(sample: TokenReplaySample, atMs: number): KolSignal[] {
  if (Array.isArray(sample.kolArrivals)) {
    const seen = new Set<string>();
    const signals: KolSignal[] = [];
    for (const arrival of sample.kolArrivals) {
      if (!arrival || typeof arrival.wallet !== 'string') continue;
      const wallet = arrival.wallet.trim();
      if (!wallet || arrival.at > atMs || seen.has(wallet)) continue;
      seen.add(wallet);
      signals.push({
        wallet,
        name: wallet.slice(0, 6),
        solSpent: 1.0,
      });
    }
    return signals;
  }

  const fallbackCount = Math.max(0, Math.round(sample.kolCount || 0));
  return Array.from({ length: fallbackCount }, (_, idx) => ({
    wallet: `legacy-kol-${idx + 1}`,
    name: `KOL-${idx + 1}`,
    solSpent: 1.0,
  }));
}

/**
 * Replays a strategy candidate chronologically across up to 4 simultaneous positions
 * using Reserve Floor (computeCapitalHierarchy), classifyConvictionTier parity,
 * time-gated kolArrivals, AMM slippage, 1% DEX fees, Jito tips, and correlated portfolio drawdown.
 */
export function simulateStrategyOnReplaySamples(
  candidate: StrategyCandidate,
  samples: TokenReplaySample[],
  initialCapitalSol = 2.0,
  terminalFilters?: TerminalFiltersConfig
): BacktestReport {
  const p = candidate.params;
  const activeFilters = cloneTerminalFilters(terminalFilters ?? DEFAULT_TERMINAL_FILTERS);
  const strictTerminal = activeFilters.strictOnly !== false;
  let realizedBalanceSol = initialCapitalSol;
  let peakEquity = initialCapitalSol;
  let correlatedMaxDrawdownPct = 0;
  let wins = 0;
  let tradesCount = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  const tickers: string[] = [];

  const simConfig: TraderConfig = {
    botPaused: false,
    initialCapitalSol,
    maxPositionPct: 10,
    reserveFloorPct: 50,
    maxOpenPositions: 4,
    dailyKillSwitchPct: -30,
    maxTokenAgeMinutes: p.maxTokenAgeMinutes,
    minScore: p.minScore,
    tp1Multiple: p.tp1Multiple,
    tp1SellPct: p.tp1SellPct,
    tp2TargetMcUsd: p.tp2TargetMcUsd,
    botSlMinPct: p.botSlMinPct,
    botSlMaxPct: p.botSlMaxPct,
    timeStopMinutes: p.timeStopMinutes,
    minLiquidityUsd: p.minLiquidityUsd,
    minBuySellRatio: p.minBuySellRatio,
    maxTop10Pct: p.maxTop10Pct,
    minLiqMcRatioPct: p.minLiqMcRatioPct,
    terminalFilters: activeFilters,
    useTrailingStop: false,
    ollamaUrl: '',
    ollamaModel: '',
  };

  interface SimOpenPosition {
    tok: TokenReplaySample;
    syntheticToken: TrenchToken;
    pos: ActivePosition;
    tradePnlSol: number;
  }

  type TimelineEvent =
    | {
        kind: 'ENTRY';
        t: number;
        orderIdx: number;
        tok: TokenReplaySample;
        pts: ReplayPricePoint[];
      }
    | {
        kind: 'TICK';
        t: number;
        orderIdx: number;
        tok: TokenReplaySample;
        pt: ReplayPricePoint;
        isLastTick: boolean;
      };

  const ordered = [...samples].sort((a, b) => a.discoveredAt - b.discoveredAt);
  const timeline: TimelineEvent[] = [];

  ordered.forEach((tok, orderIdx) => {
    if (tok.priceSamples.length < 2) return;
    const pts = [...tok.priceSamples].sort((a, b) => a.t - b.t);
    timeline.push({ kind: 'ENTRY', t: pts[0].t, orderIdx, tok, pts });
    for (let i = 1; i < pts.length; i += 1) {
      timeline.push({
        kind: 'TICK',
        t: pts[i].t,
        orderIdx,
        tok,
        pt: pts[i],
        isLastTick: i === pts.length - 1,
      });
    }
  });

  // Chronologie réelle : à timestamp égal, les sorties libèrent d'abord les slots/capital avant les nouvelles entrées
  timeline.sort((a, b) => {
    if (a.t !== b.t) return a.t - b.t;
    if (a.kind !== b.kind) return a.kind === 'TICK' ? -1 : 1;
    return a.orderIdx - b.orderIdx;
  });

  const openPositions = new Map<string, SimOpenPosition>();
  const maxOpen = Math.max(1, simConfig.maxOpenPositions ?? 4);

  const recordCorrelatedDrawdown = () => {
    let unrealizedSol = 0;
    for (const st of openPositions.values()) {
      if (st.pos.entryPriceUsd > 0) {
        const pct = (st.pos.currentPriceUsd - st.pos.entryPriceUsd) / st.pos.entryPriceUsd;
        unrealizedSol += st.pos.remainingSol * pct;
      }
    }
    const effectiveEquity = Math.max(0.05, realizedBalanceSol + unrealizedSol);
    if (effectiveEquity > peakEquity) peakEquity = effectiveEquity;
    const dd = peakEquity > 0 ? ((peakEquity - effectiveEquity) / peakEquity) * 100 : 0;
    if (dd > correlatedMaxDrawdownPct) correlatedMaxDrawdownPct = dd;
  };

  const finalizeClosedTrade = (st: SimOpenPosition) => {
    tradesCount += 1;
    tickers.push(st.tok.ticker);
    if (st.tradePnlSol > 0) {
      wins += 1;
      grossProfit += st.tradePnlSol;
    } else {
      grossLoss += Math.abs(st.tradePnlSol);
    }
    openPositions.delete(st.tok.mint);
  };

  for (const ev of timeline) {
    if (ev.kind === 'ENTRY') {
      const tok = ev.tok;
      if (openPositions.has(tok.mint) || openPositions.size >= maxOpen) continue;
      if (!tok.rugChecked || tok.mintAuthorityActive || tok.freezeAuthorityActive) continue;
      if (tok.rugged || tok.lpUnlocked) continue;
      const isPumpSwapZeroTrap =
        /pumpswap|pump_fun_amm|pump_amm/i.test(tok.dexId || '') &&
        tok.lpLockedPct === 0 &&
        !tok.lpUnlocked;
      if (tok.isMigrated && !isPumpSwapZeroTrap && typeof tok.lpLockedPct === 'number' && tok.lpLockedPct < 80) continue;
      if (tok.bundledWallets >= 4 || tok.top10HoldersPct > p.maxTop10Pct) continue;

      const effectiveVol5m = tok.volume5mUsd ?? tok.buys5m * 50;
      const stageRes = classifyTerminalToken(
        {
          mint: tok.mint,
          launchpad: tok.launchpad,
          ageMinutes: tok.ageMinutesAtDiscovery,
          marketCapUsd: tok.initialMcUsd,
          volume5mUsd: effectiveVol5m,
          volume1hUsd: tok.volume1hUsd,
          volume24hUsd: tok.volume24hUsd,
          totalFeesSol: tok.totalFeesSol,
          dexId: tok.dexId,
          isMigrated: tok.isMigrated,
          mayhemMode: tok.mayhemMode,
          devHoldingPct: tok.devHoldingPct,
          snipersHoldingPct: tok.snipersHoldingPct,
          bundlesHoldingPct: tok.bundlesHoldingPct,
          bundledWallets: tok.bundledWallets,
        },
        activeFilters
      );

      if (strictTerminal) {
        if (!stageRes.matched) continue;
      } else {
        if (tok.ageMinutesAtDiscovery > p.maxTokenAgeMinutes) continue;
        if (tok.initialMcUsd < 8000) continue;
      }

      const isBondingCurveStage = stageRes.stage === 'NEW' || stageRes.stage === 'SOON';
      const effectiveMinLiq =
        strictTerminal && p.minLiquidityUsd <= 4000
          ? isBondingCurveStage
            ? Math.min(p.minLiquidityUsd, 1500)
            : stageRes.stage === 'MIGRATED'
              ? Math.min(p.minLiquidityUsd, 2500)
              : p.minLiquidityUsd
          : p.minLiquidityUsd;
      if (tok.liquidityUsd < effectiveMinLiq) continue;
      if (tok.agentScore < p.minScore) continue;

      const liqMcRatioPct = tok.initialMcUsd > 0 ? (tok.liquidityUsd / tok.initialMcUsd) * 100 : 0;
      if (liqMcRatioPct < p.minLiqMcRatioPct) continue;
      if (tok.isMigrated && tok.initialMcUsd > 0 && liqMcRatioPct > 115) continue;

      const kolsAtEntry = reconstructKolSignalsAt(tok, ev.t);
      const buySellRatio = tok.sells5m > 0 ? tok.buys5m / tok.sells5m : tok.buys5m;
      if (tok.buys5m < 4 && kolsAtEntry.length === 0) continue;
      if (tok.sells5m >= 5 && buySellRatio < p.minBuySellRatio) continue;

      const syntheticToken: TrenchToken = {
        mint: tok.mint,
        ticker: tok.ticker,
        name: tok.name,
        launchpad: tok.launchpad,
        ageMinutes: tok.ageMinutesAtDiscovery,
        priceUsd: tok.initialPriceUsd,
        marketCapUsd: tok.initialMcUsd,
        liquidityUsd: tok.liquidityUsd,
        volume5mUsd: tok.buys5m * 40,
        buys5m: tok.buys5m,
        sells5m: tok.sells5m,
        top10HoldersPct: tok.top10HoldersPct,
        bundledWallets: tok.bundledWallets,
        mintAuthorityActive: tok.mintAuthorityActive,
        freezeAuthorityActive: tok.freezeAuthorityActive,
        narrativeScore: tok.narrativeScore,
        kolSignals: kolsAtEntry,
        agentScore: tok.agentScore,
        discoveredAt: tok.discoveredAt,
        rugChecked: tok.rugChecked,
        twitterPulse: {
          hasOfficialX: tok.hasOfficialX,
          caPosted: tok.hasOfficialX,
          mentions5m: tok.hasOfficialX ? 35 : 15,
          smartFollowers: tok.hasOfficialX ? 3 : 0,
          catalystSummary: tok.hasOfficialX ? 'Replay social' : 'Replay organique',
        },
      };

      const conviction = classifyConvictionTier(syntheticToken, simConfig, tok.narrativeScore);
      if (conviction.tier === 'REJECTED' || conviction.allocationPct <= 0) continue;

      const rawAllocSol = Number((realizedBalanceSol * (conviction.allocationPct / 100)).toFixed(4));
      if (rawAllocSol < 0.025) continue;

      const buyCost = computeRealisticExecutionCost({
        solAmount: rawAllocSol,
        liquidityUsd: tok.liquidityUsd,
        side: 'BUY',
      });
      const maxDrag =
        strictTerminal && (stageRes.stage === 'NEW' || stageRes.stage === 'SOON') ? 22 : 15;
      if (buyCost.roundTripDragPct > maxDrag) continue;

      let lockedSol = 0;
      for (const openSt of openPositions.values()) {
        lockedSol += openSt.pos.remainingSol;
      }
      const availableSol = Math.max(0, realizedBalanceSol - lockedSol);
      const hierarchy = computeCapitalHierarchy(
        {
          solBalance: realizedBalanceSol,
          availableSol,
          lockedSol,
        },
        simConfig
      );
      if (
        hierarchy.deployableSol < rawAllocSol ||
        availableSol < rawAllocSol ||
        rawAllocSol <= buyCost.totalFeeSol * 2
      ) {
        continue;
      }

      const entryPrice = tok.initialPriceUsd * buyCost.effectivePriceMult;
      const netInvestedSol = Math.max(0.01, rawAllocSol - buyCost.totalFeeSol);
      realizedBalanceSol = Math.max(0.05, realizedBalanceSol - buyCost.totalFeeSol);

      const pos: ActivePosition = {
        mint: tok.mint,
        ticker: tok.ticker,
        name: tok.name,
        entryPriceUsd: entryPrice,
        currentPriceUsd: entryPrice,
        entryMcUsd: tok.initialMcUsd,
        currentMcUsd: tok.initialMcUsd,
        investedSol: netInvestedSol,
        remainingSol: netInvestedSol,
        liquidityUsd: tok.liquidityUsd,
        pnlPct: 0,
        peakPnlPct: 0,
        tp1Hit: false,
        botStopLossPct: computeBotDynamicStopLoss(syntheticToken, simConfig),
        score: tok.agentScore,
        kols: kolsAtEntry.map((k) => k.name || k.wallet.slice(0, 6)),
        openedAt: ev.t,
        exitPlan: 'Replay',
      };

      openPositions.set(tok.mint, {
        tok,
        syntheticToken,
        pos,
        tradePnlSol: -buyCost.totalFeeSol,
      });
      recordCorrelatedDrawdown();
    } else {
      const st = openPositions.get(ev.tok.mint);
      if (!st) continue;

      // Reconstruit les kolSignals réels disponibles à ce point priceSample (at <= pt.t)
      const kolsAtPt = reconstructKolSignalsAt(st.tok, ev.pt.t);
      st.syntheticToken.kolSignals = kolsAtPt;
      st.syntheticToken.priceUsd = ev.pt.priceUsd;
      st.syntheticToken.marketCapUsd = ev.pt.mcUsd;
      st.pos.kols = kolsAtPt.map((k) => k.name || k.wallet.slice(0, 6));

      const rawMult = st.pos.entryPriceUsd > 0 ? ev.pt.priceUsd / st.pos.entryPriceUsd : 1;
      const rawPnlPct = Number(((rawMult - 1) * 100).toFixed(2));
      st.pos.currentPriceUsd = ev.pt.priceUsd;
      st.pos.currentMcUsd = ev.pt.mcUsd;
      st.pos.pnlPct = rawPnlPct;
      st.pos.peakPnlPct = Math.max(st.pos.peakPnlPct ?? rawPnlPct, rawPnlPct);

      const action = evaluatePositionExits(st.pos, ev.pt.priceUsd, ev.pt.mcUsd, ev.pt.t, simConfig);
      if (action.type !== 'NONE') {
        const soldSol = st.pos.remainingSol * action.sellFraction;
        const sellCost = computeRealisticExecutionCost({
          solAmount: soldSol,
          liquidityUsd: st.tok.liquidityUsd,
          side: 'SELL',
          isStopLossExit: action.type === 'BOT_STOP_LOSS',
        });
        const realizedExitPrice = ev.pt.priceUsd * sellCost.effectivePriceMult;
        const exitPct = (realizedExitPrice - st.pos.entryPriceUsd) / st.pos.entryPriceUsd;
        const legNetPnl = soldSol * exitPct - sellCost.totalFeeSol;
        st.tradePnlSol += legNetPnl;
        realizedBalanceSol = Math.max(0.05, realizedBalanceSol + legNetPnl);

        if (action.sellFraction >= 0.99) {
          st.pos.remainingSol = 0;
          finalizeClosedTrade(st);
        } else {
          st.pos.remainingSol = Math.max(0, st.pos.remainingSol - soldSol);
          st.pos.tp1Hit = true;
        }
      }

      if (ev.isLastTick && openPositions.has(ev.tok.mint)) {
        if (st.pos.remainingSol > 0.0005) {
          const closeCost = computeRealisticExecutionCost({
            solAmount: st.pos.remainingSol,
            liquidityUsd: st.tok.liquidityUsd,
            side: 'SELL',
          });
          const realizedPrice = ev.pt.priceUsd * closeCost.effectivePriceMult;
          const exitPct = (realizedPrice - st.pos.entryPriceUsd) / st.pos.entryPriceUsd;
          const tailNetPnl = st.pos.remainingSol * exitPct - closeCost.totalFeeSol;
          st.tradePnlSol += tailNetPnl;
          realizedBalanceSol = Math.max(0.05, realizedBalanceSol + tailNetPnl);
          st.pos.remainingSol = 0;
        }
        finalizeClosedTrade(st);
      }

      recordCorrelatedDrawdown();
    }
  }

  // Sécurité finale si un échantillon restait ouvert
  for (const st of Array.from(openPositions.values())) {
    if (st.pos.remainingSol > 0.0005) {
      const lastPt = st.tok.priceSamples[st.tok.priceSamples.length - 1];
      const closeCost = computeRealisticExecutionCost({
        solAmount: st.pos.remainingSol,
        liquidityUsd: st.tok.liquidityUsd,
        side: 'SELL',
      });
      const realizedPrice = lastPt.priceUsd * closeCost.effectivePriceMult;
      const exitPct = (realizedPrice - st.pos.entryPriceUsd) / st.pos.entryPriceUsd;
      const tailNetPnl = st.pos.remainingSol * exitPct - closeCost.totalFeeSol;
      st.tradePnlSol += tailNetPnl;
      realizedBalanceSol = Math.max(0.05, realizedBalanceSol + tailNetPnl);
      st.pos.remainingSol = 0;
    }
    finalizeClosedTrade(st);
  }
  recordCorrelatedDrawdown();

  const netPnlSol = Number((realizedBalanceSol - initialCapitalSol).toFixed(4));
  const winratePct = tradesCount > 0 ? Number(((wins / tradesCount) * 100).toFixed(1)) : 0;
  const expectancySol = tradesCount > 0 ? Number((netPnlSol / tradesCount).toFixed(4)) : 0;
  const profitFactor =
    grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 99 : 0;

  const sampleWeight = Math.min(1, tradesCount / 8);
  const roundedDd = Number(correlatedMaxDrawdownPct.toFixed(2));
  const scoreComposite =
    tradesCount === 0
      ? -999
      : Number(
          ((expectancySol * 100 + Math.min(3, profitFactor) * 8 - roundedDd * 0.45) * sampleWeight).toFixed(2)
        );

  return {
    strategyId: candidate.id,
    name: candidate.name,
    description: candidate.description,
    source: candidate.source,
    params: p,
    tradesCount,
    winsCount: wins,
    winratePct,
    netPnlSol,
    expectancySol,
    profitFactor,
    maxDrawdownPct: roundedDd,
    correlatedMaxDrawdownPct: roundedDd,
    scoreComposite,
    vsBaselineDeltaSol: 0,
    sampleTickers: tickers.slice(-8),
    validationMode: 'INSUFFICIENT_FOR_OOS',
    trainTradesCount: tradesCount,
    trainNetPnlSol: netPnlSol,
    trainWinratePct: winratePct,
    trainScoreComposite: scoreComposite,
    oosTradesCount: 0,
    oosWinsCount: 0,
    oosWinratePct: 0,
    oosNetPnlSol: 0,
    oosProfitFactor: 0,
    oosMaxDrawdownPct: 0,
    oosCorrelatedMaxDrawdownPct: 0,
    oosVsBaselineDeltaSol: 0,
  };
}

export function generateChallengerStrategies(
  activeConfig: TraderConfig,
  trainingCycleSeed = 0
): StrategyCandidate[] {
  const base = extractStrategyParams(activeConfig);
  const strictTerminal = activeConfig.terminalFilters?.strictOnly !== false;

  // Continuous bounded evolutionary mutations rotating every cycle
  const ageStep = (trainingCycleSeed % 3) - 1; // -1, 0, +1
  const scoreStep = ((trainingCycleSeed % 4) - 1) * 3; // -3, 0, +3, +6
  const liqStep = (trainingCycleSeed % 4) * 2000; // 0, 2000, 4000, 6000
  const terminalLiqMut = 2000 + (trainingCycleSeed % 4) * 600; // 2000, 2600, 3200, 3800
  const bsStep = Number((((trainingCycleSeed % 3) * 0.15) + 1.05).toFixed(2));
  const tp1Step = Number((1.65 + (trainingCycleSeed % 4) * 0.15).toFixed(2));

  return [
    {
      id: 'baseline',
      name: 'Stratégie Active',
      description: 'Paramètres actuels configurés sur ton moteur.',
      source: 'baseline',
      params: base,
    },
    {
      id: 'sniper_fresh',
      name: 'Sniper Ultra-Frais (<4m)',
      description: 'N’entre que sous 4 minutes avec pression acheteuse >= 1.5x et Score >= 65.',
      source: 'quant-evolution',
      params: {
        ...base,
        maxTokenAgeMinutes: 4,
        minScore: Math.max(65, base.minScore),
        minLiquidityUsd: strictTerminal ? 2000 : base.minLiquidityUsd,
        minBuySellRatio: strictTerminal ? 1.35 : 1.8,
        minLiqMcRatioPct: 12,
        timeStopMinutes: 6,
      },
    },
    {
      id: 'liq_shield',
      name: `Bouclier Liquidité (${strictTerminal ? '$6.5k+' : '$10k+'} · Liq/MC >= 14%)`,
      description: 'Évite les pools illiquides qui mangent 10%+ en slippage et exige Top10 <= 18%.',
      source: 'quant-evolution',
      params: {
        ...base,
        minLiquidityUsd: strictTerminal ? 6500 : 10000,
        maxTop10Pct: 18,
        minLiqMcRatioPct: 14,
        minBuySellRatio: 1.3,
        botSlMinPct: -18,
        botSlMaxPct: -32,
      },
    },
    {
      id: 'grad_velocity',
      name: `Vélocité Organique / Graduation (${strictTerminal ? '$8k+' : '$12k+'})`,
      description: 'Inspiré des bots Raydium/PumpSwap : forte vélocité d’achat (1.5x) et profondeur >= 10% MC.',
      source: 'quant-evolution',
      params: {
        ...base,
        maxTokenAgeMinutes: 12,
        minScore: 66,
        minLiquidityUsd: strictTerminal ? 8000 : 12000,
        minLiqMcRatioPct: 10,
        minBuySellRatio: 1.4,
        maxTop10Pct: 20,
        tp1Multiple: 1.85,
        tp1SellPct: 55,
        tp2TargetMcUsd: 80000,
      },
    },
    {
      id: 'fast_derisk',
      name: 'Cash-Out Rapide (TP1 1.75x · 65%)',
      description: 'Sécurise 65% de la mise dès +75% pour encaisser avant les dumps rapides.',
      source: 'quant-evolution',
      params: {
        ...base,
        minLiquidityUsd: strictTerminal ? 2500 : base.minLiquidityUsd,
        tp1Multiple: 1.75,
        tp1SellPct: 65,
        tp2TargetMcUsd: 55000,
        timeStopMinutes: 6,
      },
    },
    {
      id: 'runner_breath',
      name: 'Respiration Anti-Wick (SL -38%)',
      description: 'Filtre strict Score >= 68 + SL élargi contre les mèches d’ouverture, TP2 $75k MC.',
      source: 'quant-evolution',
      params: {
        ...base,
        minScore: strictTerminal ? 68 : 70,
        minLiquidityUsd: strictTerminal ? 4000 : 8000,
        minLiqMcRatioPct: 12,
        botSlMinPct: -22,
        botSlMaxPct: -38,
        tp2TargetMcUsd: 75000,
        timeStopMinutes: 10,
      },
    },
    {
      id: 'asymmetric_runner',
      name: 'Runner Asymétrique (Liq $8k+ · TP2 $110k)',
      description: 'Coupe les micros-pools à forte friction, exige B/S >= 1.35x et vise des runners $110k MC.',
      source: 'quant-evolution',
      params: {
        ...base,
        minScore: Math.max(66, base.minScore),
        minLiquidityUsd: strictTerminal ? 5000 : 8000,
        minLiqMcRatioPct: 14,
        minBuySellRatio: 1.35,
        botSlMinPct: -14,
        botSlMaxPct: -28,
        tp1Multiple: 2.0,
        tp1SellPct: 50,
        tp2TargetMcUsd: 110000,
        timeStopMinutes: 7,
      },
    },
    {
      id: 'mutant_gen',
      name: `Mutant Continu #${trainingCycleSeed + 1}`,
      description: 'Exploration continue autour des seuils d’âge, liquidité et TP1 sur les mêmes coins.',
      source: 'quant-evolution',
      params: {
        ...base,
        maxTokenAgeMinutes: Math.min(12, Math.max(3, base.maxTokenAgeMinutes + ageStep)),
        minScore: Math.min(72, Math.max(58, base.minScore + scoreStep)),
        minLiquidityUsd: strictTerminal
          ? terminalLiqMut
          : Math.min(20000, Math.max(5000, 6000 + liqStep)),
        minBuySellRatio: bsStep,
        minLiqMcRatioPct: 12,
        tp1Multiple: tp1Step,
        timeStopMinutes: Math.min(12, Math.max(5, 6 + (trainingCycleSeed % 4))),
      },
    },
  ];
}

export function parseAiProposedStrategy(
  rawText: string,
  activeConfig: TraderConfig
): { candidate: StrategyCandidate; summary: string } | null {
  try {
    let cleaned = rawText.trim();
    const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence?.[1]) cleaned = fence[1].trim();
    else {
      const a = cleaned.indexOf('{');
      const b = cleaned.lastIndexOf('}');
      if (a !== -1 && b > a) cleaned = cleaned.slice(a, b + 1);
    }

    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    const base = extractStrategyParams(activeConfig);
    const clamp = (val: unknown, min: number, max: number, fallback: number) => {
      const n = Number(val);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
    };

    const params: StrategyParams = {
      maxTokenAgeMinutes: Math.round(clamp(parsed.maxTokenAgeMinutes, 2, 12, base.maxTokenAgeMinutes)),
      minScore: Math.round(clamp(parsed.minScore, 55, 88, base.minScore)),
      minLiquidityUsd: Math.round(clamp(parsed.minLiquidityUsd, 4000, 35000, 8000)),
      minBuySellRatio: Number(clamp(parsed.minBuySellRatio, 1.0, 3.0, 1.3).toFixed(2)),
      maxTop10Pct: Math.round(clamp(parsed.maxTop10Pct, 12, 25, 20)),
      minLiqMcRatioPct: Math.round(clamp(parsed.minLiqMcRatioPct, 8, 30, 12)),
      tp1Multiple: Number(clamp(parsed.tp1Multiple, 1.5, 3.0, base.tp1Multiple).toFixed(2)),
      tp1SellPct: Math.round(clamp(parsed.tp1SellPct, 40, 80, base.tp1SellPct)),
      tp2TargetMcUsd: Math.round(clamp(parsed.tp2TargetMcUsd, 35000, 150000, base.tp2TargetMcUsd)),
      botSlMinPct: Math.round(clamp(parsed.botSlMinPct, -28, -12, base.botSlMinPct)),
      botSlMaxPct: Math.round(clamp(parsed.botSlMaxPct, -45, -25, base.botSlMaxPct)),
      timeStopMinutes: Math.round(clamp(parsed.timeStopMinutes, 4, 15, base.timeStopMinutes)),
    };

    const name =
      typeof parsed.strategyName === 'string' && parsed.strategyName.trim()
        ? `IA · ${parsed.strategyName.trim().slice(0, 34)}`
        : 'IA · FreeLLMAPI Challenger';
    const summary =
      typeof parsed.hypothesis === 'string' && parsed.hypothesis.trim()
        ? parsed.hypothesis.trim()
        : 'Stratégie générée par FreeLLMAPI après analyse des pertes récentes.';

    return {
      candidate: {
        id: 'ai_freellm',
        name,
        description: summary,
        source: 'ai-freellm',
        params,
      },
      summary,
    };
  } catch {
    return null;
  }
}

export function computeBracketInsights(closedSells: TradeRecord[]): BracketInsight[] {
  const buckets: Record<BracketInsight['bracket'], { count: number; wins: number; pnl: number }> = {
    'Micro (<$20k)': { count: 0, wins: 0, pnl: 0 },
    'Low ($20k-$60k)': { count: 0, wins: 0, pnl: 0 },
    'Mid (>$60k)': { count: 0, wins: 0, pnl: 0 },
  };

  for (const tr of closedSells) {
    if (tr.action !== 'SELL') continue;
    const key: BracketInsight['bracket'] =
      tr.mcUsd < 20_000 ? 'Micro (<$20k)' : tr.mcUsd <= 60_000 ? 'Low ($20k-$60k)' : 'Mid (>$60k)';
    buckets[key].count += 1;
    if (tr.pnlSol > 0) buckets[key].wins += 1;
    buckets[key].pnl += tr.pnlSol;
  }

  return (Object.keys(buckets) as Array<BracketInsight['bracket']>).map((bracket) => {
    const b = buckets[bracket];
    const winratePct = b.count > 0 ? Number(((b.wins / b.count) * 100).toFixed(1)) : 0;
    const netPnlSol = Number(b.pnl.toFixed(4));
    const verdict: BracketInsight['verdict'] =
      b.count < 3 ? 'NEUTRE' : netPnlSol > 0 ? 'PROFITABLE' : 'TOXIQUE';
    return {
      bracket,
      tradesCount: b.count,
      winratePct,
      netPnlSol,
      verdict,
    };
  });
}

export function computeMainnetReadiness(
  closedSells: TradeRecord[],
  baselineReport: BacktestReport | null,
  totalBuyFeesSol = 0,
  initialCapitalSol = 2.0,
  chronologicalTrades?: TradeRecord[]
): {
  readinessScore: number;
  isViableForMainnet: boolean;
  readinessVerdict: string;
  readinessCriteria: ReadinessCriterion[];
} {
  const closedCount = closedSells.length;
  const distinctClosedMints = new Set(closedSells.map((t) => t.mint).filter(Boolean)).size;
  const effectiveSampleCount = distinctClosedMints > 0 ? distinctClosedMints : closedCount;
  let wins = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let netPnl = -Math.max(0, totalBuyFeesSol);
  const startCap = initialCapitalSol > 0 ? initialCapitalSol : 2.0;

  for (const t of closedSells) {
    netPnl += t.pnlSol;
    if (t.pnlSol > 0) {
      wins += 1;
      grossProfit += t.pnlSol;
    } else if (t.pnlSol < 0) {
      grossLoss += Math.abs(t.pnlSol);
    }
  }

  let maxDd = 0;
  if (chronologicalTrades && chronologicalTrades.length > 0) {
    let equity = startCap;
    let peak = Math.max(0.01, startCap);
    for (const t of chronologicalTrades) {
      if (t.action === 'BUY') {
        equity -= t.feesSol || 0;
      } else if (t.action === 'SELL') {
        equity += t.pnlSol || 0;
        if (equity > peak) peak = equity;
      }
      const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
      if (dd > maxDd) maxDd = dd;
    }
  } else {
    let equity = startCap - Math.max(0, totalBuyFeesSol);
    let peak = Math.max(0.01, equity);
    for (const t of closedSells) {
      equity += t.pnlSol;
      if (equity > peak) peak = equity;
      const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
      if (dd > maxDd) maxDd = dd;
    }
  }

  const livePf = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 3.0 : 0;
  const liveWinrate = closedCount > 0 ? (wins / closedCount) * 100 : 0;
  const liveExpectancy = effectiveSampleCount > 0 ? netPnl / effectiveSampleCount : 0;

  const pf = effectiveSampleCount >= 5 ? livePf : baselineReport?.profitFactor ?? 0;
  const wr = effectiveSampleCount >= 5 ? liveWinrate : baselineReport?.winratePct ?? 0;
  const exp = effectiveSampleCount >= 5 ? liveExpectancy : baselineReport?.expectancySol ?? 0;
  const dd = effectiveSampleCount >= 5 ? maxDd : baselineReport?.maxDrawdownPct ?? 0;

  const sampleActual =
    distinctClosedMints > 0 && distinctClosedMints !== closedCount
      ? `${effectiveSampleCount} / 30 marchés (${closedCount} sorties)`
      : `${effectiveSampleCount} / 30 trades`;

  const criteria: ReadinessCriterion[] = [
    {
      id: 'sample_size',
      label: 'Échantillon Paper Réaliste (Marchés Distincts)',
      actual: sampleActual,
      target: '>= 30 marchés fermés',
      progressPct: Math.min(100, Math.round((effectiveSampleCount / 30) * 100)),
      passed: effectiveSampleCount >= 30,
    },
    {
      id: 'profit_factor',
      label: 'Profit Factor Net',
      actual: pf.toFixed(2),
      target: '>= 1.35',
      progressPct: Math.min(100, Math.round((pf / 1.35) * 100)),
      passed: effectiveSampleCount >= 10 && pf >= 1.35,
    },
    {
      id: 'expectancy',
      label: 'Espérance Nette / Trade (après 1% DEX + slippage)',
      actual: `${exp >= 0 ? '+' : ''}${exp.toFixed(4)} SOL`,
      target: '> +0.0020 SOL',
      progressPct: exp > 0 ? Math.min(100, Math.round((exp / 0.004) * 100)) : 0,
      passed: effectiveSampleCount >= 10 && exp > 0.002,
    },
    {
      id: 'drawdown',
      label: 'Drawdown Maximum',
      actual: `-${dd.toFixed(1)}%`,
      target: '<= -25.0%',
      progressPct: effectiveSampleCount >= 5 ? (dd <= 25 ? 100 : Math.max(0, Math.round((25 / dd) * 100))) : 0,
      passed: effectiveSampleCount >= 10 && dd <= 25,
    },
    {
      id: 'winrate',
      label: 'Taux de Réussite TP1/TP2',
      actual: `${wr.toFixed(1)}%`,
      target: '>= 38%',
      progressPct: Math.min(100, Math.round((wr / 38) * 100)),
      passed: effectiveSampleCount >= 10 && wr >= 38,
    },
  ];

  const passedCount = criteria.filter((c) => c.passed).length;
  const readinessScore = Math.round(
    criteria.reduce((sum, c) => sum + c.progressPct, 0) / criteria.length
  );
  const isViableForMainnet = passedCount === criteria.length;

  const readinessVerdict = isViableForMainnet
    ? 'CRITÈRES PAPER VALIDÉS (données de marché réelles, exécution simulée)'
    : effectiveSampleCount < 30
      ? `NON VIABLE (${effectiveSampleCount}/30 marchés paper · données de marché réelles, exécution simulée)`
      : 'NON VIABLE — Espérance ou Drawdown hors cible (données de marché réelles, exécution simulée)';

  return {
    readinessScore,
    isViableForMainnet,
    readinessVerdict,
    readinessCriteria: criteria,
  };
}

export function normalizeVetoLabel(raw: string): string {
  const txt = (raw || 'Veto').trim();
  if (txt.startsWith('Hors filtres Terminal')) {
    return 'Hors filtres Terminal (New/Soon/Migrated)';
  }
  if (txt.startsWith('Hors fenêtre Full New Trench')) {
    return 'Hors fenêtre Trench (<10m / MC / Flux)';
  }
  if (txt.startsWith('Risque structurel')) {
    const top10Match = txt.match(/Top10\s+(\d+(?:\.\d+)?)%/i);
    if (top10Match && Number(top10Match[1]) > 25) {
      return 'Top10 Holders > 25%';
    }
    const bundleMatch = txt.match(/(\d+)\s+bundles/i);
    if (bundleMatch && Number(bundleMatch[1]) >= 4) {
      return 'Bundles >= 4 wallets';
    }
    return 'Risque structurel / Contrat';
  }
  if (txt.startsWith('Veto Risk Guard :')) {
    return txt
      .replace(/^Veto Risk Guard\s*:\s*/i, '')
      .split('·')[0]
      .trim()
      .replace(/\.$/, '')
      .slice(0, 44);
  }
  if (txt.startsWith('Signal narratif/social insuffisant')) {
    return 'Signal social / narratif insuffisant';
  }
  if (txt.includes('Pas de lien X')) {
    return 'Sans lien X officiel';
  }
  if (txt.includes('RugCheck en attente')) {
    return 'RugCheck en attente';
  }
  return txt.split('·')[0].replace(/\([^)]*$/, '').trim().replace(/\.$/, '').slice(0, 44);
}

export function buildDailyDebriefReport(params: {
  trades: TradeRecord[];
  rejected?: Array<{ reason: string }>;
  replaySamplesCount: number;
  totalPricePoints: number;
  trainingCycles: number;
  serverStartedAt?: number;
  initialCapitalSol?: number;
  bracketInsights: BracketInsight[];
  bestStrategy: BacktestReport | null;
  evolutionLog: EvolutionEvent[];
  readinessVerdict: string;
}): DailyDebriefReport {
  const closedSells = params.trades.filter((t) => t.action === 'SELL');
  const wins = closedSells.filter((t) => t.pnlSol > 0);
  const losses = closedSells.filter((t) => t.pnlSol <= 0);
  const grossProfit = wins.reduce((s, t) => s + t.pnlSol, 0);
  const grossLoss = losses.reduce((s, t) => s + Math.abs(t.pnlSol), 0);
  const totalBuyFees = params.trades
    .filter((t) => t.action === 'BUY')
    .reduce((s, t) => s + (t.feesSol || 0), 0);
  const totalSellFees = closedSells.reduce((s, t) => s + (t.feesSol || 0), 0);
  const netPnlSol = Number((closedSells.reduce((s, t) => s + t.pnlSol, 0) - totalBuyFees).toFixed(4));
  const totalFeesPaidSol = Number((totalBuyFees + totalSellFees).toFixed(4));
  const winratePct = closedSells.length > 0 ? Number(((wins.length / closedSells.length) * 100).toFixed(1)) : 0;
  const profitFactor =
    grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 99 : 0;

  const startCap =
    params.initialCapitalSol && params.initialCapitalSol > 0 ? params.initialCapitalSol : 2.0;
  let equity = startCap;
  let peak = startCap;
  let maxDd = 0;
  for (const t of params.trades) {
    if (t.action === 'BUY') {
      equity -= t.feesSol || 0;
    } else if (t.action === 'SELL') {
      equity += t.pnlSol || 0;
      if (equity > peak) peak = equity;
    }
    const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
    if (dd > maxDd) maxDd = dd;
  }

  const topWinners = [...closedSells]
    .filter((t) => t.pnlSol > 0)
    .sort((a, b) => b.pnlSol - a.pnlSol)
    .slice(0, 3)
    .map((t) => ({ ticker: t.ticker, mcUsd: t.mcUsd, pnlSol: t.pnlSol, reason: t.reason }));

  const topLosers = [...closedSells]
    .filter((t) => t.pnlSol <= 0)
    .sort((a, b) => a.pnlSol - b.pnlSol)
    .slice(0, 3)
    .map((t) => ({ ticker: t.ticker, mcUsd: t.mcUsd, pnlSol: t.pnlSol, reason: t.reason }));

  const vetoCounts = new Map<string, number>();
  for (const r of params.rejected || []) {
    const label = normalizeVetoLabel(r.reason || 'Veto');
    vetoCounts.set(label, (vetoCounts.get(label) || 0) + 1);
  }
  const topVetoReasons = Array.from(vetoCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([reason, count]) => ({ reason, count }));

  const recommendedTweaks: string[] = [];
  if (closedSells.length < 30) {
    recommendedTweaks.push(
      `Continuer l’entraînement paper jusqu'à 30+ trades fermés (${closedSells.length}/30 actuellement · données de marché réelles, exécution simulée).`
    );
  }
  const toxicMicro = params.bracketInsights.find((b) => b.bracket === 'Micro (<$20k)' && b.verdict === 'TOXIQUE');
  if (toxicMicro) {
    recommendedTweaks.push(
      `La tranche Micro (<$20k MC) est toxique (${toxicMicro.netPnlSol.toFixed(4)} SOL sur ${toxicMicro.tradesCount} trades) : relever minLiquidityUsd à $10k–$12k.`
    );
  }
  const timeStops = losses.filter((t) => t.reason.includes('TIME_STOP')).length;
  if (timeStops >= 3) {
    recommendedTweaks.push(
      `${timeStops} pertes viennent du Time-Stop : raccourcir timeStopMinutes à 5–6m ou exiger un ratio B/S >= 1.5x.`
    );
  }
  const slHits = losses.filter((t) => t.reason.includes('SL') || t.reason.includes('RUG')).length;
  if (slHits >= 3) {
    recommendedTweaks.push(
      `${slHits} stops/rugs touchés : durcir Top10 <= 18% et ratio Liquidité/MC >= 14%.`
    );
  }
  if (params.bestStrategy && params.bestStrategy.strategyId !== 'baseline' && params.bestStrategy.vsBaselineDeltaSol > 0) {
    recommendedTweaks.push(
      `Tester/observer « ${params.bestStrategy.name} » (${params.bestStrategy.oosVsBaselineDeltaSol >= 0 ? '+' : ''}${params.bestStrategy.oosVsBaselineDeltaSol.toFixed(4)} SOL OOS vs active).`
    );
  }
  if (recommendedTweaks.length === 0) {
    recommendedTweaks.push(
      'Laisser tourner le serveur en continu aujourd’hui pour accumuler plus de coins et de sorties TP/SL (données de marché réelles, exécution simulée).'
    );
  }

  const sessionHours = params.serverStartedAt
    ? Number(((Date.now() - params.serverStartedAt) / 3_600_000).toFixed(1))
    : 0;
  const generatedAt = new Date().toISOString();

  const mdLines = [
    `# Rapport Session TrenchDesk Paper (${new Date(generatedAt).toLocaleString('fr-FR')})`,
    `- **Verdict Gate Paper** : ${params.readinessVerdict}`,
    `- **Durée session** : ${sessionHours}h | **Coins observés (données de marché réelles, exécution simulée)** : ${params.replaySamplesCount} (${params.totalPricePoints} points prix) | **Cycles IA** : ${params.trainingCycles}`,
    `- **Trades fermés** : ${closedSells.length} (${wins.length} gains / ${losses.length} pertes · Winrate ${winratePct}%)`,
    `- **PnL Net Paper (après slippage + 1% DEX + Jito)** : ${netPnlSol >= 0 ? '+' : ''}${netPnlSol.toFixed(4)} SOL (Frais payés : ${totalFeesPaidSol.toFixed(4)} SOL)`,
    `- **Profit Factor** : ${profitFactor} | **Max Drawdown** : -${maxDd.toFixed(1)}%`,
    '',
    '## Brackets MC',
    ...params.bracketInsights.map(
      (b) => `- ${b.bracket} : ${b.tradesCount} trades, WR ${b.winratePct}%, PnL ${b.netPnlSol >= 0 ? '+' : ''}${b.netPnlSol.toFixed(4)} SOL (${b.verdict})`
    ),
    '',
    '## Top Gains / Pertes',
    ...(topWinners.length > 0
      ? topWinners.map((w) => `- GAIN $${w.ticker} ($${Math.round(w.mcUsd / 1000)}k MC) : +${w.pnlSol.toFixed(4)} SOL (${w.reason})`)
      : ['- Aucun trade gagnant fermé pour le moment']),
    ...(topLosers.length > 0
      ? topLosers.map((l) => `- PERTE $${l.ticker} ($${Math.round(l.mcUsd / 1000)}k MC) : ${l.pnlSol.toFixed(4)} SOL (${l.reason})`)
      : ['- Aucune perte fermée pour le moment']),
    '',
    '## Évolutions Auto-IA',
    ...(params.evolutionLog.length > 0
      ? params.evolutionLog.slice(0, 5).map((e) => `- ${e.fromStrategy} -> ${e.toStrategy} (+${e.deltaSol.toFixed(4)} SOL OOS sur ${e.tradesCount} trades)`)
      : ['- Aucune promotion auto déclenchée (stratégie active conservée)']),
    '',
    '## Ce qu’il faut ajuster ce soir',
    ...recommendedTweaks.map((t) => `- ${t}`),
  ];

  return {
    generatedAt,
    sessionHours,
    closedTradesCount: closedSells.length,
    winsCount: wins.length,
    lossesCount: losses.length,
    winratePct,
    netPnlSol,
    profitFactor,
    maxDrawdownPct: Number(maxDd.toFixed(2)),
    totalFeesPaidSol,
    topWinners,
    topLosers,
    topVetoReasons,
    recommendedTweaks,
    markdownReport: mdLines.join('\n'),
  };
}

export function runSelfLearningCycle(params: {
  activeConfig: TraderConfig;
  trades: TradeRecord[];
  replaySamples: TokenReplaySample[];
  trainingCyclesPrev: number;
  autoEvolveEnabled: boolean;
  aiCandidate?: { candidate: StrategyCandidate; summary: string } | null;
  aiProviderUsed?: string;
  evolutionLog?: EvolutionEvent[];
  rejected?: Array<{ reason: string }>;
  serverStartedAt?: number;
}): LearningState {
  const closedSells = params.trades.filter((t) => t.action === 'SELL');
  const totalBuyFeesSol = params.trades
    .filter((t) => t.action === 'BUY')
    .reduce((s, t) => s + (t.feesSol || 0), 0);

  const challengers = generateChallengerStrategies(params.activeConfig, params.trainingCyclesPrev);
  if (params.aiCandidate) {
    challengers.push(params.aiCandidate.candidate);
  }

  // Chronological 60% Train / 40% Out-of-Sample (OOS) split to eliminate data leakage
  const ordered = [...params.replaySamples].sort((a, b) => a.discoveredAt - b.discoveredAt);
  const canSplitOos = ordered.length >= 10;
  const splitIdx = canSplitOos ? Math.floor(ordered.length * 0.6) : ordered.length;
  const trainSamples = ordered.slice(0, splitIdx);
  const oosSamples = canSplitOos ? ordered.slice(splitIdx) : [];
  const validationMode: LearningState['validationMode'] = canSplitOos
    ? 'OOS_SPLIT'
    : 'INSUFFICIENT_FOR_OOS';

  const trainReports = challengers.map((c) =>
    simulateStrategyOnReplaySamples(
      c,
      trainSamples,
      params.activeConfig.initialCapitalSol,
      params.activeConfig.terminalFilters
    )
  );
  const oosReports = canSplitOos
    ? challengers.map((c) =>
        simulateStrategyOnReplaySamples(
          c,
          oosSamples,
          params.activeConfig.initialCapitalSol,
          params.activeConfig.terminalFilters
        )
      )
    : trainReports.map((tr) => ({
        ...tr,
        tradesCount: 0,
        winsCount: 0,
        winratePct: 0,
        netPnlSol: 0,
        profitFactor: 0,
        maxDrawdownPct: 0,
        sampleTickers: [],
      }));

  const trainBaselineIdx = trainReports.findIndex((r) => r.strategyId === 'baseline');
  const baseIdx = trainBaselineIdx >= 0 ? trainBaselineIdx : 0;
  const baselineTrainPnl = trainReports[baseIdx]?.netPnlSol ?? 0;
  const baselineOosPnl = oosReports[baseIdx]?.netPnlSol ?? 0;

  // Merge strictly without leaking OOS metrics into selection order (sort ONLY by trainScoreComposite)
  const mergedReports: BacktestReport[] = trainReports
    .map((tr, i) => {
      const oos = oosReports[i];
      const oosDelta = canSplitOos ? Number((oos.netPnlSol - baselineOosPnl).toFixed(4)) : 0;
      const trainDelta = Number((tr.netPnlSol - baselineTrainPnl).toFixed(4));
      return {
        ...tr,
        validationMode,
        tradesCount: canSplitOos ? oos.tradesCount : tr.tradesCount,
        winsCount: canSplitOos ? oos.winsCount : tr.winsCount,
        winratePct: canSplitOos ? oos.winratePct : tr.winratePct,
        netPnlSol: canSplitOos ? oos.netPnlSol : tr.netPnlSol,
        expectancySol: canSplitOos ? oos.expectancySol : tr.expectancySol,
        profitFactor: canSplitOos ? oos.profitFactor : tr.profitFactor,
        maxDrawdownPct: canSplitOos ? oos.maxDrawdownPct : tr.maxDrawdownPct,
        correlatedMaxDrawdownPct: canSplitOos ? oos.correlatedMaxDrawdownPct : tr.correlatedMaxDrawdownPct,
        vsBaselineDeltaSol: canSplitOos ? oosDelta : trainDelta,
        sampleTickers: canSplitOos && oos.sampleTickers.length > 0 ? oos.sampleTickers : tr.sampleTickers,
        trainTradesCount: tr.tradesCount,
        trainNetPnlSol: tr.netPnlSol,
        trainWinratePct: tr.winratePct,
        trainScoreComposite: tr.scoreComposite,
        oosTradesCount: canSplitOos ? oos.tradesCount : 0,
        oosWinsCount: canSplitOos ? oos.winsCount : 0,
        oosWinratePct: canSplitOos ? oos.winratePct : 0,
        oosNetPnlSol: canSplitOos ? oos.netPnlSol : 0,
        oosProfitFactor: canSplitOos ? oos.profitFactor : 0,
        oosMaxDrawdownPct: canSplitOos ? oos.maxDrawdownPct : 0,
        oosCorrelatedMaxDrawdownPct: canSplitOos ? oos.correlatedMaxDrawdownPct : 0,
        oosVsBaselineDeltaSol: oosDelta,
      };
    })
    .sort((a, b) => {
      const aEligible = a.trainTradesCount >= 2 && (!canSplitOos || a.oosTradesCount >= 2);
      const bEligible = b.trainTradesCount >= 2 && (!canSplitOos || b.oosTradesCount >= 2);
      if (aEligible !== bEligible) return aEligible ? -1 : 1;
      const aHasTrades = a.trainTradesCount > 0;
      const bHasTrades = b.trainTradesCount > 0;
      if (aHasTrades !== bHasTrades) return aHasTrades ? -1 : 1;
      return b.trainScoreComposite - a.trainScoreComposite;
    });

  const baselineReport = mergedReports.find((r) => r.strategyId === 'baseline') || mergedReports[0] || null;
  const minOosRequired = Math.min(5, Math.max(2, Math.floor(oosSamples.length * 0.4)));
  const bestEligibleCandidate = mergedReports.find((c) =>
    canSplitOos ? c.oosTradesCount >= minOosRequired : c.trainTradesCount >= 2
  );
  const bestStrategy = bestEligibleCandidate || baselineReport;
  const readiness = computeMainnetReadiness(
    closedSells,
    baselineReport,
    totalBuyFeesSol,
    params.activeConfig.initialCapitalSol,
    params.trades
  );
  const bracketInsights = computeBracketInsights(closedSells);
  const totalPricePoints = params.replaySamples.reduce((s, r) => s + r.priceSamples.length, 0);
  const evolutionLog = params.evolutionLog || [];
  const nextCycles = params.trainingCyclesPrev + 1;

  let defaultHypothesis =
    params.replaySamples.length < 10
      ? `Collecte des trajectoires live (${params.replaySamples.length}/10 tokens requis pour le split 60% Train / 40% OOS) — données de marché réelles, exécution simulée.`
      : bestStrategy && bestStrategy.strategyId !== 'baseline'
        ? bestStrategy.oosTradesCount >= 30 && bestStrategy.oosVsBaselineDeltaSol > 0
          ? `Le challenger « ${bestStrategy.name} » (sélectionné sur Train) surpasse la baseline hors-échantillon de +${bestStrategy.oosVsBaselineDeltaSol.toFixed(4)} SOL sur ${bestStrategy.oosTradesCount} trades OOS.`
          : `Challenger Train : « ${bestStrategy.name} » (OOS : ${bestStrategy.oosVsBaselineDeltaSol >= 0 ? '+' : ''}${bestStrategy.oosVsBaselineDeltaSol.toFixed(4)} SOL sur ${bestStrategy.oosTradesCount}/30 trades OOS requis pour promotion auto).`
        : `La stratégie active reste dominante sur la fenêtre Train (${trainSamples.length} tokens) et OOS (${oosSamples.length} tokens).`;

  if (params.aiCandidate?.summary) {
    defaultHypothesis = params.aiCandidate.summary;
  }

  const dailyReport = buildDailyDebriefReport({
    trades: params.trades,
    rejected: params.rejected,
    replaySamplesCount: params.replaySamples.length,
    totalPricePoints,
    trainingCycles: nextCycles,
    serverStartedAt: params.serverStartedAt,
    initialCapitalSol: params.activeConfig.initialCapitalSol,
    bracketInsights,
    bestStrategy,
    evolutionLog,
    readinessVerdict: readiness.readinessVerdict,
  });

  return {
    lastTrainedAt: new Date().toISOString(),
    trainingCycles: nextCycles,
    totalReplayTokens: params.replaySamples.length,
    totalPricePoints,
    validationMode,
    trainTokensCount: trainSamples.length,
    oosTokensCount: oosSamples.length,
    activeStrategyId: 'baseline',
    autoEvolveEnabled: params.autoEvolveEnabled,
    readinessScore: readiness.readinessScore,
    isViableForMainnet: readiness.isViableForMainnet,
    readinessVerdict: readiness.readinessVerdict,
    readinessCriteria: readiness.readinessCriteria,
    candidates: mergedReports,
    bestStrategy,
    aiHypothesisSummary: defaultHypothesis,
    aiProviderUsed: params.aiProviderUsed || 'Moteur Quant Replay (Local)',
    bracketInsights,
    evolutionLog,
    dailyReport,
  };
}

export interface FullSessionExportInput {
  generatedAt?: string;
  sessionStartedAt: number;
  config: TraderConfig;
  metrics: PortfolioMetrics;
  positions: ActivePosition[];
  trades: TradeRecord[];
  squadCycles: SquadCycleReport[];
  rejectedTokens: Array<{
    timestamp: string;
    mint: string;
    ticker: string;
    score: number;
    mcUsd: number;
    reason: string;
  }>;
  equityHistory: Array<{ time: string; balanceSol: number; pnlPct: number }>;
  learningState: LearningState;
  liveStatus?: {
    geckoTerminalOk: boolean;
    dexScreenerOk: boolean;
    rugCheckOk: boolean;
    pumpPortalConnected: boolean;
    heliusConfigured: boolean;
    realTokensCount: number;
    realTradesCount: number;
  };
  squadAutopilot?: boolean;
  botId?: string;
  botName?: string;
  botDescription?: string;
  apiPausedCycles?: number;
  apiPausedMinutesApprox?: number;
  postMortemLessons?: PostMortemLesson[];
}

export function buildFullSessionExportMarkdown(input: FullSessionExportInput): string {
  const generatedAt = input.generatedAt || new Date().toISOString();
  const generatedMs = Date.parse(generatedAt) || Date.now();
  const elapsedMs = Math.max(0, generatedMs - input.sessionStartedAt);
  const totalMinutes = Math.floor(elapsedMs / 60_000);
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;

  const buys = input.trades.filter((t) => t.action === 'BUY');
  const sells = input.trades.filter((t) => t.action === 'SELL');
  const wins = sells.filter((t) => t.pnlSol > 0);
  const losses = sells.filter((t) => t.pnlSol <= 0);
  const totalBuyFees = buys.reduce((s, t) => s + (t.feesSol || 0), 0);
  const totalSellFees = sells.reduce((s, t) => s + (t.feesSol || 0), 0);
  const totalFeesPaid = totalBuyFees + totalSellFees;

  const unrealizedSol = input.positions.reduce(
    (s, p) => s + (p.remainingSol || 0) * ((p.pnlPct || 0) / 100),
    0
  );
  const effectiveEquitySol = Number((input.metrics.solBalance + unrealizedSol).toFixed(4));
  const tf = cloneTerminalFilters(input.config.terminalFilters);

  // Build mint -> stage map from BUY trades and positions
  const mintStageMap = new Map<string, TerminalStage | 'NON_CLASSE'>();
  for (const p of input.positions) {
    if (p.terminalStage) mintStageMap.set(p.mint, p.terminalStage);
  }
  for (const t of input.trades) {
    if (t.terminalStage && !mintStageMap.has(t.mint)) {
      mintStageMap.set(t.mint, t.terminalStage);
    }
  }

  const resolveStage = (t: TradeRecord): TerminalStage | 'NON_CLASSE' => {
    if (t.terminalStage) return t.terminalStage;
    const fromMap = mintStageMap.get(t.mint);
    if (fromMap) return fromMap;
    const r = t.reason || '';
    if (r.includes('[NEW]') || r.includes('NEW')) return 'NEW';
    if (r.includes('[SOON]') || r.includes('SOON')) return 'SOON';
    if (r.includes('[MIGRATED]') || r.includes('MIGRATED')) return 'MIGRATED';
    return 'NON_CLASSE';
  };

  type StageBucket = {
    buys: number;
    sells: number;
    wins: number;
    losses: number;
    pnlSol: number;
    feesSol: number;
  };
  const stageBuckets = new Map<TerminalStage | 'NON_CLASSE', StageBucket>([
    ['NEW', { buys: 0, sells: 0, wins: 0, losses: 0, pnlSol: 0, feesSol: 0 }],
    ['SOON', { buys: 0, sells: 0, wins: 0, losses: 0, pnlSol: 0, feesSol: 0 }],
    ['MIGRATED', { buys: 0, sells: 0, wins: 0, losses: 0, pnlSol: 0, feesSol: 0 }],
    ['OUT_OF_SCOPE', { buys: 0, sells: 0, wins: 0, losses: 0, pnlSol: 0, feesSol: 0 }],
    ['NON_CLASSE', { buys: 0, sells: 0, wins: 0, losses: 0, pnlSol: 0, feesSol: 0 }],
  ]);

  for (const t of input.trades) {
    const st = resolveStage(t);
    const b = stageBuckets.get(st)!;
    b.feesSol += t.feesSol || 0;
    if (t.action === 'BUY') {
      b.buys += 1;
      b.pnlSol -= t.feesSol || 0;
    } else if (t.action === 'SELL') {
      b.sells += 1;
      b.pnlSol += t.pnlSol || 0;
      if ((t.pnlSol || 0) > 0) b.wins += 1;
      else b.losses += 1;
    }
  }

  const eqVals = input.equityHistory.map((e) => e.balanceSol);
  const eqMin = eqVals.length > 0 ? Math.min(...eqVals) : input.metrics.solBalance;
  const eqMax = eqVals.length > 0 ? Math.max(...eqVals) : input.metrics.solBalance;

  const vetoCounts = new Map<string, number>();
  for (const r of input.rejectedTokens) {
    const label = normalizeVetoLabel(r.reason || 'Veto');
    vetoCounts.set(label, (vetoCounts.get(label) || 0) + 1);
  }
  const topVetos = Array.from(vetoCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15);

  const cycleBuys = input.squadCycles.filter((c) => c.outcome === 'PAPER_BUY').length;
  const cycleVetos = input.squadCycles.filter((c) => c.outcome === 'VETOED').length;

  const cleanCell = (val: string) => val.replace(/\|/g, '/').replace(/\r?\n/g, ' ').trim();

  const botTitle = input.botName
    ? `# Récapitulatif 24h — ${input.botName}`
    : '# Récapitulatif Complet de Session 24h — TrenchDesk Autonomous Quant';

  const lines: string[] = [
    botTitle,
    '',
    ...(input.botDescription ? [`> **Concurrent (${input.botId || 'baseline'})** : ${input.botDescription}`] : []),
    '> **Mode d\'exécution** : Données de marché réelles (GeckoTerminal, DexScreener, RugCheck, PumpPortal WS), exécution simulée (Paper Trading avec slippage AMM + 1% DEX A/R + Jito tips).',
    '',
    '## 1. Métadonnées & État Système',
    `- **Généré le (UTC)** : ${generatedAt}`,
    `- **Début de session (UTC)** : ${new Date(input.sessionStartedAt).toISOString()}`,
    `- **Durée totale mesurée** : ${hrs}h ${String(mins).padStart(2, '0')}m (${(elapsedMs / 3_600_000).toFixed(2)}h)`,
    `- **Auto-Pilot Squad** : ${input.squadAutopilot === false ? 'OFF' : 'ON'} | **Bot Pause / Kill Switch** : ${input.config.botPaused ? 'PAUSÉ' : 'ACTIF'} | **Auto-Evolve IA** : ${input.learningState.autoEvolveEnabled ? 'ON' : 'OFF'}${typeof input.apiPausedCycles === 'number' && input.apiPausedCycles > 0 ? ` | **Pause Équitable API** : ${input.apiPausedCycles} cycle(s) (~${input.apiPausedMinutesApprox ?? 0}m)` : ''}`,
    `- **Verdict Gate Paper** : ${input.learningState.readinessVerdict}`,
    ...(input.liveStatus
      ? [
          `- **Flux Live** : GeckoTerminal ${input.liveStatus.geckoTerminalOk ? 'OK' : 'KO'} | DexScreener ${input.liveStatus.dexScreenerOk ? 'OK' : 'KO'} | RugCheck ${input.liveStatus.rugCheckOk ? 'OK' : 'KO'} | PumpPortal WS ${input.liveStatus.pumpPortalConnected ? 'CONNECTÉ' : 'OFFLINE'} | Helius ${input.liveStatus.heliusConfigured ? 'CONFIGURÉ' : 'NON CONFIGURÉ'} (${input.liveStatus.realTokensCount} tokens actifs / ${input.liveStatus.realTradesCount} swaps)`,
        ]
      : []),
    '',
    '## 2. Bilan Financier Paper (SOL)',
    `- **Capital Initial** : ${input.config.initialCapitalSol.toFixed(4)} SOL`,
    `- **Solde Réalisé** : ${input.metrics.solBalance.toFixed(4)} SOL (${input.metrics.totalPnlSol >= 0 ? '+' : ''}${input.metrics.totalPnlSol.toFixed(4)} SOL · ${input.metrics.totalPnlPct >= 0 ? '+' : ''}${input.metrics.totalPnlPct.toFixed(2)}%)`,
    `- **PnL Latent (Positions ouvertes)** : ${unrealizedSol >= 0 ? '+' : ''}${unrealizedSol.toFixed(4)} SOL`,
    `- **Équité Effective Totale** : ${effectiveEquitySol.toFixed(4)} SOL`,
    `- **Capital Verrouillé / Disponible** : ${input.metrics.lockedSol.toFixed(4)} SOL verrouillés · ${input.metrics.availableSol.toFixed(4)} SOL disponibles (Reserve Floor ${input.config.reserveFloorPct}%)`,
    `- **Trades Exécutés** : ${buys.length} achats · ${sells.length} sorties (${wins.length} gains / ${losses.length} pertes · Winrate **${input.metrics.winratePct.toFixed(1)}%**)`,
    `- **Profit Factor** : ${input.metrics.profitFactor} | **Max Drawdown Réalisé** : -${input.metrics.maxDrawdownPct.toFixed(2)}% | **Drawdown Jour** : ${input.metrics.dailyDrawdownPct.toFixed(2)}%`,
    `- **Frais Simulés Totaux** : ${totalFeesPaid.toFixed(4)} SOL (Achat ${totalBuyFees.toFixed(4)} + Vente ${totalSellFees.toFixed(4)} SOL)`,
    `- **Courbe d'Équité (${input.equityHistory.length} points)** : Min ${eqMin.toFixed(4)} SOL · Max ${eqMax.toFixed(4)} SOL · Actuel ${effectiveEquitySol.toFixed(4)} SOL`,
    '',
    '## 3. Performance par Stage Terminal (New / Soon / Migrated)',
    '| Stage | Achats | Sorties | Gains | Pertes | Winrate | PnL Net (SOL) | Frais (SOL) |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...(['NEW', 'SOON', 'MIGRATED', 'NON_CLASSE'] as const).map((st) => {
      const b = stageBuckets.get(st)!;
      const wr = b.sells > 0 ? ((b.wins / b.sells) * 100).toFixed(1) : '0.0';
      return `| ${st} | ${b.buys} | ${b.sells} | ${b.wins} | ${b.losses} | ${wr}% | ${b.pnlSol >= 0 ? '+' : ''}${b.pnlSol.toFixed(4)} | ${b.feesSol.toFixed(4)} |`;
    }),
    '',
    '## 4. Paramètres Terminal & Risk Guard Actifs',
    `- **Mode Terminal Strict** : ${tf.strictOnly ? 'ACTIVÉ (New / Soon / Migrated uniquement)' : 'DÉSACTIVÉ'} | **Protocoles** : ${tf.pumpOnly ? 'Pump.fun / PumpSwap uniquement' : 'Tous DEX'} | **Mayhem Mode** : ${tf.hideMayhemMode ? 'Masqué (Hide)' : 'Visible'}`,
    `- **New Pairs** (${tf.enabledStages.newPairs ? 'ON' : 'OFF'}) : Âge <= ${tf.newPairs.maxAgeMinutes}m · Vol >= $${tf.newPairs.minVolumeUsd.toLocaleString()} · MC >= $${tf.newPairs.minMarketCapUsd.toLocaleString()}`,
    `- **Soon** (${tf.enabledStages.soon ? 'ON' : 'OFF'}) : Âge <= ${tf.soon.maxAgeMinutes}m · Dev <= ${tf.soon.maxDevHoldingPct}% · Snipers <= ${tf.soon.maxSnipersHoldingPct}% · Bundles <= ${tf.soon.maxBundlesHoldingPct}% · Vol >= $${tf.soon.minVolumeUsd.toLocaleString()} · MC >= $${tf.soon.minMarketCapUsd.toLocaleString()}`,
    `- **Migrated** (${tf.enabledStages.migrated ? 'ON' : 'OFF'}) : Pools DEX migrés · MC [$${tf.migrated.minMarketCapUsd.toLocaleString()} - $${(tf.migrated.maxMarketCapUsd || 500000).toLocaleString()}] · Total Fees >= ${tf.migrated.minTotalFeesSol} SOL`,
    `- **Risk & Sorties** : Score >= ${input.config.minScore} · Max Pos ${input.config.maxOpenPositions} · Max Size ${input.config.maxPositionPct}% · TP1 ${input.config.tp1Multiple}x (${input.config.tp1SellPct}%) · TP2 $${input.config.tp2TargetMcUsd.toLocaleString()} MC · SL [${input.config.botSlMinPct}%, ${input.config.botSlMaxPct}%] · TimeStop ${input.config.timeStopMinutes}m · Kill Switch ${input.config.dailyKillSwitchPct}%`,
    '',
    `## 5. Positions Encore Ouvertes (${input.positions.length})`,
  ];

  if (input.positions.length === 0) {
    lines.push('- Aucune position ouverte au moment de l\'export.');
  } else {
    lines.push(
      '| Ticker | Stage | Mint | MC Entrée | MC Actuelle | Restant (SOL) | PnL % | Bot SL % | TP1 | Plan |',
      '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |'
    );
    for (const p of input.positions) {
      lines.push(
        `| $${cleanCell(p.ticker)} | ${p.terminalStage || 'N/A'} | \`${p.mint}\` | $${Math.round(p.entryMcUsd).toLocaleString()} | $${Math.round(p.currentMcUsd).toLocaleString()} | ${p.remainingSol.toFixed(4)} | ${p.pnlPct >= 0 ? '+' : ''}${p.pnlPct.toFixed(2)}% | ${p.botStopLossPct}% | ${p.tp1Hit ? 'OUI' : 'NON'} | ${cleanCell(p.exitPlan)} |`
      );
    }
  }

  lines.push('', `## 6. Historique Complet des Trades (${input.trades.length} opérations)`);
  if (input.trades.length === 0) {
    lines.push('- Aucun trade exécuté pendant cette session.');
  } else {
    lines.push(
      '| # | Date / Heure (UTC) | Action | Stage | Ticker | Mint | MC | Montant SOL | PnL Net SOL | PnL % | Frais SOL | Raison |',
      '| ---: | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |'
    );
    input.trades.forEach((t, idx) => {
      const st = resolveStage(t);
      const pnlCol =
        t.action === 'BUY'
          ? '0.0000'
          : `${t.pnlSol >= 0 ? '+' : ''}${t.pnlSol.toFixed(4)}`;
      lines.push(
        `| ${idx + 1} | ${t.timestamp.replace('T', ' ').slice(0, 19)} | ${t.action} | ${st} | $${cleanCell(t.ticker)} | \`${t.mint}\` | $${Math.round(t.mcUsd).toLocaleString()} | ${t.amountSol.toFixed(4)} | ${pnlCol} | ${t.pnlPct >= 0 ? '+' : ''}${t.pnlPct.toFixed(2)}% | ${(t.feesSol || 0).toFixed(4)} | ${cleanCell(t.reason)} |`
      );
    });
  }

  lines.push(
    '',
    `## 7. Cycles 5-Agents & Motifs de Rejet (${input.squadCycles.length} cycles récents · ${input.rejectedTokens.length} rejets enregistrés)`,
    `- **Cycles récents** : ${cycleBuys} PAPER_BUY · ${cycleVetos} VETOED`,
    ...(topVetos.length > 0
      ? topVetos.map(([reason, count]) => `- **${count}x** — ${reason}`)
      : ['- Aucun veto enregistré pour le moment.']),
    '',
    '## 8. Diagnostic par Tranche de Market Cap',
    ...input.learningState.bracketInsights.map(
      (b) => `- **${b.bracket}** : ${b.tradesCount} trades · WR ${b.winratePct.toFixed(1)}% · PnL ${b.netPnlSol >= 0 ? '+' : ''}${b.netPnlSol.toFixed(4)} SOL (${b.verdict})`
    ),
    '',
    `## 9. Lab Auto-IA & Validation OOS 60/40 (${input.learningState.totalReplayTokens} coins observés · ${input.learningState.totalPricePoints} points prix · ${input.learningState.trainingCycles} cycles)`,
    `- **Mode Validation** : ${input.learningState.validationMode} (${input.learningState.trainTokensCount} Train / ${input.learningState.oosTokensCount} OOS)`,
    `- **Hypothèse Active** : ${input.learningState.aiHypothesisSummary}`,
    '',
    '| Critère Gate Mainnet | Actuel | Cible | Statut |',
    '| --- | --- | --- | --- |',
    ...input.learningState.readinessCriteria.map(
      (c) => `| ${cleanCell(c.label)} | ${cleanCell(c.actual)} | ${cleanCell(c.target)} | ${c.passed ? 'PASS' : 'EN ATTENTE'} |`
    ),
    '',
    '| Stratégie | Source | Train (T / SOL) | OOS Trades | OOS WR | OOS Net PnL | OOS PF | OOS Max DD | OOS Delta |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...input.learningState.candidates.map(
      (c) =>
        `| ${cleanCell(c.name)} | ${c.source} | ${c.trainTradesCount}T / ${c.trainNetPnlSol >= 0 ? '+' : ''}${c.trainNetPnlSol.toFixed(4)} | ${c.oosTradesCount} | ${c.oosWinratePct.toFixed(1)}% | ${c.oosNetPnlSol >= 0 ? '+' : ''}${c.oosNetPnlSol.toFixed(4)} | ${c.oosProfitFactor} | -${c.oosMaxDrawdownPct.toFixed(1)}% | ${c.oosVsBaselineDeltaSol >= 0 ? '+' : ''}${c.oosVsBaselineDeltaSol.toFixed(4)} |`
    ),
    '',
    '## 10. Évolutions Auto-IA & Recommandations',
    ...(input.learningState.evolutionLog.length > 0
      ? input.learningState.evolutionLog.map(
          (e) => `- [${e.timestamp}] ${e.fromStrategy} -> ${e.toStrategy} (+${e.deltaSol.toFixed(4)} SOL OOS sur ${e.tradesCount} trades)`
        )
      : ['- Aucune promotion auto déclenchée sur cette session.']),
    ...input.learningState.dailyReport.recommendedTweaks.map((tip) => `- **Recommandation** : ${tip}`),
    ...(input.postMortemLessons && input.postMortemLessons.length > 0
      ? [
          '',
          `## 11. Journal Post-Mortem IA (${input.postMortemLessons.length} leçons mémorisées)`,
          '| Date | Outcome | Ticker | MC Entrée | MC Sortie | Durée | PnL Net | Cause | Règle Retenue |',
          '| --- | --- | --- | ---: | ---: | ---: | ---: | --- | --- |',
          ...input.postMortemLessons.map(
            (l) =>
              `| ${l.timestamp.replace('T', ' ').slice(0, 19)} | ${l.outcome} | $${cleanCell(l.ticker)} | $${Math.round(l.entryMcUsd).toLocaleString()} | $${Math.round(l.exitMcUsd).toLocaleString()} | ${l.holdSeconds}s | ${l.pnlSol >= 0 ? '+' : ''}${l.pnlSol.toFixed(4)} | ${cleanCell(l.cause)} | ${cleanCell(l.nextRule)} |`
          ),
        ]
      : []),
    ''
  );

  return lines.join('\n');
}
