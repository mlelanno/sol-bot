import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TradeRecord } from '../src/lib/engines/tradingEngine';
import type { TokenReplaySample } from '../src/lib/engines/selfLearningEngine';
import {
  computeRollingWalletWinrates,
  loadWalletRollingStatsFromDisk,
  saveWalletRollingStatsToDisk,
} from '../src/lib/telemetry/walletQuality';

test('computeRollingWalletWinrates calcule le winrate glissant sur les 20 derniers trades sans confondre les alias homonymes ni fuiter le futur', () => {
  const wallets = [
    { address: 'WalletAlpha1111111111111111111111111111111', name: 'Villain' },
    { address: 'WalletBeta22222222222222222222222222222222', name: 'Villain' },
    { address: 'WalletUnique333333333333333333333333333333', name: 'Cented' },
  ];

  const baseT = Date.parse('2026-12-02T10:00:00.000Z');
  const trades: TradeRecord[] = [];
  const replaySamples: TokenReplaySample[] = [];

  // 25 trades pour WalletAlpha : les 5 plus anciens sont perdants, les 20 derniers ont 14 gagnants => 70.0%
  for (let i = 0; i < 25; i += 1) {
    const mint = `MintAlpha${i}`;
    const buyTs = baseT + i * 120_000;
    const sellTs = buyTs + 45_000;
    const isWin = i >= 5 && (i - 5) < 14;

    replaySamples.push({
      mint,
      ticker: `A${i}`,
      name: `Alpha ${i}`,
      launchpad: 'pump.fun',
      discoveredAt: buyTs - 10_000,
      ageMinutesAtDiscovery: 1.0,
      initialPriceUsd: 0.00002,
      initialMcUsd: 20_000,
      peakMcUsd: 40_000,
      minMcUsd: 15_000,
      finalMcUsd: 35_000,
      liquidityUsd: 12_000,
      buys5m: 30,
      sells5m: 10,
      top10HoldersPct: 14,
      bundledWallets: 0,
      mintAuthorityActive: false,
      freezeAuthorityActive: false,
      rugChecked: true,
      narrativeScore: 28,
      agentScore: 80,
      hasOfficialX: true,
      kolCount: 1,
      kolArrivals: [
        { at: buyTs - 5_000, wallet: wallets[0].address },
        // WalletBeta arrive APRÈS notre BUY -> ne doit PAS être crédité/pénalisé !
        { at: buyTs + 5_000, wallet: wallets[1].address },
      ],
      priceSamples: [{ t: buyTs, priceUsd: 0.00002, mcUsd: 20_000 }],
    });

    trades.push({
      id: `buy-${i}`,
      timestamp: new Date(buyTs).toISOString(),
      action: 'BUY',
      mint,
      ticker: `A${i}`,
      priceUsd: 0.00002,
      mcUsd: 20_000,
      amountSol: 0.1,
      pnlSol: 0,
      pnlPct: 0,
      feesSol: 0.002,
      reason: 'BUY',
      kols: ['Villain'],
    });
    trades.push({
      id: `sell-${i}`,
      timestamp: new Date(sellTs).toISOString(),
      action: 'SELL',
      mint,
      ticker: `A${i}`,
      priceUsd: isWin ? 0.00004 : 0.00001,
      mcUsd: isWin ? 40_000 : 10_000,
      amountSol: 0.1,
      pnlSol: isWin ? 0.05 : -0.04,
      pnlPct: isWin ? 50 : -40,
      feesSol: 0.002,
      reason: isWin ? 'TP1' : 'SL',
      kols: ['Villain'],
    });
  }

  // 2 trades pour Cented (alias unique sans entrée kolArrivals) : 1 gain, 1 perte => 50.0%
  for (let j = 0; j < 2; j += 1) {
    const mint = `MintCented${j}`;
    const buyTs = baseT + j * 60_000;
    trades.push({
      id: `c-buy-${j}`,
      timestamp: new Date(buyTs).toISOString(),
      action: 'BUY',
      mint,
      ticker: `C${j}`,
      priceUsd: 0.00002,
      mcUsd: 20_000,
      amountSol: 0.1,
      pnlSol: 0,
      pnlPct: 0,
      feesSol: 0.002,
      reason: 'BUY',
      kols: ['Cented'],
    });
    trades.push({
      id: `c-sell-${j}`,
      timestamp: new Date(buyTs + 30_000).toISOString(),
      action: 'SELL',
      mint,
      ticker: `C${j}`,
      priceUsd: j === 0 ? 0.00003 : 0.00001,
      mcUsd: j === 0 ? 30_000 : 10_000,
      amountSol: 0.1,
      pnlSol: j === 0 ? 0.03 : -0.03,
      pnlPct: j === 0 ? 30 : -30,
      feesSol: 0.002,
      reason: j === 0 ? 'TP1' : 'SL',
      kols: ['Cented'],
    });
  }

  const stats = computeRollingWalletWinrates({
    wallets,
    botTradesList: [trades],
    replaySamples,
    windowSize: 20,
  });

  // Aucun wallet supprimé
  assert.equal(stats.size, 3);

  const alpha = stats.get(wallets[0].address)!;
  assert.equal(alpha.rollingTradesCount, 20);
  assert.equal(alpha.rollingWinsCount, 14);
  assert.equal(alpha.rollingWinratePct, 70);

  // Homonyme "Villain" arrivé trop tard : 0 trade attribué, winrate null
  const beta = stats.get(wallets[1].address)!;
  assert.equal(beta.rollingTradesCount, 0);
  assert.equal(beta.rollingWinratePct, null);

  const cented = stats.get(wallets[2].address)!;
  assert.equal(cented.rollingTradesCount, 2);
  assert.equal(cented.rollingWinratePct, 50);

  // Vérifie sauvegarde/rechargement JSON sans altérer les données
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trench-wqual-'));
  const filePath = path.join(tmpDir, 'wallet_quality_stats.json');
  assert.equal(saveWalletRollingStatsToDisk(filePath, stats), true);
  const reloaded = loadWalletRollingStatsFromDisk(filePath);
  assert.equal(reloaded.get(wallets[0].address)?.rollingWinratePct, 70);
  assert.equal(reloaded.get(wallets[2].address)?.rollingWinratePct, 50);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
