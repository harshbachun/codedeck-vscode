import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { pairingLink, showPairingQr } from './pairingQr';
import { DEFAULT_PORT, LIMITS } from '../../shared/src';
import { ContextPublisher } from './editor/contextPublisher';
import { EditorBridge } from './editor/editorBridge';
import { PythonRunner } from './runner/pythonRunner';
import { SecretDeviceStore } from './secretDeviceStore';
import {
  CompanionServer, DeviceStore, createCompanionServer, privateIPv4Addresses,
} from './server/companionServer';

export interface StartOverrides { port?: number; allowLan?: boolean; devices?: DeviceStore; staticDir?: string | null }

export interface TestApi {
  readonly bridge: EditorBridge;
  readonly runner: PythonRunner;
  readonly server: CompanionServer | null;
  start(overrides?: StartOverrides): Promise<CompanionServer | null>;
  stop(): Promise<void>;
}

const CFG = 'tabletCompanion';

class Controller implements vscode.Disposable {
  readonly runner = new PythonRunner();
  readonly publisher: ContextPublisher;
  readonly bridge: EditorBridge;
  private readonly status: vscode.StatusBarItem;
  private readonly out: vscode.OutputChannel;
  private readonly devices: DeviceStore;
  server: CompanionServer | null = null;
  private starting = false;

  constructor(private readonly ctx: vscode.ExtensionContext) {
    this.out = vscode.window.createOutputChannel('Tablet Companion');
    this.devices = new SecretDeviceStore(ctx.secrets);
    this.publisher = new ContextPublisher((m) => this.server?.broadcast(m), this.runner);
    this.bridge = new EditorBridge(this.runner, this.publisher);
    this.status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 50);
    this.status.command = 'tabletCompanion.showMenu';
    this.publisher.start();
    this.render();
    this.status.show();
  }

  private cfg() { return vscode.workspace.getConfiguration(CFG); }

  private render(): void {
    if (this.server) {
      const n = this.server.connectionCount;
      this.status.text = `$(device-mobile) Tablet: on${n > 0 ? ` (${n})` : ''}`;
      this.status.tooltip = `Tablet Companion is running on port ${this.server.port}. ${n} tablet(s) connected.`;
    } else {
      this.status.text = '$(device-mobile) Tablet: off';
      this.status.tooltip = 'Tablet Companion is off. Click for options.';
    }
  }

  async start(overrides: StartOverrides = {}, interactive = true): Promise<CompanionServer | null> {
    if (this.server) {
      if (interactive) this.showPairing();
      return this.server;
    }
    if (this.starting) return null;
    this.starting = true;
    try {
      const cfg = this.cfg();
      const port = overrides.port ?? cfg.get<number>('port', DEFAULT_PORT);
      const allowLan = overrides.allowLan ?? cfg.get<boolean>('allowLan', true);
      const minutes = cfg.get<number>('idleStopMinutes', 30);
      const hosts = ['127.0.0.1'];
      if (allowLan) for (const a of privateIPv4Addresses()) if (!hosts.includes(a)) hosts.push(a);
      const idleMs = Math.min(Math.round(minutes * 60_000), 2_000_000_000);
      const server = createCompanionServer({
        port,
        hosts,
        staticDir: overrides.staticDir !== undefined ? overrides.staticDir : path.join(this.ctx.extensionUri.fsPath, 'media', 'dashboard'),
        devices: overrides.devices ?? this.devices,
        handler: this.bridge,
        log: (l) => this.out.appendLine(l),
        limits: { idleStopMs: idleMs > 0 ? idleMs : LIMITS.idleStopMs },
        onIdle: idleMs > 0 ? () => { void this.onIdle(minutes); } : undefined,
        onConnectionCountChange: () => this.render(),
      });
      try {
        await server.start();
      } catch (e) {
        if ((e as { code?: string }).code === 'EADDRINUSE') {
          void vscode.window.showErrorMessage(`Tablet Companion is already running in another VS Code window (port ${port} is in use).`);
        } else {
          void vscode.window.showErrorMessage(`Tablet Companion could not start: ${(e as Error).message}`);
        }
        return null;
      }
      this.server = server;
      this.render();
      if (interactive) this.showPairing();
      return server;
    } finally {
      this.starting = false;
    }
  }

  async stop(): Promise<void> {
    const s = this.server;
    this.server = null;
    this.render();
    if (s) await s.stop();
  }

  private async onIdle(minutes: number): Promise<void> {
    await this.stop();
    void vscode.window.showInformationMessage(`Tablet Companion stopped after ${minutes} minutes with no tablet connected.`);
  }

  showPairing(): void {
    const s = this.server;
    if (!s) { void vscode.window.showInformationMessage('Tablet Companion is off. Start it first.'); return; }
    const { code } = s.createPairingCode();
    this.exposeCode(code);
    const urls = s.urls.filter((u) => !u.includes('127.0.0.1'));
    const where = (urls.length > 0 ? urls : s.urls).join(' or ');
    void vscode.window.showInformationMessage(
      `Tablet Companion: open ${where} on your tablet and enter code ${code} (valid 2 minutes).`,
      'Show QR code', 'Open in browser', 'New code',
    ).then((choice) => {
      if (choice === 'Show QR code') {
        void showPairingQr(pairingLink(s.urls, s.port, code), code, LIMITS.pairingCodeTtlMs, 'tabletCompanion.pairQr');
      } else if (choice === 'Open in browser') {
        void vscode.env.openExternal(vscode.Uri.parse(`http://127.0.0.1:${s.port}/#pair=${code}`));
      } else if (choice === 'New code') {
        this.showPairing();
      }
    });
  }

  /** A fresh code, shown as a QR the tablet app scans. */
  async showPairingQr(): Promise<void> {
    const s = this.server ?? await this.start({}, false);
    if (!s) { void vscode.window.showInformationMessage('Tablet Companion is off. Start it first.'); return; }
    const { code } = s.createPairingCode();
    this.exposeCode(code);
    await showPairingQr(pairingLink(s.urls, s.port, code), code, LIMITS.pairingCodeTtlMs, 'tabletCompanion.pairQr');
  }

  private exposeCode(code: string): void {
    if (!this.cfg().get<boolean>('dev.exposePairingCode', false)) return;
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!folder) return;
    try {
      const dir = path.join(folder, '.tablet-companion');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'pairing-code.txt'), code, 'utf8');
    } catch (e) {
      this.out.appendLine(`Could not write pairing code file: ${(e as Error).message}`);
    }
  }

  async revoke(): Promise<void> {
    const choice = await vscode.window.showWarningMessage(
      'Revoke all paired tablets? They will have to pair again.', { modal: true }, 'Revoke',
    );
    if (choice !== 'Revoke') return;
    if (this.server) await this.server.revokeAll();
    else await this.devices.clear();
    void vscode.window.showInformationMessage('Tablet Companion: all devices revoked.');
  }

  async showMenu(): Promise<void> {
    const on = this.server !== null;
    const items: Array<vscode.QuickPickItem & { cmd: string }> = on
      ? [
        { label: '$(key) Show pairing code', cmd: 'tabletCompanion.pair' },
        { label: '$(device-camera) Show pairing QR code', cmd: 'tabletCompanion.pairQr' },
        { label: '$(debug-stop) Stop server', cmd: 'tabletCompanion.stop' },
        { label: '$(trash) Revoke all devices', cmd: 'tabletCompanion.revoke' },
      ]
      : [
        { label: '$(play) Start server', cmd: 'tabletCompanion.start' },
        { label: '$(trash) Revoke all devices', cmd: 'tabletCompanion.revoke' },
      ];
    const pick = await vscode.window.showQuickPick(items, { title: 'Tablet Companion' });
    if (pick) await vscode.commands.executeCommand(pick.cmd);
  }

  dispose(): void {
    this.publisher.dispose();
    this.runner.dispose();
    this.status.dispose();
    this.out.dispose();
  }
}

let controller: Controller | null = null;

export function activate(context: vscode.ExtensionContext): { testApi: TestApi } {
  const c = new Controller(context);
  controller = c;
  context.subscriptions.push(
    c,
    vscode.commands.registerCommand('tabletCompanion.start', () => c.start()),
    vscode.commands.registerCommand('tabletCompanion.stop', () => c.stop()),
    vscode.commands.registerCommand('tabletCompanion.pair', () => c.showPairing()),
    vscode.commands.registerCommand('tabletCompanion.pairQr', () => c.showPairingQr()),
    vscode.commands.registerCommand('tabletCompanion.revoke', () => c.revoke()),
    vscode.commands.registerCommand('tabletCompanion.showMenu', () => c.showMenu()),
  );
  // autoStart is an explicit user setting, so show the pairing code just like a manual Start.
  if (vscode.workspace.getConfiguration(CFG).get<boolean>('autoStart', false)) void c.start({}, true);

  const testApi: TestApi = {
    bridge: c.bridge,
    runner: c.runner,
    get server() { return c.server; },
    start: (overrides) => c.start(overrides, false),
    stop: () => c.stop(),
  };
  return { testApi };
}

export async function deactivate(): Promise<void> {
  const c = controller;
  controller = null;
  if (!c) return;
  await c.stop();
  c.runner.dispose();
}
