// The link inside the pairing QR code (no vscode import, so it can be unit tested).

/** Builds the link inside the QR. LAN addresses first (true wireless), 127.0.0.1 last (adb reverse). */
export function pairingLink(urls: readonly string[], port: number, code: string): string {
  const hosts: string[] = [];
  for (const u of urls) {
    try { const h = new URL(u).hostname; if (h && !hosts.includes(h)) hosts.push(h); } catch { /* skip */ }
  }
  const lan = hosts.filter((h) => h !== '127.0.0.1' && h !== 'localhost');
  const ordered = [...lan, '127.0.0.1'];
  const [first, ...rest] = ordered;
  const extra = rest.length > 0 ? `&hosts=${rest.map((h) => `${h}:${port}`).join(',')}` : '';
  return `http://${first}:${port}/#pair=${encodeURIComponent(code)}${extra}`;
}
