import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Download,
  PauseCircle,
  Play,
  PlayCircle,
  RotateCcw,
  Trophy,
} from 'lucide-react';
import type {
  ArenaBotSummary,
  BotEngineId,
  BotSlotId,
  BotStrategyId,
  DashboardState,
  PostMortemLesson,
} from '../types';
import {
  BOT_ENGINE_IDS,
  BOT_ENGINES,
  BOT_STRATEGY_IDS,
  BOT_STRATEGIES,
  makeBotSlotId,
  resolveBotEngineId,
  resolveBotStrategyId,
} from '../lib/engines/arenaEngine';
import { downloadAllArenaReports, downloadSessionExport } from '../lib/telemetry/downloadSessionExport';

interface ArenaViewProps {
  arena: NonNullable<DashboardState['arena']>;
  selectedBotId: BotSlotId;
  hardwareStatus: DashboardState['hardwareStatus'];
  serverStartedAt: number;
  busyAction: string | null;
  onSelectBot: (botId: BotSlotId) => void;
  onInspectBotOrbit: (botId: BotSlotId) => void;
  onRunArenaCycle: () => Promise<void>;
  onResetAllBots: () => Promise<void>;
  onToggleBotPause: (botId: BotSlotId, paused: boolean) => Promise<void>;
}

const BOT_STATUS_STYLE: Record<
  ArenaBotSummary['status'],
  { label: string; dotClass: string; className: string }
> = {
  ACTIVE: {
    label: 'ACTIF',
    dotClass: 'bg-emerald-500',
    className:
      'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800',
  },
  PAUSED_API_LIMIT: {
    label: 'PAUSE API',
    dotClass: 'bg-amber-500',
    className:
      'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800',
  },
  KILL_SWITCH: {
    label: 'KILL -30%',
    dotClass: 'bg-red-500',
    className:
      'text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800',
  },
  PAUSED_USER: {
    label: 'PAUSÉ',
    dotClass: 'bg-slate-400',
    className:
      'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700',
  },
};

function avg(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((s, n) => s + n, 0) / nums.length;
}

export const ArenaView: React.FC<ArenaViewProps> = ({
  arena,
  selectedBotId,
  hardwareStatus,
  serverStartedAt,
  busyAction,
  onSelectBot,
  onInspectBotOrbit,
  onRunArenaCycle,
  onResetAllBots,
  onToggleBotPause,
}) => {
  const [engineFilter, setEngineFilter] = useState<'all' | BotEngineId>('all');
  const [strategyFilter, setStrategyFilter] = useState<'all' | BotStrategyId>('all');
  const [chartMode, setChartMode] = useState<'engines' | 'strategies' | 'filtered'>('engines');
  const [hiddenSeries, setHiddenSeries] = useState<Record<string, boolean>>({});
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [lessonFilterEngine, setLessonFilterEngine] = useState<'all' | 'ai_postmortem' | 'ai_pump_free'>('all');

  const botsById = useMemo(() => {
    const map = new Map<BotSlotId, ArenaBotSummary>();
    for (const b of arena.bots) {
      map.set(b.botId as BotSlotId, b);
    }
    return map;
  }, [arena.bots]);

  const rankedBots = useMemo(() => {
    return [...arena.bots].sort((a, b) => {
      if (Math.abs(b.effectiveEquitySol - a.effectiveEquitySol) > 0.0005) {
        return b.effectiveEquitySol - a.effectiveEquitySol;
      }
      if (b.closedTradesCount !== a.closedTradesCount) {
        return b.winratePct - a.winratePct;
      }
      return b.profitFactor - a.profitFactor;
    });
  }, [arena.bots]);

  const filteredRankedBots = useMemo(() => {
    return rankedBots.filter((b) => {
      const eng = resolveBotEngineId(b.botId);
      const strat = resolveBotStrategyId(b.botId);
      if (engineFilter !== 'all' && eng !== engineFilter) return false;
      if (strategyFilter !== 'all' && strat !== strategyFilter) return false;
      return true;
    });
  }, [rankedBots, engineFilter, strategyFilter]);

  const leader = rankedBots[0];
  const selectedBot = botsById.get(selectedBotId) || leader;

  const elapsedFormatted = useMemo(() => {
    const ms = Math.max(0, Date.now() - serverStartedAt);
    const totalMin = Math.floor(ms / 60_000);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return `${h}h ${String(m).padStart(2, '0')}m`;
  }, [serverStartedAt, arena.bots]);

  const engineRowStats = useMemo(() => {
    return BOT_ENGINE_IDS.map((engineId) => {
      const slots = BOT_STRATEGY_IDS.map((s) => botsById.get(makeBotSlotId(engineId, s))).filter(
        (b): b is ArenaBotSummary => Boolean(b)
      );
      const avgEquity = avg(slots.map((b) => b.effectiveEquitySol));
      const avgPnlPct = avg(slots.map((b) => b.totalPnlPct));
      const totalTrades = slots.reduce((sum, b) => sum + b.closedTradesCount, 0);
      return { engineId, avgEquity, avgPnlPct, totalTrades };
    });
  }, [botsById]);

  const strategyColStats = useMemo(() => {
    return BOT_STRATEGY_IDS.map((strategyId) => {
      const slots = BOT_ENGINE_IDS.map((e) => botsById.get(makeBotSlotId(e, strategyId))).filter(
        (b): b is ArenaBotSummary => Boolean(b)
      );
      const avgEquity = avg(slots.map((b) => b.effectiveEquitySol));
      const avgPnlPct = avg(slots.map((b) => b.totalPnlPct));
      const totalTrades = slots.reduce((sum, b) => sum + b.closedTradesCount, 0);
      return { strategyId, avgEquity, avgPnlPct, totalTrades };
    });
  }, [botsById]);

  const allLessons = useMemo(() => {
    const list: PostMortemLesson[] = [];
    for (const bot of arena.bots) {
      for (const l of bot.recentLessons || []) {
        list.push(l);
      }
    }
    return list
      .filter((l) => lessonFilterEngine === 'all' || resolveBotEngineId(l.botId) === lessonFilterEngine)
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  }, [arena.bots, lessonFilterEngine]);

  const chartData = useMemo(() => {
    interface RawSeries {
      id: string;
      label: string;
      colorHex: string;
      points: number[];
    }

    let rawSeries: RawSeries[] = [];

    if (chartMode === 'engines') {
      rawSeries = BOT_ENGINE_IDS.map((engineId) => {
        const meta = BOT_ENGINES[engineId];
        const slots = BOT_STRATEGY_IDS.map((s) => botsById.get(makeBotSlotId(engineId, s))).filter(
          (b): b is ArenaBotSummary => Boolean(b)
        );
        const maxLen = Math.max(1, ...slots.map((b) => b.equityHistory.length));
        const points: number[] = [];
        for (let i = 0; i < maxLen; i++) {
          const vals = slots.map((b) => {
            const hist = b.equityHistory;
            if (hist.length === 0) return 2.0;
            return hist[Math.min(i, hist.length - 1)].balanceSol;
          });
          points.push(avg(vals));
        }
        return { id: engineId, label: meta.shortName, colorHex: meta.colorHex, points };
      });
    } else if (chartMode === 'strategies') {
      rawSeries = BOT_STRATEGY_IDS.map((strategyId) => {
        const meta = BOT_STRATEGIES[strategyId];
        const slots = BOT_ENGINE_IDS.map((e) => botsById.get(makeBotSlotId(e, strategyId))).filter(
          (b): b is ArenaBotSummary => Boolean(b)
        );
        const maxLen = Math.max(1, ...slots.map((b) => b.equityHistory.length));
        const points: number[] = [];
        for (let i = 0; i < maxLen; i++) {
          const vals = slots.map((b) => {
            const hist = b.equityHistory;
            if (hist.length === 0) return 2.0;
            return hist[Math.min(i, hist.length - 1)].balanceSol;
          });
          points.push(avg(vals));
        }
        return { id: strategyId, label: meta.shortName, colorHex: meta.colorHex, points };
      });
    } else {
      rawSeries = filteredRankedBots.slice(0, 8).map((b) => ({
        id: b.botId,
        label: b.meta.shortName,
        colorHex: b.meta.colorHex,
        points:
          b.equityHistory.length > 0 ? b.equityHistory.map((pt) => pt.balanceSol) : [2.0],
      }));
    }

    const visibleBalances = rawSeries
      .filter((s) => !hiddenSeries[s.id])
      .flatMap((s) => s.points);
    const rawMin = visibleBalances.length > 0 ? Math.min(2.0, ...visibleBalances) : 1.9;
    const rawMax = visibleBalances.length > 0 ? Math.max(2.0, ...visibleBalances) : 2.1;
    const pad = Math.max(0.02, (rawMax - rawMin) * 0.15);
    const minVal = rawMin - pad;
    const maxVal = rawMax + pad;
    const span = Math.max(0.02, maxVal - minVal);

    const width = 760;
    const height = 190;
    const padX = 12;
    const padY = 14;
    const toY = (val: number) =>
      height - padY - ((val - minVal) / span) * (height - padY * 2);

    const series = rawSeries.map((s) => {
      const pts = s.points.length > 0 ? s.points : [2.0];
      const coords = pts.map((val, idx) => {
        const x =
          pts.length <= 1
            ? width - padX
            : padX + (idx / (pts.length - 1)) * (width - padX * 2);
        return `${x.toFixed(1)},${toY(val).toFixed(1)}`;
      });
      if (pts.length === 1) {
        coords.unshift(`${padX},${toY(pts[0]).toFixed(1)}`);
      }
      return {
        id: s.id,
        label: s.label,
        colorHex: s.colorHex,
        pointsAttr: coords.join(' '),
      };
    });

    return {
      width,
      height,
      baselineY: toY(2.0),
      minVal,
      maxVal,
      series,
    };
  }, [chartMode, botsById, filteredRankedBots, hiddenSeries]);

  async function handleExport(target: 'arena' | BotSlotId, format: 'md' | 'json') {
    try {
      setExportStatus(`Téléchargement ${target} (${format.toUpperCase()})...`);
      const fname = await downloadSessionExport(format, target);
      setExportStatus(`Export prêt : ${fname}`);
    } catch (err) {
      setExportStatus(err instanceof Error ? err.message : 'Échec export');
    }
  }

  async function handleExportAll(format: 'md' | 'json') {
    try {
      setExportStatus(`Téléchargement Comparatif + 16 rapports (${format.toUpperCase()})...`);
      const files = await downloadAllArenaReports(format);
      setExportStatus(`${files.length} rapports téléchargés (${format.toUpperCase()}).`);
    } catch (err) {
      setExportStatus(err instanceof Error ? err.message : 'Échec export groupé');
    }
  }

  const selectedStrategy = selectedBot
    ? BOT_STRATEGIES[resolveBotStrategyId(selectedBot.botId)]
    : BOT_STRATEGIES.s1_migrated;

  return (
    <div className="space-y-5">
      {/* Top Arena Control Bar */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono font-semibold text-slate-900 dark:text-white">
                ARÈNE MATRIX 4×4 (16 BOTS)
              </span>
              <span>&middot;</span>
              <span className="font-mono tabular-nums">Durée {elapsedFormatted}</span>
              <span>&middot;</span>
              <span className="font-mono tabular-nums">16 &times; 2.0000 SOL isolés</span>
              <span>&middot;</span>
              <span className="font-mono">
                FreeLLMAPI: {hardwareStatus.freeLlmState.toUpperCase()} ({hardwareStatus.freeLlmModel})
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              4 moteurs (Quant Baseline, IA+Post-Mortem, Veto IA A/B, IA Libre) testés en parallèle
              sur les 4 mêmes stratégies (S1 Migrated, S2 Soon, S3 Early Sniper, S4 Runner). Les 12
              slots IA tournent en round-robin (max 3 appels réseau FreeLLMAPI / cycle 24s + cache moteur 120s).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busyAction === 'arena-cycle'}
              onClick={() => void onRunArenaCycle()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{busyAction === 'arena-cycle' ? 'Cycle 16 Bots...' : 'Run Arène (16 Bots)'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExport('arena', 'md')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Comparatif 4×4 (.md)</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportAll('md')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Tous Rapports (.md)</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExport('arena', 'json')}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-mono text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <span>JSON</span>
            </button>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset 16 &times; 2 SOL</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={busyAction === 'reset-ledger'}
                  onClick={() => {
                    setConfirmReset(false);
                    void onResetAllBots();
                  }}
                  className="px-2.5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-500 rounded-lg"
                >
                  Confirmer Reset 24h
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-2 py-2 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  Annuler
                </button>
              </div>
            )}
          </div>
        </div>

        {(arena.freeLlmPausedBotsCount > 0 || exportStatus || leader) && (
          <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            {arena.freeLlmPausedBotsCount > 0 ? (
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Pause équitable active sur {arena.freeLlmPausedBotsCount} slot(s) IA (FreeLLMAPI{' '}
                  {hardwareStatus.freeLlmState}
                  {hardwareStatus.freeLlmLastError ? ` · ${hardwareStatus.freeLlmLastError}` : ''}) —
                  zéro bascule locale.
                </span>
              </div>
            ) : (
              <span className="text-slate-500 dark:text-slate-400">
                Meneur actuel :{' '}
                <strong className="text-slate-900 dark:text-white">{leader?.meta.shortName}</strong> (
                {leader?.effectiveEquitySol.toFixed(4)} SOL ·{' '}
                {leader && leader.totalPnlPct >= 0 ? '+' : ''}
                {leader?.totalPnlPct.toFixed(2)}%)
              </span>
            )}
            {exportStatus && (
              <span className="font-mono text-slate-600 dark:text-slate-300">{exportStatus}</span>
            )}
          </div>
        )}
      </section>

      {/* Interactive 4x4 Engine x Strategy Matrix Grid */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Matrice 4 Moteurs &times; 4 Stratégies (16 Slots Isolés)
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Lignes = façon de décider (Moteur 1–4) · Colonnes = mandat de marché (S1–S4). Cliquez
              une cellule pour l&apos;inspecter.
            </p>
          </div>
          {selectedBot && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono text-slate-600 dark:text-slate-300">
                Sélection : <strong className="text-slate-900 dark:text-white">{selectedBot.meta.shortName}</strong>
              </span>
              <button
                type="button"
                onClick={() => onInspectBotOrbit(selectedBot.botId as BotSlotId)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 rounded-md transition-colors"
              >
                <span>Inspecter Orbit</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 text-[11px] text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                <th className="py-2.5 px-3 font-medium min-w-[180px]">Moteur \ Stratégie</th>
                {BOT_STRATEGY_IDS.map((stratId) => {
                  const strat = BOT_STRATEGIES[stratId];
                  return (
                    <th key={stratId} className="py-2.5 px-3 font-medium min-w-[145px]">
                      <div className="flex items-center gap-1.5 text-slate-800 dark:text-slate-200 normal-case font-semibold">
                        <span
                          className="w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: strat.colorHex }}
                        />
                        <span>{strat.shortName}</span>
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 normal-case mt-0.5">
                        {strat.badge}
                      </div>
                    </th>
                  );
                })}
                <th className="py-2.5 px-3 font-medium text-right min-w-[115px]">Moy. Moteur</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {BOT_ENGINE_IDS.map((engineId, rowIdx) => {
                const engine = BOT_ENGINES[engineId];
                const rowSummary = engineRowStats[rowIdx];
                return (
                  <tr key={engineId} className="hover:bg-slate-50/40 dark:hover:bg-slate-900/20">
                    <td className="p-3 align-middle border-r border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: engine.colorHex }}
                        />
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {engine.shortName}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            {engine.modeLabel}
                          </div>
                        </div>
                      </div>
                    </td>

                    {BOT_STRATEGY_IDS.map((strategyId) => {
                      const slotId = makeBotSlotId(engineId, strategyId);
                      const bot = botsById.get(slotId);
                      if (!bot) {
                        return (
                          <td key={slotId} className="p-2 text-center text-slate-400">
                            —
                          </td>
                        );
                      }
                      const isSelected = slotId === selectedBotId;
                      const badge = BOT_STATUS_STYLE[bot.status];
                      const pnlColor =
                        bot.totalPnlPct > 0.01
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : bot.totalPnlPct < -0.01
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-500 dark:text-slate-400';

                      return (
                        <td key={slotId} className="p-1.5 align-top">
                          <button
                            type="button"
                            onClick={() => onSelectBot(slotId)}
                            className={`w-full text-left p-2.5 rounded-lg border transition-all ${
                              isSelected
                                ? 'bg-slate-900/5 dark:bg-blue-950/35 border-slate-900 dark:border-blue-500 ring-1 ring-slate-900 dark:ring-blue-500'
                                : 'bg-white dark:bg-[#0D121C] border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                                {bot.effectiveEquitySol.toFixed(4)}
                              </span>
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${badge.dotClass}`}
                                title={badge.label}
                              />
                            </div>
                            <div className="mt-1 flex items-center justify-between gap-1 text-[11px] font-mono tabular-nums">
                              <span className={`font-semibold ${pnlColor}`}>
                                {bot.totalPnlPct >= 0 ? '+' : ''}
                                {bot.totalPnlPct.toFixed(2)}%
                              </span>
                              <span className="text-slate-500 dark:text-slate-400">
                                {bot.closedTradesCount}t · {bot.winratePct.toFixed(0)}%
                              </span>
                            </div>
                          </button>
                        </td>
                      );
                    })}

                    <td className="p-3 text-right font-mono tabular-nums border-l border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/20">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {rowSummary.avgEquity.toFixed(4)} SOL
                      </div>
                      <div
                        className={`text-[11px] ${
                          rowSummary.avgPnlPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {rowSummary.avgPnlPct >= 0 ? '+' : ''}
                        {rowSummary.avgPnlPct.toFixed(2)}% ({rowSummary.totalTrades}t)
                      </div>
                    </td>
                  </tr>
                );
              })}

              {/* Strategy Column Averages */}
              <tr className="bg-slate-50 dark:bg-slate-900/50 border-t-2 border-slate-200 dark:border-slate-800">
                <td className="p-3 font-semibold text-slate-700 dark:text-slate-200 border-r border-slate-200 dark:border-slate-800">
                  Moy. Stratégie
                </td>
                {strategyColStats.map((col) => (
                  <td key={col.strategyId} className="p-3 font-mono tabular-nums">
                    <div className="font-bold text-slate-900 dark:text-white">
                      {col.avgEquity.toFixed(4)} SOL
                    </div>
                    <div
                      className={`text-[11px] ${
                        col.avgPnlPct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {col.avgPnlPct >= 0 ? '+' : ''}
                      {col.avgPnlPct.toFixed(2)}% ({col.totalTrades}t)
                    </div>
                  </td>
                ))}
                <td className="p-3 text-right font-mono text-[11px] text-slate-500 dark:text-slate-400 border-l border-slate-200 dark:border-slate-800">
                  16 slots
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Selected Cell Mandate Strip */}
        {selectedBot && (
          <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-slate-900 dark:text-white">
                {selectedStrategy.name}
              </span>
              {' — '}
              <span>{selectedStrategy.description}</span>
            </div>
            {selectedBot.lastDecisionNote && (
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-md">
                {selectedBot.lastDecisionNote}
              </span>
            )}
          </div>
        )}
      </section>

      {/* Filterable 16-Bot Ranked Table */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-slate-700 dark:text-slate-300 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Classement Live ({filteredRankedBots.length}/{arena.bots.length} Concurrents)
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setEngineFilter('all')}
                className={`px-2 py-1 rounded-sm border ${
                  engineFilter === 'all'
                    ? 'bg-slate-900 dark:bg-slate-800 text-white border-slate-900 dark:border-slate-700'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                }`}
              >
                Tous Moteurs
              </button>
              {BOT_ENGINE_IDS.map((eid) => (
                <button
                  key={eid}
                  type="button"
                  onClick={() => setEngineFilter(eid)}
                  className={`px-2 py-1 rounded-sm border ${
                    engineFilter === eid
                      ? 'bg-slate-900 dark:bg-slate-800 text-white border-slate-900 dark:border-slate-700'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {BOT_ENGINES[eid].shortName}
                </button>
              ))}
            </div>

            <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">|</span>

            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setStrategyFilter('all')}
                className={`px-2 py-1 rounded-sm border ${
                  strategyFilter === 'all'
                    ? 'bg-slate-900 dark:bg-slate-800 text-white border-slate-900 dark:border-slate-700'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                }`}
              >
                Toutes Strat.
              </button>
              {BOT_STRATEGY_IDS.map((sid) => (
                <button
                  key={sid}
                  type="button"
                  onClick={() => setStrategyFilter(sid)}
                  className={`px-2 py-1 rounded-sm border ${
                    strategyFilter === sid
                      ? 'bg-slate-900 dark:bg-slate-800 text-white border-slate-900 dark:border-slate-700'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {BOT_STRATEGIES[sid].shortName}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 text-[11px] text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                <th className="py-2.5 px-3 font-medium">Rang</th>
                <th className="py-2.5 px-3 font-medium">Moteur &times; Stratégie</th>
                <th className="py-2.5 px-3 font-medium">Statut</th>
                <th className="py-2.5 px-3 font-medium text-right">Équité Eff.</th>
                <th className="py-2.5 px-3 font-medium text-right">Solde Réalisé</th>
                <th className="py-2.5 px-3 font-medium text-right">PnL %</th>
                <th className="py-2.5 px-3 font-medium text-right">Trades (W/L)</th>
                <th className="py-2.5 px-3 font-medium text-right">Winrate</th>
                <th className="py-2.5 px-3 font-medium text-right">PF</th>
                <th className="py-2.5 px-3 font-medium text-right">Max DD</th>
                <th className="py-2.5 px-3 font-medium text-right">Pause API</th>
                <th className="py-2.5 px-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredRankedBots.map((bot, idx) => {
                const slotId = bot.botId as BotSlotId;
                const isSelected = slotId === selectedBotId;
                const badge = BOT_STATUS_STYLE[bot.status];
                const pfStr = bot.profitFactor >= 99 ? '∞' : bot.profitFactor.toFixed(2);
                const isPausedByUser = bot.status === 'PAUSED_USER' || bot.status === 'KILL_SWITCH';
                return (
                  <tr
                    key={bot.botId}
                    onClick={() => onSelectBot(slotId)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-slate-100/80 dark:bg-slate-800/60'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/30'
                    }`}
                  >
                    <td className="py-2.5 px-3 font-mono font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                      #{idx + 1}
                    </td>
                    <td className="py-2.5 px-3 min-w-[205px]">
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-block w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: bot.meta.colorHex }}
                        />
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {bot.meta.shortName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {bot.meta.modeLabel}
                            {bot.meta.hasPostMortem ? ` · ${bot.postMortemCount} leçons` : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 text-[10px] font-mono font-semibold border rounded-sm ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                      {bot.effectiveEquitySol.toFixed(4)} SOL
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                      {bot.solBalance.toFixed(4)} SOL
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                        bot.totalPnlPct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {bot.totalPnlPct >= 0 ? '+' : ''}
                      {bot.totalPnlPct.toFixed(2)}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                      {bot.closedTradesCount} ({bot.winsCount}W/{bot.lossesCount}L) · {bot.activePositionsCount} open
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-700 dark:text-slate-200 tabular-nums">
                      {bot.winratePct.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-700 dark:text-slate-200 tabular-nums">
                      {pfStr}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                      -{bot.maxDrawdownPct.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                      {bot.meta.usesAi ? `${bot.apiPausedMinutesApprox}m (${bot.apiPausedCycles}c)` : '—'}
                    </td>
                    <td
                      className="py-2.5 px-3 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onInspectBotOrbit(slotId)}
                          className="px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-sm"
                        >
                          Inspecter
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleExport(slotId, 'md')}
                          title="Télécharger rapport .md de ce slot"
                          className="px-2 py-1 text-[11px] font-mono text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-sm"
                        >
                          .md
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleExport(slotId, 'json')}
                          title="Télécharger JSON de ce slot"
                          className="px-2 py-1 text-[11px] font-mono text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-sm"
                        >
                          .json
                        </button>
                        <button
                          type="button"
                          onClick={() => void onToggleBotPause(slotId, !isPausedByUser)}
                          title={isPausedByUser ? 'Reprendre ce slot' : 'Mettre ce slot en pause'}
                          className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                        >
                          {isPausedByUser ? (
                            <PlayCircle className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <PauseCircle className="w-3.5 h-3.5 text-slate-500" />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Comparative Equity Curve + Recent Decisions */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <section className="xl:col-span-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Courbe Comparative d&apos;Équité Effective (SOL)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Plage : {chartData.minVal.toFixed(4)} – {chartData.maxVal.toFixed(4)} SOL (départ
                2.0000 SOL)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1 text-[11px]">
              {(
                [
                  { id: 'engines', label: '4 Moteurs (Moy.)' },
                  { id: 'strategies', label: '4 Stratégies (Moy.)' },
                  { id: 'filtered', label: 'Top Slots' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setChartMode(m.id)}
                  className={`px-2.5 py-1 rounded-sm border transition-colors ${
                    chartMode === m.id
                      ? 'bg-slate-900 dark:bg-slate-800 text-white border-slate-900 dark:border-slate-700'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 mb-3">
            {chartData.series.map((s) => {
              const hidden = Boolean(hiddenSeries[s.id]);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() =>
                    setHiddenSeries((prev) => ({ ...prev, [s.id]: !prev[s.id] }))
                  }
                  className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium border rounded-sm transition-opacity ${
                    hidden ? 'opacity-40' : 'opacity-100'
                  } border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-xs"
                    style={{ backgroundColor: s.colorHex }}
                  />
                  <span>{s.label}</span>
                </button>
              );
            })}
          </div>

          <div className="w-full overflow-hidden border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/70 dark:bg-[#0D121C] p-2">
            <svg
              viewBox={`0 0 ${chartData.width} ${chartData.height}`}
              className="w-full h-48"
              role="img"
              aria-label="Comparatif d'équité de la matrice 4x4"
            >
              <line
                x1={12}
                y1={chartData.baselineY}
                x2={chartData.width - 12}
                y2={chartData.baselineY}
                stroke="currentColor"
                strokeDasharray="4 4"
                className="text-slate-300 dark:text-slate-700"
                strokeWidth={1}
              />
              {chartData.series.map((s) =>
                hiddenSeries[s.id] ? null : (
                  <polyline
                    key={s.id}
                    fill="none"
                    stroke={s.colorHex}
                    strokeWidth={2.2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={s.pointsAttr}
                  />
                )
              )}
            </svg>
          </div>
        </section>

        {/* Per-Slot Latest Decision Feed */}
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Dernières Décisions ({filteredRankedBots.length})
            </h3>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-64 overflow-y-auto pr-1">
            {filteredRankedBots.map((b) => (
              <div key={b.botId} className="py-2 first:pt-0 last:pb-0 space-y-0.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: b.meta.colorHex }}
                    />
                    <span>{b.meta.shortName}</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {b.effectiveEquitySol.toFixed(4)} SOL
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                  {b.lastDecisionNote || b.meta.description}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Live Journal Post-Mortem IA (Bot 2 x4 & Bot 4 x4) */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-slate-700 dark:text-slate-300" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Journal Post-Mortem IA Réflexif ({allLessons.length} leçons)
            </h3>
          </div>
          <div className="flex items-center gap-1 text-xs">
            {(
              [
                { id: 'all', label: 'Tous' },
                { id: 'ai_postmortem', label: 'Bot 2 (IA + PM)' },
                { id: 'ai_pump_free', label: 'Bot 4 (IA Libre)' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setLessonFilterEngine(f.id)}
                className={`px-2.5 py-1 rounded-sm border text-[11px] transition-colors ${
                  lessonFilterEngine === f.id
                    ? 'bg-slate-900 dark:bg-slate-800 text-white border-slate-900 dark:border-slate-700'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {allLessons.length === 0 ? (
          <div className="p-5 text-xs text-slate-500 dark:text-slate-400">
            Aucune leçon Post-Mortem encore générée. Dès qu&apos;un trade se clôture sur les slots
            Bot 2 ou Bot 4 (S1–S4), l&apos;IA rédige ici l&apos;auto-critique filtrée contre les
            hallucinations et la réinjecte dans les décisions suivantes de ce slot.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 text-[11px] text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                  <th className="py-2 px-3 font-medium">Slot</th>
                  <th className="py-2 px-3 font-medium">Token</th>
                  <th className="py-2 px-3 font-medium text-right">PnL Net</th>
                  <th className="py-2 px-3 font-medium">Cause Analysée</th>
                  <th className="py-2 px-3 font-medium">Pattern</th>
                  <th className="py-2 px-3 font-medium">Règle Retenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {allLessons.slice(0, 30).map((l) => {
                  const eng = BOT_ENGINES[resolveBotEngineId(l.botId)];
                  const strat = BOT_STRATEGIES[resolveBotStrategyId(l.botId)];
                  return (
                    <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {eng.shortName} · {strat.shortName}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        ${l.ticker}
                        <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                          ${Math.round(l.entryMcUsd / 1000)}k → ${Math.round(l.exitMcUsd / 1000)}k ·{' '}
                          {l.holdSeconds}s
                        </div>
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          l.pnlSol >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {l.pnlSol >= 0 ? '+' : ''}
                        {l.pnlSol.toFixed(4)} SOL
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 max-w-xs">
                        {l.cause}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400 max-w-xs">
                        {l.patternToAvoidOrRepeat}
                      </td>
                      <td className="py-2.5 px-3 text-slate-900 dark:text-white font-medium max-w-xs">
                        {l.nextRule}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
