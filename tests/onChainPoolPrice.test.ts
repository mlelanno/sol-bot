import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodePumpBondingCurveAccount,
  derivePumpBondingCurvePda,
  fetchOnChainBondingCurvePrices,
  fetchOnChainPumpMintSafetyAudit,
  PUMP_BONDING_CURVE_DISC_HEX,
  PUMP_PROGRAM_ID,
} from '../src/lib/feeds/onChainPoolPrice';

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

test('fetchOnChainPumpMintSafetyAudit exclut la PDA bonding curve, vérifie autorités null et détecte concentration > 8%', async () => {
  const mint = 'bxWxzuCxD5D1uzVp7wZ5PSp2JQriqrauD6FGfiDpump';
  const bondingCurvePda = derivePumpBondingCurvePda(mint);

  let callIdx = 0;
  const audit = await fetchOnChainPumpMintSafetyAudit(
    mint,
    'https://rpc.example.invalid',
    async () => {
      callIdx += 1;
      if (callIdx === 1) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 1,
              result: {
                value: {
                  data: {
                    parsed: {
                      info: {
                        mintAuthority: null,
                        freezeAuthority: null,
                        supply: '1000000000000000', // 1B * 1e6
                      },
                    },
                  },
                },
              },
            },
            {
              id: 2,
              result: {
                value: [
                  { address: 'CurveTokenAcct', amount: '750000000000000' }, // 75% in curve -> excluded
                  { address: 'Holder1Acct', amount: '95000000000000' },    // 9.5% (>8% danger)
                  { address: 'Holder2Acct', amount: '30000000000000' },    // 3.0%
                  { address: 'Holder3Acct', amount: '25000000000000' },    // 2.5%
                ],
              },
            },
          ],
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          result: {
            value: [
              { data: { parsed: { info: { owner: bondingCurvePda } } } },
              { data: { parsed: { info: { owner: 'WhaleOwner111' } } } },
              { data: { parsed: { info: { owner: 'TraderOwner222' } } } },
              { data: { parsed: { info: { owner: 'TraderOwner333' } } } },
            ],
          },
        }),
      };
    }
  );

  assert.ok(audit);
  assert.equal(audit.mintAuthorityActive, false);
  assert.equal(audit.freezeAuthorityActive, false);
  assert.equal(audit.top10HoldersPct, 15.0);
  assert.equal(audit.maxSingleHolderPct, 9.5);
  assert.equal(audit.lpLockedPct, 100);
  assert.equal(audit.topHolderOwners.length, 3);
  assert.ok(audit.dangerRisks.some((r) => /Single holder > 8%/i.test(r)));
});
