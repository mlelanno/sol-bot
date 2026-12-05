import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_TRADER_CONFIG } from '../src/lib/engines/tradingEngine';
import {
  loadPaperLedgerFromDisk,
  sanitizeLoadedLedger,
  savePaperLedgerToDisk,
} from '../src/lib/telemetry/ledgerPersistence';

const DEFAULT_J7 = [
  {
    id: 'j7-1',
    xHandle: '@Cented7',
    walletAddress: 'CyaE1VxvBrahnPWkqm5VsdCvyS2QmNht2UFrKJHga54o',
    note: 'Tier S',
    addedAt: '2026-01-01T00:00:00.000Z',
  },
];

test('savePaperLedgerToDisk and loadPaperLedgerFromDisk round-trip cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trench-ledger-'));
  const filePath = path.join(tmpDir, 'paper_ledger.json');

  const saved = savePaperLedgerToDisk(filePath, {
    version: 1,
    savedAt: '2026-12-01T08:00:00.000Z',
    config: { ...DEFAULT_TRADER_CONFIG, maxPositionPct: 8 },
    squadAutopilot: false,
    activePositions: [
      {
        mint: 'Mint1111111111111111111111111111111',
        ticker: 'TEST',
        name: 'Test Token',
        entryPriceUsd: 0.0001,
        currentPriceUsd: 0.00015,
        entryMcUsd: 20_000,
        currentMcUsd: 30_000,
        investedSol: 0.12,
        remainingSol: 0.12,
        pnlPct: 50,
        tp1Hit: false,
        botStopLossPct: -25,
        score: 75,
        kols: ['Cented'],
        openedAt: 1700000000000,
        exitPlan: 'TP1 2x',
      },
    ],
    tradeHistory: [
      {
        id: 'buy-1',
        timestamp: '2026-12-01T08:00:00.000Z',
        action: 'BUY',
        mint: 'Mint1111111111111111111111111111111',
        ticker: 'TEST',
        priceUsd: 0.0001,
        mcUsd: 20_000,
        amountSol: 0.12,
        pnlSol: 0,
        pnlPct: 0,
        feesSol: 0.0015,
        reason: 'AGENT_BUY',
        kols: ['Cented'],
      },
    ],
    equityHistory: [{ time: '2026-12-01T08:00:00.000Z', balanceSol: 2.0, pnlPct: 0 }],
    squadCycles: [],
    rejectedTokens: [],
    narrativeAudits: [],
    j7Watchlist: DEFAULT_J7,
  });

  assert.equal(saved, true);
  assert.equal(fs.existsSync(filePath), true);

  const loaded = loadPaperLedgerFromDisk(filePath, DEFAULT_TRADER_CONFIG, DEFAULT_J7);
  assert.ok(loaded);
  assert.equal(loaded.config.maxPositionPct, 8);
  assert.equal(loaded.squadAutopilot, false);
  assert.equal(loaded.activePositions.length, 1);
  assert.equal(loaded.tradeHistory.length, 1);
  assert.equal(loaded.activePositions[0].ticker, 'TEST');

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('sanitizeLoadedLedger filters malformed items and preserves defaults', () => {
  const res = sanitizeLoadedLedger(
    {
      config: { tp1Multiple: 2.5 },
      activePositions: [{ mint: '' }, null, { mint: 'ValidMint123456', ticker: 'OK' }],
      tradeHistory: [{ action: 'INVALID' }, { mint: 'ValidMint123456', action: 'BUY' }],
    },
    DEFAULT_TRADER_CONFIG,
    DEFAULT_J7
  );

  assert.ok(res);
  assert.equal(res.config.tp1Multiple, 2.5);
  assert.equal(res.config.reserveFloorPct, DEFAULT_TRADER_CONFIG.reserveFloorPct);
  assert.equal(res.activePositions.length, 1);
  assert.equal(res.tradeHistory.length, 1);
  assert.equal(res.j7Watchlist.length, 1);
});

test('loadPaperLedgerFromDisk returns null on missing or corrupt file', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trench-corrupt-'));
  const badPath = path.join(tmpDir, 'corrupt.json');
  fs.writeFileSync(badPath, '{broken json', 'utf-8');

  assert.equal(loadPaperLedgerFromDisk(path.join(tmpDir, 'nope.json'), DEFAULT_TRADER_CONFIG, DEFAULT_J7), null);
  assert.equal(loadPaperLedgerFromDisk(badPath, DEFAULT_TRADER_CONFIG, DEFAULT_J7), null);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('sanitizeLoadedLedger preserves fresh evaluatedMints and expires entries older than 1h', () => {
  const now = Date.now();
  const res = sanitizeLoadedLedger(
    {
      evaluatedMints: [
        { mint: 'FreshMint111', at: now - 5 * 60_000 },
        { mint: 'ExpiredMint222', at: now - 3_700_000 },
        { mint: '', at: now },
      ],
    },
    DEFAULT_TRADER_CONFIG,
    DEFAULT_J7
  );

  assert.ok(res);
  assert.equal(res.evaluatedMints?.length, 1);
  assert.equal(res.evaluatedMints?.[0]?.mint, 'FreshMint111');
});

test('sanitizeLoadedLedger preserves sessionStartedAt and full 24h equity/trade retention caps', () => {
  const startedAt = 1_760_000_000_000;
  const manyTrades = Array.from({ length: 420 }, (_, i) => ({
    id: `tr-${i}`,
    timestamp: new Date(startedAt + i * 60_000).toISOString(),
    action: i % 2 === 0 ? 'BUY' : 'SELL',
    mint: `Mint${i}`,
    ticker: `TK${i}`,
    priceUsd: 0.00002,
    mcUsd: 20_000,
    amountSol: 0.1,
    pnlSol: i % 2 === 0 ? 0 : 0.02,
    pnlPct: i % 2 === 0 ? 0 : 20,
    feesSol: 0.002,
    reason: 'TEST',
    kols: [],
  }));
  const manyEquity = Array.from({ length: 180 }, (_, i) => ({
    time: new Date(startedAt + i * 60_000).toISOString(),
    balanceSol: 2.0 + i * 0.001,
    pnlPct: i * 0.05,
  }));

  const res = sanitizeLoadedLedger(
    {
      sessionStartedAt: startedAt,
      tradeHistory: manyTrades,
      equityHistory: manyEquity,
    },
    DEFAULT_TRADER_CONFIG,
    DEFAULT_J7
  );

  assert.ok(res);
  assert.equal(res.sessionStartedAt, startedAt);
  assert.equal(res.tradeHistory.length, 420);
  assert.equal(res.equityHistory.length, 180);
});


