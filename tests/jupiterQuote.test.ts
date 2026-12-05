import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkJupiterRoundTrip,
  clearJupiterQuoteCache,
  fetchJupiterSellQuote,
  type JupiterFetchFn,
} from '../src/lib/feeds/jupiterQuote';

test('checkJupiterRoundTrip détecte un honeypot asymétrique (achat OK, sortie impossible)', async () => {
  clearJupiterQuoteCache();
  const mockFetch: JupiterFetchFn = async (url) => {
    if (url.includes('inputMint=So11111111111111111111111111111111111111112')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          outAmount: '500000000',
          priceImpactPct: '0.02',
          routePlan: [{ swapInfo: { label: 'PumpSwap' } }],
        }),
      };
    }
    return {
      ok: false,
      status: 400,
      json: async () => ({ error: 'COULD_NOT_FIND_ANY_ROUTE' }),
    };
  };

  const res = await checkJupiterRoundTrip({
    mint: 'HoneyMint111111111111111111111111111111pump',
    solAmount: 0.2,
    isMigrated: false,
    bypassCache: true,
    fetchFn: mockFetch,
  });

  assert.equal(res.status, 'VETO');
  assert.match(res.reason || '', /Honeypot/i);
});

test('checkJupiterRoundTrip bloque une pool à coût aller-retour excessif et valide une route propre', async () => {
  clearJupiterQuoteCache();

  // Cas 1: taxe cachée / impact 18% aller-retour -> VETO
  const highTaxFetch: JupiterFetchFn = async (url) => {
    if (url.includes('inputMint=So11111111111111111111111111111111111111112')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          outAmount: '1000000',
          priceImpactPct: '0.09',
          routePlan: [{ swapInfo: { label: 'Meteora' } }],
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        outAmount: '164000000', // 0.164 SOL back on 0.2 SOL in => 18% loss
        priceImpactPct: '0.09',
        routePlan: [{ swapInfo: { label: 'Meteora' } }],
      }),
    };
  };

  const vetoed = await checkJupiterRoundTrip({
    mint: 'TaxMint11111111111111111111111111111111pump',
    solAmount: 0.2,
    isMigrated: true,
    bypassCache: true,
    fetchFn: highTaxFetch,
  });
  assert.equal(vetoed.status, 'VETO');
  assert.equal(vetoed.roundTripLossPct, 18);

  // Cas 2: route saine (3.5% aller-retour) -> OK
  const cleanFetch: JupiterFetchFn = async (url) => {
    if (url.includes('inputMint=So11111111111111111111111111111111111111112')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          outAmount: '250000000',
          priceImpactPct: '0.015',
          routePlan: [{ swapInfo: { label: 'PumpSwap' } }],
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        outAmount: '193000000', // 0.193 SOL back on 0.2 SOL => 3.5% loss
        priceImpactPct: '0.016',
        routePlan: [{ swapInfo: { label: 'PumpSwap' } }],
      }),
    };
  };

  const ok = await checkJupiterRoundTrip({
    mint: 'CleanMint111111111111111111111111111111pump',
    solAmount: 0.2,
    isMigrated: true,
    bypassCache: true,
    fetchFn: cleanFetch,
  });
  assert.equal(ok.status, 'OK');
  assert.equal(ok.roundTripLossPct, 3.5);
  assert.equal(ok.outTokenAmountRaw, '250000000');
  assert.deepEqual(ok.routeLabels, ['PumpSwap']);

  const sellQuote = await fetchJupiterSellQuote({
    mint: 'CleanMint111111111111111111111111111111pump',
    tokenAmountRaw: '250000000',
    fetchFn: cleanFetch,
  });
  assert.equal(sellQuote.status, 'OK');
  assert.equal(sellQuote.outSol, 0.193);
});
