import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Radio,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';

type SetupTab = 'solana' | 'ai' | 'security' | 'alerts';

interface SetupFieldStatus {
  key: string;
  label: string;
  group: SetupTab;
  secret: boolean;
  requiredForLive: boolean;
  configured: boolean;
  maskedPreview: string;
  value: string;
  placeholder: string;
  description: string;
}

interface SetupStatusPayload {
  envFileExists: boolean;
  configured: boolean;
  requiresApiKey: boolean;
  isLoopbackClient: boolean;
  canWrite: boolean;
  fields: SetupFieldStatus[];
  summary: {
    solanaReady: boolean;
    aiReady: boolean;
    securityHardened: boolean;
    alertsReady: boolean;
    configuredCount: number;
    totalCount: number;
  };
}

interface ProbeResult {
  ok: boolean;
  latencyMs: number;
  detail?: string;
  error?: string;
}

interface SetupModalProps {
  open: boolean;
  apiKeyHeader?: string;
  onApiKeyHeaderChange?: (key: string) => void;
  onClose: () => void;
  onEnvSaved?: () => void;
}

const SETUP_TABS: Array<{
  id: SetupTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'solana', label: 'Solana & RPC', icon: Radio },
  { id: 'ai', label: 'Moteurs IA', icon: Cpu },
  { id: 'security', label: 'Sécurité', icon: Lock },
  { id: 'alerts', label: 'Telegram', icon: Send },
];

export const SetupModal: React.FC<SetupModalProps> = ({
  open,
  apiKeyHeader = '',
  onApiKeyHeaderChange,
  onClose,
  onEnvSaved,
}) => {
  const [activeTab, setActiveTab] = useState<SetupTab>('solana');
  const [status, setStatus] = useState<SetupStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [unlockKey, setUnlockKey] = useState(apiKeyHeader);
  const [bootstrapToken, setBootstrapToken] = useState('');
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [clearKeys, setClearKeys] = useState<Set<string>>(new Set());
  const [revealedKeys, setRevealedKeys] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [probeBusy, setProbeBusy] = useState<string | null>(null);
  const [probeResults, setProbeResults] = useState<Record<string, ProbeResult>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const effectiveKey = unlockKey.trim() || apiKeyHeader.trim();

  const buildHeaders = useCallback(
    (includeJson = false) => {
      const headers: Record<string, string> = {};
      if (includeJson) headers['Content-Type'] = 'application/json';
      if (effectiveKey) headers['x-api-key'] = effectiveKey;
      if (bootstrapToken.trim()) headers['x-setup-token'] = bootstrapToken.trim();
      return headers;
    },
    [effectiveKey, bootstrapToken]
  );

  const loadStatus = useCallback(async () => {
    if (!open) return;
    setLoading(true);
    try {
      const res = await fetch('/api/setup/status', { headers: buildHeaders(false) });
      if (res.status === 401) {
        setAuthRequired(true);
        setLoading(false);
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as SetupStatusPayload;
      setAuthRequired(false);
      setStatus(data);

      const initial: Record<string, string> = {};
      for (const field of data.fields) {
        initial[field.key] = field.secret ? '' : field.value;
      }
      setDraftValues(initial);
      setClearKeys(new Set());
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Impossible de charger la configuration .env.',
      });
    } finally {
      setLoading(false);
    }
  }, [open, buildHeaders]);

  useEffect(() => {
    if (open) {
      setBanner(null);
      void loadStatus();
    }
  }, [open, loadStatus]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !authRequired) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, authRequired, onClose]);

  const fieldsByGroup = useMemo(() => {
    const map: Record<SetupTab, SetupFieldStatus[]> = {
      solana: [],
      ai: [],
      security: [],
      alerts: [],
    };
    for (const f of status?.fields || []) {
      map[f.group].push(f);
    }
    return map;
  }, [status]);

  if (!open) return null;

  function handleFieldChange(key: string, value: string) {
    setDraftValues((prev) => ({ ...prev, [key]: value }));
    if (clearKeys.has(key) && value.trim().length > 0) {
      setClearKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  }

  function handleMarkClear(key: string) {
    setDraftValues((prev) => ({ ...prev, [key]: '' }));
    setClearKeys((prev) => new Set(prev).add(key));
  }

  function toggleReveal(key: string) {
    setRevealedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function handleGenerateKey(targetKey: 'DASHBOARD_API_KEY' | 'HELIUS_WEBHOOK_SECRET') {
    try {
      const res = await fetch('/api/setup/generate-key', {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({
          kind: targetKey === 'HELIUS_WEBHOOK_SECRET' ? 'webhook' : 'dashboard',
        }),
      });
      const data = (await res.json()) as { key?: string; error?: string };
      if (!res.ok || !data.key) {
        setBanner({ kind: 'err', text: data.error || 'Génération refusée par le serveur.' });
        return;
      }
      setDraftValues((prev) => ({ ...prev, [targetKey]: data.key! }));
      setRevealedKeys((prev) => new Set(prev).add(targetKey));
      setClearKeys((prev) => {
        const next = new Set(prev);
        next.delete(targetKey);
        return next;
      });
      setBanner({
        kind: 'ok',
        text: `Clé ${targetKey} générée. Cliquez sur Enregistrer .env pour l'appliquer.`,
      });
    } catch {
      setBanner({ kind: 'err', text: 'Erreur réseau lors de la génération de clé.' });
    }
  }

  async function handleTestProvider(provider: string) {
    setProbeBusy(provider);
    try {
      const res = await fetch('/api/setup/test', {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({ provider, values: draftValues }),
      });
      const data = (await res.json()) as ProbeResult;
      setProbeResults((prev) => ({ ...prev, [provider]: data }));
    } catch {
      setProbeResults((prev) => ({
        ...prev,
        [provider]: { ok: false, latencyMs: 0, error: 'Échec réseau pendant le test.' },
      }));
    } finally {
      setProbeBusy(null);
    }
  }

  async function handleSaveAll(closeAfter = false) {
    setSaving(true);
    setBanner(null);
    try {
      const res = await fetch('/api/setup/save', {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({
          values: draftValues,
          clearKeys: Array.from(clearKeys),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        updatedKeys?: string[];
        status?: SetupStatusPayload;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setBanner({ kind: 'err', text: data.error || 'Échec de sauvegarde du fichier .env.' });
        return;
      }

      if (draftValues.DASHBOARD_API_KEY?.trim()) {
        const nextDash = draftValues.DASHBOARD_API_KEY.trim();
        setUnlockKey(nextDash);
        onApiKeyHeaderChange?.(nextDash);
      } else if (clearKeys.has('DASHBOARD_API_KEY')) {
        setUnlockKey('');
        onApiKeyHeaderChange?.('');
      }

      if (data.status) {
        setStatus(data.status);
        const refreshed: Record<string, string> = {};
        for (const f of data.status.fields) {
          refreshed[f.key] = f.secret ? '' : f.value;
        }
        setDraftValues(refreshed);
      }
      setClearKeys(new Set());
      onEnvSaved?.();
      setBanner({
        kind: 'ok',
        text: `.env sauvegardé (${data.updatedKeys?.length ?? 0} variable(s) mise(s) à jour).`,
      });
      if (closeAfter) {
        onClose();
      }
    } catch {
      setBanner({ kind: 'err', text: 'Erreur réseau lors de la sauvegarde .env.' });
    } finally {
      setSaving(false);
    }
  }

  function handleCopy(id: string, value: string) {
    if (!value) return;
    void navigator.clipboard?.writeText(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  }

  function renderProbeRow(probes: Array<{ id: string; label: string }>) {
    return (
      <div className="flex flex-wrap items-center gap-2 pb-1">
        {probes.map((p) => {
          const busy = probeBusy === p.id;
          const res = probeResults[p.id];
          return (
            <div key={p.id} className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleTestProvider(p.id)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} />
                {busy ? 'Test...' : p.label}
              </button>
              {res && (
                <span
                  className={`text-[11px] font-mono tabular-nums ${
                    res.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {res.ok ? `OK (${res.latencyMs}ms)` : res.detail || res.error}
                </span>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/65 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !authRequired) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-slate-700 dark:text-slate-300 shrink-0" />
              <h2
                id="setup-modal-title"
                className="text-sm sm:text-base font-display font-bold text-slate-900 dark:text-white truncate"
              >
                Configuration locale &amp; Clés API (.env)
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              {status
                ? `${status.summary.configuredCount}/${status.summary.totalCount} variables renseignées · Écriture atomique chmod 600`
                : 'Paramétrage local de votre instance TrenchDesk'}
            </p>
          </div>
          {!authRequired && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer la fenêtre de configuration"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Tabs */}
        {!authRequired && (
          <div className="px-4 sm:px-5 pt-2 border-b border-slate-200 dark:border-slate-800 flex flex-wrap sm:flex-nowrap items-center gap-1 bg-slate-50/70 dark:bg-[#0D121C]">
            {SETUP_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'border-slate-900 dark:border-white text-slate-900 dark:text-white'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {banner && (
            <div
              role="status"
              className={`px-3.5 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-3 ${
                banner.kind === 'err'
                  ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              <span>{banner.text}</span>
              <button
                type="button"
                onClick={() => setBanner(null)}
                className="text-[11px] opacity-75 hover:opacity-100"
              >
                Fermer
              </button>
            </div>
          )}

          {authRequired ? (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center gap-2 text-slate-900 dark:text-white font-semibold text-xs">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                Instance protégée par DASHBOARD_API_KEY
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Renseignez votre clé API pour accéder au terminal et aux réglages locaux.
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  value={unlockKey}
                  onChange={(e) => {
                    setUnlockKey(e.target.value);
                    onApiKeyHeaderChange?.(e.target.value);
                  }}
                  placeholder="td_live_..."
                  className="flex-1 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={() => void loadStatus()}
                  className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-xs font-semibold text-white"
                >
                  Déverrouiller
                </button>
              </div>
            </div>
          ) : loading || !status ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-20 rounded-lg bg-slate-100 dark:bg-slate-800/50 animate-pulse"
                />
              ))}
            </div>
          ) : (
            <>
              {!status.canWrite && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 space-y-2 text-xs text-amber-800 dark:text-amber-200">
                  <p>
                    Accès distant sans <code>DASHBOARD_API_KEY</code> : l’écriture est restreinte à{' '}
                    <code>127.0.0.1</code> ou avec le jeton setup console.
                  </p>
                  <div className="flex items-center gap-2 max-w-sm">
                    <input
                      type="password"
                      value={bootstrapToken}
                      onChange={(e) => setBootstrapToken(e.target.value)}
                      placeholder="x-setup-token"
                      className="flex-1 bg-white dark:bg-[#0B0F17] border border-amber-300 dark:border-amber-800 rounded px-2.5 py-1 text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => void loadStatus()}
                      className="px-2.5 py-1 rounded bg-amber-600 text-white text-xs font-medium"
                    >
                      Vérifier
                    </button>
                  </div>
                </div>
              )}

              {activeTab === 'solana' && renderProbeRow([{ id: 'helius', label: 'Tester Helius RPC' }])}
              {activeTab === 'ai' &&
                renderProbeRow([
                  { id: 'freellm', label: 'Tester FreeLLMAPI' },
                  { id: 'ollama', label: 'Tester Ollama' },
                  { id: 'gemini', label: 'Tester Gemini' },
                  { id: 'openrouter', label: 'Tester OpenRouter' },
                ])}
              {activeTab === 'alerts' && renderProbeRow([{ id: 'telegram', label: 'Tester Bot Telegram' }])}

              <div className="space-y-3">
                {fieldsByGroup[activeTab].map((field) => {
                  const draft = draftValues[field.key] ?? '';
                  const isClearPending = clearKeys.has(field.key);
                  const isRevealed = revealedKeys.has(field.key);
                  const showGen =
                    field.key === 'DASHBOARD_API_KEY' || field.key === 'HELIUS_WEBHOOK_SECRET';

                  return (
                    <div
                      key={field.key}
                      className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <label
                            htmlFor={`modal-env-${field.key}`}
                            className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100"
                          >
                            {field.key}
                          </label>
                          {field.requiredForLive && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                              Recommandée
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-mono">
                          {isClearPending ? (
                            <span className="text-amber-600 dark:text-amber-400">Effacée au save</span>
                          ) : field.configured ? (
                            <span className="text-emerald-600 dark:text-emerald-400">
                              {field.secret ? field.maskedPreview : 'Active'}
                            </span>
                          ) : (
                            <span className="text-slate-400">Non définie</span>
                          )}
                        </span>
                      </div>

                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {field.description}
                      </p>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative flex-1 min-w-[200px]">
                          <input
                            id={`modal-env-${field.key}`}
                            type={field.secret && !isRevealed ? 'password' : 'text'}
                            autoComplete="off"
                            spellCheck={false}
                            value={draft}
                            onChange={(e) => handleFieldChange(field.key, e.target.value)}
                            placeholder={
                              field.secret && field.configured && !isClearPending
                                ? `Actuelle : ${field.maskedPreview} (laisser vide pour conserver)`
                                : field.placeholder
                            }
                            className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 focus:border-blue-500 rounded-lg px-3 py-1.5 pr-8 text-xs font-mono text-slate-900 dark:text-white focus:outline-none"
                          />
                          {field.secret && (
                            <button
                              type="button"
                              onClick={() => toggleReveal(field.key)}
                              aria-label={isRevealed ? 'Masquer' : 'Afficher'}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                            >
                              {isRevealed ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>

                        {showGen && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleGenerateKey(
                                field.key as 'DASHBOARD_API_KEY' | 'HELIUS_WEBHOOK_SECRET'
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
                          >
                            <KeyRound className="w-3 h-3" />
                            Générer
                          </button>
                        )}

                        {draft && (
                          <button
                            type="button"
                            onClick={() => handleCopy(field.key, draft)}
                            title="Copier"
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                          >
                            {copiedId === field.key ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}

                        {field.configured && !isClearPending && (
                          <button
                            type="button"
                            onClick={() => handleMarkClear(field.key)}
                            title="Supprimer cette variable au prochain enregistrement"
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-400 hover:text-red-500"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        {!authRequired && (
          <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D121C] flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              CLI alternatif : <code className="font-mono">npm run setup</code>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Fermer
              </button>
              <button
                type="button"
                disabled={saving || !status?.canWrite}
                onClick={() => void handleSaveAll(false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 text-xs font-semibold text-white"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Sauvegarde...' : 'Enregistrer .env'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
