import {
  classifyTerminalToken,
  cloneTerminalFilters,
  isPumpEcosystemPool,
  type KolSignal,
  type TerminalFiltersConfig,
  type TrenchToken,
  type WalletTradeEvent,
  type WalletTradeSample,
} from '../engines/tradingEngine';
import {
  fetchOnChainPumpMintSafetyAudit,
  type OnChainMintSafetyAudit,
} from './onChainPoolPrice';

export const SOL_MINT = 'So11111111111111111111111111111111111111112';

const DEFAULT_FALLBACK_SOL_USD = 85;
let cachedLiveSolUsd: { price: number; fetchedAt: number } | null = null;
let inFlightSolPriceFetch: Promise<number> | null = null;

export function setCachedLiveSolPriceUsd(price: number, nowMs = Date.now()): void {
  if (Number.isFinite(price) && price >= 10 && price <= 1000) {
    cachedLiveSolUsd = { price: Number(price.toFixed(2)), fetchedAt: nowMs };
  }
}

export function getEffectiveSolPriceUsd(): number {
  const envVal = Number(process.env.SOL_PRICE_USD || 0);
  if (Number.isFinite(envVal) && envVal >= 10 && envVal <= 1000) {
    return envVal;
  }
  if (cachedLiveSolUsd && cachedLiveSolUsd.price >= 10 && cachedLiveSolUsd.price <= 1000) {
    return cachedLiveSolUsd.price;
  }
  return DEFAULT_FALLBACK_SOL_USD;
}

export async function refreshLiveSolUsdPrice(force = false): Promise<number> {
  const envVal = Number(process.env.SOL_PRICE_USD || 0);
  if (Number.isFinite(envVal) && envVal >= 10 && envVal <= 1000) {
    return envVal;
  }
  const now = Date.now();
  if (!force && cachedLiveSolUsd && now - cachedLiveSolUsd.fetchedAt < 60_000) {
    return cachedLiveSolUsd.price;
  }
  if (inFlightSolPriceFetch) {
    return inFlightSolPriceFetch;
  }
  inFlightSolPriceFetch = (async () => {
    try {
      const pairs = await fetchJsonWithTimeout<DexPairRaw[]>(
        `https://api.dexscreener.com/tokens/v1/solana/${SOL_MINT}`,
        3500
      );
      if (Array.isArray(pairs) && pairs.length > 0) {
        const stableSolPairs = pairs
          .filter((p) => {
            const sym = (p.quoteToken?.symbol || '').toUpperCase();
            const px = Number(p.priceUsd || 0);
            const liq = Number(p.liquidity?.usd || 0);
            return (
              p.baseToken?.address === SOL_MINT &&
              (sym === 'USDC' || sym === 'USDT' || sym === 'USD1' || sym === 'PYUSD') &&
              Number.isFinite(px) &&
              px >= 10 &&
              px <= 1000 &&
              liq >= 100_000
            );
          })
          .sort((a, b) => Number(b.liquidity?.usd || 0) - Number(a.liquidity?.usd || 0));
        const best = stableSolPairs[0] || pairs.find((p) => {
          const px = Number(p.priceUsd || 0);
          return p.baseToken?.address === SOL_MINT && Number.isFinite(px) && px >= 10 && px <= 1000;
        });
        if (best) {
          const px = Number(best.priceUsd || 0);
          setCachedLiveSolPriceUsd(px, Date.now());
          return px;
        }
      }
    } catch {
      // Keep cached/fallback value if upstream times out
    }
    return getEffectiveSolPriceUsd();
  })().finally(() => {
    inFlightSolPriceFetch = null;
  });
  return inFlightSolPriceFetch;
}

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

export interface OhlcvMomentumSummary {
  candleCount: number;
  last3TrendPct: number;
  drawdownFromHighPct: number;
  consecutiveRedCandles: number;
  greenCandlesRecent: number;
  redCandlesRecent: number;
  isFallingKnife: boolean;
  summary: string;
}

export function analyzeOhlcvMomentum(candles: OhlcvCandle[]): OhlcvMomentumSummary | null {
  if (!Array.isArray(candles) || candles.length < 2) return null;
  const sorted = [...candles]
    .filter((c) => Number.isFinite(c.open) && Number.isFinite(c.close) && c.open > 0 && c.close > 0)
    .sort((a, b) => a.time - b.time);
  if (sorted.length < 2) return null;

  const recent = sorted.slice(-12);
  const last = recent[recent.length - 1];
  const refIdx = Math.max(0, recent.length - 3);
  const refOpen = recent[refIdx].open;
  const last3TrendPct = refOpen > 0 ? Number((((last.close - refOpen) / refOpen) * 100).toFixed(1)) : 0;

  const recentHigh = Math.max(...recent.map((c) => Math.max(c.high, c.close, c.open)));
  const drawdownFromHighPct =
    recentHigh > 0 ? Number((((last.close - recentHigh) / recentHigh) * 100).toFixed(1)) : 0;

  let consecutiveRedCandles = 0;
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    if (recent[i].close < recent[i].open) {
      consecutiveRedCandles += 1;
    } else {
      break;
    }
  }

  const tail6 = recent.slice(-6);
  const greenCandlesRecent = tail6.filter((c) => c.close >= c.open).length;
  const redCandlesRecent = tail6.length - greenCandlesRecent;

  const isFallingKnife =
    recent.length >= 3 &&
    ((consecutiveRedCandles >= 3 && last3TrendPct <= -16) ||
      (drawdownFromHighPct <= -45 && last3TrendPct < 0));

  const summary =
    `1m OHLCV (${sorted.length} bougies): Tendance 3m ${last3TrendPct >= 0 ? '+' : ''}${last3TrendPct}% · ` +
    `Drawdown pic ${drawdownFromHighPct}% · ${greenCandlesRecent}V/${redCandlesRecent}R` +
    (isFallingKnife ? ' [ALERTE CHUTE LIBRE]' : '');

  return {
    candleCount: sorted.length,
    last3TrendPct,
    drawdownFromHighPct,
    consecutiveRedCandles,
    greenCandlesRecent,
    redCandlesRecent,
    isFallingKnife,
    summary,
  };
}

export interface RugCheckTopHolder {
  address?: string;
  owner?: string;
  pct?: number;
  uiAmount?: number;
  insider?: boolean;
}

export interface RugCheckInsiderNetwork {
  totalTokenPercentage?: number;
  activeAccounts?: number;
}

export interface RugCheckSummary {
  mintAuthorityActive: boolean;
  freezeAuthorityActive: boolean;
  top10HoldersPct: number;
  bundledWallets: number;
  devHoldingPct?: number;
  snipersHoldingPct?: number;
  bundlesHoldingPct?: number;
  rugged?: boolean;
  lpLockedPct?: number;
  lpUnlocked?: boolean;
  risks: string[];
  dangerRisks?: string[];
  topHolderOwners?: string[];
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
    volume_usd?: { m5?: string; h1?: string; h6?: string; h24?: string };
    price_change_percentage?: { m5?: string; h1?: string };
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
  quoteToken?: { address?: string; name?: string; symbol?: string };
  priceUsd?: string;
  priceChange?: { m5?: number; h1?: number };
  txns?: { m5?: { buys?: number; sells?: number } };
  volume?: { m5?: number; h1?: number; h6?: number; h24?: number };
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
    return { top10HoldersPct: 100, bundledWallets: 0 };
  }

  // Exclude index 0 (Bonding Curve / Raydium / PumpSwap LP holding 20-85% of supply)
  const nonLpTop10 = valid.slice(1, 11);
  const nonLpTop15 = valid.slice(1, 16);
  const top10HoldersPct = Number(
    nonLpTop10.reduce((sum, p) => sum + p, 0).toFixed(1)
  );

  let bundledWallets = 0;
  for (let i = 0; i < nonLpTop15.length; i++) {
    const basePct = nonLpTop15[i];
    if (basePct < 0.4) continue;
    const similarExact = nonLpTop15.filter(
      (x) => Math.abs(x - basePct) / basePct <= 0.015
    ).length;
    if (similarExact >= 4 && similarExact > bundledWallets) {
      bundledWallets = similarExact;
    }
    // Catch Sybil farms using slight randomized buy sizes (e.g. 2.8%..3.2% each, ±12%)
    if (basePct >= 1.2) {
      const similarSybil = nonLpTop15.filter(
        (x) => x >= 1.2 && Math.abs(x - basePct) / basePct <= 0.12
      ).length;
      if (similarSybil >= 4 && similarSybil > bundledWallets) {
        bundledWallets = similarSybil;
      }
    }
  }

  return { top10HoldersPct, bundledWallets };
}

export function analyzeRugCheckTerminalMetrics(
  topHolders: RugCheckTopHolder[],
  creator?: string | null,
  insiderNetworks?: RugCheckInsiderNetwork[]
): {
  top10HoldersPct: number;
  bundledWallets: number;
  devHoldingPct: number;
  snipersHoldingPct: number;
  bundlesHoldingPct: number;
  topHolderOwners: string[];
} {
  const base = analyzeRugCheckHolders(topHolders);
  const sortedHolders = [...(topHolders || [])]
    .filter((h) => Number.isFinite(Number(h?.pct ?? 0)) && Number(h?.pct ?? 0) > 0)
    .sort((a, b) => Number(b.pct ?? 0) - Number(a.pct ?? 0));

  if (sortedHolders.length < 2) {
    return {
      ...base,
      devHoldingPct: 0,
      snipersHoldingPct: 0,
      bundlesHoldingPct: 0,
      topHolderOwners: [],
    };
  }

  // Exclude index 0 (Bonding Curve / Raydium / PumpSwap LP)
  const nonLp = sortedHolders.slice(1);
  const cleanCreator = (creator || '').trim();
  const topHolderOwners: string[] = [];
  for (const h of nonLp.slice(0, 10)) {
    const owner = (h.owner || h.address || '').trim();
    if (owner && !topHolderOwners.includes(owner)) {
      topHolderOwners.push(owner);
      if (topHolderOwners.length >= 8) break;
    }
  }

  let devHoldingPct = 0;
  let snipersHoldingPct = 0;
  const clusteredIndices = new Set<number>();

  for (let i = 0; i < nonLp.length; i++) {
    const h = nonLp[i];
    const pct = Number(h.pct ?? 0);
    const isCreator = Boolean(
      cleanCreator && (h.owner === cleanCreator || h.address === cleanCreator)
    );
    if (isCreator) {
      devHoldingPct += pct;
    } else if (h.insider) {
      snipersHoldingPct += pct;
    }

    if (pct >= 0.4 && i < 15) {
      const clusterMatches: number[] = [];
      for (let j = 0; j < Math.min(15, nonLp.length); j++) {
        const otherPct = Number(nonLp[j].pct ?? 0);
        const tol = pct >= 1.2 && otherPct >= 1.2 ? 0.12 : 0.015;
        if (Math.abs(otherPct - pct) / pct <= tol) {
          clusterMatches.push(j);
        }
      }
      if (clusterMatches.length >= 4) {
        clusterMatches.forEach((idx) => clusteredIndices.add(idx));
      }
    }
  }

  let clusteredBundlePct = 0;
  clusteredIndices.forEach((idx) => {
    clusteredBundlePct += Number(nonLp[idx]?.pct ?? 0);
  });

  const insiderNetworkPct = (insiderNetworks || []).reduce(
    (sum, net) => sum + (Number.isFinite(Number(net?.totalTokenPercentage)) ? Number(net.totalTokenPercentage) : 0),
    0
  );

  const bundlesHoldingPct = Math.min(
    100,
    Number(Math.max(clusteredBundlePct, insiderNetworkPct).toFixed(1))
  );

  return {
    top10HoldersPct: base.top10HoldersPct,
    bundledWallets: base.bundledWallets,
    devHoldingPct: Math.min(100, Number(devHoldingPct.toFixed(1))),
    snipersHoldingPct: Math.min(100, Number(snipersHoldingPct.toFixed(1))),
    bundlesHoldingPct,
    topHolderOwners,
  };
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
    const defaultSolUsd = getEffectiveSolPriceUsd();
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
  isMigrated?: boolean;
}): { narrativeScore: number; agentScore: number } {
  let nar = 8;
  if (params.hasOfficialX) nar += 14;
  if (params.boostsActive > 0) nar += Math.min(8, 3 + Math.floor(params.boostsActive / 10));
  if (params.buys5m >= 40 && params.buys5m > params.sells5m) nar += 11;
  else if (params.buys5m >= 15 && params.buys5m >= params.sells5m) nar += 8;
  else if (params.buys5m >= 10 && params.buys5m >= params.sells5m) nar += 7;
  else if (params.buys5m >= 6 && params.buys5m >= params.sells5m) nar += 4;

  if (params.vol5mUsd >= 15000) nar += 6;
  else if (params.vol5mUsd >= 4000) nar += 4;
  else if (params.vol5mUsd >= 2500) nar += 3;

  if (params.buys5m >= 10 && params.buys5m >= params.sells5m * 1.25 && params.vol5mUsd >= 2500) {
    nar += 2;
  }
  if (params.sells5m > params.buys5m * 1.45 && params.sells5m >= 8) nar -= 8;
  else if (params.sells5m > params.buys5m * 1.15 && params.sells5m >= 10) nar -= 5;

  const narrativeScore = Math.max(0, Math.min(45, Math.round(nar)));

  let score = narrativeScore;
  if (params.mcUsd >= 12000 && params.mcUsd <= 250000) score += 16;
  else if (params.mcUsd >= 8000) score += 14;
  else if (params.mcUsd >= 4000) score += 12;

  if (params.liqUsd >= 12000) score += 16;
  else if (params.liqUsd >= 5000) score += 12;
  else if (params.liqUsd >= 1500) score += 8;

  if (params.ageMinutes <= 10) score += 12;
  else if (params.ageMinutes <= 45) score += 10;
  else if (params.isMigrated) score += 8;

  if (params.buys5m >= 12 && params.buys5m >= params.sells5m * 1.2) score += 8;
  else if (params.buys5m >= 8 && params.buys5m >= params.sells5m) score += 4;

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
  migratedMints?: Set<string>;
  terminalFilters?: Partial<TerminalFiltersConfig>;
}): TrenchToken {
  const nowMs = params.nowMs ?? Date.now();
  const pair = params.pair;
  const gecko = params.gecko;
  const ga = gecko?.attributes;

  const createdMs =
    pair?.pairCreatedAt ||
    (ga?.pool_created_at ? Date.parse(ga.pool_created_at) : nowMs - 60_000);
  const ageMinutes = Number(Math.max(0.2, (nowMs - createdMs) / 60_000).toFixed(1));

  const dexId = pair?.dexId || gecko?.relationships?.dex?.data?.id || 'pumpfun';
  const rawName = pair?.baseToken?.name || (ga?.name ? ga.name.split('/')[0].trim() : params.mint.slice(0, 6));
  const rawTicker = pair?.baseToken?.symbol || rawName.slice(0, 10);
  const dexLower = dexId.toLowerCase();
  const isMigrated =
    Boolean(params.migratedMints?.has(params.mint)) ||
    (/pumpswap|raydium|meteora|orca/.test(dexLower) && !/pumpfun|pump\.fun/.test(dexLower));

  const priceUsd = Number(pair?.priceUsd || ga?.base_token_price_usd || 0);
  const mcUsd = Math.round(
    Number(pair?.marketCap || pair?.fdv || ga?.market_cap_usd || ga?.fdv_usd || 0)
  );
  const vol5mUsd = Math.round(
    Number(pair?.volume?.m5 || ga?.volume_usd?.m5 || 0)
  );
  const volume1hUsd = Math.round(
    Number(pair?.volume?.h1 || ga?.volume_usd?.h1 || vol5mUsd)
  );
  const volume24hUsd = Math.round(
    Number(pair?.volume?.h24 || ga?.volume_usd?.h24 || pair?.volume?.h6 || ga?.volume_usd?.h6 || volume1hUsd)
  );
  const solUsd = getEffectiveSolPriceUsd();
  const totalFeesSol = Number(
    ((Math.max(volume24hUsd, volume1hUsd, vol5mUsd) * 0.01) / solUsd).toFixed(2)
  );
  const buys5m = Number(pair?.txns?.m5?.buys ?? ga?.transactions?.m5?.buys ?? 0);
  const sells5m = Number(pair?.txns?.m5?.sells ?? ga?.transactions?.m5?.sells ?? 0);
  const rawPriceChange5m = pair?.priceChange?.m5 ?? (ga?.price_change_percentage?.m5 !== undefined ? Number(ga.price_change_percentage.m5) : undefined);
  const priceChange5mPct =
    rawPriceChange5m !== undefined && Number.isFinite(Number(rawPriceChange5m))
      ? Number(Number(rawPriceChange5m).toFixed(2))
      : undefined;
  const uniqueTraders5m = Number(ga?.transactions?.m5?.unique_traders ?? buys5m + sells5m);

  // DexScreener frequently omits `liquidity.usd` on pre-migration Pump.fun bonding curves;
  // derive conservative curve depth (~40% of MC, matching GeckoTerminal pumpfun reserve_in_usd)
  // while keeping migrated pools strict ($0 stays $0 to catch real liquidity rugs).
  const rawLiqUsd = Math.round(
    Number(pair?.liquidity?.usd || ga?.reserve_in_usd || 0)
  );
  const isPumpBondingCurve =
    !isMigrated && (/pumpfun|pump\.fun/.test(dexLower) || params.mint.endsWith('pump'));
  const liqUsd =
    rawLiqUsd > 0
      ? rawLiqUsd
      : isPumpBondingCurve && mcUsd >= 3500 && (buys5m + sells5m > 0 || vol5mUsd > 0)
        ? Math.round(Math.min(18_000, Math.max(1_800, mcUsd * 0.4)))
        : 0;

  const socials = pair?.info?.socials || [];
  const xSocial = socials.find(
    (s) =>
      s.type?.toLowerCase() === 'twitter' ||
      (s.url || '').includes('x.com') ||
      (s.url || '').includes('twitter.com')
  );
  const hasOfficialX = Boolean(xSocial?.url);
  const boostsActive = Number(pair?.boosts?.active ?? 0);

  const rug = params.rug;
  const top10HoldersPct = rug ? rug.top10HoldersPct : 100;
  const bundledWallets = rug ? rug.bundledWallets : 0;
  const devHoldingPct = rug?.devHoldingPct ?? 0;
  const snipersHoldingPct = rug?.snipersHoldingPct ?? 0;
  const bundlesHoldingPct = rug?.bundlesHoldingPct ?? (bundledWallets >= 4 ? 40 : 0);
  const mintAuthorityActive = rug ? rug.mintAuthorityActive : true;
  const freezeAuthorityActive = rug ? rug.freezeAuthorityActive : true;
  const rugged = Boolean(rug?.rugged);
  const isPumpNativePool = /pumpswap|pump_fun_amm|pump_amm|pumpfun|pump\.fun|pump-fun/i.test(dexLower);
  const lpLockedPct =
    isPumpNativePool && !rug?.lpUnlocked && rug?.lpLockedPct === 0
      ? undefined
      : rug?.lpLockedPct;
  const lpUnlocked = Boolean(
    rug?.lpUnlocked ||
      (isMigrated &&
        typeof lpLockedPct === 'number' &&
        lpLockedPct < 80)
  );
  const mayhemMode = Boolean(
    rug?.risks?.some((r) => /mayhem/i.test(r)) || /mayhem/i.test(dexLower)
  );

  const kolSignals = params.kolSignals || [];
  const { narrativeScore, agentScore } = computeRealNarrativeAndScore({
    mcUsd,
    liqUsd,
    vol5mUsd: Math.max(vol5mUsd, volume1hUsd),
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
    isMigrated,
  });

  const xSummaryParts: string[] = [];
  if (hasOfficialX) xSummaryParts.push('Lien X officiel vérifié');
  else xSummaryParts.push('Pas de lien X DexScreener');
  xSummaryParts.push(`${buys5m} achats / ${sells5m} ventes (5m)`);
  if (boostsActive > 0) xSummaryParts.push(`${boostsActive} boosts actifs`);

  const baseToken: TrenchToken = {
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
    volume1hUsd,
    volume24hUsd,
    totalFeesSol,
    buys5m,
    sells5m,
    priceChange5mPct,
    top10HoldersPct,
    bundledWallets,
    devHoldingPct,
    snipersHoldingPct,
    bundlesHoldingPct,
    isMigrated,
    mayhemMode,
    mintAuthorityActive,
    freezeAuthorityActive,
    rugged,
    lpLockedPct,
    lpUnlocked,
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
    rugDangerRisks: rug?.dangerRisks?.length ? rug.dangerRisks : undefined,
    topHolderOwners: rug?.topHolderOwners?.length ? rug.topHolderOwners : undefined,
  };

  baseToken.terminalStage = classifyTerminalToken(baseToken, params.terminalFilters).stage;
  return baseToken;
}

// ── Network Fetchers (Cached + Timeout Protected) ─────────────────────────────

const rugCache = new Map<string, RugCheckSummary>();
const rugMissCache = new Map<string, number>();
let rugGlobal429Until = 0;
const pumpPortalBuffer: Array<{ mint: string; ticker: string; name: string; mcUsd: number; createdAt: number }> = [];
const pumpPortalMigratedMints = new Map<string, number>();
let geckoPoolsCache: { fetchedAt: number; pools: GeckoPoolRaw[] } | null = null;
let geckoTradesCache: { fetchedAt: number; trades: WalletTradeEvent[] } | null = null;

async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs = 5000,
  onHttpStatus?: (status: number) => void
): Promise<T | null> {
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
    onHttpStatus?.(res.status);
    if (!res.ok) return null;
    const json = (await res.json()) as T & {
      status?: { error_code?: number };
      errors?: unknown[];
      error?: unknown;
    };
    if (json && typeof json === 'object' && !Array.isArray(json)) {
      if (json.status?.error_code === 429) {
        return null;
      }
      if (Array.isArray(json.errors) && json.errors.length > 0) {
        return null;
      }
      if (json.error) {
        return null;
      }
    }
    return json;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function extractRugCheckLpLockedPct(
  markets: Array<{ marketType?: string; lp?: { lpLockedPct?: number } }>,
  lpUnlockedFlag = false
): number | undefined {
  if (!Array.isArray(markets) || markets.length === 0) return undefined;
  const nonZeroPcts: number[] = [];
  const externalZeroExists = markets.some((m) => {
    const pct = Number(m?.lp?.lpLockedPct);
    const mType = String(m?.marketType || '').toLowerCase();
    const isPumpNative = /pump_fun|pump-fun|pumpfun|pumpswap|pump_amm/.test(mType);
    return Number.isFinite(pct) && pct === 0 && !isPumpNative;
  });
  for (const m of markets) {
    const pct = Number(m?.lp?.lpLockedPct);
    if (!Number.isFinite(pct) || pct < 0) continue;
    const mType = String(m?.marketType || '').toLowerCase();
    const isPumpNative = /pump_fun|pump-fun|pumpfun|pumpswap|pump_amm/.test(mType);
    // Pump.fun bonding curves & PumpSwap AMM lock/burn LP natively without Raydium lockers,
    // so RugCheck frequently emits lpLockedPct: 0 unless LP is genuinely flagged unlocked in risks.
    if (isPumpNative && pct === 0 && !lpUnlockedFlag) {
      continue;
    }
    nonZeroPcts.push(pct);
  }
  if (nonZeroPcts.length === 0) {
    return externalZeroExists || lpUnlockedFlag ? 0 : undefined;
  }
  return Number(Math.min(...nonZeroPcts).toFixed(1));
}

export async function fetchRugCheckReport(mint: string): Promise<RugCheckSummary | null> {
  const now = Date.now();
  const cached = rugCache.get(mint);
  if (cached && now - cached.fetchedAt < 90_000) {
    return cached;
  }
  if (now < rugGlobal429Until) {
    return null;
  }
  const missAt = rugMissCache.get(mint);
  if (missAt && now - missAt < 15_000) {
    return null;
  }

  let httpStatus = 0;
  const data = await fetchJsonWithTimeout<{
    error?: unknown;
    rugged?: boolean;
    creator?: string | null;
    mintAuthority?: string | null;
    freezeAuthority?: string | null;
    topHolders?: RugCheckTopHolder[];
    insiderNetworks?: RugCheckInsiderNetwork[];
    markets?: Array<{ marketType?: string; lp?: { lpLockedPct?: number } }>;
    risks?: Array<{ name?: string; level?: string }>;
  }>(
    `https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(mint)}/report`,
    4500,
    (status) => {
      httpStatus = status;
    }
  );

  if (httpStatus === 429) {
    rugGlobal429Until = Date.now() + 25_000;
  }

  const recordMiss = () => {
    rugMissCache.set(mint, Date.now());
    if (rugMissCache.size > 300) {
      const oldest = rugMissCache.keys().next().value;
      if (oldest) rugMissCache.delete(oldest);
    }
  };

  if (!data || data.error) {
    recordMiss();
    return null;
  }

  const validHoldersCount = (data.topHolders || []).filter(
    (h) => Number.isFinite(Number(h?.pct ?? 0)) && Number(h?.pct ?? 0) > 0
  ).length;
  if (validHoldersCount < 5) {
    recordMiss();
    return null;
  }

  const holderStats = analyzeRugCheckTerminalMetrics(
    data.topHolders || [],
    data.creator,
    data.insiderNetworks
  );
  const risksList = (data.risks || []).map((r) => String(r.name || '')).filter(Boolean);
  const lpUnlocked = risksList.some((r) => /lp\s*unlocked|unlocked\s*lp/i.test(r));
  const lpLockedPct = extractRugCheckLpLockedPct(data.markets || [], lpUnlocked);
  const dangerRisks = (data.risks || [])
    .filter((r) => {
      const lvl = String(r.level || '').toLowerCase();
      const nm = String(r.name || '');
      return (
        lvl === 'danger' ||
        /insider|bundle|sniper|single holder|high holder concentration|copycat|mintable|mutable metadata/i.test(nm)
      );
    })
    .map((r) => String(r.name || ''))
    .filter(Boolean)
    .slice(0, 6);

  const summary: RugCheckSummary = {
    mintAuthorityActive: Boolean(data.mintAuthority),
    freezeAuthorityActive: Boolean(data.freezeAuthority),
    top10HoldersPct: holderStats.top10HoldersPct,
    bundledWallets: holderStats.bundledWallets,
    devHoldingPct: holderStats.devHoldingPct,
    snipersHoldingPct: holderStats.snipersHoldingPct,
    bundlesHoldingPct: holderStats.bundlesHoldingPct,
    rugged: Boolean(data.rugged),
    lpLockedPct,
    lpUnlocked,
    risks: risksList.slice(0, 6),
    dangerRisks,
    topHolderOwners: holderStats.topHolderOwners,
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
  mints: string[],
  preferredPoolsByMint?: Map<string, string>
): Promise<Map<string, { priceUsd: number; marketCapUsd: number; liquidityUsd: number; pairAddress?: string }>> {
  const out = new Map<string, { priceUsd: number; marketCapUsd: number; liquidityUsd: number; pairAddress?: string }>();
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
    const pairAddress = pair.pairAddress;
    if (priceUsd <= 0) continue;

    const preferredPool = preferredPoolsByMint?.get(mint);
    const existing = out.get(mint);
    const isPreferred = Boolean(preferredPool && pairAddress === preferredPool && liquidityUsd >= 1000);
    const existingIsPreferred = Boolean(
      preferredPool && existing?.pairAddress === preferredPool && existing.liquidityUsd >= 1000
    );

    if (
      !existing ||
      (isPreferred && !existingIsPreferred) ||
      (!existingIsPreferred && liquidityUsd > existing.liquidityUsd)
    ) {
      out.set(mint, { priceUsd, marketCapUsd, liquidityUsd, pairAddress });
    }
  }
  return out;
}

const ohlcvCache = new Map<string, { fetchedAt: number; ttlMs: number; candles: OhlcvCandle[] }>();
const inFlightOhlcvByPool = new Map<string, Promise<OhlcvCandle[]>>();

export async function fetchPoolOhlcvCandles(poolAddress: string): Promise<OhlcvCandle[]> {
  if (!poolAddress) return [];
  const cached = ohlcvCache.get(poolAddress);
  if (cached && Date.now() - cached.fetchedAt < cached.ttlMs) {
    return cached.candles;
  }
  const existingFlight = inFlightOhlcvByPool.get(poolAddress);
  if (existingFlight) {
    return existingFlight;
  }

  const promise = (async () => {
    const url = `https://api.geckoterminal.com/api/v2/networks/solana/pools/${encodeURIComponent(poolAddress)}/ohlcv/minute?aggregate=1&limit=36`;
    let res = await fetchJsonWithTimeout<{
      data?: { attributes?: { ohlcv_list?: number[][] } };
    }>(url, 4500);

    if (!res?.data?.attributes?.ohlcv_list?.length && Date.now() >= geckoBackoffUntil) {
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
      ohlcvCache.set(poolAddress, { fetchedAt: Date.now(), ttlMs: 35_000, candles });
      if (ohlcvCache.size > 60) {
        const oldest = ohlcvCache.keys().next().value;
        if (oldest) ohlcvCache.delete(oldest);
      }
      return candles;
    }

    // Negative-cache misses for 25s so Bot 1..4 don't spam GeckoTerminal with 8 requests on a fresh pool
    ohlcvCache.set(poolAddress, {
      fetchedAt: Date.now(),
      ttlMs: 25_000,
      candles: cached?.candles || [],
    });
    if (ohlcvCache.size > 60) {
      const oldest = ohlcvCache.keys().next().value;
      if (oldest) ohlcvCache.delete(oldest);
    }
    return cached?.candles || [];
  })().finally(() => {
    inFlightOhlcvByPool.delete(poolAddress);
  });

  inFlightOhlcvByPool.set(poolAddress, promise);
  return promise;
}

export async function fetchSingleLiveToken(
  mint: string,
  kolSignals: KolSignal[] = [],
  terminalFilters?: Partial<TerminalFiltersConfig>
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
  const bestPair = [...pairs].sort((a, b) => {
    const aPumpSwap = /pumpswap/i.test(a.dexId || '') && Number(a.liquidity?.usd || 0) >= 1000 ? 1 : 0;
    const bPumpSwap = /pumpswap/i.test(b.dexId || '') && Number(b.liquidity?.usd || 0) >= 1000 ? 1 : 0;
    if (aPumpSwap !== bPumpSwap) return bPumpSwap - aPumpSwap;
    return Number(b.liquidity?.usd || 0) - Number(a.liquidity?.usd || 0);
  })[0];
  if (!bestPair) return null;
  let effectiveRug = rug;
  if (!effectiveRug && mint.endsWith('pump')) {
    const heliusRpc = resolveHeliusRpcUrlWithFailover();
    const ageMin = bestPair.pairCreatedAt ? (Date.now() - bestPair.pairCreatedAt) / 60_000 : 99;
    const dexLow = (bestPair.dexId || '').toLowerCase();
    if (heliusRpc && ageMin <= 4.0 && dexLow !== 'pumpswap' && dexLow !== 'raydium') {
      const audit = await fetchOnChainPumpMintSafetyAudit(mint, heliusRpc).catch(() => null);
      if (audit) {
        effectiveRug = toRugCheckSummaryFromOnChain(audit);
      }
    }
  }
  const mapped = mapDexAndGeckoToTrenchToken({
    mint,
    pair: bestPair,
    rug: effectiveRug,
    kolSignals,
    terminalFilters,
  });
  return mapped.priceUsd > 0 ? mapped : null;
}

const KNOWN_CEX_AND_ROUTER_WALLETS = new Set([
  '11111111111111111111111111111111',
  '5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9', // Binance 2
  '2ojv9BAiHUrvsm9gxDe7fJSzbNZSJcxZvf8dqmWGHG8S', // Binance 3
  '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM', // Binance Hot
  'H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS', // Coinbase 1
  '2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm', // Coinbase 2
  'GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE', // Coinbase Hot
  '5VCwKtCXgCJ6kit5FybXjvriW3xELsFDhYrPSqtJNmcD', // OKX
  'AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2', // Bybit
  'BmFdpraQhkiDQE6SnfG5omcA1VwzqfXrwtNYBwWTymy6', // KuCoin
  'FWznbcNXWQuHTawe9RxvQ2LdCENssh12dsznf4RiouN5', // Kraken
  'u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w',  // Gate.io
  'ASTyfSima4LLAdDgoFGkgqoKowG1LZFDr9fAQrg7iaJZ', // MEXC
  '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P',  // Pump.fun Program
  'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',  // Jupiter v6
]);

const funderClusterCache = new Map<
  string,
  { checkedAt: number; result: { suspicious: boolean; sharedFunderCount: number; topFunder?: string; reason?: string } }
>();

function resolveHeliusApiKey(): string | null {
  const direct = (process.env.HELIUS_API_KEY || '').trim();
  if (direct) return direct;
  const rpc = (process.env.HELIUS_RPC_URL || '').trim();
  const match = rpc.match(/[?&]api-key=([^&]+)/i);
  return match?.[1] ? match[1].trim() : null;
}

function resolveHeliusRpcUrl(): string | null {
  const direct = (process.env.HELIUS_RPC_URL || '').trim();
  if (direct) return direct;
  const key = (process.env.HELIUS_API_KEY || '').trim();
  return key ? `https://mainnet.helius-rpc.com/?api-key=${key}` : null;
}

function resolveHeliusRpcUrlWithFailover(): string | null {
  const primary = resolveHeliusRpcUrl();
  if (primary) return primary;

  const fallback = (process.env.HELIUS_RPC_URL_2 || '').trim();
  if (fallback) return fallback;

  const fallbackKey = (process.env.HELIUS_API_KEY_2 || '').trim();
  return fallbackKey ? `https://mainnet.helius-rpc.com/?api-key=${fallbackKey}` : null;
}

function toRugCheckSummaryFromOnChain(audit: OnChainMintSafetyAudit): RugCheckSummary {
  return {
    mintAuthorityActive: audit.mintAuthorityActive,
    freezeAuthorityActive: audit.freezeAuthorityActive,
    top10HoldersPct: audit.top10HoldersPct,
    bundledWallets: audit.bundledWallets,
    devHoldingPct: 0,
    snipersHoldingPct: 0,
    bundlesHoldingPct: 0,
    rugged: false,
    lpLockedPct: audit.lpLockedPct,
    lpUnlocked: audit.lpUnlocked,
    risks: audit.risks,
    dangerRisks: audit.dangerRisks,
    topHolderOwners: audit.topHolderOwners,
    fetchedAt: audit.fetchedAt,
  };
}

export async function checkCommonFunderCluster(
  mint: string,
  topHolderOwners: string[]
): Promise<{ suspicious: boolean; sharedFunderCount: number; topFunder?: string; reason?: string }> {
  if (!mint || !Array.isArray(topHolderOwners) || topHolderOwners.length < 3) {
    return { suspicious: false, sharedFunderCount: 0 };
  }

  const cached = funderClusterCache.get(mint);
  if (cached && Date.now() - cached.checkedAt < 10 * 60_000) {
    return cached.result;
  }

  const apiKey = resolveHeliusApiKey();
  if (!apiKey) {
    return { suspicious: false, sharedFunderCount: 0 };
  }

  const owners = Array.from(new Set(topHolderOwners.map((o) => o.trim()).filter(Boolean))).slice(0, 7);
  if (owners.length < 3) {
    return { suspicious: false, sharedFunderCount: 0 };
  }
  const ownerSet = new Set(owners);
  const funderHits = new Map<string, Set<string>>();

  await Promise.all(
    owners.map(async (owner) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      try {
        const res = await fetch(
          `https://api-mainnet.helius-rpc.com/v0/addresses/${encodeURIComponent(owner)}/transactions?api-key=${encodeURIComponent(apiKey)}&type=TRANSFER&limit=15`,
          { signal: controller.signal, headers: { Accept: 'application/json' } }
        );
        if (!res.ok) return;
        const txs = (await res.json()) as Array<{
          feePayer?: string;
          nativeTransfers?: Array<{ fromUserAccount?: string; toUserAccount?: string; amount?: number }>;
        }>;
        if (!Array.isArray(txs)) return;
        for (const tx of txs) {
          for (const nt of tx.nativeTransfers || []) {
            const from = (nt.fromUserAccount || '').trim();
            const to = (nt.toUserAccount || '').trim();
            const lamports = Number(nt.amount || 0);
            if (
              to === owner &&
              from &&
              from !== owner &&
              !ownerSet.has(from) &&
              !KNOWN_CEX_AND_ROUTER_WALLETS.has(from) &&
              lamports >= 20_000_000
            ) {
              const set = funderHits.get(from) || new Set<string>();
              set.add(owner);
              funderHits.set(from, set);
            }
          }
        }
      } catch {
        // Ignore single-holder timeout
      } finally {
        clearTimeout(timer);
      }
    })
  );

  let topFunder = '';
  let maxShared = 0;
  for (const [funder, recipients] of funderHits.entries()) {
    if (recipients.size > maxShared) {
      maxShared = recipients.size;
      topFunder = funder;
    }
  }

  const result =
    maxShared >= 3
      ? {
          suspicious: true,
          sharedFunderCount: maxShared,
          topFunder,
          reason: `Cluster Sybil Helius : ${maxShared}/${owners.length} top holders financés par ${topFunder.slice(0, 5)}...${topFunder.slice(-4)}`,
        }
      : { suspicious: false, sharedFunderCount: maxShared, topFunder: topFunder || undefined };

  funderClusterCache.set(mint, { checkedAt: Date.now(), result });
  if (funderClusterCache.size > 200) {
    const oldest = funderClusterCache.keys().next().value;
    if (oldest) funderClusterCache.delete(oldest);
  }
  return result;
}

let geckoPollIndex = 0;
let geckoBackoffUntil = 0;

export async function fetchLiveMarketSnapshot(params: {
  walletDirectory: Map<string, { address: string; name: string }>;
  tier1Addresses: Set<string>;
  existingSignalsByMint: Map<string, KolSignal[]>;
  terminalFilters?: Partial<TerminalFiltersConfig>;
}): Promise<{
  tokens: TrenchToken[];
  trades: WalletTradeEvent[];
  status: Omit<LiveSourceStatus, 'pumpPortalConnected' | 'heliusConfigured'>;
}> {
  const now = Date.now();
  const activeFilters = cloneTerminalFilters(params.terminalFilters);
  const useCachedPools = Boolean(geckoPoolsCache && now - geckoPoolsCache.fetchedAt < 60_000);
  const inGeckoCooldown = now < geckoBackoffUntil;

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let didFetchGeckoThisCycle = false;
  const fetchGeckoPoolsStaggered = async (): Promise<GeckoPoolRaw[]> => {
    if (useCachedPools || inGeckoCooldown) return [];
    didFetchGeckoThisCycle = true;
    const gtNew1 = await fetchJsonWithTimeout<{ data?: GeckoPoolRaw[] }>(
      'https://api.geckoterminal.com/api/v2/networks/solana/new_pools?page=1',
      5500
    );
    await sleep(1250);
    const secondaryUrl =
      geckoPollIndex % 3 === 0
        ? 'https://api.geckoterminal.com/api/v2/networks/solana/dexes/pumpswap/pools?page=1'
        : geckoPollIndex % 3 === 1
          ? 'https://api.geckoterminal.com/api/v2/networks/solana/dexes/pump-fun/pools?page=1'
          : 'https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=1';
    geckoPollIndex += 1;
    const gtSecondary = await fetchJsonWithTimeout<{ data?: GeckoPoolRaw[] }>(secondaryUrl, 5500);
    const combined = [...(gtNew1?.data || []), ...(gtSecondary?.data || [])];
    if (combined.length === 0) {
      geckoBackoffUntil = Date.now() + 90_000;
    } else {
      geckoBackoffUntil = 0;
    }
    return combined;
  };

  const [freshPools, dsProfiles, dsBoosts] = await Promise.all([
    fetchGeckoPoolsStaggered(),
    fetchJsonWithTimeout<Array<{ chainId?: string; tokenAddress?: string }>>(
      'https://api.dexscreener.com/token-profiles/latest/v1',
      5000
    ),
    fetchJsonWithTimeout<Array<{ chainId?: string; tokenAddress?: string }>>(
      'https://api.dexscreener.com/token-boosts/latest/v1',
      5000
    ),
    refreshLiveSolUsdPrice(false),
  ]);

  if (freshPools.length > 0) {
    const mergedById = new Map<string, GeckoPoolRaw>();
    for (const p of freshPools) {
      if (p?.id) mergedById.set(p.id, p);
    }
    for (const prev of geckoPoolsCache?.pools || []) {
      if (prev?.id && !mergedById.has(prev.id) && mergedById.size < 60) {
        mergedById.set(prev.id, prev);
      }
    }
    geckoPoolsCache = { fetchedAt: now, pools: Array.from(mergedById.values()) };
  }
  const activePools = geckoPoolsCache?.pools || [];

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

  // Prune stale PumpPortal migration timestamps (> 60m)
  const migratedSet = new Set<string>();
  for (const [m, ts] of pumpPortalMigratedMints.entries()) {
    if (now - ts > 60 * 60_000) {
      pumpPortalMigratedMints.delete(m);
    } else {
      migratedSet.add(m);
    }
  }

  const candidateMints = new Set<string>();

  // Prioritize PumpPortal WS new tokens & migrations captured recently
  const recentCutoff = now - 15 * 60_000;
  for (const pp of pumpPortalBuffer) {
    if (pp.createdAt >= recentCutoff && !IGNORED_MINTS.has(pp.mint)) {
      candidateMints.add(pp.mint);
    }
  }
  for (const m of migratedSet) {
    if (!IGNORED_MINTS.has(m)) candidateMints.add(m);
  }

  // Add GeckoTerminal new, soon (<45m), & migrated PumpSwap pools
  for (const [mint, pool] of geckoByMint.entries()) {
    const fdv = Number(pool.attributes?.fdv_usd || 0);
    const buys = Number(pool.attributes?.transactions?.m5?.buys || 0);
    if (fdv >= 1000 || buys >= 1) {
      candidateMints.add(mint);
    }
    if (candidateMints.size >= 45) break;
  }

  // Add fresh Solana profiles & boosts from DexScreener
  for (const item of [...(dsProfiles || []), ...(dsBoosts || [])]) {
    if (item?.chainId === 'solana' && item.tokenAddress && !IGNORED_MINTS.has(item.tokenAddress)) {
      candidateMints.add(item.tokenAddress);
    }
    if (candidateMints.size >= 55) break;
  }

  const mintListAll = Array.from(candidateMints).slice(0, 55);
  const mintBatches: string[][] = [];
  for (let i = 0; i < mintListAll.length; i += 30) {
    mintBatches.push(mintListAll.slice(i, i + 30));
  }
  const dexPairsByMint = new Map<string, DexPairRaw>();
  let dexOk = false;

  if (mintBatches.length > 0) {
    const batchResults = await Promise.all(
      mintBatches.map((batch) =>
        fetchJsonWithTimeout<DexPairRaw[]>(
          `https://api.dexscreener.com/tokens/v1/solana/${batch.join(',')}`,
          5500
        )
      )
    );
    for (const batchPairs of batchResults) {
      if (Array.isArray(batchPairs)) {
        if (batchPairs.length > 0) dexOk = true;
        for (const pair of batchPairs) {
          const m = pair.baseToken?.address;
          if (!m || IGNORED_MINTS.has(m)) continue;
          const prev = dexPairsByMint.get(m);
          const prevLiq = Number(prev?.liquidity?.usd || 0);
          const curLiq = Number(pair.liquidity?.usd || 0);
          const prevIsPumpFun = /pumpfun|pump\.fun/i.test(prev?.dexId || '');
          const curIsPumpSwap = /pumpswap/i.test(pair.dexId || '') && curLiq >= 1000;
          if (!prev || (curIsPumpSwap && prevIsPumpFun) || (!( /pumpswap/i.test(prev?.dexId || '') && prevLiq >= 1000 && /pumpfun|pump\.fun/i.test(pair.dexId || '') ) && curLiq > prevLiq)) {
            dexPairsByMint.set(m, pair);
          }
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
      const vol = Math.max(
        Number(pair?.volume?.m5 || gecko?.attributes?.volume_usd?.m5 || 0),
        Number(pair?.volume?.h1 || gecko?.attributes?.volume_usd?.h1 || 0)
      );
      const liq = Number(pair?.liquidity?.usd || gecko?.attributes?.reserve_in_usd || 0);
      const created =
        pair?.pairCreatedAt ||
        (gecko?.attributes?.pool_created_at ? Date.parse(gecko.attributes.pool_created_at) : now);
      const ageMin = Math.max(0.1, (now - created) / 60_000);
      const dexId = pair?.dexId || gecko?.relationships?.dex?.data?.id || '';
      const dexLower = dexId.toLowerCase();
      const isMigrated =
        migratedSet.has(mint) ||
        (/pumpswap|raydium|meteora|orca/.test(dexLower) && !/pumpfun|pump\.fun/.test(dexLower));
      const pumpProtocolOk =
        !activeFilters.pumpOnly ||
        isPumpEcosystemPool({ mint, dexId, launchpad: normalizeLaunchpad(dexId, mint) });
      const withinMigratedMcCap =
        !isMigrated ||
        activeFilters.migrated.maxMarketCapUsd <= 0 ||
        mc <= activeFilters.migrated.maxMarketCapUsd;
      const inNewWindow =
        pumpProtocolOk &&
        activeFilters.enabledStages.newPairs &&
        !isMigrated &&
        ageMin <= activeFilters.newPairs.maxAgeMinutes &&
        vol >= activeFilters.newPairs.minVolumeUsd &&
        mc >= activeFilters.newPairs.minMarketCapUsd;
      const inSoonWindow =
        pumpProtocolOk &&
        activeFilters.enabledStages.soon &&
        !isMigrated &&
        ageMin <= activeFilters.soon.maxAgeMinutes &&
        vol >= activeFilters.soon.minVolumeUsd &&
        mc >= activeFilters.soon.minMarketCapUsd;
      const inMigratedWindow =
        pumpProtocolOk &&
        withinMigratedMcCap &&
        activeFilters.enabledStages.migrated &&
        isMigrated &&
        mc >= activeFilters.migrated.minMarketCapUsd;
      const isTrenchCap = mc <= (activeFilters.migrated.maxMarketCapUsd || 500_000);
      const scoreHint =
        (inNewWindow
          ? 145
          : inSoonWindow
            ? 125
            : inMigratedWindow
              ? ageMin <= 120 && isTrenchCap
                ? 100
                : 75
              : pumpProtocolOk && isTrenchCap
                ? 25
                : 5) +
        Math.min(35, Math.floor(vol / 1000)) +
        (mc >= activeFilters.soon.minMarketCapUsd && isTrenchCap ? 15 : 0);
      return { mint, scoreHint, ageMin, liq, mc, pumpProtocolOk, withinMigratedMcCap };
    })
    .filter(
      (x) =>
        x.mc >= 1000 &&
        (!activeFilters.strictOnly || (x.pumpProtocolOk && x.withinMigratedMcCap))
    )
    .sort((a, b) => b.scoreHint - a.scoreHint)
    .slice(0, 20);

  // RugCheck enrichment for ALL ranked candidates (staggered batches of 5 so API 429s don't drop audits)
  const rugTargetMints = rankedForEnrich.map((x) => x.mint);
  const rugResults: Array<RugCheckSummary | null> = [];
  for (let i = 0; i < rugTargetMints.length; i += 5) {
    if (i > 0) await sleep(180);
    const batch = await Promise.all(rugTargetMints.slice(i, i + 5).map((m) => fetchRugCheckReport(m)));
    rugResults.push(...batch);
  }
  const rugByMint = new Map<string, RugCheckSummary | null>();
  let rugOk = false;
  rugTargetMints.forEach((m, idx) => {
    const r = rugResults[idx];
    if (r) rugOk = true;
    rugByMint.set(m, r);
  });

  // Strict on-chain RPC fallback for ultra-fresh (<4m) Pump.fun launches not yet indexed by RugCheck
  const heliusRpc = resolveHeliusRpcUrlWithFailover();
  if (heliusRpc) {
    const preRugTargets = rankedForEnrich
      .filter((x) => {
        if (rugByMint.get(x.mint)) return false;
        if (!x.mint.endsWith('pump') || x.ageMin > 4.0) return false;
        const dexLow = (dexPairsByMint.get(x.mint)?.dexId || '').toLowerCase();
        return dexLow !== 'pumpswap' && dexLow !== 'raydium';
      })
      .slice(0, 4);
    if (preRugTargets.length > 0) {
      const audits = await Promise.all(
        preRugTargets.map((x) => fetchOnChainPumpMintSafetyAudit(x.mint, heliusRpc).catch(() => null))
      );
      preRugTargets.forEach((x, idx) => {
        const audit = audits[idx];
        if (audit) {
          rugByMint.set(x.mint, toRugCheckSummaryFromOnChain(audit));
        }
      });
    }
  }

  // Live on-chain swap tape from top active GeckoTerminal pool (cached 60s to avoid 429 rate limits)
  const liveTrades: WalletTradeEvent[] = [];
  if (
    (geckoTradesCache && Date.now() - geckoTradesCache.fetchedAt < 60_000 && geckoTradesCache.trades.length > 0) ||
    Date.now() < geckoBackoffUntil
  ) {
    if (geckoTradesCache?.trades?.length) {
      liveTrades.push(...geckoTradesCache.trades);
    }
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

    if (poolsForTrades.length > 0 && didFetchGeckoThisCycle) {
      await sleep(1250);
    }
    for (let idx = 0; idx < poolsForTrades.length; idx += 1) {
      const item = poolsForTrades[idx];
      if (idx > 0) {
        if (Date.now() < geckoBackoffUntil) break;
        await sleep(1150);
      }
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
      for (const raw of (res?.data || []).slice(0, 15)) {
        const parsed = parseGeckoSwapTrade(
          raw,
          { mint: item.mint, ticker, mcUsd: item.mc, ageMinutes: Number(item.ageMin.toFixed(1)) },
          params.walletDirectory,
          params.tier1Addresses
        );
        if (parsed) liveTrades.push(parsed);
      }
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
        migratedMints: migratedSet,
        terminalFilters: params.terminalFilters,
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
        ? `Flux marché réel actif : ${tokens.length} tokens live (GeckoTerminal + DexScreener + RugCheck)`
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
      error?: { code?: number; message?: string };
    };
    if (sigJson.error) {
      return {
        samples: [],
        source: 'local-index',
        note: `Solana RPC error ${sigJson.error.code ?? ''}: ${sigJson.error.message || 'rate limited'}`.trim(),
      };
    }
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
        const txController = new AbortController();
        const txTimer = setTimeout(() => txController.abort(), 4000);
        try {
          const r = await fetch(rpcUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: txController.signal,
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
        } finally {
          clearTimeout(txTimer);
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
  onMigrationToken?: (ev: { mint: string; pool?: string; signature?: string }) => void;
  onAccountTrade?: (ev: { wallet: string; mint: string; side: 'BUY' | 'SELL'; solAmount: number; at: number }) => void;
  onTokenTrade?: (ev: {
    mint: string;
    priceUsd: number;
    marketCapUsd: number;
    liquidityUsd: number;
    marketCapSol?: number;
    vSolInBondingCurve?: number;
    side: 'BUY' | 'SELL';
    traderPublicKey?: string;
    solAmount: number;
    at: number;
  }) => void;
  getSolPriceUsd?: () => number;
  getSubscribedMints?: () => string[];
  onStreamControls?: (ctrl: { syncTokenSubscriptions: (mints: string[]) => void }) => void;
  trackedKeys?: string[];
  pumpPortalApiKey?: string;
  connectTimeoutMs?: number;
  reconnectBaseMs?: number;
  WebSocketImpl?: typeof WebSocket;
}): () => void {
  let closedByCaller = false;
  let ws: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let connectTimer: ReturnType<typeof setTimeout> | null = null;
  let watchdogTimer: ReturnType<typeof setInterval> | null = null;
  let lastMessageAt = Date.now();
  let reconnectAttempts = 0;
  const activeTokenSubs = new Set<string>();

  const connectTimeoutMs = Math.max(500, options.connectTimeoutMs ?? 12_000);
  const reconnectBaseMs = Math.max(200, options.reconnectBaseMs ?? 8_000);
  const WsCtor = options.WebSocketImpl || WebSocket;

  const clearWatchdog = () => {
    if (watchdogTimer) {
      clearInterval(watchdogTimer);
      watchdogTimer = null;
    }
  };

  const clearConnectTimer = () => {
    if (connectTimer) {
      clearTimeout(connectTimer);
      connectTimer = null;
    }
  };

  const teardownSocket = (target: WebSocket | null) => {
    if (!target) return;
    const sock = target as WebSocket & { terminate?: () => void };
    try {
      sock.onopen = null;
      sock.onclose = null;
      sock.onerror = null;
      sock.onmessage = null;
      if (typeof sock.terminate === 'function') {
        sock.terminate();
      } else {
        sock.close();
      }
    } catch {
      // Ignore socket teardown errors
    }
  };

  const scheduleReconnect = () => {
    clearWatchdog();
    clearConnectTimer();
    if (closedByCaller || reconnectTimer) return;
    const delayMs = Math.min(60_000, reconnectBaseMs * Math.pow(2, Math.min(4, reconnectAttempts)));
    reconnectAttempts += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delayMs);
  };

  const connect = () => {
    if (closedByCaller) return;
    clearWatchdog();
    clearConnectTimer();
    if (ws) {
      teardownSocket(ws);
      ws = null;
    }

    try {
      const url = options.pumpPortalApiKey
        ? `wss://pumpportal.fun/api/data?api-key=${encodeURIComponent(options.pumpPortalApiKey)}`
        : 'wss://pumpportal.fun/api/data';
      const socket = new WsCtor(url);
      ws = socket;

      // Guard against half-open / hanging WebSocket handshakes that never fire onopen or onclose
      connectTimer = setTimeout(() => {
        if (ws === socket) {
          ws = null;
          teardownSocket(socket);
          options.onStatusChange(false);
          scheduleReconnect();
        }
      }, connectTimeoutMs);

      socket.onopen = () => {
        if (ws !== socket || closedByCaller) return;
        clearConnectTimer();
        reconnectAttempts = 0;
        lastMessageAt = Date.now();
        options.onStatusChange(true);
        try {
          socket.send(JSON.stringify({ method: 'subscribeNewToken' }));
          socket.send(JSON.stringify({ method: 'subscribeMigration' }));
          if (options.pumpPortalApiKey && options.trackedKeys && options.trackedKeys.length > 0) {
            for (let i = 0; i < Math.min(500, options.trackedKeys.length); i += 100) {
              socket.send(
                JSON.stringify({
                  method: 'subscribeAccountTrade',
                  keys: options.trackedKeys.slice(i, i + 100),
                })
              );
            }
          }
          activeTokenSubs.clear();
          const initialMints = options.getSubscribedMints ? options.getSubscribedMints() : [];
          if (initialMints.length > 0) {
            const uniqueMints = Array.from(new Set(initialMints)).slice(0, 64);
            socket.send(JSON.stringify({ method: 'subscribeTokenTrade', keys: uniqueMints }));
            for (const m of uniqueMints) activeTokenSubs.add(m);
          }
        } catch {
          // Will be caught by silence watchdog if stream fails
        }
        clearWatchdog();
        watchdogTimer = setInterval(() => {
          if (ws === socket && Date.now() - lastMessageAt > 45_000) {
            ws = null;
            teardownSocket(socket);
            options.onStatusChange(false);
            scheduleReconnect();
          }
        }, 15_000);
      };

      socket.onmessage = (event) => {
        lastMessageAt = Date.now();
        try {
          const data = JSON.parse(String(event.data || '{}')) as Record<string, unknown>;
          if (data.txType === 'create' && typeof data.mint === 'string') {
            const mcSol = Number(data.marketCapSol || 28);
            const solUsd = options.getSolPriceUsd?.() ?? getEffectiveSolPriceUsd();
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
          } else if (data.txType === 'migrate' && typeof data.mint === 'string') {
            pumpPortalMigratedMints.set(data.mint, Date.now());
            options.onMigrationToken?.({
              mint: data.mint,
              pool: typeof data.pool === 'string' ? data.pool : undefined,
              signature: typeof data.signature === 'string' ? data.signature : undefined,
            });
          } else if (
            (data.txType === 'buy' || data.txType === 'sell') &&
            typeof data.mint === 'string'
          ) {
            const nowEv = Date.now();
            const solAmount = Number(data.solAmount || 0);
            const side: 'BUY' | 'SELL' = data.txType === 'buy' ? 'BUY' : 'SELL';
            if (typeof data.traderPublicKey === 'string' && options.onAccountTrade) {
              options.onAccountTrade({
                wallet: data.traderPublicKey,
                mint: data.mint,
                side,
                solAmount,
                at: nowEv,
              });
            }
            const mcSol = Number(data.marketCapSol || 0);
            if (options.onTokenTrade && mcSol > 0) {
              const solUsd = options.getSolPriceUsd?.() ?? getEffectiveSolPriceUsd();
              const marketCapUsd = Math.round(mcSol * solUsd);
              const priceUsd = marketCapUsd / 1_000_000_000;
              const vSol = Number(data.vSolInBondingCurve || 0);
              const liquidityUsd = vSol > 0 ? Math.round(vSol * solUsd) : Math.round(marketCapUsd * 0.25);
              options.onTokenTrade({
                mint: data.mint,
                priceUsd,
                marketCapUsd,
                liquidityUsd,
                marketCapSol: mcSol,
                vSolInBondingCurve: vSol > 0 ? vSol : undefined,
                side,
                traderPublicKey:
                  typeof data.traderPublicKey === 'string' ? data.traderPublicKey : undefined,
                solAmount,
                at: nowEv,
              });
            }
          }
        } catch {
          // Ignore malformed frame
        }
      };

      socket.onclose = () => {
        if (ws !== socket) return;
        ws = null;
        clearConnectTimer();
        clearWatchdog();
        options.onStatusChange(false);
        scheduleReconnect();
      };

      socket.onerror = () => {
        if (ws !== socket) return;
        ws = null;
        clearConnectTimer();
        clearWatchdog();
        teardownSocket(socket);
        options.onStatusChange(false);
        scheduleReconnect();
      };
    } catch {
      options.onStatusChange(false);
      scheduleReconnect();
    }
  };

  options.onStreamControls?.({
    syncTokenSubscriptions: (mints: string[]) => {
      if (!ws || ws.readyState !== 1) return;
      const desired = new Set(mints.filter(Boolean).slice(0, 64));
      const toAdd: string[] = [];
      const toRemove: string[] = [];
      for (const m of desired) {
        if (!activeTokenSubs.has(m)) toAdd.push(m);
      }
      for (const m of activeTokenSubs) {
        if (!desired.has(m)) toRemove.push(m);
      }
      try {
        if (toRemove.length > 0) {
          ws.send(JSON.stringify({ method: 'unsubscribeTokenTrade', keys: toRemove }));
          for (const m of toRemove) activeTokenSubs.delete(m);
        }
        if (toAdd.length > 0) {
          ws.send(JSON.stringify({ method: 'subscribeTokenTrade', keys: toAdd }));
          for (const m of toAdd) activeTokenSubs.add(m);
        }
      } catch {
        // Ignore transient WS send errors
      }
    },
  });

  connect();

  return () => {
    closedByCaller = true;
    clearWatchdog();
    clearConnectTimer();
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    const current = ws;
    ws = null;
    teardownSocket(current);
  };
}
