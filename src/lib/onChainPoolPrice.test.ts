import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodePumpBondingCurveAccount,
  derivePumpBondingCurvePda,
  fetchOnChainBondingCurvePrices,
  PUMP_BONDING_CURVE_DISC_HEX,
  PUMP_PROGRAM_ID,
} from './onChainPoolPrice';

function buildBondingCurveBase64(params: {
  vTok: bigint;
  vSol: bigint;
  rTok: bigint;
  rSol: bigint;
  supply: bigint;
  complete: boolean;
}): string {
  const buf = Buffer.alloc(206);
  Buffer.from(PUMP_BONDING_CURVE_DISC_HEX, 'hex').copy(buf, 0);
  buf.writeBigUInt64LE(params.vTok, 8);
  buf.writeBigUInt64LE(params.vSol, 16);
  buf.writeBigUInt64LE(params.rTok, 24);
  buf.writeBigUInt64LE(params.rSol, 32);
  buf.writeBigUInt64LE(params.supply, 40);
  buf[48] = params.complete ? 1 : 0;
  return buf.toString('base64');
}

test('derivePumpBondingCurvePda dérive exactement la PDA on-chain connue et décode les réserves Pump.fun', async () => {
  // Mint réel vérifié sur mainnet: bxWxzuCxD5D1uzVp7wZ5PSp2JQriqrauD6FGfiDpump -> PDA J4x6oWswi6JPHtd6HbW7dxLW7aCGjySvyq5qKEFUpbw6
  const pda = derivePumpBondingCurvePda('bxWxzuCxD5D1uzVp7wZ5PSp2JQriqrauD6FGfiDpump');
  assert.equal(pda, 'J4x6oWswi6JPHtd6HbW7dxLW7aCGjySvyq5qKEFUpbw6');

  const rawB64 = buildBondingCurveBase64({
    vTok: 800_000_000n * 1_000_000n, // 800M tokens
    vSol: 40n * 1_000_000_000n,      // 40 SOL
    rTok: 500_000_000n * 1_000_000n,
    rSol: 10n * 1_000_000_000n,      // 10 real SOL
    supply: 1_000_000_000n * 1_000_000n, // 1B total supply
    complete: false,
  });

  const decoded = decodePumpBondingCurveAccount(rawB64, 200);
  assert.ok(decoded);
  assert.equal(decoded.complete, false);
  // 40 / 800M = 5e-8 SOL * $200 = $0.00001 -> MC $10,000
  assert.ok(Math.abs(decoded.priceUsd - 0.00001) < 1e-9);
  assert.equal(decoded.marketCapUsd, 10_000);
  assert.equal(decoded.liquidityUsd, 4_000);

  const quotes = await fetchOnChainBondingCurvePrices(
    ['bxWxzuCxD5D1uzVp7wZ5PSp2JQriqrauD6FGfiDpump'],
    'https://rpc.example.invalid',
    200,
    async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        result: {
          value: [{ owner: PUMP_PROGRAM_ID, data: [rawB64, 'base64'] }],
        },
      }),
    })
  );
  const q = quotes.get('bxWxzuCxD5D1uzVp7wZ5PSp2JQriqrauD6FGfiDpump');
  assert.ok(q);
  assert.equal(q.marketCapUsd, 10_000);
  assert.equal(q.complete, false);
});
