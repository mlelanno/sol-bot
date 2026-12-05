import fs from 'node:fs';
import path from 'node:path';

export interface SlippageCalibrationEntry {
  id: string;
  timestamp: string;
  botId: string;
  mint: string;
  ticker: string;
  poolAddress?: string;
  orderKind: 'AUTO_EXIT' | 'RUG_DEAD_POOL' | 'MANUAL_SELL';
  exitReason: string;
  soldSol: number;
  liquidityUsd: number;
  quotedPriceUsdAtOrder: number;
  simulatedSlippagePct: number;
  simulatedExitPriceUsd: number;
  observedPriceUsdAfter10s: number;
  observedLiquidityUsdAfter10s: number;
  realVsQuotedDeltaPct: number;
  simulatedVsRealDeltaPct: number;
  simulatedMoreOptimistic: boolean;
  delayMs: number;
}

export interface SlippageCalibrationOrderInput {
  botId: string;
  mint: string;
  ticker: string;
  poolAddress?: string;
  orderKind: SlippageCalibrationEntry['orderKind'];
  exitReason: string;
  soldSol: number;
  liquidityUsd: number;
  quotedPriceUsdAtOrder: number;
  simulatedSlippagePct: number;
  simulatedExitPriceUsd: number;
  delayMs: number;
}

export function buildSlippageCalibrationEntry(
  order: SlippageCalibrationOrderInput,
  observedAfter10s: { priceUsd: number; liquidityUsd: number }
): SlippageCalibrationEntry | null {
  const quoted = Number(order.quotedPriceUsdAtOrder);
  const simExit = Number(order.simulatedExitPriceUsd);
  const obsPrice = Number(observedAfter10s.priceUsd);

  if (!Number.isFinite(quoted) || quoted <= 0) return null;
  if (!Number.isFinite(simExit) || simExit <= 0) return null;
  if (!Number.isFinite(obsPrice) || obsPrice <= 0) return null;

  const realVsQuotedDeltaPct = Number((((obsPrice - quoted) / quoted) * 100).toFixed(2));
  const simulatedVsRealDeltaPct = Number((((simExit - obsPrice) / obsPrice) * 100).toFixed(2));

  return {
    id: `slipcal-${order.botId}-${Date.now()}-${order.mint.slice(0, 4)}`,
    timestamp: new Date().toISOString(),
    botId: order.botId,
    mint: order.mint,
    ticker: order.ticker,
    poolAddress: order.poolAddress,
    orderKind: order.orderKind,
    exitReason: order.exitReason,
    soldSol: Number(order.soldSol.toFixed(4)),
    liquidityUsd: Math.round(order.liquidityUsd),
    quotedPriceUsdAtOrder: quoted,
    simulatedSlippagePct: Number((order.simulatedSlippagePct * 100).toFixed(2)),
    simulatedExitPriceUsd: simExit,
    observedPriceUsdAfter10s: obsPrice,
    observedLiquidityUsdAfter10s: Math.round(observedAfter10s.liquidityUsd || 0),
    realVsQuotedDeltaPct,
    simulatedVsRealDeltaPct,
    simulatedMoreOptimistic: simExit > obsPrice,
    delayMs: order.delayMs,
  };
}

export function loadSlippageCalibrationRecords(filePath: string): SlippageCalibrationEntry[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown;
    return Array.isArray(parsed) ? (parsed as SlippageCalibrationEntry[]) : [];
  } catch {
    return [];
  }
}

export function appendSlippageCalibrationRecord(
  filePath: string,
  entry: SlippageCalibrationEntry,
  maxEntries = 1000
): boolean {
  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const current = loadSlippageCalibrationRecords(filePath);
    current.push(entry);
    const trimmed = current.length > maxEntries ? current.slice(-maxEntries) : current;
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(trimmed, null, 2), 'utf-8');
    fs.renameSync(tmpPath, filePath);
    return true;
  } catch {
    return false;
  }
}

export function scheduleSlippageCalibrationCheck(params: {
  order: Omit<SlippageCalibrationOrderInput, 'delayMs'>;
  delayMs?: number;
  filePath: string;
  fetchQuote: (
    mint: string,
    poolAddress?: string
  ) => Promise<{ priceUsd: number; liquidityUsd: number } | null>;
}): ReturnType<typeof setTimeout> {
  const delayMs = Math.max(10, params.delayMs ?? 10_000);
  const timer = setTimeout(() => {
    void (async () => {
      try {
        const quote = await params.fetchQuote(params.order.mint, params.order.poolAddress);
        if (!quote || quote.priceUsd <= 0) return;
        const entry = buildSlippageCalibrationEntry(
          { ...params.order, delayMs },
          quote
        );
        if (entry) {
          appendSlippageCalibrationRecord(params.filePath, entry);
        }
      } catch {
        // Ignore transient live quote errors to never disrupt trading loops
      }
    })();
  }, delayMs);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }
  return timer;
}
