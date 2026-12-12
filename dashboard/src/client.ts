// Connection layer + document model. One singleton `client`; React reads it via useClient().
import { fetchSimPairCode, isDemoPairing } from './simPair';
import { useSyncExternalStore } from 'react';
import { applyCodeTheme } from './theme';
import {
  applyTextChanges,
  type ClientMessage,
  type EditorInfo,
  type OpenFile,
  type PaintLine,
  type PaintMessage,
  type RunEndState,
  type RunInfo,
  type RunStream,
  type ServerMessage,
  type TextChange,
} from '../../shared/src';
import { applyPalette, shiftPaint } from './paint';

export type ConnState = 'connecting' | 'unpaired' | 'connected' | 'reconnecting';
export type RunUiState = 'idle' | RunEndState | 'running';

export interface OutChunk { id: number; stream: RunStream; text: string }

export interface AppState {
  conn: ConnState;
  /** Seconds until the next reconnect attempt (reconnecting only). */
  countdown: number | null;
  pairError: string | null;
  pairing: boolean;
  workspace: string | null;
  editor: EditorInfo | null;
  /** Files open in VS Code's text tabs, in tab order (the switcher's list). */
  files: OpenFile[];
  lines: string[];
  /** Exact VS Code colours per line (undefined = not painted yet), or null before the first paint. */
  paint: Array<PaintLine | undefined> | null;
  /** Bumped whenever VS Code scrolls, so the viewer follows even back to the same line. */
  viewTick: number;
  run: RunInfo | null;
  runState: RunUiState;
  exitCode: number | null;
  durationMs: number | null;
  output: OutChunk[];
  /** Last protocol-level error not tied to a request (e.g. RATE_LIMITED). */
  notice: string | null;
}

export type ReqResult =
  | { ok: true; data?: { version?: number; line?: number; runId?: string } }
  | { ok: false; code: string; message: string };

type Distribute<M> = M extends { reqId: string } ? Omit<M, 'reqId'> : never;
export type Req = Distribute<ClientMessage>;

export const STALE_CODES = ['STALE_VERSION', 'CURSOR_MOVED'];
export const STALE_MESSAGE = 'The file changed. Check the preview and insert again.';

const TOKEN_KEY = 'tabletCompanion.token';
const BACKOFF_S = [1, 2, 4, 8, 15];
const PING_MS = 10_000;
const SILENCE_MS = 25_000;
const REQ_TIMEOUT_MS = 20_000;
const MAX_OUTPUT_CHARS = 200_000;
export const UNKNOWN_OUTCOME = 'Unknown outcome; check the code.';

function newReqId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  let s = '';
  bytes.forEach((b) => { s += b.toString(16).padStart(2, '0'); });
  const uuid = typeof crypto.randomUUID === 'function' ? crypto.randomUUID().replace(/-/g, '') : s;
  return `r${uuid}`.slice(0, 40);
}

const initial: AppState = {
  conn: 'connecting',
  countdown: null,
  pairError: null,
  pairing: false,
  workspace: null,
  editor: null,
  files: [],
  lines: [''],
  paint: null,
  viewTick: 0,
  run: null,
  runState: 'idle',
  exitCode: null,
  durationMs: null,
  output: [],
  notice: null,
};

class Client {
  private state: AppState = initial;
  /** Exact copy of the extension's last paint, and the edits made since (to line the colours up meanwhile). */
  private mirror: { uri: string; seq: number; version: number; lines: PaintLine[] } | null = null;
  private since: Array<{ version: number; changes: TextChange[] }> = [];
  private listeners = new Set<() => void>();
  private ws: WebSocket | null = null;
  private attempt = 0;
  private lastMsgAt = 0;
  private pingTimer: number | undefined;
  private watchdog: number | undefined;
  private retryTimer: number | undefined;
  private countdownTimer: number | undefined;
  private pending = new Map<string, { resolve: (r: ReqResult) => void; timer: number }>();
  private refreshing = false;
  private chunkId = 0;
  private started = false;

  // ---- store
  // Updates are applied to `state` at once but published to React at most once per frame: a print
  // loop or fast typing in VS Code sends hundreds of messages a second, and rendering after each one
  // kept the tablet busy for minutes. Request results publish first, so callers never see old state.
  private published: AppState = initial;
  private frame: number | undefined;
  private frameFallback: number | undefined;
  private outputChars = 0;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getState = () => this.published;
  private set(patch: Partial<AppState>) {
    this.state = { ...this.state, ...patch };
    if (this.frame !== undefined) return;
    this.frame = requestAnimationFrame(this.publish);
    // requestAnimationFrame does not run while the page is hidden; publish anyway, just less often.
    this.frameFallback = window.setTimeout(this.publish, 100);
  }
  private publish = () => {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    window.clearTimeout(this.frameFallback);
    this.frame = undefined;
    this.frameFallback = undefined;
    if (this.published === this.state) return;
    this.published = this.state;
    this.listeners.forEach((l) => l());
  };

  // ---- lifecycle
  start() {
    if (this.started) return;
    this.started = true;
    this.demo = isDemoPairing(location.search, location.hostname);
    window.addEventListener('online', () => {
      if (this.state.conn === 'reconnecting') this.connectNow();
    });
    if (this.demo) {
      // Tablet preview: always begin on the pairing screen, with no saved pairing.
      try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
      this.set({ conn: 'unpaired', pairError: null });
      return;
    }
    const m = /[#&]pair=([^&]+)/.exec(location.hash);
    if (m) {
      const code = decodeURIComponent(m[1]).trim();
      history.replaceState(null, '', location.pathname + location.search);
      void this.pair(code);
      return;
    }
    if (this.token()) this.connect();
    else this.unpaired(null);
  }

  /** Unpaired because there is no valid token (not because the user chose Forget). */
  private unpaired(pairError: string | null) {
    this.set({ conn: 'unpaired', pairError });
    void this.autoPair();
  }

  // PC simulator only (see simPair.ts): fetch a code and pair, at most 3 times per page load
  // (reset once connected), so a failing simulator cannot cause a loop.
  private autoPairTries = 0;
  /** Demo pairing in the tablet preview (see simPair.ts). */
  demo = false;
  private async autoPair() {
    if (this.demo || this.autoPairTries >= 3 || this.state.pairing) return;
    this.autoPairTries++;
    const code = await fetchSimPairCode(location.hostname);
    if (code && this.state.conn === 'unpaired' && !this.state.pairing) await this.pair(code);
  }

  private token(): string | null {
    try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
  }

  /** Pairs with a code; resolves true once a token is stored (then connects), false otherwise. */
  async pair(code: string): Promise<boolean> {
    this.set({ pairing: true, pairError: null });
    if (this.demo) {
      // Any code typed in the tablet preview: pair with a real one-time code from the simulator instead.
      const real = await fetchSimPairCode(location.hostname);
      if (!real) { this.set({ pairing: false, pairError: 'Demo pairing needs the PC simulator.', conn: 'unpaired' }); return false; }
      code = real;
    }
    try {
      const res = await fetch('/api/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code.trim() }),
      });
      if (!res.ok) {
        const msg = res.status === 401
          ? 'That code is wrong or has expired. Use the code currently shown in VS Code.'
          : `Pairing failed (HTTP ${res.status}).`;
        this.set({ pairing: false, pairError: msg, conn: 'unpaired' });
        return false;
      }
      const body = (await res.json()) as { token?: string };
      if (!body.token) throw new Error('No token in response');
      localStorage.setItem(TOKEN_KEY, body.token);
      this.set({ pairing: false, pairError: null });
      this.attempt = 0;
      this.connect();
      return true;
    } catch (e) {
      this.set({ pairing: false, pairError: `Could not reach VS Code: ${(e as Error).message}`, conn: 'unpaired' });
      return false;
    }
  }

  retryNow() { if (this.state.conn === 'reconnecting') this.connectNow(); }

  clearOutput() { this.outputChars = 0; this.set({ output: [] }); }

  forget() {
    try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
    this.teardown();
    this.set({ conn: 'unpaired', editor: null, files: [], lines: [''], run: null });
  }

  private connectNow() {
    window.clearTimeout(this.retryTimer);
    window.clearInterval(this.countdownTimer);
    this.connect();
  }

  private connect() {
    const token = this.token();
    if (!token) { this.set({ conn: 'unpaired' }); return; }
    this.teardown();
    this.set({ conn: this.attempt === 0 ? 'connecting' : 'reconnecting', countdown: null });
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    let ws: WebSocket;
    try { ws = new WebSocket(`${proto}://${location.host}/ws`); } catch { this.scheduleRetry(); return; }
    this.ws = ws;
    this.lastMsgAt = Date.now();
    ws.onopen = () => {
      if (this.ws !== ws) return;
      ws.send(JSON.stringify({ type: 'auth', token }));
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      this.lastMsgAt = Date.now();
      let msg: ServerMessage;
      try { msg = JSON.parse(String(ev.data)) as ServerMessage; } catch { return; }
      this.handle(msg);
    };
    ws.onclose = (ev) => this.dropped(ws, ev.code);
    ws.onerror = () => { /* close follows */ };
  }

  private teardown() {
    window.clearInterval(this.pingTimer);
    window.clearInterval(this.watchdog);
    window.clearTimeout(this.retryTimer);
    window.clearInterval(this.countdownTimer);
    const ws = this.ws;
    this.ws = null;
    if (ws) { ws.onclose = null; ws.onmessage = null; try { ws.close(); } catch { /* ignore */ } }
  }

  private dropped(ws: WebSocket, code: number) {
    if (this.ws !== ws) return;
    this.teardown();
    this.failPending();
    if (code === 4401) {
      try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
      this.unpaired('Pairing expired. Pair again.');
      return;
    }
    this.scheduleRetry();
  }

  private scheduleRetry() {
    const delay = BACKOFF_S[Math.min(this.attempt, BACKOFF_S.length - 1)];
    this.attempt++;
    let left = delay;
    this.set({ conn: 'reconnecting', countdown: left });
    this.countdownTimer = window.setInterval(() => {
      left = Math.max(0, left - 1);
      this.set({ countdown: left });
    }, 1000);
    this.retryTimer = window.setTimeout(() => this.connectNow(), delay * 1000);
  }

  private failPending() {
    for (const [, p] of this.pending) { window.clearTimeout(p.timer); p.resolve({ ok: false, code: 'UNKNOWN_OUTCOME', message: UNKNOWN_OUTCOME }); }
    this.pending.clear();
  }

  // ---- incoming
  private handle(msg: ServerMessage) {
    switch (msg.type) {
      case 'auth.ok':
        this.attempt = 0;
        this.autoPairTries = 0;
        this.set({ conn: 'connected', countdown: null, notice: null });
        this.pingTimer = window.setInterval(() => this.sendRaw({ type: 'ping' }), PING_MS);
        this.watchdog = window.setInterval(() => {
          if (Date.now() - this.lastMsgAt > SILENCE_MS && this.ws) this.dropped(this.ws, 4000);
        }, 5000);
        return;
      case 'auth.failed':
        try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
        this.teardown();
        this.failPending();
        this.unpaired('Pairing is no longer valid. Pair again.');
        return;
      case 'pong':
        return;
      case 'context': {
        const ed = msg.context.editor;
        const run = msg.context.run;
        applyCodeTheme(msg.context.theme);
        this.mirror = null;
        this.since = [];
        this.set({
          workspace: msg.context.workspace,
          editor: ed,
          files: msg.context.files ?? [],
          lines: ed ? ed.text.split(/\r\n|\n/) : [''],
          paint: null,
          viewTick: this.state.viewTick + 1,
          run,
          runState: run ? 'running' : this.state.runState === 'running' ? 'idle' : this.state.runState,
        });
        return;
      }
      case 'doc.changes': {
        const ed = this.state.editor;
        if (!ed || ed.uri !== msg.uri || msg.version <= ed.version) { this.refresh(); return; }
        if (this.mirror) {
          this.since.push({ version: msg.version, changes: msg.changes });
          if (this.since.length > 200) this.since.shift();
        }
        this.set({
          editor: { ...ed, version: msg.version, isDirty: msg.isDirty },
          lines: applyTextChanges(this.state.lines, msg.changes),
          paint: this.mirror && this.mirror.version === msg.version ? this.mirror.lines
            : this.state.paint ? shiftPaint(this.state.paint, msg.changes) : null,
        });
        return;
      }
      case 'cursor': {
        const ed = this.state.editor;
        if (ed && ed.uri === msg.uri) {
          const anchor = msg.anchorLine === undefined || msg.anchorCharacter === undefined
            ? { line: msg.line, character: msg.character } : { line: msg.anchorLine, character: msg.anchorCharacter };
          this.set({ editor: { ...ed, cursor: { line: msg.line, character: msg.character }, anchor } });
        }
        return;
      }
      case 'view': {
        const ed = this.state.editor;
        if (ed && ed.uri === msg.uri) this.set({ editor: { ...ed, topLine: msg.topLine }, viewTick: this.state.viewTick + 1 });
        return;
      }
      case 'files':
        this.set({ files: msg.files });
        return;
      case 'paint':
        this.onPaint(msg);
        return;
      case 'result': {
        const p = this.pending.get(msg.reqId);
        if (!p) return;
        this.pending.delete(msg.reqId);
        window.clearTimeout(p.timer);
        this.publish();
        if (msg.ok) p.resolve({ ok: true, data: msg.data });
        else {
          if (STALE_CODES.includes(msg.error.code)) this.refresh();
          p.resolve({ ok: false, code: msg.error.code, message: msg.error.message });
        }
        return;
      }
      case 'run.started':
        this.outputChars = 0;
        this.set({ run: msg.run, runState: 'running', exitCode: null, durationMs: null, output: [] });
        return;
      case 'run.output':
        this.appendOutput(msg.stream, msg.data);
        return;
      case 'run.exited':
        this.set({ run: null, runState: msg.state, exitCode: msg.exitCode, durationMs: msg.durationMs });
        return;
      case 'error':
        this.set({ notice: `${msg.error.code}: ${msg.error.message}` });
        return;
    }
  }

  private appendOutput(stream: RunStream, text: string) {
    const out = this.state.output.slice();
    const last = out[out.length - 1];
    if (last && last.stream === stream) out[out.length - 1] = { ...last, text: last.text + text };
    else out.push({ id: ++this.chunkId, stream, text });
    this.outputChars += text.length;
    // Keep the newest MAX_OUTPUT_CHARS: drop whole old chunks, then cut the front of the oldest one
    // (a single long print loop is one chunk, which the old whole-chunk trim never shortened).
    let drop = 0;
    while (this.outputChars > MAX_OUTPUT_CHARS && drop < out.length - 1 && this.outputChars - out[drop].text.length >= MAX_OUTPUT_CHARS) {
      this.outputChars -= out[drop].text.length;
      drop++;
    }
    if (drop > 0) out.splice(0, drop);
    if (this.outputChars > MAX_OUTPUT_CHARS) {
      const first = out[0];
      let kept = first.text.slice(this.outputChars - MAX_OUTPUT_CHARS);
      const c0 = kept.charCodeAt(0);
      if (c0 >= 0xdc00 && c0 <= 0xdfff) kept = kept.slice(1); // never start on half a surrogate pair
      this.outputChars -= first.text.length - kept.length;
      out[0] = { ...first, text: kept };
    }
    this.set({ output: out });
  }

  // ---- outgoing
  private sendRaw(msg: object): boolean {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) { this.ws.send(JSON.stringify(msg)); return true; }
    return false;
  }

  /** Ask the extension for a full context (fire and forget; the answer arrives as `context`). */
  private onPaint(msg: PaintMessage) {
    const ed = this.state.editor;
    if (!ed || ed.uri !== msg.uri) return;
    let lines: PaintLine[];
    if (msg.base === -1) lines = msg.lines;
    else if (this.mirror && this.mirror.uri === msg.uri && this.mirror.seq === msg.base) {
      lines = this.mirror.lines.slice();
      lines.splice(msg.start, msg.removed, ...msg.lines);
    } else { this.refresh(); return; } // missed a paint: ask for everything again
    this.mirror = { uri: msg.uri, seq: msg.seq, version: msg.version, lines };
    applyPalette(msg.palette);
    if (msg.version > ed.version) return; // its text is still on the way; the paint after it lines up
    // Edits newer than this paint: move the colours along with them until the next paint arrives.
    this.since = this.since.filter((c) => c.version > msg.version);
    let shown: Array<PaintLine | undefined> = lines;
    for (const c of this.since) shown = shiftPaint(shown, c.changes);
    this.set({ paint: shown });
  }

  refresh() {
    if (this.refreshing) return;
    this.refreshing = true;
    void this.request({ type: 'context.request' }).finally(() => { this.refreshing = false; });
  }

  /** Send a request and resolve with its result. Never re-sent automatically. */
  request(req: Req): Promise<ReqResult> {
    if (this.state.conn !== 'connected' || !this.ws) {
      return Promise.resolve({ ok: false, code: 'OFFLINE', message: 'Not connected to VS Code.' });
    }
    const reqId = newReqId();
    return new Promise<ReqResult>((resolve) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(reqId);
        resolve({ ok: false, code: 'UNKNOWN_OUTCOME', message: UNKNOWN_OUTCOME });
      }, REQ_TIMEOUT_MS);
      this.pending.set(reqId, { resolve, timer });
      if (!this.sendRaw({ ...req, reqId })) {
        this.pending.delete(reqId);
        window.clearTimeout(timer);
        resolve({ ok: false, code: 'OFFLINE', message: 'Not connected to VS Code.' });
      }
    });
  }
}

export const client = new Client();

export function useClient(): AppState {
  return useSyncExternalStore(client.subscribe, client.getState);
}
