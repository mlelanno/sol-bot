import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Download,
  PauseCircle,
  Play,
  PlayCircle,
  RotateCcw,
  Trophy,
} from 'lucide-react';
import type { ArenaBotSummary, BotSlotId, DashboardState, PostMortemLesson } from '../types';
import { downloadAllArenaReports, downloadSessionExport } from '../lib/downloadSessionExport';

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
  { label: string; className: string }
> = {
  ACTIVE: {
    label: 'ACTIF',
    className:
      'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800',
  },
  PAUSED_API_LIMIT: {
    label: 'PAUSE API',
    className:
      'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800',
  },
  KILL_SWITCH: {
    label: 'KILL -30%',
    className:
      'text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800',
  },
  PAUSED_USER: {
    label: 'PAUSÉ',
    className:
      'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700',
  },
};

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
  const [hiddenSeries, setHiddenSeries] = useState<Record<string, boolean>>({});
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [lessonFilterBot, setLessonFilterBot] = useState<'all' | BotSlotId>('all');

  const rankedBots = useMemo(() => {
    return [...arena.bots].sort((a, b) => {
      if (Math.abs(b.effectiveEquitySol - a.effectiveEquitySol) > 0.0005) {
        return b.effectiveEquitySol - a.effectiveEquitySol;
      }
      return b.profitFactor - a.profitFactor;
    });
  }, [arena.bots]);

  const leader = rankedBots[0];

  const elapsedFormatted = useMemo(() => {
    const ms = Math.max(0, Date.now() - serverStartedAt);
    const totalMin = Math.floor(ms / 60_000);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return `${h}h ${String(m).padStart(2, '0')}m`;
  }, [serverStartedAt, arena.bots]);

  const allLessons = useMemo(() => {
    const list: PostMortemLesson[] = [];
    for (const bot of arena.bots) {
      for (const l of bot.recentLessons || []) {
        list.push(l);
      }
    }
    return list
      .filter((l) => lessonFilterBot === 'all' || l.botId === lessonFilterBot)
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  }, [arena.bots, lessonFilterBot]);

  const chartData = useMemo(() => {
    const visibleBots = arena.bots.filter((b) => !hiddenSeries[b.botId]);
    const allBalances = visibleBots.flatMap((b) => b.equityHistory.map((pt) => pt.balanceSol));
    const rawMin = allBalances.length > 0 ? Math.min(2.0, ...allBalances) : 1.9;
    const rawMax = allBalances.length > 0 ? Math.max(2.0, ...allBalances) : 2.1;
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

    const series = arena.bots.map((bot) => {
      const pts = bot.equityHistory.length > 0 ? bot.equityHistory : [{ time: '', balanceSol: 2.0, pnlPct: 0 }];
      const coords = pts.map((pt, idx) => {
        const x =
          pts.length <= 1
            ? width - padX
            : padX + (idx / (pts.length - 1)) * (width - padX * 2);
        const y = toY(pt.balanceSol);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      });
      if (pts.length === 1) {
        coords.unshift(`${padX},${toY(pts[0].balanceSol).toFixed(1)}`);
      }
      return {
        botId: bot.botId,
        shortName: bot.meta.shortName,
        colorHex: bot.meta.colorHex,
        effectiveEquitySol: bot.effectiveEquitySol,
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
  }, [arena.bots, hiddenSeries]);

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
      setExportStatus(`Téléchargement des 5 rapports (${format.toUpperCase()})...`);
      const files = await downloadAllArenaReports(format);
      setExportStatus(`${files.length} rapports téléchargés (${format.toUpperCase()}).`);
    } catch (err) {
      setExportStatus(err instanceof Error ? err.message : 'Échec export groupé');
    }
  }

  return (
    <div className="space-y-5">
      {/* Top Arena Control Bar */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono font-semibold text-slate-900 dark:text-white">
                ARÈNE 4 MOTEURS EN PARALLÈLE
              </span>
              <span>&middot;</span>
              <span className="font-mono tabular-nums">Durée {elapsedFormatted}</span>
              <span>&middot;</span>
              <span className="font-mono tabular-nums">4 × 2.0000 SOL isolés</span>
              <span>&middot;</span>
              <span className="font-mono">
                FreeLLMAPI: {hardwareStatus.freeLlmState.toUpperCase()} ({hardwareStatus.freeLlmModel})
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Même flux Solana live (Pump.fun / PumpSwap + RugCheck), exécution papier réaliste et
              portefeuilles indépendants. En cas de limite FreeLLMAPI, les 3 bots IA mettent leurs
              achats en pause sans bascule locale.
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
              <span>{busyAction === 'arena-cycle' ? 'Cycle 4 Bots...' : 'Run Arène (4 Bots)'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExport('arena', 'md')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Comparatif 24h (.md)</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportAll('md')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Les 5 Rapports (.md)</span>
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
                <span>Reset 4 × 2 SOL</span>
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

        {(arena.freeLlmPausedBotsCount > 0 || exportStatus) && (
          <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            {arena.freeLlmPausedBotsCount > 0 ? (
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Pause équitable active sur {arena.freeLlmPausedBotsCount} bot(s) IA (FreeLLMAPI{' '}
                  {hardwareStatus.freeLlmState}
                  {hardwareStatus.freeLlmLastError ? ` · ${hardwareStatus.freeLlmLastError}` : ''}) — aucun achat local de secours effectué.
                </span>
              </div>
            ) : (
              <span className="text-slate-500 dark:text-slate-400">
                Meneuse actuelle : <strong className="text-slate-900 dark:text-white">{leader?.meta.shortName}</strong> ({leader?.effectiveEquitySol.toFixed(4)} SOL)
              </span>
            )}
            {exportStatus && (
              <span className="font-mono text-slate-600 dark:text-slate-300">{exportStatus}</span>
            )}
          </div>
        )}
      </section>

      {/* 4-Bot Leaderboard Table */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-slate-700 dark:text-slate-300" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Classement Live des 4 Concurrents (Portefeuilles Isolés 2.0000 SOL)
            </h2>
          </div>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            Cliquez sur une ligne pour inspecter son portefeuille
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 text-[11px] text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                <th className="py-2.5 px-3 font-medium">Rang</th>
                <th className="py-2.5 px-3 font-medium">Moteur</th>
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
              {rankedBots.map((bot, idx) => {
                const isSelected = bot.botId === selectedBotId;
                const badge = BOT_STATUS_STYLE[bot.status];
                const pfStr = bot.profitFactor >= 99 ? '∞' : bot.profitFactor.toFixed(2);
                const isPausedByUser = bot.status === 'PAUSED_USER' || bot.status === 'KILL_SWITCH';
                return (
                  <tr
                    key={bot.botId}
                    onClick={() => onSelectBot(bot.botId)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-slate-100/80 dark:bg-slate-800/60'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/30'
                    }`}
                  >
                    <td className="py-3 px-3 font-mono font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                      #{idx + 1}
                    </td>
                    <td className="py-3 px-3 min-w-[210px]">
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
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 text-[10px] font-mono font-semibold border rounded-sm ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                      {bot.effectiveEquitySol.toFixed(4)} SOL
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                      {bot.solBalance.toFixed(4)} SOL
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                        bot.totalPnlPct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {bot.totalPnlPct >= 0 ? '+' : ''}
                      {bot.totalPnlPct.toFixed(2)}%
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                      {bot.closedTradesCount} ({bot.winsCount}W/{bot.lossesCount}L) · {bot.activePositionsCount} open
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-700 dark:text-slate-200 tabular-nums">
                      {bot.winratePct.toFixed(1)}%
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-700 dark:text-slate-200 tabular-nums">
                      {pfStr}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                      -{bot.maxDrawdownPct.toFixed(1)}%
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                      {bot.meta.usesAi ? `${bot.apiPausedMinutesApprox}m (${bot.apiPausedCycles}c)` : '—'}
                    </td>
                    <td
                      className="py-3 px-3 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onInspectBotOrbit(bot.botId)}
                          className="px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-sm"
                        >
                          Inspecter
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleExport(bot.botId, 'md')}
                          title="Télécharger rapport .md de ce bot"
                          className="px-2 py-1 text-[11px] font-mono text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-sm"
                        >
                          .md
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleExport(bot.botId, 'json')}
                          title="Télécharger JSON de ce bot"
                          className="px-2 py-1 text-[11px] font-mono text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-sm"
                        >
                          .json
                        </button>
                        <button
                          type="button"
                          onClick={() => void onToggleBotPause(bot.botId, !isPausedByUser)}
                          title={isPausedByUser ? 'Reprendre ce bot' : 'Mettre ce bot en pause'}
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

      {/* 4-Series Comparative Equity Curve + Per-Bot Last Note */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <section className="xl:col-span-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Courbe Comparative d&apos;Équité Effective (SOL)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Plage : {chartData.minVal.toFixed(4)} – {chartData.maxVal.toFixed(4)} SOL (départ 2.0000 SOL)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {arena.bots.map((b) => {
                const hidden = Boolean(hiddenSeries[b.botId]);
                return (
                  <button
                    key={b.botId}
                    type="button"
                    onClick={() =>
                      setHiddenSeries((prev) => ({ ...prev, [b.botId]: !prev[b.botId] }))
                    }
                    className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium border rounded-sm transition-opacity ${
                      hidden ? 'opacity-40' : 'opacity-100'
                    } border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-xs"
                      style={{ backgroundColor: b.meta.colorHex }}
                    />
                    <span>{b.meta.shortName}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="w-full overflow-hidden border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/70 dark:bg-[#0D121C] p-2">
            <svg
              viewBox={`0 0 ${chartData.width} ${chartData.height}`}
              className="w-full h-48"
              role="img"
              aria-label="Comparatif d'équité des 4 concurrents"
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
                hiddenSeries[s.botId] ? null : (
                  <polyline
                    key={s.botId}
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

        {/* Per-Bot Snapshot Notes */}
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Dernière Décision par Concurrent
          </h3>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {arena.bots.map((b) => (
              <div key={b.botId} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                    <span
                      className="w-2 h-2 rounded-xs"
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

      {/* Live Journal Post-Mortem IA (Bot 2 & Bot 4) */}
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
                { id: 'ai_postmortem', label: 'Bot 2 (Terminal + PM)' },
                { id: 'ai_pump_free', label: 'Bot 4 (IA Libre + PM)' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setLessonFilterBot(f.id)}
                className={`px-2.5 py-1 rounded-sm border text-[11px] transition-colors ${
                  lessonFilterBot === f.id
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
            Aucune leçon Post-Mortem encore générée. Dès qu&apos;un trade se clôture sur Bot 2 ou
            Bot 4, l&apos;IA rédige ici l&apos;auto-critique (cause, pattern observé, règle retenue) et la
            réinjecte dans ses décisions suivantes.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 text-[11px] text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                  <th className="py-2 px-3 font-medium">Bot</th>
                  <th className="py-2 px-3 font-medium">Token</th>
                  <th className="py-2 px-3 font-medium text-right">PnL Net</th>
                  <th className="py-2 px-3 font-medium">Cause Analysée</th>
                  <th className="py-2 px-3 font-medium">Pattern</th>
                  <th className="py-2 px-3 font-medium">Règle Retenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {allLessons.slice(0, 30).map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {l.botId === 'ai_postmortem' ? 'Bot 2' : 'Bot 4'}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                      ${l.ticker}
                      <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                        ${Math.round(l.entryMcUsd / 1000)}k → ${Math.round(l.exitMcUsd / 1000)}k · {l.holdSeconds}s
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
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
