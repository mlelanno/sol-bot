import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import type { ActivePosition, OhlcvCandle, TrenchToken } from '../types';

interface CandleMarker {
  time: number;
  action: 'BUY' | 'SELL';
  priceUsd: number;
  reason: string;
}

interface LiveCandleChartProps {
  token: TrenchToken | null;
  position?: ActivePosition;
  onBuyToken: (mint: string) => Promise<void>;
  onCashOut: (mint: string, ratio: number) => Promise<void>;
  busyAction: string | null;
}

function formatPriceUsd(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '$0.00';
  if (val >= 1) return `$${val.toFixed(3)}`;
  if (val >= 0.01) return `$${val.toFixed(4)}`;
  if (val >= 0.0001) return `$${val.toFixed(6)}`;
  return `$${val.toExponential(2)}`;
}

export const LiveCandleChart: React.FC<LiveCandleChartProps> = ({
  token,
  position,
  onBuyToken,
  onCashOut,
  busyAction,
}) => {
  const [candles, setCandles] = useState<OhlcvCandle[]>([]);
  const [markers, setMarkers] = useState<CandleMarker[]>([]);
  const [loading, setLoading] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const mint = token?.mint || '';

  useEffect(() => {
    if (!mint) {
      setCandles([]);
      setMarkers([]);
      return;
    }

    let cancelled = false;
    const loadCandles = async (showSpinner: boolean) => {
      if (showSpinner) setLoading(true);
      try {
        const res = await fetch(`/api/candles/${encodeURIComponent(mint)}`);
        if (!res.ok) return;
        const data = (await res.json()) as {
          candles?: OhlcvCandle[];
          markers?: CandleMarker[];
        };
        if (!cancelled) {
          setCandles(data.candles || []);
          setMarkers(data.markers || []);
        }
      } catch {
        // Keep last valid candles on transient fetch failure
      } finally {
        if (!cancelled && showSpinner) setLoading(false);
      }
    };

    void loadCandles(true);
    const interval = setInterval(() => void loadCandles(false), 25_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [mint]);

  const chartMath = useMemo(() => {
    if (candles.length === 0) return null;
    const highs = candles.map((c) => c.high);
    const lows = candles.map((c) => c.low);
    if (position?.entryPriceUsd) {
      highs.push(position.entryPriceUsd);
      lows.push(position.entryPriceUsd);
    }
    const maxPrice = Math.max(...highs);
    const minPrice = Math.min(...lows);
    const pad = (maxPrice - minPrice) * 0.12 || maxPrice * 0.05;
    const topPrice = maxPrice + pad;
    const bottomPrice = Math.max(0, minPrice - pad);
    const range = topPrice - bottomPrice || 1e-9;
    const maxVol = Math.max(...candles.map((c) => c.volume), 1);

    return { topPrice, bottomPrice, range, maxVol };
  }, [candles, position?.entryPriceUsd]);

  const hoveredCandle = hoverIdx !== null ? candles[hoverIdx] : candles[candles.length - 1] || null;
  const lastCandle = candles[candles.length - 1] || null;
  const firstCandle = candles[0] || null;
  const changePct =
    firstCandle && lastCandle && firstCandle.open > 0
      ? ((lastCandle.close - firstCandle.open) / firstCandle.open) * 100
      : 0;

  return (
    <section
      aria-label="Graphique bougies temps réel"
      className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-3 h-full"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-900 dark:text-white tracking-tight">
              POSITION &middot; {token ? `$${token.ticker}` : 'AUCUN TOKEN'}
            </span>
            {token && (
              <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                MC ${(token.marketCapUsd / 1000).toFixed(1)}k &middot; {token.ageMinutes.toFixed(1)}m
              </span>
            )}
          </div>
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums flex flex-wrap items-center gap-2">
            <span>{candles.length > 0 ? 'Bougies 1m · GeckoTerminal' : 'Prix live DexScreener'}</span>
            {hoveredCandle && (
              <span className="text-slate-700 dark:text-slate-300">
                C {formatPriceUsd(hoveredCandle.close)}
                {' · '}
                <span className={changePct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                  {changePct >= 0 ? '+' : ''}
                  {changePct.toFixed(1)}%
                </span>
              </span>
            )}
          </div>
        </div>

        {token && (
          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href={token.dexUrl || `https://dexscreener.com/solana/${token.mint}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md whitespace-nowrap"
            >
              DexScreener <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}
      </div>

      {/* Candlestick Viewport */}
      <div className="relative w-full h-56 bg-slate-50/70 dark:bg-[#0B0F17] border border-slate-200/80 dark:border-slate-800/80 rounded-lg overflow-hidden">
        {loading && candles.length === 0 ? (
          <div className="h-full flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            Chargement des bougies 1m on-chain...
          </div>
        ) : !chartMath || candles.length < 2 ? (
          <div className="h-full flex flex-col items-center justify-center p-5 text-center gap-3">
            <div className="text-xs font-medium text-slate-700 dark:text-slate-200">
              {token
                ? `$${token.ticker} en lancement (${token.ageMinutes.toFixed(1)}m) — ${candles.length}/2 bougies 1m formées`
                : 'Sélectionnez un token live pour afficher ses bougies 1m.'}
            </div>
            {token && (() => {
              const totalTx = Math.max(1, token.buys5m + token.sells5m);
              const buyPct = Math.round((token.buys5m / totalTx) * 100);
              return (
                <div className="w-full max-w-sm space-y-2">
                  <div className="h-2.5 w-full bg-red-500/80 rounded-full overflow-hidden flex">
                    <div className="h-full bg-emerald-500 transition-all" style={{ width: `${buyPct}%` }} />
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                      {token.buys5m} Achats ({buyPct}%)
                    </span>
                    <span>Prix {formatPriceUsd(token.priceUsd)}</span>
                    <span className="text-red-600 dark:text-red-400 font-semibold">
                      {token.sells5m} Ventes ({100 - buyPct}%)
                    </span>
                  </div>
                </div>
              );
            })()}
          </div>
        ) : (
          <svg
            viewBox="0 0 600 220"
            preserveAspectRatio="none"
            className="w-full h-full select-none"
            onMouseLeave={() => setHoverIdx(null)}
          >
            {/* Subtle Horizontal Grid Lines */}
            {[0.2, 0.4, 0.6, 0.8].map((ratio) => {
              const y = 14 + ratio * 150;
              return (
                <line
                  key={ratio}
                  x1={8}
                  y1={y}
                  x2={530}
                  y2={y}
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-800"
                  strokeDasharray="3 4"
                  strokeWidth={1}
                />
              );
            })}

            {/* Right Price Axis Labels */}
            {[0.15, 0.5, 0.85].map((ratio) => {
              const y = 14 + ratio * 150;
              const priceAtY = chartMath.topPrice - ratio * chartMath.range;
              return (
                <text
                  key={ratio}
                  x={536}
                  y={y + 3}
                  fontSize="9"
                  className="fill-slate-500 dark:fill-slate-400 font-mono"
                >
                  {formatPriceUsd(priceAtY).replace('$', '')}
                </text>
              );
            })}

            {/* Position Entry Line if Active */}
            {position && position.entryPriceUsd > 0 && (() => {
              const entryY =
                14 + ((chartMath.topPrice - position.entryPriceUsd) / chartMath.range) * 150;
              if (entryY < 8 || entryY > 170) return null;
              return (
                <g>
                  <line
                    x1={8}
                    y1={entryY}
                    x2={530}
                    y2={entryY}
                    stroke="#0284c7"
                    strokeWidth={1.2}
                    strokeDasharray="4 3"
                  />
                  <text x={12} y={entryY - 4} fontSize="9" fill="#0284c7" className="font-mono font-semibold">
                    ENTRY {formatPriceUsd(position.entryPriceUsd)}
                  </text>
                </g>
              );
            })()}

            {/* Candlesticks + Volume Bars */}
            {candles.map((c, idx) => {
              const plotW = 516;
              const step = plotW / candles.length;
              const cx = 12 + idx * step + step * 0.5;
              const bodyW = Math.max(4, Math.min(11, step * 0.62));
              const isBull = c.close >= c.open;
              const color = isBull ? '#10b981' : '#ef4444';

              const yHigh = 14 + ((chartMath.topPrice - c.high) / chartMath.range) * 150;
              const yLow = 14 + ((chartMath.topPrice - c.low) / chartMath.range) * 150;
              const yOpen = 14 + ((chartMath.topPrice - c.open) / chartMath.range) * 150;
              const yClose = 14 + ((chartMath.topPrice - c.close) / chartMath.range) * 150;
              const bodyTop = Math.min(yOpen, yClose);
              const bodyH = Math.max(2, Math.abs(yClose - yOpen));

              const volH = Math.max(2, (c.volume / chartMath.maxVol) * 34);
              const volY = 212 - volH;

              const hasBuyMarker = markers.some(
                (m) => m.action === 'BUY' && Math.abs(m.time - c.time) <= 90
              );

              return (
                <g
                  key={c.time}
                  onMouseEnter={() => setHoverIdx(idx)}
                  className="cursor-crosshair"
                >
                  {/* Hover column highlight */}
                  {hoverIdx === idx && (
                    <rect
                      x={cx - step * 0.5}
                      y={6}
                      width={step}
                      height={208}
                      fill="currentColor"
                      className="text-slate-900/5 dark:text-white/5"
                    />
                  )}
                  {/* Wick */}
                  <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={color} strokeWidth={1.3} />
                  {/* Body */}
                  <rect
                    x={cx - bodyW / 2}
                    y={bodyTop}
                    width={bodyW}
                    height={bodyH}
                    rx={1}
                    fill={color}
                  />
                  {/* Volume bar */}
                  <rect
                    x={cx - bodyW / 2}
                    y={volY}
                    width={bodyW}
                    height={volH}
                    rx={1}
                    fill={color}
                    opacity={0.28}
                  />
                  {/* Simulated Paper BUY triangle marker */}
                  {hasBuyMarker && (
                    <g>
                      <polygon
                        points={`${cx},${yLow + 5} ${cx - 4},${yLow + 12} ${cx + 4},${yLow + 12}`}
                        fill="#059669"
                      />
                      <text
                        x={cx}
                        y={yLow + 21}
                        textAnchor="middle"
                        fontSize="8"
                        fill="#059669"
                        className="font-mono font-bold"
                      >
                        BUY
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </svg>
        )}
      </div>

      {/* Bottom Action Bar */}
      {token && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            Liq ${(token.liquidityUsd / 1000).toFixed(1)}k &middot; Vol 5m ${(token.volume5mUsd / 1000).toFixed(1)}k &middot;{' '}
            {token.buys5m}B/{token.sells5m}S
          </div>

          {position ? (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={busyAction === `sell-${token.mint}`}
                onClick={() => void onCashOut(token.mint, 0.5)}
                className="px-2.5 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200 bg-amber-100 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-700 hover:bg-amber-200 dark:hover:bg-amber-900/70 rounded-md whitespace-nowrap"
              >
                Cash Out 50%
              </button>
              <button
                type="button"
                disabled={busyAction === `sell-${token.mint}`}
                onClick={() => void onCashOut(token.mint, 1.0)}
                className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-500 rounded-md whitespace-nowrap"
              >
                Cash Out 100%
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={busyAction === `buy-${token.mint}`}
              onClick={() => void onBuyToken(token.mint)}
              className="px-3 py-1.5 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 rounded-md whitespace-nowrap"
            >
              Paper Buy ${token.ticker}
            </button>
          )}
        </div>
      )}
    </section>
  );
};
