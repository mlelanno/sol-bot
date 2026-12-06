import fs from 'node:fs';
import path from 'node:path';

/**
 * Veto PnL 10-min tracker (task veto-pumpfree-tracking, 05/12 2026).
 *
 * Contexte : l'assouplissement des seuils du veto PumpFree a été REJETÉ (historique
 * insuffisant < 50 points étiquetés + signal de risque inversé). Les seuils restent
 * intacts. Ce module instrumente le suivi qui permettra de REVALIDER l'assouplissement
 * plus tard : pour chaque token rejeté par un veto, on capture son prix au moment du
 * rejet puis son prix 10 minutes après, ce qui étiquette le résultat (le veto était-il
 * bon ou a-t-il raté un gagnant ?).
 *
 * Revalidation : uniquement après >= 50 points étiquetés, à trancher avec @Shadow.
 * Ne modifier AUCUN seuil en attendant.
 */

export type VetoCategory =
  | 'PRE_GATE'
  | 'LIVE_GUARD'
  | 'IA_VETO'
  | 'SIZING_REJECT'
  | 'BASELINE_SQUAD';

export type VetoOutcomeLabel = 'VETO_CORRECT' | 'VETO_MISS' | 'NEUTRAL' | 'UNAVAILABLE';

export interface VetoPnlTrackingPoint {
  id: string;
  /** Bot qui a enclenché le point de suivi (le premier à rejeter ce mint dans la fenêtre). */
  botId: string;
  mint: string;
  ticker: string;
  poolAddress?: string;
  vetoCategory: VetoCategory;
  /** Extrait du motif de rejet (borné à 400 caractères côté serveur). */
  reason: string;
  vetoTs: string;
  priceUsdAtVeto: number;
  mcUsdAtVeto: number;
  /** Prix 10 min après le veto (0 si indisponible au moment du prélèvement). */
  priceUsdAt10m: number;
  liquidityUsdAt10m: number;
  /** (prix10 - prixVeto) / prixVeto * 100 — 0 si indisposable. */
  pnl10mPct: number;
  outcomeLabel: VetoOutcomeLabel;
}

export interface VetoPnlRevalidationStatus {
  totalPoints: number;
  labeledCount: number;
  threshold: number;
  /** true dès que le seuil de 50 points étiquetés est atteint -> débloque la revalidation. */
  ready: boolean;
  vetoCorrectPct: number;
  vetoMissPct: number;
  neutralPct: number;
  avgPnl10mPct: number;
}

/** Seuil de points étiquetés avant revalidation de l'assouplissement des seuils. */
export const VETO_PNL_REVALIDATION_THRESHOLD = 50;

/** Bornes du label : <= -5% post-veto = veto probablement bon ; >= +5% = veto potentiel raté. */
const OUTCOME_BEARISH_PCT = -5;
const OUTCOME_BULLISH_PCT = 5;

export function labelVetoOutcome(pnl10mPct: number): VetoOutcomeLabel {
  if (pnl10mPct >= OUTCOME_BULLISH_PCT) return 'VETO_MISS';
  if (pnl10mPct <= OUTCOME_BEARISH_PCT) return 'VETO_CORRECT';
  return 'NEUTRAL';
}

export interface VetoPnlPointInput {
  botId: string;
  mint: string;
  ticker: string;
  poolAddress?: string;
  vetoCategory: VetoCategory;
  reason: string;
  priceUsdAtVeto: number;
  mcUsdAtVeto: number;
  fetchQuote: (
    mint: string,
    poolAddress?: string
  ) => Promise<{ priceUsd: number; liquidityUsd: number } | null>;
  /** Appelé avec l'entrée étiquetée une fois le prix 10 min capturé (le serveur en alimente son état mémo). */
  onLabeled?: (point: VetoPnlTrackingPoint) => void;
  delayMs?: number;
}

export function buildVetoPnlPoint(
  input: VetoPnlPointInput,
  observed: { priceUsd: number; liquidityUsd: number } | null
): VetoPnlTrackingPoint {
  const priceAt = Number(input.priceUsdAtVeto);
  const obsPrice = observed ? Number(observed.priceUsd) : 0;
  let pnl10mPct = 0;
  let outcomeLabel: VetoOutcomeLabel = 'UNAVAILABLE';
  if (Number.isFinite(obsPrice) && obsPrice > 0 && Number.isFinite(priceAt) && priceAt > 0) {
    pnl10mPct = Number((((obsPrice - priceAt) / priceAt) * 100).toFixed(2));
    outcomeLabel = labelVetoOutcome(pnl10mPct);
  }
  return {
    id: `vpnl-${input.mint.slice(0, 8)}-${Date.now()}`,
    botId: input.botId,
    mint: input.mint,
    ticker: input.ticker,
    poolAddress: input.poolAddress,
    vetoCategory: input.vetoCategory,
    reason: (input.reason || '').slice(0, 400),
    vetoTs: new Date().toISOString(),
    priceUsdAtVeto: priceAt,
    mcUsdAtVeto: Number(input.mcUsdAtVeto),
    priceUsdAt10m: Number.isFinite(obsPrice) ? obsPrice : 0,
    liquidityUsdAt10m: observed ? Math.round(observed.liquidityUsd || 0) : 0,
    pnl10mPct,
    outcomeLabel,
  };
}

export function loadVetoPnlRecords(filePath: string): VetoPnlTrackingPoint[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown;
    return Array.isArray(parsed) ? (parsed as VetoPnlTrackingPoint[]) : [];
  } catch {
    return [];
  }
}

export function appendVetoPnlRecord(
  filePath: string,
  point: VetoPnlTrackingPoint,
  maxEntries = 5000
): boolean {
  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const current = loadVetoPnlRecords(filePath);
    current.push(point);
    const trimmed = current.length > maxEntries ? current.slice(-maxEntries) : current;
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(trimmed, null, 2), 'utf-8');
    fs.renameSync(tmpPath, filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Programme la capture du prix 10 min post-veto pour un mint donné.
 * Le timer est unref' pour ne jamais bloquer l'arrêt du process.
 */
export function scheduleVetoPnlPoint(params: {
  filePath: string;
  input: VetoPnlPointInput;
  delayMs?: number;
}): ReturnType<typeof setTimeout> | null {
  const { filePath, input } = params;
  if (!(Number.isFinite(input.priceUsdAtVeto) && input.priceUsdAtVeto > 0)) {
    return null;
  }
  const delayMs = Math.max(10_000, params.delayMs ?? 600_000);
  const timer = setTimeout(() => {
    void (async () => {
      try {
        const quote = await input.fetchQuote(input.mint, input.poolAddress);
        const point = buildVetoPnlPoint(input, quote);
        if (appendVetoPnlRecord(filePath, point)) {
          input.onLabeled?.(point);
        }
      } catch {
        // Ne jamais faire planter la boucle de trading sur un écart de cotation.
      }
    })();
  }, delayMs);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }
  return timer;
}

export function summarizeVetoPnlRecords(
  records: VetoPnlTrackingPoint[],
  threshold: number = VETO_PNL_REVALIDATION_THRESHOLD
): VetoPnlRevalidationStatus {
  const labeled = records.filter((r) => r.outcomeLabel !== 'UNAVAILABLE');
  const correct = labeled.filter((r) => r.outcomeLabel === 'VETO_CORRECT').length;
  const miss = labeled.filter((r) => r.outcomeLabel === 'VETO_MISS').length;
  const neutral = labeled.length - correct - miss;
  const avg =
    labeled.length > 0
      ? Number((labeled.reduce((s, r) => s + r.pnl10mPct, 0) / labeled.length).toFixed(2))
      : 0;
  const total = records.length;
  return {
    totalPoints: total,
    labeledCount: labeled.length,
    threshold,
    ready: labeled.length >= threshold,
    vetoCorrectPct: total > 0 ? Number(((correct / total) * 100).toFixed(1)) : 0,
    vetoMissPct: total > 0 ? Number(((miss / total) * 100).toFixed(1)) : 0,
    neutralPct: total > 0 ? Number(((neutral / total) * 100).toFixed(1)) : 0,
    avgPnl10mPct: avg,
  };
}
