import React, { useRef, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, RefreshCw, Upload, X } from 'lucide-react';
import type { ActivePosition, WalletTradeEvent } from '../types';

interface WalletTapeSidebarProps {
  events: WalletTradeEvent[];
  trackedWalletsCount: number;
  selectedMint: string;
  positionsByMint: Map<string, ActivePosition>;
  onSelectTradeToken: (mint: string) => void;
  onRefreshLiveTape: () => Promise<void>;
  onImportWallets: (rawText: string) => Promise<{ ok: boolean; message: string }>;
  onDirectBuy: (mint: string) => Promise<void>;
  onDirectCashOut: (mint: string, ratio: number) => Promise<void>;
  busyAction: string | null;
}

export const WalletTapeSidebar: React.FC<WalletTapeSidebarProps> = ({
  events,
  trackedWalletsCount,
  selectedMint,
  positionsByMint,
  onSelectTradeToken,
  onRefreshLiveTape,
  onImportWallets,
  onDirectBuy,
  onDirectCashOut,
  busyAction,
}) => {
  const [buysOnly, setBuysOnly] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const visibleEvents = buysOnly ? events.filter((e) => e.side === 'BUY') : events;

  async function handleImportSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!importText.trim()) return;
    const res = await onImportWallets(importText);
    setImportStatus(res.message);
    if (res.ok) {
      setImportText('');
      setTimeout(() => {
        setImportOpen(false);
        setImportStatus(null);
      }, 1400);
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setImportText(text);
    const res = await onImportWallets(text);
    setImportStatus(res.message);
    if (res.ok) {
      setImportText('');
      setTimeout(() => {
        setImportOpen(false);
        setImportStatus(null);
      }, 1400);
    }
    e.target.value = '';
  }

  return (
    <div className="flex flex-col h-full bg-white dark:bg-[#0D121C]">
      {/* Brand + Tracked Count */}
      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-display font-bold tracking-tight text-slate-900 dark:text-white">
            TrenchDesk
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            Wallet Tape &middot; {trackedWalletsCount} tracked
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setImportOpen((prev) => !prev)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-md whitespace-nowrap"
          >
            <Upload className="w-3 h-3" />
            Import
          </button>
          <button
            type="button"
            disabled={busyAction === 'tape-sync'}
            onClick={() => void onRefreshLiveTape()}
            aria-label="Synchroniser le flux on-chain en direct"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 rounded-md whitespace-nowrap"
          >
            <RefreshCw className={`w-3 h-3 ${busyAction === 'tape-sync' ? 'animate-spin' : ''}`} />
            Live
          </button>
        </div>
      </div>

      {/* Collapsible Wallet File Importer */}
      {importOpen && (
        <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900 dark:text-white">
              Import Tracked Wallets (JSON / CSV / TXT)
            </span>
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              aria-label="Close wallet importer"
              className="text-slate-400 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.txt,.csv"
            onChange={(e) => void handleFileChange(e)}
            aria-label="Upload tracked wallets file"
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full py-1.5 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-md border border-slate-200 dark:border-slate-700"
          >
            Choose Wallet File (.json / .txt / .csv)
          </button>
          <form onSubmit={(e) => void handleImportSubmit(e)} className="space-y-2">
            <textarea
              rows={3}
              aria-label="Paste tracked wallets list"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={'Paste addresses or Padre JSON:\nCentit, <address>\nMega, <address>'}
              className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-[11px] font-mono text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              className="w-full py-1.5 px-3 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-md"
            >
              Load Wallets into Tape
            </button>
          </form>
          {importStatus && <p className="text-[11px] text-emerald-600 dark:text-emerald-400">{importStatus}</p>}
        </div>
      )}

      {/* Tape Filter Bar */}
      <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setBuysOnly(false)}
            className={`px-2 py-1 rounded font-medium ${
              !buysOnly
                ? 'bg-slate-900 dark:bg-slate-800 text-white'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            All ({events.length})
          </button>
          <button
            type="button"
            onClick={() => setBuysOnly(true)}
            className={`px-2 py-1 rounded font-medium ${
              buysOnly
                ? 'bg-slate-900 dark:bg-slate-800 text-white'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Buys Only
          </button>
        </div>
        <span className="text-slate-500 dark:text-slate-400">Live &middot; Paper</span>
      </div>

      {/* Live Tracked Wallet Trades List */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
        {visibleEvents.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            Aucun swap on-chain capturé pour le moment. Cliquez sur Live pour scanner les pools actifs.
          </div>
        ) : (
          visibleEvents.map((ev) => {
            const isSelected = selectedMint === ev.mint;
            const openPos = positionsByMint.get(ev.mint);
            const isBuy = ev.side === 'BUY';
            return (
              <div
                key={ev.id}
                className={`p-3 transition-colors ${
                  isSelected
                    ? 'bg-slate-100 dark:bg-slate-800/70'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/35'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectTradeToken(ev.mint)}
                    className="flex items-center gap-1.5 min-w-0 text-left group"
                  >
                    {isBuy ? (
                      <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : (
                      <ArrowDownLeft className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
                    )}
                    <span className="text-xs font-semibold text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-blue-400 truncate">
                      {ev.walletName}
                    </span>
                  </button>
                  <span
                    className={`text-[11px] font-mono font-semibold shrink-0 ${
                      isBuy ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {ev.side} {ev.solAmount.toFixed(2)} SOL
                  </span>
                </div>

                <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => onSelectTradeToken(ev.mint)}
                    className="font-mono font-medium text-slate-600 dark:text-slate-200 hover:text-sky-600 dark:hover:text-blue-400 truncate text-left"
                  >
                    {ev.ticker} &middot; ${(ev.mcUsd / 1000).toFixed(1)}k &middot;{' '}
                    {ev.ageMinutes.toFixed(1)}m
                  </button>

                  {openPos ? (
                    <button
                      type="button"
                      onClick={() => void onDirectCashOut(ev.mint, 0.5)}
                      className="px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-800/70 hover:bg-amber-200 dark:hover:bg-amber-900/60 rounded whitespace-nowrap shrink-0"
                    >
                      Cash Out 50%
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyAction === `buy-${ev.mint}`}
                      onClick={() => void onDirectBuy(ev.mint)}
                      className="px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/70 border border-emerald-300 dark:border-emerald-800/70 hover:bg-emerald-200 dark:hover:bg-emerald-900/60 rounded whitespace-nowrap shrink-0"
                    >
                      Paper Buy
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
