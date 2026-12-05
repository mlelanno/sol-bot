import React, { useState } from 'react';
import { Plus, Sparkles, Trash2, ExternalLink } from 'lucide-react';
import type { J7WatchItem, NarrativeAuditEntry } from '../types';

interface J7NarrativeViewProps {
  j7Watchlist: J7WatchItem[];
  narrativeAudits: NarrativeAuditEntry[];
  hardwareStatus: {
    freeLlmReachable?: boolean;
    freeLlmModel?: string;
    ollamaReachable: boolean;
    ollamaModel: string;
    geminiConfigured: boolean;
    grokConfigured?: boolean;
  };
  onAddJ7Item: (item: { xHandle: string; walletAddress: string; note: string }) => Promise<void>;
  onRemoveJ7Item: (id: string) => Promise<void>;
  onEvaluateNarrative: (ticker: string, contextText: string) => Promise<string | null>;
}

export const J7NarrativeView: React.FC<J7NarrativeViewProps> = ({
  j7Watchlist,
  narrativeAudits,
  hardwareStatus,
  onAddJ7Item,
  onRemoveJ7Item,
  onEvaluateNarrative,
}) => {
  const [xHandle, setXHandle] = useState('');
  const [walletAddress, setWalletAddress] = useState('');
  const [note, setNote] = useState('');
  const [tickerInput, setTickerInput] = useState('SOLAGENT');
  const [narrativeText, setNarrativeText] = useState(
    'New Pump.fun launch (3m old) with $24k MC, two J7Tracker KOLs entered with 1.4 SOL each, organic community meme traction.'
  );
  const [judgeBusy, setJudgeBusy] = useState(false);
  const [judgeError, setJudgeError] = useState<string | null>(null);

  async function handleAddWatch(e: React.FormEvent) {
    e.preventDefault();
    if (!xHandle.trim() || !walletAddress.trim()) return;
    await onAddJ7Item({ xHandle, walletAddress, note });
    setXHandle('');
    setWalletAddress('');
    setNote('');
  }

  async function handleRunJudge(e: React.FormEvent) {
    e.preventDefault();
    if (!narrativeText.trim()) return;
    setJudgeBusy(true);
    setJudgeError(null);
    const err = await onEvaluateNarrative(tickerInput.trim() || 'TOKEN', narrativeText.trim());
    if (err) setJudgeError(err);
    setJudgeBusy(false);
  }

  const inputClass =
    'w-full bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500';

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left 6 cols: J7Tracker List */}
      <div className="xl:col-span-6 space-y-6">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 shadow-xs">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              J7Tracker Closed List (On-Chain Signal Bridge)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Zero X API cost: map X KOL handles from your J7Tracker list to their Solana wallets.
            </p>
          </div>

          <form onSubmit={handleAddWatch} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="j7-handle" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  X Handle
                </label>
                <input
                  id="j7-handle"
                  type="text"
                  value={xHandle}
                  onChange={(e) => setXHandle(e.target.value)}
                  placeholder="@kol_handle"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="j7-wallet" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  Solana Wallet Address
                </label>
                <input
                  id="j7-wallet"
                  type="text"
                  value={walletAddress}
                  onChange={(e) => setWalletAddress(e.target.value)}
                  placeholder="Solana pubkey..."
                  className={`${inputClass} font-mono`}
                />
              </div>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="text"
                aria-label="Watchlist note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Note (e.g. Early <5m trench sniper)"
                className="flex-1 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 rounded-lg whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" /> Add KOL
              </button>
            </div>
          </form>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/70 border-t border-slate-100 dark:border-slate-800 pt-2">
            {j7Watchlist.map((item) => (
              <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-white">{item.xHandle}</span>
                    <span className="text-slate-400">&middot;</span>
                    <a
                      href={`https://solscan.io/account/${item.walletAddress}`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono text-sky-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 truncate"
                    >
                      {item.walletAddress.slice(0, 6)}...{item.walletAddress.slice(-4)}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">{item.note}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveJ7Item(item.id)}
                  aria-label={`Remove ${item.xHandle}`}
                  className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right 6 cols: AI Judge */}
      <div className="xl:col-span-6 space-y-6">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 shadow-xs">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Narrative Judge Agent</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {hardwareStatus.freeLlmReachable ? (
                  <>
                    FreeLLMAPI ({hardwareStatus.freeLlmModel || 'auto'}):{' '}
                    <span className="text-emerald-600 dark:text-emerald-400">Online (:3001)</span>
                  </>
                ) : (
                  <>
                    FreeLLMAPI (:3001) / Ollama:{' '}
                    <span
                      className={
                        hardwareStatus.ollamaReachable
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }
                    >
                      {hardwareStatus.ollamaReachable
                        ? `Ollama Online (${hardwareStatus.ollamaModel})`
                        : 'Offline (Quant / Cloud Fallback)'}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          <form onSubmit={handleRunJudge} className="space-y-3">
            <div>
              <label htmlFor="judge-ticker" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                Token Ticker
              </label>
              <input
                id="judge-ticker"
                type="text"
                value={tickerInput}
                onChange={(e) => setTickerInput(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="judge-context" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                Token Narrative &amp; On-Chain Context
              </label>
              <textarea
                id="judge-context"
                rows={3}
                value={narrativeText}
                onChange={(e) => setNarrativeText(e.target.value)}
                className={inputClass}
              />
            </div>
            <button
              type="submit"
              disabled={judgeBusy}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 rounded-lg"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {judgeBusy ? 'Running Judge...' : 'Evaluate Narrative'}
            </button>
            {judgeError && <p className="text-xs text-red-600 dark:text-red-400">{judgeError}</p>}
          </form>

          <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Recent Judge Verdicts ({narrativeAudits.length})
            </h3>
            {narrativeAudits.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No narrative evaluations recorded in this session yet.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                {narrativeAudits.map((a) => (
                  <div
                    key={a.id}
                    className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {a.ticker} &middot; {a.narrativeStrength}/45 pts
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {a.provider} &middot; {a.shillPatternDetected ? 'SHILL' : a.externalCatalyst ? 'CATALYST' : 'ORGANIC'}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{a.summary}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
