#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const ENV_PATH = path.join(ROOT_DIR, '.env');
const EXAMPLE_PATH = path.join(ROOT_DIR, '.env.example');

function sanitize(v) {
  return String(v || '').replace(/[\r\n\0]/g, ' ').trim();
}

function parseEnv(raw) {
  const map = new Map();
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq <= 0) continue;
    let val = t.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    map.set(t.slice(0, eq).trim(), val);
  }
  return map;
}

function formatLine(key, val) {
  const clean = sanitize(val);
  if (!clean) return `${key}=`;
  if (/[\s#"'`$\\]/.test(clean)) {
    return `${key}="${clean.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return `${key}=${clean}`;
}

function mask(v) {
  if (!v) return 'non défini';
  if (v.length <= 8) return '••••';
  return `${v.slice(0, 4)}••••${v.slice(-4)}`;
}

async function main() {
  const rl = readline.createInterface({ input, output });
  try {
    console.log('\n=== TrenchDesk CLI Setup Wizard ===');
    console.log('Configuration locale du fichier .env (laissez vide pour conserver la valeur actuelle).\n');

    const baseContent = fs.existsSync(ENV_PATH)
      ? fs.readFileSync(ENV_PATH, 'utf8')
      : fs.existsSync(EXAMPLE_PATH)
        ? fs.readFileSync(EXAMPLE_PATH, 'utf8')
        : '';

    const current = parseEnv(baseContent);

    const askField = async (key, label, { secret = false, defaultVal = '' } = {}) => {
      const existing = current.get(key) || defaultVal;
      const shown = secret ? mask(existing) : existing || 'vide';
      const ans = sanitize(await rl.question(`${label} [${shown}]: `));
      return ans || existing || '';
    };

    const next = {};
    next.HELIUS_RPC_URL = await askField('HELIUS_RPC_URL', '1. Helius RPC URL (Mainnet 2s)', { secret: true });
    next.HELIUS_API_KEY = await askField('HELIUS_API_KEY', '2. Helius API Key (optionnel)', { secret: true });
    next.PUMPPORTAL_API_KEY = await askField('PUMPPORTAL_API_KEY', '3. PumpPortal API Key (WS copy-trade)', { secret: true });
    next.FREELLMAPI_URL = await askField('FREELLMAPI_URL', '4. FreeLLMAPI URL', { defaultVal: 'http://127.0.0.1:3001/v1' });
    next.FREELLMAPI_API_KEY = await askField('FREELLMAPI_API_KEY', '5. FreeLLMAPI API Key', { secret: true });
    next.FREELLMAPI_MODEL = await askField('FREELLMAPI_MODEL', '6. FreeLLMAPI Model', { defaultVal: 'auto' });
    next.GEMINI_API_KEY = await askField('GEMINI_API_KEY', '7. Gemini API Key (secours optionnel)', { secret: true });

    let dashKey = current.get('DASHBOARD_API_KEY') || '';
    const genChoice = sanitize(
      await rl.question(
        `8. Générer/remplacer DASHBOARD_API_KEY ? (actuel: ${mask(dashKey)}) [o/N]: `
      )
    ).toLowerCase();
    if (genChoice === 'o' || genChoice === 'oui' || genChoice === 'y' || genChoice === 'yes') {
      dashKey = `td_live_${crypto.randomBytes(24).toString('hex')}`;
      console.log(`   -> Nouvelle DASHBOARD_API_KEY générée : ${dashKey}`);
    }
    next.DASHBOARD_API_KEY = dashKey;

    let webhookSecret = current.get('HELIUS_WEBHOOK_SECRET') || '';
    const whChoice = sanitize(
      await rl.question(
        `9. Générer/remplacer HELIUS_WEBHOOK_SECRET ? (actuel: ${mask(webhookSecret)}) [o/N]: `
      )
    ).toLowerCase();
    if (whChoice === 'o' || whChoice === 'oui' || whChoice === 'y' || whChoice === 'yes') {
      webhookSecret = `whsec_${crypto.randomBytes(24).toString('hex')}`;
      console.log(`   -> Nouveau HELIUS_WEBHOOK_SECRET généré : ${webhookSecret}`);
    }
    next.HELIUS_WEBHOOK_SECRET = webhookSecret;

    const lines = baseContent ? baseContent.split(/\r?\n/) : [];
    const seen = new Set();
    const out = [];
    for (const line of lines) {
      const t = line.trim();
      const eq = t.indexOf('=');
      if (t && !t.startsWith('#') && eq > 0) {
        const k = t.slice(0, eq).trim();
        if (k in next) {
          out.push(formatLine(k, next[k]));
          seen.add(k);
          continue;
        }
      }
      out.push(line);
    }
    for (const [k, v] of Object.entries(next)) {
      if (!seen.has(k)) out.push(formatLine(k, v));
    }

    fs.writeFileSync(ENV_PATH, `${out.join('\n').replace(/\n+$/, '')}\n`, { encoding: 'utf8', mode: 0o600 });
    try {
      fs.chmodSync(ENV_PATH, 0o600);
    } catch {}

    console.log('\n.env sauvegardé avec succès (chmod 600).');
    console.log('Démarrez TrenchDesk avec : npm run build && npm start');
    console.log('Assistant graphique également accessible sur : http://127.0.0.1:3000/?setup=1\n');
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error('Setup failed:', err);
  process.exit(1);
});
