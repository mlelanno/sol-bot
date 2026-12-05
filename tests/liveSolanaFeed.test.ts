import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeOhlcvMomentum,
  analyzeRugCheckHolders,
  analyzeRugCheckTerminalMetrics,
  computeRealNarrativeAndScore,
  extractRugCheckLpLockedPct,
  fetchLiveTokenPrices,
  fetchLiveWalletSwapsFromRpc,
  fetchPoolOhlcvCandles,
  fetchRugCheckReport,
  getEffectiveSolPriceUsd,
  mapDexAndGeckoToTrenchToken,
  setCachedLiveSolPriceUsd,
  startPumpPortalStream,
} from '../src/lib/feeds/liveSolanaFeed';

test('analyzeRugCheckHolders returns fail-closed top10HoldersPct=100 when fewer than 2 holders exist', () => {
  assert.deepEqual(analyzeRugCheckHolders([]), { top10HoldersPct: 100, bundledWallets: 0 });
  assert.deepEqual(analyzeRugCheckHolders([{ pct: 80 }]), { top10HoldersPct: 100, bundledWallets: 0 });
});

test('mapDexAndGeckoToTrenchToken refuses fabricated safe defaults when rug report is null', () => {
  const now = Date.now();
  const tok = mapDexAndGeckoToTrenchToken({
    mint: 'NoRugReportMint111111111111111111111111pump',
    nowMs: now,
    pair: {
      dexId: 'pumpfun',
      pairAddress: 'PoolNoRug',
      baseToken: { address: 'NoRugReportMint111111111111111111111111pump', name: 'Blind', symbol: 'BLND' },
      priceUsd: '0.00002',
      marketCap: 20_000,
      liquidity: { usd: 14_000 },
      volume: { m5: 10_000 },
      txns: { m5: { buys: 40, sells: 10 } },
      pairCreatedAt: now - 120_000,
    },
    rug: null,
  });

  assert.equal(tok.rugChecked, false);
  assert.equal(tok.top10HoldersPct, 100);
  assert.equal(tok.mintAuthorityActive, true);
  assert.equal(tok.freezeAuthorityActive, true);
});

test('fetchRugCheckReport returns null on <5 holders, soft error payloads, or HTTP 200 status 429', async () => {
  const originalFetch = globalThis.fetch;

  try {
    // Case 1: Only 3 holders (< 5 required) -> must return null
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          mintAuthority: null,
          freezeAuthority: null,
          topHolders: [{ pct: 70 }, { pct: 3.2 }, { pct: 2.1 }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const tooFew = await fetchRugCheckReport('TooFewHoldersMint111111111111111111111pump');
    assert.equal(tooFew, null);

    // Case 2: Soft rate limit inside HTTP 200 body
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          status: { error_code: 429, error_message: 'Rate limit exceeded' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const soft429 = await fetchRugCheckReport('Soft429Mint111111111111111111111111111pump');
    assert.equal(soft429, null);

    // Case 3: Top-level error string inside HTTP 200 body
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ error: 'Token report unavailable' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const errObj = await fetchRugCheckReport('ErrObjMint1111111111111111111111111111pump');
    assert.equal(errObj, null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchLiveTokenPrices prefers pinned entry poolAddress and rejects HTTP 200 errors arrays', async () => {
  const originalFetch = globalThis.fetch;
  const mint = 'MultiPoolMint11111111111111111111111111pump';

  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify([
          {
            baseToken: { address: mint },
            pairAddress: 'SecondaryHigherLiqPool',
            priceUsd: '0.00062',
            marketCap: 19_000,
            liquidity: { usd: 45_000 },
          },
          {
            baseToken: { address: mint },
            pairAddress: 'PinnedEntryPool',
            priceUsd: '0.000025',
            marketCap: 25_000,
            liquidity: { usd: 14_000 },
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const preferred = new Map([[mint, 'PinnedEntryPool']]);
    const quotes = await fetchLiveTokenPrices([mint], preferred);
    const quote = quotes.get(mint);
    assert.ok(quote);
    assert.equal(quote.pairAddress, 'PinnedEntryPool');
    assert.equal(quote.priceUsd, 0.000025);

    // HTTP 200 with non-empty errors[] -> empty map
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ errors: ['Rate limit'] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const errQuotes = await fetchLiveTokenPrices([mint], preferred);
    assert.equal(errQuotes.size, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchLiveWalletSwapsFromRpc handles JSON-RPC rate-limit errors gracefully without crashing', async () => {
  const originalFetch = globalThis.fetch;

  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32429, message: 'Too many requests' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const result = await fetchLiveWalletSwapsFromRpc(
      'CyaE1VxvBrahnPWkqm5VsdCvyS2QmNht2UFrKJHga54o',
      'https://mock-rpc.example.invalid'
    );
    assert.deepEqual(result.samples, []);
    assert.equal(result.source, 'local-index');
    assert.ok(result.note?.includes('-32429'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('analyzeRugCheckTerminalMetrics computes Dev, Snipers, and Bundles holding % while excluding #1 LP', () => {
  const creator = 'DevWallet111111111111111111111111111111111';
  const metrics = analyzeRugCheckTerminalMetrics(
    [
      { owner: 'PoolLP111', pct: 62.0 }, // #1 LP excluded
      { owner: creator, pct: 9.4 },
      { owner: 'SniperA', pct: 5.2, insider: true },
      { owner: 'SniperB', pct: 3.8, insider: true },
      { owner: 'Bund1', pct: 2.5 },
      { owner: 'Bund2', pct: 2.51 },
      { owner: 'Bund3', pct: 2.49 },
      { owner: 'Bund4', pct: 2.5 },
    ],
    creator,
    [{ totalTokenPercentage: 11.5, activeAccounts: 4 }]
  );

  assert.equal(metrics.devHoldingPct, 9.4);
  assert.equal(metrics.snipersHoldingPct, 9.0);
  assert.equal(metrics.bundlesHoldingPct, 11.5);
  assert.equal(metrics.bundledWallets, 4);
});

test('mapDexAndGeckoToTrenchToken tags migrated PumpSwap pools with totalFeesSol and MIGRATED stage', () => {
  const now = Date.now();
  const tok = mapDexAndGeckoToTrenchToken({
    mint: 'MigratedPumpSwap11111111111111111111111pump',
    nowMs: now,
    pair: {
      dexId: 'pumpswap',
      pairAddress: 'PumpSwapPool111',
      baseToken: { address: 'MigratedPumpSwap11111111111111111111111pump', name: 'Migrated Hero', symbol: 'HERO' },
      priceUsd: '0.000015',
      marketCap: 15_000,
      liquidity: { usd: 8_500 },
      volume: { m5: 12_000, h1: 48_000, h24: 65_000 },
      txns: { m5: { buys: 42, sells: 19 } },
      pairCreatedAt: now - 90 * 60_000,
    },
    rug: {
      mintAuthorityActive: false,
      freezeAuthorityActive: false,
      top10HoldersPct: 16.0,
      bundledWallets: 0,
      devHoldingPct: 2.5,
      snipersHoldingPct: 4.0,
      bundlesHoldingPct: 0,
      risks: [],
      fetchedAt: now,
    },
  });

  assert.equal(tok.isMigrated, true);
  assert.equal(tok.volume1hUsd, 48_000);
  assert.ok((tok.totalFeesSol ?? 0) >= 2);
  assert.equal(tok.terminalStage, 'MIGRATED');
});

test('computeRealNarrativeAndScore lets clean NEW ($4.2k MC) and MIGRATED ($15k MC) without X pass narrative >= 18 and score >= 60', () => {
  const cleanNew = computeRealNarrativeAndScore({
    mcUsd: 4_200,
    liqUsd: 1_900,
    vol5mUsd: 2_600,
    buys5m: 14,
    sells5m: 4,
    hasOfficialX: false,
    boostsActive: 0,
    top10Pct: 18,
    bundledWallets: 0,
    mintAuth: false,
    freezeAuth: false,
    kolCount: 0,
    ageMinutes: 0.6,
    isMigrated: false,
  });
  assert.ok(cleanNew.narrativeScore >= 18, `expected narrative >= 18, got ${cleanNew.narrativeScore}`);
  assert.ok(cleanNew.agentScore >= 60, `expected score >= 60, got ${cleanNew.agentScore}`);

  const cleanMigrated = computeRealNarrativeAndScore({
    mcUsd: 15_000,
    liqUsd: 8_500,
    vol5mUsd: 12_000,
    buys5m: 42,
    sells5m: 19,
    hasOfficialX: false,
    boostsActive: 0,
    top10Pct: 16,
    bundledWallets: 0,
    mintAuth: false,
    freezeAuth: false,
    kolCount: 0,
    ageMinutes: 90,
    isMigrated: true,
  });
  assert.ok(cleanMigrated.narrativeScore >= 18, `expected narrative >= 18, got ${cleanMigrated.narrativeScore}`);
  assert.ok(cleanMigrated.agentScore >= 60, `expected score >= 60, got ${cleanMigrated.agentScore}`);
});

test('fetchLiveTokenPrices switches from drained pinned pumpfun pool (<$1k liq) to graduated PumpSwap pool', async () => {
  const originalFetch = globalThis.fetch;
  const mint = 'GraduatedMint111111111111111111111111111pump';

  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify([
          {
            baseToken: { address: mint },
            pairAddress: 'OldBondingCurvePool',
            priceUsd: '0.00001',
            marketCap: 10_000,
            liquidity: { usd: 420 }, // drained after migration
          },
          {
            baseToken: { address: mint },
            pairAddress: 'GraduatedPumpSwapPool',
            priceUsd: '0.000068',
            marketCap: 68_000,
            liquidity: { usd: 24_500 },
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const preferred = new Map([[mint, 'OldBondingCurvePool']]);
    const quotes = await fetchLiveTokenPrices([mint], preferred);
    const quote = quotes.get(mint);
    assert.ok(quote);
    assert.equal(quote.pairAddress, 'GraduatedPumpSwapPool');
    assert.equal(quote.marketCapUsd, 68_000);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('mapDexAndGeckoToTrenchToken derives Pump.fun bonding curve depth when DexScreener omits liquidity, without masking migrated $0 rugs', () => {
  const now = Date.now();
  const newCurve = mapDexAndGeckoToTrenchToken({
    mint: 'AlifeCurveMint1111111111111111111111111pump',
    nowMs: now,
    pair: {
      dexId: 'pumpfun',
      pairAddress: 'PumpCurvePool',
      baseToken: { address: 'AlifeCurveMint1111111111111111111111111pump', name: 'ALIFE', symbol: 'ALIFE' },
      priceUsd: '0.000005568',
      marketCap: 5568,
      volume: { m5: 3614 },
      txns: { m5: { buys: 40, sells: 16 } },
      pairCreatedAt: now - 42_000,
    },
    rug: {
      mintAuthorityActive: false,
      freezeAuthorityActive: false,
      top10HoldersPct: 19.1,
      bundledWallets: 0,
      risks: [],
      fetchedAt: now,
    },
  });

  assert.equal(newCurve.terminalStage, 'NEW');
  assert.ok(newCurve.liquidityUsd >= 1800, `expected derived curve depth >= 1800, got ${newCurve.liquidityUsd}`);
  assert.ok(newCurve.agentScore >= 60, `expected score >= 60, got ${newCurve.agentScore}`);

  const migratedEmpty = mapDexAndGeckoToTrenchToken({
    mint: 'DrainedMigMint111111111111111111111111pump',
    nowMs: now,
    pair: {
      dexId: 'pumpswap',
      pairAddress: 'DrainedPool',
      baseToken: { address: 'DrainedMigMint111111111111111111111111pump', name: 'RUG', symbol: 'RUG' },
      priceUsd: '0.000012',
      marketCap: 12_000,
      volume: { m5: 2500, h1: 45_000 },
      txns: { m5: { buys: 5, sells: 12 } },
      pairCreatedAt: now - 90 * 60_000,
    },
    rug: {
      mintAuthorityActive: false,
      freezeAuthorityActive: false,
      top10HoldersPct: 18,
      bundledWallets: 0,
      risks: [],
      fetchedAt: now,
    },
  });

  assert.equal(migratedEmpty.liquidityUsd, 0);
});

test('fetchRugCheckReport & mapDexAndGeckoToTrenchToken detect rugged and unlocked-LP pools', async () => {
  const originalFetch = globalThis.fetch;
  const now = Date.now();
  const mint = '3TVW44V8N2kP9xM1aBcDeFgHiJkLmNoPqRsTuVwXyZ11';

  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          rugged: true,
          mintAuthority: null,
          freezeAuthority: null,
          topHolders: [{ pct: 55 }, { pct: 3.1 }, { pct: 2.9 }, { pct: 2.5 }, { pct: 2.1 }, { pct: 1.8 }],
          markets: [{ marketType: 'meteora_damm_v2', lp: { lpLockedPct: 0 } }],
          risks: [{ name: 'Large Amount of LP Unlocked', level: 'danger' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const rug = await fetchRugCheckReport(mint);
    assert.ok(rug);
    assert.equal(rug.rugged, true);
    assert.equal(rug.lpLockedPct, 0);
    assert.equal(rug.lpUnlocked, true);

    const tok = mapDexAndGeckoToTrenchToken({
      mint,
      nowMs: now,
      pair: {
        dexId: 'meteora',
        pairAddress: 'MeteoraDyn2Pool111',
        baseToken: { address: mint, name: 'Flokimas', symbol: 'FLOKIMAS' },
        priceUsd: '0.0000189',
        marketCap: 18_900,
        liquidity: { usd: 33_000 },
        volume: { m5: 5_000, h1: 22_000 },
        txns: { m5: { buys: 20, sells: 10 } },
        pairCreatedAt: now - 150 * 60_000,
      },
      rug,
    });

    assert.equal(tok.rugged, true);
    assert.equal(tok.lpLockedPct, 0);
    assert.equal(tok.lpUnlocked, true);
    assert.equal(tok.isMigrated, true);
    assert.equal(tok.terminalStage, 'OUT_OF_SCOPE');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('analyzeRugCheckTerminalMetrics catches SI-style +-12% Sybil holder farms and parses dangerRisks', async () => {
  const holders = [
    { owner: 'PumpSwapLP111', pct: 5.6 },
    { owner: 'HolderA', pct: 3.18 },
    { owner: 'HolderB', pct: 2.95 },
    { owner: 'HolderC', pct: 3.04 },
    { owner: 'HolderD', pct: 2.86 },
    { owner: 'HolderE', pct: 1.9 },
  ];
  const stats = analyzeRugCheckTerminalMetrics(holders);
  assert.ok(stats.bundledWallets >= 4, `expected >= 4 Sybil wallets, got ${stats.bundledWallets}`);
  assert.ok(stats.bundlesHoldingPct >= 11, `expected >= 11% bundles, got ${stats.bundlesHoldingPct}`);
  assert.equal(stats.topHolderOwners[0], 'HolderA');

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          mintAuthority: null,
          freezeAuthority: null,
          topHolders: holders,
          risks: [{ name: 'High holder concentration', level: 'danger' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const rug = await fetchRugCheckReport('SybilMintTest11111111111111111111111111pump');
    assert.ok(rug);
    assert.ok(rug.dangerRisks?.includes('High holder concentration'));
    assert.ok(rug.bundledWallets >= 4);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('checkCommonFunderCluster flags 3+ top holders funded by the same non-CEX wallet and ignores Binance hot wallet', async () => {
  const { checkCommonFunderCluster } = await import('../src/lib/feeds/liveSolanaFeed');
  const originalFetch = globalThis.fetch;
  const prevKey = process.env.HELIUS_API_KEY;
  process.env.HELIUS_API_KEY = 'test-helius-key';

  try {
    const sybilFunder = 'Gqc7LsybilFunder11111111111111111111111JbkZ';
    globalThis.fetch = (async (url: string | URL | Request) => {
      const u = String(url);
      const owner = u.split('/addresses/')[1]?.split('/')[0] || '';
      return new Response(
        JSON.stringify([
          {
            nativeTransfers: [
              { fromUserAccount: sybilFunder, toUserAccount: owner, amount: 150_000_000 },
            ],
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const flagged = await checkCommonFunderCluster('SybilClusterMint11111111111111111111pump', [
      'W111111111111111111111111111111111111111111',
      'W222222222222222222222222222222222222222222',
      'W333333333333333333333333333333333333333333',
      'W444444444444444444444444444444444444444444',
    ]);
    assert.equal(flagged.suspicious, true);
    assert.equal(flagged.sharedFunderCount, 4);
    assert.match(flagged.reason || '', /Cluster Sybil Helius/);

    // CEX hot wallet (Binance 2) must NOT trigger Sybil cluster alert
    const binanceHot = '5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9';
    globalThis.fetch = (async (url: string | URL | Request) => {
      const u = String(url);
      const owner = u.split('/addresses/')[1]?.split('/')[0] || '';
      return new Response(
        JSON.stringify([
          {
            nativeTransfers: [
              { fromUserAccount: binanceHot, toUserAccount: owner, amount: 500_000_000 },
            ],
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const cleanCex = await checkCommonFunderCluster('CleanCexMint111111111111111111111111pump', [
      'C111111111111111111111111111111111111111111',
      'C222222222222222222222222222222222222222222',
      'C333333333333333333333333333333333333333333',
    ]);
    assert.equal(cleanCex.suspicious, false);
  } finally {
    globalThis.fetch = originalFetch;
    if (prevKey === undefined) delete process.env.HELIUS_API_KEY;
    else process.env.HELIUS_API_KEY = prevKey;
  }
});

test('analyzeOhlcvMomentum flags falling-knife 1m red cascades and approves healthy uptrends', () => {
  const healthy = analyzeOhlcvMomentum([
    { time: 1, open: 100, high: 112, low: 99, close: 110, volume: 2000 },
    { time: 2, open: 110, high: 124, low: 108, close: 122, volume: 3500 },
    { time: 3, open: 122, high: 138, low: 120, close: 134, volume: 4200 },
  ]);
  assert.ok(healthy);
  assert.equal(healthy.isFallingKnife, false);
  assert.ok(healthy.last3TrendPct > 20);
  assert.equal(healthy.consecutiveRedCandles, 0);

  const knife = analyzeOhlcvMomentum([
    { time: 1, open: 100, high: 105, low: 88, close: 90, volume: 3000 },
    { time: 2, open: 90, high: 91, low: 76, close: 78, volume: 4000 },
    { time: 3, open: 78, high: 79, low: 62, close: 65, volume: 5500 },
  ]);
  assert.ok(knife);
  assert.equal(knife.isFallingKnife, true);
  assert.equal(knife.consecutiveRedCandles, 3);
  assert.ok(knife.last3TrendPct <= -20);
});

test('startPumpPortalStream recovers automatically from stalled connect timeouts and onerror drops', async () => {
  class MockWebSocket {
    url: string;
    readyState = 0;
    onopen: ((ev: Event) => void) | null = null;
    onclose: ((ev: CloseEvent) => void) | null = null;
    onerror: ((ev: Event) => void) | null = null;
    onmessage: ((ev: MessageEvent) => void) | null = null;
    sent: string[] = [];
    closed = false;

    constructor(url: string) {
      this.url = url;
      instances.push(this);
    }
    send(data: string) {
      this.sent.push(data);
    }
    close() {
      this.closed = true;
      this.readyState = 3;
    }
  }
  const instances: MockWebSocket[] = [];

  const statuses: boolean[] = [];
  const stop = startPumpPortalStream({
    onStatusChange: (c) => statuses.push(c),
    onNewToken: () => undefined,
    connectTimeoutMs: 500,
    reconnectBaseMs: 200,
    WebSocketImpl: MockWebSocket as unknown as typeof WebSocket,
  });

  try {
    assert.equal(instances.length, 1);
    // Do not fire onopen -> 500ms connectTimeout + 200ms reconnectBase should spawn instance #2
    await new Promise((r) => setTimeout(r, 820));
    assert.ok(instances.length >= 2, `expected stalled connect timeout to trigger reconnect, got ${instances.length}`);
    assert.equal(instances[0].closed, true);

    // Open the 2nd instance, then simulate an error -> reconnect should spawn instance #3
    const second = instances[instances.length - 1];
    second.readyState = 1;
    second.onopen?.(new Event('open'));
    assert.equal(statuses[statuses.length - 1], true);
    assert.ok(second.sent.some((m) => m.includes('subscribeNewToken')));

    second.onerror?.(new Event('error'));
    await new Promise((r) => setTimeout(r, 320));
    assert.ok(instances.length >= 3, `expected onerror to schedule reconnect, got ${instances.length}`);
  } finally {
    stop();
  }
});

test('fetchPoolOhlcvCandles deduplicates concurrent fetches, negative-caches empty ohlcv_list, and maps priceChange5mPct', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;

  try {
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      await new Promise((r) => setTimeout(r, 20));
      return new Response(
        JSON.stringify({ data: { attributes: { ohlcv_list: [] } } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const pool = `EmptyOhlcvPool_${Date.now()}`;
    const [a, b, c] = await Promise.all([
      fetchPoolOhlcvCandles(pool),
      fetchPoolOhlcvCandles(pool),
      fetchPoolOhlcvCandles(pool),
    ]);
    assert.deepEqual(a, []);
    assert.deepEqual(b, []);
    assert.deepEqual(c, []);

    // One initial fetch + one backoff retry on empty list within that single deduped flight = 2 calls max
    const callsAfterFirstWave = fetchCalls;
    assert.ok(callsAfterFirstWave <= 2, `expected <= 2 deduped calls, got ${callsAfterFirstWave}`);

    // Subsequent immediate calls hit the 25s negative cache (0 additional network calls)
    const d = await fetchPoolOhlcvCandles(pool);
    assert.deepEqual(d, []);
    assert.equal(fetchCalls, callsAfterFirstWave);

    // priceChange5mPct maps from DexScreener priceChange.m5 and Gecko price_change_percentage.m5
    const now = Date.now();
    const dexTok = mapDexAndGeckoToTrenchToken({
      mint: 'DeltaDexMint1111111111111111111111111111pump',
      nowMs: now,
      pair: {
        dexId: 'pumpfun',
        priceUsd: '0.00002',
        priceChange: { m5: -27.4 },
        marketCap: 20_000,
        liquidity: { usd: 8_000 },
        volume: { m5: 12_000 },
        txns: { m5: { buys: 30, sells: 25 } },
        pairCreatedAt: now - 120_000,
      },
      rug: null,
    });
    assert.equal(dexTok.priceChange5mPct, -27.4);

    const geckoTok = mapDexAndGeckoToTrenchToken({
      mint: 'DeltaGeckoMint11111111111111111111111111pump',
      nowMs: now,
      gecko: {
        id: 'solana_PoolG',
        attributes: {
          address: 'PoolG',
          name: 'GKO / SOL',
          base_token_price_usd: '0.00002',
          market_cap_usd: '16000',
          reserve_in_usd: '7000',
          price_change_percentage: { m5: '18.6' },
          volume_usd: { m5: '9000' },
          transactions: { m5: { buys: 24, sells: 10 } },
        },
      },
      rug: null,
    });
    assert.equal(geckoTok.priceChange5mPct, 18.6);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('extractRugCheckLpLockedPct évite les faux vetos PumpSwap LP 0% et getEffectiveSolPriceUsd reste calibré en temps réel', () => {
  // PumpSwap rapporte lpLockedPct=0 sans risque "LP Unlocked" -> undefined (pas de faux veto)
  assert.equal(
    extractRugCheckLpLockedPct([{ marketType: 'pump_fun_amm', lp: { lpLockedPct: 0 } }], false),
    undefined
  );

  // PumpSwap avec risque explicite "LP Unlocked" -> 0 (rejeté)
  assert.equal(
    extractRugCheckLpLockedPct([{ marketType: 'pump_fun_amm', lp: { lpLockedPct: 0 } }], true),
    0
  );

  // Raydium / Meteora avec 0% -> 0 (rejeté)
  assert.equal(
    extractRugCheckLpLockedPct([{ marketType: 'raydium', lp: { lpLockedPct: 0 } }], false),
    0
  );

  const prevPrice = getEffectiveSolPriceUsd();
  try {
    setCachedLiveSolPriceUsd(92.4);
    assert.equal(getEffectiveSolPriceUsd(), 92.4);
    setCachedLiveSolPriceUsd(NaN);
    assert.equal(getEffectiveSolPriceUsd(), 92.4);
  } finally {
    setCachedLiveSolPriceUsd(prevPrice);
  }
});

test('mapDexAndGeckoToTrenchToken normalizes false PumpSwap/pump-fun 0% lpLockedPct and fetchRugCheckReport negative-caches misses', async () => {
  const now = Date.now();
  const pumpSwapFalseZero = mapDexAndGeckoToTrenchToken({
    mint: 'PumpSwapZeroFalse111111111111111111111pump',
    nowMs: now,
    pair: {
      dexId: 'pumpswap',
      pairAddress: 'PumpSwapPoolZero',
      baseToken: { address: 'PumpSwapZeroFalse111111111111111111111pump', name: 'ZeroFalse', symbol: 'ZFL' },
      priceUsd: '0.00003',
      marketCap: 30_000,
      liquidity: { usd: 14_000 },
      volume: { m5: 10_000, h1: 35_000 },
      txns: { m5: { buys: 40, sells: 10 } },
      pairCreatedAt: now - 40 * 60_000,
    },
    rug: {
      mintAuthorityActive: false,
      freezeAuthorityActive: false,
      top10HoldersPct: 16,
      bundledWallets: 0,
      lpLockedPct: 0,
      lpUnlocked: false,
      risks: [],
      fetchedAt: now,
    },
  });
  assert.equal(pumpSwapFalseZero.lpLockedPct, undefined);
  assert.equal(pumpSwapFalseZero.lpUnlocked, false);

  assert.equal(
    extractRugCheckLpLockedPct([{ marketType: 'pump-fun', lp: { lpLockedPct: 0 } }, { marketType: 'pump_amm', lp: { lpLockedPct: 0 } }], false),
    undefined
  );

  // Per-mint miss cache avoids hammering RugCheck repeatedly on <5 holders
  const originalFetch = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = (async () => {
      calls += 1;
      return new Response(
        JSON.stringify({ topHolders: [{ pct: 50 }, { pct: 10 }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;
    const missMint = `MissCacheMint_${now}_pump`;
    assert.equal(await fetchRugCheckReport(missMint), null);
    assert.equal(await fetchRugCheckReport(missMint), null);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('computeRealNarrativeAndScore does not award +8 buy momentum bonus when sells5m > buys5m', () => {
  const netBuying = computeRealNarrativeAndScore({
    mcUsd: 20_000,
    liqUsd: 8_000,
    vol5mUsd: 6_000,
    buys5m: 20,
    sells5m: 15,
    hasOfficialX: false,
    boostsActive: 0,
    top10Pct: 16,
    bundledWallets: 0,
    mintAuth: false,
    freezeAuth: false,
    kolCount: 0,
    ageMinutes: 5,
  });
  const netSelling = computeRealNarrativeAndScore({
    mcUsd: 20_000,
    liqUsd: 8_000,
    vol5mUsd: 6_000,
    buys5m: 15,
    sells5m: 20,
    hasOfficialX: false,
    boostsActive: 0,
    top10Pct: 16,
    bundledWallets: 0,
    mintAuth: false,
    freezeAuth: false,
    kolCount: 0,
    ageMinutes: 5,
  });
  assert.ok(netBuying.narrativeScore - netSelling.narrativeScore >= 10);
});








