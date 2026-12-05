import { BOT_COMPETITOR_IDS, type BotSlotId } from '../engines/arenaEngine';

export type ExportBotTarget = 'arena' | BotSlotId;

export async function downloadSessionExport(
  format: 'md' | 'json',
  botId: ExportBotTarget = 'baseline__s1_migrated'
): Promise<string> {
  const res = await fetch(`/api/session/export?format=${format}&botId=${encodeURIComponent(botId)}`);
  if (!res.ok) {
    throw new Error(`Export ${format.toUpperCase()} impossible (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/i);
  const stamp = new Date().toISOString().slice(0, 16).replace(/:/g, '-');
  const filename =
    match?.[1] ||
    (botId === 'arena'
      ? `trenchdesk-arena-24h-${stamp}.${format}`
      : `trenchdesk-${botId}-24h-${stamp}.${format}`);

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return filename;
}

export async function downloadAllArenaReports(format: 'md' | 'json'): Promise<string[]> {
  const targets: ExportBotTarget[] = ['arena', ...BOT_COMPETITOR_IDS];
  const downloaded: string[] = [];
  for (const target of targets) {
    const fname = await downloadSessionExport(format, target);
    downloaded.push(fname);
    await new Promise((r) => setTimeout(r, 150));
  }
  return downloaded;
}
