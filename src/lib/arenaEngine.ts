import {
  classifyTerminalToken,
  cloneTerminalFilters,
  computeCapitalHierarchy,
  computeRealisticExecutionCost,
  isPumpEcosystemPool,
  isTokenMigratedPool,
  type ActivePosition,
  type AgentStepReport,
  type ConvictionTier,
  type PortfolioMetrics,
  type SquadCycleReport,
  type TerminalFiltersConfig,
  type TerminalStage,
  type TradeRecord,
  type TraderConfig,
  type TrenchToken,
} from './tradingEngine';

export type BotSlotId =
  | 'baseline'
  | 'ai_postmortem'
  | 'ai_terminal_veto'
  | 'ai_pump_free';

export interface BotCompetitorMeta {
  id: BotSlotId;
  shortName: string;
  name: string;
  modeLabel: string;
  description: string;
  usesAi: boolean;
  respectsTerminalFilters: boolean;
  hasPostMortem: boolean;
  colorHex: string;
}

export const BOT_COMPETITOR_IDS: BotSlotId[] = [
  'baseline',
  'ai_postmortem',
  'ai_terminal_veto',
  'ai_pump_free',
];

export const BOT_COMPETITORS: Record<BotSlotId, BotCompetitorMeta> = {
  baseline: {
    id: 'baseline',
    shortName: 'Bot 1 · Actuel',
    name: 'Bot 1 · Moteur Actuel (Quant Terminal)',
    modeLabel: 'Déterministe · Filtres Terminal',
    description:
      'Moteur témoin actuel : filtres Terminal stricts (New/Soon/Migrated Pump.fun/PumpSwap), RugCheck fail-closed et paliers TP/SL fixes sans veto IA.',
    usesAi: false,
    respectsTerminalFilters: true,
    hasPostMortem: false,
    colorHex: '#0f172a',
  },
  ai_postmortem: {
    id: 'ai_postmortem',
    shortName: 'Bot 2 · IA + Post-Mortem',
    name: 'Bot 2 · Décideur IA + Journal Post-Mortem',
    modeLabel: 'FreeLLMAPI · Mémoire Réflexive',
    description:
      'Mêmes filtres Terminal & anti-rug, piloté par FreeLLMAPI avec un journal post-mortem persistant : analyse chaque clôture et réinjecte ses leçons dans les trades suivants.',
    usesAi: true,
    respectsTerminalFilters: true,
    hasPostMortem: true,
    colorHex: '#2563eb',
  },
  ai_terminal_veto: {
    id: 'ai_terminal_veto',
    shortName: 'Bot 3 · Terminal + Veto IA',
    name: 'Bot 3 · Filtres Terminal + Veto & Sizing IA',
    modeLabel: 'FreeLLMAPI · Juge & Sizing',
    description:
      'Reçoit exactement les mêmes candidats Terminal validés que le Bot 1, puis FreeLLMAPI tranche en juge final (APPROVE/VETO, taille 2–10% et TP/SL adaptés).',
    usesAi: true,
    respectsTerminalFilters: true,
    hasPostMortem: false,
    colorHex: '#059669',
  },
  ai_pump_free: {
    id: 'ai_pump_free',
    shortName: 'Bot 4 · IA Libre Pump',
    name: 'Bot 4 · IA Libre Pump.fun / PumpSwap',
    modeLabel: 'FreeLLMAPI · Sans Fenêtre Terminal',
    description:
      'Évalue librement tout token Pump.fun / PumpSwap audité RugCheck sans restriction d’âge/MC/volume Terminal, avec journal post-mortem et protection anti-rug intacte.',
    usesAi: true,
    respectsTerminalFilters: false,
    hasPostMortem: true,
    colorHex: '#d97706',
  },
};

export interface PostMortemLesson {
  id: string;
  timestamp: string;
  botId: BotSlotId;
  mint: string;
  ticker: string;
  terminalStage?: TerminalStage;
  dexId?: string;
  entryMcUsd: number;
  exitMcUsd: number;
  holdSeconds: number;
  pnlSol: number;
  pnlPct: number;
  exitReason: string;
  outcome: 'WIN' | 'LOSS';
  cause: string;
  patternToAvoidOrRepeat: string;
  nextRule: string;
  provider: string;
}

export interface AiTradeDecision {
  approved: boolean;
  allocationPct: number;
  tp1Multiple: number;
  tp2TargetMcUsd: number;
  stopLossPct: number;
  timeStopMinutes: number;
  reasoning: string;
}

export interface ArenaBotSummary {
  botId: BotSlotId;
  meta: BotCompetitorMeta;
  status: 'ACTIVE' | 'PAUSED_API_LIMIT' | 'KILL_SWITCH' | 'PAUSED_USER';
  solBalance: number;
  unrealizedPnlSol: number;
  effectiveEquitySol: number;
  totalPnlSol: number;
  totalPnlPct: number;
  dailyDrawdownPct: number;
  winratePct: number;
  profitFactor: number;
  maxDrawdownPct: number;
  closedTradesCount: number;
  winsCount: number;
  lossesCount: number;
  totalBuysCount: number;
  activePositionsCount: number;
  totalFeesPaidSol: number;
  apiPausedCycles: number;
  apiPausedMinutesApprox: number;
  postMortemCount: number;
  lastDecisionNote: string | null;
  equityHistory: Array<{ time: string; balanceSol: number; pnlPct: number }>;
  recentLessons: PostMortemLesson[];
  metrics: PortfolioMetrics;
  positions: ActivePosition[];
  trades: TradeRecord[];
  rejectedCount: number;
}

export function isBotCompetitorId(val: string | undefined | null): val is BotSlotId {
  return (
    val === 'baseline' ||
    val === 'ai_postmortem' ||
    val === 'ai_terminal_veto' ||
    val === 'ai_pump_free'
  );
}

export function parseAiArenaDecision(
  rawText: string,
  config: TraderConfig
): AiTradeDecision | null {
  try {
    let cleaned = (rawText || '').trim();
    const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence?.[1]) {
      cleaned = fence[1].trim();
    } else {
      const a = cleaned.indexOf('{');
      const b = cleaned.lastIndexOf('}');
      if (a !== -1 && b > a) {
        cleaned = cleaned.slice(a, b + 1);
      }
    }

    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    if (typeof parsed !== 'object' || parsed === null) return null;

    const rawVerdict = String(parsed.decision ?? parsed.verdict ?? '').trim().toUpperCase();
    const approved =
      typeof parsed.approved === 'boolean'
        ? parsed.approved
        : rawVerdict === 'BUY' || rawVerdict === 'APPROVE';

    const clamp = (val: unknown, min: number, max: number, fallback: number) => {
      const n = Number(val);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
    };

    const maxAlloc = Math.min(10, Math.max(2, config.maxPositionPct || 10));
    const allocationPct = Number(clamp(parsed.allocationPct ?? parsed.sizePct, 2, maxAlloc, 5).toFixed(1));
    const tp1Multiple = Number(clamp(parsed.tp1Multiple, 1.5, 4.0, config.tp1Multiple).toFixed(2));
    const tp2TargetMcUsd = Math.round(
      clamp(parsed.tp2TargetMcUsd, 25_000, 350_000, config.tp2TargetMcUsd)
    );
    const stopLossPct = Math.round(clamp(parsed.stopLossPct, -40, -15, -26));
    const timeStopMinutes = Math.round(
      clamp(parsed.timeStopMinutes, 4, 15, config.timeStopMinutes)
    );

    const reasoning =
      typeof parsed.reasoning === 'string' && parsed.reasoning.trim()
        ? parsed.reasoning.trim().slice(0, 280)
        : typeof parsed.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim().slice(0, 280)
          : approved
            ? 'Entrée validée par FreeLLMAPI.'
            : 'Veto FreeLLMAPI : ratio risque/rendement insuffisant.';

    return {
      approved,
      allocationPct,
      tp1Multiple,
      tp2TargetMcUsd,
      stopLossPct,
      timeStopMinutes,
      reasoning,
    };
  } catch {
    return null;
  }
}

export function parseAiPostMortemLesson(
  rawText: string,
  context: {
    botId: BotSlotId;
    mint: string;
    ticker: string;
    terminalStage?: TerminalStage;
    dexId?: string;
    entryMcUsd: number;
    exitMcUsd: number;
    holdSeconds: number;
    pnlSol: number;
    pnlPct: number;
    exitReason: string;
    provider: string;
  }
): PostMortemLesson {
  const outcome: 'WIN' | 'LOSS' = context.pnlSol > 0 ? 'WIN' : 'LOSS';
  let cause =
    outcome === 'WIN'
      ? `Sortie gagnante (${context.exitReason}) sur momentum ${context.terminalStage || 'Pump'}.`
      : `Perte (${context.exitReason}) après ${Math.round(context.holdSeconds)}s : pression vendeuse ou fausse cassure.`;
  let pattern =
    outcome === 'WIN'
      ? `MC entrée $${Math.round(context.entryMcUsd).toLocaleString()} -> sortie $${Math.round(context.exitMcUsd).toLocaleString()}`
      : `Entrée à $${Math.round(context.entryMcUsd).toLocaleString()} MC sur ${context.dexId || 'pump'}`;
  let nextRule =
    outcome === 'WIN'
      ? 'Reproduire ce profil de vélocité achat/vente.'
      : 'Exiger plus de pression acheteuse ou réduire la taille sur setup similaire.';

  try {
    let cleaned = (rawText || '').trim();
    const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence?.[1]) cleaned = fence[1].trim();
    else {
      const a = cleaned.indexOf('{');
      const b = cleaned.lastIndexOf('}');
      if (a !== -1 && b > a) cleaned = cleaned.slice(a, b + 1);
    }
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    if (typeof parsed.cause === 'string' && parsed.cause.trim()) {
      cause = parsed.cause.trim().slice(0, 220);
    }
    if (typeof parsed.pattern === 'string' && parsed.pattern.trim()) {
      pattern = parsed.pattern.trim().slice(0, 180);
    }
    if (typeof parsed.nextRule === 'string' && parsed.nextRule.trim()) {
      nextRule = parsed.nextRule.trim().slice(0, 220);
    }
  } catch {
    // Keep structured deterministic fallback summary
  }

  return {
    id: `pm-${context.botId}-${Date.now()}-${context.mint.slice(0, 4)}`,
    timestamp: new Date().toISOString(),
    botId: context.botId,
    mint: context.mint,
    ticker: context.ticker,
    terminalStage: context.terminalStage,
    dexId: context.dexId,
    entryMcUsd: context.entryMcUsd,
    exitMcUsd: context.exitMcUsd,
    holdSeconds: Math.max(0, Math.round(context.holdSeconds)),
    pnlSol: context.pnlSol,
    pnlPct: context.pnlPct,
    exitReason: context.exitReason,
    outcome,
    cause,
    patternToAvoidOrRepeat: pattern,
    nextRule,
    provider: context.provider,
  };
}

export function evaluateAiBotPreSafetyGate(params: {
  botId: BotSlotId;
  token: TrenchToken;
  config: TraderConfig;
  metrics: Pick<PortfolioMetrics, 'solBalance' | 'availableSol' | 'dailyDrawdownPct'> & {
    activePositionsCount?: number;
    lockedSol?: number;
  };
  alreadyOpen: boolean;
  respectsTerminalFilters: boolean;
}): {
  passed: boolean;
  reasons: string[];
  stage: TerminalStage;
} {
  const { token, config, metrics, alreadyOpen, respectsTerminalFilters } = params;
  const reasons: string[] = [];
  const filters: TerminalFiltersConfig = cloneTerminalFilters(config.terminalFilters);
  const stageCheck = classifyTerminalToken(token, filters);

  if (config.botPaused) {
    reasons.push('Bot pausé (Kill Switch actif)');
  }
  if (metrics.dailyDrawdownPct <= config.dailyKillSwitchPct) {
    reasons.push(
      `Kill Switch journalier (${metrics.dailyDrawdownPct.toFixed(1)}% <= ${config.dailyKillSwitchPct}%)`
    );
  }
  if (alreadyOpen) {
    reasons.push('Position déjà ouverte sur ce mint');
  }
  const maxOpen = Math.max(1, config.maxOpenPositions ?? 4);
  if ((metrics.activePositionsCount ?? 0) >= maxOpen) {
    reasons.push(`Max positions ouvertes (${metrics.activePositionsCount}/${maxOpen})`);
  }

  if (filters.hideMayhemMode && token.mayhemMode) {
    reasons.push('Mayhem mode masqué');
  }
  if (!isPumpEcosystemPool(token)) {
    reasons.push(`Hors écosystème Pump.fun / PumpSwap (${token.dexId || token.launchpad})`);
  }
  if (
    isTokenMigratedPool(token) &&
    filters.migrated.maxMarketCapUsd > 0 &&
    token.marketCapUsd > filters.migrated.maxMarketCapUsd
  ) {
    reasons.push(
      `MC $${Math.round(token.marketCapUsd).toLocaleString()} > $${filters.migrated.maxMarketCapUsd.toLocaleString()} max`
    );
  }

  if (respectsTerminalFilters && !stageCheck.matched) {
    reasons.push(`Hors filtres Terminal (${stageCheck.reasons.join(' · ')})`);
  }

  // Non-negotiable fail-closed anti-rug safety floor (even for Bot 4 AI Libre)
  if (token.mintAuthorityActive) reasons.push('Mint authority active');
  if (token.freezeAuthorityActive) reasons.push('Freeze authority active');
  if (token.rugChecked !== true) {
    reasons.push('RugCheck manquant ou incomplet (fail-closed)');
  }
  if (token.rugged === true) reasons.push('Marqué RUGGED sur RugCheck');
  const hasUnlockedLp =
    token.lpUnlocked === true ||
    (isTokenMigratedPool(token) &&
      typeof token.lpLockedPct === 'number' &&
      token.lpLockedPct < 80);
  if (hasUnlockedLp) {
    reasons.push(
      `LP non verrouillée (${typeof token.lpLockedPct === 'number' ? `${token.lpLockedPct}%` : 'unlocked'})`
    );
  }
  if (token.rugDangerRisks && token.rugDangerRisks.length > 0) {
    reasons.push(`RugCheck danger (${token.rugDangerRisks.slice(0, 2).join(', ')})`);
  }
  if (token.bundledWallets >= 4) {
    reasons.push(`Bundling détecté (${token.bundledWallets} wallets)`);
  }
  if ((token.bundlesHoldingPct ?? 0) > Math.min(25, filters.soon.maxBundlesHoldingPct)) {
    reasons.push(
      `Bundles/Insiders trop élevés (${(token.bundlesHoldingPct ?? 0).toFixed(1)}% > ${Math.min(25, filters.soon.maxBundlesHoldingPct)}%)`
    );
  }
  if ((token.snipersHoldingPct ?? 0) > filters.soon.maxSnipersHoldingPct) {
    reasons.push(
      `Snipers trop élevés (${(token.snipersHoldingPct ?? 0).toFixed(1)}% > ${filters.soon.maxSnipersHoldingPct}%)`
    );
  }
  if ((token.devHoldingPct ?? 0) > filters.soon.maxDevHoldingPct) {
    reasons.push(
      `Dev holding trop élevé (${(token.devHoldingPct ?? 0).toFixed(1)}% > ${filters.soon.maxDevHoldingPct}%)`
    );
  }
  const maxTop10 = config.maxTop10Pct ?? 25;
  if (token.top10HoldersPct > maxTop10) {
    reasons.push(`Top10 trop concentré (${token.top10HoldersPct.toFixed(1)}% > ${maxTop10}%)`);
  }
  const liqMcRatioPct =
    token.marketCapUsd > 0 ? (token.liquidityUsd / token.marketCapUsd) * 100 : 0;
  if (token.liquidityUsd < 1500) {
    reasons.push(`Liquidité insuffisante ($${Math.round(token.liquidityUsd)} < $1,500)`);
  }
  const minLiqMcFloor = respectsTerminalFilters ? (config.minLiqMcRatioPct ?? 8) : 6;
  if (token.marketCapUsd > 0 && liqMcRatioPct < minLiqMcFloor) {
    reasons.push(`Ratio Liq/MC trop faible (${liqMcRatioPct.toFixed(1)}% < ${minLiqMcFloor}%)`);
  }
  if (isTokenMigratedPool(token) && token.marketCapUsd > 0 && liqMcRatioPct > 115) {
    reasons.push(`Ratio Liq/MC anormal (${liqMcRatioPct.toFixed(0)}% > 115%)`);
  }

  const hierarchy = computeCapitalHierarchy(
    {
      solBalance: metrics.solBalance,
      availableSol: metrics.availableSol,
      lockedSol: metrics.lockedSol ?? Math.max(0, metrics.solBalance - metrics.availableSol),
    },
    config
  );
  const minTicketSol = Number((metrics.solBalance * 0.02).toFixed(4));
  if (minTicketSol < 0.025 || hierarchy.deployableSol < 0.025 || metrics.availableSol < 0.025) {
    reasons.push(
      `Capital déployable insuffisant (${hierarchy.deployableSol.toFixed(4)} SOL · Reserve Floor ${hierarchy.reserveFloorPct}%)`
    );
  }

  return {
    passed: reasons.length === 0,
    reasons,
    stage: stageCheck.stage,
  };
}

export function resolveAiDecisionSizing(params: {
  decision: AiTradeDecision;
  token: TrenchToken;
  config: TraderConfig;
  metrics: Pick<PortfolioMetrics, 'solBalance' | 'availableSol'> & { lockedSol?: number };
}): {
  canExecute: boolean;
  allocatedSol: number;
  allocationPct: number;
  convictionTier: ConvictionTier;
  reason?: string;
} {
  const { decision, token, config, metrics } = params;
  const maxPct = Math.min(10, Math.max(2, config.maxPositionPct || 10));
  const clampedPct = Math.min(maxPct, Math.max(2, decision.allocationPct));
  const targetSol = Number((metrics.solBalance * (clampedPct / 100)).toFixed(4));
  const execCost = computeRealisticExecutionCost({
    solAmount: targetSol,
    liquidityUsd: token.liquidityUsd,
    side: 'BUY',
  });
  const hierarchy = computeCapitalHierarchy(
    {
      solBalance: metrics.solBalance,
      availableSol: metrics.availableSol,
      lockedSol: metrics.lockedSol ?? Math.max(0, metrics.solBalance - metrics.availableSol),
    },
    config
  );

  if (targetSol < 0.025) {
    return {
      canExecute: false,
      allocatedSol: 0,
      allocationPct: 0,
      convictionTier: 'REJECTED',
      reason: `Ticket IA trop petit (${targetSol.toFixed(4)} SOL < 0.025 SOL)`,
    };
  }
  if (execCost.roundTripDragPct > 22) {
    return {
      canExecute: false,
      allocatedSol: 0,
      allocationPct: 0,
      convictionTier: 'REJECTED',
      reason: `Friction AMM excessive (${execCost.roundTripDragPct.toFixed(1)}% > 22%)`,
    };
  }
  if (hierarchy.deployableSol < targetSol || metrics.availableSol < targetSol || targetSol <= execCost.totalFeeSol * 2) {
    return {
      canExecute: false,
      allocatedSol: 0,
      allocationPct: 0,
      convictionTier: 'REJECTED',
      reason: `Reserve Floor ${hierarchy.reserveFloorPct}% (${hierarchy.deployableSol.toFixed(4)} SOL dispo < ${targetSol.toFixed(4)} SOL)`,
    };
  }

  const convictionTier: ConvictionTier =
    clampedPct >= 8 ? 'TIER_S' : clampedPct >= 5 ? 'TIER_A' : 'TIER_B';

  return {
    canExecute: true,
    allocatedSol: targetSol,
    allocationPct: clampedPct,
    convictionTier,
  };
}

export function buildArenaBotPrompt(params: {
  botId: BotSlotId;
  token: TrenchToken;
  stage: TerminalStage;
  lessons: PostMortemLesson[];
  recentTrades: TradeRecord[];
  metrics: PortfolioMetrics;
}): Array<{ role: 'system' | 'user'; content: string }> {
  const { botId, token, stage, lessons, recentTrades, metrics } = params;
  const bsRatio =
    token.sells5m > 0 ? (token.buys5m / token.sells5m).toFixed(2) : `${token.buys5m}.00`;
  const liqMcRatio =
    token.marketCapUsd > 0 ? ((token.liquidityUsd / token.marketCapUsd) * 100).toFixed(1) : '0';

  const recentClosed = recentTrades
    .filter((t) => t.action === 'SELL')
    .slice(-5)
    .map(
      (t) =>
        `${t.ticker}: ${t.pnlSol >= 0 ? '+' : ''}${t.pnlSol.toFixed(4)} SOL (${t.pnlPct.toFixed(1)}%, ${t.reason})`
    )
    .join(' | ');

  const lessonsBlock =
    lessons.length > 0
      ? lessons
          .slice(0, 6)
          .map(
            (l, i) =>
              `${i + 1}. [${l.outcome}] $${l.ticker} (${l.pnlSol >= 0 ? '+' : ''}${l.pnlSol.toFixed(4)} SOL, ${l.holdSeconds}s): ${l.cause} -> Règle: ${l.nextRule}`
          )
          .join('\n')
      : 'Aucune leçon post-mortem enregistrée pour le moment.';

  const roleDesc =
    botId === 'ai_postmortem'
      ? 'Tu es le Bot 2 (Décideur IA Autonome avec Journal Post-Mortem). Tu reçois des candidats conformes aux filtres Terminal Pump.fun/PumpSwap et tu appliques tes leçons passées pour décider BUY ou VETO, le sizing (2-10%), et tes TP/SL.'
      : botId === 'ai_terminal_veto'
        ? 'Tu es le Bot 3 (Juge Veto & Sizing IA). Le candidat a déjà passé les filtres Terminal stricts et RugCheck. Décide si tu APPROUVES ou VETO ce setup, et fixe le sizing optimal (2-10%) ainsi que TP/SL.'
        : 'Tu es le Bot 4 (IA Libre Pump.fun / PumpSwap). Aucune fenêtre Terminal fixe (âge/MC/volume) ne te bride ici : évalue librement le token sur ses métriques on-chain live et ton journal post-mortem.';

  const systemContent =
    `${roleDesc}\n` +
    'Réponds UNIQUEMENT en JSON strict (zéro markdown) : ' +
    '{"decision":"BUY"|"VETO","allocationPct":2-10,"tp1Multiple":1.5-3.5,"tp2TargetMcUsd":35000-250000,"stopLossPct":-38 à -15,"timeStopMinutes":4-14,"reasoning":"1-2 phrases en français expliquant ton choix et le lien avec tes erreurs passées si applicable"}.';

  const userContent =
    `Portefeuille actuel: ${metrics.solBalance.toFixed(4)} SOL · Winrate ${metrics.winratePct.toFixed(1)}% · PnL ${metrics.totalPnlSol >= 0 ? '+' : ''}${metrics.totalPnlSol.toFixed(4)} SOL.\n` +
    `Candidat $${token.ticker} (${token.name}) | Stage: ${stage} | DEX: ${token.dexId || token.launchpad}\n` +
    `- Âge: ${token.ageMinutes.toFixed(1)}m | MC: $${Math.round(token.marketCapUsd).toLocaleString()} | Liq: $${Math.round(token.liquidityUsd).toLocaleString()} (Liq/MC ${liqMcRatio}%)\n` +
    `- Flux 5m: Vol $${Math.round(token.volume5mUsd).toLocaleString()} | Buys/Sells: ${token.buys5m}/${token.sells5m} (B/S ${bsRatio}x)\n` +
    `- Sécurité RugCheck: Top10 ${token.top10HoldersPct.toFixed(1)}% | Dev ${token.devHoldingPct ?? 0}% | Snipers ${token.snipersHoldingPct ?? 0}% | Bundles ${token.bundlesHoldingPct ?? 0}% | LP Locked ${token.lpLockedPct ?? 'N/A'}%\n` +
    `- Score Quant ${token.agentScore}/100 | KOLs: ${token.kolSignals.length} | X: ${token.twitterPulse?.xUrl || 'aucun'}\n` +
    `Derniers trades: ${recentClosed || 'aucun trade fermé'}.\n` +
    (botId === 'ai_postmortem' || botId === 'ai_pump_free'
      ? `Journal Post-Mortem (leçons à retenir):\n${lessonsBlock}`
      : '');

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: userContent },
  ];
}

export function buildPostMortemPrompt(params: {
  botId: BotSlotId;
  ticker: string;
  stage?: TerminalStage;
  dexId?: string;
  entryMcUsd: number;
  exitMcUsd: number;
  holdSeconds: number;
  pnlSol: number;
  pnlPct: number;
  exitReason: string;
  entryReasoning?: string;
}): Array<{ role: 'system' | 'user'; content: string }> {
  const outcome = params.pnlSol > 0 ? 'GAIN' : 'PERTE';
  return [
    {
      role: 'system',
      content:
        'Tu es un trader Solana auto-critique qui tient un journal post-mortem. Analyse ce trade fermé et réponds UNIQUEMENT en JSON strict : ' +
        '{"cause":"1 phrase précise expliquant pourquoi tu as gagné ou perdu","pattern":"pattern chiffré MC/durée/DEX observé","nextRule":"règle actionnable pour le prochain trade"}.',
    },
    {
      role: 'user',
      content:
        `Bot: ${params.botId} | Résultat: ${outcome} (${params.pnlSol >= 0 ? '+' : ''}${params.pnlSol.toFixed(4)} SOL / ${params.pnlPct >= 0 ? '+' : ''}${params.pnlPct.toFixed(1)}%)\n` +
        `Token: $${params.ticker} | Stage: ${params.stage || 'N/A'} | DEX: ${params.dexId || 'pump'}\n` +
        `MC Entrée: $${Math.round(params.entryMcUsd).toLocaleString()} -> MC Sortie: $${Math.round(params.exitMcUsd).toLocaleString()} | Durée: ${Math.round(params.holdSeconds)}s\n` +
        `Motif sortie: ${params.exitReason}\n` +
        `Raison d'entrée initiale: ${params.entryReasoning || 'Non précisée'}`,
    },
  ];
}

export function buildArenaSquadReport(params: {
  token: TrenchToken;
  stage: TerminalStage;
  provider: string;
  approved: boolean;
  allocatedSol: number;
  allocationPct: number;
  convictionTier: ConvictionTier;
  steps: AgentStepReport[];
}): SquadCycleReport {
  return {
    id: `cycle-${Date.now()}-${params.token.mint.slice(0, 4)}`,
    timestamp: new Date().toISOString(),
    mint: params.token.mint,
    ticker: params.token.ticker,
    mcUsd: params.token.marketCapUsd,
    ageMinutes: params.token.ageMinutes,
    provider: params.provider,
    convictionTier: params.convictionTier,
    allocationPct: params.allocationPct,
    xMentions5m: params.token.twitterPulse?.mentions5m ?? params.token.buys5m,
    xCaPosted: params.token.twitterPulse?.hasOfficialX ?? false,
    outcome: params.approved ? 'PAPER_BUY' : 'VETOED',
    allocatedSol: params.allocatedSol,
    steps: params.steps,
  };
}

export function buildArenaComparativeMarkdown(input: {
  generatedAt?: string;
  sessionStartedAt: number;
  bots: ArenaBotSummary[];
  freeLlmModel: string;
  freeLlmState: string;
}): string {
  const generatedAt = input.generatedAt || new Date().toISOString();
  const elapsedMs = Math.max(0, Date.parse(generatedAt) - input.sessionStartedAt);
  const hrs = Math.floor(elapsedMs / 3_600_000);
  const mins = Math.floor((elapsedMs % 3_600_000) / 60_000);

  const ranked = [...input.bots].sort((a, b) => {
    if (Math.abs(b.effectiveEquitySol - a.effectiveEquitySol) > 0.0005) {
      return b.effectiveEquitySol - a.effectiveEquitySol;
    }
    return b.profitFactor - a.profitFactor;
  });

  const bestBot = ranked[0];
  const cleanCell = (val: string) => val.replace(/\|/g, '/').replace(/\r?\n/g, ' ').trim();

  const lines: string[] = [
    '# Rapport Comparatif 24h — Arène Concurrente 4 Moteurs TrenchDesk',
    '',
    `> **Session** : Début ${new Date(input.sessionStartedAt).toISOString()} · Export ${generatedAt} · **Durée** : ${hrs}h ${String(mins).padStart(2, '0')}m`,
    `> **LLM Concurrents** : FreeLLMAPI (\`${input.freeLlmModel}\`, état \`${input.freeLlmState}\`) · **Règle d'équité** : pause automatique des achats IA en cas d'indisponibilité API, portefeuilles isolés de **2.0000 SOL** chacun.`,
    '',
    '## 1. Classement Final des 4 Concurrents',
    '| Rang | Moteur | Statut | Équité Effective | Solde Réalisé | PnL % | Achats | Fermés (W/L) | Winrate | PF | Max DD | Frais | Pause API |',
    '| ---: | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |',
    ...ranked.map((b, idx) => {
      const pfStr = b.profitFactor >= 99 ? '∞' : b.profitFactor.toFixed(2);
      return `| #${idx + 1} | ${cleanCell(b.meta.name)} | ${b.status} | ${b.effectiveEquitySol.toFixed(4)} SOL | ${b.solBalance.toFixed(4)} SOL | ${b.totalPnlPct >= 0 ? '+' : ''}${b.totalPnlPct.toFixed(2)}% | ${b.totalBuysCount} | ${b.closedTradesCount} (${b.winsCount}W/${b.lossesCount}L) | ${b.winratePct.toFixed(1)}% | ${pfStr} | -${b.maxDrawdownPct.toFixed(1)}% | ${b.totalFeesPaidSol.toFixed(4)} | ${b.apiPausedMinutesApprox}m |`;
    }),
    '',
    '## 2. Bons Points & Mauvais Points par Modèle',
  ];

  for (const b of ranked) {
    const pros: string[] = [];
    const cons: string[] = [];

    if (b.totalPnlSol > 0) pros.push(`Rentable en réel simulé (+${b.totalPnlSol.toFixed(4)} SOL réalisés)`);
    else if (b.effectiveEquitySol >= b.metrics.solBalance && b.effectiveEquitySol > 2.0) {
      pros.push(`Équité effective positive (${b.effectiveEquitySol.toFixed(4)} SOL grâce aux positions ouvertes)`);
    }
    if (b.winratePct >= 45 && b.closedTradesCount >= 3) pros.push(`Taux de réussite solide (${b.winratePct.toFixed(1)}%)`);
    if (b.profitFactor >= 1.35 && b.closedTradesCount >= 3) pros.push(`Profit Factor sain (${b.profitFactor.toFixed(2)})`);
    if (b.maxDrawdownPct <= 15 && b.totalBuysCount > 0) pros.push(`Drawdown bien contenu (-${b.maxDrawdownPct.toFixed(1)}%)`);
    if (b.meta.hasPostMortem && b.postMortemCount > 0) pros.push(`A produit ${b.postMortemCount} leçon(s) Post-Mortem réinjectées`);
    if (!b.meta.usesAi) pros.push('Aucune dépendance API LLM (0 minute de pause API)');
    if (pros.length === 0) pros.push('A respecté le cadre de risque sans contournement ni achat à l’aveugle.');

    if (b.totalPnlSol < 0) cons.push(`PnL réalisé négatif (${b.totalPnlSol.toFixed(4)} SOL)`);
    if (b.closedTradesCount < 10) cons.push(`Échantillon statistique encore faible (${b.closedTradesCount} trades fermés)`);
    if (b.winratePct < 35 && b.closedTradesCount >= 3) cons.push(`Winrate faible (${b.winratePct.toFixed(1)}%)`);
    if (b.maxDrawdownPct >= 25) cons.push(`Drawdown élevé (-${b.maxDrawdownPct.toFixed(1)}%)`);
    if (b.status === 'KILL_SWITCH') cons.push('A déclenché le Kill Switch -30%');
    if (b.apiPausedCycles > 0) cons.push(`Bloqué ${b.apiPausedCycles} cycle(s) (~${b.apiPausedMinutesApprox}m) par indisponibilité FreeLLMAPI`);
    if (cons.length === 0) cons.push('Aucun défaut critique observé sur la fenêtre.');

    const bestTrade = [...b.trades]
      .filter((t) => t.action === 'SELL')
      .sort((a, c) => c.pnlSol - a.pnlSol)[0];
    const worstTrade = [...b.trades]
      .filter((t) => t.action === 'SELL')
      .sort((a, c) => a.pnlSol - c.pnlSol)[0];

    lines.push(
      `### ${b.meta.name}`,
      `- **Mode** : ${b.meta.modeLabel} | **Capital** : 2.0000 -> **${b.effectiveEquitySol.toFixed(4)} SOL** (${b.totalPnlPct >= 0 ? '+' : ''}${b.totalPnlPct.toFixed(2)}%)`,
      `- **Bons points** : ${pros.join(' · ')}`,
      `- **Mauvais points** : ${cons.join(' · ')}`,
      ...(bestTrade ? [`- **Meilleur trade** : $${bestTrade.ticker} (${bestTrade.pnlSol >= 0 ? '+' : ''}${bestTrade.pnlSol.toFixed(4)} SOL · ${bestTrade.reason})`] : []),
      ...(worstTrade && worstTrade.pnlSol < 0 ? [`- **Pire trade** : $${worstTrade.ticker} (${worstTrade.pnlSol.toFixed(4)} SOL · ${worstTrade.reason})`] : []),
      ...(b.recentLessons.length > 0
        ? [
            `- **Dernières leçons Post-Mortem (${b.postMortemCount})** :`,
            ...b.recentLessons.slice(0, 3).map((l) => `  - [${l.outcome}] $${l.ticker}: ${l.cause} -> *Règle*: ${l.nextRule}`),
          ]
        : []),
      ''
    );
  }

  lines.push(
    '## 3. Verdict : Meilleur Modèle de la Session',
    bestBot
      ? `- **Vainqueur Actuel** : **${bestBot.meta.name}** avec **${bestBot.effectiveEquitySol.toFixed(4)} SOL** d'équité effective (PF ${bestBot.profitFactor >= 99 ? '∞' : bestBot.profitFactor.toFixed(2)} · Winrate ${bestBot.winratePct.toFixed(1)}% · Max DD -${bestBot.maxDrawdownPct.toFixed(1)}%).`
      : '- Aucun concurrent évalué.',
    bestBot && bestBot.closedTradesCount < 15
      ? `- **Prudence statistique** : seulement ${bestBot.closedTradesCount} trades fermés sur le vainqueur (< 15 recommandé pour valider un avantage durable).`
      : '- Échantillon exploitable pour arbitrage entre règles fixes et FreeLLMAPI.',
    ''
  );

  return lines.join('\n');
}
