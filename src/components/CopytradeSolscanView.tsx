import React, { useState } from 'react';
import { ExternalLink, Search, UserCheck, UserMinus, AlertTriangle } from 'lucide-react';
import type { Tier1Wallet, WalletAnalysis } from '../types';

interface CopytradeSolscanViewProps {
  tier1Wallets: Tier1Wallet[];
  trackedWalletsCount: number;
  onPromoteTier1: (wallet: {
    address: string;
    name: string;
    winrate: number;
    totalPnl: number;
    calls: number;
    medianHoldSeconds: number;
  }) => Promise<void>;
  onRemoveTier1: (address: string) => Promise<void>;
}

export const CopytradeSolscanView: React.FC<CopytradeSolscanViewProps> = ({
  tier1Wallets,
  trackedWalletsCount,
  onPromoteTier1,
  onRemoveTier1,
}) => {
  const [queryAddress, setQueryAddress] = useState(
    tier1Wallets[0]?.address || 'CyaE1VxvBrahnPWkqm5VsdCvyS2QmNht2UFrKJHga54o'
  );
  const [analysis, setAnalysis] = useState<WalletAnalysis | null>(null);
  const [solscanUrl, setSolscanUrl] = useState('');
  const [isTier1, setIsTier1] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function inspectWallet(targetAddress: string) {
    const clean = targetAddress.trim();
    if (!clean) {
      setError('Enter a valid Solana wallet address.');
      return;
    }
    setQueryAddress(clean);
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/wallet/${encodeURIComponent(clean)}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to inspect wallet.');
        setAnalysis(null);
      } else {
        setAnalysis(data.analysis);
        setSolscanUrl(data.solscanUrl);
        setIsTier1(Boolean(data.isTier1));
      }
    } catch {
      setError('Network error while inspecting wallet.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void inspectWallet(queryAddress);
  }

  return (
    <div className="space-y-6">
      {/* Wallet Lookup Form */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Solscan &amp; Copytrade Wallet Analyzer
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Detect copytrade farmers (&lt;45s median hold) vs sustainable Tier 1 wallets across{' '}
              <span className="font-mono text-slate-800 dark:text-slate-200">{trackedWalletsCount}</span> tracked KOLs.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-3">
          <label htmlFor="wallet-address-input" className="sr-only">
            Solana wallet address
          </label>
          <input
            id="wallet-address-input"
            type="text"
            value={queryAddress}
            onChange={(e) => setQueryAddress(e.target.value)}
            placeholder="Paste Solana wallet address..."
            className="flex-1 min-w-0 w-full sm:w-auto bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg px-3.5 py-2 text-xs font-mono text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 rounded-lg whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5" />
            {loading ? 'Inspecting...' : 'Analyze Wallet'}
          </button>
        </form>

        {error && <p className="mt-2.5 text-xs text-red-600 dark:text-red-400">{error}</p>}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left 5 cols: Tier 1 Copytrade Leaderboard */}
        <div className="xl:col-span-5 min-w-0 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs">
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Tier 1 Copiable Wallets</h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{tier1Wallets.length} active</span>
          </div>
          {tier1Wallets.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
              No Tier 1 wallets saved yet. Analyze a wallet and promote it.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {tier1Wallets.map((w) => (
                <div
                  key={w.address}
                  className="p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/30"
                >
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => void inspectWallet(w.address)}
                      className="text-xs font-semibold text-slate-900 dark:text-white hover:text-sky-600 dark:hover:text-blue-400 text-left block truncate"
                    >
                      {w.name}
                    </button>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                      {w.address.slice(0, 8)}...{w.address.slice(-6)} &middot; Hold{' '}
                      {w.medianHoldSeconds}s
                    </div>
                  </div>
                  <div className="text-right shrink-0 flex items-center gap-3">
                    <div>
                      <div className="text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                        +{w.totalPnl.toFixed(1)} SOL
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        WR {w.winrate.toFixed(1)}%
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveTier1(w.address)}
                      aria-label={`Remove ${w.name} from Tier 1`}
                      className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <UserMinus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right 7 cols: Wallet X-Ray Result */}
        <div className="xl:col-span-7 min-w-0 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs">
          {!analysis ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-sm text-slate-800 dark:text-slate-300 font-medium">
                Select a Tier 1 wallet or paste a Solana address to run Copytrade X-Ray.
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Checks median hold duration, rug exposure, winrate, and verifies whether the wallet
                is genuinely copiable or dumping on followers.
              </p>
              <button
                type="button"
                onClick={() => void inspectWallet(queryAddress)}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 rounded-lg"
              >
                Inspect Selected Wallet
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">{analysis.label}</h3>
                    <span
                      className={`text-xs font-mono font-semibold ${
                        analysis.verdict === 'TIER_1_COPIABLE'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : analysis.verdict === 'FARMER'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {analysis.verdict === 'TIER_1_COPIABLE'
                        ? 'Copiable Tier 1'
                        : analysis.verdict === 'FARMER'
                          ? 'Farmer Warning'
                          : 'Watchlist'}
                    </span>
                  </div>
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5 break-all">
                    {analysis.address} &middot; Source: {analysis.source}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <a
                    href={solscanUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md whitespace-nowrap"
                  >
                    Open Solscan <ExternalLink className="w-3 h-3" />
                  </a>
                  {analysis.verdict !== 'FARMER' && (
                    <button
                      type="button"
                      disabled={isTier1}
                      onClick={() =>
                        onPromoteTier1({
                          address: analysis.address,
                          name: analysis.label,
                          winrate: analysis.winratePct,
                          totalPnl: analysis.realizedPnlSol,
                          calls: analysis.totalTrades,
                          medianHoldSeconds: analysis.medianHoldSeconds,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 dark:disabled:text-slate-400 rounded-md whitespace-nowrap"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      {isTier1 ? 'In Tier 1' : 'Promote to Tier 1'}
                    </button>
                  )}
                </div>
              </div>

              {/* Copyability Verdict */}
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 flex items-start gap-3 text-xs">
                {analysis.verdict === 'FARMER' && (
                  <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    Copyability Score {analysis.copyabilityScore}/100:{' '}
                  </span>
                  <span className="text-slate-600 dark:text-slate-300">{analysis.verdictReason}</span>
                </div>
              </div>

              {/* Metrics Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="p-3 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Winrate</div>
                  <div className="text-base font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                    {analysis.winratePct}%
                  </div>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Realized PnL</div>
                  <div
                    className={`text-base font-mono font-semibold mt-0.5 ${
                      analysis.realizedPnlSol >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {analysis.realizedPnlSol >= 0 ? '+' : ''}
                    {analysis.realizedPnlSol} SOL
                  </div>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Median Hold</div>
                  <div
                    className={`text-base font-mono font-semibold mt-0.5 ${
                      analysis.medianHoldSeconds < 45
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {analysis.medianHoldSeconds}s
                  </div>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Rug Exposure</div>
                  <div className="text-base font-mono font-semibold text-amber-600 dark:text-amber-400 mt-0.5">
                    {analysis.rugRatePct}%
                  </div>
                </div>
              </div>

              {/* Recent Trades */}
              <div>
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Recent Wallet Swaps ({analysis.recentTrades.length})
                </h4>
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#0B0F17]">
                        <th className="py-2 px-3 font-medium">Token</th>
                        <th className="py-2 px-3 font-medium text-right">Buy (SOL)</th>
                        <th className="py-2 px-3 font-medium text-right">Sell (SOL)</th>
                        <th className="py-2 px-3 font-medium text-right">Hold</th>
                        <th className="py-2 px-3 font-medium text-right">Net</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {analysis.recentTrades.map((t, idx) => {
                        const net = Number((t.sellSol - t.buySol).toFixed(2));
                        return (
                          <tr key={`${t.mint}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                            <td className="py-2 px-3 font-medium text-slate-900 dark:text-white">{t.ticker}</td>
                            <td className="py-2 px-3 text-right font-mono text-slate-600 dark:text-slate-300">
                              {t.buySol.toFixed(2)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono text-slate-600 dark:text-slate-300">
                              {t.sellSol.toFixed(2)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono text-slate-600 dark:text-slate-300">
                              {t.holdSeconds}s
                            </td>
                            <td
                              className={`py-2 px-3 text-right font-mono font-medium ${
                                net >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {net >= 0 ? '+' : ''}
                              {net.toFixed(2)} SOL
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
