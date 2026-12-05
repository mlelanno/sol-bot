import React, { useMemo, useState } from 'react';
import { ExternalLink, Play, ShieldAlert, ShieldCheck, Sparkles, RefreshCw } from 'lucide-react';
import { LiveCandleChart } from './LiveCandleChart';
import { classifyTerminalToken, cloneTerminalFilters } from '../lib/engines/tradingEngine';
import type {
  ActivePosition,
  PortfolioMetrics,
  RejectedEntry,
  TerminalStage,
  TraderConfig,
  TrenchToken,
} from '../types';

interface TrenchesViewProps {
  trenches: TrenchToken[];
  rejected: RejectedEntry[];
  config: TraderConfig;
  metrics: PortfolioMetrics;
  activeMints: Set<string>;
  positionsByMint: Map<string, ActivePosition>;
  selectedMint: string;
  onSelectMint: (mint: string) => void;
  onBuyToken: (mint: string) => Promise<void>;
  onCashOut: (mint: string, ratio: number) => Promise<void>;
  onRunJudge: (token: TrenchToken) => Promise<void>;
  onScanTrench: () => Promise<void>;
  busyAction: string | null;
}

type TrenchFilterMode = 'eligible' | 'new' | 'soon' | 'migrated' | 'out' | 'rejected';

const STAGE_BADGE: Record<TerminalStage, { label: string; cls: string }> = {
  NEW: {
    label: 'NEW',
    cls: 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  SOON: {
    label: 'SOON',
    cls: 'bg-sky-50 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800',
  },
  MIGRATED: {
    label: 'MIGRATED',
    cls: 'bg-violet-50 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800',
  },
  OUT_OF_SCOPE: {
    label: 'OUT',
    cls: 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700',
  },
};

export const TrenchesView: React.FC<TrenchesViewProps> = ({
  trenches,
  rejected,
  config,
  metrics,
  activeMints,
  positionsByMint,
  selectedMint,
  onSelectMint,
  onBuyToken,
  onCashOut,
  onRunJudge,
  onScanTrench,
  busyAction,
}) => {
  const [filterMode, setFilterMode] = useState<TrenchFilterMode>('eligible');
  const terminalFilters = useMemo(
    () => cloneTerminalFilters(config.terminalFilters),
    [config.terminalFilters]
  );

  const classified = useMemo(() => {
    return trenches.map((token) => ({
      token,
      stageInfo: classifyTerminalToken(token, terminalFilters),
    }));
  }, [trenches, terminalFilters]);

  const counts = useMemo(() => {
    let eligible = 0;
    let newCount = 0;
    let soonCount = 0;
    let migratedCount = 0;
    let outCount = 0;
    for (const item of classified) {
      if (item.stageInfo.matched) eligible += 1;
      if (item.stageInfo.stage === 'NEW') newCount += 1;
      else if (item.stageInfo.stage === 'SOON') soonCount += 1;
      else if (item.stageInfo.stage === 'MIGRATED') migratedCount += 1;
      else outCount += 1;
    }
    return { eligible, newCount, soonCount, migratedCount, outCount };
  }, [classified]);

  const visibleEntries = classified.filter(({ stageInfo }) => {
    if (filterMode === 'eligible') return stageInfo.matched;
    if (filterMode === 'new') return stageInfo.stage === 'NEW';
    if (filterMode === 'soon') return stageInfo.stage === 'SOON';
    if (filterMode === 'migrated') return stageInfo.stage === 'MIGRATED';
    if (filterMode === 'out') return !stageInfo.matched;
    return true;
  });

  const selectedEntry =
    classified.find((c) => c.token.mint === selectedMint) ||
    visibleEntries[0] ||
    classified[0] ||
    null;
  const selectedToken = selectedEntry?.token || null;
  const selectedStage = selectedEntry?.stageInfo || null;
  const openPos = selectedToken ? positionsByMint.get(selectedToken.mint) : undefined;

  const targetAllocationSol = Number(
    (metrics.solBalance * (config.maxPositionPct / 100)).toFixed(4)
  );

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-full overflow-x-auto flex items-center gap-1 p-1 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xs">
          {(
            [
              { id: 'eligible', label: `Éligibles Terminal (${counts.eligible})` },
              { id: 'new', label: `New <=${terminalFilters.newPairs.maxAgeMinutes}m (${counts.newCount})` },
              { id: 'soon', label: `Soon <=${terminalFilters.soon.maxAgeMinutes}m (${counts.soonCount})` },
              { id: 'migrated', label: `Migrated (${counts.migratedCount})` },
              { id: 'out', label: `Hors Filtres (${counts.outCount})` },
              { id: 'rejected', label: `Risk Rejects (${rejected.length})` },
            ] as Array<{ id: TrenchFilterMode; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                filterMode === tab.id
                  ? 'bg-slate-900 dark:bg-slate-800 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onScanTrench}
          disabled={busyAction === 'scan'}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'scan' ? 'animate-spin' : ''}`} />
          Scan Live Trenches
        </button>
      </div>

      {filterMode === 'rejected' ? (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs">
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Risk Guard &amp; Anti-Bundle Rejects
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {rejected.length} blocked
            </span>
          </div>
          {rejected.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No rejected tokens logged in this session.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4 font-medium">Token</th>
                    <th className="py-2.5 px-4 font-medium text-right">Market Cap</th>
                    <th className="py-2.5 px-4 font-medium text-right">Score</th>
                    <th className="py-2.5 px-4 font-medium">Rejection Reason</th>
                    <th className="py-2.5 px-4 font-medium text-right">Explorer</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                  {rejected.map((r, idx) => (
                    <tr key={`${r.mint}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-200">{r.ticker}</td>
                      <td className="py-2.5 px-4 text-right font-mono text-slate-700 dark:text-slate-300">
                        ${Math.round(r.mcUsd).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-slate-700 dark:text-slate-300">{r.score}</td>
                      <td className="py-2.5 px-4 text-red-600 dark:text-red-400">{r.reason}</td>
                      <td className="py-2.5 px-4 text-right">
                        <a
                          href={`https://solscan.io/token/${r.mint}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-sky-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                        >
                          Solscan <ExternalLink className="w-3 h-3" />
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left 7 cols: Live Trench Scanner Table */}
          <div className="xl:col-span-7 min-w-0 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Scanner Terminal (New · Soon · Migrated)
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                New &le;{terminalFilters.newPairs.maxAgeMinutes}m &middot; Soon &le;{terminalFilters.soon.maxAgeMinutes}m &middot; Mig &ge;{terminalFilters.migrated.minTotalFeesSol} SOL fees
              </span>
            </div>

            {visibleEntries.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Aucun token dans cet onglet pour le moment (New &le;{terminalFilters.newPairs.maxAgeMinutes}m, Soon &le;{terminalFilters.soon.maxAgeMinutes}m, Migrated &ge;${(terminalFilters.migrated.minMarketCapUsd / 1000).toFixed(0)}k).
                </p>
                <div className="flex items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={onScanTrench}
                    className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 rounded-lg"
                  >
                    Scan Live Trenches
                  </button>
                  {counts.outCount > 0 && filterMode !== 'out' && (
                    <button
                      type="button"
                      onClick={() => setFilterMode('out')}
                      className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg"
                    >
                      Voir Hors Filtres ({counts.outCount})
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-4 font-medium">Token &amp; Stage</th>
                      <th className="py-2.5 px-3 font-medium text-right">Age</th>
                      <th className="py-2.5 px-3 font-medium text-right">MCap</th>
                      <th className="py-2.5 px-3 font-medium text-right">Vol / Fees</th>
                      <th className="py-2.5 px-3 font-medium text-right">Dev / Bund</th>
                      <th className="py-2.5 px-4 font-medium text-right">Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                    {visibleEntries.map(({ token: t, stageInfo }) => {
                      const isSelected = selectedToken?.mint === t.mint;
                      const isOpen = activeMints.has(t.mint);
                      const isBlocked =
                        t.bundledWallets >= 4 ||
                        t.top10HoldersPct > (config.maxTop10Pct ?? 25);
                      const badge = STAGE_BADGE[stageInfo.stage];
                      return (
                        <tr
                          key={t.mint}
                          onClick={() => onSelectMint(t.mint)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-slate-100 dark:bg-slate-800/70'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/30'
                          }`}
                        >
                          <td className="py-2.5 px-4">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`px-1.5 py-0.5 text-[9px] font-mono font-bold rounded border ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectMint(t.mint);
                                }}
                                className="font-semibold text-slate-900 dark:text-white text-left hover:text-sky-600 dark:hover:text-blue-400"
                              >
                                {t.ticker}
                              </button>
                              {isOpen && (
                                <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                                  Open
                                </span>
                              )}
                              {isBlocked && (
                                <span className="text-[11px] text-red-600 dark:text-red-400 font-medium">
                                  Risk
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                              {t.dexId || t.launchpad} &middot; {t.mint.slice(0, 4)}..{t.mint.slice(-4)}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-700 dark:text-slate-200">
                            {t.ageMinutes.toFixed(1)}m
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-900 dark:text-white font-medium">
                            ${(t.marketCapUsd / 1000).toFixed(1)}k
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-600 dark:text-slate-300">
                            ${(stageInfo.effectiveVolumeUsd / 1000).toFixed(1)}k /{' '}
                            {stageInfo.effectiveFeesSol.toFixed(1)}S
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-700 dark:text-slate-200">
                            {t.rugChecked
                              ? `${(t.devHoldingPct ?? 0).toFixed(0)}% / ${(t.bundlesHoldingPct ?? 0).toFixed(0)}%`
                              : 'N/A'}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-semibold">
                            <span
                              className={
                                t.agentScore >= config.minScore
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }
                            >
                              {t.agentScore}/100
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Right 5 cols: Multi-Agent Inspector + Live 1m Candlestick Chart */}
          <div className="xl:col-span-5 min-w-0 space-y-5">
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5 shadow-xs">
              {selectedToken && selectedStage ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                          {selectedToken.ticker}
                        </h3>
                        <span
                          className={`px-2 py-0.5 text-[10px] font-mono font-bold rounded border ${
                            STAGE_BADGE[selectedStage.stage].cls
                          }`}
                        >
                          {selectedStage.stage}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono break-all">
                        {selectedToken.mint}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <a
                        href={`https://solscan.io/token/${selectedToken.mint}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md whitespace-nowrap"
                      >
                        Solscan <ExternalLink className="w-3 h-3" />
                      </a>
                      <a
                        href={`https://dexscreener.com/solana/${selectedToken.mint}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md whitespace-nowrap"
                      >
                        Chart <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>

                  {/* Multi-Agent Checklist */}
                  <div className="space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2 py-1.5 border-b border-slate-100 dark:border-slate-800/60">
                      <span className="text-slate-500 dark:text-slate-400">1. Filtre Terminal (New/Soon/Mig)</span>
                      <span
                        className={`font-mono text-right ${
                          selectedStage.matched
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {selectedStage.summary}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-1.5 border-b border-slate-100 dark:border-slate-800/60">
                      <span className="text-slate-500 dark:text-slate-400">2. Audit Holders (Top10 · Dev · Snip · Bund)</span>
                      <span
                        className={`font-mono font-medium inline-flex items-center gap-1.5 text-right ${
                          !selectedToken.rugChecked ||
                          selectedToken.bundledWallets >= 4 ||
                          selectedToken.top10HoldersPct > (config.maxTop10Pct ?? 25)
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {!selectedToken.rugChecked ||
                        selectedToken.bundledWallets >= 4 ||
                        selectedToken.top10HoldersPct > (config.maxTop10Pct ?? 25) ? (
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        )}
                        {selectedToken.rugChecked
                          ? `Top10 ${selectedToken.top10HoldersPct}% · Dev ${(selectedToken.devHoldingPct ?? 0).toFixed(1)}% · Snip ${(selectedToken.snipersHoldingPct ?? 0).toFixed(1)}% · Bund ${(selectedToken.bundlesHoldingPct ?? 0).toFixed(1)}%`
                          : 'RugCheck requis'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/60">
                      <span className="text-slate-500 dark:text-slate-400">3. Social X / J7Tracker KOLs</span>
                      <span className="text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
                        {selectedToken.twitterPulse?.xUrl && (
                          <a
                            href={selectedToken.twitterPulse.xUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-sky-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                          >
                            X Link <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <span>
                          {selectedToken.kolSignals.length > 0
                            ? selectedToken.kolSignals
                                .map((k) => `${k.name} (${k.solSpent} SOL)`)
                                .join(', ')
                            : selectedToken.twitterPulse?.xUrl
                              ? '0 KOL tape'
                              : 'Aucun lien X / KOL'}
                        </span>
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/60">
                      <span className="text-slate-500 dark:text-slate-400">4. Volume / Frais estimés (SOL)</span>
                      <span className="font-mono text-slate-900 dark:text-slate-100">
                        Vol ${Math.round(selectedStage.effectiveVolumeUsd).toLocaleString()} &middot; Fees {selectedStage.effectiveFeesSol.toFixed(2)} SOL
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-1.5">
                      <span className="text-slate-500 dark:text-slate-400">
                        5. Risk Guard Allocation ({config.maxPositionPct}% Cap)
                      </span>
                      <span className="font-mono text-slate-900 dark:text-white font-semibold">
                        {targetAllocationSol} SOL &middot; Score {selectedToken.agentScore}/100
                      </span>
                    </div>
                  </div>

                  {/* Actions */}
                  {openPos ? (
                    <div className="pt-2 space-y-3 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-500 dark:text-slate-400">
                          Open Paper Position ({openPos.remainingSol.toFixed(4)} SOL)
                        </span>
                        <span
                          className={`font-mono font-semibold ${
                            openPos.pnlPct >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {openPos.pnlPct >= 0 ? '+' : ''}
                          {openPos.pnlPct.toFixed(2)}% &middot; SL {openPos.botStopLossPct}%
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          disabled={busyAction === `sell-${selectedToken.mint}`}
                          onClick={() => onCashOut(selectedToken.mint, 0.5)}
                          className="flex-1 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-200 bg-amber-100 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-700 hover:bg-amber-200 dark:hover:bg-amber-900/70 rounded-lg whitespace-nowrap"
                        >
                          Cash Out 50% (2x)
                        </button>
                        <button
                          type="button"
                          disabled={busyAction === `sell-${selectedToken.mint}`}
                          onClick={() => onCashOut(selectedToken.mint, 1.0)}
                          className="flex-1 px-3 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-500 rounded-lg whitespace-nowrap"
                        >
                          Cash Out 100%
                        </button>
                        <button
                          type="button"
                          disabled={busyAction === `judge-${selectedToken.mint}`}
                          onClick={() => onRunJudge(selectedToken)}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 rounded-lg whitespace-nowrap"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          Judge
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="pt-2 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={
                          activeMints.has(selectedToken.mint) ||
                          busyAction === `buy-${selectedToken.mint}`
                        }
                        onClick={() => onBuyToken(selectedToken.mint)}
                        className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 dark:disabled:text-slate-400 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Paper Buy ({targetAllocationSol} SOL)
                      </button>

                      <button
                        type="button"
                        disabled={busyAction === `judge-${selectedToken.mint}`}
                        onClick={() => onRunJudge(selectedToken)}
                        className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {busyAction === `judge-${selectedToken.mint}`
                          ? 'Evaluating...'
                          : 'Ask AI Judge'}
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Select a trench token to inspect agent verdicts.
                </p>
              )}
            </div>

            {selectedToken && (
              <LiveCandleChart
                token={selectedToken}
                position={openPos}
                onBuyToken={onBuyToken}
                onCashOut={onCashOut}
                busyAction={busyAction}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
