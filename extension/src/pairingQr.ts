// Pairing by QR code: a panel in VS Code shows a QR code the tablet app scans.
// The QR holds an ordinary link, http://<laptop>:<port>/#pair=<code>&hosts=<other addresses>, so it also
// works when opened in a browser on the same network. The tablet app tries every listed address and
// uses the first one that answers. The code inside is the same short-lived pairing code shown as text.
import * as QRCode from 'qrcode';
import * as vscode from 'vscode';
export { pairingLink } from './pairLink';

let panel: vscode.WebviewPanel | undefined;

/** Opens (or refreshes) the QR panel. `newCode` is the command that makes a fresh code. */
export async function showPairingQr(link: string, code: string, ttlMs: number, newCodeCommand: string): Promise<void> {
  const svg = await QRCode.toString(link, { type: 'svg', errorCorrectionLevel: 'M', margin: 2, color: { dark: '#000000', light: '#ffffff' } });
  if (!panel) {
    panel = vscode.window.createWebviewPanel('tabletCompanionQr', 'Pair tablet (QR)', vscode.ViewColumn.Beside, {
      enableScripts: false, enableCommandUris: [newCodeCommand], retainContextWhenHidden: false,
    });
    panel.onDidDispose(() => { panel = undefined; });
  } else {
    panel.reveal(vscode.ViewColumn.Beside, true);
  }
  const until = new Date(Date.now() + ttlMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  panel.webview.html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<style>
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 24px; text-align: center; }
  .qr { display: inline-block; background: #fff; padding: 12px; border-radius: 12px; width: min(360px, 80vw); }
  .qr svg { width: 100%; height: auto; display: block; }
  .code { font-size: 28px; letter-spacing: .3em; font-family: var(--vscode-editor-font-family); margin: 16px 0 4px; }
  .muted { color: var(--vscode-descriptionForeground); }
  ol { text-align: left; display: inline-block; line-height: 1.7; }
  a.btn { display: inline-block; margin-top: 12px; padding: 6px 14px; border-radius: 4px; text-decoration: none;
    background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
</style></head><body>
<h2>Pair your tablet</h2>
<div class="qr">${svg}</div>
<div class="code">${esc(code)}</div>
<div class="muted">Valid until ${esc(until)} (2 minutes), one tablet.</div>
<ol>
  <li>Open <b>Tablet Companion</b> on the tablet.</li>
  <li>Tap <b>Scan QR code</b> and point the camera at this code.</li>
  <li>The app connects and pairs by itself.</li>
</ol>
<div><a class="btn" href="command:${esc(newCodeCommand)}">New code</a></div>
<p class="muted">Or type the code above on the tablet's pairing screen.</p>
</body></html>`;
}

export function closePairingQr(): void {
  panel?.dispose();
}
