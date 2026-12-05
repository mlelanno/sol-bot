import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  Brain,
  KeyRound,
  Layers,
  Moon,
  PauseCircle,
  PlayCircle,
  Radar,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trophy,
  X,
} from 'lucide-react';
import { WalletTapeSidebar } from './components/WalletTapeSidebar';
import { ArenaView } from './components/ArenaView';
import { AgentSquadView } from './components/AgentSquadView';
import { TrenchesView } from './components/TrenchesView';
import { PositionsView } from './components/PositionsView';
import { CopytradeSolscanView } from './components/CopytradeSolscanView';
import { J7NarrativeView } from './components/J7NarrativeView';
import { AgentsConfigView } from './components/AgentsConfigView';
import { LearningLabView } from './components/LearningLabView';
import { SetupModal } from './components/SetupModal';
import type {
  ActivePosition,
  BotEngineId,
  BotSlotId,
  BotStrategyId,
  DashboardState,
  SquadCycleReport,
  TraderConfig,
  TrenchToken,
} from './types';
import {
  BOT_ENGINE_IDS,
  BOT_ENGINES,
  BOT_STRATEGY_IDS,
  BOT_STRATEGIES,
  makeBotSlotId,
  resolveBotEngineId,
  resolveBotStrategyId,
} from './lib/engines/arenaEngine';

type TabId = 'arena' | 'squad' | 'trenches' | 'positions' | 'copytrade' | 'j7' | 'learning' | 'config' | 'tape';

const NAV_ITEMS: Array<{
  id: Exclude<TabId, 'tape'>;
  label: string;
  mobileLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'arena', label: 'Arène 4×4 (16)', mobileLabel: 'Arène', icon: Trophy },
  { id: 'squad', label: 'Agent Orbit', mobileLabel: 'Orbit', icon: Bot },
  { id: 'trenches', label: 'Trenches <10m', mobileLabel: 'Trenches', icon: Radar },
  { id: 'positions', label: 'Positions & Paliers', mobileLabel: 'Positions', icon: Layers },
  { id: 'copytrade', label: 'Copytrade & Solscan', mobileLabel: 'Wallets', icon: Search },
  { id: 'j7', label: 'J7Tracker & AI', mobileLabel: 'J7 & AI', icon: Sparkles },
  { id: 'learning', label: 'Lab Auto-IA', mobileLabel: 'Lab IA', icon: Brain },
  { id: 'config', label: 'Agents & Risk Guard', mobileLabel: 'Config', icon: SlidersHorizontal },
];

export default function App() {
  const [showSetup, setShowSetup] = useState<boolean>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') return false;
      return params.get('setup') === '1';
    } catch {
      return false;
    }
  });
  const [apiKeyHeader, setApiKeyHeader] = useState<string>(() => {
    try {
      return sessionStorage.getItem('trenchdesk-api-key') || '';
    } catch {
      return '';
    }
  });
  const [activeTab, setActiveTab] = useState<TabId>('arena');
  const [selectedBotId, setSelectedBotId] = useState<BotSlotId>('baseline__s1_migrated');
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('trenchdesk-theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [state, setState] = useState<DashboardState | null>(null);
  const [selectedMint, setSelectedMint] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const handleApiKeyChange = useCallback((nextKey: string) => {
    setApiKeyHeader(nextKey);
    try {
      if (nextKey.trim()) sessionStorage.setItem('trenchdesk-api-key', nextKey.trim());
      else sessionStorage.removeItem('trenchdesk-api-key');
    } catch {
      // Ignore storage errors in restricted iframes
    }
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('trenchdesk-theme', isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors in restricted iframes
    }
  }, [isDark]);

  const fetchState = useCallback(async () => {
    try {
      const headers: Record<string, string> = {};
      if (apiKeyHeader.trim()) headers['x-api-key'] = apiKeyHeader.trim();
      const res = await fetch(`/api/state?botId=${encodeURIComponent(selectedBotId)}`, { headers });
      if (res.status === 401) {
        setShowSetup(true);
        setLoading(false);
        return;
      }
      if (!res.ok) throw new Error('Failed to load dashboard state');
      const data = (await res.json()) as DashboardState;
      setState(data);
      setSelectedMint((prev) => prev || data.trenches[0]?.mint || '');
    } catch {
      setNotice({ kind: 'err', text: 'Unable to reach TrenchDesk backend on port 3000.' });
    } finally {
      setLoading(false);
    }
  }, [selectedBotId, apiKeyHeader]);

  useEffect(() => {
    void fetchState();
    const timer = setInterval(() => {
      void fetchState();
    }, 8000);
    return () => clearInterval(timer);
  }, [fetchState]);

  useEffect(() => {
    const bridge = (window as Window & {
      trenchdeskDesktop?: { onOpenSetup?: (cb: () => void) => () => void };
    }).trenchdeskDesktop;
    if (!bridge?.onOpenSetup) return;
    return bridge.onOpenSetup(() => setShowSetup(true));
  }, []);

  const activeMints = useMemo(
    () => new Set((state?.positions || []).map((p) => p.mint)),
    [state?.positions]
  );

  const positionsByMint = useMemo(() => {
    const map = new Map<string, ActivePosition>();
    for (const p of state?.positions || []) {
      map.set(p.mint, p);
    }
    return map;
  }, [state?.positions]);

  async function handleTogglePause() {
    if (!state) return;
    setBusyAction('toggle-pause');
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botPaused: !state.config.botPaused, botId: selectedBotId }),
      });
      if (!res.ok) throw new Error('Failed to update engine status');
      await fetchState();
      setNotice({
        kind: 'ok',
        text: !state.config.botPaused
          ? 'Engine paused via Kill Switch. New entries blocked.'
          : 'Engine resumed for ultra-early <10m trenches.',
      });
    } catch {
      setNotice({ kind: 'err', text: 'Failed to toggle engine status.' });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleBotPause(botId: BotSlotId, paused: boolean) {
    setBusyAction(`pause-${botId}`);
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botPaused: paused, botId }),
      });
      if (!res.ok) throw new Error('Failed to update bot pause');
      await fetchState();
      setNotice({
        kind: 'ok',
        text: paused
          ? `Bot ${botId} mis en pause.`
          : `Bot ${botId} réactivé dans l'Arène.`,
      });
    } catch {
      setNotice({ kind: 'err', text: 'Impossible de modifier le statut du bot.' });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRunArenaCycle() {
    setBusyAction('arena-cycle');
    try {
      const res = await fetch('/api/arena/run-cycle', { method: 'POST' });
      const data = (await res.json()) as {
        cycles?: Record<string, SquadCycleReport | null>;
        bots?: Array<{ status: string }>;
        error?: string;
      };
      await fetchState();
      if (!res.ok) {
        setNotice({ kind: 'err', text: data.error || 'Échec du cycle Arène 16 bots.' });
      } else {
        const cycleEntries = Object.values(data.cycles || {});
        const executed = cycleEntries.filter((c): c is SquadCycleReport => Boolean(c));
        const buys = executed.filter((r) => r.outcome === 'PAPER_BUY').length;
        const pausedApi = (data.bots || []).filter((b) => b.status === 'PAUSED_API_LIMIT').length;
        const pauseNote = pausedApi > 0 ? ` · ${pausedApi} bot(s) en pause API équitable` : '';
        setNotice({
          kind: 'ok',
          text:
            executed.length > 0
              ? `Cycle Arène exécuté : ${executed.length} analyse(s), ${buys} PAPER BUY${pauseNote}.`
              : `Cycle Arène vérifié : aucun nouveau candidat éligible sur ce tick${pauseNote}.`,
        });
      }
    } catch {
      setNotice({ kind: 'err', text: 'Erreur réseau lors du cycle Arène.' });
    } finally {
      setBusyAction(null);
    }
  }

  const handleRunSquadCycle = useCallback(
    async (mint?: string, silent = false) => {
      if (!silent) setBusyAction('squad-cycle');
      try {
        const res = await fetch('/api/squad/run-cycle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(mint ? { mint, botId: selectedBotId } : { botId: selectedBotId }),
        });
        const data = (await res.json()) as { cycle?: SquadCycleReport; error?: string };
        await fetchState();
        if (!res.ok || !data.cycle) {
          if (!silent) {
            setNotice({ kind: 'err', text: data.error || 'Failed to run 5-Agent Squad cycle.' });
          }
          return;
        }
        if (!silent) {
          setSelectedMint(data.cycle.mint);
          setNotice({
            kind: data.cycle.outcome === 'PAPER_BUY' ? 'ok' : 'err',
            text:
              data.cycle.outcome === 'PAPER_BUY'
                ? `5-Agent Squad PAPER BUY: ${data.cycle.ticker} (${data.cycle.allocatedSol.toFixed(4)} SOL · ${data.cycle.provider}).`
                : `5-Agent Squad VETOED ${data.cycle.ticker} (${data.cycle.steps.find((s) => s.verdict === 'VETO')?.agentName || 'Guard'}).`,
          });
        }
      } catch {
        if (!silent) {
          setNotice({ kind: 'err', text: 'Network error running 5-Agent Squad cycle.' });
        }
      } finally {
        if (!silent) setBusyAction(null);
      }
    },
    [fetchState, selectedBotId]
  );

  async function handleToggleAutopilot() {
    if (!state) return;
    setBusyAction('autopilot');
    try {
      const res = await fetch('/api/squad/autopilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !state.squadAutopilot }),
      });
      if (!res.ok) throw new Error('Failed to toggle autopilot');
      await fetchState();
      setNotice({
        kind: 'ok',
        text: !state.squadAutopilot
          ? 'Auto-Pilot activé sur le serveur (cycle 24s) : données de marché réelles, exécution simulée en continu.'
          : 'Auto-Pilot mis en pause.',
      });
    } catch {
      setNotice({ kind: 'err', text: 'Failed to toggle Auto-Pilot.' });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleScanTrench() {
    setBusyAction('scan');
    try {
      const res = await fetch('/api/trenches/scan', { method: 'POST' });
      const data = (await res.json()) as { token?: TrenchToken };
      await fetchState();
      if (data.token) {
        setSelectedMint(data.token.mint);
        setNotice({
          kind: 'ok',
          text: `Discovered ${data.token.ticker} (${data.token.ageMinutes.toFixed(1)}m · $${(data.token.marketCapUsd / 1000).toFixed(1)}k MC · Score ${data.token.agentScore}/100).`,
        });
      }
    } catch {
      setNotice({ kind: 'err', text: 'Failed to scan Pump.fun trench feed.' });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRefreshLiveTape() {
    setBusyAction('tape-sync');
    try {
      const res = await fetch('/api/tape/refresh', { method: 'POST' });
      const data = (await res.json()) as {
        event?: { walletName: string; side: string; solAmount: number; ticker: string; mint: string };
        count?: number;
        error?: string;
      };
      await fetchState();
      if (data.event) {
        setSelectedMint(data.event.mint);
        setNotice({
          kind: 'ok',
          text: `Live On-Chain Tape (${data.count ?? 1} swaps): ${data.event.walletName} ${data.event.side} ${data.event.solAmount} SOL sur ${data.event.ticker}.`,
        });
      } else if (data.error) {
        setNotice({ kind: 'err', text: data.error });
      }
    } catch {
      setNotice({ kind: 'err', text: 'Impossible de synchroniser les swaps on-chain en direct.' });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleImportWallets(rawText: string): Promise<{ ok: boolean; message: string }> {
    try {
      const res = await fetch('/api/wallets/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawText }),
      });
      const data = (await res.json()) as {
        importedCount?: number;
        evmSkipped?: number;
        totalTracked?: number;
        error?: string;
      };
      if (!res.ok) {
        return { ok: false, message: data.error || 'Import failed.' };
      }
      await fetchState();
      const evmNote =
        data.evmSkipped && data.evmSkipped > 0
          ? ` (${data.evmSkipped} adresse(s) BSC 0x ignorées)`
          : '';
      const msg = `${data.importedCount ?? 0} wallet(s) Solana importé(s)${evmNote} · ${data.totalTracked ?? 0} suivis.`;
      setNotice({ kind: 'ok', text: msg });
      return { ok: true, message: msg };
    } catch {
      return { ok: false, message: 'Network error importing wallet file.' };
    }
  }

  async function handleBuyToken(mint: string) {
    setBusyAction(`buy-${mint}`);
    try {
      const res = await fetch(
        `/api/trenches/${encodeURIComponent(mint)}/buy?botId=${encodeURIComponent(selectedBotId)}`,
        {
          method: 'POST',
        }
      );
      const data = (await res.json()) as {
        approved?: boolean;
        reasons?: string[];
        allocatedSol?: number;
        error?: string;
        position?: { ticker: string; botStopLossPct: number };
      };
      await fetchState();
      if (!res.ok || !data.approved) {
        setNotice({
          kind: 'err',
          text: `Risk Guard blocked entry: ${(data.reasons || [data.error || 'Rejected']).join(' · ')}`,
        });
      } else {
        setSelectedMint(mint);
        setNotice({
          kind: 'ok',
          text: `Paper Buy opened on ${data.position?.ticker || mint.slice(0, 6)} (${data.allocatedSol} SOL · Bot SL ${data.position?.botStopLossPct}%).`,
        });
      }
    } catch {
      setNotice({ kind: 'err', text: 'Network error during Paper Buy execution.' });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRunJudge(token: TrenchToken) {
    setBusyAction(`judge-${token.mint}`);
    try {
      const res = await fetch('/api/judge/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mint: token.mint, ticker: token.ticker }),
      });
      const data = (await res.json()) as {
        audit?: { provider: string; narrativeStrength: number; summary: string };
        error?: string;
      };
      await fetchState();
      if (!res.ok || !data.audit) {
        setNotice({
          kind: 'err',
          text: data.error || 'Narrative Judge evaluation failed.',
        });
      } else {
        setNotice({
          kind: 'ok',
          text: `${token.ticker} Judge (${data.audit.provider}) · ${data.audit.narrativeStrength}/45 pts: ${data.audit.summary}`,
        });
      }
    } catch {
      setNotice({ kind: 'err', text: 'Network error calling AI Narrative Judge.' });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSyncLivePrices() {
    setBusyAction('sync-prices');
    try {
      const res = await fetch('/api/positions/sync-prices', { method: 'POST' });
      const data = (await res.json()) as { events?: string[] };
      await fetchState();
      setNotice({
        kind: 'ok',
        text:
          data.events && data.events.length > 0
            ? data.events.join(' | ')
            : 'Données de marché réelles (DexScreener) synchronisées sur les positions simulées.',
      });
    } catch {
      setNotice({ kind: 'err', text: 'Échec de synchronisation des prix DexScreener.' });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleManualSell(mint: string, ratio: number) {
    setBusyAction(`sell-${mint}`);
    try {
      const res = await fetch(`/api/positions/${encodeURIComponent(mint)}/sell`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ratio, botId: selectedBotId }),
      });
      const data = (await res.json()) as { pnlSol?: number; error?: string };
      await fetchState();
      if (!res.ok) {
        setNotice({ kind: 'err', text: data.error || 'Paper cash out failed.' });
      } else {
        setNotice({
          kind: 'ok',
          text: `Paper Cash Out ${Math.round(ratio * 100)}% executed (${(data.pnlSol ?? 0) >= 0 ? '+' : ''}${data.pnlSol ?? 0} SOL).`,
        });
      }
    } catch {
      setNotice({ kind: 'err', text: 'Network error during paper cash out.' });
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePromoteTier1(wallet: {
    address: string;
    name: string;
    winrate: number;
    totalPnl: number;
    calls: number;
    medianHoldSeconds: number;
  }) {
    await fetch('/api/wallets/tier1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...wallet, action: 'add' }),
    });
    await fetchState();
    setNotice({ kind: 'ok', text: `${wallet.name} promoted to Tier 1 Copytrade list.` });
  }

  async function handleRemoveTier1(address: string) {
    await fetch('/api/wallets/tier1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address, action: 'remove' }),
    });
    await fetchState();
  }

  async function handleAddJ7Item(item: { xHandle: string; walletAddress: string; note: string }) {
    await fetch('/api/j7tracker', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...item, action: 'add' }),
    });
    await fetchState();
    setNotice({ kind: 'ok', text: `${item.xHandle} mapped to J7Tracker on-chain feed.` });
  }

  async function handleRemoveJ7Item(id: string) {
    await fetch('/api/j7tracker', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, action: 'remove' }),
    });
    await fetchState();
  }

  async function handleEvaluateNarrative(ticker: string, contextText: string): Promise<string | null> {
    try {
      const res = await fetch('/api/judge/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticker, contextText }),
      });
      const data = (await res.json()) as { error?: string };
      await fetchState();
      if (!res.ok) return data.error || 'Judge evaluation failed';
      return null;
    } catch {
      return 'Network error calling Judge endpoint';
    }
  }

  async function handleSaveConfig(next: Partial<TraderConfig>) {
    await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    });
    await fetchState();
    setNotice({ kind: 'ok', text: 'Trader mandate and Risk Guard limits updated.' });
  }

  async function handleResetLedger() {
    setBusyAction('reset-ledger');
    try {
      const res = await fetch('/api/ledger/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resetConfig: true }),
      });
      if (!res.ok) throw new Error('Reset failed');
      await fetchState();
      setNotice({
        kind: 'ok',
        text: 'Arène 16 bots (4×4) réinitialisée sur disque (16 × 2.0000 SOL isolés).',
      });
    } catch {
      setNotice({ kind: 'err', text: 'Impossible de réinitialiser le ledger Paper.' });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleTrainLearning(useAi = true) {
    setBusyAction('learning-train');
    try {
      const res = await fetch('/api/learning/train', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ useAi, botId: selectedBotId }),
      });
      const data = (await res.json()) as {
        appliedStrategyName?: string | null;
        learningState?: DashboardState['learningState'];
      };
      await fetchState();
      if (!res.ok) {
        setNotice({ kind: 'err', text: "Échec du cycle d'auto-apprentissage." });
      } else if (data.appliedStrategyName) {
        setNotice({
          kind: 'ok',
          text: `Auto-Evolve : stratégie « ${data.appliedStrategyName} » promue automatiquement.`,
        });
      } else {
        const best = data.learningState?.bestStrategy;
        setNotice({
          kind: 'ok',
          text: best
            ? `Cycle Replay terminé (${data.learningState?.totalReplayTokens ?? 0} coins) · Meilleure : ${best.name} (${best.netPnlSol >= 0 ? '+' : ''}${best.netPnlSol.toFixed(4)} SOL).`
            : "Cycle d'entraînement terminé.",
        });
      }
    } catch {
      setNotice({ kind: 'err', text: "Erreur réseau lors de l'entraînement IA." });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleApplyStrategy(strategyId: string) {
    setBusyAction(`learning-apply-${strategyId}`);
    try {
      const res = await fetch('/api/learning/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ strategyId, botId: selectedBotId }),
      });
      const data = (await res.json()) as { appliedName?: string; error?: string };
      await fetchState();
      if (!res.ok) {
        setNotice({ kind: 'err', text: data.error || 'Impossible d’appliquer la stratégie.' });
      } else {
        setNotice({
          kind: 'ok',
          text: `Paramètres de « ${data.appliedName || strategyId} » appliqués au moteur actif.`,
        });
      }
    } catch {
      setNotice({ kind: 'err', text: 'Erreur réseau en appliquant la stratégie.' });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleAutoEvolve() {
    if (!state) return;
    setBusyAction('learning-auto');
    try {
      const nextEnabled = !state.learningState?.autoEvolveEnabled;
      const res = await fetch('/api/learning/auto-evolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      await fetchState();
      if (res.ok) {
        setNotice({
          kind: 'ok',
          text: nextEnabled
            ? 'Auto-Evolve activé : promotion automatique uniquement si un challenger surclasse la baseline hors-échantillon (OOS >= 30 trades, PF >= 1.2, delta >= +0.02 SOL).'
            : 'Auto-Evolve désactivé (validation manuelle requise).',
        });
      }
    } catch {
      setNotice({ kind: 'err', text: 'Impossible de modifier Auto-Evolve.' });
    } finally {
      setBusyAction(null);
    }
  }

  function handleSelectFromLeftTape(mint: string) {
    setSelectedMint(mint);
    if (activeTab === 'tape') {
      setActiveTab('squad');
    }
  }

  const currentNavLabel =
    activeTab === 'tape'
      ? 'Wallet Tape'
      : NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'Agent Orbit';

  const closeSetupModal = useCallback(() => {
    setShowSetup(false);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('setup');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {
      // Ignore history restrictions
    }
  }, []);

  if (loading && !state && !showSetup) {
    return (
      <div className="min-h-screen bg-[#F3F6FA] dark:bg-[#0B0F17] text-slate-800 dark:text-slate-200 flex items-center justify-center p-6">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Initializing TrenchDesk Night Desk...
        </p>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="min-h-screen bg-[#F3F6FA] dark:bg-[#0B0F17] text-slate-800 dark:text-slate-200 flex flex-col items-center justify-center p-6 gap-4">
        <p className="text-sm text-red-600 dark:text-red-400">Unable to load TrenchDesk state.</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchState()}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 rounded-lg"
          >
            Retry Connection
          </button>
          <button
            type="button"
            onClick={() => setShowSetup(true)}
            className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Clés API (.env)
          </button>
        </div>
        <SetupModal
          open={showSetup}
          apiKeyHeader={apiKeyHeader}
          onApiKeyHeaderChange={handleApiKeyChange}
          onEnvSaved={() => void fetchState()}
          onClose={closeSetupModal}
        />
      </div>
    );
  }

  const { config, metrics } = state;

  return (
    <div className="min-h-screen bg-[#F3F6FA] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Persistent Left Panel: Live Tracked Wallet Trades (Desktop) */}
      <aside
        aria-label="Tracked wallets trade feed"
        className="hidden lg:flex lg:w-80 lg:shrink-0 lg:flex-col lg:h-screen lg:sticky lg:top-0 border-r border-slate-200 dark:border-slate-800"
      >
        <WalletTapeSidebar
          events={state.walletTapeFeed}
          trackedWalletsCount={state.trackedWalletsCount}
          selectedMint={selectedMint}
          positionsByMint={positionsByMint}
          onSelectTradeToken={handleSelectFromLeftTape}
          onRefreshLiveTape={handleRefreshLiveTape}
          onImportWallets={handleImportWallets}
          onDirectBuy={handleBuyToken}
          onDirectCashOut={handleManualSell}
          busyAction={busyAction}
        />
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Single crisp header + Desktop tabs */}
        <header className="border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0D121C]/95 px-4 sm:px-6 pt-3.5 pb-2.5">
          <div className="max-w-7xl mx-auto space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">TrenchDesk</span>
                  <span>/</span>
                  <span className="truncate">{currentNavLabel}</span>
                </div>
                <h1 className="text-base sm:text-lg font-display font-bold text-slate-900 dark:text-white tracking-tight truncate">
                  {currentNavLabel}
                </h1>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowSetup(true)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  title="Configurer les clés API (.env)"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Clés API (.env)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsDark((prev) => !prev)}
                  aria-label={isDark ? 'Passer en thème clair' : 'Passer en thème sombre'}
                  title={isDark ? 'Thème clair' : 'Thème sombre'}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                >
                  {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  disabled={busyAction === 'scan'}
                  onClick={() => void handleScanTrench()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'scan' ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">Scan Trenches</span>
                  <span className="sm:hidden">Scan</span>
                </button>

                <button
                  type="button"
                  disabled={busyAction === 'toggle-pause'}
                  onClick={() => void handleTogglePause()}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    config.botPaused
                      ? 'bg-emerald-600 hover:bg-emerald-500'
                      : 'bg-red-600 hover:bg-red-500'
                  }`}
                >
                  {config.botPaused ? (
                    <>
                      <PlayCircle className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Resume Engine</span>
                      <span className="sm:hidden">Resume</span>
                    </>
                  ) : (
                    <>
                      <PauseCircle className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Pause Engine</span>
                      <span className="sm:hidden">Pause</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Desktop Primary Navigation Bar */}
            <nav
              aria-label="Primary navigation"
              className="hidden lg:flex items-center gap-1.5 overflow-x-auto pt-0.5"
            >
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-slate-900 dark:bg-slate-800 text-white shadow-2xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </header>

        {/* Content Body (with mobile bottom nav safe padding) */}
        <main className="flex-1 px-3.5 sm:px-6 py-4 sm:py-6 pb-20 lg:pb-6">
          <div className="max-w-7xl mx-auto space-y-5">
            {/* Inline Feedback Banner */}
            {notice && (
              <div
                role="status"
                className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-4 ${
                  notice.kind === 'err'
                    ? 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 shadow-2xs'
                }`}
              >
                <span>{notice.text}</span>
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  aria-label="Dismiss notification"
                  className="text-slate-400 hover:text-slate-900 dark:hover:text-white shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Active Bot Context Switcher Strip (Engine x Strategy 4x4 Selector) */}
            {state.arena && activeTab !== 'arena' && (() => {
              const curEngine = resolveBotEngineId(selectedBotId);
              const curStrategy = resolveBotStrategyId(selectedBotId);
              const curSlot = state.arena.bots.find((b) => b.botId === selectedBotId);
              return (
                <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-xs">
                  <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-300">
                    <span className="font-mono text-[11px] uppercase tracking-wide text-slate-400">
                      Slot inspecté :
                    </span>
                    <select
                      aria-label="Moteur sélectionné"
                      value={curEngine}
                      onChange={(e) =>
                        setSelectedBotId(makeBotSlotId(e.target.value as BotEngineId, curStrategy))
                      }
                      className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-xs font-medium focus:outline-none focus:ring-1 focus:ring-slate-400"
                    >
                      {BOT_ENGINE_IDS.map((eid) => (
                        <option key={eid} value={eid}>
                          {BOT_ENGINES[eid].shortName}
                        </option>
                      ))}
                    </select>
                    <span className="text-slate-400">&times;</span>
                    <select
                      aria-label="Stratégie sélectionnée"
                      value={curStrategy}
                      onChange={(e) =>
                        setSelectedBotId(makeBotSlotId(curEngine, e.target.value as BotStrategyId))
                      }
                      className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-xs font-medium focus:outline-none focus:ring-1 focus:ring-slate-400"
                    >
                      {BOT_STRATEGY_IDS.map((sid) => {
                        const slotSummary = state.arena?.bots.find(
                          (b) => b.botId === makeBotSlotId(curEngine, sid)
                        );
                        return (
                          <option key={sid} value={sid}>
                            {BOT_STRATEGIES[sid].shortName}
                            {slotSummary ? ` (${slotSummary.effectiveEquitySol.toFixed(4)} SOL)` : ''}
                          </option>
                        );
                      })}
                    </select>
                    {curSlot && (
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {curSlot.closedTradesCount}t · {curSlot.totalPnlPct >= 0 ? '+' : ''}
                        {curSlot.totalPnlPct.toFixed(2)}%
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('arena')}
                    className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
                  >
                    Matrice Arène 4&times;4 &rarr;
                  </button>
                </div>
              );
            })()}

            {/* 4-Column KPI Strip */}
            <section aria-label="Portfolio summary" className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 shadow-2xs">
                <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">SOL Balance (Paper)</div>
                <div className="text-lg sm:text-xl font-mono font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                  {metrics.solBalance.toFixed(4)} SOL
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums truncate">
                  Déployable {state.capitalHierarchy.deployableSol.toFixed(4)} SOL &middot; Réserve {config.reserveFloorPct}%
                </div>
              </div>

              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 shadow-2xs">
                <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">Daily PnL / Kill Switch</div>
                <div
                  className={`text-lg sm:text-xl font-mono font-bold mt-1 tabular-nums ${
                    metrics.dailyDrawdownPct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {metrics.dailyDrawdownPct >= 0 ? '+' : ''}
                  {metrics.dailyDrawdownPct.toFixed(2)}%
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums truncate">
                  Guard {config.dailyKillSwitchPct}% &middot;{' '}
                  {metrics.dailyKillSwitchTriggered ? 'Triggered' : 'Armed'}
                </div>
              </div>

              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 shadow-2xs">
                <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">Winrate &amp; Profit Factor</div>
                <div className="text-lg sm:text-xl font-mono font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                  {metrics.winratePct.toFixed(1)}%
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums truncate">
                  PF {metrics.profitFactor >= 99 ? '∞' : metrics.profitFactor.toFixed(2)} &middot;{' '}
                  {metrics.closedTradesCount} closed
                </div>
              </div>

              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 shadow-2xs">
                <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">Active Exposure</div>
                <div className="text-lg sm:text-xl font-mono font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                  {metrics.lockedSol.toFixed(4)} SOL
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums truncate">
                  {metrics.activePositionsCount} open &middot; TP1 {config.tp1Multiple}x / $
                  {Math.round(config.tp2TargetMcUsd / 1000)}k
                </div>
              </div>
            </section>

            {/* Mobile-only Left Tape View */}
            {activeTab === 'tape' && (
              <div className="lg:hidden border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs">
                <WalletTapeSidebar
                  events={state.walletTapeFeed}
                  trackedWalletsCount={state.trackedWalletsCount}
                  selectedMint={selectedMint}
                  positionsByMint={positionsByMint}
                  onSelectTradeToken={handleSelectFromLeftTape}
                  onRefreshLiveTape={handleRefreshLiveTape}
                  onImportWallets={handleImportWallets}
                  onDirectBuy={handleBuyToken}
                  onDirectCashOut={handleManualSell}
                  busyAction={busyAction}
                />
              </div>
            )}

            {/* Active Workspace View */}
            {activeTab === 'arena' && state.arena && (
              <ArenaView
                arena={state.arena}
                selectedBotId={selectedBotId}
                hardwareStatus={state.hardwareStatus}
                serverStartedAt={state.serverStartedAt}
                busyAction={busyAction}
                onSelectBot={setSelectedBotId}
                onInspectBotOrbit={(botId) => {
                  setSelectedBotId(botId);
                  setActiveTab('squad');
                }}
                onRunArenaCycle={handleRunArenaCycle}
                onResetAllBots={handleResetLedger}
                onToggleBotPause={handleToggleBotPause}
              />
            )}

            {activeTab === 'squad' && (
              <AgentSquadView
                squadAutopilot={state.squadAutopilot}
                squadCycles={state.squadCycles}
                positions={state.positions}
                positionsByMint={positionsByMint}
                trades={state.trades}
                trenches={state.trenches}
                walletTapeFeed={state.walletTapeFeed}
                selectedMint={selectedMint}
                onSelectMint={setSelectedMint}
                config={config}
                metrics={metrics}
                equityHistory={state.equityHistory}
                serverStartedAt={state.serverStartedAt}
                capitalHierarchy={state.capitalHierarchy}
                githubAudit={state.githubAudit}
                liveStatus={state.liveStatus}
                hardwareStatus={state.hardwareStatus}
                onToggleAutopilot={handleToggleAutopilot}
                onRunSquadCycle={(mint) => handleRunSquadCycle(mint, false)}
                onBuyToken={handleBuyToken}
                onManualSell={handleManualSell}
                onInspectToken={(mint) => {
                  setSelectedMint(mint);
                  setActiveTab('trenches');
                }}
                onOpenPositionsTab={() => setActiveTab('positions')}
                onOpenWalletsTab={() => setActiveTab('copytrade')}
                busyAction={busyAction}
                activeBotId={selectedBotId}
              />
            )}

            {activeTab === 'trenches' && (
              <TrenchesView
                trenches={state.trenches}
                rejected={state.rejected}
                config={config}
                metrics={metrics}
                activeMints={activeMints}
                positionsByMint={positionsByMint}
                selectedMint={selectedMint}
                onSelectMint={setSelectedMint}
                onBuyToken={handleBuyToken}
                onCashOut={handleManualSell}
                onRunJudge={handleRunJudge}
                onScanTrench={handleScanTrench}
                busyAction={busyAction}
              />
            )}

            {activeTab === 'positions' && (
              <PositionsView
                positions={state.positions}
                trades={state.trades}
                config={config}
                onSyncLivePrices={handleSyncLivePrices}
                onManualSell={handleManualSell}
                busyAction={busyAction}
              />
            )}

            {activeTab === 'copytrade' && (
              <CopytradeSolscanView
                tier1Wallets={state.tier1Wallets}
                trackedWalletsCount={state.trackedWalletsCount}
                onPromoteTier1={handlePromoteTier1}
                onRemoveTier1={handleRemoveTier1}
              />
            )}

            {activeTab === 'j7' && (
              <J7NarrativeView
                j7Watchlist={state.j7Watchlist}
                narrativeAudits={state.narrativeAudits}
                hardwareStatus={state.hardwareStatus}
                onAddJ7Item={handleAddJ7Item}
                onRemoveJ7Item={handleRemoveJ7Item}
                onEvaluateNarrative={handleEvaluateNarrative}
              />
            )}

            {activeTab === 'learning' && state.learningState && (
              <LearningLabView
                learningState={state.learningState}
                hardwareStatus={state.hardwareStatus}
                onTrainLearning={handleTrainLearning}
                onApplyStrategy={handleApplyStrategy}
                onToggleAutoEvolve={handleToggleAutoEvolve}
                busyAction={busyAction}
              />
            )}

            {activeTab === 'config' && (
              <AgentsConfigView
                config={config}
                perfBaseline={state.perfBaseline}
                hardwareStatus={state.hardwareStatus}
                onSaveConfig={handleSaveConfig}
                onResetLedger={handleResetLedger}
                busyAction={busyAction}
              />
            )}
          </div>
        </main>
      </div>

      {/* Mobile Fixed Bottom Thumb Tab Bar (< lg) — 1-handed mobile control */}
      <nav
        aria-label="Navigation mobile"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-white/95 dark:bg-[#0D121C]/95 backdrop-blur-sm border-t border-slate-200 dark:border-slate-800 px-1.5 flex items-center justify-between gap-0.5"
      >
        {(
          [
            { id: 'arena', label: 'Arène', icon: Trophy },
            { id: 'squad', label: 'Orbit', icon: Bot },
            { id: 'tape', label: 'Tape', icon: Activity },
            { id: 'trenches', label: 'Trenches', icon: Radar },
            { id: 'positions', label: 'Paliers', icon: Layers },
            { id: 'config', label: 'Config', icon: SlidersHorizontal },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex-1 min-w-0 flex flex-col items-center justify-center h-11 rounded-lg px-1 transition-colors ${
                active
                  ? 'text-slate-900 dark:text-white bg-slate-100 dark:bg-slate-800 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="text-[10px] mt-0.5 leading-none truncate max-w-full">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <SetupModal
        open={showSetup}
        apiKeyHeader={apiKeyHeader}
        onApiKeyHeaderChange={handleApiKeyChange}
        onEnvSaved={() => void fetchState()}
        onClose={closeSetupModal}
      />
    </div>
  );
}
