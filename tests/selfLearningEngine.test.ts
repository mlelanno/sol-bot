import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TRADER_CONFIG,
  computePortfolioMetrics,
  computeRealisticExecutionCost,
  evaluateDeadPoolRugExit,
  evaluateRiskGuard,
  type ActivePosition,
  type TradeRecord,
} from '../src/lib/engines/tradingEngine';
import {
  buildDailyDebriefReport,
  buildFullSessionExportMarkdown,
  computeMainnetReadiness,
  extractStrategyParams,
  generateChallengerStrategies,
  parseAiProposedStrategy,
  reconstructKolSignalsAt,
  runSelfLearningCycle,
  simulateStrategyOnReplaySamples,
  updateReplaySamples,
  type StrategyCandidate,
  type TokenReplaySample,
} from '../src/lib/engines/selfLearningEngine';

function buildReplaySample(overrides: Partial<TokenReplaySample> = {}): TokenReplaySample {
  const t0 = overrides.discoveredAt ?? 1_700_000_000_000;
  return {
    mint: 'ReplayMint111111111111111111111111111111pump',
    ticker: 'WINNER',
    name: 'Winner Token',
    launchpad: 'pump.fun',
    discoveredAt: t0,
    ageMinutesAtDiscovery: 2.5,
    initialPriceUsd: 0.00002,
    initialMcUsd: 20_000,
    peakMcUsd: 65_000,
    minMcUsd: 18_000,
    finalMcUsd: 65_000,
    liquidityUsd: 18_000,
    buys5m: 95,
    sells5m: 30,
    top10HoldersPct: 14,
    bundledWallets: 0,
    mintAuthorityActive: false,
    freezeAuthorityActive: false,
    rugChecked: true,
    narrativeScore: 30,
    agentScore: 82,
    hasOfficialX: true,
    kolCount: 1,
    priceSamples: [
      { t: t0, priceUsd: 0.00002, mcUsd: 20_000 },
      { t: t0 + 60_000, priceUsd: 0.000045, mcUsd: 45_000 }, // triggers TP1 (>2x)
      { t: t0 + 120_000, priceUsd: 0.000066, mcUsd: 66_000 }, // triggers TP2 ($60k+)
    ],
    ...overrides,
  };
}

test('computeRealisticExecutionCost models AMM slippage, 1% DEX fee, and Jito tip on BUY and SELL', () => {
  const buyCost = computeRealisticExecutionCost({
    solAmount: 0.2,
    liquidityUsd: 10_000,
    side: 'BUY',
  });
  assert.ok(buyCost.slippagePct > 0.018);
  assert.ok(buyCost.effectivePriceMult > 1.0);
  assert.equal(buyCost.dexFeePct, 0.01);
  assert.ok(buyCost.totalFeeSol > 0.003);

  const slSellCost = computeRealisticExecutionCost({
    solAmount: 0.2,
    liquidityUsd: 4_000,
    side: 'SELL',
    isStopLossExit: true,
  });
  assert.ok(slSellCost.slippagePct > buyCost.slippagePct);
  assert.ok(slSellCost.effectivePriceMult < 1.0);
  assert.equal(slSellCost.jitoTipSol, 0.0025);
});

test('evaluateRiskGuard blocks un-audited rugChecked=false tokens and micro-tickets', () => {
  const decision = evaluateRiskGuard(
    {
      mint: 'BlindMint111111111111111111111111111111pump',
      ticker: 'BLIND',
      name: 'Blind Coin',
      launchpad: 'pump.fun',
      ageMinutes: 2.0,
      priceUsd: 0.00002,
      marketCapUsd: 20_000,
      liquidityUsd: 14_000,
      volume5mUsd: 12_000,
      buys5m: 60,
      sells5m: 20,
      top10HoldersPct: 0,
      bundledWallets: 0,
      mintAuthorityActive: false,
      freezeAuthorityActive: false,
      narrativeScore: 28,
      kolSignals: [],
      agentScore: 76,
      discoveredAt: Date.now(),
      rugChecked: false,
    },
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(decision.approved, false);
  assert.ok(decision.reasons.some((r) => r.includes('RugCheck')));
});

test('simulateStrategyOnReplaySamples distinguishes winning liquidity filters from thin rugs', () => {
  const t0 = 1_700_000_000_000;
  const rugThin = buildReplaySample({
    mint: 'RugThin1111',
    ticker: 'RUG',
    liquidityUsd: 5_000,
    ageMinutesAtDiscovery: 7.5,
    priceSamples: [
      { t: t0, priceUsd: 0.00002, mcUsd: 20_000 },
      { t: t0 + 30_000, priceUsd: 0.00001, mcUsd: 10_000 }, // instant -50% SL
    ],
  });
  const goodFresh = buildReplaySample({
    mint: 'GoodFresh2222',
    ticker: 'MOON',
    liquidityUsd: 16_000,
    ageMinutesAtDiscovery: 2.0,
  });

  const baseStrategy: StrategyCandidate = {
    id: 'base',
    name: 'Baseline',
    description: 'Accepts $4k liq and <10m',
    source: 'baseline',
    params: {
      maxTokenAgeMinutes: 10,
      minScore: 60,
      minLiquidityUsd: 4000,
      minBuySellRatio: 1.0,
      maxTop10Pct: 25,
      minLiqMcRatioPct: 8,
      tp1Multiple: 2.0,
      tp1SellPct: 50,
      tp2TargetMcUsd: 60000,
      botSlMinPct: -15,
      botSlMaxPct: -40,
      timeStopMinutes: 8,
    },
  };

  const strictStrategy: StrategyCandidate = {
    ...baseStrategy,
    id: 'strict',
    name: 'Strict $12k Liq',
    params: { ...baseStrategy.params, minLiquidityUsd: 12000 },
  };

  const baseReport = simulateStrategyOnReplaySamples(baseStrategy, [rugThin, goodFresh], 2.0);
  const strictReport = simulateStrategyOnReplaySamples(strictStrategy, [rugThin, goodFresh], 2.0);

  assert.equal(baseReport.tradesCount, 2);
  assert.equal(strictReport.tradesCount, 1);
  assert.ok(strictReport.netPnlSol > baseReport.netPnlSol);
});

test('parseAiProposedStrategy clamps extreme values safely inside risk guardrails', () => {
  const raw = JSON.stringify({
    strategyName: 'WildDegens',
    hypothesis: 'Test clamping',
    maxTokenAgeMinutes: 99,
    minScore: 10,
    minLiquidityUsd: 100,
    tp1Multiple: 1.05,
    botSlMaxPct: -95,
  });
  const res = parseAiProposedStrategy(raw, DEFAULT_TRADER_CONFIG);
  assert.ok(res);
  assert.equal(res.candidate.params.maxTokenAgeMinutes, 12);
  assert.equal(res.candidate.params.minScore, 55);
  assert.equal(res.candidate.params.minLiquidityUsd, 4000);
  assert.equal(res.candidate.params.tp1Multiple, 1.5);
  assert.equal(res.candidate.params.botSlMaxPct, -45);
});

test('computeMainnetReadiness refuses mainnet readiness below 30 realistic trades', () => {
  const fewTrades: TradeRecord[] = Array.from({ length: 8 }, (_, idx) => ({
    id: `s-${idx}`,
    timestamp: '2026-12-01T10:00:00Z',
    action: 'SELL',
    mint: `M${idx}`,
    ticker: `T${idx}`,
    priceUsd: 0.00004,
    mcUsd: 40000,
    amountSol: 0.1,
    pnlSol: 0.05,
    pnlPct: 50,
    feesSol: 0.003,
    reason: 'TP1_PARTIAL',
    kols: [],
  }));
  const r = computeMainnetReadiness(fewTrades, null);
  assert.equal(r.isViableForMainnet, false);
  assert.ok(r.readinessVerdict.includes('NON VIABLE'));
});

test('runSelfLearningCycle ranks challengers against baseline on identical replay tokens', () => {
  const samples = [
    buildReplaySample({ mint: 'M1', ticker: 'ONE', liquidityUsd: 16_000, ageMinutesAtDiscovery: 2.0 }),
    buildReplaySample({ mint: 'M2', ticker: 'TWO', liquidityUsd: 18_000, ageMinutesAtDiscovery: 3.0 }),
  ];
  const state = runSelfLearningCycle({
    activeConfig: DEFAULT_TRADER_CONFIG,
    trades: [],
    replaySamples: samples,
    trainingCyclesPrev: 0,
    autoEvolveEnabled: false,
  });
  assert.equal(state.trainingCycles, 1);
  assert.equal(state.totalReplayTokens, 2);
  assert.ok(state.candidates.length >= 7);
  assert.equal(state.isViableForMainnet, false);
  assert.ok(state.dailyReport.markdownReport.includes('Rapport Session TrenchDesk'));
});

test('evaluateDeadPoolRugExit triggers when liquidity drains below $400 or quotes vanish for 4 cycles', () => {
  const now = Date.now();
  const pos: ActivePosition = {
    mint: 'DeadMint',
    ticker: 'DEAD',
    name: 'Dead Pool',
    entryPriceUsd: 0.0001,
    currentPriceUsd: 0.0001,
    entryMcUsd: 25000,
    currentMcUsd: 25000,
    investedSol: 0.1,
    remainingSol: 0.1,
    pnlPct: 0,
    tp1Hit: false,
    botStopLossPct: -25,
    score: 70,
    kols: [],
    openedAt: now - 5 * 60_000,
    exitPlan: 'TP1',
    stalePriceMisses: 4,
  };
  const rugByLiq = evaluateDeadPoolRugExit(pos, { priceUsd: 0.00005, liquidityUsd: 180 }, now);
  assert.equal(rugByLiq.triggered, true);
  assert.ok(rugByLiq.reason.includes('RUG_DEAD_POOL'));

  const rugByMiss = evaluateDeadPoolRugExit(pos, undefined, now);
  assert.equal(rugByMiss.triggered, true);
});

test('evaluateRiskGuard blocks wash-painted low Liquidity/MC ratio below 8%', () => {
  const decision = evaluateRiskGuard(
    {
      mint: 'WashMint1111',
      ticker: 'WASH',
      name: 'Wash Painted',
      launchpad: 'pump.fun',
      ageMinutes: 2.0,
      priceUsd: 0.0001,
      marketCapUsd: 120_000,
      liquidityUsd: 4_500, // 3.75% of MC -> wash trap!
      volume5mUsd: 10_000,
      buys5m: 20,
      sells5m: 10,
      top10HoldersPct: 14,
      bundledWallets: 0,
      mintAuthorityActive: false,
      freezeAuthorityActive: false,
      narrativeScore: 28,
      kolSignals: [],
      agentScore: 76,
      discoveredAt: Date.now(),
      rugChecked: true,
    },
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(decision.approved, false);
  assert.ok(decision.reasons.some((r) => r.includes('Ratio Liq/MC')));
});

test('generateChallengerStrategies mutates continuous parameters across training cycles', () => {
  const gen0 = generateChallengerStrategies(DEFAULT_TRADER_CONFIG, 0).find((c) => c.id === 'mutant_gen');
  const gen1 = generateChallengerStrategies(DEFAULT_TRADER_CONFIG, 1).find((c) => c.id === 'mutant_gen');
  assert.ok(gen0 && gen1);
  assert.notEqual(gen0.name, gen1.name);
  assert.notEqual(gen0.params.minLiquidityUsd, gen1.params.minLiquidityUsd);
});

test('buildDailyDebriefReport summarizes wins, losses, vetos, and markdown report', () => {
  const trades: TradeRecord[] = [
    {
      id: 'b1',
      timestamp: '2026-12-01T10:00:00Z',
      action: 'BUY',
      mint: 'M1',
      ticker: 'WIN1',
      priceUsd: 0.0001,
      mcUsd: 20000,
      amountSol: 0.1,
      pnlSol: 0,
      pnlPct: 0,
      feesSol: 0.003,
      reason: 'BUY',
      kols: [],
    },
    {
      id: 's1',
      timestamp: '2026-12-01T10:05:00Z',
      action: 'SELL',
      mint: 'M1',
      ticker: 'WIN1',
      priceUsd: 0.0002,
      mcUsd: 42000,
      amountSol: 0.1,
      pnlSol: 0.08,
      pnlPct: 80,
      feesSol: 0.003,
      reason: 'TP1_PARTIAL',
      kols: [],
    },
  ];
  const report = buildDailyDebriefReport({
    trades,
    rejected: [
      { reason: 'Hors fenêtre Full New Trench (1.8m · $3.1k MC).' },
      { reason: 'Hors fenêtre Full New Trench (0.9m · $2.4k MC).' },
      { reason: 'Risque structurel : 0 bundles · Top10 44.9% · Liq $16k.' },
    ],
    replaySamplesCount: 18,
    totalPricePoints: 42,
    trainingCycles: 6,
    bracketInsights: [],
    bestStrategy: null,
    evolutionLog: [],
    readinessVerdict: 'NON VIABLE EN RÉEL',
  });
  assert.equal(report.closedTradesCount, 1);
  assert.equal(report.winsCount, 1);
  assert.equal(report.topVetoReasons[0]?.reason, 'Hors fenêtre Trench (<10m / MC / Flux)');
  assert.equal(report.topVetoReasons[0]?.count, 2);
  assert.equal(report.topVetoReasons[1]?.reason, 'Top10 Holders > 25%');
  assert.ok(report.markdownReport.includes('WIN1'));
});

test('updateReplaySamples freezes discovery features (no lookahead) and rejects corrupted price jumps', () => {
  const t0 = 1_700_000_000_000;
  const initial = updateReplaySamples(
    [],
    [
      {
        mint: 'FreezeMint111',
        ticker: 'FRZ',
        name: 'Freeze Token',
        launchpad: 'pump.fun',
        ageMinutes: 2.0,
        priceUsd: 0.00002,
        marketCapUsd: 20_000,
        liquidityUsd: 12_000,
        volume5mUsd: 15_000,
        buys5m: 40,
        sells5m: 15,
        top10HoldersPct: 16,
        bundledWallets: 0,
        mintAuthorityActive: false,
        freezeAuthorityActive: false,
        narrativeScore: 28,
        kolSignals: [],
        agentScore: 78,
        discoveredAt: t0,
        rugChecked: true,
      },
    ],
    t0
  );
  assert.equal(initial.length, 1);

  // Subsequent corrupted tick (30x price while MC drops) AND mutated future liquidity/score
  const afterCorrupt = updateReplaySamples(
    initial,
    [
      {
        mint: 'FreezeMint111',
        ticker: 'FRZ',
        name: 'Freeze Token',
        launchpad: 'pump.fun',
        ageMinutes: 4.0,
        priceUsd: 0.0006,
        marketCapUsd: 19_000,
        liquidityUsd: 99_000,
        volume5mUsd: 90_000,
        buys5m: 200,
        sells5m: 20,
        top10HoldersPct: 5,
        bundledWallets: 0,
        mintAuthorityActive: false,
        freezeAuthorityActive: false,
        narrativeScore: 45,
        kolSignals: [{ wallet: 'W', name: 'Cented', solSpent: 2 }],
        agentScore: 99,
        discoveredAt: t0,
        rugChecked: true,
      },
    ],
    t0 + 15_000
  );
  // Corrupted tick must be skipped; entry-time features remain frozen
  assert.equal(afterCorrupt[0].priceSamples.length, 1);
  assert.equal(afterCorrupt[0].liquidityUsd, 12_000);
  assert.equal(afterCorrupt[0].agentScore, 78);
  assert.equal(afterCorrupt[0].kolCount, 0);

  // Valid proportional tick (+2x price & MC) appends price point but still preserves t=0 features
  const afterValid = updateReplaySamples(
    afterCorrupt,
    [
      {
        mint: 'FreezeMint111',
        ticker: 'FRZ',
        name: 'Freeze Token',
        launchpad: 'pump.fun',
        ageMinutes: 5.0,
        priceUsd: 0.00004,
        marketCapUsd: 40_000,
        liquidityUsd: 30_000,
        volume5mUsd: 60_000,
        buys5m: 140,
        sells5m: 35,
        top10HoldersPct: 9,
        bundledWallets: 0,
        mintAuthorityActive: false,
        freezeAuthorityActive: false,
        narrativeScore: 40,
        kolSignals: [{ wallet: 'W', name: 'Cented', solSpent: 2 }],
        agentScore: 95,
        discoveredAt: t0,
        rugChecked: true,
      },
    ],
    t0 + 30_000
  );
  assert.equal(afterValid[0].priceSamples.length, 2);
  assert.equal(afterValid[0].liquidityUsd, 12_000);
  assert.equal(afterValid[0].agentScore, 78);
  assert.equal(afterValid[0].peakMcUsd, 40_000);
});

test('runSelfLearningCycle applies chronological 60/40 Train/OOS split when >= 10 tokens', () => {
  const baseT = 1_700_000_000_000;
  const samples: TokenReplaySample[] = Array.from({ length: 10 }, (_, idx) =>
    buildReplaySample({
      mint: `SplitMint${idx}`,
      ticker: `SPL${idx}`,
      discoveredAt: baseT + idx * 60_000,
      liquidityUsd: 16_000,
      ageMinutesAtDiscovery: 2.0,
    })
  );

  const state = runSelfLearningCycle({
    activeConfig: DEFAULT_TRADER_CONFIG,
    trades: [],
    replaySamples: samples,
    trainingCyclesPrev: 0,
    autoEvolveEnabled: false,
  });

  assert.equal(state.validationMode, 'OOS_SPLIT');
  assert.equal(state.trainTokensCount, 6);
  assert.equal(state.oosTokensCount, 4);
  const baseline = state.candidates.find((c) => c.strategyId === 'baseline');
  assert.ok(baseline);
  assert.equal(baseline.validationMode, 'OOS_SPLIT');
  assert.equal(baseline.trainTradesCount, 6);
  assert.equal(baseline.oosTradesCount, 4);
  assert.equal(baseline.tradesCount, 4); // OOS tradesCount exposed directly on report
});

test('computeMainnetReadiness deducts totalBuyFeesSol from expectancy criterion', () => {
  const trades: TradeRecord[] = Array.from({ length: 30 }, (_, idx) => ({
    id: `sell-${idx}`,
    timestamp: '2026-12-01T10:00:00Z',
    action: 'SELL',
    mint: `Mint${idx}`,
    ticker: `TK${idx}`,
    priceUsd: 0.00003,
    mcUsd: 30_000,
    amountSol: 0.1,
    pnlSol: 0.002,
    pnlPct: 2,
    feesSol: 0.001,
    reason: 'TP1_PARTIAL',
    kols: [],
  }));
  // Sum of SELL pnlSol is +0.06 SOL, but with 0.08 SOL buy fees, net PnL is -0.02 SOL -> negative expectancy!
  const readiness = computeMainnetReadiness(trades, null, 0.08);
  const expCrit = readiness.readinessCriteria.find((c) => c.id === 'expectancy');
  assert.ok(expCrit);
  assert.equal(expCrit.passed, false);
  assert.equal(readiness.isViableForMainnet, false);
});

test('buildFullSessionExportMarkdown renders complete 24h sections, stage breakdown, positions, and all trades', () => {
  const sessionStartedAt = Date.parse('2026-12-01T00:00:00.000Z');
  const generatedAt = '2026-12-01T12:30:00.000Z';
  const trades: TradeRecord[] = [
    {
      id: 'b1',
      timestamp: '2026-12-01T01:00:00.000Z',
      action: 'BUY',
      mint: 'NewMint111',
      ticker: 'NEW1',
      priceUsd: 0.00001,
      mcUsd: 5000,
      amountSol: 0.12,
      pnlSol: 0,
      pnlPct: 0,
      feesSol: 0.003,
      reason: '[NEW] SQUAD_TIER_B',
      kols: [],
      terminalStage: 'NEW',
    },
    {
      id: 's1',
      timestamp: '2026-12-01T01:04:00.000Z',
      action: 'SELL',
      mint: 'NewMint111',
      ticker: 'NEW1',
      priceUsd: 0.00002,
      mcUsd: 10000,
      amountSol: 0.06,
      pnlSol: 0.055,
      pnlPct: 91.6,
      feesSol: 0.002,
      reason: 'TP1_PARTIAL',
      kols: [],
      terminalStage: 'NEW',
    },
    {
      id: 'b2',
      timestamp: '2026-12-01T03:00:00.000Z',
      action: 'BUY',
      mint: 'MigMint222',
      ticker: 'MIG2',
      priceUsd: 0.00003,
      mcUsd: 15000,
      amountSol: 0.2,
      pnlSol: 0,
      pnlPct: 0,
      feesSol: 0.004,
      reason: '[MIGRATED] SQUAD_TIER_S',
      kols: ['Cented'],
      terminalStage: 'MIGRATED',
    },
  ];
  const positions: ActivePosition[] = [
    {
      mint: 'MigMint222',
      ticker: 'MIG2',
      name: 'Migrated Two',
      entryPriceUsd: 0.00003,
      currentPriceUsd: 0.000036,
      entryMcUsd: 15000,
      currentMcUsd: 18000,
      investedSol: 0.2,
      remainingSol: 0.2,
      pnlPct: 20,
      tp1Hit: false,
      botStopLossPct: -22,
      score: 78,
      kols: ['Cented'],
      openedAt: Date.parse('2026-12-01T03:00:00.000Z'),
      exitPlan: 'TP1 2x -> TP2 $60k MC',
      terminalStage: 'MIGRATED',
    },
  ];
  const learningState = runSelfLearningCycle({
    activeConfig: { ...DEFAULT_TRADER_CONFIG, initialCapitalSol: 5.0 },
    trades,
    replaySamples: [buildReplaySample()],
    trainingCyclesPrev: 0,
    autoEvolveEnabled: true,
    rejected: [{ reason: 'Hors filtres Terminal (New/Soon/Migrated).' }],
    serverStartedAt: sessionStartedAt,
  });

  const md = buildFullSessionExportMarkdown({
    generatedAt,
    sessionStartedAt,
    config: { ...DEFAULT_TRADER_CONFIG, initialCapitalSol: 5.0 },
    metrics: {
      solBalance: 5.052,
      availableSol: 4.852,
      lockedSol: 0.2,
      totalPnlSol: 0.052,
      totalPnlPct: 1.04,
      dailyPnlSol: 0.052,
      dailyDrawdownPct: 1.04,
      winratePct: 100,
      profitFactor: 99,
      maxDrawdownPct: 0.1,
      activePositionsCount: 1,
      closedTradesCount: 1,
      dailyKillSwitchTriggered: false,
    },
    positions,
    trades,
    squadCycles: [],
    rejectedTokens: [
      {
        timestamp: generatedAt,
        mint: 'Rej111',
        ticker: 'REJ',
        score: 45,
        mcUsd: 3000,
        reason: 'Hors filtres Terminal (New/Soon/Migrated).',
      },
    ],
    equityHistory: [
      { time: '2026-12-01T00:00:00.000Z', balanceSol: 5.0, pnlPct: 0 },
      { time: generatedAt, balanceSol: 5.092, pnlPct: 1.84 },
    ],
    learningState,
    liveStatus: {
      geckoTerminalOk: true,
      dexScreenerOk: true,
      rugCheckOk: true,
      pumpPortalConnected: true,
      heliusConfigured: false,
      realTokensCount: 18,
      realTradesCount: 42,
    },
    squadAutopilot: true,
  });

  assert.ok(md.includes('12h 30m'));
  assert.ok(md.includes('5.0000 SOL'));
  assert.ok(md.includes('+0.0400 SOL')); // unrealized 20% of 0.2 SOL
  assert.ok(md.includes('| NEW | 1 | 1 | 1 | 0 | 100.0% | +0.0520 | 0.0050 |'));
  assert.ok(md.includes('| MIGRATED | 1 | 0 |'));
  assert.ok(md.includes('$MIG2'));
  assert.ok(md.includes('`NewMint111`'));
  assert.ok(md.includes('## 10. Évolutions Auto-IA & Recommandations'));
});

test('computeMainnetReadiness and buildDailyDebriefReport compute drawdown relative to custom initialCapitalSol', () => {
  const trades: TradeRecord[] = Array.from({ length: 10 }, (_, idx) => ({
    id: `loss-${idx}`,
    timestamp: `2026-12-01T10:0${idx}:00Z`,
    action: 'SELL',
    mint: `Mint${idx}`,
    ticker: `L${idx}`,
    priceUsd: 0.00001,
    mcUsd: 10_000,
    amountSol: 0.2,
    pnlSol: -0.05, // -0.50 SOL total = -25% on 2 SOL, -10% on 5 SOL
    pnlPct: -25,
    feesSol: 0.001,
    reason: 'BOT_STOP_LOSS',
    kols: [],
  }));

  const r5 = computeMainnetReadiness(trades, null, 0, 5.0);
  const ddCrit5 = r5.readinessCriteria.find((c) => c.id === 'drawdown');
  assert.ok(ddCrit5);
  assert.equal(ddCrit5.actual, '-10.0%');
  assert.equal(ddCrit5.passed, true);

  const report5 = buildDailyDebriefReport({
    trades,
    replaySamplesCount: 10,
    totalPricePoints: 20,
    trainingCycles: 1,
    initialCapitalSol: 5.0,
    bracketInsights: [],
    bestStrategy: null,
    evolutionLog: [],
    readinessVerdict: r5.readinessVerdict,
  });
  assert.equal(report5.maxDrawdownPct, 10);
});

test('generateChallengerStrategies keeps strictOnly bonding-curve entries viable and replay skips unlocked-LP & skewed Meteora traps', () => {
  const strictChallengers = generateChallengerStrategies(DEFAULT_TRADER_CONFIG, 2);
  const sniper = strictChallengers.find((c) => c.id === 'sniper_fresh');
  const fastDerisk = strictChallengers.find((c) => c.id === 'fast_derisk');
  const mutant = strictChallengers.find((c) => c.id === 'mutant_gen');
  assert.ok(sniper && fastDerisk && mutant);
  assert.ok(sniper.params.minLiquidityUsd <= 4000);
  assert.ok(fastDerisk.params.minLiquidityUsd <= 4000);
  assert.ok(mutant.params.minLiquidityUsd <= 4000);

  const t0 = 1_700_000_000_000;
  const baseline = strictChallengers.find((c) => c.id === 'baseline')!;

  const unlockedPumpSwap = buildReplaySample({
    mint: 'UnlockedPumpSwap11111111111111111111111pump',
    ticker: 'UNLOCK',
    dexId: 'pumpswap',
    isMigrated: true,
    ageMinutesAtDiscovery: 90,
    initialMcUsd: 20_000,
    liquidityUsd: 12_000,
    lpUnlocked: true,
    lpLockedPct: 0,
  });
  const meteoraTrap = buildReplaySample({
    mint: '3TVW44V8N2kP9xM1aBcDeFgHiJkLmNoPqRsTuVwXyZ11',
    ticker: 'METTRAP',
    launchpad: 'other',
    dexId: 'meteora',
    isMigrated: true,
    ageMinutesAtDiscovery: 120,
    initialMcUsd: 18_900,
    liquidityUsd: 33_000,
  });
  const cleanNew = buildReplaySample({
    mint: 'CleanNewReplay1111111111111111111111111pump',
    ticker: 'NEWOK',
    launchpad: 'pump.fun',
    dexId: 'pumpfun',
    isMigrated: false,
    ageMinutesAtDiscovery: 0.7,
    initialMcUsd: 5_000,
    liquidityUsd: 2_000,
    volume5mUsd: 2_800,
    buys5m: 25,
    sells5m: 8,
    priceSamples: [
      { t: t0, priceUsd: 0.000005, mcUsd: 5_000 },
      { t: t0 + 60_000, priceUsd: 0.000011, mcUsd: 11_000 },
    ],
  });

  // Low balance 1.0 SOL: Tier B 4% = 0.04 SOL (>= 0.025 SOL floor) should still execute NEW trade
  const report = simulateStrategyOnReplaySamples(
    baseline,
    [unlockedPumpSwap, meteoraTrap, cleanNew],
    1.0,
    DEFAULT_TRADER_CONFIG.terminalFilters
  );
  assert.equal(report.tradesCount, 1);
  assert.deepEqual(report.sampleTickers, ['NEWOK']);
});

test('Point 3 : updateReplaySamples capture kolArrivals, reconstructKolSignalsAt filtre sans fuite, et simulateStrategyOnReplaySamples gère 4 slots simultanés + drawdown corrélé', () => {
  const t0 = 1_700_000_000_000;
  const s1 = updateReplaySamples(
    [],
    [
      {
        mint: 'KolTrack11111111111111111111111111111111pump',
        ticker: 'KTRK',
        name: 'KOL Track',
        launchpad: 'pump.fun',
        ageMinutes: 2.0,
        priceUsd: 0.00002,
        marketCapUsd: 20_000,
        liquidityUsd: 16_000,
        volume5mUsd: 18_000,
        buys5m: 60,
        sells5m: 20,
        top10HoldersPct: 14,
        bundledWallets: 0,
        mintAuthorityActive: false,
        freezeAuthorityActive: false,
        narrativeScore: 30,
        kolSignals: [{ wallet: 'KolWalletA', name: 'A', solSpent: 1 }],
        agentScore: 82,
        discoveredAt: t0,
        rugChecked: true,
      },
    ],
    t0
  );
  assert.equal(s1[0].kolArrivals?.length, 1);
  assert.deepEqual(s1[0].kolArrivals?.[0], { at: t0, wallet: 'KolWalletA' });

  const s2 = updateReplaySamples(
    s1,
    [
      {
        mint: 'KolTrack11111111111111111111111111111111pump',
        ticker: 'KTRK',
        name: 'KOL Track',
        launchpad: 'pump.fun',
        ageMinutes: 3.0,
        priceUsd: 0.00003,
        marketCapUsd: 30_000,
        liquidityUsd: 18_000,
        volume5mUsd: 25_000,
        buys5m: 80,
        sells5m: 25,
        top10HoldersPct: 14,
        bundledWallets: 0,
        mintAuthorityActive: false,
        freezeAuthorityActive: false,
        narrativeScore: 30,
        kolSignals: [
          { wallet: 'KolWalletA', name: 'A', solSpent: 1 },
          { wallet: 'KolWalletB', name: 'B', solSpent: 1.5 },
        ],
        agentScore: 85,
        discoveredAt: t0,
        rugChecked: true,
      },
    ],
    t0 + 25_000
  );
  assert.equal(s2[0].kolArrivals?.length, 2);
  assert.equal(reconstructKolSignalsAt(s2[0], t0).length, 1);
  assert.equal(reconstructKolSignalsAt(s2[0], t0 + 25_000).length, 2);

  // Token sans activité buys5m (< 4) mais avec 1 KOL arrivé trop tard (t0 + 30s) ne doit PAS entrer à t0
  const lateKolOnly = buildReplaySample({
    mint: 'LateKol111111111111111111111111111111111pump',
    ticker: 'LATEK',
    buys5m: 2,
    sells5m: 0,
    kolCount: 1,
    kolArrivals: [{ at: t0 + 30_000, wallet: 'LateWallet' }],
    priceSamples: [
      { t: t0, priceUsd: 0.00002, mcUsd: 20_000 },
      { t: t0 + 60_000, priceUsd: 0.00005, mcUsd: 50_000 },
    ],
  });
  const baseCand = generateChallengerStrategies(DEFAULT_TRADER_CONFIG, 0)[0];
  const lateRes = simulateStrategyOnReplaySamples(baseCand, [lateKolOnly], 2.0, {
    ...DEFAULT_TRADER_CONFIG.terminalFilters!,
    strictOnly: false,
  });
  assert.equal(lateRes.tradesCount, 0);

  // 5 tokens simultanés à t0 avec un creux simultané : max 4 positions ouvertes + drawdown corrélé > drawdown unitaire
  const concurrentSamples: TokenReplaySample[] = Array.from({ length: 5 }, (_, idx) =>
    buildReplaySample({
      mint: `ConcMint${idx}1111111111111111111111111111pump`,
      ticker: `C${idx}`,
      discoveredAt: t0 + idx, // tous ouverts simultanément à t0
      liquidityUsd: 25_000,
      hasOfficialX: true,
      kolCount: 2,
      kolArrivals: [
        { at: t0, wallet: `W${idx}a` },
        { at: t0, wallet: `W${idx}b` },
      ],
      priceSamples: [
        { t: t0, priceUsd: 0.00002, mcUsd: 20_000 },
        { t: t0 + 20_000, priceUsd: 0.000016, mcUsd: 16_000 }, // -20% simultané (avant SL)
        { t: t0 + 90_000, priceUsd: 0.000066, mcUsd: 66_000 }, // puis TP2 gagnant
      ],
    })
  );

  const singleReport = simulateStrategyOnReplaySamples(
    baseCand,
    [concurrentSamples[0]],
    2.0,
    DEFAULT_TRADER_CONFIG.terminalFilters
  );
  const multiReport = simulateStrategyOnReplaySamples(
    baseCand,
    concurrentSamples,
    2.0,
    DEFAULT_TRADER_CONFIG.terminalFilters
  );

  assert.equal(multiReport.tradesCount, 4); // plafonné à 4 positions simultanées
  assert.ok(
    multiReport.correlatedMaxDrawdownPct > singleReport.correlatedMaxDrawdownPct * 2.5,
    `Expected correlatedMaxDrawdownPct (${multiReport.correlatedMaxDrawdownPct}%) to amplify concurrent drawdown vs single (${singleReport.correlatedMaxDrawdownPct}%)`
  );
  assert.equal(multiReport.maxDrawdownPct, multiReport.correlatedMaxDrawdownPct);
});

test('Lab Auto-IA : pénalise 0T à -999, préserve les tokens $1.5k+ du replay devant les spam $0, et aligne le drawdown chronologique', () => {
  const t0 = 1_700_000_000_000;
  // 1. Stratégie 0 trade reçoit scoreComposite = -999 et ne peut pas battre un challenger actif
  const activeCandidate = generateChallengerStrategies(DEFAULT_TRADER_CONFIG, 0)[0];
  const zeroTradesReport = simulateStrategyOnReplaySamples(activeCandidate, [], 2.0);
  assert.equal(zeroTradesReport.tradesCount, 0);
  assert.equal(zeroTradesReport.scoreComposite, -999);

  // 2. updateReplaySamples garde les tokens audités $1.5k+ quand la fenêtre > 240 reçoit du spam $0
  const goodToken: import('../src/lib/engines/tradingEngine').TrenchToken = {
    mint: 'AuditedGood1111111111111111111111111111pump',
    ticker: 'GOOD',
    name: 'Good Audited',
    launchpad: 'pump.fun',
    ageMinutes: 2,
    priceUsd: 0.00002,
    marketCapUsd: 22_000,
    liquidityUsd: 14_000,
    volume5mUsd: 16_000,
    buys5m: 60,
    sells5m: 20,
    top10HoldersPct: 14,
    bundledWallets: 0,
    mintAuthorityActive: false,
    freezeAuthorityActive: false,
    narrativeScore: 30,
    kolSignals: [],
    agentScore: 80,
    discoveredAt: t0,
    rugChecked: true,
  };
  let samples = updateReplaySamples([], [goodToken], t0);
  const spamBatch: Array<import('../src/lib/engines/tradingEngine').TrenchToken> = Array.from({ length: 260 }, (_, idx) => ({
    ...goodToken,
    mint: `SpamZero${idx}1111111111111111111111111111pump`,
    ticker: `SPAM${idx}`,
    liquidityUsd: 0,
    marketCapUsd: 4_000,
    rugChecked: false,
    discoveredAt: t0 + 1000 + idx,
  }));
  samples = updateReplaySamples(samples, spamBatch, t0 + 5_000);
  assert.ok(samples.some((s) => s.mint === goodToken.mint), 'Audited $14k liq token should survive spam eviction');

  // 3. computeMainnetReadiness calcule le maxDrawdown chronologiquement comme computePortfolioMetrics
  const chronologicalTrades: TradeRecord[] = [
    {
      id: 'b1',
      timestamp: new Date(t0 + 10_000).toISOString(),
      mint: 'M1',
      ticker: 'M1',
      action: 'BUY',
      amountSol: 0.2,
      feesSol: 0,
      kols: [],
      priceUsd: 0.00002,
      mcUsd: 20_000,
      pnlSol: 0,
      pnlPct: 0,
      reason: 'Entry',
    },
    {
      id: 's1',
      timestamp: new Date(t0 + 20_000).toISOString(),
      mint: 'M1',
      ticker: 'M1',
      action: 'SELL',
      amountSol: 0.1,
      feesSol: 0,
      kols: [],
      priceUsd: 0.00001,
      mcUsd: 10_000,
      pnlSol: -0.1,
      pnlPct: -50,
      reason: 'SL',
    },
    ...[2, 3, 4, 5].map((i) => ({
      id: `s${i}`,
      timestamp: new Date(t0 + (20 + i * 10) * 1000).toISOString(),
      mint: `M${i}`,
      ticker: `M${i}`,
      action: 'SELL' as const,
      amountSol: 0.3,
      feesSol: 0,
      kols: [],
      priceUsd: 0.00004,
      mcUsd: 40_000,
      pnlSol: 0.1,
      pnlPct: 50,
      reason: 'TP1',
    })),
  ];
  const reversedSellsNewestFirst = chronologicalTrades
    .filter((t) => t.action === 'SELL')
    .reverse();
  const todayPrefix = new Date(t0).toISOString().slice(0, 10);
  const portfolioMetrics = computePortfolioMetrics(
    chronologicalTrades,
    [],
    DEFAULT_TRADER_CONFIG,
    todayPrefix
  );
  const readiness = computeMainnetReadiness(
    reversedSellsNewestFirst,
    null,
    0,
    DEFAULT_TRADER_CONFIG.initialCapitalSol,
    chronologicalTrades
  );
  const ddCriterion = readiness.readinessCriteria.find((c) => c.id === 'drawdown');
  assert.ok(ddCriterion);
  // Avec chronologie correcte (-0.1 sur 2.0 => 5.0%), aligné avec computePortfolioMetrics
  assert.equal(portfolioMetrics.maxDrawdownPct, 5);
  assert.equal(ddCriterion.actual, '-5.0%');
});

test('updateReplaySamples promotes unaudited samples on RugCheck arrival and replay handles PumpSwap 0% false lock trap', () => {
  const t0 = 1_700_000_000_000;
  const unaudited = updateReplaySamples(
    [],
    [
      {
        mint: 'PromotePumpSwap11111111111111111111111pump',
        ticker: 'PROMO',
        name: 'Promo',
        launchpad: 'pump.fun',
        dexId: 'pumpswap',
        isMigrated: true,
        ageMinutes: 25,
        priceUsd: 0.000025,
        marketCapUsd: 25_000,
        liquidityUsd: 14_000,
        volume5mUsd: 15_000,
        volume1hUsd: 45_000,
        totalFeesSol: 5,
        buys5m: 40,
        sells5m: 15,
        top10HoldersPct: 100,
        bundledWallets: 0,
        mintAuthorityActive: true,
        freezeAuthorityActive: true,
        narrativeScore: 28,
        kolSignals: [],
        agentScore: 72,
        discoveredAt: t0,
        rugChecked: false,
      },
    ],
    t0
  );
  assert.equal(unaudited[0].rugChecked, false);

  const promoted = updateReplaySamples(
    unaudited,
    [
      {
        mint: 'PromotePumpSwap11111111111111111111111pump',
        ticker: 'PROMO',
        name: 'Promo',
        launchpad: 'pump.fun',
        dexId: 'pumpswap',
        isMigrated: true,
        ageMinutes: 25.5,
        priceUsd: 0.00003,
        marketCapUsd: 30_000,
        liquidityUsd: 15_000,
        volume5mUsd: 18_000,
        volume1hUsd: 50_000,
        totalFeesSol: 6,
        buys5m: 45,
        sells5m: 15,
        top10HoldersPct: 15,
        bundledWallets: 0,
        mintAuthorityActive: false,
        freezeAuthorityActive: false,
        lpLockedPct: 0,
        lpUnlocked: false,
        narrativeScore: 30,
        kolSignals: [],
        agentScore: 76,
        discoveredAt: t0,
        rugChecked: true,
      },
    ],
    t0 + 20_000
  );
  assert.equal(promoted[0].rugChecked, true);
  assert.equal(promoted[0].discoveredAt, t0 + 20_000);
  assert.equal(promoted[0].initialPriceUsd, 0.00003);
  assert.equal(promoted[0].priceSamples.length, 1);

  const withSecondPt = updateReplaySamples(
    promoted,
    [
      {
        mint: 'PromotePumpSwap11111111111111111111111pump',
        ticker: 'PROMO',
        name: 'Promo',
        launchpad: 'pump.fun',
        dexId: 'pumpswap',
        isMigrated: true,
        ageMinutes: 26,
        priceUsd: 0.000065,
        marketCapUsd: 65_000,
        liquidityUsd: 24_000,
        volume5mUsd: 30_000,
        volume1hUsd: 65_000,
        totalFeesSol: 8,
        buys5m: 70,
        sells5m: 20,
        top10HoldersPct: 15,
        bundledWallets: 0,
        mintAuthorityActive: false,
        freezeAuthorityActive: false,
        lpLockedPct: 0,
        lpUnlocked: false,
        narrativeScore: 30,
        kolSignals: [],
        agentScore: 76,
        discoveredAt: t0,
        rugChecked: true,
      },
    ],
    t0 + 40_000
  );
  const sim = simulateStrategyOnReplaySamples(
    {
      id: 'baseline',
      name: 'Active',
      description: 'Test',
      source: 'baseline',
      params: extractStrategyParams(DEFAULT_TRADER_CONFIG),
    },
    withSecondPt
  );
  assert.equal(sim.tradesCount, 1);
  assert.ok(sim.netPnlSol > 0);
});

test('computeMainnetReadiness counts distinct closed mints rather than TP1+TP2 splits on identical tokens', () => {
  const repeatedTrades: TradeRecord[] = Array.from({ length: 30 }, (_, idx) => ({
    id: `split-${idx}`,
    timestamp: '2026-12-01T10:00:00Z',
    action: 'SELL',
    mint: `Mint_${idx % 10}`, // 30 sells across only 10 distinct markets
    ticker: `TK${idx % 10}`,
    priceUsd: 0.00004,
    mcUsd: 40_000,
    amountSol: 0.1,
    pnlSol: 0.05,
    pnlPct: 50,
    feesSol: 0.002,
    reason: idx % 2 === 0 ? 'TP1_PARTIAL' : 'TP2_RUNNER',
    kols: [],
  }));
  const readiness = computeMainnetReadiness(repeatedTrades, null, 0.02);
  assert.equal(readiness.isViableForMainnet, false);
  assert.match(readiness.readinessVerdict, /10\/30 marchés paper/);
  const sampleCrit = readiness.readinessCriteria.find((c) => c.id === 'sample_size');
  assert.ok(sampleCrit);
  assert.equal(sampleCrit.passed, false);
  assert.match(sampleCrit.actual, /10 \/ 30 marchés \(30 sorties\)/);
});







