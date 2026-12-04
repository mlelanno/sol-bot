export interface ParsedNarrativeVerdict {
  externalCatalyst: boolean;
  shillPatternDetected: boolean;
  narrativeStrength: number;
  keywords: string[];
  summary: string;
}

/**
 * Normalizes a FreeLLMAPI base URL so both `http://localhost:3001` and
 * `http://localhost:3001/v1` resolve cleanly to `.../v1`.
 */
export function normalizeOpenAiBaseUrl(rawUrl: string): string {
  const cleaned = rawUrl.trim().replace(/\/+$/, '');
  if (!cleaned) return 'http://127.0.0.1:3001/v1';
  if (cleaned.endsWith('/chat/completions')) {
    return cleaned.slice(0, -'/chat/completions'.length);
  }
  return cleaned.endsWith('/v1') ? cleaned : `${cleaned}/v1`;
}

/**
 * Extracts and validates the JSON payload returned by FreeLLMAPI / OpenAI-compatible
 * models (handles optional markdown code fences).
 */
export function parseNarrativeJsonContent(
  rawContent: string,
  fallbackTicker: string
): ParsedNarrativeVerdict {
  let cleaned = (rawContent || '').trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  } else {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      cleaned = cleaned.slice(firstBrace, lastBrace + 1);
    }
  }

  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(cleaned || '{}') as Record<string, unknown>;
  } catch {
    parsed = {};
  }

  const rawStrength = Number(parsed.narrativeStrength ?? 20);
  const strength = Number.isFinite(rawStrength)
    ? Math.min(45, Math.max(0, Math.round(rawStrength)))
    : 20;

  const shill = Boolean(parsed.shillPatternDetected ?? parsed.shill ?? false);
  const externalCatalyst = Boolean(parsed.externalCatalyst ?? false);
  const keywords = Array.isArray(parsed.keywords)
    ? parsed.keywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 6)
    : [fallbackTicker];

  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim()
      : 'Évaluation narrative terminée.';

  return {
    externalCatalyst,
    shillPatternDetected: shill,
    narrativeStrength: strength,
    keywords: keywords.length > 0 ? keywords : [fallbackTicker],
    summary,
  };
}

export interface FreeLlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export type FreeLlmAvailabilityState = 'unconfigured' | 'online' | 'backoff' | 'offline';

export interface FreeLlmBackoffStatus {
  state: FreeLlmAvailabilityState;
  configured: boolean;
  reachable: boolean;
  consecutiveFailures: number;
  backoffUntil: number | null;
  nextRetryInSeconds: number;
  lastError: string | null;
  lastStatusCode: number | null;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
}

export const FREE_LLM_BACKOFF_SCHEDULE_MS = [
  2 * 60_000,
  6 * 60_000,
  15 * 60_000,
  45 * 60_000,
];

export function parseRetryAfterMs(headerValue: string | null | undefined, nowMs = Date.now()): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;
  const numericSec = Number(trimmed);
  if (Number.isFinite(numericSec) && numericSec > 0) {
    return Math.min(45 * 60_000, Math.max(5_000, Math.round(numericSec * 1000)));
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs) && dateMs > nowMs) {
    return Math.min(45 * 60_000, Math.max(5_000, dateMs - nowMs));
  }
  return null;
}

/**
 * Tracks FreeLLMAPI failures (HTTP 429, 5xx, timeouts, network errors) and enforces
 * progressive backoff (2m -> 6m -> 15m -> 45m) while honoring Retry-After and resetting on success.
 */
export class FreeLlmBackoffTracker {
  private consecutiveFailures = 0;
  private backoffUntil: number | null = null;
  private reachable = false;
  private lastError: string | null = null;
  private lastStatusCode: number | null = null;
  private lastAttemptAt: string | null = null;
  private lastSuccessAt: string | null = null;

  canAttempt(nowMs = Date.now()): boolean {
    if (this.backoffUntil !== null && nowMs < this.backoffUntil) {
      return false;
    }
    return true;
  }

  recordSuccess(nowMs = Date.now()): void {
    this.consecutiveFailures = 0;
    this.backoffUntil = null;
    this.reachable = true;
    this.lastError = null;
    this.lastStatusCode = 200;
    const iso = new Date(nowMs).toISOString();
    this.lastAttemptAt = iso;
    this.lastSuccessAt = iso;
  }

  recordFailure(
    error: string,
    statusCode: number | null = null,
    nowMs = Date.now(),
    retryAfterMs: number | null = null
  ): number {
    this.consecutiveFailures += 1;
    const idx = Math.min(this.consecutiveFailures - 1, FREE_LLM_BACKOFF_SCHEDULE_MS.length - 1);
    const delayMs =
      retryAfterMs && Number.isFinite(retryAfterMs) && retryAfterMs > 0
        ? Math.min(45 * 60_000, Math.max(5_000, retryAfterMs))
        : FREE_LLM_BACKOFF_SCHEDULE_MS[idx];
    this.backoffUntil = nowMs + delayMs;
    this.reachable = false;
    this.lastError = error || 'FreeLLMAPI error';
    this.lastStatusCode = statusCode;
    this.lastAttemptAt = new Date(nowMs).toISOString();
    return delayMs;
  }

  reset(): void {
    this.consecutiveFailures = 0;
    this.backoffUntil = null;
    this.reachable = false;
    this.lastError = null;
    this.lastStatusCode = null;
    this.lastAttemptAt = null;
    this.lastSuccessAt = null;
  }

  getStatus(configured: boolean, nowMs = Date.now()): FreeLlmBackoffStatus {
    const inBackoff = this.backoffUntil !== null && nowMs < this.backoffUntil;
    const state: FreeLlmAvailabilityState = inBackoff
      ? 'backoff'
      : this.reachable
        ? 'online'
        : !configured && this.consecutiveFailures === 0
          ? 'unconfigured'
          : 'offline';

    const nextRetryInSeconds = inBackoff && this.backoffUntil
      ? Math.max(1, Math.ceil((this.backoffUntil - nowMs) / 1000))
      : 0;

    return {
      state,
      configured,
      reachable: this.reachable,
      consecutiveFailures: this.consecutiveFailures,
      backoffUntil: inBackoff ? this.backoffUntil : null,
      nextRetryInSeconds,
      lastError: this.lastError,
      lastStatusCode: this.lastStatusCode,
      lastAttemptAt: this.lastAttemptAt,
      lastSuccessAt: this.lastSuccessAt,
    };
  }
}

export async function pingFreeLlmApi(
  cfg: FreeLlmConfig
): Promise<{ reachable: boolean; latencyMs: number; models: string[]; statusCode?: number; error?: string }> {
  const baseUrl = normalizeOpenAiBaseUrl(cfg.baseUrl);
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1800);
  try {
    const headers: Record<string, string> = {};
    if (cfg.apiKey) {
      headers.Authorization = `Bearer ${cfg.apiKey}`;
    }
    const r = await fetch(`${baseUrl}/models`, {
      headers,
      signal: controller.signal,
    });
    const latencyMs = Date.now() - started;
    if (!r.ok) {
      return {
        reachable: false,
        latencyMs,
        models: [],
        statusCode: r.status,
        error: `HTTP ${r.status} sur ${baseUrl}/models`,
      };
    }
    const data = (await r.json()) as { data?: Array<{ id?: string }> };
    const models = (data.data || [])
      .map((m) => String(m?.id || ''))
      .filter(Boolean);
    return {
      reachable: true,
      latencyMs,
      models,
      statusCode: r.status,
    };
  } catch (err) {
    return {
      reachable: false,
      latencyMs: Date.now() - started,
      models: [],
      error: err instanceof Error ? err.message : 'FreeLLMAPI injoignable',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function requestFreeLlmChat(
  cfg: FreeLlmConfig,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: { temperature?: number; timeoutMs?: number; tracker?: FreeLlmBackoffTracker } = {}
): Promise<
  | { ok: true; content: string; modelUsed: string }
  | { ok: false; statusCode: number | null; error: string }
> {
  const tracker = options.tracker;
  if (tracker && !tracker.canAttempt()) {
    const st = tracker.getStatus(Boolean(cfg.apiKey));
    return {
      ok: false,
      statusCode: st.lastStatusCode,
      error: st.lastError || `Backoff actif (${st.nextRetryInSeconds}s restants)`,
    };
  }

  const baseUrl = normalizeOpenAiBaseUrl(cfg.baseUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 9000);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (cfg.apiKey) {
      headers.Authorization = `Bearer ${cfg.apiKey}`;
    }

    const r = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: cfg.model || 'auto',
        temperature: options.temperature ?? 0.2,
        messages,
      }),
    });

    if (!r.ok) {
      const retryAfterMs = parseRetryAfterMs(r.headers?.get?.('retry-after'));
      const errMsg = r.status === 429 ? 'Rate limit HTTP 429 (FreeLLMAPI)' : `HTTP ${r.status} sur /chat/completions`;
      tracker?.recordFailure(errMsg, r.status, Date.now(), retryAfterMs);
      return { ok: false, statusCode: r.status, error: errMsg };
    }

    const data = (await r.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content || '';
    if (!content.trim()) {
      const errMsg = 'Réponse FreeLLMAPI vide';
      tracker?.recordFailure(errMsg, 200);
      return { ok: false, statusCode: 200, error: errMsg };
    }

    tracker?.recordSuccess();
    return {
      ok: true,
      content,
      modelUsed: data.model || cfg.model || 'auto',
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Erreur réseau FreeLLMAPI';
    tracker?.recordFailure(errMsg, null);
    return { ok: false, statusCode: null, error: errMsg };
  } finally {
    clearTimeout(timer);
  }
}

export async function queryFreeLlmNarrativeJudge(
  cfg: FreeLlmConfig,
  systemPrompt: string,
  userPrompt: string,
  fallbackTicker: string,
  tracker?: FreeLlmBackoffTracker
): Promise<{ verdict: ParsedNarrativeVerdict; modelUsed: string } | null> {
  const res = await requestFreeLlmChat(
    cfg,
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    { temperature: 0.2, timeoutMs: 9000, tracker }
  );

  if (!res.ok) return null;
  return {
    verdict: parseNarrativeJsonContent(res.content, fallbackTicker),
    modelUsed: res.modelUsed,
  };
}
