import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { timingSafeSecretEqual } from '../lib/security/apiAuth';

export type EnvGroup = 'solana' | 'ai' | 'security' | 'alerts';

export interface ManagedEnvFieldSpec {
  key: string;
  label: string;
  group: EnvGroup;
  secret: boolean;
  requiredForLive: boolean;
  defaultValue: string;
  placeholder: string;
  description: string;
}

export const MANAGED_ENV_FIELDS: ManagedEnvFieldSpec[] = [
  {
    key: 'HELIUS_RPC_URL',
    label: 'Helius RPC URL',
    group: 'solana',
    secret: true,
    requiredForLive: true,
    defaultValue: '',
    placeholder: 'https://mainnet.helius-rpc.com/?api-key=...',
    description: 'Endpoint Solana RPC principal pour décoder les Bonding Curves et suivre les fills en 2s.',
  },
  {
    key: 'HELIUS_API_KEY',
    label: 'Helius API Key',
    group: 'solana',
    secret: true,
    requiredForLive: false,
    defaultValue: '',
    placeholder: 'helius-api-key',
    description: 'Clé Helius utilisée pour l’analyse on-chain avancée (X-Ray / common funder).',
  },
  {
    key: 'PUMPPORTAL_API_KEY',
    label: 'PumpPortal API Key',
    group: 'solana',
    secret: true,
    requiredForLive: true,
    defaultValue: '',
    placeholder: 'pumpportal-ws-key',
    description: 'Active le flux WebSocket temps réel accountTrade / tokenTrade sur Pump.fun.',
  },
  {
    key: 'SOL_PRICE_USD',
    label: 'Prix SOL de référence (USD)',
    group: 'solana',
    secret: false,
    requiredForLive: false,
    defaultValue: '185',
    placeholder: '185',
    description: 'Fallback initial avant rafraîchissement automatique du cours live SOL/USD.',
  },
  {
    key: 'FREELLMAPI_URL',
    label: 'FreeLLMAPI Base URL',
    group: 'ai',
    secret: false,
    requiredForLive: false,
    defaultValue: 'http://127.0.0.1:3001/v1',
    placeholder: 'http://127.0.0.1:3001/v1',
    description: 'URL OpenAI-compatible pour les bots IA (FreeLLMAPI local, proxy LAN ou hébergé).',
  },
  {
    key: 'FREELLMAPI_API_KEY',
    label: 'FreeLLMAPI API Key',
    group: 'ai',
    secret: true,
    requiredForLive: false,
    defaultValue: '',
    placeholder: 'flm_live_...',
    description: 'Clé Bearer transmise au serveur FreeLLMAPI.',
  },
  {
    key: 'FREELLMAPI_MODEL',
    label: 'Modèle FreeLLMAPI',
    group: 'ai',
    secret: false,
    requiredForLive: false,
    defaultValue: 'auto',
    placeholder: 'auto',
    description: 'Identifiant modèle envoyé à /chat/completions (ex: auto, claude-sonnet, gpt-4o).',
  },
  {
    key: 'GEMINI_API_KEY',
    label: 'Google Gemini API Key',
    group: 'ai',
    secret: true,
    requiredForLive: false,
    defaultValue: '',
    placeholder: 'AIzaSy...',
    description: 'Secours cloud pour le Juge Narratif IA et les analyses multi-modèles.',
  },
  {
    key: 'OLLAMA_URL',
    label: 'Ollama Local / LAN URL',
    group: 'ai',
    secret: false,
    requiredForLive: false,
    defaultValue: 'http://127.0.0.1:11434/api/generate',
    placeholder: 'http://127.0.0.1:11434/api/generate',
    description: 'Endpoint Ollama local ou LAN utilisé comme moteur de secours sans quota.',
  },
  {
    key: 'OLLAMA_MODEL',
    label: 'Modèle Ollama',
    group: 'ai',
    secret: false,
    requiredForLive: false,
    defaultValue: 'llama3.1:8b',
    placeholder: 'llama3.1:8b',
    description: 'Tag du modèle Ollama installé localement.',
  },
  {
    key: 'OPENROUTER_API_KEY',
    label: 'OpenRouter API Key',
    group: 'ai',
    secret: true,
    requiredForLive: false,
    defaultValue: '',
    placeholder: 'sk-or-v1-...',
    description: 'Fournisseur IA alternatif compatible OpenRouter.',
  },
  {
    key: 'OPENROUTER_MODEL',
    label: 'Modèle OpenRouter',
    group: 'ai',
    secret: false,
    requiredForLive: false,
    defaultValue: 'openai/gpt-4o-mini',
    placeholder: 'openai/gpt-4o-mini',
    description: 'Modèle OpenRouter sélectionné par défaut.',
  },
  {
    key: 'XAI_API_KEY',
    label: 'xAI (Grok) API Key',
    group: 'ai',
    secret: true,
    requiredForLive: false,
    defaultValue: '',
    placeholder: 'xai-...',
    description: 'Optionnel : active le fallback xAI Grok sur le Juge Narratif.',
  },
  {
    key: 'DASHBOARD_API_KEY',
    label: 'Dashboard API Key',
    group: 'security',
    secret: true,
    requiredForLive: false,
    defaultValue: '',
    placeholder: 'td_live_...',
    description: 'Protège toutes les routes /api/* via x-api-key (fortement recommandé sur VPS).',
  },
  {
    key: 'HELIUS_WEBHOOK_SECRET',
    label: 'Helius Webhook Secret',
    group: 'security',
    secret: true,
    requiredForLive: false,
    defaultValue: '',
    placeholder: 'whsec_...',
    description: 'Secret vérifié sur POST /webhook pour authentifier les alertes Helius.',
  },
  {
    key: 'CLOUDFLARE_TUNNEL_URL',
    label: 'Cloudflare / Public Webhook URL',
    group: 'security',
    secret: false,
    requiredForLive: false,
    defaultValue: '',
    placeholder: 'https://trench.example.com',
    description: 'URL publique facultative pour exposer le webhook Helius.',
  },
  {
    key: 'TELEGRAM_BOT_TOKEN',
    label: 'Telegram Bot Token',
    group: 'alerts',
    secret: true,
    requiredForLive: false,
    defaultValue: '',
    placeholder: '123456789:AA...',
    description: 'Token Bot Telegram optionnel pour recevoir les alertes de session.',
  },
  {
    key: 'TELEGRAM_CHANNEL_ID',
    label: 'Telegram Channel / Chat ID',
    group: 'alerts',
    secret: false,
    requiredForLive: false,
    defaultValue: '',
    placeholder: '-1001234567890',
    description: 'Identifiant du canal ou chat cible pour les notifications.',
  },
  {
    key: 'TG_API_ID',
    label: 'Telegram User API ID',
    group: 'alerts',
    secret: false,
    requiredForLive: false,
    defaultValue: '',
    placeholder: '12345678',
    description: 'Optionnel : identifiant app Telegram pour l’écoute de canaux.',
  },
  {
    key: 'TG_API_HASH',
    label: 'Telegram User API Hash',
    group: 'alerts',
    secret: true,
    requiredForLive: false,
    defaultValue: '',
    placeholder: 'abcdef0123456789...',
    description: 'Optionnel : hash secret associé à TG_API_ID.',
  },
  {
    key: 'TG_CHANNELS',
    label: 'Canaux Telegram surveillés',
    group: 'alerts',
    secret: false,
    requiredForLive: false,
    defaultValue: '',
    placeholder: '@alpha_calls,@sol_trenches',
    description: 'Liste séparée par des virgules des canaux surveillés.',
  },
];

const FIELD_BY_KEY = new Map(MANAGED_ENV_FIELDS.map((f) => [f.key, f]));

export function sanitizeEnvValue(raw: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  return String(raw)
    .replace(/[\r\n\0]+/g, ' ')
    .trim();
}

export function maskSecret(raw: string | undefined): string {
  const val = (raw || '').trim();
  if (!val) return '';
  if (val.length <= 8) return '••••';
  return `${val.slice(0, 4)}••••${val.slice(-4)}`;
}

export function formatEnvLine(key: string, value: string): string {
  const cleanVal = sanitizeEnvValue(value);
  if (!cleanVal) return `${key}=`;
  const needsQuotes = /[\s#"'`$\\]/.test(cleanVal);
  if (!needsQuotes) return `${key}=${cleanVal}`;
  const escaped = cleanVal.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `${key}="${escaped}"`;
}

export function parseEnvContent(content: string): Map<string, string> {
  const result = new Map<string, string>();
  const lines = content.split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    if (!/^[A-Z0-9_]+$/.test(key)) continue;
    let val = trimmed.slice(eqIndex + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
    result.set(key, sanitizeEnvValue(val));
  }
  return result;
}

export function serializeEnvWithUpdates(
  existingContent: string,
  updates: Record<string, string>
): string {
  const cleanUpdates = new Map<string, string>();
  for (const [key, val] of Object.entries(updates)) {
    if (!FIELD_BY_KEY.has(key)) continue;
    cleanUpdates.set(key, sanitizeEnvValue(val));
  }

  const lines = existingContent ? existingContent.split(/\r?\n/) : [];
  const handledKeys = new Set<string>();
  const outLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    const eqIndex = trimmed.indexOf('=');
    if (trimmed && !trimmed.startsWith('#') && eqIndex > 0) {
      const key = trimmed.slice(0, eqIndex).trim();
      if (cleanUpdates.has(key)) {
        outLines.push(formatEnvLine(key, cleanUpdates.get(key) || ''));
        handledKeys.add(key);
        continue;
      }
    }
    outLines.push(line);
  }

  const missingKeys = Array.from(cleanUpdates.keys()).filter((k) => !handledKeys.has(k));
  if (missingKeys.length > 0) {
    if (outLines.length > 0 && outLines[outLines.length - 1] !== '') {
      outLines.push('');
    }
    for (const key of missingKeys) {
      outLines.push(formatEnvLine(key, cleanUpdates.get(key) || ''));
    }
  }

  return `${outLines.join('\n').replace(/\n+$/, '')}\n`;
}

export function resolveSafeEnvPath(baseDir: string): string {
  const root = path.resolve(baseDir);
  const envPath = path.resolve(root, '.env');
  if (path.dirname(envPath) !== root || path.basename(envPath) !== '.env') {
    throw new Error('Chemin .env invalide hors du répertoire racine.');
  }
  return envPath;
}

export function readEnvFileMap(baseDir: string): { exists: boolean; values: Map<string, string> } {
  const envPath = resolveSafeEnvPath(baseDir);
  if (!fs.existsSync(envPath)) {
    return { exists: false, values: new Map() };
  }
  const raw = fs.readFileSync(envPath, 'utf8');
  return { exists: true, values: parseEnvContent(raw) };
}

export function writeEnvFileAtomically(
  baseDir: string,
  updates: Record<string, string>,
  exampleBaseDir?: string
): { envPath: string; updatedKeys: string[] } {
  const envPath = resolveSafeEnvPath(baseDir);
  fs.mkdirSync(path.dirname(envPath), { recursive: true });
  const exampleCandidate = path.resolve(exampleBaseDir || baseDir, '.env.example');
  const fallbackExample = path.resolve(baseDir, '.env.example');
  const examplePath = fs.existsSync(exampleCandidate) ? exampleCandidate : fallbackExample;
  const baseContent = fs.existsSync(envPath)
    ? fs.readFileSync(envPath, 'utf8')
    : fs.existsSync(examplePath)
      ? fs.readFileSync(examplePath, 'utf8')
      : '';

  const serialized = serializeEnvWithUpdates(baseContent, updates);
  const tmpPath = `${envPath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, envPath);
  try {
    fs.chmodSync(envPath, 0o600);
  } catch {
    // chmod may be a no-op on Windows NTFS
  }

  const updatedKeys = Object.keys(updates).filter((k) => FIELD_BY_KEY.has(k));
  return { envPath, updatedKeys };
}

export function isLoopbackIp(rawIp: string | undefined): boolean {
  const ip = (rawIp || '').trim().toLowerCase();
  if (!ip) return false;
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1' || ip === 'localhost';
}

export function isSetupWriteAuthorized(params: {
  configuredDashboardKey?: string;
  providedApiKey?: string;
  remoteIp?: string;
  bootstrapTokenExpected?: string;
  bootstrapTokenProvided?: string;
}): { allowed: boolean; reason?: string } {
  const expected = (params.configuredDashboardKey || '').trim();
  if (expected) {
    const provided = (params.providedApiKey || '').trim();
    if (provided && timingSafeSecretEqual(provided, expected)) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: 'Authentification requise : renseignez x-api-key (DASHBOARD_API_KEY) pour modifier la configuration.',
    };
  }

  if (isLoopbackIp(params.remoteIp)) {
    return { allowed: true };
  }

  const expBootstrap = (params.bootstrapTokenExpected || '').trim();
  const provBootstrap = (params.bootstrapTokenProvided || '').trim();
  if (expBootstrap && provBootstrap && timingSafeSecretEqual(provBootstrap, expBootstrap)) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason:
      'Configuration initiale restreinte à localhost (127.0.0.1) ou via le jeton setup affiché dans la console serveur.',
  };
}

export function validateProviderProbeUrl(
  rawUrl: string,
  options: { allowLocalNetwork: boolean; allowWs?: boolean }
): { ok: true; url: URL } | { ok: false; error: string } {
  const cleaned = sanitizeEnvValue(rawUrl);
  if (!cleaned) {
    return { ok: false, error: 'URL vide.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return { ok: false, error: 'URL invalide.' };
  }

  const allowedProtocols = options.allowWs
    ? new Set(['http:', 'https:', 'ws:', 'wss:'])
    : new Set(['http:', 'https:']);

  if (!allowedProtocols.has(parsed.protocol)) {
    return { ok: false, error: `Protocole non autorisé (${parsed.protocol}).` };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === '169.254.169.254' ||
    host.startsWith('169.254.') ||
    host === 'metadata.google.internal' ||
    host === 'metadata.goog' ||
    host === '0.0.0.0' ||
    host === '::'
  ) {
    return { ok: false, error: 'Hôte réseau interne/métadonnées interdit.' };
  }

  const isLocalHost =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.startsWith('192.168.') ||
    host.startsWith('10.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host.endsWith('.local');

  if (isLocalHost && !options.allowLocalNetwork) {
    return { ok: false, error: 'Seules les URL publiques HTTPS sont autorisées pour ce fournisseur.' };
  }

  return { ok: true, url: parsed };
}

export interface SetupFieldStatus {
  key: string;
  label: string;
  group: EnvGroup;
  secret: boolean;
  requiredForLive: boolean;
  configured: boolean;
  maskedPreview: string;
  value: string;
  placeholder: string;
  description: string;
}

export interface SetupStatusResponse {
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

export function buildMaskedSetupStatus(params: {
  env: Record<string, string | undefined>;
  envFileExists: boolean;
  envFileValues?: Map<string, string>;
  remoteIp?: string;
  providedApiKey?: string;
  bootstrapTokenExpected?: string;
  bootstrapTokenProvided?: string;
}): SetupStatusResponse {
  const fields: SetupFieldStatus[] = MANAGED_ENV_FIELDS.map((spec) => {
    const raw =
      sanitizeEnvValue(params.envFileValues?.get(spec.key)) ||
      sanitizeEnvValue(params.env[spec.key]);
    const configured = Boolean(raw);
    return {
      key: spec.key,
      label: spec.label,
      group: spec.group,
      secret: spec.secret,
      requiredForLive: spec.requiredForLive,
      configured,
      maskedPreview: spec.secret ? maskSecret(raw) : raw,
      value: spec.secret ? '' : raw || spec.defaultValue,
      placeholder: spec.placeholder,
      description: spec.description,
    };
  });

  const byKey = new Map(fields.map((f) => [f.key, f]));
  const solanaReady = Boolean(byKey.get('HELIUS_RPC_URL')?.configured || byKey.get('PUMPPORTAL_API_KEY')?.configured);
  const aiReady = Boolean(
    byKey.get('FREELLMAPI_API_KEY')?.configured ||
      byKey.get('GEMINI_API_KEY')?.configured ||
      byKey.get('OPENROUTER_API_KEY')?.configured ||
      byKey.get('XAI_API_KEY')?.configured ||
      byKey.get('OLLAMA_URL')?.configured
  );
  const securityHardened = Boolean(byKey.get('DASHBOARD_API_KEY')?.configured);
  const alertsReady = Boolean(
    byKey.get('TELEGRAM_BOT_TOKEN')?.configured && byKey.get('TELEGRAM_CHANNEL_ID')?.configured
  );

  const authCheck = isSetupWriteAuthorized({
    configuredDashboardKey: params.env.DASHBOARD_API_KEY,
    providedApiKey: params.providedApiKey,
    remoteIp: params.remoteIp,
    bootstrapTokenExpected: params.bootstrapTokenExpected,
    bootstrapTokenProvided: params.bootstrapTokenProvided,
  });

  return {
    envFileExists: params.envFileExists,
    configured: solanaReady || securityHardened,
    requiresApiKey: securityHardened,
    isLoopbackClient: isLoopbackIp(params.remoteIp),
    canWrite: authCheck.allowed,
    fields,
    summary: {
      solanaReady,
      aiReady,
      securityHardened,
      alertsReady,
      configuredCount: fields.filter((f) => f.configured).length,
      totalCount: fields.length,
    },
  };
}

export function generateDashboardApiKey(): string {
  return `td_live_${crypto.randomBytes(24).toString('hex')}`;
}
