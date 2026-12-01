export async function downloadSessionExport(format: 'md' | 'json'): Promise<string> {
  const res = await fetch(`/api/session/export?format=${format}`);
  if (!res.ok) {
    throw new Error(`Export ${format.toUpperCase()} impossible (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/i);
  const stamp = new Date().toISOString().slice(0, 16).replace(/:/g, '-');
  const filename =
    match?.[1] ||
    (format === 'json'
      ? `trenchdesk-session-24h-${stamp}.json`
      : `trenchdesk-recap-24h-${stamp}.md`);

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
