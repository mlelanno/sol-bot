import crypto from 'node:crypto';

export const PUMP_PROGRAM_ID = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
export const PUMP_BONDING_CURVE_DISC_HEX = '17b7f83760d8ac60';

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const ED25519_P = (1n << 255n) - 19n;

function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = 1n;
  let b = ((base % mod) + mod) % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % mod;
    b = (b * b) % mod;
    e >>= 1n;
  }
  return result;
}

function modInv(a: bigint, mod: bigint): bigint {
  return modPow(a, mod - 2n, mod);
}

const ED25519_D = ((-121665n * modInv(121666n, ED25519_P)) % ED25519_P + ED25519_P) % ED25519_P;

export function decodeBase58Bytes(input: string): Buffer {
  let num = 0n;
  for (const ch of input) {
    const idx = BASE58_ALPHABET.indexOf(ch);
    if (idx < 0) {
      throw new Error(`Invalid base58 character: ${ch}`);
    }
    num = num * 58n + BigInt(idx);
  }
  const bytes: number[] = [];
  while (num > 0n) {
    bytes.unshift(Number(num & 0xffn));
    num >>= 8n;
  }
  for (const ch of input) {
    if (ch === '1') bytes.unshift(0);
    else break;
  }
  while (bytes.length < 32) bytes.unshift(0);
  if (bytes.length > 32) {
    return Buffer.from(bytes.slice(-32));
  }
  return Buffer.from(bytes);
}

export function encodeBase58Bytes(buf: Uint8Array): string {
  let num = 0n;
  for (const b of buf) {
    num = (num << 8n) + BigInt(b);
  }
  let out = '';
  while (num > 0n) {
    out = BASE58_ALPHABET[Number(num % 58n)] + out;
    num /= 58n;
  }
  for (const b of buf) {
    if (b === 0) out = '1' + out;
    else break;
  }
  return out || '1';
}

export function isOnEd25519Curve(pointBytes: Uint8Array): boolean {
  if (pointBytes.length !== 32) return false;
  const copy = Uint8Array.from(pointBytes);
  const sign = (copy[31] >> 7) & 1;
  copy[31] &= 0x7f;

  let y = 0n;
  for (let i = 31; i >= 0; i -= 1) {
    y = (y << 8n) + BigInt(copy[i]);
  }
  if (y >= ED25519_P) return false;

  const y2 = (y * y) % ED25519_P;
  const num = (y2 - 1n + ED25519_P) % ED25519_P;
  const den = (ED25519_D * y2 + 1n) % ED25519_P;
  const x2 = (num * modInv(den, ED25519_P)) % ED25519_P;
  if (x2 === 0n) return sign === 0;
  return modPow(x2, (ED25519_P - 1n) >> 1n, ED25519_P) === 1n;
}

const bondingCurvePdaCache = new Map<string, string>();
let pumpProgramBytesCache: Buffer | null = null;

export function derivePumpBondingCurvePda(mintAddress: string): string {
  const cached = bondingCurvePdaCache.get(mintAddress);
  if (cached) return cached;

  if (!pumpProgramBytesCache) {
    pumpProgramBytesCache = decodeBase58Bytes(PUMP_PROGRAM_ID);
  }
  const mintBytes = decodeBase58Bytes(mintAddress);
  const seed = Buffer.from('bonding-curve');
  const suffix = Buffer.from('ProgramDerivedAddress');

  for (let bump = 255; bump >= 0; bump -= 1) {
    const hash = crypto
      .createHash('sha256')
      .update(seed)
      .update(mintBytes)
      .update(Buffer.from([bump]))
      .update(pumpProgramBytesCache)
      .update(suffix)
      .digest();
    if (!isOnEd25519Curve(hash)) {
      const pda = encodeBase58Bytes(hash);
      bondingCurvePdaCache.set(mintAddress, pda);
      if (bondingCurvePdaCache.size > 500) {
        const oldest = bondingCurvePdaCache.keys().next().value;
        if (oldest) bondingCurvePdaCache.delete(oldest);
      }
      return pda;
    }
  }
  throw new Error(`Unable to derive Pump bonding curve PDA for ${mintAddress}`);
}

export interface DecodedPumpBondingCurve {
  valid: boolean;
  complete: boolean;
  virtualTokenReserves: bigint;
  virtualSolReserves: bigint;
  realTokenReserves: bigint;
  realSolReserves: bigint;
  tokenTotalSupply: bigint;
  priceInSol: number;
  priceUsd: number;
  marketCapUsd: number;
  liquidityUsd: number;
}

export function decodePumpBondingCurveAccount(
  base64Data: string,
  solPriceUsd: number
): DecodedPumpBondingCurve | null {
  if (!base64Data) return null;
  const buf = Buffer.from(base64Data, 'base64');
  if (buf.length < 49) return null;
  if (buf.subarray(0, 8).toString('hex') !== PUMP_BONDING_CURVE_DISC_HEX) {
    return null;
  }

  const virtualTokenReserves = buf.readBigUInt64LE(8);
  const virtualSolReserves = buf.readBigUInt64LE(16);
  const realTokenReserves = buf.readBigUInt64LE(24);
  const realSolReserves = buf.readBigUInt64LE(32);
  const tokenTotalSupply = buf.readBigUInt64LE(40);
  const complete = buf[48] === 1;

  if (complete || virtualTokenReserves <= 0n || virtualSolReserves <= 0n) {
    return {
      valid: true,
      complete: true,
      virtualTokenReserves,
      virtualSolReserves,
      realTokenReserves,
      realSolReserves,
      tokenTotalSupply,
      priceInSol: 0,
      priceUsd: 0,
      marketCapUsd: 0,
      liquidityUsd: 0,
    };
  }

  const safeSolUsd = solPriceUsd > 0 ? solPriceUsd : 140;
  const vSol = Number(virtualSolReserves) / 1e9;
  const vTok = Number(virtualTokenReserves) / 1e6;
  const rSol = Number(realSolReserves) / 1e9;
  const totalTokens = Number(tokenTotalSupply) / 1e6;

  const priceInSol = vTok > 0 ? vSol / vTok : 0;
  const priceUsd = priceInSol * safeSolUsd;
  const marketCapUsd = Math.round(priceUsd * totalTokens);
  // Active bonding curve quote depth is backed by virtual + real reserves; real SOL * 2 mirrors pool TVL conservatively
  const liquidityUsd = Math.round(Math.max(rSol, 5) * safeSolUsd * 2);

  return {
    valid: true,
    complete: false,
    virtualTokenReserves,
    virtualSolReserves,
    realTokenReserves,
    realSolReserves,
    tokenTotalSupply,
    priceInSol,
    priceUsd,
    marketCapUsd,
    liquidityUsd,
  };
}

export interface OnChainPoolQuote {
  mint: string;
  pda: string;
  priceUsd: number;
  marketCapUsd: number;
  liquidityUsd: number;
  complete: boolean;
  source: 'rpc-bonding-curve';
}

export type RpcFetchFn = (
  url: string,
  init?: RequestInit
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/**
 * Lit en un seul appel RPC batch (`getMultipleAccounts`) les réserves réelles on-chain
 * de toutes les bonding curves Pump.fun suivies, sans attendre le cache DexScreener.
 */
export async function fetchOnChainBondingCurvePrices(
  mints: string[],
  rpcUrl: string,
  solPriceUsd: number,
  fetchFn?: RpcFetchFn
): Promise<Map<string, OnChainPoolQuote>> {
  const out = new Map<string, OnChainPoolQuote>();
  if (!rpcUrl || mints.length === 0) return out;

  const targetPairs: Array<{ mint: string; pda: string }> = [];
  for (const mint of Array.from(new Set(mints))) {
    if (!mint || !mint.endsWith('pump')) continue;
    try {
      targetPairs.push({ mint, pda: derivePumpBondingCurvePda(mint) });
    } catch {
      // Ignore malformed mints
    }
  }
  if (targetPairs.length === 0) return out;

  const runFetch: RpcFetchFn =
    fetchFn ||
    ((url, init) => fetch(url, init) as unknown as Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2200);
  try {
    const resp = await runFetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getMultipleAccounts',
        params: [targetPairs.map((p) => p.pda), { encoding: 'base64' }],
      }),
    });
    if (!resp.ok) return out;
    const json = (await resp.json()) as {
      result?: {
        value?: Array<{ owner?: string; data?: [string, string] } | null>;
      };
    };
    const values = json?.result?.value;
    if (!Array.isArray(values)) return out;

    for (let i = 0; i < targetPairs.length; i += 1) {
      const acc = values[i];
      if (!acc || acc.owner !== PUMP_PROGRAM_ID || !Array.isArray(acc.data) || !acc.data[0]) {
        continue;
      }
      const decoded = decodePumpBondingCurveAccount(acc.data[0], solPriceUsd);
      if (!decoded || !decoded.valid) continue;
      out.set(targetPairs[i].mint, {
        mint: targetPairs[i].mint,
        pda: targetPairs[i].pda,
        priceUsd: decoded.priceUsd,
        marketCapUsd: decoded.marketCapUsd,
        liquidityUsd: decoded.liquidityUsd,
        complete: decoded.complete,
        source: 'rpc-bonding-curve',
      });
    }
  } catch {
    // Fail-open to PumpPortal WS / DexScreener fallback
  } finally {
    clearTimeout(timer);
  }

  return out;
}

export interface OnChainMintSafetyAudit {
  mintAuthorityActive: boolean;
  freezeAuthorityActive: boolean;
  top10HoldersPct: number;
  maxSingleHolderPct: number;
  bundledWallets: number;
  topHolderOwners: string[];
  lpLockedPct: number;
  lpUnlocked: boolean;
  risks: string[];
  dangerRisks: string[];
  fetchedAt: number;
}

const onChainSafetyCache = new Map<string, { fetchedAt: number; audit: OnChainMintSafetyAudit | null }>();

/**
 * Audit de sécurité on-chain strict (fail-closed) via Solana RPC pour les tokens Pump.fun
 * ultra-récents (< 4 min) pas encore indexés par RugCheck :
 * - Vérifie mintAuthority === null et freezeAuthority === null sur le compte mint
 * - Exclut la PDA exacte de la bonding curve et calcule Top10 %, plus gros détenteur et clusters égaux
 */
export async function fetchOnChainPumpMintSafetyAudit(
  mint: string,
  rpcUrl: string,
  fetchFn?: RpcFetchFn
): Promise<OnChainMintSafetyAudit | null> {
  if (!mint || !mint.endsWith('pump') || !rpcUrl) return null;

  const now = Date.now();
  const cached = onChainSafetyCache.get(mint);
  if (cached && now - cached.fetchedAt < 45_000) {
    return cached.audit;
  }

  let bondingCurvePda: string;
  try {
    bondingCurvePda = derivePumpBondingCurvePda(mint);
  } catch {
    return null;
  }

  const runFetch: RpcFetchFn =
    fetchFn ||
    ((url, init) => fetch(url, init) as unknown as Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>);

  const saveCache = (audit: OnChainMintSafetyAudit | null) => {
    onChainSafetyCache.set(mint, { fetchedAt: Date.now(), audit });
    if (onChainSafetyCache.size > 300) {
      const oldest = onChainSafetyCache.keys().next().value;
      if (oldest) onChainSafetyCache.delete(oldest);
    }
    return audit;
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2400);
  try {
    const batchResp = await runFetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify([
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'getAccountInfo',
          params: [mint, { encoding: 'jsonParsed' }],
        },
        {
          jsonrpc: '2.0',
          id: 2,
          method: 'getTokenLargestAccounts',
          params: [mint],
        },
      ]),
    });
    if (!batchResp.ok) return null;

    const batchJson = (await batchResp.json()) as Array<{
      id?: number;
      result?: {
        value?:
          | {
              data?: {
                parsed?: {
                  info?: {
                    mintAuthority?: string | null;
                    freezeAuthority?: string | null;
                    supply?: string;
                    decimals?: number;
                  };
                };
              };
            }
          | Array<{ address?: string; amount?: string; uiAmount?: number | null }>;
      };
    }>;

    if (!Array.isArray(batchJson)) return null;
    const mintEntry = batchJson.find((r) => r.id === 1)?.result?.value as
      | {
          data?: {
            parsed?: {
              info?: {
                mintAuthority?: string | null;
                freezeAuthority?: string | null;
                supply?: string;
              };
            };
          };
        }
      | undefined;
    const largestEntry = batchJson.find((r) => r.id === 2)?.result?.value as
      | Array<{ address?: string; amount?: string; uiAmount?: number | null }>
      | undefined;

    const info = mintEntry?.data?.parsed?.info;
    if (!info || !Array.isArray(largestEntry) || largestEntry.length === 0) {
      return saveCache(null);
    }

    const totalSupplyRaw = Number(info.supply || 0);
    if (!Number.isFinite(totalSupplyRaw) || totalSupplyRaw <= 0) {
      return saveCache(null);
    }

    const mintAuthorityActive = info.mintAuthority !== null && info.mintAuthority !== undefined;
    const freezeAuthorityActive = info.freezeAuthority !== null && info.freezeAuthority !== undefined;

    const topTokenAccounts = largestEntry
      .filter((item) => item.address && Number(item.amount || 0) > 0)
      .slice(0, 12);
    if (topTokenAccounts.length === 0) return saveCache(null);

    const ownerResp = await runFetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getMultipleAccounts',
        params: [topTokenAccounts.map((a) => a.address), { encoding: 'jsonParsed' }],
      }),
    });
    if (!ownerResp.ok) return null;

    const ownerJson = (await ownerResp.json()) as {
      result?: {
        value?: Array<{
          data?: { parsed?: { info?: { owner?: string } } };
        } | null>;
      };
    };
    const ownerAccounts = ownerJson?.result?.value;
    if (!Array.isArray(ownerAccounts)) return null;

    const nonLpHolders: Array<{ owner: string; pct: number }> = [];
    for (let i = 0; i < topTokenAccounts.length; i += 1) {
      const amountRaw = Number(topTokenAccounts[i].amount || 0);
      const pct = (amountRaw / totalSupplyRaw) * 100;
      const owner = ownerAccounts[i]?.data?.parsed?.info?.owner || '';
      if (!owner) continue;
      if (
        owner === bondingCurvePda ||
        owner === PUMP_PROGRAM_ID ||
        owner === '11111111111111111111111111111111'
      ) {
        continue;
      }
      nonLpHolders.push({ owner, pct });
    }

    if (nonLpHolders.length < 3) {
      return saveCache(null);
    }

    const top10Slice = nonLpHolders.slice(0, 10);
    const top10HoldersPct = Number(
      top10Slice.reduce((sum, h) => sum + h.pct, 0).toFixed(1)
    );
    const maxSingleHolderPct = Number(
      Math.max(...top10Slice.map((h) => h.pct)).toFixed(1)
    );

    // Heuristic bundle detection: >= 4 wallets holding >= 0.4% within +-1.2% of each other
    const significant = top10Slice.filter((h) => h.pct >= 0.4);
    let maxCluster = 0;
    for (const h of significant) {
      const clusterSize = significant.filter((o) => Math.abs(o.pct - h.pct) <= 1.2).length;
      if (clusterSize > maxCluster) maxCluster = clusterSize;
    }
    const bundledWallets = maxCluster >= 4 ? maxCluster : 0;

    const dangerRisks: string[] = [];
    if (mintAuthorityActive) dangerRisks.push('Mint authority active on-chain');
    if (freezeAuthorityActive) dangerRisks.push('Freeze authority active on-chain');
    if (maxSingleHolderPct > 8) dangerRisks.push(`Single holder > 8% on-chain (${maxSingleHolderPct}%)`);

    return saveCache({
      mintAuthorityActive,
      freezeAuthorityActive,
      top10HoldersPct,
      maxSingleHolderPct,
      bundledWallets,
      topHolderOwners: top10Slice.map((h) => h.owner).slice(0, 8),
      lpLockedPct: 100,
      lpUnlocked: false,
      risks: ['Audit RPC on-chain (pré-RugCheck)'],
      dangerRisks,
      fetchedAt: Date.now(),
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

