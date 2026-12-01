import React, { useEffect, useState } from 'react';
import { Database, RotateCcw, Save } from 'lucide-react';
import type { DashboardState, TraderConfig } from '../types';

interface AgentsConfigViewProps {
  config: TraderConfig;
  perfBaseline: Record<string, number>;
  hardwareStatus: DashboardState['hardwareStatus'];
  onSaveConfig: (next: Partial<TraderConfig>) => Promise<void>;
  onResetLedger: () => Promise<void>;
  busyAction?: string | null;
}

export const AgentsConfigView: React.FC<AgentsConfigViewProps> = ({
  config,
  perfBaseline,
  hardwareStatus,
  onSaveConfig,
  onResetLedger,
  busyAction,
}) => {
  const [form, setForm] = useState<TraderConfig>({ ...config });
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [lanResult, setLanResult] = useState<string | null>(null);
  const [testingLan, setTestingLan] = useState(false);
  const [freeLlmResult, setFreeLlmResult] = useState<string | null>(null);
  const [testingFreeLlm, setTestingFreeLlm] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    setForm({ ...config });
  }, [config]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    await onSaveConfig(form);
    setSaving(false);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  }

  async function handleTestFreeLlm() {
    setTestingFreeLlm(true);
    setFreeLlmResult(null);
    try {
      const res = await fetch('/api/freellm/test', { method: 'POST' });
      const data = (await res.json()) as {
        reachable?: boolean;
        configured?: boolean;
        latencyMs?: number;
        models?: string[];
        baseUrl?: string;
        error?: string;
      };
      if (data.reachable) {
        setFreeLlmResult(
          `FreeLLMAPI Online (${data.latencyMs}ms) · ${data.configured ? 'Clé prête' : 'Sans clé .env'} · ${(data.models || []).length} modèles`
        );
      } else {
        setFreeLlmResult(
          `Hors-ligne sur ${data.baseUrl || ':3001/v1'} (${data.error || 'injoignable'})`
        );
      }
    } catch {
      setFreeLlmResult('Échec du test FreeLLMAPI (:3001/v1)');
    } finally {
      setTestingFreeLlm(false);
    }
  }

  async function handleTestLanOllama() {
    setTestingLan(true);
    setLanResult(null);
    try {
      const res = await fetch('/api/ollama/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ollamaUrl: form.ollamaUrl }),
      });
      const data = (await res.json()) as {
        reachable?: boolean;
        latencyMs?: number;
        models?: string[];
        error?: string;
      };
      if (data.reachable) {
        setLanResult(
          `LAN Online (${data.latencyMs}ms) · Models: ${(data.models || []).slice(0, 3).join(', ') || 'ready'}`
        );
      } else {
        setLanResult(`Offline (${data.error || 'unreachable'})`);
      }
    } catch {
      setLanResult('LAN test failed');
    } finally {
      setTestingLan(false);
    }
  }

  const inputClass =
    'w-full bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:border-blue-500';

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left 7 cols: Trader Mandate & Risk Guard Settings */}
      <form
        onSubmit={handleSave}
        className="xl:col-span-7 min-w-0 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5 shadow-xs"
      >
        <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Trader Mandate &amp; Hard Risk Guard
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Ultra-early Pump.fun &lt;10m ruleset with hard 10% position cap and -30% daily kill switch.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label htmlFor="cfg-max-age" className="block text-slate-600 dark:text-slate-400 mb-1">
              Max Token Age (Minutes)
            </label>
            <input
              id="cfg-max-age"
              type="number"
              min={1}
              max={60}
              value={form.maxTokenAgeMinutes}
              onChange={(e) =>
                setForm({ ...form, maxTokenAgeMinutes: Number(e.target.value) })
              }
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="cfg-min-score" className="block text-slate-600 dark:text-slate-400 mb-1">
              Minimum Agent Score (0-100)
            </label>
            <input
              id="cfg-min-score"
              type="number"
              min={0}
              max={100}
              value={form.minScore}
              onChange={(e) => setForm({ ...form, minScore: Number(e.target.value) })}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="cfg-max-pos" className="block text-slate-600 dark:text-slate-400 mb-1">
              Tier S Max Allocation (%)
            </label>
            <input
              id="cfg-max-pos"
              type="number"
              min={1}
              max={25}
              value={form.maxPositionPct}
              onChange={(e) =>
                setForm({ ...form, maxPositionPct: Number(e.target.value) })
              }
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="cfg-reserve-floor" className="block text-slate-600 dark:text-slate-400 mb-1">
              Coffre Réserve Protégé (%)
            </label>
            <input
              id="cfg-reserve-floor"
              type="number"
              min={10}
              max={80}
              value={form.reserveFloorPct}
              onChange={(e) =>
                setForm({ ...form, reserveFloorPct: Number(e.target.value) })
              }
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="cfg-max-open" className="block text-slate-600 dark:text-slate-400 mb-1">
              Max Positions Simultanées
            </label>
            <input
              id="cfg-max-open"
              type="number"
              min={1}
              max={10}
              value={form.maxOpenPositions}
              onChange={(e) =>
                setForm({ ...form, maxOpenPositions: Number(e.target.value) })
              }
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="cfg-daily-ks" className="block text-slate-600 dark:text-slate-400 mb-1">
              Daily Kill Switch (%)
            </label>
            <input
              id="cfg-daily-ks"
              type="number"
              max={-5}
              min={-80}
              value={form.dailyKillSwitchPct}
              onChange={(e) =>
                setForm({ ...form, dailyKillSwitchPct: Number(e.target.value) })
              }
              className="w-full bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-red-600 dark:text-red-400"
            />
          </div>

          <div>
            <label htmlFor="cfg-tp1-mult" className="block text-slate-600 dark:text-slate-400 mb-1">
              TP1 Palier Multiple (x)
            </label>
            <input
              id="cfg-tp1-mult"
              type="number"
              step="0.1"
              min={1.2}
              value={form.tp1Multiple}
              onChange={(e) => setForm({ ...form, tp1Multiple: Number(e.target.value) })}
              className="w-full bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-emerald-600 dark:text-emerald-400"
            />
          </div>

          <div>
            <label htmlFor="cfg-tp2-mc" className="block text-slate-600 dark:text-slate-400 mb-1">
              TP2 Runner Target (MC USD)
            </label>
            <input
              id="cfg-tp2-mc"
              type="number"
              step="5000"
              min={20000}
              value={form.tp2TargetMcUsd}
              onChange={(e) =>
                setForm({ ...form, tp2TargetMcUsd: Number(e.target.value) })
              }
              className="w-full bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-emerald-600 dark:text-emerald-400"
            />
          </div>

          <div>
            <label htmlFor="cfg-timestop" className="block text-slate-600 dark:text-slate-400 mb-1">
              Time-Stop Cutoff (Minutes)
            </label>
            <input
              id="cfg-timestop"
              type="number"
              min={2}
              max={45}
              value={form.timeStopMinutes}
              onChange={(e) =>
                setForm({ ...form, timeStopMinutes: Number(e.target.value) })
              }
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="cfg-ollama-model" className="block text-slate-600 dark:text-slate-400 mb-1">
              Ollama Secours (optionnel)
            </label>
            <input
              id="cfg-ollama-model"
              type="text"
              value={form.ollamaModel}
              onChange={(e) => setForm({ ...form, ollamaModel: e.target.value })}
              className={inputClass}
            />
          </div>
        </div>

        <div className="space-y-2">
          <label htmlFor="cfg-ollama-url" className="block text-xs text-slate-600 dark:text-slate-400">
            Endpoint Ollama Secours (optionnel si FreeLLMAPI :3001 est actif)
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="cfg-ollama-url"
              type="text"
              value={form.ollamaUrl}
              onChange={(e) => setForm({ ...form, ollamaUrl: e.target.value })}
              className="flex-1 min-w-0 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
            />
            <button
              type="button"
              disabled={testingLan}
              onClick={() => void handleTestLanOllama()}
              className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg whitespace-nowrap"
            >
              {testingLan ? 'Testing...' : 'Test LAN Ollama'}
            </button>
          </div>
          {lanResult && <p className="text-xs font-mono text-slate-600 dark:text-slate-300">{lanResult}</p>}
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Trailing stop is strictly disabled (tiered TP only).
          </span>
          <div className="flex items-center gap-3">
            {savedNotice && (
              <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                Configuration saved
              </span>
            )}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 rounded-lg"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save Risk Rules'}
            </button>
          </div>
        </div>
      </form>

      {/* Right 5 cols: Ubuntu Server Topology, FreeLLMAPI & Disk Persistence */}
      <div className="xl:col-span-5 space-y-6">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Serveur Ubuntu &amp; FreeLLMAPI
            </h3>
            <button
              type="button"
              disabled={testingFreeLlm}
              onClick={() => void handleTestFreeLlm()}
              className="px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg whitespace-nowrap"
            >
              {testingFreeLlm ? 'Test...' : 'Test FreeLLMAPI'}
            </button>
          </div>
          {freeLlmResult && (
            <p className="text-[11px] font-mono px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
              {freeLlmResult}
            </p>
          )}
          <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800/70">
            <span className="text-slate-500 dark:text-slate-400">24/7 Orchestrator</span>
            <span className="font-mono text-slate-900 dark:text-slate-200">{hardwareStatus.orchestrator}</span>
          </div>
          <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800/70">
            <span className="text-slate-500 dark:text-slate-400">
              FreeLLMAPI ({hardwareStatus.freeLlmModel})
            </span>
            <span
              className={`font-mono ${
                hardwareStatus.freeLlmReachable
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {hardwareStatus.freeLlmReachable
                ? `Online (${hardwareStatus.freeLlmConfigured ? 'Clé .env OK' : 'Sans clé'})`
                : 'Offline (:3001/v1)'}
            </span>
          </div>
          <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800/70">
            <span className="text-slate-500 dark:text-slate-400">Ollama Secours ({hardwareStatus.ollamaModel})</span>
            <span
              className={`font-mono ${
                hardwareStatus.ollamaReachable
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {hardwareStatus.ollamaReachable ? 'Online (LAN)' : 'Standby'}
            </span>
          </div>
          <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800/70">
            <span className="text-slate-500 dark:text-slate-400">Cloud Fallback (Gemini / Grok)</span>
            <span
              className={`font-mono ${
                hardwareStatus.geminiConfigured || hardwareStatus.grokConfigured
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {hardwareStatus.grokConfigured
                ? 'Grok Ready'
                : hardwareStatus.geminiConfigured
                  ? 'Gemini Ready'
                  : 'Non configuré'}
            </span>
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              <Database className="w-3.5 h-3.5" />
              Sauvegarde Disque
            </span>
            <span className="font-mono text-emerald-600 dark:text-emerald-400">
              {hardwareStatus.ledgerPersisted && hardwareStatus.ledgerSavedAt
                ? `Auto · ${hardwareStatus.ledgerSavedAt.slice(11, 19)}`
                : 'data/paper_ledger.json'}
            </span>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Repartir à {config.initialCapitalSol.toFixed(2)} SOL paper
            </span>
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950/70 border border-red-200 dark:border-red-800/60 rounded-lg"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Session
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={busyAction === 'reset-ledger'}
                  onClick={() => {
                    setConfirmReset(false);
                    void onResetLedger();
                  }}
                  className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-500 rounded-lg"
                >
                  Confirmer Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-2 py-1.5 text-[11px] text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg"
                >
                  Annuler
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Legacy Baseline Reference (perf_baseline.json)
          </h3>
          <p className="text-slate-500 dark:text-slate-400">
            Why the old pipeline needed a full overhaul: high drawdown and low winrate without
            &lt;10m filtering or tiered exits.
          </p>
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="p-3 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-slate-500 dark:text-slate-400">Old Winrate</div>
              <div className="text-sm font-mono font-semibold text-red-600 dark:text-red-400 mt-0.5">
                {Number(perfBaseline.winrate_pct ?? 15.15).toFixed(2)}%
              </div>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-slate-500 dark:text-slate-400">Old Max Drawdown</div>
              <div className="text-sm font-mono font-semibold text-red-600 dark:text-red-400 mt-0.5">
                -{Number(perfBaseline.max_drawdown_pct ?? 97.44).toFixed(1)}%
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
