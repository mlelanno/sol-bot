import fs from 'node:fs';
import path from 'node:path';
import type { KolSignal, TradeRecord, WalletTradeEvent } from '../engines/tradingEngine';
import type { TokenReplaySample } from '../engines/selfLearningEngine';

export interface WalletDirectoryEntry {
  address: string;
  name: string;
}

export interface WalletRollingQuality {
  address: string;
  name: string;
  rollingWinratePct: number | null;
  rollingTradesCount: number;
  rollingWinsCount: number;
  windowSize: number;
  updatedAt: string;
}

interface TriggeredTradeOutcome {
  sellAtMs: number;
  isWin: boolean;
}

export function computeRollingWalletWinrates(params: {
  wallets: WalletDirectoryEntry[];
  botTradesList: TradeRecord[][];
  replaySamples?: TokenReplaySample[];
  signalsByMint?: Map<string, KolSignal[]>;
  tapeEvents?: WalletTradeEvent[];
  windowSize?: number;
  nowIso?: string;
}): Map<string, WalletRollingQuality> {
  const windowSize = Math.max(1, Math.round(params.windowSize ?? 20));
  const updatedAt = params.nowIso || new Date().toISOString();

  // Indexe les adresses sans ambiguïté de nom (évite les faux positifs quand plusieurs wallets partagent un alias)
  const nameToAddresses = new Map<string, string[]>();
  const validWalletAddresses = new Set<string>();
  for (const w of params.wallets) {
    const addr = (w.address || '').trim();
    if (!addr) continue;
    validWalletAddresses.add(addr);
    const normName = (w.name || '').trim().toLowerCase();
    if (normName) {
      const list = nameToAddresses.get(normName) || [];
      if (!list.includes(addr)) list.push(addr);
      nameToAddresses.set(normName, list);
    }
  }

  const uniqueAddressByLowerName = new Map<string, string>();
  for (const [normName, addrs] of nameToAddresses.entries()) {
    if (addrs.length === 1) {
      uniqueAddressByLowerName.set(normName, addrs[0]);
    }
  }

  const replayByMint = new Map<string, TokenReplaySample>();
  for (const s of params.replaySamples || []) {
    if (s?.mint) replayByMint.set(s.mint, s);
  }

  const tapeBuysByMint = new Map<string, Array<{ walletAddress: string; atMs: number }>>();
  for (const ev of params.tapeEvents || []) {
    if (!ev || ev.side !== 'BUY' || !ev.mint || !ev.walletAddress) continue;
    const atMs = Date.parse(ev.timestamp);
    const list = tapeBuysByMint.get(ev.mint) || [];
    list.push({ walletAddress: ev.walletAddress.trim(), atMs: Number.isFinite(atMs) ? atMs : 0 });
    tapeBuysByMint.set(ev.mint, list);
  }

  const outcomesByWallet = new Map<string, TriggeredTradeOutcome[]>();

  for (const botTrades of params.botTradesList) {
    const sortedTrades = [...botTrades].sort(
      (a, b) => (Date.parse(a.timestamp) || 0) - (Date.parse(b.timestamp) || 0)
    );
    const latestBuyByMint = new Map<string, { atMs: number; kolNames: string[] }>();

    for (const tr of sortedTrades) {
      if (!tr?.mint) continue;
      const trMs = Date.parse(tr.timestamp) || 0;

      if (tr.action === 'BUY') {
        latestBuyByMint.set(tr.mint, {
          atMs: trMs,
          kolNames: Array.isArray(tr.kols) ? tr.kols : [],
        });
        continue;
      }

      if (tr.action !== 'SELL') continue;
      const buyInfo = latestBuyByMint.get(tr.mint);
      const buyAtMs = buyInfo ? buyInfo.atMs : trMs;
      const triggeredWallets = new Set<string>();

      // 1. Correspondance exacte par adresse sur les arrivées KOL chronologiques (at <= buyAtMs)
      const replay = replayByMint.get(tr.mint);
      if (replay?.kolArrivals) {
        for (const arr of replay.kolArrivals) {
          if (arr?.wallet && arr.at <= buyAtMs && validWalletAddresses.has(arr.wallet)) {
            triggeredWallets.add(arr.wallet);
          }
        }
      }

      // 2. Correspondance exacte via les achats KOL sur le tape temps réel antérieurs au BUY
      const tapeBuys = tapeBuysByMint.get(tr.mint) || [];
      for (const tb of tapeBuys) {
        if (tb.atMs <= buyAtMs && validWalletAddresses.has(tb.walletAddress)) {
          triggeredWallets.add(tb.walletAddress);
        }
      }

      // 3. Correspondance via webhookSignalsByMint si disponible et cohérente avec les noms du BUY
      const mintSignals = params.signalsByMint?.get(tr.mint) || [];
      const kolNameSet = new Set(
        (buyInfo?.kolNames?.length ? buyInfo.kolNames : tr.kols || []).map((n) =>
          String(n).trim().toLowerCase()
        )
      );
      for (const sig of mintSignals) {
        if (!sig?.wallet || !validWalletAddresses.has(sig.wallet)) continue;
        if (kolNameSet.size === 0 || kolNameSet.has((sig.name || '').trim().toLowerCase())) {
          triggeredWallets.add(sig.wallet);
        }
      }

      // 4. Fallback par nom uniquement si ce nom correspond à UNE seule adresse unique
      for (const normName of kolNameSet) {
        const uniqueAddr = uniqueAddressByLowerName.get(normName);
        if (uniqueAddr) {
          triggeredWallets.add(uniqueAddr);
        }
      }

      const isWin = tr.pnlSol > 0;
      for (const walletAddr of triggeredWallets) {
        const list = outcomesByWallet.get(walletAddr) || [];
        list.push({ sellAtMs: trMs, isWin });
        outcomesByWallet.set(walletAddr, list);
      }
    }
  }

  const result = new Map<string, WalletRollingQuality>();
  for (const w of params.wallets) {
    const addr = (w.address || '').trim();
    if (!addr || result.has(addr)) continue;

    const allOutcomes = (outcomesByWallet.get(addr) || []).sort((a, b) => a.sellAtMs - b.sellAtMs);
    const recent = allOutcomes.slice(-windowSize);
    const winsCount = recent.filter((o) => o.isWin).length;
    const rollingWinratePct =
      recent.length > 0 ? Number(((winsCount / recent.length) * 100).toFixed(1)) : null;

    result.set(addr, {
      address: addr,
      name: (w.name || addr.slice(0, 6)).trim(),
      rollingWinratePct,
      rollingTradesCount: recent.length,
      rollingWinsCount: winsCount,
      windowSize,
      updatedAt,
    });
  }

  return result;
}

export function loadWalletRollingStatsFromDisk(
  filePath: string
): Map<string, WalletRollingQuality> {
  const out = new Map<string, WalletRollingQuality>();
  try {
    if (!fs.existsSync(filePath)) return out;
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown;
    if (!raw || typeof raw !== 'object') return out;
    const entries = Array.isArray((raw as { wallets?: unknown }).wallets)
      ? ((raw as { wallets: WalletRollingQuality[] }).wallets)
      : [];
    for (const item of entries) {
      if (item && typeof item.address === 'string' && item.address.trim()) {
        out.set(item.address.trim(), item);
      }
    }
  } catch {
    // Fallback propre sur Map vide
  }
  return out;
}

export function saveWalletRollingStatsToDisk(
  filePath: string,
  statsMap: Map<string, WalletRollingQuality>
): boolean {
  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${filePath}.tmp`;
    const payload = {
      updatedAt: new Date().toISOString(),
      walletsCount: statsMap.size,
      wallets: Array.from(statsMap.values()).filter((w) => w.rollingTradesCount > 0),
    };
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf-8');
    fs.renameSync(tmpPath, filePath);
    return true;
  } catch {
    return false;
  }
}
