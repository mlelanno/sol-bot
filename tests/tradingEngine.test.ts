import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TERMINAL_FILTERS,
  DEFAULT_TRADER_CONFIG,
  analyzeCopytradeWallet,
  classifyTerminalToken,
  computeBotDynamicStopLoss,
  computeCapitalHierarchy,
  computePortfolioMetrics,
  evaluatePositionExits,
  evaluateRiskGuard,
  evaluateFiveAgentSquad,
  hasRecentTickerTrade,
  isPumpEcosystemPool,
  normalizeTickerKey,
  parseTrackedWalletsImport,
  validateBuyEntryPriceFreshness,
  validatePositionPriceTick,
  type ActivePosition,
  type TradeRecord,
  type TrenchToken,
} from '../src/lib/engines/tradingEngine';
import {
  SOL_MINT,
  analyzeRugCheckHolders,
  mapDexAndGeckoToTrenchToken,
  parseGeckoSwapTrade,
} from '../src/lib/feeds/liveSolanaFeed';

const sampleToken: TrenchToken = {
  mint: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
  ticker: 'CATWIF',
  name: 'Cat Wif Hat',
  launchpad: 'pump.fun',
  ageMinutes: 3.5,
  priceUsd: 0.000024,
  marketCapUsd: 24000,
  liquidityUsd: 16500,
  volume5mUsd: 42000,
  buys5m: 185,
  sells5m: 62,
  top10HoldersPct: 14.2,
  bundledWallets: 0,
  mintAuthorityActive: false,
  freezeAuthorityActive: false,
  narrativeScore: 34,
  kolSignals: [
    { wallet: 'W1', name: 'Keanu', solSpent: 1.8, fromJ7Tracker: true },
    { wallet: 'W2', name: 'Cupsey', solSpent: 1.2 },
  ],
  agentScore: 84,
  discoveredAt: Date.now() - 210_000,
  rugChecked: true,
};

test('RiskGuard approves valid <10m Pump.fun trench and caps position at 10%', () => {
  const decision = evaluateRiskGuard(
    sampleToken,
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(decision.approved, true);
  assert.equal(decision.allocatedSol, 0.2); // 10% of 2.0 SOL
  assert.ok(decision.botStopLossPct <= -15 && decision.botStopLossPct >= -40);
});

test('RiskGuard enforces -30% daily kill switch and >45m Soon age cutoff', () => {
  const killed = evaluateRiskGuard(
    sampleToken,
    DEFAULT_TRADER_CONFIG,
    { solBalance: 1.4, availableSol: 1.4, dailyDrawdownPct: -31.5 },
    false
  );
  assert.equal(killed.approved, false);
  assert.ok(killed.reasons.some((r) => r.includes('Daily Kill Switch')));

  const staleToken: TrenchToken = { ...sampleToken, ageMinutes: 46.5 };
  const staleDecision = evaluateRiskGuard(
    staleToken,
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(staleDecision.approved, false);
  assert.ok(staleDecision.reasons.some((r) => r.includes('Hors filtres Terminal') || r.includes('45m max')));

  const legacyDecision = evaluateRiskGuard(
    staleToken,
    {
      ...DEFAULT_TRADER_CONFIG,
      terminalFilters: { ...DEFAULT_TERMINAL_FILTERS, strictOnly: false },
    },
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(legacyDecision.approved, false);
  assert.ok(legacyDecision.reasons.some((r) => r.includes('too old')));
});

test('Tiered exit logic hits TP1 at 2x without trailing stop and TP2 at 60k+ MC', () => {
  const now = Date.now();
  const pos: ActivePosition = {
    mint: sampleToken.mint,
    ticker: 'CATWIF',
    name: 'Cat Wif Hat',
    entryPriceUsd: 0.00002,
    currentPriceUsd: 0.000042,
    entryMcUsd: 20000,
    currentMcUsd: 42000,
    investedSol: 0.2,
    remainingSol: 0.2,
    pnlPct: 110,
    tp1Hit: false,
    botStopLossPct: computeBotDynamicStopLoss(sampleToken, DEFAULT_TRADER_CONFIG),
    score: 84,
    kols: ['Keanu', 'Cupsey'],
    openedAt: now - 120_000,
    exitPlan: 'TP1 2.0x (50%) -> TP2 $60k MC',
  };

  const tp1 = evaluatePositionExits(pos, 0.000042, 42000, now, DEFAULT_TRADER_CONFIG);
  assert.equal(tp1.type, 'TP1_PARTIAL');
  assert.equal(tp1.sellFraction, 0.5);

  const tp2 = evaluatePositionExits(
    { ...pos, tp1Hit: true, remainingSol: 0.1 },
    0.000062,
    62000,
    now,
    DEFAULT_TRADER_CONFIG
  );
  assert.equal(tp2.type, 'TP2_RUNNER');
  assert.equal(tp2.sellFraction, 1.0);
});

test('Time-stop cuts stagnant ultra-early position after 8 minutes', () => {
  const now = Date.now();
  const pos: ActivePosition = {
    mint: sampleToken.mint,
    ticker: 'DEAD',
    name: 'Dead Coin',
    entryPriceUsd: 0.00002,
    currentPriceUsd: 0.000021,
    entryMcUsd: 20000,
    currentMcUsd: 21000,
    investedSol: 0.2,
    remainingSol: 0.2,
    pnlPct: 5,
    tp1Hit: false,
    botStopLossPct: -25,
    score: 65,
    kols: ['Keanu'],
    openedAt: now - 9 * 60_000,
    exitPlan: 'TP1 2.0x -> TP2 $60k MC',
  };

  const action = evaluatePositionExits(pos, 0.000021, 21000, now, DEFAULT_TRADER_CONFIG);
  assert.equal(action.type, 'TIME_STOP');
});

test('Copytrade analyzer flags sub-45s farmers and promotes consistent holders', () => {
  const farmer = analyzeCopytradeWallet('FarmerAddr111', 'QuickDumper', [
    { mint: 'M1', ticker: 'A', buySol: 1.5, sellSol: 2.1, holdSeconds: 18, isRug: false, timestamp: '2026-11-30T10:00:00Z' },
    { mint: 'M2', ticker: 'B', buySol: 2.0, sellSol: 2.4, holdSeconds: 25, isRug: false, timestamp: '2026-11-30T10:05:00Z' },
  ]);
  assert.equal(farmer.verdict, 'FARMER');

  const tier1 = analyzeCopytradeWallet('GoodAddr222', 'SmartTrencher', [
    { mint: 'M3', ticker: 'C', buySol: 1.0, sellSol: 2.6, holdSeconds: 190, isRug: false, timestamp: '2026-11-30T10:00:00Z' },
    { mint: 'M4', ticker: 'D', buySol: 1.0, sellSol: 1.9, holdSeconds: 240, isRug: false, timestamp: '2026-11-30T10:20:00Z' },
    { mint: 'M5', ticker: 'E', buySol: 1.0, sellSol: 0.6, holdSeconds: 130, isRug: false, timestamp: '2026-11-30T10:40:00Z' },
  ]);
  assert.equal(tier1.verdict, 'TIER_1_COPIABLE');
  assert.ok(tier1.copyabilityScore >= 70);
});

test('Portfolio metrics calculate daily drawdown and trigger -30% kill switch', () => {
  const trades: TradeRecord[] = [
    {
      id: 't1',
      timestamp: '2026-11-30T09:00:00Z',
      action: 'SELL',
      mint: 'M1',
      ticker: 'RUG1',
      priceUsd: 0.00001,
      mcUsd: 10000,
      amountSol: 0.2,
      pnlSol: -0.62,
      pnlPct: -80,
      feesSol: 0.002,
      reason: 'BOT_STOP_LOSS',
      kols: [],
    },
  ];
  const metrics = computePortfolioMetrics(trades, [], DEFAULT_TRADER_CONFIG, '2026-11-30');
  assert.equal(metrics.dailyKillSwitchTriggered, true);
  assert.ok(metrics.dailyDrawdownPct <= -30);
});

test('Portfolio metrics do not double-subtract exit jitoTip fees on round-trip BUY -> TP1 -> TP2', () => {
  const roundTripTrades: TradeRecord[] = [
    {
      id: 'b1',
      timestamp: '2026-11-30T10:00:00Z',
      action: 'BUY',
      mint: 'M_ROUND',
      ticker: 'ROUND',
      priceUsd: 0.00001,
      mcUsd: 10000,
      amountSol: 0.2,
      pnlSol: 0,
      pnlPct: 0,
      feesSol: 0.0015,
      reason: 'SQUAD_BUY',
      kols: [],
    },
    {
      id: 's1',
      timestamp: '2026-11-30T10:02:00Z',
      action: 'SELL',
      mint: 'M_ROUND',
      ticker: 'ROUND',
      priceUsd: 0.00002,
      mcUsd: 20000,
      amountSol: 0.1,
      pnlSol: 0.0985, // gross +0.10 SOL profit minus 0.0015 jitoTip already deducted in server.ts
      pnlPct: 100,
      feesSol: 0.0015,
      reason: 'TP1_PARTIAL',
      kols: [],
    },
    {
      id: 's2',
      timestamp: '2026-11-30T10:04:00Z',
      action: 'SELL',
      mint: 'M_ROUND',
      ticker: 'ROUND',
      priceUsd: 0.00003,
      mcUsd: 30000,
      amountSol: 0.1,
      pnlSol: 0.1975, // gross +0.20 SOL profit minus 0.0025 jitoTip already deducted
      pnlPct: 200,
      feesSol: 0.0025,
      reason: 'TP2_RUNNER',
      kols: [],
    },
  ];
  const m = computePortfolioMetrics(roundTripTrades, [], DEFAULT_TRADER_CONFIG, '2026-11-30');
  // Expected: 2.0000 + 0.0985 + 0.1975 - 0.0015 (BUY fee only) = 2.2945
  assert.equal(m.solBalance, 2.2945);
  assert.equal(m.availableSol, 2.2945);
  assert.equal(m.totalPnlSol, 0.2945);
});

test('parseTrackedWalletsImport parses JSON exports and CSV/TXT wallet lists', () => {
  const jsonInput = JSON.stringify([
    { trackedWalletAddress: '2fg5QD1eD7rzNNCsvnhmXFm5hqNgwTTG8p7kQ6f3rx6f', name: 'Centit' },
    { address: '6tRZkbqwy99hWuExk8TnKYpUHHcQ6jb4FjnNwjh4RkHY', name: 'Mega' },
    { address: 'bad-address', name: 'Invalid' },
  ]);
  const resJson = parseTrackedWalletsImport(jsonInput);
  assert.equal(resJson.imported.length, 2);
  assert.equal(resJson.skipped, 1);
  assert.equal(resJson.imported[0].name, 'Centit');

  const txtInput = [
    '# My tracked wallets',
    '4BdKaxN8G6ka4GYtQQWk4G4dZRUTX2vQH9GcXdBREFUk,Alex Cooks',
    'Cupsey 2fg5QD1eD7rzNNCsvnhmXFm5hqNgwTTG8p7kQ6f3rx6f',
  ].join('\n');
  const resTxt = parseTrackedWalletsImport(txtInput);
  assert.equal(resTxt.imported.length, 2);
  assert.equal(resTxt.imported[0].name, 'Alex Cooks');
  assert.equal(resTxt.imported[1].name, 'Cupsey');
});

test('evaluateFiveAgentSquad approves clean trench and vetoes bundled launches', () => {
  const ok = evaluateFiveAgentSquad(
    sampleToken,
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(ok.approved, true);
  assert.equal(ok.steps.length, 5);
  assert.equal(ok.steps.every((s) => s.verdict === 'PASS'), true);

  const bundled: TrenchToken = { ...sampleToken, bundledWallets: 5, top10HoldersPct: 32 };
  const veto = evaluateFiveAgentSquad(
    bundled,
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(veto.approved, false);
  assert.equal(veto.steps.find((s) => s.agentId === 'chain')?.verdict, 'VETO');
  assert.equal(veto.steps.find((s) => s.agentId === 'executor')?.verdict, 'VETO');
});

test('Money Hierarchy scales Tier S (10%), Tier A (6%), Tier B (3%) and protects 50% Reserve Floor', () => {
  const hierarchy = computeCapitalHierarchy(
    { solBalance: 2.0, availableSol: 1.6, lockedSol: 0.4 },
    DEFAULT_TRADER_CONFIG
  );
  assert.equal(hierarchy.reserveSol, 1.0);
  assert.equal(hierarchy.deployableSol, 0.6);
  assert.equal(hierarchy.tierSSol, 0.2);
  assert.equal(hierarchy.tierASol, 0.12);
  assert.equal(hierarchy.tierBSol, 0.06);

  const tierAToken: TrenchToken = {
    ...sampleToken,
    agentScore: 72,
    narrativeScore: 26,
    top10HoldersPct: 20,
    twitterPulse: { mentions5m: 22, smartFollowers: 2, caPosted: true, catalystSummary: 'Organic X traction' },
  };
  const decA = evaluateRiskGuard(
    tierAToken,
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0, activePositionsCount: 1 },
    false
  );
  assert.equal(decA.approved, true);
  assert.equal(decA.convictionTier, 'TIER_A');
  assert.equal(decA.allocatedSol, 0.12);

  const tierBToken: TrenchToken = {
    ...sampleToken,
    agentScore: 62,
    narrativeScore: 19,
    top10HoldersPct: 23,
    twitterPulse: { mentions5m: 14, smartFollowers: 1, caPosted: false, catalystSummary: 'Early scout' },
  };
  const decB = evaluateRiskGuard(
    tierBToken,
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0, activePositionsCount: 1 },
    false
  );
  assert.equal(decB.approved, true);
  assert.equal(decB.convictionTier, 'TIER_B');
  assert.equal(decB.allocatedSol, 0.06);

  // Protect 50% Reserve Floor: if only 1.05 SOL available out of 2.0 SOL, deployable is 0.05 < 0.20 Tier S
  const blockedReserve = evaluateRiskGuard(
    sampleToken,
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 1.05, dailyDrawdownPct: 0, activePositionsCount: 3 },
    false
  );
  assert.equal(blockedReserve.approved, false);
  assert.ok(blockedReserve.reasons.some((r) => r.includes('Reserve Floor')));
});

test('parseTrackedWalletsImport detects and counts EVM/PancakeSwap 0x addresses separately', () => {
  const mixed = [
    '0x71C7656EC7ab88b098defB751B7401B5f6d8976F,BSCWhale',
    'CyaE1VxvBrahnPWkqm5VsdCvyS2QmNht2UFrKJHga54o,Cented',
  ].join('\n');
  const res = parseTrackedWalletsImport(mixed);
  assert.equal(res.imported.length, 1);
  assert.equal(res.evmSkipped, 1);
  assert.equal(res.imported[0].name, 'Cented');
});

test('analyzeRugCheckHolders excludes #1 LP and flags >=4 bundled wallets within +-1.5%', () => {
  // #1 holder is bonding curve / LP at 68%, followed by 5 bundled wallets ~2.0% each + 2 small holders
  const holders = [
    { pct: 68.0 },
    { pct: 2.02 },
    { pct: 2.00 },
    { pct: 1.99 },
    { pct: 2.01 },
    { pct: 2.00 },
    { pct: 1.1 },
    { pct: 0.7 },
  ];
  const bundled = analyzeRugCheckHolders(holders);
  assert.equal(bundled.top10HoldersPct, 11.8);
  assert.equal(bundled.bundledWallets, 5);

  const organic = analyzeRugCheckHolders([
    { pct: 55.0 },
    { pct: 4.5 },
    { pct: 3.1 },
    { pct: 2.2 },
    { pct: 1.4 },
    { pct: 0.9 },
  ]);
  assert.equal(organic.top10HoldersPct, 12.1);
  assert.equal(organic.bundledWallets, 0);
});

test('parseGeckoSwapTrade matches 1897 KOL directory wallets and ignores dust', () => {
  const dir = new Map([['CyaE1VxvBrahnPWkqm5VsdCvyS2QmNht2UFrKJHga54o', { address: 'CyaE1VxvBrahnPWkqm5VsdCvyS2QmNht2UFrKJHga54o', name: 'Cented' }]]);
  const tier1 = new Set(['CyaE1VxvBrahnPWkqm5VsdCvyS2QmNht2UFrKJHga54o']);

  const kolBuy = parseGeckoSwapTrade(
    {
      id: 'tx-1',
      attributes: {
        tx_hash: 'sig123',
        tx_from_address: 'CyaE1VxvBrahnPWkqm5VsdCvyS2QmNht2UFrKJHga54o',
        kind: 'buy',
        from_token_address: SOL_MINT,
        from_token_amount: '1.75',
        block_timestamp: '2026-11-30T11:50:00Z',
      },
    },
    { mint: 'MintABC111', ticker: 'REAL', mcUsd: 22000, ageMinutes: 2.5 },
    dir,
    tier1
  );
  assert.ok(kolBuy);
  assert.equal(kolBuy.walletName, 'Cented');
  assert.equal(kolBuy.isTier1, true);
  assert.equal(kolBuy.solAmount, 1.75);
  assert.equal(kolBuy.side, 'BUY');

  const dust = parseGeckoSwapTrade(
    {
      id: 'tx-2',
      attributes: {
        tx_hash: 'sigDust',
        tx_from_address: 'Unknown111111111111111111111111111111111111',
        kind: 'sell',
        to_token_address: SOL_MINT,
        to_token_amount: '0.001',
      },
    },
    { mint: 'MintABC111', ticker: 'REAL', mcUsd: 22000, ageMinutes: 2.5 },
    dir,
    tier1
  );
  assert.equal(dust, null);
});

test('mapDexAndGeckoToTrenchToken maps live DexScreener + RugCheck metadata accurately', () => {
  const now = Date.now();
  const tok = mapDexAndGeckoToTrenchToken({
    mint: 'LiveMintPump1111111111111111111111111111pump',
    nowMs: now,
    pair: {
      dexId: 'pumpfun',
      url: 'https://dexscreener.com/solana/LiveMintPump1111111111111111111111111111pump',
      pairAddress: 'PoolAddr111',
      baseToken: { address: 'LiveMintPump1111111111111111111111111111pump', name: 'Live Trench', symbol: 'LTRENCH' },
      priceUsd: '0.000031',
      marketCap: 31000,
      liquidity: { usd: 14500 },
      volume: { m5: 19200 },
      txns: { m5: { buys: 78, sells: 31 } },
      pairCreatedAt: now - 4 * 60_000,
      boosts: { active: 20 },
      info: { socials: [{ type: 'twitter', url: 'https://x.com/livetrenchsol' }] },
    },
    rug: {
      mintAuthorityActive: false,
      freezeAuthorityActive: false,
      top10HoldersPct: 14.5,
      bundledWallets: 0,
      risks: [],
      fetchedAt: now,
    },
  });

  assert.equal(tok.isLive, true);
  assert.equal(tok.launchpad, 'pump.fun');
  assert.equal(tok.ticker, 'LTRENCH');
  assert.equal(tok.ageMinutes, 4);
  assert.equal(tok.twitterPulse?.hasOfficialX, true);
  assert.equal(tok.twitterPulse?.xUrl, 'https://x.com/livetrenchsol');
  assert.equal(tok.top10HoldersPct, 14.5);
  assert.ok(tok.agentScore >= 60);
});

test('evaluateRiskGuard and evaluateFiveAgentSquad strictly require rugChecked === true', () => {
  const unverifiedUndefined: TrenchToken = { ...sampleToken, rugChecked: undefined };
  const unverifiedFalse: TrenchToken = { ...sampleToken, rugChecked: false };

  const rgUndef = evaluateRiskGuard(
    unverifiedUndefined,
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(rgUndef.approved, false);
  assert.ok(rgUndef.reasons.some((r) => r.includes('RugCheck')));

  const squadFalse = evaluateFiveAgentSquad(
    unverifiedFalse,
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(squadFalse.approved, false);
  assert.equal(squadFalse.steps.find((s) => s.agentId === 'chain')?.verdict, 'VETO');
});

test('validatePositionPriceTick rejects SUNSLOTH-style multi-pair price spikes and accepts proportional ticks', () => {
  const pos = {
    entryPriceUsd: 0.00002,
    entryMcUsd: 20_000,
    poolAddress: 'PrimaryPool111',
  };

  // Simulated +30.98x secondary pool distortion while MarketCap stays flat/slightly down
  const badSpike = validatePositionPriceTick(pos, {
    priceUsd: 0.00062,
    marketCapUsd: 18_500,
    liquidityUsd: 14_000,
    pairAddress: 'SecondaryPool999',
  });
  assert.equal(badSpike.valid, false);
  assert.ok(badSpike.reason?.includes('divergence'));

  // Illiquid pool switch without matching liquidity
  const illiquidSwitch = validatePositionPriceTick(pos, {
    priceUsd: 0.000022,
    marketCapUsd: 22_000,
    liquidityUsd: 450,
    pairAddress: 'SecondaryPool999',
  });
  assert.equal(illiquidSwitch.valid, false);
  assert.ok(illiquidSwitch.reason?.includes('Illiquid'));

  // Proportional real graduation move (3.1x price and 3.1x MarketCap)
  const validMove = validatePositionPriceTick(pos, {
    priceUsd: 0.000062,
    marketCapUsd: 62_000,
    liquidityUsd: 28_000,
    pairAddress: 'PrimaryPool111',
  });
  assert.equal(validMove.valid, true);
});

test('Terminal filters strictly classify and enforce New Pairs, Soon, Migrated, and Mayhem Hide', () => {
  // 1. NEW (<=1m, Vol >= $2,500, MC >= $4,000, pre-migration)
  const newPairToken: TrenchToken = {
    ...sampleToken,
    mint: 'NewPairMint111111111111111111111111111pump',
    ageMinutes: 0.6,
    volume5mUsd: 2600,
    marketCapUsd: 4200,
    liquidityUsd: 1900,
    buys5m: 20,
    sells5m: 8,
    agentScore: 64,
    narrativeScore: 20,
    top10HoldersPct: 19,
    kolSignals: [],
    isMigrated: false,
  };
  assert.equal(classifyTerminalToken(newPairToken, DEFAULT_TERMINAL_FILTERS).stage, 'NEW');

  const newSquad = evaluateFiveAgentSquad(
    newPairToken,
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(newSquad.approved, true);

  // Fails NEW age (>1m) AND fails SOON volume (<$4,000)
  const missedNewToken: TrenchToken = { ...newPairToken, ageMinutes: 1.2 };
  assert.equal(classifyTerminalToken(missedNewToken, DEFAULT_TERMINAL_FILTERS).stage, 'OUT_OF_SCOPE');
  assert.equal(
    evaluateRiskGuard(missedNewToken, DEFAULT_TRADER_CONFIG, { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 }, false).approved,
    false
  );

  // Fails NEW Market Cap (<$4,000)
  const lowMcNewToken: TrenchToken = { ...newPairToken, marketCapUsd: 3800 };
  assert.equal(classifyTerminalToken(lowMcNewToken, DEFAULT_TERMINAL_FILTERS).stage, 'OUT_OF_SCOPE');

  // 2. SOON (<=45m, Vol >= $4,000, MC >= $4,700, Dev <= 15%, Snipers <= 35%, Bundles <= 35%)
  const soonToken: TrenchToken = {
    ...sampleToken,
    mint: 'SoonMint111111111111111111111111111111pump',
    ageMinutes: 28,
    volume5mUsd: 4200,
    marketCapUsd: 5000,
    liquidityUsd: 2200,
    devHoldingPct: 12,
    snipersHoldingPct: 28,
    bundlesHoldingPct: 24,
    isMigrated: false,
  };
  assert.equal(classifyTerminalToken(soonToken, DEFAULT_TERMINAL_FILTERS).stage, 'SOON');
  assert.equal(
    evaluateRiskGuard(soonToken, DEFAULT_TRADER_CONFIG, { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 }, false).approved,
    true
  );

  // SOON rejections: Dev > 15%, Snipers > 35%, Bundles > 35%, MC < $4,700, Age > 45m
  assert.equal(classifyTerminalToken({ ...soonToken, devHoldingPct: 18 }, DEFAULT_TERMINAL_FILTERS).stage, 'OUT_OF_SCOPE');
  assert.equal(classifyTerminalToken({ ...soonToken, snipersHoldingPct: 38 }, DEFAULT_TERMINAL_FILTERS).stage, 'OUT_OF_SCOPE');
  assert.equal(classifyTerminalToken({ ...soonToken, bundlesHoldingPct: 39 }, DEFAULT_TERMINAL_FILTERS).stage, 'OUT_OF_SCOPE');
  assert.equal(classifyTerminalToken({ ...soonToken, marketCapUsd: 4500 }, DEFAULT_TERMINAL_FILTERS).stage, 'OUT_OF_SCOPE');
  assert.equal(classifyTerminalToken({ ...soonToken, ageMinutes: 46.5 }, DEFAULT_TERMINAL_FILTERS).stage, 'OUT_OF_SCOPE');

  // 3. MIGRATED (no max age limit, MC >= $8,000, Total fees >= 2 SOL)
  const migratedToken: TrenchToken = {
    ...sampleToken,
    mint: 'MigratedMint111111111111111111111111111pump',
    dexId: 'pumpswap',
    isMigrated: true,
    ageMinutes: 180,
    marketCapUsd: 9500,
    liquidityUsd: 4500,
    totalFeesSol: 2.4,
  };
  assert.equal(classifyTerminalToken(migratedToken, DEFAULT_TERMINAL_FILTERS).stage, 'MIGRATED');
  assert.equal(
    evaluateFiveAgentSquad(
      migratedToken,
      DEFAULT_TRADER_CONFIG,
      { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
      false
    ).approved,
    true
  );

  // MIGRATED rejections: MC < $8,000 or Total fees < 2 SOL
  assert.equal(classifyTerminalToken({ ...migratedToken, marketCapUsd: 7500 }, DEFAULT_TERMINAL_FILTERS).stage, 'OUT_OF_SCOPE');
  assert.equal(classifyTerminalToken({ ...migratedToken, totalFeesSol: 1.5 }, DEFAULT_TERMINAL_FILTERS).stage, 'OUT_OF_SCOPE');

  // 4. Mayhem mode: Hide
  const mayhemToken: TrenchToken = { ...newPairToken, mayhemMode: true };
  const mayhemRes = classifyTerminalToken(mayhemToken, DEFAULT_TERMINAL_FILTERS);
  assert.equal(mayhemRes.stage, 'OUT_OF_SCOPE');
  assert.equal(mayhemRes.matched, false);
});

test('RiskGuard enforces $2,500 MIGRATED liquidity floor when minLiquidityUsd <= 4000 and honors strict >4000 overrides', () => {
  const migBase: TrenchToken = {
    ...sampleToken,
    mint: 'MigLiqFloorMint111111111111111111111111pump',
    dexId: 'pumpswap',
    isMigrated: true,
    ageMinutes: 140,
    marketCapUsd: 12_000,
    liquidityUsd: 2_800,
    totalFeesSol: 3.1,
  };

  const okMig = evaluateRiskGuard(
    migBase,
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(okMig.approved, true);

  const lowLiqMig = evaluateRiskGuard(
    { ...migBase, liquidityUsd: 2_000 },
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(lowLiqMig.approved, false);
  assert.ok(lowLiqMig.reasons.some((r) => r.includes('Liquidity')));

  const strictGuard = evaluateRiskGuard(
    { ...sampleToken, ageMinutes: 12, liquidityUsd: 5_000, marketCapUsd: 20_000, isMigrated: false },
    { ...DEFAULT_TRADER_CONFIG, minLiquidityUsd: 12_000 },
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(strictGuard.approved, false);
  assert.ok(strictGuard.reasons.some((r) => r.includes('Liquidity too thin') && r.includes('12')));
});

test('evaluateFiveAgentSquad preserves non-shill on-chain narrative floor while vetoing explicit shill=true overrides', () => {
  const nonShillPass = evaluateFiveAgentSquad(
    sampleToken,
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false,
    { provider: 'FreeLLMAPI', strength: 10, shill: false, summary: 'No X link provided' }
  );
  assert.equal(nonShillPass.approved, true);
  assert.equal(nonShillPass.steps.find((s) => s.agentId === 'narrative')?.verdict, 'PASS');

  const shillVeto = evaluateFiveAgentSquad(
    sampleToken,
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false,
    { provider: 'FreeLLMAPI', strength: 30, shill: true, summary: 'Coordinated shill spam' }
  );
  assert.equal(shillVeto.approved, false);
  assert.equal(shillVeto.steps.find((s) => s.agentId === 'narrative')?.verdict, 'VETO');
});

test('isPumpEcosystemPool and classifyTerminalToken reject Meteora DYN2 & >$500k mega-caps while keeping PumpSwap', () => {
  const meteoraToken: TrenchToken = {
    ...sampleToken,
    mint: '3TVW44V8N2kP9xM1aBcDeFgHiJkLmNoPqRsTuVwXyZ11', // non-pump mint
    ticker: 'FLOKIMAS',
    launchpad: 'other',
    dexId: 'meteora',
    isMigrated: true,
    ageMinutes: 190,
    marketCapUsd: 18_900,
    liquidityUsd: 33_000,
    totalFeesSol: 8.5,
  };
  assert.equal(isPumpEcosystemPool(meteoraToken), false);
  assert.equal(classifyTerminalToken(meteoraToken, DEFAULT_TERMINAL_FILTERS).stage, 'OUT_OF_SCOPE');

  const megaCapToken: TrenchToken = {
    ...sampleToken,
    mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    ticker: 'BONK',
    launchpad: 'pump.fun',
    dexId: 'pumpswap',
    isMigrated: true,
    ageMinutes: 12000,
    marketCapUsd: 191_000_000,
    liquidityUsd: 2_500_000,
    totalFeesSol: 450,
  };
  assert.equal(classifyTerminalToken(megaCapToken, DEFAULT_TERMINAL_FILTERS).stage, 'OUT_OF_SCOPE');

  const validPumpSwap: TrenchToken = {
    ...sampleToken,
    mint: 'ValidPumpSwap11111111111111111111111111pump',
    dexId: 'pumpswap',
    isMigrated: true,
    ageMinutes: 120,
    marketCapUsd: 28_000,
    liquidityUsd: 14_000,
    totalFeesSol: 4.2,
  };
  assert.equal(isPumpEcosystemPool(validPumpSwap), true);
  assert.equal(classifyTerminalToken(validPumpSwap, DEFAULT_TERMINAL_FILTERS).stage, 'MIGRATED');
});

test('RiskGuard & Squad veto rugged, unlocked-LP, and skewed Liq/MC (>115%) migrated traps, while allowing 0.025+ SOL Tier B tickets', () => {
  const migBase: TrenchToken = {
    ...sampleToken,
    mint: 'CleanPumpSwap11111111111111111111111111pump',
    dexId: 'pumpswap',
    isMigrated: true,
    ageMinutes: 95,
    marketCapUsd: 22_000,
    liquidityUsd: 12_000,
    totalFeesSol: 5.0,
    lpLockedPct: 98,
    lpUnlocked: false,
    rugged: false,
  };

  // 1. Rugged on RugCheck
  const ruggedRes = evaluateRiskGuard(
    { ...migBase, rugged: true },
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(ruggedRes.approved, false);
  assert.ok(ruggedRes.reasons.some((r) => r.includes('RUGGED')));

  // 2. Explicit unlocked LP flag from RugCheck
  const unlockedFlagRes = evaluateFiveAgentSquad(
    { ...migBase, lpUnlocked: true, lpLockedPct: 0 },
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(unlockedFlagRes.approved, false);
  assert.equal(unlockedFlagRes.steps.find((s) => s.agentId === 'chain')?.verdict, 'VETO');

  // 3. Migrated pool with < 80% LP locked
  const lowLpLockRes = evaluateRiskGuard(
    { ...migBase, lpLockedPct: 0 },
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(lowLpLockRes.approved, false);
  assert.ok(lowLpLockRes.reasons.some((r) => r.includes('LP non verrouillée')));

  // 4. Skewed Liq/MC > 115% migrated wash trap ($18.9k MC / $33k Liq = 175%)
  const skewedRes = evaluateFiveAgentSquad(
    { ...migBase, marketCapUsd: 18_900, liquidityUsd: 33_000 },
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(skewedRes.approved, false);
  assert.equal(skewedRes.steps.find((s) => s.agentId === 'chain')?.verdict, 'VETO');

  // 5. Tier B (3% of 1.2 SOL = 0.036 SOL >= 0.025 SOL min ticket) still executes after modest drawdown
  const tierBLowBalToken: TrenchToken = {
    ...sampleToken,
    mint: 'LowBalTierBMint111111111111111111111111pump',
    agentScore: 64,
    narrativeScore: 20,
    top10HoldersPct: 22,
    liquidityUsd: 4_500,
    marketCapUsd: 11_000,
    kolSignals: [],
    twitterPulse: { mentions5m: 14, smartFollowers: 1, caPosted: false, catalystSummary: 'Scout' },
  };
  const tierBRes = evaluateRiskGuard(
    tierBLowBalToken,
    DEFAULT_TRADER_CONFIG,
    { solBalance: 1.2, availableSol: 1.2, dailyDrawdownPct: -10 },
    false
  );
  assert.equal(tierBRes.approved, true);
  assert.equal(tierBRes.convictionTier, 'TIER_B');
  assert.equal(tierBRes.allocatedSol, 0.036);
});

test('evaluatePositionExits never fires instant TP2 loss on high-MC entries (e.g. $92k entry vs $60k TP2)', () => {
  const now = Date.now();
  const mqxPos: ActivePosition = {
    mint: 'MqxMint11111111111111111111111111111111pump',
    ticker: 'MQX',
    name: 'MQX Token',
    entryPriceUsd: 0.00009217,
    currentPriceUsd: 0.00009032,
    entryMcUsd: 92_177,
    currentMcUsd: 90_330,
    investedSol: 0.1,
    remainingSol: 0.1,
    pnlPct: -2.0,
    tp1Hit: false,
    botStopLossPct: -28,
    score: 74,
    kols: [],
    openedAt: now - 1000,
    exitPlan: 'TP1 2.0x -> TP2',
  };

  // Must hold at 0.98x ($90.3k MC), even though $90.3k > config.tp2TargetMcUsd ($60k)
  const holdAction = evaluatePositionExits(mqxPos, 0.00009032, 90_330, now, DEFAULT_TRADER_CONFIG);
  assert.equal(holdAction.type, 'NONE');

  // At 2.05x ($189k MC) -> TP1 partial first
  const tp1Action = evaluatePositionExits(mqxPos, 0.000189, 189_000, now, DEFAULT_TRADER_CONFIG);
  assert.equal(tp1Action.type, 'TP1_PARTIAL');

  // After TP1 hit, reaches 2.5x ($230.5k MC) -> TP2 runner fires cleanly in profit
  const tp2Action = evaluatePositionExits(
    { ...mqxPos, tp1Hit: true, remainingSol: 0.05 },
    0.0002305,
    230_500,
    now + 60_000,
    DEFAULT_TRADER_CONFIG
  );
  assert.equal(tp2Action.type, 'TP2_RUNNER');
  assert.equal(tp2Action.sellFraction, 1.0);
});

test('Strategy V2 exits protect Post-TP1 runners with Breakeven Stop, Peak Giveback Lock, and Early Bleed Cut', () => {
  const now = Date.now();
  const baseRunner: ActivePosition = {
    mint: 'RunnerV2Mint111111111111111111111111111pump',
    ticker: 'TOY',
    name: 'Toy Runner',
    entryPriceUsd: 0.00002,
    currentPriceUsd: 0.000021,
    entryMcUsd: 20_000,
    currentMcUsd: 21_000,
    investedSol: 0.2,
    remainingSol: 0.08,
    pnlPct: 5,
    peakPnlPct: 110,
    tp1Hit: true,
    botStopLossPct: -25,
    score: 76,
    kols: [],
    openedAt: now - 3 * 60_000,
    exitPlan: 'TP1 1.75x (60%)',
  };

  // Post-TP1 breakeven shield triggers when runner falls back to <= 1.08x instead of bleeding to -36%
  const breakeven = evaluatePositionExits(baseRunner, 0.000021, 21_000, now, DEFAULT_TRADER_CONFIG);
  assert.equal(breakeven.type, 'BREAKEVEN_STOP');
  assert.equal(breakeven.sellFraction, 1.0);

  // Runner reached +220% peak and pulls back to +120% (<= 220 * 0.58 = 127.6%) -> lock profits before full round-trip
  const peakLock = evaluatePositionExits(
    { ...baseRunner, peakPnlPct: 220, pnlPct: 120 },
    0.000044,
    44_000,
    now,
    DEFAULT_TRADER_CONFIG
  );
  assert.equal(peakLock.type, 'TP2_RUNNER');
  assert.match(peakLock.reason, /Profit Lock|pic/i);

  // Early bleed cut: pre-TP1 stagnant red position at >=5m & -16% cuts before hitting full -28% SL
  const earlyBleed = evaluatePositionExits(
    {
      ...baseRunner,
      tp1Hit: false,
      remainingSol: 0.2,
      pnlPct: -16,
      peakPnlPct: 4,
      openedAt: now - 5 * 60_000,
    },
    0.0000168,
    16_800,
    now,
    DEFAULT_TRADER_CONFIG
  );
  assert.equal(earlyBleed.type, 'TIME_STOP');
  assert.match(earlyBleed.reason, /Early Bleed Cut/i);

  // Unchecked RugCheck must report RugCheck missing cleanly without false Mint authority active noise
  const uncheckedRes = evaluateRiskGuard(
    { ...sampleToken, rugChecked: false, mintAuthorityActive: true, freezeAuthorityActive: true },
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(uncheckedRes.approved, false);
  assert.ok(uncheckedRes.reasons.some((r) => /RugCheck/i.test(r)));
  assert.equal(uncheckedRes.reasons.some((r) => /Mint authority/i.test(r)), false);

  // Brute 5m dump protection blocks -25% or worse drops
  const dumpRes = evaluateRiskGuard(
    { ...sampleToken, priceChange5mPct: -28 },
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(dumpRes.approved, false);
  assert.ok(dumpRes.reasons.some((r) => /Chute 5m/i.test(r)));
});

test('evaluatePositionExits laisse courir les moonbags au-delà de 5x et resserre le Profit Lock au-dessus de +350%', () => {
  const now = Date.now();
  const moonbag: ActivePosition = {
    mint: 'MoonbagMint11111111111111111111111111111pump',
    ticker: 'MOON',
    name: 'Moonbag',
    entryPriceUsd: 0.00001,
    currentPriceUsd: 0.000058,
    entryMcUsd: 10_000,
    currentMcUsd: 58_000,
    investedSol: 0.2,
    remainingSol: 0.1,
    pnlPct: 480,
    peakPnlPct: 480,
    tp1Hit: true,
    botStopLossPct: -25,
    score: 84,
    kols: ['Alpha'],
    openedAt: now - 4 * 60_000,
    exitPlan: 'TP1 2x -> TP2 $120k',
    tp2TargetMcUsd: 120_000,
  };

  // À 5.8x (+480%) sous TP2 $120k -> reste en position pour capter 10x+
  const ride = evaluatePositionExits(moonbag, 0.000058, 58_000, now, DEFAULT_TRADER_CONFIG);
  assert.equal(ride.type, 'NONE');

  // Repli depuis +600% vers +420% (<= 600 * 0.72 = 432%) -> Profit Lock resserré
  const lockHigh = evaluatePositionExits(
    { ...moonbag, peakPnlPct: 600, pnlPct: 420 },
    0.000052,
    52_000,
    now + 20_000,
    DEFAULT_TRADER_CONFIG
  );
  assert.equal(lockHigh.type, 'TP2_RUNNER');
  assert.match(lockHigh.reason, /Runner Profit Lock/);
});

test('validatePositionPriceTick bloque les spikes <12s même sans changement de pool, et hasRecentTickerTrade bloque les clones pendant 25m', () => {
  const now = Date.now();
  const crossSourceSpike = validatePositionPriceTick(
    {
      entryPriceUsd: 0.000018,
      currentPriceUsd: 0.000019,
      entryMcUsd: 18_000,
      poolAddress: 'SamePumpPool111',
      openedAt: now - 8_000,
    },
    {
      priceUsd: 0.000046, // 2.55x en 8s sur même pool / cross-source
      marketCapUsd: 46_000,
      liquidityUsd: 12_000,
      pairAddress: 'SamePumpPool111',
    },
    now
  );
  assert.equal(crossSourceSpike.valid, false);
  assert.match(crossSourceSpike.reason || '', /cross-source spike|< 12s/i);

  // Au-delà de 12s, un mouvement fort reste accepté (sinon on manquerait les vrais runners)
  const genuinePump = validatePositionPriceTick(
    {
      entryPriceUsd: 0.000018,
      currentPriceUsd: 0.000032,
      entryMcUsd: 18_000,
      poolAddress: 'SamePumpPool111',
      openedAt: now - 20_000,
    },
    {
      priceUsd: 0.000046,
      marketCapUsd: 46_000,
      liquidityUsd: 12_000,
      pairAddress: 'SamePumpPool111',
    },
    now
  );
  assert.equal(genuinePump.valid, true);

  assert.equal(normalizeTickerKey(' $CatWif! '), 'catwif');
  const recentTrades: TradeRecord[] = [
    {
      id: 't1',
      timestamp: new Date(now - 10 * 60_000).toISOString(),
      mint: 'MintOriginal111',
      ticker: '$BRAIN',
      action: 'BUY',
      amountSol: 0.1,
      feesSol: 0.002,
      kols: [],
      priceUsd: 0.00002,
      mcUsd: 20_000,
      pnlSol: 0,
      pnlPct: 0,
      reason: 'Entry',
    },
  ];
  assert.equal(hasRecentTickerTrade(recentTrades, [], 'BRAIN', now, 25 * 60_000), true);
  assert.equal(hasRecentTickerTrade(recentTrades, [], 'BRAIN', now + 20 * 60_000, 25 * 60_000), false);
});

test('validateBuyEntryPriceFreshness blocks stale DexScreener entries when on-chain price already dumped and soon.minAgeMinutes isolates SOON stage', () => {
  const dumpedOnChain = validateBuyEntryPriceFreshness({
    quotedPriceUsd: 0.00003,
    quotedMarketCapUsd: 30_000,
    quotedLiquidityUsd: 12_000,
    fresherOnChainQuote: {
      priceUsd: 0.000022, // -26.7% dump already on bonding curve -> would cause 1s SL
      marketCapUsd: 22_000,
      liquidityUsd: 10_000,
    },
  });
  assert.equal(dumpedOnChain.valid, false);
  assert.match(dumpedOnChain.reason || '', /en chute/i);

  const healthyOnChain = validateBuyEntryPriceFreshness({
    quotedPriceUsd: 0.00003,
    quotedMarketCapUsd: 30_000,
    quotedLiquidityUsd: 12_000,
    fresherOnChainQuote: {
      priceUsd: 0.000031, // +3.3% fresh tick -> adopt fresher quote cleanly
      marketCapUsd: 31_000,
      liquidityUsd: 12_400,
    },
  });
  assert.equal(healthyOnChain.valid, true);
  assert.equal(healthyOnChain.effectivePriceUsd, 0.000031);

  const soonWithMinAge = {
    ...DEFAULT_TERMINAL_FILTERS,
    enabledStages: { newPairs: false, soon: true, migrated: false },
    soon: { ...DEFAULT_TERMINAL_FILTERS.soon, minAgeMinutes: 2.5 },
  };
  assert.equal(
    classifyTerminalToken(
      { ...sampleToken, ageMinutes: 1.5, marketCapUsd: 15_000, volume5mUsd: 10_000 },
      soonWithMinAge
    ).stage,
    'OUT_OF_SCOPE'
  );
  assert.equal(
    classifyTerminalToken(
      { ...sampleToken, ageMinutes: 3.5, marketCapUsd: 15_000, volume5mUsd: 10_000 },
      soonWithMinAge
    ).stage,
    'SOON'
  );
});

test('Anti-chasing blocks parabolic/exhaustion 5m candles, Breakeven Shield triggers <= 1.12x, and mid-runner Profit Lock fires >= +95% peak', () => {
  // Chasing +72% 5m candle while B/S ratio cooled to 1.35x -> blocked
  const overextended = evaluateRiskGuard(
    { ...sampleToken, priceChange5mPct: 72, buys5m: 54, sells5m: 40 },
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(overextended.approved, false);
  assert.ok(overextended.reasons.some((r) => /Essoufflement|anti-chasing/i.test(r)));

  // Parabolic +135% without 2+ KOLs -> blocked
  const parabolic = evaluateRiskGuard(
    { ...sampleToken, priceChange5mPct: 135, kolSignals: [] },
    DEFAULT_TRADER_CONFIG,
    { solBalance: 2.0, availableSol: 2.0, dailyDrawdownPct: 0 },
    false
  );
  assert.equal(parabolic.approved, false);
  assert.ok(parabolic.reasons.some((r) => /parabolique/i.test(r)));

  const now = Date.now();
  const postTp1Pos: ActivePosition = {
    mint: sampleToken.mint,
    ticker: 'BE12',
    name: 'BE Buffer',
    entryPriceUsd: 0.00002,
    currentPriceUsd: 0.000022,
    entryMcUsd: 20_000,
    currentMcUsd: 22_000,
    investedSol: 0.1,
    remainingSol: 0.04,
    pnlPct: 10,
    peakPnlPct: 115,
    tp1Hit: true,
    botStopLossPct: -22,
    score: 76,
    kols: [],
    openedAt: now - 120_000,
    exitPlan: 'TP1 1.75x',
  };

  // At 1.10x (+10%), Breakeven Shield triggers (<= 1.12x) so net exit after slip/DEX/Jito stays >= 0
  const beExit = evaluatePositionExits(postTp1Pos, 0.000022, 22_000, now, DEFAULT_TRADER_CONFIG);
  assert.equal(beExit.type, 'BREAKEVEN_STOP');

  // At +120% peak, pulling back to +58% (<= 120 * 0.52 = 62.4%, mult = 1.58 > 1.16) triggers Runner Profit Lock
  const midLock = evaluatePositionExits(
    { ...postTp1Pos, peakPnlPct: 120, pnlPct: 58 },
    0.0000316,
    31_600,
    now,
    DEFAULT_TRADER_CONFIG
  );
  assert.equal(midLock.type, 'TP2_RUNNER');
  assert.match(midLock.reason, /Runner Profit Lock/);
});








