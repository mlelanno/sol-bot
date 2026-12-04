import crypto from 'node:crypto';
import { getEffectiveSolPriceUsd } from './liveSolanaFeed';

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

  const safeSolUsd = solPriceUsd > 0 ? solPriceUsd : getEffectiveSolPriceUsd();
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
