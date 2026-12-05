export const SOL_MINT_ADDR = 'So11111111111111111111111111111111111111112';

const JUPITER_QUOTE_ENDPOINTS = [
  'https://lite-api.jup.ag/swap/v1/quote',
  'https://quote-api.jup.ag/v6/quote',
];

export type JupiterFetchFn = (
  url: string,
  init?: RequestInit
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown>; text?: () => Promise<string> }>;

export interface JupiterQuoteRaw {
  inputMint?: string;
  outputMint?: string;
  inAmount?: string;
  outAmount?: string;
  priceImpactPct?: string | number;
  routePlan?: Array<{ swapInfo?: { label?: string } }>;
  error?: string;
  errorCode?: string;
  message?: string;
}

export interface JupiterRoundTripResult {
  status: 'OK' | 'VETO' | 'UNAVAILABLE';
  buyPriceImpactPct: number;
  sellPriceImpactPct: number;
  roundTripLossPct: number;
  outTokenAmountRaw: string;
  outSolBack: number;
  routeLabels: string[];
  reason?: string;
  cached?: boolean;
}

export interface JupiterSellQuoteResult {
  status: 'OK' | 'NO_ROUTE' | 'UNAVAILABLE';
  outSol: number;
  priceImpactPct: number;
  routeLabels: string[];
  reason?: string;
}

interface SingleQuoteFetchOutcome {
  kind: 'OK' | 'NO_ROUTE' | 'TRANSIENT_ERROR';
  quote?: JupiterQuoteRaw;
  errorText?: string;
}

const roundTripCache = new Map<string, { at: number; result: JupiterRoundTripResult }>();
const ROUND_TRIP_CACHE_TTL_MS = 10_000;

export function clearJupiterQuoteCache(): void {
  roundTripCache.clear();
}

function isNoRoutePayload(status: number, raw: JupiterQuoteRaw | null, rawText = ''): boolean {
  const combined = `${raw?.error || ''} ${raw?.errorCode || ''} ${raw?.message || ''} ${rawText}`.toLowerCase();
  if (
    combined.includes('could not find any route') ||
    combined.includes('no routes found') ||
    combined.includes('no_routes_found') ||
    combined.includes('token_not_tradable') ||
    combined.includes('not tradable') ||
    combined.includes('route not found')
  ) {
    return true;
  }
  return status === 400 || status === 404;
}

async function fetchSingleJupiterQuote(
  params: {
    inputMint: string;
    outputMint: string;
    amountRaw: string;
    slippageBps: number;
    timeoutMs: number;
  },
  fetchFn: JupiterFetchFn
): Promise<SingleQuoteFetchOutcome> {
  const qs = new URLSearchParams({
    inputMint: params.inputMint,
    outputMint: params.outputMint,
    amount: params.amountRaw,
    slippageBps: String(params.slippageBps),
  });

  let sawTransientError = false;
  let lastErrorText = '';

  for (const base of JUPITER_QUOTE_ENDPOINTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), params.timeoutMs);
    try {
      const resp = await fetchFn(`${base}?${qs.toString()}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (resp.status === 429 || resp.status >= 500) {
        sawTransientError = true;
        lastErrorText = `HTTP ${resp.status}`;
        continue;
      }
      let parsed: JupiterQuoteRaw | null = null;
      let rawText = '';
      try {
        parsed = (await resp.json()) as JupiterQuoteRaw;
      } catch {
        if (resp.text) {
          rawText = await resp.text().catch(() => '');
        }
      }
      if (!resp.ok || !parsed || !parsed.outAmount || BigInt(parsed.outAmount || '0') <= 0n) {
        if (isNoRoutePayload(resp.status, parsed, rawText)) {
          return {
            kind: 'NO_ROUTE',
            errorText: parsed?.error || parsed?.message || `HTTP ${resp.status}`,
          };
        }
        sawTransientError = true;
        lastErrorText = parsed?.error || parsed?.message || `HTTP ${resp.status}`;
        continue;
      }
      return { kind: 'OK', quote: parsed };
    } catch (err) {
      sawTransientError = true;
      lastErrorText = err instanceof Error ? err.message : 'network error';
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    kind: sawTransientError ? 'TRANSIENT_ERROR' : 'NO_ROUTE',
    errorText: lastErrorText || 'Jupiter unavailable',
  };
}

/**
 * Vérifie sur Jupiter la faisabilité réelle aller-retour (SOL -> Token -> SOL)
 * pour détecter les honeypots asymétriques et mesurer le coût/impact réel on-chain.
 */
export async function checkJupiterRoundTrip(params: {
  mint: string;
  solAmount: number;
  isMigrated: boolean;
  maxRoundTripLossPct?: number;
  slippageBps?: number;
  timeoutMs?: number;
  bypassCache?: boolean;
  fetchFn?: JupiterFetchFn;
}): Promise<JupiterRoundTripResult> {
  const solAmount = Math.max(0.01, params.solAmount);
  const solBucket = Math.round(solAmount * 100);
  const cacheKey = `${params.mint}:${params.isMigrated ? 'M' : 'B'}:${solBucket}`;

  if (!params.bypassCache) {
    const cached = roundTripCache.get(cacheKey);
    if (cached && Date.now() - cached.at < ROUND_TRIP_CACHE_TTL_MS) {
      return { ...cached.result, cached: true };
    }
  }

  const fetchFn: JupiterFetchFn =
    params.fetchFn ||
    ((url, init) => fetch(url, init) as unknown as Promise<{ ok: boolean; status: number; json: () => Promise<unknown>; text?: () => Promise<string> }>);
  const slippageBps = params.slippageBps ?? 250;
  const timeoutMs = params.timeoutMs ?? 2800;
  const maxLossPct =
    params.maxRoundTripLossPct ?? (params.isMigrated ? 9.5 : 14.5);

  const inLamports = BigInt(Math.max(1_000_000, Math.round(solAmount * 1e9)));
  const buyRes = await fetchSingleJupiterQuote(
    {
      inputMint: SOL_MINT_ADDR,
      outputMint: params.mint,
      amountRaw: inLamports.toString(),
      slippageBps,
      timeoutMs,
    },
    fetchFn
  );

  let result: JupiterRoundTripResult;

  if (buyRes.kind === 'TRANSIENT_ERROR') {
    result = {
      status: 'UNAVAILABLE',
      buyPriceImpactPct: 0,
      sellPriceImpactPct: 0,
      roundTripLossPct: 0,
      outTokenAmountRaw: '0',
      outSolBack: 0,
      routeLabels: [],
      reason: buyRes.errorText,
    };
    return result;
  }

  if (buyRes.kind === 'NO_ROUTE' || !buyRes.quote?.outAmount) {
    if (params.isMigrated) {
      result = {
        status: 'VETO',
        buyPriceImpactPct: 0,
        sellPriceImpactPct: 0,
        roundTripLossPct: 100,
        outTokenAmountRaw: '0',
        outSolBack: 0,
        routeLabels: [],
        reason: 'Jupiter : aucune route liquide sur pool migrée (risque honeypot/illiquide)',
      };
    } else {
      // Fresh Pump.fun bonding-curve tokens can take 10-30s to appear in Jupiter routing
      result = {
        status: 'UNAVAILABLE',
        buyPriceImpactPct: 0,
        sellPriceImpactPct: 0,
        roundTripLossPct: 0,
        outTokenAmountRaw: '0',
        outSolBack: 0,
        routeLabels: [],
        reason: 'Token bonding curve non encore indexé sur Jupiter',
      };
    }
    roundTripCache.set(cacheKey, { at: Date.now(), result });
    return result;
  }

  const outTokenRaw = buyRes.quote.outAmount;
  const sellRes = await fetchSingleJupiterQuote(
    {
      inputMint: params.mint,
      outputMint: SOL_MINT_ADDR,
      amountRaw: outTokenRaw,
      slippageBps,
      timeoutMs,
    },
    fetchFn
  );

  if (sellRes.kind === 'TRANSIENT_ERROR') {
    result = {
      status: 'UNAVAILABLE',
      buyPriceImpactPct: Number((Math.abs(Number(buyRes.quote.priceImpactPct || 0)) * 100).toFixed(2)),
      sellPriceImpactPct: 0,
      roundTripLossPct: 0,
      outTokenAmountRaw: outTokenRaw,
      outSolBack: 0,
      routeLabels: [],
      reason: sellRes.errorText,
    };
    return result;
  }

  if (sellRes.kind === 'NO_ROUTE' || !sellRes.quote?.outAmount) {
    result = {
      status: 'VETO',
      buyPriceImpactPct: Number((Math.abs(Number(buyRes.quote.priceImpactPct || 0)) * 100).toFixed(2)),
      sellPriceImpactPct: 100,
      roundTripLossPct: 100,
      outTokenAmountRaw: outTokenRaw,
      outSolBack: 0,
      routeLabels: [],
      reason: 'Honeypot détecté sur Jupiter : achat possible mais route de vente introuvable',
    };
    roundTripCache.set(cacheKey, { at: Date.now(), result });
    return result;
  }

  const outLamportsBack = Number(BigInt(sellRes.quote.outAmount));
  const inLamportsNum = Number(inLamports);
  const outSolBack = Number((outLamportsBack / 1e9).toFixed(6));
  const rawRoundTripLossPct = Math.max(
    0,
    ((inLamportsNum - outLamportsBack) / inLamportsNum) * 100
  );
  const roundTripLossPct = Number(rawRoundTripLossPct.toFixed(2));
  const buyPriceImpactPct = Number((Math.abs(Number(buyRes.quote.priceImpactPct || 0)) * 100).toFixed(2));
  const sellPriceImpactPct = Number((Math.abs(Number(sellRes.quote.priceImpactPct || 0)) * 100).toFixed(2));

  const labels = new Set<string>();
  for (const leg of [...(buyRes.quote.routePlan || []), ...(sellRes.quote.routePlan || [])]) {
    if (leg?.swapInfo?.label) labels.add(leg.swapInfo.label);
  }

  if (roundTripLossPct > maxLossPct) {
    result = {
      status: 'VETO',
      buyPriceImpactPct,
      sellPriceImpactPct,
      roundTripLossPct,
      outTokenAmountRaw: outTokenRaw,
      outSolBack,
      routeLabels: Array.from(labels),
      reason: `Coût aller-retour Jupiter réel excessif (${roundTripLossPct.toFixed(1)}% > ${maxLossPct}%)`,
    };
  } else {
    result = {
      status: 'OK',
      buyPriceImpactPct,
      sellPriceImpactPct,
      roundTripLossPct,
      outTokenAmountRaw: outTokenRaw,
      outSolBack,
      routeLabels: Array.from(labels),
    };
  }

  roundTripCache.set(cacheKey, { at: Date.now(), result });
  if (roundTripCache.size > 300) {
    const oldest = roundTripCache.keys().next().value;
    if (oldest) roundTripCache.delete(oldest);
  }
  return result;
}

export async function fetchJupiterSellQuote(params: {
  mint: string;
  tokenAmountRaw: string;
  slippageBps?: number;
  timeoutMs?: number;
  fetchFn?: JupiterFetchFn;
}): Promise<JupiterSellQuoteResult> {
  if (!params.tokenAmountRaw || BigInt(params.tokenAmountRaw) <= 0n) {
    return { status: 'UNAVAILABLE', outSol: 0, priceImpactPct: 0, routeLabels: [] };
  }
  const fetchFn: JupiterFetchFn =
    params.fetchFn ||
    ((url, init) => fetch(url, init) as unknown as Promise<{ ok: boolean; status: number; json: () => Promise<unknown>; text?: () => Promise<string> }>);
  const res = await fetchSingleJupiterQuote(
    {
      inputMint: params.mint,
      outputMint: SOL_MINT_ADDR,
      amountRaw: params.tokenAmountRaw,
      slippageBps: params.slippageBps ?? 350,
      timeoutMs: params.timeoutMs ?? 2400,
    },
    fetchFn
  );
  if (res.kind === 'NO_ROUTE') {
    return {
      status: 'NO_ROUTE',
      outSol: 0,
      priceImpactPct: 100,
      routeLabels: [],
      reason: res.errorText || 'No sell route on Jupiter',
    };
  }
  if (res.kind !== 'OK' || !res.quote?.outAmount) {
    return {
      status: 'UNAVAILABLE',
      outSol: 0,
      priceImpactPct: 0,
      routeLabels: [],
      reason: res.errorText,
    };
  }
  const labels = (res.quote.routePlan || [])
    .map((l) => l?.swapInfo?.label)
    .filter((v): v is string => Boolean(v));
  return {
    status: 'OK',
    outSol: Number((Number(BigInt(res.quote.outAmount)) / 1e9).toFixed(6)),
    priceImpactPct: Number((Math.abs(Number(res.quote.priceImpactPct || 0)) * 100).toFixed(2)),
    routeLabels: Array.from(new Set(labels)),
  };
}
