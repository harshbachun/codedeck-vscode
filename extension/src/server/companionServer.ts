// Local HTTP + WebSocket server. No `vscode` import: it is tested directly with Node.

import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Duplex } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { randomUUID } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import {
  ClientMessage, HEALTH_PATH, IDEMPOTENT_TYPES, LIMITS, PAIR_PATH, PROTOCOL_VERSION, ProtocolError,
  ResultData, ServerMessage, WS_PATH, parseClientMessage,
} from '../../../shared/src';
import { Device, DeviceStore, InMemoryDeviceStore, findDeviceByToken, hashToken, newToken } from './deviceStore';
import { servedFont } from '../editor/fonts';
import { PairingManager } from './pairing';

export { InMemoryDeviceStore };
export type { Device, DeviceStore };

export interface Connection {
  readonly id: string;
  readonly deviceId: string;
  send(msg: ServerMessage): void;
  close(code?: number, reason?: string): void;
}
export type HandlerResult = { ok: true; data?: ResultData } | { ok: false; error: ProtocolError };
export type RequestMessage = Exclude<ClientMessage, { type: 'auth' } | { type: 'ping' }>;
export interface MessageHandler {
  onConnected(conn: Connection): void | Promise<void>;
  handle(msg: RequestMessage, conn: Connection): Promise<HandlerResult>;
  onDisconnected?(conn: Connection): void;
}
export interface ServerOptions {
  port: number;
  hosts: string[];
  staticDir: string | null;
  devices: DeviceStore;
  handler: MessageHandler;
  log?: (line: string) => void;
  limits?: Partial<typeof LIMITS>;
  onIdle?: () => void;
  /** Additive: called whenever the number of authenticated connections changes. */
  onConnectionCountChange?: (count: number) => void;
  /** PC simulator only: handles /__studio and /__studio/*. Never set by the extension. */
  devRoutes?: (req: http.IncomingMessage, res: http.ServerResponse, ctx: DevRouteContext) => Promise<boolean>;
}
export interface DevRouteContext {
  pathname: string;
  originOk: boolean;
  reply(status: number, type: string, body: string | Buffer, extra?: http.OutgoingHttpHeaders): void;
}
export interface CompanionServer {
  start(): Promise<void>;
  stop(): Promise<void>;
  createPairingCode(): { code: string; expiresAt: number };
  broadcast(msg: ServerMessage): void;
  revokeAll(): Promise<void>;
  readonly connectionCount: number;
  readonly port: number;
  readonly urls: string[];
}

export function isAllowedBindAddress(addr: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(addr);
  if (!m) return false;
  const o = m.slice(1).map(Number);
  if (o.some((n) => n > 255)) return false;
  const [a, b] = o;
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function privateIPv4Addresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list ?? []) {
      const v4 = ni.family === 'IPv4' || (ni.family as unknown) === 4;
      if (v4 && !ni.internal && isAllowedBindAddress(ni.address) && !out.includes(ni.address)) out.push(ni.address);
    }
  }
  return out;
}

const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.svg', '.json', '.map', '.txt', '.ttf']);
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8',
  '.otf': 'font/otf', '.woff': 'font/woff',
};

const MAX_PENDING_SOCKETS = 8;
const MAX_AUTHED_CONNECTIONS = 4;

const DASHBOARD_MISSING = 'Dashboard not built — run npm run build:dashboard';

interface ConnState {
  id: string;
  ws: WebSocket;
  authed: boolean;
  closed: boolean;
  conn: Connection | null;
  queue: Promise<void>;
  stamps: number[];
  authTimer: NodeJS.Timeout | null;
  /** Per-connection idempotency LRU (discarded with the connection). */
  cache: Map<string, ServerMessage>;
}

function rawToString(data: unknown): string {
  if (Array.isArray(data)) return Buffer.concat(data as Buffer[]).toString('utf8');
  if (Buffer.isBuffer(data)) return data.toString('utf8');
  return Buffer.from(data as ArrayBuffer).toString('utf8');
}

class Server implements CompanionServer {
  private readonly limits: typeof LIMITS;
  private readonly pairing: PairingManager;
  private readonly httpServers: http.Server[] = [];
  private wss: WebSocketServer | null = null;
  private readonly sockets = new Set<ConnState>();
  private readonly authed = new Set<ConnState>();
  private readonly staticCache = new Map<string, { mtimeMs: number; raw: Buffer; gz: Buffer | null }>();
  private allowedHosts = new Set<string>();
  private allowedOrigins = new Set<string>();
  private idleTimer: NodeJS.Timeout | null = null;
  private running = false;
  private _port = 0;
  private hosts: string[] = [];

  constructor(private readonly opts: ServerOptions) {
    this.limits = { ...LIMITS, ...(opts.limits ?? {}) } as typeof LIMITS;
    this.pairing = new PairingManager({ ttlMs: this.limits.pairingCodeTtlMs, maxAttempts: this.limits.maxPairingAttempts });
  }

  get connectionCount(): number { return this.authed.size; }
  get port(): number { return this._port; }
  get urls(): string[] { return this.hosts.map((h) => `http://${h}:${this._port}`); }

  private log(line: string): void { this.opts.log?.(line); }

  // ------------------------------------------------------------------ lifecycle

  async start(): Promise<void> {
    if (this.running) throw new Error('Server already started');
    const hosts = [...new Set(this.opts.hosts)];
    if (hosts.length === 0) throw new Error('No hosts to bind');
    for (const h of hosts) {
      if (!isAllowedBindAddress(h)) {
        const err = new Error(`Refusing to bind to non-private address ${h}`) as Error & { code: string };
        err.code = 'INVALID_HOST';
        throw err;
      }
    }
    this.hosts = hosts;
    this.wss = new WebSocketServer({ noServer: true, maxPayload: this.limits.maxMessageBytes });
    let port = this.opts.port;
    try {
      for (const host of hosts) {
        const srv = http.createServer((req, res) => { void this.onHttp(req, res); });
        srv.on('upgrade', (req, socket, head) => this.onUpgrade(req, socket, head));
        await new Promise<void>((resolve, reject) => {
          const onError = (e: Error) => reject(e);
          srv.once('error', onError);
          srv.listen(port, host, () => { srv.off('error', onError); resolve(); });
        });
        srv.on('error', (e) => this.log(`http error: ${e.message}`));
        this.httpServers.push(srv);
        if (port === 0) port = (srv.address() as AddressInfo).port;
      }
    } catch (e) {
      await this.shutdown();
      throw e;
    }
    this._port = port;
    this.allowedHosts = new Set([...hosts, 'localhost'].map((h) => `${h}:${port}`));
    this.allowedOrigins = new Set([...this.allowedHosts].map((h) => `http://${h}`));
    this.running = true;
    this.armIdle();
    this.log(`listening on ${this.urls.join(', ')}`);
  }

  async stop(): Promise<void> {
    await this.shutdown();
  }

  private async shutdown(): Promise<void> {
    this.running = false;
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; }
    const states = [...this.sockets];
    for (const s of states) {
      if (s.authTimer) clearTimeout(s.authTimer);
      try { s.ws.close(1001, 'server stopping'); } catch { /* already closed */ }
    }
    if (states.length > 0) {
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, 300);
        const check = setInterval(() => {
          if (states.every((s) => s.closed)) { clearTimeout(t); clearInterval(check); resolve(); }
        }, 10);
        t.unref();
        check.unref();
        setTimeout(() => clearInterval(check), 400).unref();
      });
    }
    for (const s of states) { try { s.ws.terminate(); } catch { /* ignore */ } }
    this.wss?.close();
    this.wss = null;
    const servers = this.httpServers.splice(0);
    await Promise.all(servers.map((srv) => new Promise<void>((resolve) => {
      srv.close(() => resolve());
      srv.closeAllConnections();
    })));
    this.sockets.clear();
    this.authed.clear();
    for (const s of states) s.cache.clear();
    this.pairing.clear();
  }

  private armIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    if (!this.opts.onIdle || !this.running) return;
    this.idleTimer = setTimeout(() => { this.idleTimer = null; this.opts.onIdle?.(); }, this.limits.idleStopMs);
    this.idleTimer.unref();
  }

  // ------------------------------------------------------------------ public API

  createPairingCode(): { code: string; expiresAt: number } {
    return this.pairing.create();
  }

  broadcast(msg: ServerMessage): void {
    const text = JSON.stringify(msg);
    for (const s of this.authed) this.sendRaw(s, text);
  }

  async revokeAll(): Promise<void> {
    await this.opts.devices.clear();
    for (const s of [...this.sockets]) this.closeSocket(s.ws, 4401, 'revoked');
  }

  // ------------------------------------------------------------------ HTTP

  private hostOk(req: http.IncomingMessage): boolean {
    const h = req.headers.host;
    return typeof h === 'string' && this.allowedHosts.has(h.toLowerCase());
  }

  private originOk(req: http.IncomingMessage): boolean {
    const o = req.headers.origin;
    return typeof o === 'string' && this.allowedOrigins.has(o.toLowerCase());
  }

  private reply(
    req: http.IncomingMessage, res: http.ServerResponse, status: number, type: string, body: string | Buffer,
    extra: http.OutgoingHttpHeaders = {},
  ): void {
    const host = req.headers.host ?? '';
    res.writeHead(status, {
      'Content-Type': type,
      'Content-Security-Policy': `default-src 'self'; connect-src 'self' ws://${host}; img-src 'self' data:; style-src 'self' 'unsafe-inline'`,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
      ...extra,
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  private json(req: http.IncomingMessage, res: http.ServerResponse, status: number, value: unknown): void {
    this.reply(req, res, status, 'application/json; charset=utf-8', JSON.stringify(value));
  }

  private async onHttp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    try {
      if (!this.hostOk(req)) { this.reply(req, res, 403, 'text/plain; charset=utf-8', 'Forbidden'); return; }
      const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
      if (this.opts.devRoutes && (pathname === '/__studio' || pathname.startsWith('/__studio/'))) {
        const ctx: DevRouteContext = {
          pathname,
          originOk: this.originOk(req),
          reply: (status, type, body, extra) => this.reply(req, res, status, type, body, extra),
        };
        if (await this.opts.devRoutes(req, res, ctx)) return;
      }
      if (pathname === PAIR_PATH) {
        if (req.method !== 'POST') { this.reply(req, res, 405, 'text/plain; charset=utf-8', 'Method not allowed'); return; }
        this.handlePair(req, res);
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        this.reply(req, res, 405, 'text/plain; charset=utf-8', 'Method not allowed');
        return;
      }
      if (pathname === HEALTH_PATH) { this.json(req, res, 200, { ok: true, protocol: PROTOCOL_VERSION }); return; }
      if (pathname.startsWith('/fonts/')) { await this.serveFont(req, res, pathname); return; }
      await this.serveStatic(req, res, pathname);
    } catch (e) {
      this.log(`http handler error: ${(e as Error).message}`);
      if (!res.headersSent) this.reply(req, res, 500, 'text/plain; charset=utf-8', 'Internal error');
      else res.destroy();
    }
  }

  private handlePair(req: http.IncomingMessage, res: http.ServerResponse): void {
    if (!this.originOk(req)) { this.reply(req, res, 403, 'text/plain; charset=utf-8', 'Forbidden origin'); return; }
    const declared = Number(req.headers['content-length'] ?? 0);
    if (declared > 1024) { this.reply(req, res, 413, 'text/plain; charset=utf-8', 'Too large'); req.destroy(); return; }
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    req.on('data', (c: Buffer) => {
      if (over) return;
      size += c.length;
      if (size > 1024) {
        over = true;
        this.reply(req, res, 413, 'text/plain; charset=utf-8', 'Too large');
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (over) return;
      void this.finishPair(req, res, Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', () => { /* client went away */ });
  }

  private async finishPair(req: http.IncomingMessage, res: http.ServerResponse, body: string): Promise<void> {
    try {
      let parsed: unknown;
      try { parsed = JSON.parse(body); } catch { this.json(req, res, 400, { error: 'Invalid JSON' }); return; }
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)
        || typeof (parsed as { code?: unknown }).code !== 'string'
        || Object.keys(parsed).some((k) => k !== 'code')) {
        this.json(req, res, 400, { error: 'Expected {"code": string}' });
        return;
      }
      if (!this.pairing.redeem((parsed as { code: string }).code)) {
        this.json(req, res, 401, { error: 'Invalid or expired code' });
        return;
      }
      const token = newToken();
      const existing = await this.opts.devices.list();
      const device: Device = {
        id: randomUUID(), tokenHash: hashToken(token), createdAt: Date.now(), label: `Tablet ${existing.length + 1}`,
      };
      await this.opts.devices.add(device);
      this.json(req, res, 200, { token, deviceId: device.id });
    } catch (e) {
      this.log(`pair error: ${(e as Error).message}`);
      if (!res.headersSent) this.json(req, res, 500, { error: 'Internal error' });
    }
  }

  /** /fonts/<index>/<file name>: only the editor font files listed by fonts.ts, never any other path. */
  private async serveFont(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): Promise<void> {
    const m = /^\/fonts\/(\d{1,2})\/([^/]{1,120})$/.exec(pathname);
    let name = '';
    try { name = m ? decodeURIComponent(m[2]) : ''; } catch { /* bad escape */ }
    const font = m && name ? servedFont(Number(m[1]), name) : undefined;
    if (!font) { this.reply(req, res, 404, 'text/plain; charset=utf-8', 'Not found'); return; }
    try {
      const st = await fs.promises.stat(font.file);
      const ext = path.extname(font.file).toLowerCase();
      const file = await this.loadStatic(font.file, st.mtimeMs, ext);
      const extra: http.OutgoingHttpHeaders = { 'Cache-Control': 'no-cache' };
      let body = file.raw;
      if (file.gz) {
        extra.Vary = 'Accept-Encoding';
        if (/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) { body = file.gz; extra['Content-Encoding'] = 'gzip'; }
      }
      this.reply(req, res, 200, MIME[ext] ?? 'application/octet-stream', body, extra);
    } catch {
      this.reply(req, res, 404, 'text/plain; charset=utf-8', 'Not found');
    }
  }

  private async serveStatic(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): Promise<void> {
    const root = this.opts.staticDir;
    const missing = () => this.reply(req, res, 503, 'text/plain; charset=utf-8', DASHBOARD_MISSING);
    let rel: string;
    try { rel = decodeURIComponent(pathname); } catch { this.reply(req, res, 400, 'text/plain; charset=utf-8', 'Bad request'); return; }
    if (rel.includes('\0')) { this.reply(req, res, 400, 'text/plain; charset=utf-8', 'Bad request'); return; }
    if (rel === '/') {
      if (!root) { missing(); return; }
      try {
        const data = await fs.promises.readFile(path.join(root, 'index.html'));
        this.reply(req, res, 200, MIME['.html'], data);
      } catch { missing(); }
      return;
    }
    if (!root) { this.reply(req, res, 404, 'text/plain; charset=utf-8', 'Not found'); return; }
    try {
      const rootReal = await fs.promises.realpath(root);
      const real = await fs.promises.realpath(path.resolve(rootReal, '.' + rel));
      if (!real.startsWith(rootReal + path.sep)) throw new Error('outside root');
      const st = await fs.promises.stat(real);
      if (!st.isFile()) throw new Error('not a file');
      const ext = path.extname(real).toLowerCase();
      const file = await this.loadStatic(real, st.mtimeMs, ext);
      const extra: http.OutgoingHttpHeaders = {};
      // Vite names files in assets/ by content hash, so they can be cached for good; index.html stays no-store.
      if (rel.startsWith('/assets/')) extra['Cache-Control'] = 'public, max-age=31536000, immutable';
      let body = file.raw;
      if (file.gz) {
        extra.Vary = 'Accept-Encoding';
        if (/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) { body = file.gz; extra['Content-Encoding'] = 'gzip'; }
      }
      this.reply(req, res, 200, MIME[ext] ?? 'application/octet-stream', body, extra);
    } catch {
      this.reply(req, res, 404, 'text/plain; charset=utf-8', 'Not found');
    }
  }

  /** Reads a dashboard file once (until it changes on disk) and keeps a gzip copy of text files. */
  private async loadStatic(real: string, mtimeMs: number, ext: string): Promise<{ raw: Buffer; gz: Buffer | null }> {
    const hit = this.staticCache.get(real);
    if (hit && hit.mtimeMs === mtimeMs) return hit;
    const raw = await fs.promises.readFile(real);
    const gz = COMPRESSIBLE.has(ext) && raw.length > 1024 ? gzipSync(raw, { level: 9 }) : null;
    const entry = { mtimeMs, raw, gz: gz && gz.length < raw.length ? gz : null };
    if (this.staticCache.size >= 64) this.staticCache.clear(); // the dashboard is a handful of files
    this.staticCache.set(real, entry);
    return entry;
  }

  // ------------------------------------------------------------------ WebSocket

  private onUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer): void {
    const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    const refuse = (status: string) => {
      socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      socket.destroy();
    };
    if (!this.running || !this.wss) { refuse('503 Service Unavailable'); return; }
    if (!this.hostOk(req) || !this.originOk(req)) { refuse('403 Forbidden'); return; }
    if (pathname !== WS_PATH) { refuse('404 Not Found'); return; }
    let pending = 0;
    for (const s of this.sockets) if (!s.authed) pending++;
    if (pending >= MAX_PENDING_SOCKETS) { refuse('503 Service Unavailable'); return; }
    this.wss.handleUpgrade(req, socket, head, (ws) => this.onSocket(ws));
  }

  private closeSocket(ws: WebSocket, code: number, reason: string): void {
    try { ws.close(code, reason); } catch { /* already closing */ }
    setTimeout(() => { try { ws.terminate(); } catch { /* ignore */ } }, 1000).unref();
  }

  private sendRaw(s: ConnState, text: string): void {
    if (s.ws.readyState !== WebSocket.OPEN) return;
    if (s.ws.bufferedAmount > 8 * 1024 * 1024) { s.ws.terminate(); return; }
    s.ws.send(text);
  }

  private onSocket(ws: WebSocket): void {
    const state: ConnState = {
      id: randomUUID(), ws, authed: false, closed: false, conn: null, queue: Promise.resolve(), stamps: [], authTimer: null, cache: new Map(),
    };
    this.sockets.add(state);
    state.authTimer = setTimeout(() => {
      if (!state.authed) this.closeSocket(ws, 4401, 'auth timeout');
    }, this.limits.authTimeoutMs);

    ws.on('error', (e) => this.log(`ws error: ${e.message}`));
    ws.on('message', (data, isBinary) => {
      if (isBinary) { this.closeSocket(ws, 1003, 'text frames only'); return; }
      const now = Date.now();
      state.stamps = state.stamps.filter((t) => now - t < 1000);
      state.stamps.push(now);
      if (state.stamps.length > this.limits.messagesPerSecond * 3) { this.closeSocket(ws, 4429, 'rate limit'); return; }
      if (state.stamps.length > this.limits.messagesPerSecond) {
        this.sendRaw(state, JSON.stringify({ type: 'error', error: { code: 'RATE_LIMITED', message: 'Too many messages.' } }));
        return;
      }
      const raw = rawToString(data);
      state.queue = state.queue.then(() => this.process(state, raw)).catch((e: Error) => this.log(`process error: ${e.message}`));
    });
    ws.on('close', () => {
      state.closed = true;
      state.cache.clear();
      if (state.authTimer) clearTimeout(state.authTimer);
      this.sockets.delete(state);
      if (state.authed) {
        this.authed.delete(state);
        try { if (state.conn) this.opts.handler.onDisconnected?.(state.conn); } catch (e) { this.log(`onDisconnected: ${(e as Error).message}`); }
        this.opts.onConnectionCountChange?.(this.authed.size);
        if (this.authed.size === 0) this.armIdle();
      }
    });
  }

  private async process(state: ConnState, raw: string): Promise<void> {
    if (state.closed) return;
    const parsed = parseClientMessage(raw);
    const send = (m: ServerMessage) => this.sendRaw(state, JSON.stringify(m));

    if (!state.authed) {
      if (!parsed.ok || parsed.value.type !== 'auth') { this.closeSocket(state.ws, 4401, 'auth required'); return; }
      const device = findDeviceByToken(parsed.value.token, await this.opts.devices.list());
      if (state.closed) return;
      if (!device) {
        send({ type: 'auth.failed', reason: 'Invalid token' });
        this.closeSocket(state.ws, 4401, 'auth failed');
        return;
      }
      if (this.authed.size >= MAX_AUTHED_CONNECTIONS) {
        send({ type: 'auth.failed', reason: 'Too many devices connected' });
        this.closeSocket(state.ws, 4429, 'too many devices');
        return;
      }
      state.authed = true;
      if (state.authTimer) { clearTimeout(state.authTimer); state.authTimer = null; }
      const conn: Connection = {
        id: state.id,
        deviceId: device.id,
        send: (m) => send(m),
        close: (code, reason) => this.closeSocket(state.ws, code ?? 1000, reason ?? ''),
      };
      state.conn = conn;
      this.authed.add(state);
      if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; }
      this.opts.onConnectionCountChange?.(this.authed.size);
      send({ type: 'auth.ok', deviceId: device.id, protocol: PROTOCOL_VERSION });
      try { await this.opts.handler.onConnected(conn); } catch (e) { this.log(`onConnected: ${(e as Error).message}`); }
      return;
    }

    if (!parsed.ok) {
      send({ type: 'error', error: parsed.error });
      const reqId = this.readableReqId(raw);
      if (reqId !== null) send({ type: 'result', reqId, ok: false, error: parsed.error });
      return;
    }
    const msg = parsed.value;
    if (msg.type === 'ping') { send({ type: 'pong' }); return; }
    if (msg.type === 'auth') {
      send({ type: 'error', error: { code: 'INVALID_MESSAGE', message: 'Already authenticated.' } });
      return;
    }
    const conn = state.conn!;
    const idempotent = IDEMPOTENT_TYPES.has(msg.type);
    if (idempotent) {
      const cached = this.cacheGet(state, msg.reqId);
      if (cached) { send(cached); return; }
    }
    let out: ServerMessage;
    let cacheable = idempotent;
    try {
      const r = await this.opts.handler.handle(msg, conn);
      out = r.ok
        ? (r.data ? { type: 'result', reqId: msg.reqId, ok: true, data: r.data } : { type: 'result', reqId: msg.reqId, ok: true })
        : { type: 'result', reqId: msg.reqId, ok: false, error: r.error };
    } catch (e) {
      this.log(`handler error: ${(e as Error).message}`);
      cacheable = false;
      out = { type: 'result', reqId: msg.reqId, ok: false, error: { code: 'INTERNAL', message: 'Internal error.' } };
    }
    if (cacheable) this.cachePut(state, msg.reqId, out);
    send(out);
  }

  private readableReqId(raw: string): string | null {
    try {
      const v = JSON.parse(raw) as { reqId?: unknown };
      if (typeof v === 'object' && v !== null && typeof v.reqId === 'string'
        && v.reqId.length > 0 && v.reqId.length <= this.limits.maxReqIdLength) return v.reqId;
    } catch { /* not JSON */ }
    return null;
  }

  private cacheGet(state: ConnState, reqId: string): ServerMessage | undefined {
    const v = state.cache.get(reqId);
    if (v) { state.cache.delete(reqId); state.cache.set(reqId, v); }
    return v;
  }

  private cachePut(state: ConnState, reqId: string, msg: ServerMessage): void {
    state.cache.delete(reqId);
    state.cache.set(reqId, msg);
    while (state.cache.size > this.limits.idempotencyCacheSize) {
      const oldest = state.cache.keys().next().value as string;
      state.cache.delete(oldest);
    }
  }
}

export function createCompanionServer(opts: ServerOptions): CompanionServer {
  return new Server(opts);
}
