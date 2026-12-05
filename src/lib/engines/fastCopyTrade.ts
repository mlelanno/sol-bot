import type { ActivePosition } from './tradingEngine';
import type { WalletRollingQuality } from '../telemetry/walletQuality';

export interface FastCopyBuyInput {
  mint: string;
  walletAddress: string;
  walletName: string;
  isTier1: boolean;
  solSpent: number;
  signalTsMs: number;
  nowMs?: number;
  maxLatencyMs?: number;
  signalPriceUsd?: number;
  currentPriceUsd?: number;
  maxChasePct?: number;
  walletQuality?: WalletRollingQuality | null;
  minRollingWinratePct?: number;
  minTradesForQualityGate?: number;
}

export interface FastCopyBuyDecision {
  eligible: boolean;
  priority: 'HIGH' | 'NORMAL' | 'SKIP';
  latencyMs: number;
  chasePct: number;
  reason: string;
}

/**
 * Filtre événementiel < 1s pour le copy-trading réactif :
 * 1) Bloque les achats poussière non significatifs.
 * 2) Bloque les wallets dont le winrate glissant récent est prouvé faible (< 40% sur >= 4 trades).
 * 3) Applique un Latency Kill Switch si le signal a > 12s de retard ou si le prix a déjà pump > +25%.
 */
export function evaluateFastCopyBuySignal(input: FastCopyBuyInput): FastCopyBuyDecision {
  const nowMs = input.nowMs ?? Date.now();
  const maxLatencyMs = input.maxLatencyMs ?? 12_000;
  const maxChasePct = input.maxChasePct ?? 25;
  const minWinratePct = input.minRollingWinratePct ?? 40;
  const minTrades = input.minTradesForQualityGate ?? 4;

  const latencyMs = Math.max(0, nowMs - input.signalTsMs);
  if (latencyMs > maxLatencyMs) {
    return {
      eligible: false,
      priority: 'SKIP',
      latencyMs,
      chasePct: 0,
      reason: `Latency Kill Switch (${Math.round(latencyMs / 1000)}s > ${Math.round(maxLatencyMs / 1000)}s)`,
    };
  }

  const minSolStake = input.isTier1 ? 0.15 : 0.25;
  if (input.solSpent < minSolStake) {
    return {
      eligible: false,
      priority: 'SKIP',
      latencyMs,
      chasePct: 0,
      reason: `Mise KOL trop faible (${input.solSpent.toFixed(2)} SOL < ${minSolStake} SOL)`,
    };
  }

  if (
    input.walletQuality &&
    input.walletQuality.rollingTradesCount >= minTrades &&
    input.walletQuality.rollingWinratePct !== null &&
    input.walletQuality.rollingWinratePct < minWinratePct
  ) {
    return {
      eligible: false,
      priority: 'SKIP',
      latencyMs,
      chasePct: 0,
      reason: `Wallet sous-performant (${input.walletName} WR ${input.walletQuality.rollingWinratePct}% < ${minWinratePct}% sur ${input.walletQuality.rollingTradesCount} trades)`,
    };
  }

  let chasePct = 0;
  if (
    input.signalPriceUsd &&
    input.signalPriceUsd > 0 &&
    input.currentPriceUsd &&
    input.currentPriceUsd > 0
  ) {
    chasePct = Number(
      (((input.currentPriceUsd - input.signalPriceUsd) / input.signalPriceUsd) * 100).toFixed(2)
    );
    if (chasePct > maxChasePct) {
      return {
        eligible: false,
        priority: 'SKIP',
        latencyMs,
        chasePct,
        reason: `Anti-Chase Kill Switch (+${chasePct.toFixed(1)}% depuis le fill KOL > +${maxChasePct}%)`,
      };
    }
  }

  const provenStrong =
    input.isTier1 ||
    Boolean(
      input.walletQuality &&
        input.walletQuality.rollingTradesCount >= minTrades &&
        input.walletQuality.rollingWinratePct !== null &&
        input.walletQuality.rollingWinratePct >= 55
    );

  return {
    eligible: true,
    priority: provenStrong ? 'HIGH' : 'NORMAL',
    latencyMs,
    chasePct,
    reason: provenStrong
      ? `Signal rapide haute qualité (${input.walletName}, latence ${latencyMs}ms)`
      : `Signal rapide éligible (${input.walletName}, latence ${latencyMs}ms)`,
  };
}

export interface MirrorSellTriggerInput {
  position: Pick<
    ActivePosition,
    'mint' | 'ticker' | 'tp1Hit' | 'kols' | 'kolAddresses' | 'pnlPct'
  >;
  walletAddress: string;
  walletName: string;
  solSold: number;
  minSolSold?: number;
}

export interface MirrorSellDecision {
  shouldSell: boolean;
  sellFraction: number;
  reason: string;
}

/**
 * Décide s'il faut exécuter une sortie miroir immédiate lorsqu'un wallet KOL déclencheur vend.
 * - Correspondance stricte par adresse wallet (kolAddresses) si disponible, sinon repli sur nom unique.
 * - Si seul KOL ou déjà post-TP1 => coupe 100% pour protéger le gain / éviter le dump en cascade.
 * - Si plusieurs KOLs dans le trade avant TP1 => dé-risque 60% immédiatement.
 */
export function evaluateMirrorSellTrigger(input: MirrorSellTriggerInput): MirrorSellDecision {
  const minSolSold = input.minSolSold ?? 0.1;
  if (input.solSold < minSolSold) {
    return {
      shouldSell: false,
      sellFraction: 0,
      reason: 'Vente KOL poussière ignorée',
    };
  }

  const addrs = input.position.kolAddresses || [];
  let matched = false;
  let signalCount = addrs.length;

  if (addrs.length > 0) {
    matched = addrs.includes(input.walletAddress);
  } else {
    matched = input.position.kols.includes(input.walletName);
    signalCount = input.position.kols.length;
  }

  if (!matched) {
    return {
      shouldSell: false,
      sellFraction: 0,
      reason: 'Wallet vendeur non déclencheur sur cette position',
    };
  }

  const sellFraction = input.position.tp1Hit || signalCount <= 1 ? 1.0 : 0.6;
  return {
    shouldSell: true,
    sellFraction,
    reason: `MIRROR_KOL_SELL (${input.walletName} a vendu ${input.solSold.toFixed(2)} SOL · sortie ${Math.round(sellFraction * 100)}%)`,
  };
}
