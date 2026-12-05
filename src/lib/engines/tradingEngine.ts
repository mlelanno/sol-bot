export type TerminalStage = 'NEW' | 'SOON' | 'MIGRATED' | 'OUT_OF_SCOPE';

export interface TerminalFiltersConfig {
  strictOnly: boolean;
  hideMayhemMode: boolean;
  pumpOnly: boolean;
  enabledStages: {
    newPairs: boolean;
    soon: boolean;
    migrated: boolean;
  };
  newPairs: {
    maxAgeMinutes: number;
    minVolumeUsd: number;
    minMarketCapUsd: number;
  };
  soon: {
    minAgeMinutes?: number;
    maxAgeMinutes: number;
    maxDevHoldingPct: number;
    maxSnipersHoldingPct: number;
    maxBundlesHoldingPct: number;
    minVolumeUsd: number;
    minMarketCapUsd: number;
  };
  migrated: {
    minMarketCapUsd: number;
    maxMarketCapUsd: number;
    minTotalFeesSol: number;
  };
}

export const DEFAULT_TERMINAL_FILTERS: TerminalFiltersConfig = {
  strictOnly: true,
  hideMayhemMode: true,
  pumpOnly: true,
  enabledStages: {
    newPairs: true,
    soon: true,
    migrated: true,
  },
  newPairs: {
    maxAgeMinutes: 1,
    minVolumeUsd: 2500,
    minMarketCapUsd: 4000,
  },
  soon: {
    maxAgeMinutes: 45,
    maxDevHoldingPct: 15,
    maxSnipersHoldingPct: 35,
    maxBundlesHoldingPct: 35,
    minVolumeUsd: 4000,
    minMarketCapUsd: 4700,
  },
  migrated: {
    minMarketCapUsd: 8000,
    maxMarketCapUsd: 500000,
    minTotalFeesSol: 2,
  },
};

export interface TraderConfig {
  botPaused: boolean;
  initialCapitalSol: number;
  maxPositionPct: number; // Tier S max allocation (default 10%)
  reserveFloorPct: number; // Locked treasury reserve (default 50%)
  maxOpenPositions: number; // Max simultaneous positions (default 4)
  dailyKillSwitchPct: number; // Default -30%
  maxTokenAgeMinutes: number; // Default 10 min ultra-early trenches
  minScore: number; // Default 60
  tp1Multiple: number; // Default 2.0x
  tp1SellPct: number; // Default 50%
  tp2TargetMcUsd: number; // Default $60,000+ runner target
  botSlMinPct: number; // Default -15%
  botSlMaxPct: number; // Default -40%
  timeStopMinutes: number; // Default 8 min
  minLiquidityUsd?: number; // Learned min pool liquidity (default $4,000)
  minBuySellRatio?: number; // Learned min buys/sells ratio (default 1.0)
  maxTop10Pct?: number; // Learned max Top10 concentration (default 25%)
  minLiqMcRatioPct?: number; // Learned min Liquidity/MarketCap % (default 8%)
  terminalFilters?: TerminalFiltersConfig;
  useTrailingStop: false; // Explicitly disabled per trader profile
  ollamaUrl: string;
  ollamaModel: string;
}

export function cloneTerminalFilters(
  src?: Partial<TerminalFiltersConfig> | null
): TerminalFiltersConfig {
  return {
    strictOnly: typeof src?.strictOnly === 'boolean' ? src.strictOnly : DEFAULT_TERMINAL_FILTERS.strictOnly,
    hideMayhemMode:
      typeof src?.hideMayhemMode === 'boolean' ? src.hideMayhemMode : DEFAULT_TERMINAL_FILTERS.hideMayhemMode,
    pumpOnly: typeof src?.pumpOnly === 'boolean' ? src.pumpOnly : DEFAULT_TERMINAL_FILTERS.pumpOnly,
    enabledStages: {
      newPairs:
        typeof src?.enabledStages?.newPairs === 'boolean'
          ? src.enabledStages.newPairs
          : DEFAULT_TERMINAL_FILTERS.enabledStages.newPairs,
      soon:
        typeof src?.enabledStages?.soon === 'boolean'
          ? src.enabledStages.soon
          : DEFAULT_TERMINAL_FILTERS.enabledStages.soon,
      migrated:
        typeof src?.enabledStages?.migrated === 'boolean'
          ? src.enabledStages.migrated
          : DEFAULT_TERMINAL_FILTERS.enabledStages.migrated,
    },
    newPairs: {
      maxAgeMinutes:
        typeof src?.newPairs?.maxAgeMinutes === 'number' && Number.isFinite(src.newPairs.maxAgeMinutes)
          ? Math.max(0.2, Math.min(30, src.newPairs.maxAgeMinutes))
          : DEFAULT_TERMINAL_FILTERS.newPairs.maxAgeMinutes,
      minVolumeUsd:
        typeof src?.newPairs?.minVolumeUsd === 'number' && Number.isFinite(src.newPairs.minVolumeUsd)
          ? Math.max(0, src.newPairs.minVolumeUsd)
          : DEFAULT_TERMINAL_FILTERS.newPairs.minVolumeUsd,
      minMarketCapUsd:
        typeof src?.newPairs?.minMarketCapUsd === 'number' && Number.isFinite(src.newPairs.minMarketCapUsd)
          ? Math.max(0, src.newPairs.minMarketCapUsd)
          : DEFAULT_TERMINAL_FILTERS.newPairs.minMarketCapUsd,
    },
    soon: {
      ...(typeof src?.soon?.minAgeMinutes === 'number' &&
      Number.isFinite(src.soon.minAgeMinutes) &&
      src.soon.minAgeMinutes > 0
        ? { minAgeMinutes: Math.max(0, Math.min(240, src.soon.minAgeMinutes)) }
        : {}),
      maxAgeMinutes:
        typeof src?.soon?.maxAgeMinutes === 'number' && Number.isFinite(src.soon.maxAgeMinutes)
          ? Math.max(1, Math.min(240, src.soon.maxAgeMinutes))
          : DEFAULT_TERMINAL_FILTERS.soon.maxAgeMinutes,
      maxDevHoldingPct:
        typeof src?.soon?.maxDevHoldingPct === 'number' && Number.isFinite(src.soon.maxDevHoldingPct)
          ? Math.max(0, Math.min(100, src.soon.maxDevHoldingPct))
          : DEFAULT_TERMINAL_FILTERS.soon.maxDevHoldingPct,
      maxSnipersHoldingPct:
        typeof src?.soon?.maxSnipersHoldingPct === 'number' && Number.isFinite(src.soon.maxSnipersHoldingPct)
          ? Math.max(0, Math.min(100, src.soon.maxSnipersHoldingPct))
          : DEFAULT_TERMINAL_FILTERS.soon.maxSnipersHoldingPct,
      maxBundlesHoldingPct:
        typeof src?.soon?.maxBundlesHoldingPct === 'number' && Number.isFinite(src.soon.maxBundlesHoldingPct)
          ? Math.max(0, Math.min(100, src.soon.maxBundlesHoldingPct))
          : DEFAULT_TERMINAL_FILTERS.soon.maxBundlesHoldingPct,
      minVolumeUsd:
        typeof src?.soon?.minVolumeUsd === 'number' && Number.isFinite(src.soon.minVolumeUsd)
          ? Math.max(0, src.soon.minVolumeUsd)
          : DEFAULT_TERMINAL_FILTERS.soon.minVolumeUsd,
      minMarketCapUsd:
        typeof src?.soon?.minMarketCapUsd === 'number' && Number.isFinite(src.soon.minMarketCapUsd)
          ? Math.max(0, src.soon.minMarketCapUsd)
          : DEFAULT_TERMINAL_FILTERS.soon.minMarketCapUsd,
    },
    migrated: {
      minMarketCapUsd:
        typeof src?.migrated?.minMarketCapUsd === 'number' && Number.isFinite(src.migrated.minMarketCapUsd)
          ? Math.max(0, src.migrated.minMarketCapUsd)
          : DEFAULT_TERMINAL_FILTERS.migrated.minMarketCapUsd,
      maxMarketCapUsd:
        typeof src?.migrated?.maxMarketCapUsd === 'number' && Number.isFinite(src.migrated.maxMarketCapUsd)
          ? Math.max(0, src.migrated.maxMarketCapUsd)
          : DEFAULT_TERMINAL_FILTERS.migrated.maxMarketCapUsd,
      minTotalFeesSol:
        typeof src?.migrated?.minTotalFeesSol === 'number' && Number.isFinite(src.migrated.minTotalFeesSol)
          ? Math.max(0, src.migrated.minTotalFeesSol)
          : DEFAULT_TERMINAL_FILTERS.migrated.minTotalFeesSol,
    },
  };
}

export const DEFAULT_TRADER_CONFIG: TraderConfig = {
  botPaused: false,
  initialCapitalSol: 2.0,
  maxPositionPct: 10,
  reserveFloorPct: 50,
  maxOpenPositions: 4,
  dailyKillSwitchPct: -30,
  maxTokenAgeMinutes: 45,
  minScore: 60,
  tp1Multiple: 2.0,
  tp1SellPct: 50,
  tp2TargetMcUsd: 60000,
  botSlMinPct: -15,
  botSlMaxPct: -40,
  timeStopMinutes: 8,
  minLiquidityUsd: 4000,
  minBuySellRatio: 1.0,
  maxTop10Pct: 25,
  minLiqMcRatioPct: 8,
  terminalFilters: cloneTerminalFilters(DEFAULT_TERMINAL_FILTERS),
  useTrailingStop: false,
  ollamaUrl: 'http://localhost:11434/api/generate',
  ollamaModel: 'qwen3.5:9b',
};

export interface KolSignal {
  wallet: string;
  name: string;
  solSpent: number;
  fromJ7Tracker?: boolean;
}

export interface TwitterPulse {
  mentions5m: number;
  smartFollowers: number;
  caPosted: boolean;
  catalystSummary: string;
  hasOfficialX?: boolean;
  xUrl?: string;
  boostsActive?: number;
  uniqueTraders5m?: number;
}

export interface TrenchToken {
  mint: string;
  ticker: string;
  name: string;
  launchpad: 'pump.fun' | 'raydium' | 'other';
  dexId?: string;
  poolAddress?: string;
  dexUrl?: string;
  ageMinutes: number;
  priceUsd: number;
  marketCapUsd: number;
  liquidityUsd: number;
  volume5mUsd: number;
  volume1hUsd?: number;
  volume24hUsd?: number;
  totalFeesSol?: number;
  buys5m: number;
  sells5m: number;
  priceChange5mPct?: number;
  top10HoldersPct: number;
  bundledWallets: number;
  devHoldingPct?: number;
  snipersHoldingPct?: number;
  bundlesHoldingPct?: number;
  isMigrated?: boolean;
  mayhemMode?: boolean;
  terminalStage?: TerminalStage;
  mintAuthorityActive: boolean;
  freezeAuthorityActive: boolean;
  rugged?: boolean;
  lpLockedPct?: number;
  lpUnlocked?: boolean;
  narrativeScore: number; // 0-45
  kolSignals: KolSignal[];
  twitterPulse?: TwitterPulse;
  agentScore: number; // 0-100
  discoveredAt: number; // epoch ms
  isLive?: boolean;
  rugChecked?: boolean;
  rugDangerRisks?: string[];
  topHolderOwners?: string[];
}

export interface TerminalStageClassification {
  stage: TerminalStage;
  matched: boolean;
  summary: string;
  reasons: string[];
  effectiveVolumeUsd: number;
  effectiveFeesSol: number;
}

export function isTokenMigratedPool(
  token: Pick<TrenchToken, 'isMigrated' | 'dexId'>
): boolean {
  if (token.isMigrated === true) return true;
  if (token.isMigrated === false) return false;
  const dex = (token.dexId || '').toLowerCase();
  return /pumpswap|raydium|meteora|orca/.test(dex) && !/pumpfun|pump\.fun/.test(dex);
}

export function isPumpEcosystemPool(
  token: Partial<Pick<TrenchToken, 'mint' | 'launchpad' | 'dexId'>>
): boolean {
  const dex = (token.dexId || '').toLowerCase();
  const mintEndsPump = Boolean(token.mint && token.mint.endsWith('pump'));
  if (/meteora|orca|launchlab|believe|boop|moonshot|heaven|bags|bonk/.test(dex)) {
    return mintEndsPump;
  }
  if (/raydium/.test(dex)) {
    return mintEndsPump || token.launchpad === 'pump.fun';
  }
  if (/pumpfun|pump\.fun|pumpswap|pump_fun_amm/.test(dex) || token.launchpad === 'pump.fun' || mintEndsPump) {
    return true;
  }
  return !dex && !token.launchpad;
}

export function classifyTerminalToken(
  token: Pick<
    TrenchToken,
    | 'ageMinutes'
    | 'marketCapUsd'
    | 'volume5mUsd'
    | 'volume1hUsd'
    | 'volume24hUsd'
    | 'totalFeesSol'
    | 'dexId'
    | 'isMigrated'
    | 'mayhemMode'
    | 'devHoldingPct'
    | 'snipersHoldingPct'
    | 'bundlesHoldingPct'
    | 'bundledWallets'
  > &
    Partial<Pick<TrenchToken, 'mint' | 'launchpad'>>,
  rawFilters?: Partial<TerminalFiltersConfig> | null
): TerminalStageClassification {
  const filters = cloneTerminalFilters(rawFilters);
  const effectiveVolumeUsd = Math.max(token.volume5mUsd || 0, token.volume1hUsd || 0);
  const solUsd = 85;
  const effectiveFeesSol =
    typeof token.totalFeesSol === 'number' && Number.isFinite(token.totalFeesSol)
      ? token.totalFeesSol
      : Number(
          (
            (Math.max(token.volume24hUsd || 0, token.volume1hUsd || 0, token.volume5mUsd || 0) * 0.01) /
            solUsd
          ).toFixed(2)
        );

  if (filters.hideMayhemMode && token.mayhemMode) {
    return {
      stage: 'OUT_OF_SCOPE',
      matched: false,
      summary: 'Mayhem mode masqué par vos paramètres Terminal',
      reasons: ['Mayhem mode activé (Hide)'],
      effectiveVolumeUsd,
      effectiveFeesSol,
    };
  }

  if (filters.pumpOnly && !isPumpEcosystemPool(token)) {
    return {
      stage: 'OUT_OF_SCOPE',
      matched: false,
      summary: `Hors protocole Pump.fun / PumpSwap (${token.dexId || token.launchpad || 'DEX externe'})`,
      reasons: [`Protocole non sélectionné (${token.dexId || token.launchpad || 'externe'})`],
      effectiveVolumeUsd,
      effectiveFeesSol,
    };
  }

  const migrated = isTokenMigratedPool(token);

  if (migrated) {
    if (!filters.enabledStages.migrated) {
      return {
        stage: 'OUT_OF_SCOPE',
        matched: false,
        summary: 'Stage Migrated désactivé',
        reasons: ['Stage Migrated désactivé'],
        effectiveVolumeUsd,
        effectiveFeesSol,
      };
    }

    const reasons: string[] = [];
    if (token.marketCapUsd < filters.migrated.minMarketCapUsd) {
      reasons.push(
        `Migrated MC $${Math.round(token.marketCapUsd).toLocaleString()} < $${filters.migrated.minMarketCapUsd.toLocaleString()}`
      );
    }
    if (filters.migrated.maxMarketCapUsd > 0 && token.marketCapUsd > filters.migrated.maxMarketCapUsd) {
      reasons.push(
        `Migrated MC $${Math.round(token.marketCapUsd).toLocaleString()} > $${filters.migrated.maxMarketCapUsd.toLocaleString()} max`
      );
    }
    if (effectiveFeesSol < filters.migrated.minTotalFeesSol) {
      reasons.push(
        `Total fees ${effectiveFeesSol.toFixed(2)} SOL < ${filters.migrated.minTotalFeesSol} SOL`
      );
    }

    if (reasons.length === 0) {
      return {
        stage: 'MIGRATED',
        matched: true,
        summary: `MIGRATED (${token.dexId || 'DEX'}) · MC $${(token.marketCapUsd / 1000).toFixed(1)}k · Fees ${effectiveFeesSol.toFixed(2)} SOL`,
        reasons: [],
        effectiveVolumeUsd,
        effectiveFeesSol,
      };
    }

    return {
      stage: 'OUT_OF_SCOPE',
      matched: false,
      summary: `Migrated hors critères : ${reasons.join(' · ')}`,
      reasons,
      effectiveVolumeUsd,
      effectiveFeesSol,
    };
  }

  // Pre-migration bonding curve stages: New Pairs (<=1m) first, then Soon (<=45m)
  const newReasons: string[] = [];
  if (filters.enabledStages.newPairs && token.ageMinutes <= filters.newPairs.maxAgeMinutes) {
    if (effectiveVolumeUsd < filters.newPairs.minVolumeUsd) {
      newReasons.push(
        `New Vol $${Math.round(effectiveVolumeUsd).toLocaleString()} < $${filters.newPairs.minVolumeUsd.toLocaleString()}`
      );
    }
    if (token.marketCapUsd < filters.newPairs.minMarketCapUsd) {
      newReasons.push(
        `New MC $${Math.round(token.marketCapUsd).toLocaleString()} < $${filters.newPairs.minMarketCapUsd.toLocaleString()}`
      );
    }
    if (newReasons.length === 0) {
      return {
        stage: 'NEW',
        matched: true,
        summary: `NEW (${token.ageMinutes.toFixed(1)}m <= ${filters.newPairs.maxAgeMinutes}m) · Vol $${(effectiveVolumeUsd / 1000).toFixed(1)}k · MC $${(token.marketCapUsd / 1000).toFixed(1)}k`,
        reasons: [],
        effectiveVolumeUsd,
        effectiveFeesSol,
      };
    }
  }

  if (filters.enabledStages.soon) {
    const soonReasons: string[] = [];
    const minSoonAge = filters.soon.minAgeMinutes ?? 0;
    if (minSoonAge > 0 && token.ageMinutes < minSoonAge) {
      soonReasons.push(`Âge ${token.ageMinutes.toFixed(1)}m < ${minSoonAge}m min (Soon)`);
    }
    if (token.ageMinutes > filters.soon.maxAgeMinutes) {
      soonReasons.push(`Âge ${token.ageMinutes.toFixed(1)}m > ${filters.soon.maxAgeMinutes}m max (Soon)`);
    }
    if (effectiveVolumeUsd < filters.soon.minVolumeUsd) {
      soonReasons.push(
        `Soon Vol $${Math.round(effectiveVolumeUsd).toLocaleString()} < $${filters.soon.minVolumeUsd.toLocaleString()}`
      );
    }
    if (token.marketCapUsd < filters.soon.minMarketCapUsd) {
      soonReasons.push(
        `Soon MC $${Math.round(token.marketCapUsd).toLocaleString()} < $${filters.soon.minMarketCapUsd.toLocaleString()}`
      );
    }
    const devPct = token.devHoldingPct ?? 0;
    const snipersPct = token.snipersHoldingPct ?? 0;
    const bundlesPct = token.bundlesHoldingPct ?? (token.bundledWallets >= 4 ? 40 : 0);

    if (devPct > filters.soon.maxDevHoldingPct) {
      soonReasons.push(`Dev ${devPct.toFixed(1)}% > ${filters.soon.maxDevHoldingPct}% max`);
    }
    if (snipersPct > filters.soon.maxSnipersHoldingPct) {
      soonReasons.push(`Snipers ${snipersPct.toFixed(1)}% > ${filters.soon.maxSnipersHoldingPct}% max`);
    }
    if (bundlesPct > filters.soon.maxBundlesHoldingPct) {
      soonReasons.push(`Bundles ${bundlesPct.toFixed(1)}% > ${filters.soon.maxBundlesHoldingPct}% max`);
    }

    if (soonReasons.length === 0) {
      return {
        stage: 'SOON',
        matched: true,
        summary: `SOON (${token.ageMinutes.toFixed(1)}m <= ${filters.soon.maxAgeMinutes}m) · Vol $${(effectiveVolumeUsd / 1000).toFixed(1)}k · MC $${(token.marketCapUsd / 1000).toFixed(1)}k`,
        reasons: [],
        effectiveVolumeUsd,
        effectiveFeesSol,
      };
    }

    const combinedReasons =
      token.ageMinutes <= filters.newPairs.maxAgeMinutes && newReasons.length > 0
        ? newReasons
        : soonReasons;

    return {
      stage: 'OUT_OF_SCOPE',
      matched: false,
      summary: `Hors filtres Terminal : ${combinedReasons.join(' · ')}`,
      reasons: combinedReasons,
      effectiveVolumeUsd,
      effectiveFeesSol,
    };
  }

  const fallbackReasons =
    newReasons.length > 0
      ? newReasons
      : [`Hors fenêtre New (${token.ageMinutes.toFixed(1)}m > ${filters.newPairs.maxAgeMinutes}m)`];

  return {
    stage: 'OUT_OF_SCOPE',
    matched: false,
    summary: `Hors filtres Terminal : ${fallbackReasons.join(' · ')}`,
    reasons: fallbackReasons,
    effectiveVolumeUsd,
    effectiveFeesSol,
  };
}

export interface ActivePosition {
  mint: string;
  ticker: string;
  name: string;
  poolAddress?: string;
  entryPriceUsd: number;
  currentPriceUsd: number;
  entryMcUsd: number;
  currentMcUsd: number;
  investedSol: number;
  remainingSol: number;
  liquidityUsd?: number;
  stalePriceMisses?: number;
  peakPnlPct?: number;
  pnlPct: number;
  tp1Hit: boolean;
  botStopLossPct: number;
  score: number;
  kols: string[];
  kolAddresses?: string[];
  jupiterTokenAmountRaw?: string;
  signalSource?: string;
  openedAt: number; // epoch ms
  exitPlan: string;
  terminalStage?: TerminalStage;
  tp1Multiple?: number;
  tp2TargetMcUsd?: number;
  timeStopMinutes?: number;
}

export interface LivePriceQuote {
  priceUsd: number;
  marketCapUsd: number;
  liquidityUsd: number;
  pairAddress?: string;
}

export interface PriceTickValidation {
  valid: boolean;
  reason?: string;
}

/**
 * Rejects anomalous multi-pair pricing spikes (e.g. SUNSLOTH +30.98x jump on a secondary pool
 * while Market Cap drops or remains flat).
 */
export function validatePositionPriceTick(
  pos: Pick<ActivePosition, 'entryPriceUsd' | 'entryMcUsd' | 'poolAddress'> & {
    openedAt?: number;
    currentPriceUsd?: number;
  },
  live: LivePriceQuote,
  nowMs = Date.now()
): PriceTickValidation {
  if (!Number.isFinite(live.priceUsd) || live.priceUsd <= 0) {
    return { valid: false, reason: 'Invalid zero/non-finite live price' };
  }

  const priceRatio = pos.entryPriceUsd > 0 ? live.priceUsd / pos.entryPriceUsd : 1;
  const heldSeconds = typeof pos.openedAt === 'number' && pos.openedAt > 0
    ? Math.max(0, (nowMs - pos.openedAt) / 1000)
    : null;

  if (pos.entryPriceUsd > 0 && pos.entryMcUsd > 0 && live.marketCapUsd > 0) {
    const mcRatio = live.marketCapUsd / pos.entryMcUsd;
    if (mcRatio > 0) {
      const supplyRatio = priceRatio / mcRatio;
      if (supplyRatio > 2.5 || supplyRatio < 0.4) {
        return {
          valid: false,
          reason: `Price/MC divergence (${priceRatio.toFixed(2)}x price vs ${mcRatio.toFixed(2)}x MC)`,
        };
      }
    }
  }

  if (pos.poolAddress && live.pairAddress && live.pairAddress !== pos.poolAddress) {
    if (live.liquidityUsd > 0 && live.liquidityUsd < 1000) {
      return {
        valid: false,
        reason: `Illiquid secondary pool switch (${live.pairAddress} liq $${Math.round(live.liquidityUsd)})`,
      };
    }
    if (priceRatio > 2.5 && (!live.marketCapUsd || live.marketCapUsd <= 0)) {
      return {
        valid: false,
        reason: `Unverified pool switch spike (${priceRatio.toFixed(2)}x without MarketCap anchor)`,
      };
    }
    if (heldSeconds !== null && heldSeconds < 60 && priceRatio > 3.5) {
      return {
        valid: false,
        reason: `Anomalous early pool-switch spike (${priceRatio.toFixed(2)}x in ${Math.round(heldSeconds)}s)`,
      };
    }
  }

  const prevPriceRef =
    typeof pos.currentPriceUsd === 'number' && pos.currentPriceUsd > 0
      ? pos.currentPriceUsd
      : pos.entryPriceUsd;
  const stepRatio = prevPriceRef > 0 ? live.priceUsd / prevPriceRef : 1;

  if (heldSeconds !== null && heldSeconds < 12 && priceRatio >= 2.25 && stepRatio >= 2.0) {
    return {
      valid: false,
      reason: `Unverified instant cross-source spike (${priceRatio.toFixed(2)}x in ${Math.round(heldSeconds)}s)`,
    };
  }

  if (heldSeconds !== null && heldSeconds < 25 && priceRatio > 5.0) {
    return {
      valid: false,
      reason: `Unrealistic instant price spike (${priceRatio.toFixed(2)}x in ${Math.round(heldSeconds)}s)`,
    };
  }

  return { valid: true };
}

export interface EntryPriceValidationResult {
  valid: boolean;
  effectivePriceUsd: number;
  effectiveMarketCapUsd: number;
  effectiveLiquidityUsd: number;
  reason?: string;
}

/**
 * Reconciles a candidate DexScreener quote with fresher PumpPortal WS or Solana RPC bonding-curve
 * quotes right before booking a BUY, preventing 1s phantom stop-losses from stale REST pricing.
 */
export function validateBuyEntryPriceFreshness(params: {
  quotedPriceUsd: number;
  quotedMarketCapUsd: number;
  quotedLiquidityUsd: number;
  fresherOnChainQuote?: LivePriceQuote | null;
  maxDropPct?: number;
  maxPumpSpikePct?: number;
}): EntryPriceValidationResult {
  const qPrice = params.quotedPriceUsd;
  const qMc = params.quotedMarketCapUsd;
  const qLiq = params.quotedLiquidityUsd;
  const fresher = params.fresherOnChainQuote;

  if (!Number.isFinite(qPrice) || qPrice <= 0) {
    return {
      valid: false,
      effectivePriceUsd: 0,
      effectiveMarketCapUsd: qMc,
      effectiveLiquidityUsd: qLiq,
      reason: 'Prix DexScreener nul ou invalide avant exécution',
    };
  }

  if (!fresher || !Number.isFinite(fresher.priceUsd) || fresher.priceUsd <= 0) {
    return {
      valid: true,
      effectivePriceUsd: qPrice,
      effectiveMarketCapUsd: qMc,
      effectiveLiquidityUsd: qLiq,
    };
  }

  if (qMc > 0 && fresher.marketCapUsd > 0) {
    const priceRatio = fresher.priceUsd / qPrice;
    const mcRatio = fresher.marketCapUsd / qMc;
    if (mcRatio > 0) {
      const supplyRatio = priceRatio / mcRatio;
      if (supplyRatio > 2.0 || supplyRatio < 0.5) {
        return {
          valid: false,
          effectivePriceUsd: qPrice,
          effectiveMarketCapUsd: qMc,
          effectiveLiquidityUsd: qLiq,
          reason: `Divergence Prix/MC on-chain vs DexScreener (${priceRatio.toFixed(2)}x vs ${mcRatio.toFixed(2)}x MC) — entrée bloquée`,
        };
      }
    }
  }

  if (fresher.liquidityUsd > 0 && fresher.liquidityUsd < 1500) {
    return {
      valid: false,
      effectivePriceUsd: fresher.priceUsd,
      effectiveMarketCapUsd: fresher.marketCapUsd > 0 ? fresher.marketCapUsd : qMc,
      effectiveLiquidityUsd: fresher.liquidityUsd,
      reason: `Liquidité on-chain asséchée ($${Math.round(fresher.liquidityUsd)} < $1,500) avant achat`,
    };
  }

  const deltaPct = ((fresher.priceUsd - qPrice) / qPrice) * 100;
  const maxDropPct = params.maxDropPct ?? -10;
  const maxPumpSpikePct = params.maxPumpSpikePct ?? 35;

  if (deltaPct <= maxDropPct) {
    return {
      valid: false,
      effectivePriceUsd: fresher.priceUsd,
      effectiveMarketCapUsd: fresher.marketCapUsd > 0 ? fresher.marketCapUsd : qMc,
      effectiveLiquidityUsd: fresher.liquidityUsd > 0 ? fresher.liquidityUsd : qLiq,
      reason: `Prix on-chain déjà en chute (${deltaPct.toFixed(1)}% vs cotation DexScreener) — entrée décalée bloquée`,
    };
  }

  if (deltaPct >= maxPumpSpikePct) {
    return {
      valid: false,
      effectivePriceUsd: fresher.priceUsd,
      effectiveMarketCapUsd: fresher.marketCapUsd > 0 ? fresher.marketCapUsd : qMc,
      effectiveLiquidityUsd: fresher.liquidityUsd > 0 ? fresher.liquidityUsd : qLiq,
      reason: `Décalage haussier excessif (+${deltaPct.toFixed(1)}% on-chain vs DexScreener) — anti-chasing`,
    };
  }

  return {
    valid: true,
    effectivePriceUsd: fresher.priceUsd,
    effectiveMarketCapUsd: fresher.marketCapUsd > 0 ? fresher.marketCapUsd : qMc,
    effectiveLiquidityUsd: fresher.liquidityUsd > 0 ? fresher.liquidityUsd : qLiq,
  };
}

export interface RealisticExecutionCost {
  slippagePct: number;
  dexFeePct: number;
  jitoTipSol: number;
  networkFeeSol: number;
  effectivePriceMult: number;
  totalFeeSol: number;
  roundTripDragPct: number;
}

/**
 * Models real Solana AMM execution friction:
 * - Constant-product pool impact scaled by tradeSizeUsd / liquidityUsd
 * - 1.0% DEX/Pump.fun swap fee on BOTH entry and exit
 * - Jito priority tip (0.0015 SOL normal, 0.0025 SOL panic SL) + Solana base tx/ATA fee
 */
export function computeRealisticExecutionCost(params: {
  solAmount: number;
  liquidityUsd: number;
  side: 'BUY' | 'SELL';
  isStopLossExit?: boolean;
  solPriceUsd?: number;
}): RealisticExecutionCost {
  const solAmount = Math.max(0.001, params.solAmount);
  const solPriceUsd = params.solPriceUsd && params.solPriceUsd > 0 ? params.solPriceUsd : 185;
  const tradeUsd = solAmount * solPriceUsd;
  const safeLiqUsd = Math.max(1500, params.liquidityUsd || 4000);

  // AMM price impact + meme volatility spread (extra 3.5% on dump SL exits)
  const impact = (tradeUsd / safeLiqUsd) * 0.75;
  const baseSpread = params.side === 'BUY' ? 0.018 : params.isStopLossExit ? 0.045 : 0.022;
  const slippagePct = Number(Math.min(0.35, baseSpread + impact).toFixed(4));
  const dexFeePct = 0.01; // 1.0% swap fee
  const jitoTipSol = params.isStopLossExit ? 0.0025 : 0.0015;
  const networkFeeSol = params.side === 'BUY' ? 0.0005 : 0.0002;
  const swapFeeSol = solAmount * dexFeePct;
  const totalFeeSol = Number((swapFeeSol + jitoTipSol + networkFeeSol).toFixed(5));

  const effectivePriceMult =
    params.side === 'BUY'
      ? Number((1 + slippagePct).toFixed(5))
      : Number(Math.max(0.5, 1 - slippagePct).toFixed(5));

  const roundTripFixedSol = 0.0015 + 0.0015 + 0.0007;
  const roundTripDragPct = Number(
    ((((slippagePct * 2) + (dexFeePct * 2)) * 100) + (roundTripFixedSol / solAmount) * 100).toFixed(2)
  );

  return {
    slippagePct,
    dexFeePct,
    jitoTipSol,
    networkFeeSol,
    effectivePriceMult,
    totalFeeSol,
    roundTripDragPct,
  };
}

export interface TradeRecord {
  id: string;
  timestamp: string;
  action: 'BUY' | 'SELL';
  mint: string;
  ticker: string;
  priceUsd: number;
  mcUsd: number;
  amountSol: number;
  pnlSol: number;
  pnlPct: number;
  feesSol: number;
  reason: string;
  kols: string[];
  terminalStage?: TerminalStage;
}

export interface WalletTradeSample {
  mint: string;
  ticker: string;
  buySol: number;
  sellSol: number;
  holdSeconds: number;
  isRug: boolean;
  timestamp: string;
}

export interface WalletAnalysis {
  address: string;
  label: string;
  source: 'live-rpc' | 'local-index';
  totalTrades: number;
  winratePct: number;
  realizedPnlSol: number;
  medianHoldSeconds: number;
  avgBuySol: number;
  rugRatePct: number;
  copyabilityScore: number;
  verdict: 'TIER_1_COPIABLE' | 'WATCHLIST' | 'FARMER';
  verdictReason: string;
  recentTrades: WalletTradeSample[];
}

export type ConvictionTier = 'TIER_S' | 'TIER_A' | 'TIER_B' | 'REJECTED';

export interface CapitalHierarchy {
  totalSol: number;
  reserveFloorPct: number;
  reserveSol: number;
  trenchPoolSol: number;
  lockedSol: number;
  deployableSol: number;
  tierSSol: number;
  tierASol: number;
  tierBSol: number;
  maxOpenPositions: number;
}

export function computeCapitalHierarchy(
  metrics: Pick<PortfolioMetrics, 'solBalance' | 'availableSol' | 'lockedSol'>,
  config: Pick<TraderConfig, 'maxPositionPct' | 'reserveFloorPct' | 'maxOpenPositions'>
): CapitalHierarchy {
  const totalSol = Math.max(0, metrics.solBalance);
  const reserveFloorPct = Math.min(80, Math.max(10, config.reserveFloorPct ?? 50));
  const reserveSol = Number((totalSol * (reserveFloorPct / 100)).toFixed(4));
  const trenchPoolSol = Number(Math.max(0, totalSol - reserveSol).toFixed(4));
  const deployableSol = Number(Math.max(0, metrics.availableSol - reserveSol).toFixed(4));

  const tierSPct = Math.min(25, Math.max(2, config.maxPositionPct));
  const tierAPct = Math.max(2, Number((tierSPct * 0.6).toFixed(1)));
  const tierBPct = Math.max(1, Number((tierSPct * 0.3).toFixed(1)));

  return {
    totalSol: Number(totalSol.toFixed(4)),
    reserveFloorPct,
    reserveSol,
    trenchPoolSol,
    lockedSol: Number((metrics.lockedSol ?? 0).toFixed(4)),
    deployableSol,
    tierSSol: Number((totalSol * (tierSPct / 100)).toFixed(4)),
    tierASol: Number((totalSol * (tierAPct / 100)).toFixed(4)),
    tierBSol: Number((totalSol * (tierBPct / 100)).toFixed(4)),
    maxOpenPositions: Math.max(1, config.maxOpenPositions ?? 4),
  };
}

export function classifyConvictionTier(
  token: TrenchToken,
  config: TraderConfig,
  effectiveNarrativeScore: number
): { tier: ConvictionTier; allocationPct: number; label: string } {
  const maxPct = Math.min(25, Math.max(2, config.maxPositionPct));
  const hasJ7OrMultiKol =
    token.kolSignals.length >= 2 || token.kolSignals.some((k) => k.fromJ7Tracker);
  const xStrong =
    (token.twitterPulse?.mentions5m ?? (effectiveNarrativeScore >= 30 ? 35 : 15)) >= 25 &&
    (token.twitterPulse?.caPosted ?? effectiveNarrativeScore >= 25);

  if (
    token.agentScore >= 80 &&
    effectiveNarrativeScore >= 30 &&
    hasJ7OrMultiKol &&
    xStrong &&
    token.bundledWallets === 0 &&
    token.top10HoldersPct <= 18 &&
    token.liquidityUsd >= 10000
  ) {
    return { tier: 'TIER_S', allocationPct: maxPct, label: `Tier S (${maxPct}% · A+ Confluence)` };
  }

  if (
    token.agentScore >= 68 &&
    effectiveNarrativeScore >= 24 &&
    token.bundledWallets <= 1 &&
    token.top10HoldersPct <= 22
  ) {
    const tierAPct = Math.max(2, Number((maxPct * 0.6).toFixed(1)));
    return { tier: 'TIER_A', allocationPct: tierAPct, label: `Tier A (${tierAPct}% · Standard)` };
  }

  if (token.agentScore >= config.minScore && effectiveNarrativeScore >= 18) {
    const tierBPct = Math.max(1, Number((maxPct * 0.3).toFixed(1)));
    return { tier: 'TIER_B', allocationPct: tierBPct, label: `Tier B (${tierBPct}% · Scout Probe)` };
  }

  return { tier: 'REJECTED', allocationPct: 0, label: 'Rejeté' };
}

export interface RiskDecision {
  approved: boolean;
  reasons: string[];
  allocatedSol: number;
  allocationPct: number;
  convictionTier: ConvictionTier;
  botStopLossPct: number;
}

export interface PortfolioMetrics {
  solBalance: number;
  availableSol: number;
  lockedSol: number;
  totalPnlSol: number;
  totalPnlPct: number;
  dailyPnlSol: number;
  dailyDrawdownPct: number;
  dailyKillSwitchTriggered: boolean;
  winratePct: number;
  profitFactor: number;
  maxDrawdownPct: number;
  closedTradesCount: number;
  activePositionsCount: number;
}

export function computeBotDynamicStopLoss(token: TrenchToken, config: TraderConfig): number {
  const minSl = Math.max(-45, Math.min(-10, config.botSlMinPct)); // e.g. -15
  const maxSl = Math.min(minSl, Math.max(-50, config.botSlMaxPct)); // e.g. -40
  const spread = Math.abs(maxSl - minSl);

  // Higher liquidity + strong narrative/KOL score => wider breathing room against early wicks
  const liqFactor = Math.min(1, Math.max(0, (token.liquidityUsd - 5000) / 30000));
  const scoreFactor = Math.min(1, Math.max(0, (token.agentScore - 50) / 50));
  const allowance = 0.55 * scoreFactor + 0.45 * liqFactor;

  const dynamicSl = minSl - spread * allowance;
  return Number(dynamicSl.toFixed(1));
}

export function normalizeTickerKey(ticker: string): string {
  return String(ticker || '')
    .trim()
    .replace(/^\$+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function hasRecentTickerTrade(
  trades: ReadonlyArray<Pick<TradeRecord, 'action' | 'ticker' | 'timestamp'>>,
  activePositions: Iterable<Pick<ActivePosition, 'ticker'>>,
  ticker: string,
  nowMs = Date.now(),
  cooldownMs = 25 * 60_000
): boolean {
  const key = normalizeTickerKey(ticker);
  if (!key) return false;
  for (const pos of activePositions) {
    if (normalizeTickerKey(pos.ticker) === key) {
      return true;
    }
  }
  for (let i = trades.length - 1; i >= 0; i -= 1) {
    const tr = trades[i];
    if (!tr || normalizeTickerKey(tr.ticker) !== key) continue;
    const ts = Date.parse(tr.timestamp);
    if (Number.isFinite(ts) && nowMs - ts <= cooldownMs) {
      return true;
    }
  }
  return false;
}

export function evaluateRiskGuard(
  token: TrenchToken,
  config: TraderConfig,
  metrics: Pick<PortfolioMetrics, 'solBalance' | 'availableSol' | 'dailyDrawdownPct'> & {
    activePositionsCount?: number;
    lockedSol?: number;
  },
  alreadyOpen: boolean,
  effectiveNarrativeScore?: number,
  solPriceUsd?: number
): RiskDecision {
  const reasons: string[] = [];

  if (config.botPaused) {
    reasons.push('Engine paused (Kill Switch active)');
  }
  if (metrics.dailyDrawdownPct <= config.dailyKillSwitchPct) {
    reasons.push(
      `Daily Kill Switch triggered (${metrics.dailyDrawdownPct.toFixed(1)}% <= ${config.dailyKillSwitchPct}%)`
    );
  }
  if (alreadyOpen) {
    reasons.push('Position already open for this mint');
  }
  const maxOpen = Math.max(1, config.maxOpenPositions ?? 4);
  if ((metrics.activePositionsCount ?? 0) >= maxOpen) {
    reasons.push(`Max open positions reached (${metrics.activePositionsCount}/${maxOpen})`);
  }
  const filters = cloneTerminalFilters(config.terminalFilters);
  const strictTerminal = filters.strictOnly !== false;
  const stageCheck = classifyTerminalToken(token, filters);

  if (strictTerminal) {
    if (!stageCheck.matched) {
      reasons.push(`Hors filtres Terminal (${stageCheck.reasons.join(' · ')})`);
    }
  } else {
    if (token.launchpad !== 'pump.fun' && token.ageMinutes > config.maxTokenAgeMinutes) {
      reasons.push(`Not an ultra-early Pump.fun trench (${token.ageMinutes.toFixed(1)}m)`);
    } else if (token.ageMinutes > config.maxTokenAgeMinutes) {
      reasons.push(`Token too old (${token.ageMinutes.toFixed(1)}m > ${config.maxTokenAgeMinutes}m max)`);
    }
  }

  if (token.rugChecked !== true) {
    reasons.push('Contrat non audité (RugCheck requis — entrée aveugle interdite)');
  } else {
    if (token.mintAuthorityActive) {
      reasons.push('Mint authority active');
    }
    if (token.freezeAuthorityActive) {
      reasons.push('Freeze authority active');
    }
  }
  if (token.rugged === true) {
    reasons.push('Token marqué RUGGED sur RugCheck');
  }
  const hasUnlockedLp =
    token.lpUnlocked === true ||
    (isTokenMigratedPool(token) && typeof token.lpLockedPct === 'number' && token.lpLockedPct < 80);
  if (hasUnlockedLp) {
    reasons.push(
      `LP non verrouillée (${typeof token.lpLockedPct === 'number' ? `${token.lpLockedPct}%` : 'unlocked'} < 80% — risque Rug Pull)`
    );
  }
  const maxTop10 = config.maxTop10Pct ?? 25;
  const isBondingCurveStage = stageCheck.stage === 'NEW' || stageCheck.stage === 'SOON';
  const configuredMinLiq = config.minLiquidityUsd ?? 4000;
  const minLiq =
    strictTerminal && configuredMinLiq <= 4000
      ? isBondingCurveStage
        ? Math.min(configuredMinLiq, 1500)
        : stageCheck.stage === 'MIGRATED'
          ? Math.min(configuredMinLiq, 2500)
          : configuredMinLiq
      : configuredMinLiq;
  const minBsRatio = config.minBuySellRatio ?? 1.0;
  const minLiqMcRatioPct = config.minLiqMcRatioPct ?? 8;
  const liqMcRatioPct = token.marketCapUsd > 0 ? (token.liquidityUsd / token.marketCapUsd) * 100 : 0;
  const bsRatio = token.sells5m > 0 ? token.buys5m / token.sells5m : token.buys5m;

  if (token.rugDangerRisks && token.rugDangerRisks.length > 0) {
    reasons.push(`RugCheck alerte critique (${token.rugDangerRisks.slice(0, 2).join(', ')})`);
  }
  if (token.rugChecked === true && token.top10HoldersPct > maxTop10) {
    reasons.push(`Top 10 concentration too high (${token.top10HoldersPct.toFixed(1)}% > ${maxTop10}%)`);
  }
  if (token.bundledWallets >= 4) {
    reasons.push(`Bundling detected (${token.bundledWallets} split wallets)`);
  }
  if ((token.bundlesHoldingPct ?? 0) > Math.min(25, filters.soon.maxBundlesHoldingPct)) {
    reasons.push(`Bundles/Insiders too high (${(token.bundlesHoldingPct ?? 0).toFixed(1)}% > ${Math.min(25, filters.soon.maxBundlesHoldingPct)}%)`);
  }
  if ((token.snipersHoldingPct ?? 0) > filters.soon.maxSnipersHoldingPct) {
    reasons.push(`Snipers holding too high (${(token.snipersHoldingPct ?? 0).toFixed(1)}% > ${filters.soon.maxSnipersHoldingPct}%)`);
  }
  if ((token.devHoldingPct ?? 0) > filters.soon.maxDevHoldingPct) {
    reasons.push(`Dev holding too high (${(token.devHoldingPct ?? 0).toFixed(1)}% > ${filters.soon.maxDevHoldingPct}%)`);
  }
  if (token.liquidityUsd < minLiq) {
    reasons.push(`Liquidity too thin ($${Math.round(token.liquidityUsd).toLocaleString()} < $${minLiq.toLocaleString()})`);
  }
  if (!strictTerminal && token.marketCapUsd < 8000) {
    reasons.push(`Market cap below floor ($${Math.round(token.marketCapUsd).toLocaleString()} < $8,000)`);
  }
  if (token.marketCapUsd > 0 && liqMcRatioPct < minLiqMcRatioPct) {
    reasons.push(`Ratio Liq/MC trop faible (${liqMcRatioPct.toFixed(1)}% < ${minLiqMcRatioPct}% : risque slippage/wash)`);
  }
  if (isTokenMigratedPool(token) && token.marketCapUsd > 0 && liqMcRatioPct > 115) {
    reasons.push(`Ratio Liq/MC anormal (${liqMcRatioPct.toFixed(0)}% > 115% : pool déséquilibrée / wash trap)`);
  }
  if (token.buys5m < 8 && token.kolSignals.length === 0) {
    reasons.push(`Activité acheteuse insuffisante (${token.buys5m} buys/5m < 8)`);
  } else if (token.sells5m >= 5 && bsRatio < minBsRatio) {
    reasons.push(`Pression acheteuse insuffisante (B/S ${bsRatio.toFixed(2)}x < ${minBsRatio.toFixed(2)}x)`);
  }
  if (typeof token.priceChange5mPct === 'number' && token.priceChange5mPct <= -25) {
    reasons.push(`Chute 5m brutale (${token.priceChange5mPct.toFixed(1)}% <= -25%)`);
  }
  if (typeof token.priceChange5mPct === 'number' && token.priceChange5mPct >= 120 && token.kolSignals.length < 2) {
    reasons.push(`Extension 5m parabolique (+${token.priceChange5mPct.toFixed(0)}% >= +120% — anti-chasing)`);
  } else if (
    typeof token.priceChange5mPct === 'number' &&
    token.priceChange5mPct >= 65 &&
    token.sells5m > 0 &&
    bsRatio < 1.5
  ) {
    reasons.push(
      `Essoufflement après hausse 5m (+${token.priceChange5mPct.toFixed(0)}% · B/S ${bsRatio.toFixed(2)}x < 1.50x)`
    );
  }
  if (token.agentScore < config.minScore) {
    reasons.push(`Agent score ${token.agentScore.toFixed(0)} < ${config.minScore} threshold`);
  }

  const conviction = classifyConvictionTier(
    token,
    config,
    effectiveNarrativeScore ?? token.narrativeScore
  );
  const capPct = conviction.allocationPct > 0 ? conviction.allocationPct : Math.min(25, Math.max(1, config.maxPositionPct));
  const targetSol = Number((metrics.solBalance * (capPct / 100)).toFixed(4));
  const execCost = computeRealisticExecutionCost({
    solAmount: targetSol,
    liquidityUsd: token.liquidityUsd,
    side: 'BUY',
    solPriceUsd,
  });
  const maxAllowedDragPct = strictTerminal && isBondingCurveStage ? 18 : 14;

  if (targetSol < 0.025) {
    reasons.push(`Ticket trop petit (${targetSol.toFixed(4)} SOL < 0.025 SOL : mangé par les frais Jito)`);
  } else if (execCost.roundTripDragPct > maxAllowedDragPct) {
    reasons.push(`Friction aller-retour excessive (${execCost.roundTripDragPct.toFixed(1)}% > ${maxAllowedDragPct}%)`);
  }

  const hierarchy = computeCapitalHierarchy(
    {
      solBalance: metrics.solBalance,
      availableSol: metrics.availableSol,
      lockedSol: metrics.lockedSol ?? Math.max(0, metrics.solBalance - metrics.availableSol),
    },
    config
  );

  if (hierarchy.deployableSol < targetSol || metrics.availableSol < targetSol || targetSol <= execCost.totalFeeSol * 2) {
    reasons.push(
      `Reserve Floor ${hierarchy.reserveFloorPct}% protected (${hierarchy.deployableSol.toFixed(4)} SOL deployable, need ${targetSol.toFixed(4)} SOL)`
    );
  }

  const botStopLossPct = computeBotDynamicStopLoss(token, config);
  const approved = reasons.length === 0 && conviction.tier !== 'REJECTED';

  return {
    approved,
    reasons,
    allocatedSol: approved ? targetSol : 0,
    allocationPct: approved ? capPct : 0,
    convictionTier: approved ? conviction.tier : 'REJECTED',
    botStopLossPct,
  };
}

export interface ExitAction {
  type: 'NONE' | 'TP1_PARTIAL' | 'TP2_RUNNER' | 'BREAKEVEN_STOP' | 'BOT_STOP_LOSS' | 'TIME_STOP';
  sellFraction: number;
  reason: string;
}

export function evaluatePositionExits(
  pos: ActivePosition,
  currentPriceUsd: number,
  currentMcUsd: number,
  nowMs: number,
  config: TraderConfig
): ExitAction {
  if (pos.entryPriceUsd <= 0 || currentPriceUsd <= 0) {
    return { type: 'NONE', sellFraction: 0, reason: '' };
  }

  const multiple = currentPriceUsd / pos.entryPriceUsd;
  const pnlPct = (multiple - 1) * 100;
  const ageMinutes = Math.max(0, (nowMs - pos.openedAt) / 60000);

  const tp1Mult = pos.tp1Multiple && pos.tp1Multiple >= 1.3 ? pos.tp1Multiple : config.tp1Multiple;
  const baseTp2Mc = pos.tp2TargetMcUsd && pos.tp2TargetMcUsd >= 15_000 ? pos.tp2TargetMcUsd : config.tp2TargetMcUsd;
  const timeStopMins = pos.timeStopMinutes && pos.timeStopMinutes >= 2 ? pos.timeStopMinutes : config.timeStopMinutes;

  // 1. TP1 Palier (de-risk initial stake quickly before runner phase) always fires first unless instant 5x+ moonshot
  if (!pos.tp1Hit && multiple >= tp1Mult && multiple < 5.0) {
    const fraction = Math.min(0.9, Math.max(0.1, config.tp1SellPct / 100));
    return {
      type: 'TP1_PARTIAL',
      sellFraction: fraction,
      reason: `TP1 Palier (${multiple.toFixed(2)}x · De-risk ${Math.round(fraction * 100)}%)`,
    };
  }

  // 2. TP2 Runner ($55k-$60k+ MC target scaled >= 2.5x entry MC; ne coupe plus les moonshots à 5x prématurément)
  const effectiveTp2McUsd =
    pos.entryMcUsd > 0
      ? Math.max(baseTp2Mc, pos.entryMcUsd * 2.5)
      : baseTp2Mc;
  if ((currentMcUsd >= effectiveTp2McUsd && multiple >= 1.35) || multiple >= 20.0) {
    return {
      type: 'TP2_RUNNER',
      sellFraction: 1.0,
      reason: `TP2 Target Reached ($${Math.round(currentMcUsd / 1000)}k MC · ${multiple.toFixed(2)}x)`,
    };
  }

  // 3. Post-TP1 Protections: never let a de-risked runner round-trip into a deep loss
  if (pos.tp1Hit) {
    const peakPnl = pos.peakPnlPct ?? pnlPct;
    // 3a. Peak-giveback profit lock adaptatif : 52% dès +95%, 58% sous +350%, puis 72% au-dessus pour sécuriser les gros runners
    const givebackKeepRatio = peakPnl >= 350 ? 0.72 : peakPnl >= 160 ? 0.58 : 0.52;
    if (peakPnl >= 95 && pnlPct <= peakPnl * givebackKeepRatio && multiple > 1.16) {
      return {
        type: 'TP2_RUNNER',
        sellFraction: 1.0,
        reason: `Runner Profit Lock (+${pnlPct.toFixed(1)}% après pic +${peakPnl.toFixed(0)}%)`,
      };
    }
    // 3b. Hard Breakeven Shield (+12% raw price buffer covers exit AMM slippage, 1% DEX fee & Jito tip on moonbag)
    if (multiple <= 1.12) {
      return {
        type: 'BREAKEVEN_STOP',
        sellFraction: 1.0,
        reason: `Post-TP1 Breakeven Shield (${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(1)}% · Moonbag sécurisé)`,
      };
    }
    // 3c. Stagnant runner cleanup after 2.5x timeStopMinutes
    if (ageMinutes >= timeStopMins * 2.5 && multiple < 1.45) {
      return {
        type: 'TIME_STOP',
        sellFraction: 1.0,
        reason: `Runner Time-Stop ${Math.round(timeStopMins * 2.5)}m (+${pnlPct.toFixed(1)}%)`,
      };
    }
  }

  // 4. Bot Dynamic Stop Loss
  if (pnlPct <= pos.botStopLossPct) {
    return {
      type: 'BOT_STOP_LOSS',
      sellFraction: 1.0,
      reason: `Bot Dynamic SL (${pnlPct.toFixed(1)}% <= ${pos.botStopLossPct}%)`,
    };
  }

  // 5. Early Bleed Cut (if bleeding <= -14% past 55% of timeStop without any TP1, exit before deeper rug)
  const earlyBleedMins = Math.max(3, Math.round(timeStopMins * 0.55));
  if (!pos.tp1Hit && ageMinutes >= earlyBleedMins && pnlPct <= -14) {
    return {
      type: 'TIME_STOP',
      sellFraction: 1.0,
      reason: `Early Bleed Cut ${earlyBleedMins}m (${pnlPct.toFixed(1)}% <= -14%)`,
    };
  }

  // 6. Ultra-early Momentum Time-Stop (if stagnant after timeStopMinutes)
  if (!pos.tp1Hit && ageMinutes >= timeStopMins && pnlPct < 15) {
    return {
      type: 'TIME_STOP',
      sellFraction: 1.0,
      reason: `Time-Stop ${timeStopMins}m (No momentum: ${pnlPct.toFixed(1)}%)`,
    };
  }

  return { type: 'NONE', sellFraction: 0, reason: '' };
}

export function evaluateDeadPoolRugExit(
  pos: ActivePosition,
  live: { priceUsd: number; liquidityUsd: number } | undefined,
  nowMs: number
): { triggered: boolean; forcedPriceUsd: number; reason: string } {
  const heldMinutes = (nowMs - pos.openedAt) / 60_000;
  if (live && live.liquidityUsd > 0 && live.liquidityUsd < 400 && heldMinutes >= 2) {
    const panicPrice = live.priceUsd > 0 ? Math.min(live.priceUsd, pos.entryPriceUsd * 0.12) : pos.entryPriceUsd * 0.08;
    return {
      triggered: true,
      forcedPriceUsd: panicPrice,
      reason: `RUG_DEAD_POOL (Liquidité tombée à $${Math.round(live.liquidityUsd)})`,
    };
  }
  if ((!live || live.priceUsd <= 0) && (pos.stalePriceMisses ?? 0) >= 4 && heldMinutes >= 4) {
    return {
      triggered: true,
      forcedPriceUsd: pos.entryPriceUsd * 0.08,
      reason: 'RUG_DEAD_POOL (Pool disparu / sans cotation > 4 cycles)',
    };
  }
  return { triggered: false, forcedPriceUsd: live?.priceUsd ?? pos.currentPriceUsd, reason: '' };
}

export function analyzeCopytradeWallet(
  address: string,
  label: string,
  samples: WalletTradeSample[],
  source: 'live-rpc' | 'local-index' = 'local-index'
): WalletAnalysis {
  if (samples.length === 0) {
    return {
      address,
      label,
      source,
      totalTrades: 0,
      winratePct: 0,
      realizedPnlSol: 0,
      medianHoldSeconds: 0,
      avgBuySol: 0,
      rugRatePct: 0,
      copyabilityScore: 0,
      verdict: 'WATCHLIST',
      verdictReason: 'No recent swap history available for this wallet.',
      recentTrades: [],
    };
  }

  let wins = 0;
  let rugs = 0;
  let totalPnlSol = 0;
  let totalBuySol = 0;
  const holds: number[] = [];

  for (const s of samples) {
    const pnl = s.sellSol - s.buySol;
    totalPnlSol += pnl;
    totalBuySol += s.buySol;
    if (pnl > 0) wins += 1;
    if (s.isRug) rugs += 1;
    holds.push(s.holdSeconds);
  }

  holds.sort((a, b) => a - b);
  const mid = Math.floor(holds.length / 2);
  const medianHoldSeconds =
    holds.length % 2 === 0 ? Math.round((holds[mid - 1] + holds[mid]) / 2) : Math.round(holds[mid]);

  const winratePct = Number(((wins / samples.length) * 100).toFixed(1));
  const rugRatePct = Number(((rugs / samples.length) * 100).toFixed(1));
  const avgBuySol = Number((totalBuySol / samples.length).toFixed(2));
  const realizedPnlSol = Number(totalPnlSol.toFixed(3));

  // Farmers dump on followers in < 45 seconds
  let verdict: WalletAnalysis['verdict'] = 'WATCHLIST';
  let verdictReason = 'Moderate edge; keep on observation before allocating copytrade weight.';

  let score = 40;
  score += Math.min(30, winratePct * 0.45);
  score += realizedPnlSol > 0 ? Math.min(20, realizedPnlSol * 2) : -15;
  score -= rugRatePct * 0.4;
  if (medianHoldSeconds < 45) {
    score -= 35;
    verdict = 'FARMER';
    verdictReason = `Median hold ${medianHoldSeconds}s (< 45s): likely farming copytraders on entry spikes.`;
  } else if (winratePct >= 45 && realizedPnlSol > 0 && medianHoldSeconds >= 60) {
    score += 15;
    verdict = 'TIER_1_COPIABLE';
    verdictReason = `Healthy ${medianHoldSeconds}s median hold with ${winratePct}% winrate and +${realizedPnlSol} SOL realized.`;
  }

  const copyabilityScore = Math.max(0, Math.min(100, Math.round(score)));

  return {
    address,
    label,
    source,
    totalTrades: samples.length,
    winratePct,
    realizedPnlSol,
    medianHoldSeconds,
    avgBuySol,
    rugRatePct,
    copyabilityScore,
    verdict,
    verdictReason,
    recentTrades: samples,
  };
}

export function computePortfolioMetrics(
  trades: TradeRecord[],
  positions: ActivePosition[],
  config: TraderConfig,
  todayPrefix: string
): PortfolioMetrics {
  let totalPnlSol = 0;
  let totalBuyFeesSol = 0;
  let dailyPnlSol = 0;
  let wins = 0;
  let closedCount = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let equity = config.initialCapitalSol;
  let peak = config.initialCapitalSol;
  let maxDdPct = 0;

  for (const t of trades) {
    if (t.action === 'SELL') {
      // SELL.pnlSol is already net realized PnL after exit Jito tip
      closedCount += 1;
      const netPnl = t.pnlSol || 0;
      totalPnlSol += netPnl;
      if (t.timestamp.startsWith(todayPrefix)) {
        dailyPnlSol += netPnl;
      }
      if (netPnl > 0) {
        wins += 1;
        grossProfit += netPnl;
      } else if (netPnl < 0) {
        grossLoss += Math.abs(netPnl);
      }
      equity += netPnl;
      if (equity > peak) peak = equity;
      const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
      if (dd > maxDdPct) maxDdPct = dd;
    } else if (t.action === 'BUY') {
      const buyFee = t.feesSol || 0;
      totalBuyFeesSol += buyFee;
      equity -= buyFee;
      if (t.timestamp.startsWith(todayPrefix)) {
        dailyPnlSol -= buyFee;
      }
    }
  }

  const netTotalPnlSol = totalPnlSol - totalBuyFeesSol;
  const lockedSol = positions.reduce((sum, p) => sum + (p.remainingSol || 0), 0);
  const solBalance = Math.max(0, config.initialCapitalSol + netTotalPnlSol);
  const availableSol = Math.max(0, solBalance - lockedSol);
  const dailyDrawdownPct =
    config.initialCapitalSol > 0 ? Number(((dailyPnlSol / config.initialCapitalSol) * 100).toFixed(2)) : 0;

  return {
    solBalance: Number(solBalance.toFixed(4)),
    availableSol: Number(availableSol.toFixed(4)),
    lockedSol: Number(lockedSol.toFixed(4)),
    totalPnlSol: Number(netTotalPnlSol.toFixed(4)),
    totalPnlPct: Number(((netTotalPnlSol / config.initialCapitalSol) * 100).toFixed(2)),
    dailyPnlSol: Number(dailyPnlSol.toFixed(4)),
    dailyDrawdownPct,
    dailyKillSwitchTriggered: dailyDrawdownPct <= config.dailyKillSwitchPct,
    winratePct: closedCount > 0 ? Number(((wins / closedCount) * 100).toFixed(1)) : 0,
    profitFactor:
      grossLoss > 0
        ? Number((grossProfit / grossLoss).toFixed(2))
        : grossProfit > 0
          ? 99.0
          : 0,
    maxDrawdownPct: Number(maxDdPct.toFixed(2)),
    closedTradesCount: closedCount,
    activePositionsCount: positions.length,
  };
}

export interface WalletTradeEvent {
  id: string;
  walletAddress: string;
  walletName: string;
  side: 'BUY' | 'SELL';
  solAmount: number;
  mint: string;
  ticker: string;
  mcUsd: number;
  ageMinutes: number;
  timestamp: string;
  isTier1: boolean;
}

export interface ImportedWalletEntry {
  address: string;
  name: string;
}

export function parseTrackedWalletsImport(rawText: string): {
  imported: ImportedWalletEntry[];
  skipped: number;
  evmSkipped: number;
} {
  const trimmed = rawText.trim();
  if (!trimmed) return { imported: [], skipped: 0, evmSkipped: 0 };

  const seen = new Set<string>();
  const imported: ImportedWalletEntry[] = [];
  let skipped = 0;
  let evmSkipped = 0;

  const isValidSolAddress = (addr: string) =>
    /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr.trim());
  const isEvmAddress = (addr: string) => /^0x[a-fA-F0-9]{40}$/.test(addr.trim());

  // 1. Try JSON array or object (Padre / Axiom / GMGN / BullX export)
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { wallets?: unknown[] }).wallets)
          ? (parsed as { wallets: unknown[] }).wallets
          : [parsed];

      for (const item of list) {
        if (!item || typeof item !== 'object') {
          skipped += 1;
          continue;
        }
        const rec = item as Record<string, unknown>;
        const rawAddr = String(
          rec.address || rec.wallet || rec.trackedWalletAddress || rec.pubkey || ''
        ).trim();
        const rawName = String(rec.name || rec.label || rec.twitter || '').trim();
        if (isEvmAddress(rawAddr)) {
          evmSkipped += 1;
          skipped += 1;
          continue;
        }
        if (!isValidSolAddress(rawAddr)) {
          skipped += 1;
          continue;
        }
        if (!seen.has(rawAddr)) {
          seen.add(rawAddr);
          imported.push({
            address: rawAddr,
            name: rawName || `${rawAddr.slice(0, 4)}...${rawAddr.slice(-4)}`,
          });
        }
      }
      return { imported, skipped, evmSkipped };
    } catch {
      // Fall through to line-by-line parser
    }
  }

  // 2. Line-by-line CSV / space / colon separated parser
  const lines = trimmed.split(/\r?\n/);
  for (const line of lines) {
    const clean = line.trim();
    if (!clean || clean.startsWith('#')) continue;
    const parts = clean.split(/[,;\t|]+|\s+/).filter(Boolean);
    if (parts.length === 0) continue;

    if (isEvmAddress(parts[0]) || (parts.length > 1 && isEvmAddress(parts[1]))) {
      evmSkipped += 1;
      skipped += 1;
      continue;
    }

    // Support either "address,name" or "name,address"
    const firstIsAddr = isValidSolAddress(parts[0]);
    const secondIsAddr = parts.length > 1 && isValidSolAddress(parts[1]);

    if (!firstIsAddr && !secondIsAddr) {
      skipped += 1;
      continue;
    }

    const address = firstIsAddr ? parts[0].trim() : parts[1].trim();
    const restParts = firstIsAddr ? parts.slice(1) : [parts[0], ...parts.slice(2)];
    const name = restParts.join(' ').trim() || `${address.slice(0, 4)}...${address.slice(-4)}`;

    if (!seen.has(address)) {
      seen.add(address);
      imported.push({ address, name });
    }
  }

  return { imported, skipped, evmSkipped };
}

export type AgentRoleId = 'scout' | 'chain' | 'narrative' | 'risk' | 'executor';

export interface AgentCheckItem {
  label: string;
  actual: string;
  target: string;
  passed: boolean;
}

export interface AgentStepReport {
  agentId: AgentRoleId;
  agentName: string;
  roleTitle: string;
  verdict: 'PASS' | 'VETO' | 'INFO';
  summary: string;
  metric: string;
  checks?: AgentCheckItem[];
}

export interface SquadCycleReport {
  id: string;
  timestamp: string;
  mint: string;
  ticker: string;
  mcUsd: number;
  ageMinutes: number;
  provider: string;
  convictionTier: ConvictionTier;
  allocationPct: number;
  xMentions5m: number;
  xCaPosted: boolean;
  outcome: 'PAPER_BUY' | 'VETOED' | 'TP1_CASH_OUT' | 'TP2_CASH_OUT' | 'SL_EXIT';
  allocatedSol: number;
  steps: AgentStepReport[];
}

export function evaluateFiveAgentSquad(
  token: TrenchToken,
  config: TraderConfig,
  metrics: Pick<PortfolioMetrics, 'solBalance' | 'availableSol' | 'dailyDrawdownPct'> & {
    activePositionsCount?: number;
    lockedSol?: number;
  },
  alreadyOpen: boolean,
  narrativeOverride?: { provider: string; strength: number; shill: boolean; summary: string },
  solPriceUsd?: number
): {
  approved: boolean;
  allocatedSol: number;
  allocationPct: number;
  convictionTier: ConvictionTier;
  botStopLossPct: number;
  steps: AgentStepReport[];
} {
  const effectiveNarrativeScore = narrativeOverride
    ? narrativeOverride.shill
      ? Math.min(12, narrativeOverride.strength)
      : Math.max(narrativeOverride.strength, Math.round(token.narrativeScore * 0.85))
    : token.narrativeScore;
  const filters = cloneTerminalFilters(config.terminalFilters);
  const strictTerminal = filters.strictOnly !== false;
  const stageCheck = classifyTerminalToken(token, filters);

  const scoutPass = strictTerminal
    ? stageCheck.matched
    : token.ageMinutes <= config.maxTokenAgeMinutes && token.marketCapUsd >= 8000;
  const kolNames = token.kolSignals.map((k) => k.name).slice(0, 3).join(', ') || `${token.buys5m} buys/5m`;
  const j7Count = token.kolSignals.filter((k) => k.fromJ7Tracker).length;

  const isBondingCurveStage = stageCheck.stage === 'NEW' || stageCheck.stage === 'SOON';
  const configuredMinLiq = config.minLiquidityUsd ?? 4000;
  const minLiq =
    strictTerminal && configuredMinLiq <= 4000
      ? isBondingCurveStage
        ? Math.min(configuredMinLiq, 1500)
        : stageCheck.stage === 'MIGRATED'
          ? Math.min(configuredMinLiq, 2500)
          : configuredMinLiq
      : configuredMinLiq;
  const devOk =
    stageCheck.stage !== 'SOON' || (token.devHoldingPct ?? 0) <= filters.soon.maxDevHoldingPct;
  const snipersOk =
    stageCheck.stage !== 'SOON' || (token.snipersHoldingPct ?? 0) <= filters.soon.maxSnipersHoldingPct;
  const bundlesPctOk =
    stageCheck.stage !== 'SOON' ||
    (token.bundlesHoldingPct ?? (token.bundledWallets >= 4 ? 40 : 0)) <= filters.soon.maxBundlesHoldingPct;

  const hasUnlockedLp =
    token.lpUnlocked === true ||
    (isTokenMigratedPool(token) && typeof token.lpLockedPct === 'number' && token.lpLockedPct < 80);
  const squadLiqMcRatioPct =
    token.marketCapUsd > 0 ? (token.liquidityUsd / token.marketCapUsd) * 100 : 0;
  const abnormalWashRatio = isTokenMigratedPool(token) && token.marketCapUsd > 0 && squadLiqMcRatioPct > 115;

  const chainPass =
    token.rugChecked === true &&
    !token.rugged &&
    !(token.rugDangerRisks && token.rugDangerRisks.length > 0) &&
    !hasUnlockedLp &&
    !abnormalWashRatio &&
    !token.mintAuthorityActive &&
    !token.freezeAuthorityActive &&
    token.top10HoldersPct <= (config.maxTop10Pct ?? 25) &&
    token.bundledWallets < 4 &&
    devOk &&
    snipersOk &&
    bundlesPctOk &&
    token.liquidityUsd >= minLiq;

  const hasOfficialX = token.twitterPulse?.hasOfficialX ?? (token.twitterPulse?.caPosted ?? effectiveNarrativeScore >= 20);
  const boostsActive = token.twitterPulse?.boostsActive ?? 0;
  const xMentions = token.twitterPulse?.mentions5m ?? (effectiveNarrativeScore >= 25 ? 38 : 9);
  const isShill = narrativeOverride?.shill ?? false;
  const narrativePass = !isShill && effectiveNarrativeScore >= 18;

  const risk = evaluateRiskGuard(token, config, metrics, alreadyOpen, effectiveNarrativeScore, solPriceUsd);
  const riskPass = risk.approved;
  const allApproved = scoutPass && chainPass && narrativePass && riskPass;

  const targetMcFloor =
    stageCheck.stage === 'NEW'
      ? filters.newPairs.minMarketCapUsd
      : stageCheck.stage === 'SOON'
        ? filters.soon.minMarketCapUsd
        : filters.migrated.minMarketCapUsd;

  const steps: AgentStepReport[] = [
    {
      agentId: 'scout',
      agentName: '01. Trench Radar',
      roleTitle: strictTerminal ? 'New (<1m) · Soon (<45m) · Migrated' : 'Full New Trench <10m',
      verdict: scoutPass ? 'PASS' : 'VETO',
      metric: strictTerminal
        ? `${stageCheck.stage} · ${token.ageMinutes.toFixed(1)}m · $${(token.marketCapUsd / 1000).toFixed(1)}k`
        : `${token.ageMinutes.toFixed(1)}m · $${(token.marketCapUsd / 1000).toFixed(1)}k`,
      summary: scoutPass
        ? `Filtre Terminal [${stageCheck.stage}] validé : ${token.dexId || token.launchpad} (${token.ageMinutes.toFixed(1)}m) · ${kolNames}.`
        : strictTerminal
          ? `${stageCheck.summary}.`
          : `Hors fenêtre Full New Trench (${token.ageMinutes.toFixed(1)}m · $${(token.marketCapUsd / 1000).toFixed(1)}k MC).`,
      checks: strictTerminal
        ? [
            {
              label: 'Stage Terminal',
              actual: stageCheck.stage,
              target: 'NEW / SOON / MIGRATED',
              passed: stageCheck.matched,
            },
            {
              label: 'Market Cap',
              actual: `$${(token.marketCapUsd / 1000).toFixed(1)}k`,
              target: `>= $${(targetMcFloor / 1000).toFixed(1)}k`,
              passed: token.marketCapUsd >= targetMcFloor,
            },
            stageCheck.stage === 'MIGRATED'
              ? {
                  label: 'Total Fees',
                  actual: `${stageCheck.effectiveFeesSol.toFixed(2)} SOL`,
                  target: `>= ${filters.migrated.minTotalFeesSol} SOL`,
                  passed: stageCheck.effectiveFeesSol >= filters.migrated.minTotalFeesSol,
                }
              : {
                  label: 'Volume',
                  actual: `$${(stageCheck.effectiveVolumeUsd / 1000).toFixed(1)}k`,
                  target: `>= $${(
                    (stageCheck.stage === 'NEW'
                      ? filters.newPairs.minVolumeUsd
                      : filters.soon.minVolumeUsd) / 1000
                  ).toFixed(1)}k`,
                  passed:
                    stageCheck.effectiveVolumeUsd >=
                    (stageCheck.stage === 'NEW'
                      ? filters.newPairs.minVolumeUsd
                      : filters.soon.minVolumeUsd),
                },
          ]
        : [
            { label: 'Âge Live', actual: `${token.ageMinutes.toFixed(1)}m`, target: `<= ${config.maxTokenAgeMinutes}m`, passed: token.ageMinutes <= config.maxTokenAgeMinutes },
            { label: 'Market Cap', actual: `$${(token.marketCapUsd / 1000).toFixed(1)}k`, target: '>= $8k', passed: token.marketCapUsd >= 8000 },
            { label: 'Flux 5m', actual: `${token.buys5m}B / ${token.sells5m}S`, target: '>= 5 buys', passed: token.buys5m >= 5 || token.kolSignals.length >= 1 },
          ],
    },
    {
      agentId: 'chain',
      agentName: '02. Chain X-Ray',
      roleTitle: 'Anti-Bundle · LP Lock · Top10',
      verdict: chainPass ? 'PASS' : 'VETO',
      metric:
        token.rugChecked !== true
          ? 'RugCheck requis'
          : hasUnlockedLp
            ? `LP UNLOCKED (${token.lpLockedPct ?? 0}%)`
            : `Top10 ${token.top10HoldersPct}% · Dev ${(token.devHoldingPct ?? 0).toFixed(1)}% · Bund ${(token.bundlesHoldingPct ?? 0).toFixed(1)}%`,
      summary: chainPass
        ? `Contrat sain : Mint/Freeze révoqués, LP sûre, Top10 ${token.top10HoldersPct}%, Dev ${(token.devHoldingPct ?? 0).toFixed(1)}%, liquidité $${Math.round(token.liquidityUsd / 1000)}k.`
        : token.rugChecked !== true
          ? `RugCheck manquant ou incomplet : audit contrat requis avant toute entrée (Liq $${Math.round(token.liquidityUsd / 1000)}k).`
          : token.rugged
            ? `Token marqué RUGGED sur RugCheck : entrée bloquée.`
            : hasUnlockedLp
              ? `LP non verrouillée (${token.lpLockedPct ?? 0}%) sur ${token.dexId || 'pool'} : risque Rug Pull bloqué.`
              : abnormalWashRatio
                ? `Ratio Liq/MC anormal (${squadLiqMcRatioPct.toFixed(0)}% > 115%) : pool déséquilibrée / wash trap.`
                : `Risque structurel : ${token.bundledWallets} bundles · Top10 ${token.top10HoldersPct}% · Dev ${(token.devHoldingPct ?? 0).toFixed(1)}% · Liq $${Math.round(token.liquidityUsd / 1000)}k.`,
      checks: [
        { label: 'Mint / Freeze', actual: !token.mintAuthorityActive && !token.freezeAuthorityActive ? 'Révoqués' : 'Actifs', target: 'Révoqués', passed: !token.mintAuthorityActive && !token.freezeAuthorityActive },
        { label: 'LP / RugCheck', actual: token.rugged ? 'RUGGED' : hasUnlockedLp ? `Unlocked (${token.lpLockedPct ?? 0}%)` : typeof token.lpLockedPct === 'number' ? `Lock ${token.lpLockedPct}%` : 'OK', target: '>= 80% Lock', passed: !token.rugged && !hasUnlockedLp && !abnormalWashRatio },
        { label: 'Top 10 / Bund', actual: token.rugChecked !== true ? 'N/A' : `${token.top10HoldersPct.toFixed(1)}% / ${(token.bundlesHoldingPct ?? 0).toFixed(0)}%`, target: `<= ${config.maxTop10Pct ?? 25}% / ${filters.soon.maxBundlesHoldingPct}%`, passed: token.rugChecked === true && token.top10HoldersPct <= (config.maxTop10Pct ?? 25) && token.bundledWallets < 4 && devOk && bundlesPctOk },
      ],
    },
    {
      agentId: 'narrative',
      agentName: '03. Twitter & IA',
      roleTitle: narrativeOverride ? narrativeOverride.provider : 'X Social & Vélocité',
      verdict: narrativePass ? 'PASS' : 'VETO',
      metric: `${effectiveNarrativeScore}/45 pts · ${hasOfficialX ? 'X OK' : 'Sans X'}`,
      summary: narrativeOverride
        ? narrativeOverride.summary
        : token.twitterPulse?.catalystSummary ||
          (narrativePass
            ? `Traction vérifiée (${token.buys5m} achats/5m, ${hasOfficialX ? 'lien X officiel' : 'flux organique'}, ${j7Count} J7).`
            : `Signal narratif/social insuffisant (${effectiveNarrativeScore}/45 pts, ${xMentions} tx/act).`),
      checks: [
        { label: 'Lien X / Social', actual: hasOfficialX ? 'Vérifié' : 'Absent', target: 'X ou Flux', passed: hasOfficialX || token.buys5m >= 15 },
        { label: 'Narratif', actual: `${effectiveNarrativeScore}/45`, target: '>= 18/45', passed: effectiveNarrativeScore >= 18 },
        { label: 'Boosts / KOL', actual: `${boostsActive}B / ${token.kolSignals.length}K`, target: 'Organique', passed: !isShill },
      ],
    },
    {
      agentId: 'risk',
      agentName: '04. Capital & Risk',
      roleTitle: `Réserve ${config.reserveFloorPct ?? 50}% · Tiers`,
      verdict: riskPass ? 'PASS' : 'VETO',
      metric: riskPass
        ? `${risk.convictionTier.replace('_', ' ')} (${risk.allocationPct}%) · ${risk.allocatedSol.toFixed(3)} SOL`
        : 'BLOQUÉ',
      summary: riskPass
        ? `Sizing ${risk.convictionTier.replace('_', ' ')} : ${risk.allocatedSol.toFixed(4)} SOL (${risk.allocationPct}% du capital), coffre ${config.reserveFloorPct ?? 50}% protégé, SL bot ${risk.botStopLossPct}%.`
        : `Veto Risk Guard : ${risk.reasons.join(' · ')}.`,
      checks: [
        { label: 'Palier', actual: riskPass ? `${risk.convictionTier.replace('_', ' ')} (${risk.allocationPct}%)` : 'Bloqué', target: '10% / 6% / 3%', passed: riskPass },
        { label: 'Bot SL', actual: `${risk.botStopLossPct}%`, target: '-15% à -40%', passed: true },
        { label: 'PnL Jour', actual: `${metrics.dailyDrawdownPct.toFixed(1)}%`, target: `> ${config.dailyKillSwitchPct}%`, passed: metrics.dailyDrawdownPct > config.dailyKillSwitchPct },
      ],
    },
    {
      agentId: 'executor',
      agentName: '05. Executor TP/SL',
      roleTitle: `TP1 ${config.tp1Multiple}x (${config.tp1SellPct}%) -> $${Math.round(config.tp2TargetMcUsd / 1000)}k+`,
      verdict: allApproved ? 'PASS' : 'VETO',
      metric: allApproved ? `BUY ${risk.allocatedSol.toFixed(3)} SOL` : 'NO TRADE',
      summary: allApproved
        ? `Paper Buy exécuté (${risk.allocatedSol.toFixed(4)} SOL). Cash-out 50% à ${config.tp1Multiple}x puis $${Math.round(config.tp2TargetMcUsd / 1000)}k+ MC, sans trailing stop.`
        : 'Aucune exécution : un agent amont a posé son veto.',
      checks: [
        { label: 'Palier TP1', actual: `${config.tp1Multiple}x (${config.tp1SellPct}%)`, target: 'Sécurise mise', passed: allApproved },
        { label: 'Palier TP2', actual: `$${Math.round(config.tp2TargetMcUsd / 1000)}k+ MC`, target: 'Runner exit', passed: allApproved },
        { label: 'Trailing', actual: 'Désactivé', target: 'Strict Non', passed: true },
      ],
    },
  ];

  return {
    approved: allApproved,
    allocatedSol: allApproved ? risk.allocatedSol : 0,
    allocationPct: allApproved ? risk.allocationPct : 0,
    convictionTier: allApproved ? risk.convictionTier : 'REJECTED',
    botStopLossPct: risk.botStopLossPct,
    steps,
  };
}



