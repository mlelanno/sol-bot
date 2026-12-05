import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeRealisticExecutionCost } from '../src/lib/engines/tradingEngine';
import {
  appendSlippageCalibrationRecord,
  buildSlippageCalibrationEntry,
  loadSlippageCalibrationRecords,
  scheduleSlippageCalibrationCheck,
} from '../src/lib/telemetry/slippageCalibration';

test('buildSlippageCalibrationEntry et scheduleSlippageCalibrationCheck journalisent les écarts après délai dans slippage_calibration.json', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trench-slip-cal-'));
  const filePath = path.join(tmpDir, 'slippage_calibration.json');

  const quotedPrice = 0.0001;
  const sellCost = computeRealisticExecutionCost({
    solAmount: 0.2,
    liquidityUsd: 8000,
    side: 'SELL',
    isStopLossExit: false,
  });
  const simulatedExitPrice = quotedPrice * sellCost.effectivePriceMult;

  const entry = buildSlippageCalibrationEntry(
    {
      botId: 'baseline',
      mint: 'SlipMint11111111111111111111111111111pump',
      ticker: 'SLIP',
      poolAddress: 'Pool111',
      orderKind: 'AUTO_EXIT',
      exitReason: 'TP1 Palier',
      soldSol: 0.2,
      liquidityUsd: 8000,
      quotedPriceUsdAtOrder: quotedPrice,
      simulatedSlippagePct: sellCost.slippagePct,
      simulatedExitPriceUsd: simulatedExitPrice,
      delayMs: 10_000,
    },
    { priceUsd: 0.00009, liquidityUsd: 7800 }
  );

  assert.ok(entry);
  assert.equal(entry.realVsQuotedDeltaPct, -10);
  assert.equal(entry.simulatedMoreOptimistic, true);
  assert.ok(entry.simulatedVsRealDeltaPct > 0);

  assert.equal(appendSlippageCalibrationRecord(filePath, entry), true);

  await new Promise<void>((resolve) => {
    scheduleSlippageCalibrationCheck({
      filePath,
      delayMs: 25,
      order: {
        botId: 'ai_postmortem',
        mint: 'SlipMint22222222222222222222222222222pump',
        ticker: 'SLIP2',
        orderKind: 'MANUAL_SELL',
        exitReason: 'MANUAL_EXIT_100%',
        soldSol: 0.15,
        liquidityUsd: 12000,
        quotedPriceUsdAtOrder: 0.0002,
        simulatedSlippagePct: 0.025,
        simulatedExitPriceUsd: 0.000195,
      },
      fetchQuote: async () => ({ priceUsd: 0.000198, liquidityUsd: 12100 }),
    });
    setTimeout(resolve, 75);
  });

  const saved = loadSlippageCalibrationRecords(filePath);
  assert.equal(saved.length, 2);
  assert.equal(saved[0].ticker, 'SLIP');
  assert.equal(saved[1].ticker, 'SLIP2');
  assert.equal(saved[1].simulatedMoreOptimistic, false);
  assert.equal(saved[1].realVsQuotedDeltaPct, -1);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
