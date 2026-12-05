import React from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import type { ActivePosition, TradeRecord, TraderConfig } from '../types';

interface PositionsViewProps {
  positions: ActivePosition[];
  trades: TradeRecord[];
  config: TraderConfig;
  onSyncLivePrices: () => Promise<void>;
  onManualSell: (mint: string, ratio: number) => Promise<void>;
  busyAction: string | null;
}

export const PositionsView: React.FC<PositionsViewProps> = ({
  positions,
  trades,
  config,
  onSyncLivePrices,
  onManualSell,
  busyAction,
}) => {
  return (
    <div className="space-y-6">
      {/* Live DexScreener Price Sync Controls */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 shadow-xs">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Tiered Exit Engine · Données de Marché Réelles, Exécution Simulée (Sans Trailing Stop)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            TP1 à {config.tp1Multiple}x (vente {config.tp1SellPct}%) &middot; TP2 à $
            {Math.round(config.tp2TargetMcUsd / 1000)}k+ MC &middot; Bot SL ({config.botSlMinPct}% à{' '}
            {config.botSlMaxPct}%) &middot; Time-Stop {config.timeStopMinutes}m
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyAction === 'sync-prices'}
            onClick={() => void onSyncLivePrices()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 rounded-lg whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'sync-prices' ? 'animate-spin' : ''}`} />
            Sync Live Prices (DexScreener)
          </button>
        </div>
      </div>

      {/* Active Positions Table */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs">
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Active Paper Positions</h3>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{positions.length} open</span>
        </div>

        {positions.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No open positions. Select a token in Trenches &lt;10m to open a paper trade.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4 font-medium">Token</th>
                  <th className="py-2.5 px-3 font-medium text-right">Entry / Current MC</th>
                  <th className="py-2.5 px-3 font-medium text-right">Size (SOL)</th>
                  <th className="py-2.5 px-3 font-medium text-right">Unrealized PnL</th>
                  <th className="py-2.5 px-3 font-medium">Tiered Exit Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Manual Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                {positions.map((pos) => {
                  const tp2Progress = Math.min(
                    100,
                    Math.max(0, Math.round((pos.currentMcUsd / config.tp2TargetMcUsd) * 100))
                  );
                  return (
                    <tr key={pos.mint} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-white">{pos.ticker}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                          SL {pos.botStopLossPct}% &middot; Score {pos.score}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-slate-700 dark:text-slate-200">
                        ${(pos.entryMcUsd / 1000).toFixed(1)}k &rarr; ${(pos.currentMcUsd / 1000).toFixed(1)}k
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-slate-700 dark:text-slate-200">
                        {pos.remainingSol.toFixed(4)}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono font-semibold ${
                          pos.pnlPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {pos.pnlPct >= 0 ? '+' : ''}
                        {pos.pnlPct.toFixed(2)}%
                      </td>
                      <td className="py-3 px-3 min-w-[190px]">
                        <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300 mb-1">
                          <span>{pos.tp1Hit ? 'TP1 Cleared (Runner active)' : 'Targeting TP1 (2x)'}</span>
                          <span className="font-mono">{tp2Progress}% to $60k</span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-sky-500 transition-all"
                            style={{ width: `${tp2Progress}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onManualSell(pos.mint, 0.5)}
                            className="px-2.5 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800/70 hover:bg-amber-200 dark:hover:bg-amber-900/60 rounded whitespace-nowrap"
                          >
                            Cash Out 50% (2x)
                          </button>
                          <button
                            type="button"
                            onClick={() => onManualSell(pos.mint, 1.0)}
                            className="px-2.5 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-500 rounded whitespace-nowrap"
                          >
                            Cash Out 100%
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Trade Execution Ledger */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs">
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Paper Trade Ledger</h3>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{trades.length} executions</span>
        </div>
        {trades.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
            No trades executed yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4 font-medium">Time</th>
                  <th className="py-2.5 px-3 font-medium">Side</th>
                  <th className="py-2.5 px-3 font-medium">Token</th>
                  <th className="py-2.5 px-3 font-medium text-right">Size (SOL)</th>
                  <th className="py-2.5 px-3 font-medium text-right">Realized PnL</th>
                  <th className="py-2.5 px-4 font-medium">Execution Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                {trades.map((tr) => (
                  <tr key={tr.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-mono text-slate-500 dark:text-slate-400">
                      {tr.timestamp.slice(11, 19)}
                    </td>
                    <td
                      className={`py-2.5 px-3 font-mono font-semibold ${
                        tr.action === 'BUY'
                          ? 'text-sky-600 dark:text-blue-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {tr.action}
                    </td>
                    <td className="py-2.5 px-3">
                      <a
                        href={`https://solscan.io/token/${tr.mint}`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-slate-900 dark:text-white hover:text-sky-600 dark:hover:text-blue-400 inline-flex items-center gap-1"
                      >
                        {tr.ticker} <ExternalLink className="w-3 h-3" />
                      </a>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-700 dark:text-slate-200">
                      {tr.amountSol.toFixed(4)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono font-medium ${
                        tr.action === 'BUY'
                          ? 'text-slate-500 dark:text-slate-400'
                          : tr.pnlSol >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {tr.action === 'BUY'
                        ? '—'
                        : `${tr.pnlSol >= 0 ? '+' : ''}${tr.pnlSol.toFixed(4)} SOL (${tr.pnlPct.toFixed(1)}%)`}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{tr.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
