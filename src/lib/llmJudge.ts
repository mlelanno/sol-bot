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

export async function pingFreeLlmApi(
  cfg: FreeLlmConfig
): Promise<{ reachable: boolean; latencyMs: number; models: string[]; error?: string }> {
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

export async function queryFreeLlmNarrativeJudge(
  cfg: FreeLlmConfig,
  systemPrompt: string,
  userPrompt: string,
  fallbackTicker: string
): Promise<{ verdict: ParsedNarrativeVerdict; modelUsed: string } | null> {
  const baseUrl = normalizeOpenAiBaseUrl(cfg.baseUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);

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
        temperature: 0.2,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });

    if (!r.ok) return null;

    const data = (await r.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content || '';
    if (!content.trim()) return null;

    return {
      verdict: parseNarrativeJsonContent(content, fallbackTicker),
      modelUsed: data.model || cfg.model || 'auto',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
