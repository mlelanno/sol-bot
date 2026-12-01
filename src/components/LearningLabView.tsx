import React, { useState } from 'react';
import {
  AlertTriangle,
  Brain,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Cpu,
  FileText,
  Play,
  ShieldAlert,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { DashboardState, LearningState } from '../types';

interface LearningLabViewProps {
  learningState: LearningState;
  hardwareStatus: DashboardState['hardwareStatus'];
  onTrainLearning: (useAi?: boolean) => Promise<void>;
  onApplyStrategy: (strategyId: string) => Promise<void>;
  onToggleAutoEvolve: () => Promise<void>;
  busyAction: string | null;
}

export const LearningLabView: React.FC<LearningLabViewProps> = ({
  learningState,
  hardwareStatus,
  onTrainLearning,
  onApplyStrategy,
  onToggleAutoEvolve,
  busyAction,
}) => {
  const [copiedReport, setCopiedReport] = useState(false);
  const isTraining = busyAction === 'learning-train';
  const isTogglingAuto = busyAction === 'learning-auto';
  const report = learningState.dailyReport;

  async function handleCopyReport() {
    if (!report?.markdownReport) return;
    try {
      await navigator.clipboard.writeText(report.markdownReport);
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 2500);
    } catch {
      // Fallback: ignore restricted clipboard
    }
  }

  return (
    <div className="space-y-6">
      {/* Mainnet Viability Gate Banner + Continuous Training Controls */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border ${
                  learningState.isViableForMainnet
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                    : 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
                }`}
              >
                {learningState.isViableForMainnet ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <ShieldAlert className="w-3.5 h-3.5" />
                )}
                {learningState.readinessVerdict}
              </span>

              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-mono bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                <Cpu className="w-3.5 h-3.5" />
                {hardwareStatus.freeLlmReachable
                  ? `FreeLLMAPI (${hardwareStatus.freeLlmModel || 'auto'})`
                  : 'Quant Replay Local'}
              </span>

              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70">
                Boucle Continue 3m + Post-Trade Active
              </span>
            </div>

            <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
              Labo d&apos;Auto-Apprentissage Continu &amp; Replay sur Mêmes Coins ({learningState.readinessScore}/100)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Tourne 24/7 sur de vrais tokens Solana : enregistre chaque trajectoire live, teste 6 archétypes + mutants continus + FreeLLMAPI toutes les 3 minutes avec coûts réels (slippage AMM + 1% DEX A/R + Jito + détection Rug/Pool mort).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              disabled={isTogglingAuto}
              onClick={() => void onToggleAutoEvolve()}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                learningState.autoEvolveEnabled
                  ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-500'
                  : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              Auto-Evolve: {learningState.autoEvolveEnabled ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              disabled={isTraining}
              onClick={() => void onTrainLearning(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Play className={`w-3.5 h-3.5 ${isTraining ? 'animate-spin' : ''}`} />
              {isTraining ? 'Entraînement en cours...' : "Entraîner l'IA maintenant"}
            </button>
          </div>
        </div>

        {/* 5-Criterion Mainnet Readiness Gate */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2">
          {learningState.readinessCriteria.map((crit) => (
            <div
              key={crit.id}
              className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 leading-snug">
                  {crit.label}
                </span>
                {crit.passed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                )}
              </div>
              <div className="flex items-baseline justify-between gap-2 font-mono">
                <span className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                  {crit.actual}
                </span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                  cible {crit.target}
                </span>
              </div>
              <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    crit.passed ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                  style={{ width: `${Math.min(100, Math.max(4, crit.progressPct))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* AI Hypothesis & MC Bracket Diagnostics */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Brain className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Post-Mortem &amp; Hypothèse d&apos;Évolution IA
              </h3>
            </div>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {learningState.aiProviderUsed}
            </span>
          </div>

          <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg p-3.5">
            {learningState.aiHypothesisSummary}
          </p>

          <div className="grid grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Coins capturés</div>
              <div className="text-base font-mono font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                {learningState.totalReplayTokens}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Points prix live</div>
              <div className="text-base font-mono font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                {learningState.totalPricePoints}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Cycles entraînés</div>
              <div className="text-base font-mono font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                {learningState.trainingCycles}
              </div>
            </div>
          </div>

          {learningState.lastTrainedAt && (
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
              Dernier benchmark : {new Date(learningState.lastTrainedAt).toLocaleString('fr-FR')}
            </div>
          )}
        </section>

        {/* Bracket Insights */}
        <section className="xl:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <Sparkles className="w-4 h-4 text-amber-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Diagnostic Réel par Tranche de Market Cap
            </h3>
          </div>

          <div className="space-y-2.5">
            {learningState.bracketInsights.map((b) => (
              <div
                key={b.bracket}
                className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
              >
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    {b.bracket}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {b.tradesCount} trades &middot; WR {b.winratePct.toFixed(1)}%
                  </div>
                </div>
                <div className="text-right">
                  <div
                    className={`text-xs font-mono font-bold tabular-nums ${
                      b.netPnlSol > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : b.netPnlSol < 0
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {b.netPnlSol >= 0 ? '+' : ''}
                    {b.netPnlSol.toFixed(4)} SOL
                  </div>
                  <span
                    className={`inline-block mt-1 px-2 py-0.5 rounded text-[10px] font-semibold ${
                      b.verdict === 'PROFITABLE'
                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                        : b.verdict === 'TOXIQUE'
                          ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {b.verdict}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Evening Debrief Report ("Rapport du Soir") */}
      {report && (
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Rapport du Soir — Bilan Journée Paper Trading
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Copie ce bilan en 1 clic ce soir pour qu&apos;on ajuste ensemble tes filtres exacts.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleCopyReport()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              {copiedReport ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  Rapport copié !
                </>
              ) : (
                <>
                  <ClipboardCopy className="w-3.5 h-3.5" />
                  Copier le Rapport du Soir
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Session / Trades</div>
              <div className="text-sm font-mono font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                {report.sessionHours}h &middot; {report.closedTradesCount} fermés
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">PnL Net / Frais</div>
              <div className="text-sm font-mono font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                {report.netPnlSol >= 0 ? '+' : ''}
                {report.netPnlSol.toFixed(4)} / -{report.totalFeesPaidSol.toFixed(4)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Gains / Pertes</div>
              <div className="text-sm font-mono font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                {report.winsCount}W / {report.lossesCount}L ({report.winratePct}%)
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Auto-Évolutions</div>
              <div className="text-sm font-mono font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                {learningState.evolutionLog?.length ?? 0} promotion(s)
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="font-semibold text-slate-900 dark:text-white">
                Ce que l&apos;IA recommande d&apos;ajuster ce soir
              </div>
              <ul className="space-y-1.5 text-slate-600 dark:text-slate-300 list-disc pl-4">
                {report.recommendedTweaks.map((tip, idx) => (
                  <li key={idx}>{tip}</li>
                ))}
              </ul>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="font-semibold text-slate-900 dark:text-white">
                Principaux motifs de rejet (Vetos réels)
              </div>
              {report.topVetoReasons.length === 0 ? (
                <p className="text-slate-500 dark:text-slate-400">
                  En attente de vetos enregistrés sur les nouveaux lancements.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {report.topVetoReasons.map((v, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-2">
                      <span className="text-slate-600 dark:text-slate-300 truncate">{v.reason}</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                        {v.count}x
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Replay Backtest Matrix on Identical Observed Coins */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Arène de Stratégies — Replay sur les {learningState.totalReplayTokens} Mêmes Coins Observés
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Chaque variante est testée sur l&apos;historique exact des mêmes tokens avec friction complète (slippage AMM + 1% DEX achat &amp; vente + Jito).
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4 font-medium">Stratégie &amp; Paramètres</th>
                <th className="py-2.5 px-3 font-medium text-right">Trades</th>
                <th className="py-2.5 px-3 font-medium text-right">Winrate</th>
                <th className="py-2.5 px-3 font-medium text-right">Net PnL (SOL)</th>
                <th className="py-2.5 px-3 font-medium text-right">PF</th>
                <th className="py-2.5 px-3 font-medium text-right">Max DD</th>
                <th className="py-2.5 px-3 font-medium text-right">Delta vs Active</th>
                <th className="py-2.5 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
              {learningState.candidates.map((cand) => {
                const isBaseline = cand.strategyId === 'baseline';
                const isBest = learningState.bestStrategy?.strategyId === cand.strategyId;
                return (
                  <tr
                    key={cand.strategyId}
                    className={
                      isBest
                        ? 'bg-blue-50/40 dark:bg-blue-950/20'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/30'
                    }
                  >
                    <td className="py-3 px-4 max-w-md">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {cand.name}
                        </span>
                        {cand.source === 'ai-freellm' && (
                          <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300">
                            FreeLLMAPI
                          </span>
                        )}
                        {isBaseline && (
                          <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            ACTIVE
                          </span>
                        )}
                        {isBest && !isBaseline && cand.vsBaselineDeltaSol > 0 && (
                          <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                            MEILLEURE
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {cand.description}
                      </p>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                        Age &le;{cand.params.maxTokenAgeMinutes}m &middot; Score &ge;{cand.params.minScore} &middot; Liq &ge;${(cand.params.minLiquidityUsd / 1000).toFixed(0)}k ({cand.params.minLiqMcRatioPct}% MC) &middot; TP1 {cand.params.tp1Multiple}x ({cand.params.tp1SellPct}%) &middot; SL {cand.params.botSlMinPct}%..{cand.params.botSlMaxPct}%
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                      {cand.tradesCount}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                      {cand.winratePct.toFixed(1)}%
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono font-semibold tabular-nums ${
                        cand.netPnlSol > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : cand.netPnlSol < 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {cand.netPnlSol >= 0 ? '+' : ''}
                      {cand.netPnlSol.toFixed(4)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                      {cand.profitFactor >= 99 ? '∞' : cand.profitFactor.toFixed(2)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-red-600 dark:text-red-400">
                      -{cand.maxDrawdownPct.toFixed(1)}%
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono font-semibold tabular-nums ${
                        cand.vsBaselineDeltaSol > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : cand.vsBaselineDeltaSol < 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {cand.vsBaselineDeltaSol >= 0 ? '+' : ''}
                      {cand.vsBaselineDeltaSol.toFixed(4)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        disabled={isBaseline || busyAction === `learning-apply-${cand.strategyId}`}
                        onClick={() => void onApplyStrategy(cand.strategyId)}
                        className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap"
                      >
                        {isBaseline ? 'Active' : 'Appliquer'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
