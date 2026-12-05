import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFastCopyBuySignal, evaluateMirrorSellTrigger } from '../src/lib/engines/fastCopyTrade';

test('evaluateFastCopyBuySignal applique le filtre qualité wallet, le latency kill-switch et l’anti-chase', () => {
  const baseNow = 1_700_000_010_000;

  // 1. Signal frais + bon wallet => HIGH priority
  const good = evaluateFastCopyBuySignal({
    mint: 'FastMint1111111111111111111111111111111pump',
    walletAddress: 'WalletGood111',
    walletName: 'AlphaKol',
    isTier1: false,
    solSpent: 0.8,
    signalTsMs: baseNow - 800,
    nowMs: baseNow,
    signalPriceUsd: 0.0001,
    currentPriceUsd: 0.000112,
    walletQuality: {
      address: 'WalletGood111',
      name: 'AlphaKol',
      rollingWinratePct: 70,
      rollingTradesCount: 10,
      rollingWinsCount: 7,
      windowSize: 20,
      updatedAt: new Date(baseNow).toISOString(),
    },
  });
  assert.equal(good.eligible, true);
  assert.equal(good.priority, 'HIGH');

  // 2. Wallet sous-performant (< 40% sur >= 4 trades) => SKIP
  const farmer = evaluateFastCopyBuySignal({
    mint: 'FastMint1111111111111111111111111111111pump',
    walletAddress: 'WalletBad111',
    walletName: 'FarmerKol',
    isTier1: true,
    solSpent: 1.5,
    signalTsMs: baseNow - 500,
    nowMs: baseNow,
    walletQuality: {
      address: 'WalletBad111',
      name: 'FarmerKol',
      rollingWinratePct: 20,
      rollingTradesCount: 5,
      rollingWinsCount: 1,
      windowSize: 20,
      updatedAt: new Date(baseNow).toISOString(),
    },
  });
  assert.equal(farmer.eligible, false);
  assert.match(farmer.reason, /sous-performant/i);

  // 3. Latency Kill Switch (> 12s) => SKIP
  const stale = evaluateFastCopyBuySignal({
    mint: 'FastMint1111111111111111111111111111111pump',
    walletAddress: 'WalletGood111',
    walletName: 'AlphaKol',
    isTier1: true,
    solSpent: 1.0,
    signalTsMs: baseNow - 15_500,
    nowMs: baseNow,
  });
  assert.equal(stale.eligible, false);
  assert.match(stale.reason, /Latency Kill Switch/);

  // 4. Anti-chase (+32% > +25%) => SKIP
  const chased = evaluateFastCopyBuySignal({
    mint: 'FastMint1111111111111111111111111111111pump',
    walletAddress: 'WalletGood111',
    walletName: 'AlphaKol',
    isTier1: true,
    solSpent: 1.0,
    signalTsMs: baseNow - 900,
    nowMs: baseNow,
    signalPriceUsd: 0.0001,
    currentPriceUsd: 0.000132,
  });
  assert.equal(chased.eligible, false);
  assert.match(chased.reason, /Anti-Chase/);
});

test('evaluateMirrorSellTrigger isole strictement par adresse wallet et ajuste la fraction vendue', () => {
  const singleKol = evaluateMirrorSellTrigger({
    position: {
      mint: 'MirrorMint111',
      ticker: 'MIR',
      tp1Hit: false,
      pnlPct: 12,
      kols: ['Villain'],
      kolAddresses: ['AddrRealVillain1'],
    },
    walletAddress: 'AddrRealVillain2', // homonyme, adresse différente !
    walletName: 'Villain',
    solSold: 1.2,
  });
  assert.equal(singleKol.shouldSell, false);

  const singleMatched = evaluateMirrorSellTrigger({
    position: {
      mint: 'MirrorMint111',
      ticker: 'MIR',
      tp1Hit: false,
      pnlPct: 12,
      kols: ['Villain'],
      kolAddresses: ['AddrRealVillain1'],
    },
    walletAddress: 'AddrRealVillain1',
    walletName: 'Villain',
    solSold: 1.2,
  });
  assert.equal(singleMatched.shouldSell, true);
  assert.equal(singleMatched.sellFraction, 1.0);

  const multiPreTp1 = evaluateMirrorSellTrigger({
    position: {
      mint: 'MirrorMint111',
      ticker: 'MIR',
      tp1Hit: false,
      pnlPct: 24,
      kols: ['Villain', 'Cupsey'],
      kolAddresses: ['AddrRealVillain1', 'AddrCupsey2'],
    },
    walletAddress: 'AddrRealVillain1',
    walletName: 'Villain',
    solSold: 0.9,
  });
  assert.equal(multiPreTp1.shouldSell, true);
  assert.equal(multiPreTp1.sellFraction, 0.6);
});
