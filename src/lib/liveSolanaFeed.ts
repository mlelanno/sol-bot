import type { KolSignal, TrenchToken, WalletTradeEvent, WalletTradeSample } from './tradingEngine';

export const SOL_MINT = 'So11111111111111111111111111111111111111112';

export const IGNORED_MINTS = new Set([
  SOL_MINT,
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
  'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
  'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn',
  'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So',
  'bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1',
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R',
  'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
]);

export interface LiveSourceStatus {
  geckoTerminalOk: boolean;
  dexScreenerOk: boolean;
  rugCheckOk: boolean;
  pumpPortalConnected: boolean;
  heliusConfigured: boolean;
  lastSyncAt: string;
  realTokensCount: number;
  realTradesCount: number;
  note: string;
}

export interface OhlcvCandle {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface RugCheckTopHolder {
  address?: string;
  owner?: string;
  pct?: number;
  uiAmount?: number;
  insider?: boolean;
}

export interface RugCheckSummary {
  mintAuthorityActive: boolean;
  freezeAuthorityActive: boolean;
  top10HoldersPct: number;
  bundledWallets: number;
  risks: string[];
  fetchedAt: number;
}

export interface GeckoPoolRaw {
  id: string;
  attributes: {
    address: string;
    name: string;
    pool_created_at?: string;
    base_token_price_usd?: string;
    fdv_usd?: string;
    market_cap_usd?: string | null;
    reserve_in_usd?: string;
    volume_usd?: { m5?: string; h1?: string };
    transactions?: {
      m5?: { buys?: number; sells?: number; buyers?: number; sellers?: number; unique_traders?: number };
    };
  };
  relationships?: {
    base_token?: { data?: { id?: string } };
    dex?: { data?: { id?: string } };
  };
}

export interface DexPairRaw {
  chainId?: string;
  dexId?: string;
  url?: string;
  pairAddress?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  priceUsd?: string;
  txns?: { m5?: { buys?: number; sells?: number } };
  volume?: { m5?: number; h1?: number };
  liquidity?: { usd?: number };
  fdv?: number;
  marketCap?: number;
  pairCreatedAt?: number;
  boosts?: { active?: number };
  info?: {
    socials?: Array<{ type?: string; url?: string }>;
    websites?: Array<{ url?: string }>;
  };
}

export interface GeckoTradeRaw {
  id: string;
  attributes: {
    block_timestamp?: string;
    tx_hash?: string;
    tx_from_address?: string;
    kind?: 'buy' | 'sell';
    from_token_address?: string;
    to_token_address?: string;
    from_token_amount?: string;
    to_token_amount?: string;
    volume_in_usd?: string;
    price_to_in_usd?: string;
    price_from_in_usd?: string;
  };
}

/**
 * Direct TypeScript port of core/risk_scanner.py from mlelanno/sol-bot:
 * Excludes the #1 LP/Bonding Curve account, sums the next 10 holders,
 * and flags clusters of >= 4 wallets holding nearly identical (>= 0.4% supply, ±1.5%) amounts.
 */
export function analyzeRugCheckHolders(topHolders: RugCheckTopHolder[]): {
  top10HoldersPct: number;
  bundledWallets: number;
} {
  const valid = (topHolders || [])
    .map((h) => Number(h.pct ?? 0))
    .filter((pct) => Number.isFinite(pct) && pct > 0)
    .sort((a, b) => b - a);

  if (valid.length < 2) {
    return { top10HoldersPct: 0, bundledWallets: 0 };
  }

  // Exclude index 0 (Bonding Curve / Raydium / PumpSwap LP holding 20-85% of supply)
  const nonLpTop10 = valid.slice(1, 11);
  const top10HoldersPct = Number(
    nonLpTop10.reduce((sum, p) => sum + p, 0).toFixed(1)
  );

  let bundledWallets = 0;
  for (let i = 0; i < nonLpTop10.length; i++) {
    const basePct = nonLpTop10[i];
    if (basePct < 0.4) continue;
    const similar = nonLpTop10.filter(
      (x) => Math.abs(x - basePct) / basePct <= 0.015
    ).length;
    if (similar >= 4 && similar > bundledWallets) {
      bundledWallets = similar;
    }
  }

  return { top10HoldersPct, bundledWallets };
}

export function parseGeckoSwapTrade(
  raw: GeckoTradeRaw,
  poolMeta: { mint: string; ticker: string; mcUsd: number; ageMinutes: number },
  walletDirectory: Map<string, { address: string; name: string }>,
  tier1Addresses: Set<string>
): WalletTradeEvent | null {
  const attr = raw?.attributes;
  if (!attr?.tx_from_address || !attr.kind) return null;

  const addr = attr.tx_from_address.trim();
  const known = walletDirectory.get(addr);
  const isBuy = attr.kind === 'buy';

  let solAmount = 0;
  if (attr.from_token_address === SOL_MINT) {
    solAmount = Number(attr.from_token_amount || 0);
  } else if (attr.to_token_address === SOL_MINT) {
    solAmount = Number(attr.to_token_amount || 0);
  } else {
    const volUsd = Number(attr.volume_in_usd || 0);
    const defaultSolUsd = Number(process.env.SOL_PRICE_USD || 185) || 185;
    const solPrice = Number(attr.price_to_in_usd || attr.price_from_in_usd || defaultSolUsd);
    solAmount = solPrice > 10 ? volUsd / solPrice : volUsd / defaultSolUsd;
  }

  if (!Number.isFinite(solAmount) || solAmount <= 0.005) return null;

  return {
    id: `live-${attr.tx_hash || raw.id}`,
    walletAddress: addr,
    walletName: known ? known.name : `${addr.slice(0, 4)}...${addr.slice(-4)}`,
    side: isBuy ? 'BUY' : 'SELL',
    solAmount: Number(solAmount.toFixed(2)),
    mint: poolMeta.mint,
    ticker: poolMeta.ticker,
    mcUsd: poolMeta.mcUsd,
    ageMinutes: poolMeta.ageMinutes,
    timestamp: attr.block_timestamp || new Date().toISOString(),
    isTier1: Boolean(known) || tier1Addresses.has(addr),
  };
}

export function normalizeLaunchpad(dexId: string | undefined, mint: string): TrenchToken['launchpad'] {
  const d = (dexId || '').toLowerCase();
  if (d.includes('pump') || mint.endsWith('pump')) return 'pump.fun';
  if (d.includes('raydium')) return 'raydium';
  return 'other';
}

export function computeRealNarrativeAndScore(params: {
  mcUsd: number;
  liqUsd: number;
  vol5mUsd: number;
  buys5m: number;
  sells5m: number;
  hasOfficialX: boolean;
  boostsActive: number;
  top10Pct: number;
  bundledWallets: number;
  mintAuth: boolean;
  freezeAuth: boolean;
  kolCount: number;
  ageMinutes: number;
}): { narrativeScore: number; agentScore: number } {
  let nar = 8;
  if (params.hasOfficialX) nar += 14;
  if (params.boostsActive > 0) nar += Math.min(8, 3 + Math.floor(params.boostsActive / 10));
  if (params.buys5m >= 40 && params.buys5m > params.sells5m) nar += 11;
  else if (params.buys5m >= 15 && params.buys5m >= params.sells5m * 0.9) nar += 7;
  else if (params.buys5m >= 6) nar += 3;
  if (params.vol5mUsd >= 15000) nar += 5;
  else if (params.vol5mUsd >= 5000) nar += 3;
  if (params.sells5m > params.buys5m * 1.45 && params.sells5m >= 10) nar -= 8;

  const narrativeScore = Math.max(0, Math.min(45, Math.round(nar)));

  let score = narrativeScore;
  if (params.mcUsd >= 12000 && params.mcUsd <= 120000) score += 16;
  else if (params.mcUsd >= 8000) score += 10;

  if (params.liqUsd >= 12000) score += 14;
  else if (params.liqUsd >= 5000) score += 9;
  else if (params.liqUsd >= 2500) score += 4;

  if (params.ageMinutes <= 10) score += 10;
  else if (params.ageMinutes <= 30) score += 5;

  if (params.kolCount >= 2) score += 15;
  else if (params.kolCount === 1) score += 9;

  if (params.mintAuth || params.freezeAuth) score -= 35;
  if (params.bundledWallets >= 4) score -= 28;
  if (params.top10Pct > 25) score -= 20;

  return {
    narrativeScore,
    agentScore: Math.max(0, Math.min(100, Math.round(score))),
  };
}

export function mapDexAndGeckoToTrenchToken(params: {
  mint: string;
  pair?: DexPairRaw;
  gecko?: GeckoPoolRaw;
  rug?: RugCheckSummary | null;
  kolSignals?: KolSignal[];
  nowMs?: number;
}): TrenchToken {
  const nowMs = params.nowMs ?? Date.now();
  const pair = params.pair;
  const gecko = params.gecko;
  const ga = gecko?.attributes;

  const createdMs =
    pair?.pairCreatedAt ||
    (ga?.pool_created_at ? Date.parse(ga.pool_created_at) : nowMs - 60_000);
  const ageMinutes = Number(Math.max(0.2, (nowMs - createdMs) / 60_000).toFixed(1));

  const priceUsd = Number(pair?.priceUsd || ga?.base_token_price_usd || 0);
  const mcUsd = Math.round(
    Number(pair?.marketCap || pair?.fdv || ga?.market_cap_usd || ga?.fdv_usd || 0)
  );
  const liqUsd = Math.round(
    Number(pair?.liquidity?.usd || ga?.reserve_in_usd || 0)
  );
  const vol5mUsd = Math.round(
    Number(pair?.volume?.m5 || ga?.volume_usd?.m5 || 0)
  );
  const buys5m = Number(pair?.txns?.m5?.buys ?? ga?.transactions?.m5?.buys ?? 0);
  const sells5m = Number(pair?.txns?.m5?.sells ?? ga?.transactions?.m5?.sells ?? 0);
  const uniqueTraders5m = Number(ga?.transactions?.m5?.unique_traders ?? buys5m + sells5m);

  const socials = pair?.info?.socials || [];
  const xSocial = socials.find(
    (s) =>
      s.type?.toLowerCase() === 'twitter' ||
      (s.url || '').includes('x.com') ||
      (s.url || '').includes('twitter.com')
  );
  const hasOfficialX = Boolean(xSocial?.url);
  const boostsActive = Number(pair?.boosts?.active ?? 0);

  const dexId = pair?.dexId || gecko?.relationships?.dex?.data?.id || 'pumpfun';
  const rawName = pair?.baseToken?.name || (ga?.name ? ga.name.split('/')[0].trim() : params.mint.slice(0, 6));
  const rawTicker = pair?.baseToken?.symbol || rawName.slice(0, 10);

  const rug = params.rug;
  const top10HoldersPct = rug ? rug.top10HoldersPct : 19.5;
  const bundledWallets = rug ? rug.bundledWallets : 0;
  const mintAuthorityActive = rug ? rug.mintAuthorityActive : false;
  const freezeAuthorityActive = rug ? rug.freezeAuthorityActive : false;

  const kolSignals = params.kolSignals || [];
  const { narrativeScore, agentScore } = computeRealNarrativeAndScore({
    mcUsd,
    liqUsd,
    vol5mUsd,
    buys5m,
    sells5m,
    hasOfficialX,
    boostsActive,
    top10Pct: top10HoldersPct,
    bundledWallets,
    mintAuth: mintAuthorityActive,
    freezeAuth: freezeAuthorityActive,
    kolCount: kolSignals.length,
    ageMinutes,
  });

  const xSummaryParts: string[] = [];
  if (hasOfficialX) xSummaryParts.push('Lien X officiel vérifié');
  else xSummaryParts.push('Pas de lien X DexScreener');
  xSummaryParts.push(`${buys5m} achats / ${sells5m} ventes (5m)`);
  if (boostsActive > 0) xSummaryParts.push(`${boostsActive} boosts actifs`);

  return {
    mint: params.mint,
    ticker: rawTicker.slice(0, 12),
    name: rawName.slice(0, 32),
    launchpad: normalizeLaunchpad(dexId, params.mint),
    dexId,
    poolAddress: pair?.pairAddress || ga?.address,
    dexUrl: pair?.url || `https://dexscreener.com/solana/${params.mint}`,
    ageMinutes,
    priceUsd,
    marketCapUsd: mcUsd,
    liquidityUsd: liqUsd,
    volume5mUsd: vol5mUsd,
    buys5m,
    sells5m,
    top10HoldersPct,
    bundledWallets,
    mintAuthorityActive,
    freezeAuthorityActive,
    narrativeScore,
    kolSignals,
    twitterPulse: {
      mentions5m: buys5m + (hasOfficialX ? 12 : 0) + Math.min(15, boostsActive),
      smartFollowers: kolSignals.length + (hasOfficialX ? 1 : 0),
      caPosted: hasOfficialX,
      hasOfficialX,
      xUrl: xSocial?.url,
      boostsActive,
      uniqueTraders5m,
      catalystSummary: xSummaryParts.join(' · '),
    },
    agentScore,
    discoveredAt: createdMs,
    isLive: true,
    rugChecked: Boolean(rug),
  };
}

// ── Network Fetchers (Cached + Timeout Protected) ─────────────────────────────

const rugCache = new Map<string, RugCheckSummary>();
const pumpPortalBuffer: Array<{ mint: string; ticker: string; name: string; mcUsd: number; createdAt: number }> = [];
let geckoPoolsCache: { fetchedAt: number; pools: GeckoPoolRaw[] } | null = null;
let geckoTradesCache: { fetchedAt: number; trades: WalletTradeEvent[] } | null = null;

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 5000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'TrenchDesk-Quant/2.0',
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as T & { status?: { error_code?: number } };
    if (json && typeof json === 'object' && 'status' in json && json.status?.error_code === 429) {
      return null;
    }
    return json;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchRugCheckReport(mint: string): Promise<RugCheckSummary | null> {
  const cached = rugCache.get(mint);
  if (cached && Date.now() - cached.fetchedAt < 90_000) {
    return cached;
  }

  const data = await fetchJsonWithTimeout<{
    mintAuthority?: string | null;
    freezeAuthority?: string | null;
    topHolders?: RugCheckTopHolder[];
    risks?: Array<{ name?: string; level?: string }>;
  }>(`https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(mint)}/report`, 4500);

  if (!data) return null;

  const { top10HoldersPct, bundledWallets } = analyzeRugCheckHolders(data.topHolders || []);
  const summary: RugCheckSummary = {
    mintAuthorityActive: Boolean(data.mintAuthority),
    freezeAuthorityActive: Boolean(data.freezeAuthority),
    top10HoldersPct,
    bundledWallets,
    risks: (data.risks || []).map((r) => String(r.name || '')).filter(Boolean).slice(0, 4),
    fetchedAt: Date.now(),
  };

  rugCache.set(mint, summary);
  if (rugCache.size > 200) {
    const firstKey = rugCache.keys().next().value;
    if (firstKey) rugCache.delete(firstKey);
  }
  return summary;
}

export async function fetchLiveTokenPrices(
  mints: string[]
): Promise<Map<string, { priceUsd: number; marketCapUsd: number; liquidityUsd: number }>> {
  const out = new Map<string, { priceUsd: number; marketCapUsd: number; liquidityUsd: number }>();
  if (mints.length === 0) return out;

  const unique = Array.from(new Set(mints)).slice(0, 30);
  const pairs = await fetchJsonWithTimeout<DexPairRaw[]>(
    `https://api.dexscreener.com/tokens/v1/solana/${unique.join(',')}`,
    5000
  );
  if (!Array.isArray(pairs)) return out;

  for (const pair of pairs) {
    const mint = pair.baseToken?.address;
    if (!mint) continue;
    const priceUsd = Number(pair.priceUsd || 0);
    const marketCapUsd = Math.round(Number(pair.marketCap || pair.fdv || 0));
    const liquidityUsd = Math.round(Number(pair.liquidity?.usd || 0));
    if (priceUsd <= 0) continue;

    const existing = out.get(mint);
    if (!existing || liquidityUsd > existing.liquidityUsd) {
      out.set(mint, { priceUsd, marketCapUsd, liquidityUsd });
    }
  }
  return out;
}

const ohlcvCache = new Map<string, { fetchedAt: number; candles: OhlcvCandle[] }>();

export async function fetchPoolOhlcvCandles(poolAddress: string): Promise<OhlcvCandle[]> {
  if (!poolAddress) return [];
  const cached = ohlcvCache.get(poolAddress);
  if (cached && Date.now() - cached.fetchedAt < 35_000) {
    return cached.candles;
  }

  const url = `https://api.geckoterminal.com/api/v2/networks/solana/pools/${encodeURIComponent(poolAddress)}/ohlcv/minute?aggregate=1&limit=36`;
  let res = await fetchJsonWithTimeout<{
    data?: { attributes?: { ohlcv_list?: number[][] } };
  }>(url, 4500);

  if (!res?.data?.attributes?.ohlcv_list?.length) {
    await new Promise((r) => setTimeout(r, 750));
    res = await fetchJsonWithTimeout<{
      data?: { attributes?: { ohlcv_list?: number[][] } };
    }>(url, 4500);
  }

  const rawList = res?.data?.attributes?.ohlcv_list || [];
  const candles: OhlcvCandle[] = rawList
    .filter((row) => Array.isArray(row) && row.length >= 6)
    .map((row) => ({
      time: Number(row[0]),
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      volume: Number(row[5]),
    }))
    .filter((c) => Number.isFinite(c.open) && Number.isFinite(c.close) && c.close > 0)
    .sort((a, b) => a.time - b.time);

  if (candles.length > 0) {
    ohlcvCache.set(poolAddress, { fetchedAt: Date.now(), candles });
    if (ohlcvCache.size > 60) {
      const oldest = ohlcvCache.keys().next().value;
      if (oldest) ohlcvCache.delete(oldest);
    }
    return candles;
  }
  return cached?.candles || [];
}

export async function fetchSingleLiveToken(
  mint: string,
  kolSignals: KolSignal[] = []
): Promise<TrenchToken | null> {
  if (!mint || IGNORED_MINTS.has(mint)) return null;
  const [pairs, rug] = await Promise.all([
    fetchJsonWithTimeout<DexPairRaw[]>(
      `https://api.dexscreener.com/tokens/v1/solana/${encodeURIComponent(mint)}`,
      4500
    ),
    fetchRugCheckReport(mint),
  ]);
  if (!Array.isArray(pairs) || pairs.length === 0) return null;
  const bestPair = [...pairs].sort(
    (a, b) => Number(b.liquidity?.usd || 0) - Number(a.liquidity?.usd || 0)
  )[0];
  if (!bestPair) return null;
  const mapped = mapDexAndGeckoToTrenchToken({
    mint,
    pair: bestPair,
    rug,
    kolSignals,
  });
  return mapped.priceUsd > 0 ? mapped : null;
}

export async function fetchLiveMarketSnapshot(params: {
  walletDirectory: Map<string, { address: string; name: string }>;
  tier1Addresses: Set<string>;
  existingSignalsByMint: Map<string, KolSignal[]>;
}): Promise<{
  tokens: TrenchToken[];
  trades: WalletTradeEvent[];
  status: Omit<LiveSourceStatus, 'pumpPortalConnected' | 'heliusConfigured'>;
}> {
  const now = Date.now();
  const useCachedPools = Boolean(geckoPoolsCache && now - geckoPoolsCache.fetchedAt < 35_000);

  const [gtNew1, gtTrending, dsProfiles, dsBoosts] = await Promise.all([
    useCachedPools
      ? Promise.resolve(null)
      : fetchJsonWithTimeout<{ data?: GeckoPoolRaw[] }>(
          'https://api.geckoterminal.com/api/v2/networks/solana/new_pools?page=1',
          5500
        ),
    useCachedPools
      ? Promise.resolve(null)
      : fetchJsonWithTimeout<{ data?: GeckoPoolRaw[] }>(
          'https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=1',
          5500
        ),
    fetchJsonWithTimeout<Array<{ chainId?: string; tokenAddress?: string }>>(
      'https://api.dexscreener.com/token-profiles/latest/v1',
      5000
    ),
    fetchJsonWithTimeout<Array<{ chainId?: string; tokenAddress?: string }>>(
      'https://api.dexscreener.com/token-boosts/latest/v1',
      5000
    ),
  ]);

  const freshPools = [...(gtNew1?.data || []), ...(gtTrending?.data || [])];
  if (freshPools.length > 0) {
    geckoPoolsCache = { fetchedAt: now, pools: freshPools };
  }
  const activePools = freshPools.length > 0 ? freshPools : geckoPoolsCache?.pools || [];

  const geckoOk = activePools.length > 0;
  const geckoByMint = new Map<string, GeckoPoolRaw>();

  for (const pool of activePools) {
    const rawId = pool.relationships?.base_token?.data?.id || '';
    const mint = rawId.replace(/^solana_/, '');
    if (!mint || IGNORED_MINTS.has(mint)) continue;
    const prev = geckoByMint.get(mint);
    const prevLiq = Number(prev?.attributes?.reserve_in_usd || 0);
    const curLiq = Number(pool.attributes?.reserve_in_usd || 0);
    if (!prev || curLiq > prevLiq) {
      geckoByMint.set(mint, pool);
    }
  }

  const candidateMints = new Set<string>();

  // Prioritize PumpPortal WS new tokens captured recently
  const recentCutoff = Date.now() - 12 * 60_000;
  for (const pp of pumpPortalBuffer) {
    if (pp.createdAt >= recentCutoff && !IGNORED_MINTS.has(pp.mint)) {
      candidateMints.add(pp.mint);
    }
  }

  // Add GeckoTerminal new & active pools (always include fresh new_pools)
  for (const [mint, pool] of geckoByMint.entries()) {
    const fdv = Number(pool.attributes?.fdv_usd || 0);
    const buys = Number(pool.attributes?.transactions?.m5?.buys || 0);
    if (fdv >= 1000 || buys >= 1) {
      candidateMints.add(mint);
    }
    if (candidateMints.size >= 24) break;
  }

  // Add fresh Solana profiles & boosts from DexScreener
  for (const item of [...(dsProfiles || []), ...(dsBoosts || [])]) {
    if (item?.chainId === 'solana' && item.tokenAddress && !IGNORED_MINTS.has(item.tokenAddress)) {
      candidateMints.add(item.tokenAddress);
    }
    if (candidateMints.size >= 30) break;
  }

  const mintList = Array.from(candidateMints).slice(0, 30);
  const dexPairsByMint = new Map<string, DexPairRaw>();
  let dexOk = false;

  if (mintList.length > 0) {
    const batchPairs = await fetchJsonWithTimeout<DexPairRaw[]>(
      `https://api.dexscreener.com/tokens/v1/solana/${mintList.join(',')}`,
      5500
    );
    if (Array.isArray(batchPairs)) {
      dexOk = batchPairs.length > 0;
      for (const pair of batchPairs) {
        const m = pair.baseToken?.address;
        if (!m || IGNORED_MINTS.has(m)) continue;
        const prev = dexPairsByMint.get(m);
        const prevLiq = Number(prev?.liquidity?.usd || 0);
        const curLiq = Number(pair.liquidity?.usd || 0);
        if (!prev || curLiq > prevLiq) {
          dexPairsByMint.set(m, pair);
        }
      }
    }
  }

  // Select top active pools/mints for RugCheck + live trade tape
  const allDiscoveredMints = Array.from(
    new Set([...geckoByMint.keys(), ...dexPairsByMint.keys()])
  ).filter((m) => !IGNORED_MINTS.has(m));

  const rankedForEnrich = allDiscoveredMints
    .map((mint) => {
      const pair = dexPairsByMint.get(mint);
      const gecko = geckoByMint.get(mint);
      const mc = Number(pair?.marketCap || pair?.fdv || gecko?.attributes?.fdv_usd || 0);
      const buys = Number(pair?.txns?.m5?.buys ?? gecko?.attributes?.transactions?.m5?.buys ?? 0);
      const liq = Number(pair?.liquidity?.usd || gecko?.attributes?.reserve_in_usd || 0);
      const created =
        pair?.pairCreatedAt ||
        (gecko?.attributes?.pool_created_at ? Date.parse(gecko.attributes.pool_created_at) : Date.now());
      const ageMin = Math.max(0.1, (Date.now() - created) / 60_000);
      const scoreHint = (ageMin <= 10 ? 55 : ageMin <= 20 ? 25 : 5) + Math.min(35, buys) + (mc >= 6000 ? 15 : 0) + (liq >= 3000 ? 10 : 0);
      return { mint, scoreHint, ageMin, liq, mc };
    })
    .filter((x) => x.mc >= 1000)
    .sort((a, b) => b.scoreHint - a.scoreHint)
    .slice(0, 14);

  // RugCheck enrichment (top 8 candidates in parallel)
  const rugTargetMints = rankedForEnrich.slice(0, 8).map((x) => x.mint);
  const rugResults = await Promise.all(rugTargetMints.map((m) => fetchRugCheckReport(m)));
  const rugByMint = new Map<string, RugCheckSummary | null>();
  let rugOk = false;
  rugTargetMints.forEach((m, idx) => {
    const r = rugResults[idx];
    if (r) rugOk = true;
    rugByMint.set(m, r);
  });

  // Live on-chain swap tape from top 2 active GeckoTerminal pools (cached 35s to avoid 429 rate limits)
  const liveTrades: WalletTradeEvent[] = [];
  if (geckoTradesCache && Date.now() - geckoTradesCache.fetchedAt < 35_000 && geckoTradesCache.trades.length > 0) {
    liveTrades.push(...geckoTradesCache.trades);
  } else {
    const poolsForTrades = rankedForEnrich
      .map((x) => ({
        mint: x.mint,
        gecko: geckoByMint.get(x.mint),
        pair: dexPairsByMint.get(x.mint),
        ageMin: x.ageMin,
        mc: x.mc,
      }))
      .filter((x) => Boolean(x.gecko?.attributes?.address || x.pair?.pairAddress))
      .sort((a, b) => Number(Boolean(b.gecko?.attributes?.address)) - Number(Boolean(a.gecko?.attributes?.address)))
      .slice(0, 2);

    for (const item of poolsForTrades) {
      const poolAddr = item.gecko?.attributes?.address || item.pair?.pairAddress;
      if (!poolAddr) continue;
      const res = await fetchJsonWithTimeout<{ data?: GeckoTradeRaw[] }>(
        `https://api.geckoterminal.com/api/v2/networks/solana/pools/${poolAddr}/trades`,
        4500
      );
      const ticker =
        item.pair?.baseToken?.symbol ||
        item.gecko?.attributes?.name?.split('/')[0]?.trim() ||
        item.mint.slice(0, 6);
      for (const raw of (res?.data || []).slice(0, 12)) {
        const parsed = parseGeckoSwapTrade(
          raw,
          { mint: item.mint, ticker, mcUsd: item.mc, ageMinutes: Number(item.ageMin.toFixed(1)) },
          params.walletDirectory,
          params.tier1Addresses
        );
        if (parsed) liveTrades.push(parsed);
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    liveTrades.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
    if (liveTrades.length > 0) {
      geckoTradesCache = { fetchedAt: Date.now(), trades: liveTrades };
    } else if (geckoTradesCache?.trades?.length) {
      liveTrades.push(...geckoTradesCache.trades);
    }
  }

  // Attach real KOL signals discovered from live pool trades matching smart_wallets.json
  const signalsByMint = new Map<string, KolSignal[]>();
  for (const [m, sigs] of params.existingSignalsByMint.entries()) {
    signalsByMint.set(m, [...sigs]);
  }
  for (const tr of liveTrades) {
    if (tr.side === 'BUY' && params.walletDirectory.has(tr.walletAddress)) {
      const list = signalsByMint.get(tr.mint) || [];
      if (!list.some((s) => s.wallet === tr.walletAddress)) {
        list.push({
          wallet: tr.walletAddress,
          name: tr.walletName,
          solSpent: tr.solAmount,
          fromJ7Tracker: params.tier1Addresses.has(tr.walletAddress),
        });
        signalsByMint.set(tr.mint, list);
      }
    }
  }

  const nowMs = Date.now();
  const tokens: TrenchToken[] = rankedForEnrich
    .map((item) =>
      mapDexAndGeckoToTrenchToken({
        mint: item.mint,
        pair: dexPairsByMint.get(item.mint),
        gecko: geckoByMint.get(item.mint),
        rug: rugByMint.get(item.mint),
        kolSignals: signalsByMint.get(item.mint),
        nowMs,
      })
    )
    .filter((t) => t.priceUsd > 0 && t.marketCapUsd > 0)
    .sort((a, b) => a.ageMinutes - b.ageMinutes);

  return {
    tokens,
    trades: liveTrades.slice(0, 40),
    status: {
      geckoTerminalOk: geckoOk,
      dexScreenerOk: dexOk,
      rugCheckOk: rugOk,
      lastSyncAt: new Date().toISOString(),
      realTokensCount: tokens.length,
      realTradesCount: liveTrades.length,
      note: geckoOk || dexOk
        ? `Flux réel actif : ${tokens.length} tokens live (GeckoTerminal + DexScreener + RugCheck)`
        : 'APIs marché momentanément injoignables',
    },
  };
}

export async function fetchLiveWalletSwapsFromRpc(
  address: string,
  rpcUrl: string
): Promise<{ samples: WalletTradeSample[]; source: 'live-rpc' | 'local-index'; note?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const sigResp = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getSignaturesForAddress',
        params: [address, { limit: 20 }],
      }),
    });
    if (!sigResp.ok) {
      return { samples: [], source: 'local-index', note: `Solana RPC HTTP ${sigResp.status}` };
    }
    const sigJson = (await sigResp.json()) as {
      result?: Array<{ signature: string; blockTime?: number; err?: unknown }>;
    };
    const okSigs = (sigJson.result || []).filter((s) => !s.err).slice(0, 6);
    if (okSigs.length === 0) {
      return {
        samples: [],
        source: 'live-rpc',
        note: 'Aucune transaction réussie récente (ou spam/arb échoués uniquement sur RPC public).',
      };
    }

    const txBodies = await Promise.all(
      okSigs.map(async (s) => {
        try {
          const r = await fetch(rpcUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              method: 'getTransaction',
              params: [s.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }],
            }),
          });
          if (!r.ok) return null;
          return (await r.json()) as {
            result?: {
              blockTime?: number;
              transaction?: { message?: { accountKeys?: Array<string | { pubkey?: string }> } };
              meta?: {
                preBalances?: number[];
                postBalances?: number[];
                preTokenBalances?: Array<{ owner?: string; mint?: string; uiTokenAmount?: { uiAmount?: number | null } }>;
                postTokenBalances?: Array<{ owner?: string; mint?: string; uiTokenAmount?: { uiAmount?: number | null } }>;
              };
            };
          };
        } catch {
          return null;
        }
      })
    );

    const samples: WalletTradeSample[] = [];
    const mintToLookup = new Set<string>();

    for (const tx of txBodies) {
      const res = tx?.result;
      const meta = res?.meta;
      if (!res || !meta) continue;
      const keys = (res.transaction?.message?.accountKeys || []).map((k) =>
        typeof k === 'string' ? k : k?.pubkey || ''
      );
      const idx = keys.indexOf(address);
      const solDelta =
        idx >= 0 && meta.preBalances && meta.postBalances
          ? (meta.postBalances[idx] - meta.preBalances[idx]) / 1e9
          : 0;

      const preTok = new Map<string, number>();
      for (const b of meta.preTokenBalances || []) {
        if (b.owner === address && b.mint && !IGNORED_MINTS.has(b.mint)) {
          preTok.set(b.mint, Number(b.uiTokenAmount?.uiAmount ?? 0));
        }
      }
      const postTok = new Map<string, number>();
      for (const b of meta.postTokenBalances || []) {
        if (b.owner === address && b.mint && !IGNORED_MINTS.has(b.mint)) {
          postTok.set(b.mint, Number(b.uiTokenAmount?.uiAmount ?? 0));
        }
      }

      for (const m of new Set([...preTok.keys(), ...postTok.keys()])) {
        const diff = (postTok.get(m) ?? 0) - (preTok.get(m) ?? 0);
        if (Math.abs(diff) > 0) {
          mintToLookup.add(m);
          const isBuy = diff > 0;
          const absSol = Number(Math.abs(solDelta).toFixed(3));
          samples.push({
            mint: m,
            ticker: `${m.slice(0, 4)}...${m.slice(-4)}`,
            buySol: isBuy ? absSol : 0,
            sellSol: isBuy ? 0 : absSol,
            holdSeconds: 120,
            isRug: false,
            timestamp: res.blockTime ? new Date(res.blockTime * 1000).toISOString() : new Date().toISOString(),
          });
        }
      }
    }

    // Enrich token tickers cleanly from DexScreener
    if (mintToLookup.size > 0) {
      const pairs = await fetchJsonWithTimeout<DexPairRaw[]>(
        `https://api.dexscreener.com/tokens/v1/solana/${Array.from(mintToLookup).slice(0, 20).join(',')}`,
        4000
      );
      if (Array.isArray(pairs)) {
        const symMap = new Map<string, string>();
        for (const p of pairs) {
          if (p.baseToken?.address && p.baseToken?.symbol) {
            symMap.set(p.baseToken.address, p.baseToken.symbol);
          }
        }
        for (const s of samples) {
          const sym = symMap.get(s.mint);
          if (sym) s.ticker = sym;
        }
      }
    }

    return { samples, source: 'live-rpc' };
  } catch {
    return { samples: [], source: 'local-index', note: 'RPC timeout' };
  } finally {
    clearTimeout(timer);
  }
}

export function startPumpPortalStream(options: {
  onStatusChange: (connected: boolean) => void;
  onNewToken: (ev: {
    mint: string;
    ticker: string;
    name: string;
    mcUsd: number;
    traderPublicKey?: string;
    solAmount?: number;
    signature?: string;
  }) => void;
  onAccountTrade?: (ev: { wallet: string; mint: string; side: 'BUY' | 'SELL'; solAmount: number }) => void;
  trackedKeys?: string[];
  pumpPortalApiKey?: string;
}): () => void {
  let closedByCaller = false;
  let ws: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  const connect = () => {
    if (closedByCaller) return;
    try {
      const url = options.pumpPortalApiKey
        ? `wss://pumpportal.fun/api/data?api-key=${encodeURIComponent(options.pumpPortalApiKey)}`
        : 'wss://pumpportal.fun/api/data';
      ws = new WebSocket(url);

      ws.onopen = () => {
        options.onStatusChange(true);
        ws?.send(JSON.stringify({ method: 'subscribeNewToken' }));
        if (options.pumpPortalApiKey && options.trackedKeys && options.trackedKeys.length > 0) {
          for (let i = 0; i < Math.min(500, options.trackedKeys.length); i += 100) {
            ws?.send(
              JSON.stringify({
                method: 'subscribeAccountTrade',
                keys: options.trackedKeys.slice(i, i + 100),
              })
            );
          }
        }
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(String(event.data || '{}')) as Record<string, unknown>;
          if (data.txType === 'create' && typeof data.mint === 'string') {
            const mcSol = Number(data.marketCapSol || 28);
            const solUsd = Number(process.env.SOL_PRICE_USD || 185) || 185;
            const entry = {
              mint: data.mint,
              ticker: String(data.symbol || data.mint.slice(0, 6)),
              name: String(data.name || 'Pump.fun Launch'),
              mcUsd: Math.round(mcSol * solUsd),
              traderPublicKey: typeof data.traderPublicKey === 'string' ? data.traderPublicKey : undefined,
              solAmount: Number(data.solAmount || 0),
              signature: typeof data.signature === 'string' ? data.signature : undefined,
              createdAt: Date.now(),
            };
            pumpPortalBuffer.unshift(entry);
            if (pumpPortalBuffer.length > 40) pumpPortalBuffer.pop();
            options.onNewToken(entry);
          } else if (
            (data.txType === 'buy' || data.txType === 'sell') &&
            typeof data.mint === 'string' &&
            typeof data.traderPublicKey === 'string' &&
            options.onAccountTrade
          ) {
            options.onAccountTrade({
              wallet: data.traderPublicKey,
              mint: data.mint,
              side: data.txType === 'buy' ? 'BUY' : 'SELL',
              solAmount: Number(data.solAmount || 0),
            });
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        options.onStatusChange(false);
        if (!closedByCaller) {
          reconnectTimer = setTimeout(connect, 10_000);
        }
      };

      ws.onerror = () => {
        options.onStatusChange(false);
      };
    } catch {
      options.onStatusChange(false);
      if (!closedByCaller) {
        reconnectTimer = setTimeout(connect, 15_000);
      }
    }
  };

  connect();

  return () => {
    closedByCaller = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    try {
      ws?.close();
    } catch {
      // Ignore
    }
  };
}
