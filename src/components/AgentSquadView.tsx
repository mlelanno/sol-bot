import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  Check,
  Copy,
  Cpu,
  Database,
  Download,
  Flame,
  Layers,
  Play,
  Radar,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { LiveCandleChart } from './LiveCandleChart';
import { downloadSessionExport } from '../lib/telemetry/downloadSessionExport';
import type {
  ActivePosition,
  AgentStepReport,
  BotSlotId,
  CapitalHierarchy,
  DashboardState,
  EquityPoint,
  GithubAuditSummary,
  LiveSourceStatus,
  PortfolioMetrics,
  SquadCycleReport,
  TradeRecord,
  TraderConfig,
  TrenchToken,
  WalletTradeEvent,
} from '../types';

interface AgentSquadViewProps {
  squadAutopilot: boolean;
  squadCycles: SquadCycleReport[];
  positions: ActivePosition[];
  positionsByMint: Map<string, ActivePosition>;
  trades: TradeRecord[];
  trenches: TrenchToken[];
  walletTapeFeed: WalletTradeEvent[];
  selectedMint: string;
  onSelectMint: (mint: string) => void;
  config: TraderConfig;
  metrics: PortfolioMetrics;
  equityHistory: EquityPoint[];
  serverStartedAt: number;
  capitalHierarchy: CapitalHierarchy;
  githubAudit: GithubAuditSummary;
  liveStatus: LiveSourceStatus;
  hardwareStatus: DashboardState['hardwareStatus'];
  onToggleAutopilot: () => Promise<void>;
  onRunSquadCycle: (mint?: string) => Promise<void>;
  onBuyToken: (mint: string) => Promise<void>;
  onManualSell: (mint: string, ratio: number) => Promise<void>;
  onInspectToken: (mint: string) => void;
  onOpenPositionsTab: () => void;
  onOpenWalletsTab: () => void;
  busyAction: string | null;
  activeBotId?: BotSlotId;
}

interface OrbitNodeSpec {
  id: string;
  title: string;
  subtitle: string;
  stepId: AgentStepReport['agentId'];
  icon: React.ComponentType<{ className?: string }>;
  accentBg: string;
  accentText: string;
  beamColor: string;
  // Coordinates inside the 800x360 desktop orbit canvas
  cx: number;
  cy: number;
  leftPct: string;
  topPct: string;
}

const ORBIT_NODES: OrbitNodeSpec[] = [
  {
    id: 'new_pairs',
    title: 'NEW / SOON / MIG',
    subtitle: 'New <1m · Soon <45m · Mig',
    stepId: 'scout',
    icon: Radar,
    accentBg: 'bg-orange-500',
    accentText: 'text-orange-600 dark:text-orange-400',
    beamColor: '#f97316',
    cx: 392,
    cy: 46,
    leftPct: '49%',
    topPct: '13%',
  },
  {
    id: 'copy_trader',
    title: 'COPY TRADER',
    subtitle: '1 897 KOL wallets',
    stepId: 'scout',
    icon: Copy,
    accentBg: 'bg-sky-500',
    accentText: 'text-sky-600 dark:text-sky-400',
    beamColor: '#0ea5e9',
    cx: 604,
    cy: 68,
    leftPct: '75.5%',
    topPct: '19%',
  },
  {
    id: 'hype_meter',
    title: 'HYPE METER',
    subtitle: 'X · J7 · Narratif AI',
    stepId: 'narrative',
    icon: Flame,
    accentBg: 'bg-pink-500',
    accentText: 'text-pink-600 dark:text-pink-400',
    beamColor: '#ec4899',
    cx: 664,
    cy: 158,
    leftPct: '83%',
    topPct: '44%',
  },
  {
    id: 'contract_scan',
    title: 'CONTRACT SCAN',
    subtitle: 'Mint · Freeze · LP',
    stepId: 'chain',
    icon: ShieldAlert,
    accentBg: 'bg-rose-500',
    accentText: 'text-rose-600 dark:text-rose-400',
    beamColor: '#f43f5e',
    cx: 644,
    cy: 256,
    leftPct: '80.5%',
    topPct: '71%',
  },
  {
    id: 'bot_filter',
    title: 'BOT FILTER',
    subtitle: 'Dev/Snip/Bund · Anti-Rug',
    stepId: 'chain',
    icon: Bot,
    accentBg: 'bg-red-500',
    accentText: 'text-red-600 dark:text-red-400',
    beamColor: '#ef4444',
    cx: 484,
    cy: 314,
    leftPct: '60.5%',
    topPct: '87%',
  },
  {
    id: 'sizer',
    title: 'SIZER',
    subtitle: 'Tier S/A/B · 50% floor',
    stepId: 'risk',
    icon: Sliders,
    accentBg: 'bg-violet-500',
    accentText: 'text-violet-600 dark:text-violet-400',
    beamColor: '#8b5cf6',
    cx: 296,
    cy: 314,
    leftPct: '37%',
    topPct: '87%',
  },
  {
    id: 'exit_planner',
    title: 'EXIT PLANNER',
    subtitle: 'TP1 2x · TP2 $60k+',
    stepId: 'executor',
    icon: Layers,
    accentBg: 'bg-amber-500',
    accentText: 'text-amber-600 dark:text-amber-400',
    beamColor: '#f59e0b',
    cx: 136,
    cy: 244,
    leftPct: '17%',
    topPct: '68%',
  },
  {
    id: 'drawdown_guard',
    title: 'DRAWDOWN GUARD',
    subtitle: 'SL dyn · -30% Kill',
    stepId: 'risk',
    icon: ShieldCheck,
    accentBg: 'bg-emerald-500',
    accentText: 'text-emerald-600 dark:text-emerald-400',
    beamColor: '#10b981',
    cx: 168,
    cy: 112,
    leftPct: '21%',
    topPct: '31%',
  },
];

function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const AgentSquadView: React.FC<AgentSquadViewProps> = ({
  squadAutopilot,
  squadCycles,
  positions,
  positionsByMint,
  trades,
  trenches,
  walletTapeFeed,
  selectedMint,
  onSelectMint,
  config,
  metrics,
  equityHistory,
  serverStartedAt,
  capitalHierarchy,
  githubAudit,
  liveStatus,
  hardwareStatus,
  onToggleAutopilot,
  onRunSquadCycle,
  onBuyToken,
  onManualSell,
  onInspectToken,
  onOpenPositionsTab,
  onOpenWalletsTab,
  busyAction,
  activeBotId = 'baseline__s1_migrated',
}) => {
  const [selectedCycleId, setSelectedCycleId] = useState<string | null>(null);
  const [beamIndex, setBeamIndex] = useState<number>(0);
  const [lockedNodeId, setLockedNodeId] = useState<string | null>(null);
  const [logFilter, setLogFilter] = useState<'all' | 'trades' | 'veto'>('all');
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [showAuditDetails, setShowAuditDetails] = useState<boolean>(false);
  const [downloadingRecap, setDownloadingRecap] = useState<boolean>(false);

  async function handleDownload24hRecap() {
    if (downloadingRecap) return;
    setDownloadingRecap(true);
    try {
      await downloadSessionExport('md', activeBotId);
    } catch {
      // Ignore transient export errors
    } finally {
      setDownloadingRecap(false);
    }
  }

  // Live 1s clock for the Night Desk session timer
  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Sequential beam pulse animation firing into the Core every 1.8s when not locked
  useEffect(() => {
    if (lockedNodeId) return;
    const beamTimer = setInterval(() => {
      setBeamIndex((prev) => (prev + 1) % ORBIT_NODES.length);
    }, 1800);
    return () => clearInterval(beamTimer);
  }, [lockedNodeId]);

  const activeCycle =
    squadCycles.find((c) => c.id === selectedCycleId) || squadCycles[0] || null;

  const activeNode = useMemo(() => {
    if (lockedNodeId) {
      return ORBIT_NODES.find((n) => n.id === lockedNodeId) || ORBIT_NODES[0];
    }
    return ORBIT_NODES[beamIndex % ORBIT_NODES.length];
  }, [beamIndex, lockedNodeId]);

  const activeStep: AgentStepReport | undefined = activeCycle?.steps.find(
    (s) => s.agentId === activeNode.stepId
  );

  // Pick chart token: selectedMint -> open position -> active cycle -> top live trench
  const chartToken: TrenchToken | null = useMemo(() => {
    const bySelected = trenches.find((t) => t.mint === selectedMint);
    if (bySelected) return bySelected;
    if (activeCycle) {
      const byCycle = trenches.find((t) => t.mint === activeCycle.mint);
      if (byCycle) return byCycle;
    }
    if (positions[0]) {
      const pos = positions[0];
      return (
        trenches.find((t) => t.mint === pos.mint) || {
          mint: pos.mint,
          ticker: pos.ticker,
          name: pos.name,
          launchpad: 'pump.fun',
          ageMinutes: Math.max(0.5, (Date.now() - pos.openedAt) / 60_000),
          priceUsd: pos.currentPriceUsd,
          marketCapUsd: pos.currentMcUsd,
          liquidityUsd: 15000,
          volume5mUsd: 12000,
          buys5m: 30,
          sells5m: 12,
          top10HoldersPct: 15,
          bundledWallets: 0,
          mintAuthorityActive: false,
          freezeAuthorityActive: false,
          narrativeScore: 30,
          kolSignals: [],
          agentScore: pos.score,
          discoveredAt: pos.openedAt,
        }
      );
    }
    return trenches[0] || null;
  }, [trenches, selectedMint, activeCycle, positions]);

  const chartPosition = chartToken ? positionsByMint.get(chartToken.mint) : undefined;

  const activeProviderLabel = hardwareStatus.freeLlmReachable
    ? `FreeLLMAPI · ${hardwareStatus.freeLlmModel}`
    : hardwareStatus.ollamaReachable
      ? `Ollama LAN · ${hardwareStatus.ollamaModel}`
      : hardwareStatus.grokConfigured
        ? 'xAI Grok Agent'
        : hardwareStatus.geminiConfigured
          ? 'Gemini AI Judge'
          : 'Moteur Quant Local';

  // Equity Sparkline Geometry
  const sparkData = useMemo(() => {
    const pts =
      equityHistory.length >= 2
        ? equityHistory
        : [
            { time: new Date(serverStartedAt).toISOString(), balanceSol: config.initialCapitalSol, pnlPct: 0 },
            { time: new Date().toISOString(), balanceSol: metrics.solBalance, pnlPct: metrics.dailyDrawdownPct },
          ];

    const vals = pts.map((p) => p.balanceSol);
    const minV = Math.min(...vals, config.initialCapitalSol * 0.96);
    const maxV = Math.max(...vals, config.initialCapitalSol * 1.04);
    const range = maxV - minV || 0.1;

    const coords = pts.map((p, idx) => {
      const x = 16 + (idx / Math.max(1, pts.length - 1)) * 768;
      const y = 92 - ((p.balanceSol - minV) / range) * 74;
      return { x, y, ...p };
    });

    const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
    const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} 104 L ${coords[0].x.toFixed(1)} 104 Z`;
    const baselineY = 92 - ((config.initialCapitalSol - minV) / range) * 74;

    return { coords, linePath, areaPath, baselineY };
  }, [equityHistory, serverStartedAt, config.initialCapitalSol, metrics.solBalance, metrics.dailyDrawdownPct]);

  // Unified Night Log Feed (Squad Cycles + Live Wallet Swaps + Paper Trades)
  const nightLogs = useMemo(() => {
    type LogEntry = {
      id: string;
      time: string;
      badge: 'BUY' | 'SELL' | 'VETO' | 'SWAP';
      ticker: string;
      mint: string;
      detail: string;
      metric: string;
      positive?: boolean;
      cycleId?: string;
    };

    const items: LogEntry[] = [];

    for (const tr of trades.slice(0, 8)) {
      items.push({
        id: `tr-${tr.id}`,
        time: tr.timestamp.slice(11, 19),
        badge: tr.action,
        ticker: tr.ticker,
        mint: tr.mint,
        detail: `${tr.reason} · ${tr.amountSol.toFixed(3)} SOL`,
        metric:
          tr.action === 'BUY'
            ? `${tr.amountSol.toFixed(3)} SOL`
            : `${tr.pnlSol >= 0 ? '+' : ''}${tr.pnlSol.toFixed(3)} SOL`,
        positive: tr.action === 'BUY' ? undefined : tr.pnlSol >= 0,
      });
    }

    for (const cy of squadCycles.slice(0, 10)) {
      const vetoAgent = cy.steps.find((s) => s.verdict === 'VETO');
      items.push({
        id: `cy-${cy.id}`,
        time: cy.timestamp.slice(11, 19),
        badge: cy.outcome === 'PAPER_BUY' ? 'BUY' : 'VETO',
        ticker: cy.ticker,
        mint: cy.mint,
        detail:
          cy.outcome === 'PAPER_BUY'
            ? `Squad ${cy.convictionTier.replace('_', ' ')} (${cy.allocationPct}%) · ${cy.provider}`
            : `${vetoAgent?.agentName || 'Guard'} · ${vetoAgent?.metric || 'Rejet'}`,
        metric:
          cy.outcome === 'PAPER_BUY'
            ? `+${cy.allocatedSol.toFixed(3)} SOL`
            : `$${(cy.mcUsd / 1000).toFixed(1)}k`,
        positive: cy.outcome === 'PAPER_BUY',
        cycleId: cy.id,
      });
    }

    for (const ev of walletTapeFeed.slice(0, 6)) {
      items.push({
        id: `ev-${ev.id}`,
        time: ev.timestamp.slice(11, 19),
        badge: 'SWAP',
        ticker: ev.ticker,
        mint: ev.mint,
        detail: `${ev.walletName} ${ev.side} ${ev.solAmount.toFixed(2)} SOL`,
        metric: `$${(ev.mcUsd / 1000).toFixed(1)}k`,
        positive: ev.side === 'BUY',
      });
    }

    return items
      .filter((item) => {
        if (logFilter === 'trades') return item.badge === 'BUY' || item.badge === 'SELL';
        if (logFilter === 'veto') return item.badge === 'VETO';
        return true;
      })
      .slice(0, 14);
  }, [trades, squadCycles, walletTapeFeed, logFilter]);

  const sellTrades = trades.filter((t) => t.action === 'SELL');
  const winsCount = sellTrades.filter((t) => t.pnlSol > 0).length;
  const lossesCount = sellTrades.filter((t) => t.pnlSol <= 0).length;
  const sessionMultiple =
    config.initialCapitalSol > 0 ? metrics.solBalance / config.initialCapitalSol : 1;

  const poolUsedPct =
    capitalHierarchy.trenchPoolSol > 0
      ? Math.min(
          100,
          Math.round((capitalHierarchy.lockedSol / capitalHierarchy.trenchPoolSol) * 100)
        )
      : 0;

  return (
    <div className="space-y-5">
      {/* 1. NIGHT DESK EQUITY HERO + SPARKLINE + MONEY HIERARCHY */}
      <section
        aria-label="Night Desk Equity & Session"
        className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4 shadow-xs"
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-mono font-semibold border border-emerald-200 dark:border-emerald-800/70">
                {config.botPaused ? 'PAUSED' : squadAutopilot ? 'LIVE' : 'STANDBY'}
              </span>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                {formatElapsed(nowTick - serverStartedAt)}
              </span>
              <span>&middot;</span>
              <span>Pump.fun · Meteora · Raydium</span>
              <span>&middot;</span>
              <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300">
                <Cpu className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                {activeProviderLabel}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {config.botPaused
                ? 'Kill Switch actif : aucune nouvelle entrée autorisée.'
                : squadAutopilot
                  ? `Auto-Pilot Live (cycle 24s · filtres New/Soon/Migrated) · ${liveStatus.realTokensCount} tokens observés (données de marché réelles, exécution simulée) · TP1 ${config.tp1Multiple}x (${config.tp1SellPct}%) vers $${Math.round(config.tp2TargetMcUsd / 1000)}k+ MC`
                  : 'Auto-Pilot en pause : lancez un cycle manuel ou activez le mode autonome.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between lg:justify-end gap-4 shrink-0">
            <div className="text-left lg:text-right">
              <div className="text-2xl font-display font-bold text-slate-900 dark:text-white font-mono tabular-nums tracking-tight">
                {metrics.solBalance.toFixed(4)} <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">SOL</span>
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                <span className={sessionMultiple >= 1 ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-red-600 dark:text-red-400 font-semibold'}>
                  {sessionMultiple.toFixed(2)}x
                </span>{' '}
                from {config.initialCapitalSol.toFixed(2)} SOL &middot; {winsCount}W / {lossesCount}L
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={busyAction === 'autopilot'}
                onClick={() => void onToggleAutopilot()}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                  squadAutopilot
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <Activity className="w-3.5 h-3.5 shrink-0" />
                {squadAutopilot ? 'Auto-Pilot: ON' : 'Auto-Pilot: OFF'}
              </button>

              <button
                type="button"
                disabled={busyAction === 'squad-cycle'}
                onClick={() => void onRunSquadCycle()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 shrink-0" />
                {busyAction === 'squad-cycle' ? 'Analyse...' : 'Run Cycle'}
              </button>

              <button
                type="button"
                disabled={downloadingRecap}
                onClick={() => void handleDownload24hRecap()}
                title="Télécharger le récapitulatif complet de session (.md)"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Download className={`w-3.5 h-3.5 shrink-0 ${downloadingRecap ? 'animate-pulse' : ''}`} />
                {downloadingRecap ? 'Export...' : 'Récap 24h (.md)'}
              </button>
            </div>
          </div>
        </div>

        {/* Live Equity Curve SVG */}
        <div className="bg-slate-50/80 dark:bg-[#0B0F17] border border-slate-200/80 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 px-3 pt-2 text-[10px] font-mono">
            <span className="text-slate-500 dark:text-slate-400">
              Session Capital Curve &middot; Reserve Floor {capitalHierarchy.reserveFloorPct}% ({capitalHierarchy.reserveSol.toFixed(2)} SOL)
            </span>
            <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
              Déployable {capitalHierarchy.deployableSol.toFixed(3)} SOL
            </span>
          </div>
          <div className="h-24 w-full">
            <svg viewBox="0 0 800 108" preserveAspectRatio="none" className="w-full h-full">
              <defs>
                <linearGradient id="equityAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor={metrics.dailyDrawdownPct >= 0 ? '#10b981' : '#ef4444'}
                    stopOpacity="0.28"
                  />
                  <stop
                    offset="100%"
                    stopColor={metrics.dailyDrawdownPct >= 0 ? '#10b981' : '#ef4444'}
                    stopOpacity="0.01"
                  />
                </linearGradient>
              </defs>
              <line
                x1={12}
                y1={sparkData.baselineY}
                x2={788}
                y2={sparkData.baselineY}
                stroke="currentColor"
                className="text-slate-300 dark:text-slate-700"
                strokeDasharray="4 4"
                strokeWidth={1}
              />
              <path d={sparkData.areaPath} fill="url(#equityAreaGrad)" />
              <path
                d={sparkData.linePath}
                fill="none"
                stroke={metrics.dailyDrawdownPct >= 0 ? '#10b981' : '#ef4444'}
                strokeWidth={2.2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {sparkData.coords.length > 0 && (() => {
                const last = sparkData.coords[sparkData.coords.length - 1];
                const fill = metrics.dailyDrawdownPct >= 0 ? '#10b981' : '#ef4444';
                return (
                  <g>
                    <circle cx={last.x} cy={last.y} r={8} fill={fill} opacity={0.22} />
                    <circle cx={last.x} cy={last.y} r={3.5} fill={fill} />
                  </g>
                );
              })()}
            </svg>
          </div>
        </div>

        {/* Money Hierarchy Split + 3 Conviction Tier Caps */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center pt-1">
          <div className="lg:col-span-5 space-y-1.5">
            <div className="h-2 w-full bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-full overflow-hidden flex">
              <div
                className="bg-slate-400 dark:bg-slate-600 h-full"
                style={{ width: `${capitalHierarchy.reserveFloorPct}%` }}
                title={`Coffre Réserve ${capitalHierarchy.reserveSol.toFixed(4)} SOL`}
              />
              <div
                className="bg-emerald-500 h-full transition-all"
                style={{
                  width: `${Math.round(((100 - capitalHierarchy.reserveFloorPct) * poolUsedPct) / 100)}%`,
                }}
                title={`Exposition active ${capitalHierarchy.lockedSol.toFixed(4)} SOL`}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              <span>Coffre {capitalHierarchy.reserveSol.toFixed(2)} SOL</span>
              <span>
                Pool {capitalHierarchy.trenchPoolSol.toFixed(2)} SOL ({poolUsedPct}% actif)
              </span>
            </div>
          </div>

          <div className="lg:col-span-7 grid grid-cols-3 gap-2 text-[11px]">
            <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2">
              <span className="font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">Tier S</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                {config.maxPositionPct}% &middot; {capitalHierarchy.tierSSol.toFixed(2)}
              </span>
            </div>
            <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2">
              <span className="font-semibold text-sky-700 dark:text-sky-400 whitespace-nowrap">Tier A</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                {Math.max(2, Number((config.maxPositionPct * 0.6).toFixed(1)))}% &middot; {capitalHierarchy.tierASol.toFixed(2)}
              </span>
            </div>
            <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2">
              <span className="font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap">Tier B</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                {Math.max(1, Number((config.maxPositionPct * 0.3).toFixed(1)))}% &middot; {capitalHierarchy.tierBSol.toFixed(2)}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 2. CENTERPIECE: AGENT ORBIT · ALL WIRED TO CORE */}
      <section
        aria-label="Agent Orbit — Constellation animée des agents"
        className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs"
      >
        <div className="px-4 sm:px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono font-semibold tracking-wider uppercase text-slate-500 dark:text-slate-400">
              AGENT ORBIT &middot; ALL WIRED TO CORE
            </span>
            {lockedNodeId && (
              <button
                type="button"
                onClick={() => setLockedNodeId(null)}
                className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                Auto-Cycle ↻
              </button>
            )}
          </div>

          {activeCycle && (
            <div className="flex items-center gap-2 text-xs">
              <span className="font-mono font-semibold text-slate-900 dark:text-white">
                ${activeCycle.ticker}
              </span>
              <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                ${(activeCycle.mcUsd / 1000).toFixed(1)}k &middot; {activeCycle.ageMinutes.toFixed(1)}m
              </span>
              <span
                className={`text-[11px] font-mono font-semibold px-2 py-0.5 rounded border ${
                  activeCycle.outcome === 'PAPER_BUY'
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                    : 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
                }`}
              >
                {activeCycle.outcome === 'PAPER_BUY'
                  ? `BUY ${activeCycle.allocatedSol.toFixed(3)} SOL`
                  : 'VETO'}
              </span>
              <button
                type="button"
                onClick={() => onInspectToken(activeCycle.mint)}
                className="text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
              >
                Fiche &rarr;
              </button>
            </div>
          )}
        </div>

        {/* DESKTOP RADIAL ORBIT CANVAS (md+) */}
        <div className="hidden md:block relative h-[360px] w-full bg-[radial-gradient(#e2e8f0_1px,transparent_1px)] dark:bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:20px_20px] overflow-hidden">
          {/* SVG Wires & Active Animated Laser Beam */}
          <svg
            viewBox="0 0 800 360"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            {ORBIT_NODES.map((node) => {
              const isActive = node.id === activeNode.id;
              return (
                <g key={node.id}>
                  <line
                    x1={node.cx}
                    y1={node.cy}
                    x2={400}
                    y2={180}
                    stroke="currentColor"
                    className="text-slate-200 dark:text-slate-800"
                    strokeWidth={1.3}
                  />
                  {isActive && (
                    <>
                      {/* Soft glowing beam under-stroke */}
                      <line
                        x1={node.cx}
                        y1={node.cy}
                        x2={400}
                        y2={180}
                        stroke={node.beamColor}
                        strokeWidth={4}
                        strokeOpacity={0.22}
                        strokeLinecap="round"
                      />
                      {/* Animated rushing pulse beam into Core */}
                      <line
                        x1={node.cx}
                        y1={node.cy}
                        x2={400}
                        y2={180}
                        stroke={node.beamColor}
                        strokeWidth={2.2}
                        strokeLinecap="round"
                        className="animate-beam-flow"
                      />
                    </>
                  )}
                </g>
              );
            })}
          </svg>

          {/* Central Core Reactor */}
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center z-10">
            <div className="relative w-24 h-24 flex items-center justify-center">
              <div
                className="absolute inset-0 rounded-full border-2 border-dashed border-slate-300 dark:border-slate-700 animate-orbit-spin"
                aria-hidden="true"
              />
              <div
                className="absolute inset-1 rounded-full border border-emerald-400/50 animate-orbit-pulse"
                aria-hidden="true"
              />
              <div className="w-16 h-16 rounded-full bg-white dark:bg-[#0B0F17] border-2 border-slate-900 dark:border-slate-200 shadow-md flex items-center justify-center">
                <Bot className="w-8 h-8 text-slate-900 dark:text-white" />
              </div>
            </div>
            <div className="mt-1.5 flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/95 dark:bg-[#0B0F17]/95 border border-slate-200 dark:border-slate-700 shadow-xs text-[10px] font-mono font-semibold text-slate-700 dark:text-slate-200">
              <span>SQUAD CORE</span>
              {activeCycle && (
                <span className="text-emerald-600 dark:text-emerald-400">
                  &middot; ${activeCycle.ticker}
                </span>
              )}
            </div>
          </div>

          {/* 8 Orbiting Agent Nodes */}
          {ORBIT_NODES.map((node) => {
            const Icon = node.icon;
            const step = activeCycle?.steps.find((s) => s.agentId === node.stepId);
            const isActive = node.id === activeNode.id;
            const isVeto = step?.verdict === 'VETO';

            return (
              <button
                key={node.id}
                type="button"
                onClick={() =>
                  setLockedNodeId((prev) => (prev === node.id ? null : node.id))
                }
                style={{ left: node.leftPct, top: node.topPct }}
                className={`-translate-x-1/2 -translate-y-1/2 absolute z-10 flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#0D131F] border text-left transition-all shadow-xs min-w-[168px] max-w-[218px] ${
                  isActive
                    ? 'border-slate-900 dark:border-white ring-2 ring-slate-900/10 dark:ring-white/15 scale-[1.03]'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <span
                  className={`w-7 h-7 rounded-lg ${node.accentBg} text-white flex items-center justify-center shrink-0 shadow-xs`}
                >
                  <Icon className="w-4 h-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-display font-bold tracking-wide text-slate-900 dark:text-white truncate">
                      {node.title}
                    </span>
                    {step && (
                      <span
                        className={`text-[9px] font-mono font-bold shrink-0 ${
                          isVeto
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {step.verdict}
                      </span>
                    )}
                  </span>
                  <span className="block text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    {node.subtitle}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {/* MOBILE ORBIT GRID (< md) */}
        <div className="md:hidden p-3.5 space-y-3 bg-slate-50/70 dark:bg-[#0B0F17]">
          <div className="flex items-center justify-between p-3 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <div className="relative w-12 h-12 flex items-center justify-center shrink-0">
                <div className="absolute inset-0 rounded-full border border-dashed border-slate-300 dark:border-slate-600 animate-orbit-spin" />
                <div className="w-9 h-9 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 flex items-center justify-center">
                  <Bot className="w-5 h-5" />
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-xs font-display font-bold text-slate-900 dark:text-white">
                  SQUAD CORE &middot; {activeNode.title}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {activeCycle ? `${activeCycle.ticker} · ${activeCycle.outcome}` : 'En attente de cycle'}
                </div>
              </div>
            </div>
            <Sparkles className={`w-4 h-4 shrink-0 ${activeNode.accentText}`} />
          </div>

          <div className="grid grid-cols-2 gap-2">
            {ORBIT_NODES.map((node) => {
              const Icon = node.icon;
              const step = activeCycle?.steps.find((s) => s.agentId === node.stepId);
              const isActive = node.id === activeNode.id;
              const isVeto = step?.verdict === 'VETO';

              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={() =>
                    setLockedNodeId((prev) => (prev === node.id ? null : node.id))
                  }
                  className={`flex items-center gap-2 p-2.5 rounded-xl bg-white dark:bg-[#111827] border text-left transition-all min-h-[56px] ${
                    isActive
                      ? 'border-slate-900 dark:border-white ring-2 ring-slate-900/10 dark:ring-white/15'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-lg ${node.accentBg} text-white flex items-center justify-center shrink-0`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-display font-bold text-slate-900 dark:text-white truncate">
                        {node.title}
                      </span>
                      {step && (
                        <span
                          className={`text-[9px] font-mono font-bold shrink-0 ${
                            isVeto
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {step.verdict}
                        </span>
                      )}
                    </span>
                    <span className="block text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {node.subtitle}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Telemetry Inspector Strip for the Active Beam / Clicked Agent Node */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D121C] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 text-xs">
              <span className={`font-display font-bold ${activeNode.accentText}`}>
                {activeNode.title}
              </span>
              <span className="text-slate-400">&rarr;</span>
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {activeStep ? activeStep.agentName : activeNode.subtitle}
              </span>
              {activeStep && (
                <span
                  className={`font-mono text-[11px] font-semibold ${
                    activeStep.verdict === 'PASS'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  [{activeStep.verdict}]
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              {activeStep
                ? activeStep.summary
                : 'Lancez un cycle pour observer les critères exacts de chaque agent.'}
            </p>
          </div>

          {activeStep?.checks && activeStep.checks.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {activeStep.checks.map((chk) => (
                <div
                  key={chk.label}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-[11px] tabular-nums"
                >
                  {chk.passed ? (
                    <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <X className="w-3 h-3 text-red-600 dark:text-red-400 shrink-0" />
                  )}
                  <span className="text-slate-500 dark:text-slate-400">{chk.label}:</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    {chk.actual}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 3. BOTTOM SPLIT: REAL 1M CANDLESTICK CHART + NIGHT LOG · LIVE */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Left 7 cols: Real 1m GeckoTerminal Candlestick Chart */}
        <div className="xl:col-span-7 min-w-0 flex flex-col gap-2">
          {/* Quick Token Switcher Pills for Chart */}
          {trenches.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {trenches.slice(0, 6).map((t) => {
                const isSelected = chartToken?.mint === t.mint;
                return (
                  <button
                    key={t.mint}
                    type="button"
                    onClick={() => onSelectMint(t.mint)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-medium whitespace-nowrap shrink-0 border transition-colors ${
                      isSelected
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                        : 'bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    ${t.ticker} · ${(t.marketCapUsd / 1000).toFixed(0)}k
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex-1">
            <LiveCandleChart
              token={chartToken}
              position={chartPosition}
              onBuyToken={onBuyToken}
              onCashOut={onManualSell}
              busyAction={busyAction}
            />
          </div>
        </div>

        {/* Right 5 cols: NIGHT LOG · LIVE */}
        <section
          aria-label="Night Log en direct"
          className="xl:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col shadow-xs"
        >
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-display font-bold tracking-wider uppercase text-slate-900 dark:text-white">
                NIGHT LOG &middot; LIVE
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Flux temps réel des décisions, vetos et swaps
              </p>
            </div>

            <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg">
              {(['all', 'trades', 'veto'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setLogFilter(mode)}
                  className={`px-2 py-1 text-[10px] font-semibold rounded-md transition-colors ${
                    logFilter === mode
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {mode === 'all' ? 'Tout' : mode === 'trades' ? 'Trades' : 'Vetos'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 max-h-[340px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
            {nightLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                En attente d&apos;événements live...
              </div>
            ) : (
              nightLogs.map((entry) => {
                const badgeClass =
                  entry.badge === 'BUY'
                    ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : entry.badge === 'SELL'
                      ? 'bg-amber-50 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                      : entry.badge === 'VETO'
                        ? 'bg-red-50 dark:bg-red-950/70 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800'
                        : 'bg-sky-50 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800';

                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => {
                      onSelectMint(entry.mint);
                      if (entry.cycleId) setSelectedCycleId(entry.cycleId);
                    }}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors flex items-center justify-between gap-2.5 animate-log-enter"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
                        {entry.time}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 text-[9px] font-mono font-bold rounded border shrink-0 ${badgeClass}`}
                      >
                        {entry.badge}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          ${entry.ticker}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {entry.detail}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`font-mono text-[11px] font-semibold tabular-nums shrink-0 ${
                        entry.positive === true
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : entry.positive === false
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {entry.metric}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* 4. ACTIVE POSITIONS & DIRECT CASH-OUT + COMPACT GITHUB 1,897-WALLET AUDIT */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <section
          aria-label="Positions actives et cash-out"
          className="xl:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs"
        >
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Positions Actives &amp; Cash-Out Direct
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                TP1 {config.tp1Multiple}x (50%) &rarr; TP2 ${Math.round(config.tp2TargetMcUsd / 1000)}k+
                MC &middot; Sans trailing stop
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenPositionsTab}
              className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
            >
              Paliers &rarr;
            </button>
          </div>

          {positions.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 space-y-1">
              <p>Aucune position paper ouverte actuellement.</p>
              <p>
                Cliquez sur <strong className="text-slate-700 dark:text-slate-200">Paper Buy</strong> ou activez l&apos;Auto-Pilot quand les 5 agents valident un lancement &lt;10m.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {positions.map((pos) => {
                const tp2Progress = Math.min(
                  100,
                  Math.max(0, Math.round((pos.currentMcUsd / config.tp2TargetMcUsd) * 100))
                );
                return (
                  <div key={pos.mint} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onSelectMint(pos.mint)}
                        className="min-w-0 text-left group"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400">
                            ${pos.ticker}
                          </span>
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            Score {pos.score}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                          ${(pos.entryMcUsd / 1000).toFixed(1)}k &rarr; $
                          {(pos.currentMcUsd / 1000).toFixed(1)}k MC &middot;{' '}
                          {pos.remainingSol.toFixed(4)} SOL
                        </div>
                      </button>

                      <div className="text-right shrink-0">
                        <div
                          className={`text-sm font-mono font-semibold tabular-nums ${
                            pos.pnlPct >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {pos.pnlPct >= 0 ? '+' : ''}
                          {pos.pnlPct.toFixed(1)}%
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          Bot SL {pos.botStopLossPct}%
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300">
                          {pos.tp1Hit ? (
                            <>
                              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              TP1 {config.tp1Multiple}x sécurisé
                            </>
                          ) : (
                            <>
                              <TrendingUp className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                              Objectif TP1 {config.tp1Multiple}x
                            </>
                          )}
                        </span>
                        <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          TP2 {tp2Progress}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            pos.tp1Hit ? 'bg-emerald-500' : 'bg-sky-500'
                          }`}
                          style={{ width: `${tp2Progress}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                        {pos.kols.slice(0, 2).join(', ') || 'Squad Entry'}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busyAction === `sell-${pos.mint}`}
                          onClick={() => void onManualSell(pos.mint, 0.5)}
                          className="px-2.5 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200 bg-amber-100 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-700 hover:bg-amber-200 dark:hover:bg-amber-900/70 rounded-md whitespace-nowrap"
                        >
                          Cash Out 50% (2x)
                        </button>
                        <button
                          type="button"
                          disabled={busyAction === `sell-${pos.mint}`}
                          onClick={() => void onManualSell(pos.mint, 1.0)}
                          className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-500 rounded-md whitespace-nowrap"
                        >
                          Cash Out 100%
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Compact GitHub 1,897-Wallet Audit */}
        <section
          aria-label="Audit des données GitHub"
          className="xl:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Audit Données Historiques GitHub (Padre + BullX)
              </h3>
            </div>
            <button
              type="button"
              onClick={onOpenWalletsTab}
              className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
            >
              Tiers &rarr;
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-2.5 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Wallets Solana importés</div>
              <div className="text-sm font-mono font-semibold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                {githubAudit.solanaWalletsTotal}
              </div>
            </div>
            <div className="p-2.5 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Wallets BSC (PancakeSwap)</div>
              <div className="text-sm font-mono font-semibold text-amber-600 dark:text-amber-400 mt-0.5 tabular-nums">
                {githubAudit.evmPancakeWalletsTotal}
              </div>
            </div>
            <div className="p-2.5 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Paires mortes (MC $0)</div>
              <div className="text-sm font-mono font-semibold text-red-600 dark:text-red-400 mt-0.5 tabular-nums">
                {githubAudit.legacyZeroMcCount} / {githubAudit.legacyDiscoveriesTotal}
              </div>
            </div>
            <div className="p-2.5 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Ancien Winrate / DD</div>
              <div className="text-sm font-mono font-semibold text-red-600 dark:text-red-400 mt-0.5 tabular-nums">
                {githubAudit.legacyWinratePct}% / -{githubAudit.legacyMaxDrawdownPct}%
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowAuditDetails((p) => !p)}
            className="text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
          >
            {showAuditDetails ? 'Masquer les détails du repo ▴' : 'Voir l’analyse complète des fichiers ▾'}
          </button>

          {showAuditDetails && (
            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed pt-1 border-t border-slate-100 dark:border-slate-800">
              Les jeux d&apos;audit initiaux importés dans <span className="font-mono text-slate-800 dark:text-slate-200">data/smart_wallets.json</span> (1 282 Padre + 775 BullX) totalisent{' '}
              <strong className="text-slate-900 dark:text-white">{githubAudit.solanaWalletsTotal} wallets Solana</strong>{' '}
              ({githubAudit.topClusters.map((c) => `${c.name} (${c.walletCount})`).join(', ')}) et{' '}
              <strong className="text-slate-900 dark:text-white">0 adresse EVM 0x</strong>. Les KOLs suivis incluent Cented, Cupsey, alxcooks et Keanu.
            </p>
          )}
        </section>
      </div>
    </div>
  );
};
