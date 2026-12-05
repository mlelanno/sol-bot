import { Router, type Request, type Response } from 'express';
import { normalizeOpenAiBaseUrl, pingFreeLlmApi } from '../lib/ai/llmJudge';
import {
  MANAGED_ENV_FIELDS,
  buildMaskedSetupStatus,
  generateDashboardApiKey,
  isSetupWriteAuthorized,
  readEnvFileMap,
  sanitizeEnvValue,
  validateProviderProbeUrl,
  writeEnvFileAtomically,
} from './setupHelpers';

export interface SetupRouterOptions {
  baseDir: string;
  exampleBaseDir?: string;
  bootstrapSetupToken: string;
  onEnvUpdated?: (updatedKeys: string[]) => void;
}

const KNOWN_FIELD_MAP = new Map(MANAGED_ENV_FIELDS.map((f) => [f.key, f]));

export function createSetupRouter(options: SetupRouterOptions): Router {
  const router = Router();

  function getAuthInputs(req: Request) {
    const providedApiKey = String(req.header('x-api-key') || '');
    const bootstrapTokenProvided = String(req.header('x-setup-token') || '');
    const remoteIp = req.ip || req.socket?.remoteAddress || '';
    return { providedApiKey, bootstrapTokenProvided, remoteIp };
  }

  router.get('/status', (req: Request, res: Response) => {
    const envDisk = readEnvFileMap(options.baseDir);
    const { providedApiKey, bootstrapTokenProvided, remoteIp } = getAuthInputs(req);

    res.json(
      buildMaskedSetupStatus({
        env: process.env,
        envFileExists: envDisk.exists,
        envFileValues: envDisk.values,
        remoteIp,
        providedApiKey,
        bootstrapTokenExpected: options.bootstrapSetupToken,
        bootstrapTokenProvided,
      })
    );
  });

  router.post('/generate-key', (req: Request, res: Response) => {
    const { providedApiKey, bootstrapTokenProvided, remoteIp } = getAuthInputs(req);
    const auth = isSetupWriteAuthorized({
      configuredDashboardKey: process.env.DASHBOARD_API_KEY,
      providedApiKey,
      remoteIp,
      bootstrapTokenExpected: options.bootstrapSetupToken,
      bootstrapTokenProvided,
    });
    if (!auth.allowed) {
      res.status(403).json({ error: auth.reason });
      return;
    }

    const kind = String(req.body?.kind || 'dashboard');
    const prefix = kind === 'webhook' ? 'whsec_' : 'td_live_';
    const raw = generateDashboardApiKey().replace(/^td_live_/, prefix);
    res.json({ key: raw });
  });

  router.post('/save', (req: Request, res: Response) => {
    const { providedApiKey, bootstrapTokenProvided, remoteIp } = getAuthInputs(req);
    const auth = isSetupWriteAuthorized({
      configuredDashboardKey: process.env.DASHBOARD_API_KEY,
      providedApiKey,
      remoteIp,
      bootstrapTokenExpected: options.bootstrapSetupToken,
      bootstrapTokenProvided,
    });
    if (!auth.allowed) {
      res.status(403).json({ error: auth.reason });
      return;
    }

    const bodyValues =
      req.body?.values && typeof req.body.values === 'object'
        ? (req.body.values as Record<string, unknown>)
        : {};
    const clearKeys = new Set(
      Array.isArray(req.body?.clearKeys)
        ? req.body.clearKeys.map((k: unknown) => String(k))
        : []
    );

    const updates: Record<string, string> = {};
    for (const [key, spec] of KNOWN_FIELD_MAP.entries()) {
      if (clearKeys.has(key)) {
        updates[key] = '';
        continue;
      }
      if (!(key in bodyValues)) continue;
      const cleaned = sanitizeEnvValue(bodyValues[key]);
      if (spec.secret && !cleaned) {
        // Leave existing secret intact unless explicitly listed in clearKeys
        continue;
      }
      updates[key] = cleaned;
    }

    if (updates.FREELLMAPI_URL) {
      const check = validateProviderProbeUrl(updates.FREELLMAPI_URL, { allowLocalNetwork: true });
      if (!check.ok) {
        res.status(400).json({ error: `FREELLMAPI_URL invalide : ${check.error}` });
        return;
      }
    }
    if (updates.OLLAMA_URL) {
      const check = validateProviderProbeUrl(updates.OLLAMA_URL, { allowLocalNetwork: true });
      if (!check.ok) {
        res.status(400).json({ error: `OLLAMA_URL invalide : ${check.error}` });
        return;
      }
    }
    if (updates.HELIUS_RPC_URL) {
      const check = validateProviderProbeUrl(updates.HELIUS_RPC_URL, { allowLocalNetwork: false });
      if (!check.ok) {
        res.status(400).json({ error: `HELIUS_RPC_URL invalide : ${check.error}` });
        return;
      }
    }
    if (updates.CLOUDFLARE_TUNNEL_URL) {
      const check = validateProviderProbeUrl(updates.CLOUDFLARE_TUNNEL_URL, { allowLocalNetwork: false });
      if (!check.ok) {
        res.status(400).json({ error: `CLOUDFLARE_TUNNEL_URL invalide : ${check.error}` });
        return;
      }
    }

    try {
      const { updatedKeys } = writeEnvFileAtomically(options.baseDir, updates, options.exampleBaseDir);
      for (const key of updatedKeys) {
        if (updates[key] === '') {
          delete process.env[key];
        } else {
          process.env[key] = updates[key];
        }
      }
      options.onEnvUpdated?.(updatedKeys);

      const envDisk = readEnvFileMap(options.baseDir);
      res.json({
        ok: true,
        updatedKeys,
        status: buildMaskedSetupStatus({
          env: process.env,
          envFileExists: envDisk.exists,
          envFileValues: envDisk.values,
          remoteIp,
          providedApiKey: updates.DASHBOARD_API_KEY || providedApiKey,
          bootstrapTokenExpected: options.bootstrapSetupToken,
          bootstrapTokenProvided,
        }),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Erreur lors de la sauvegarde .env',
      });
    }
  });

  router.post('/test', async (req: Request, res: Response) => {
    const provider = String(req.body?.provider || '').toLowerCase();
    const values =
      req.body?.values && typeof req.body.values === 'object'
        ? (req.body.values as Record<string, unknown>)
        : {};

    const resolveSecretOrEnv = (key: string) => {
      const candidate = sanitizeEnvValue(values[key]);
      return candidate || sanitizeEnvValue(process.env[key]);
    };

    const started = Date.now();
    try {
      if (provider === 'freellm') {
        const rawUrl = resolveSecretOrEnv('FREELLMAPI_URL') || 'http://127.0.0.1:3001/v1';
        const urlCheck = validateProviderProbeUrl(rawUrl, { allowLocalNetwork: true });
        if (!urlCheck.ok) {
          res.json({ ok: false, latencyMs: 0, error: urlCheck.error });
          return;
        }
        const probe = await pingFreeLlmApi({
          baseUrl: normalizeOpenAiBaseUrl(urlCheck.url.toString()),
          apiKey: resolveSecretOrEnv('FREELLMAPI_API_KEY'),
          model: resolveSecretOrEnv('FREELLMAPI_MODEL') || 'auto',
        });
        res.json({
          ok: probe.reachable,
          latencyMs: probe.latencyMs,
          detail: probe.reachable
            ? `${probe.models.length} modèle(s) détecté(s) sur ${normalizeOpenAiBaseUrl(urlCheck.url.toString())}`
            : probe.error || 'FreeLLMAPI injoignable',
          models: probe.models.slice(0, 8),
        });
        return;
      }

      if (provider === 'ollama') {
        const rawUrl = resolveSecretOrEnv('OLLAMA_URL') || 'http://127.0.0.1:11434/api/generate';
        const urlCheck = validateProviderProbeUrl(rawUrl, { allowLocalNetwork: true });
        if (!urlCheck.ok) {
          res.json({ ok: false, latencyMs: 0, error: urlCheck.error });
          return;
        }
        const tagsUrl = new URL('/api/tags', urlCheck.url.origin).toString();
        const r = await fetch(tagsUrl, { signal: AbortSignal.timeout(2500) });
        const latencyMs = Date.now() - started;
        if (!r.ok) {
          res.json({ ok: false, latencyMs, error: `HTTP ${r.status} sur /api/tags` });
          return;
        }
        const data = (await r.json()) as { models?: Array<{ name?: string }> };
        const models = (data.models || []).map((m) => String(m?.name || '')).filter(Boolean);
        res.json({
          ok: true,
          latencyMs,
          detail: `${models.length} modèle(s) Ollama prêts (${models.slice(0, 3).join(', ') || 'aucun'})`,
          models,
        });
        return;
      }

      if (provider === 'helius') {
        const rawRpc = resolveSecretOrEnv('HELIUS_RPC_URL');
        const apiKey = resolveSecretOrEnv('HELIUS_API_KEY');
        const effectiveRpc =
          rawRpc || (apiKey ? `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(apiKey)}` : '');
        if (!effectiveRpc) {
          res.json({ ok: false, latencyMs: 0, error: 'Renseignez HELIUS_RPC_URL ou HELIUS_API_KEY.' });
          return;
        }
        const urlCheck = validateProviderProbeUrl(effectiveRpc, { allowLocalNetwork: false });
        if (!urlCheck.ok) {
          res.json({ ok: false, latencyMs: 0, error: urlCheck.error });
          return;
        }
        const r = await fetch(urlCheck.url.toString(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(4000),
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getSlot' }),
        });
        const latencyMs = Date.now() - started;
        if (!r.ok) {
          res.json({ ok: false, latencyMs, error: `RPC HTTP ${r.status}` });
          return;
        }
        const data = (await r.json()) as { result?: number; error?: { message?: string } };
        if (typeof data.result !== 'number') {
          res.json({ ok: false, latencyMs, error: data.error?.message || 'Réponse JSON-RPC invalide' });
          return;
        }
        res.json({
          ok: true,
          latencyMs,
          detail: `Mainnet RPC actif · Slot #${data.result.toLocaleString('en-US')}`,
        });
        return;
      }

      if (provider === 'gemini') {
        const key = resolveSecretOrEnv('GEMINI_API_KEY');
        if (!key) {
          res.json({ ok: false, latencyMs: 0, error: 'GEMINI_API_KEY manquante.' });
          return;
        }
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models?pageSize=5&key=${encodeURIComponent(key)}`,
          { signal: AbortSignal.timeout(4000) }
        );
        const latencyMs = Date.now() - started;
        res.json({
          ok: r.ok,
          latencyMs,
          detail: r.ok ? 'Clé Gemini validée (v1beta/models OK)' : `Gemini HTTP ${r.status}`,
        });
        return;
      }

      if (provider === 'openrouter') {
        const key = resolveSecretOrEnv('OPENROUTER_API_KEY');
        if (!key) {
          res.json({ ok: false, latencyMs: 0, error: 'OPENROUTER_API_KEY manquante.' });
          return;
        }
        const r = await fetch('https://openrouter.ai/api/v1/auth/key', {
          headers: { Authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(4000),
        });
        const latencyMs = Date.now() - started;
        res.json({
          ok: r.ok,
          latencyMs,
          detail: r.ok ? 'Clé OpenRouter vérifiée' : `OpenRouter HTTP ${r.status}`,
        });
        return;
      }

      if (provider === 'telegram') {
        const token = resolveSecretOrEnv('TELEGRAM_BOT_TOKEN');
        if (!token) {
          res.json({ ok: false, latencyMs: 0, error: 'TELEGRAM_BOT_TOKEN manquant.' });
          return;
        }
        const r = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/getMe`, {
          signal: AbortSignal.timeout(4000),
        });
        const latencyMs = Date.now() - started;
        const data = (await r.json()) as { ok?: boolean; result?: { username?: string }; description?: string };
        res.json({
          ok: Boolean(r.ok && data.ok),
          latencyMs,
          detail:
            r.ok && data.ok
              ? `Bot connecté : @${data.result?.username || 'telegram_bot'}`
              : data.description || `Telegram HTTP ${r.status}`,
        });
        return;
      }

      res.status(400).json({ ok: false, latencyMs: 0, error: `Fournisseur inconnu: ${provider}` });
    } catch (err) {
      res.json({
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : 'Erreur réseau lors du test',
      });
    }
  });

  return router;
}
