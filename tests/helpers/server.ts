import { createHash } from 'node:crypto';
import http from 'node:http';
import WebSocket from 'ws';
import {
  CompanionServer, createCompanionServer, HandlerResult, InMemoryDeviceStore, MessageHandler, RequestMessage,
  ServerOptions,
} from '../../extension/src/server/companionServer';
import { LIMITS } from '../../shared/src';

export const sha256hex = (s: string) => createHash('sha256').update(s).digest('hex');
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export type AnyMsg = Record<string, any>;

export interface TestHandler extends MessageHandler {
  calls: RequestMessage[];
  connected: number;
  disconnected: number;
  active: number;
  maxActive: number;
  impl: (msg: RequestMessage) => Promise<HandlerResult>;
}

export function makeHandler(): TestHandler {
  const h: TestHandler = {
    calls: [], connected: 0, disconnected: 0, active: 0, maxActive: 0,
    impl: async () => ({ ok: true, data: { version: 1 } }),
    onConnected(conn) {
      h.connected++;
      conn.send({ type: 'context', context: { workspace: null, editor: null, run: null } });
    },
    async handle(msg) {
      h.calls.push(msg);
      h.active++;
      h.maxActive = Math.max(h.maxActive, h.active);
      try { return await h.impl(msg); } finally { h.active--; }
    },
    onDisconnected() { h.disconnected++; },
  };
  return h;
}

export interface Harness {
  server: CompanionServer;
  handler: TestHandler;
  devices: InMemoryDeviceStore;
  logs: string[];
  port: number;
  origin: string;
  clients: Client[];
  idle: number;
  pairToken(): Promise<{ token: string; deviceId: string; code: string }>;
  connect(opts?: ConnectOpts): Promise<Client>;
  authed(token?: string): Promise<Client>;
  stop(): Promise<void>;
}

export async function startHarness(over: Partial<ServerOptions> = {}): Promise<Harness> {
  const handler = makeHandler();
  const devices = new InMemoryDeviceStore();
  const logs: string[] = [];
  const h = { idle: 0 } as Harness;
  const server = createCompanionServer({
    port: 0, hosts: ['127.0.0.1'], staticDir: null, devices, handler,
    log: (l) => logs.push(l), onIdle: () => { h.idle++; }, ...over,
  });
  await server.start();
  Object.assign(h, {
    server, handler, devices, logs, port: server.port, origin: `http://127.0.0.1:${server.port}`, clients: [] as Client[],
  });
  h.pairToken = async () => {
    const { code } = server.createPairingCode();
    const r = await httpReq({ port: h.port, method: 'POST', path: '/api/pair', body: JSON.stringify({ code }) });
    if (r.status !== 200) throw new Error(`pairing failed ${r.status} ${r.body}`);
    const j = JSON.parse(r.body);
    return { token: j.token, deviceId: j.deviceId, code };
  };
  h.connect = async (o) => {
    const c = new Client(h.port, o);
    h.clients.push(c);
    await c.opened;
    return c;
  };
  h.authed = async (token) => {
    const t = token ?? (await h.pairToken()).token;
    const c = await h.connect();
    c.send({ type: 'auth', token: t });
    await c.waitFor((m) => m.type === 'auth.ok');
    return c;
  };
  h.stop = async () => {
    for (const c of h.clients) c.terminate();
    await server.stop();
  };
  return h;
}

export interface HttpOpts {
  port: number; method?: string; path?: string; host?: string | null; origin?: string | null;
  body?: string | Buffer; headers?: Record<string, string>; hostName?: string;
}
export interface HttpRes { status: number; headers: http.IncomingHttpHeaders; body: string }

/** Raw HTTP request with full control over Host and Origin (Node fetch would not let us set Host). */
export function httpReq(o: HttpOpts): Promise<HttpRes> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { ...(o.headers ?? {}) };
    const host = o.host === undefined ? `127.0.0.1:${o.port}` : o.host;
    if (host !== null) headers.Host = host;
    const origin = o.origin === undefined ? `http://127.0.0.1:${o.port}` : o.origin;
    if (origin !== null) headers.Origin = origin;
    if (o.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(Buffer.byteLength(o.body));
    }
    const req = http.request({ host: '127.0.0.1', port: o.port, method: o.method ?? 'GET', path: o.path ?? '/', headers, setHost: false, agent: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(8000, () => req.destroy(new Error('http timeout')));
    if (o.body !== undefined) req.write(o.body);
    req.end();
  });
}

export const pairReq = (port: number, code: unknown, extra: Partial<HttpOpts> = {}) =>
  httpReq({ port, method: 'POST', path: '/api/pair', body: JSON.stringify({ code }), ...extra });

export interface ConnectOpts { origin?: string | null; host?: string }

export class Client {
  ws: WebSocket;
  messages: AnyMsg[] = [];
  closed: { code: number; reason: string } | null = null;
  rejected: number | null = null;
  opened: Promise<void>;
  private waiters: (() => void)[] = [];

  constructor(port: number, o: ConnectOpts = {}) {
    const headers: Record<string, string> = {};
    const origin = o.origin === undefined ? `http://127.0.0.1:${port}` : o.origin;
    if (origin !== null) headers.Origin = origin;
    if (o.host !== undefined) headers.Host = o.host;
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers });
    this.opened = new Promise<void>((resolve, reject) => {
      this.ws.on('open', () => resolve());
      this.ws.on('unexpected-response', (_req, res) => { this.rejected = res.statusCode ?? 0; res.resume(); reject(new RejectedError(this.rejected)); });
      this.ws.on('error', (e) => reject(e));
    });
    this.opened.catch(() => undefined);
    this.ws.on('message', (d) => {
      try { this.messages.push(JSON.parse(d.toString())); } catch { this.messages.push({ type: '__unparsable__', raw: d.toString() }); }
      this.wake();
    });
    this.ws.on('close', (code, reason) => { this.closed = { code, reason: reason.toString() }; this.wake(); });
  }

  private wake() { for (const w of this.waiters.splice(0)) w(); }

  send(msg: unknown) { this.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg)); }
  sendRaw(data: string | Buffer) { this.ws.send(data); }
  terminate() { try { this.ws.terminate(); } catch { /* ignore */ } }

  waitFor(pred: (m: AnyMsg) => boolean, timeout = 4000, from = 0): Promise<AnyMsg> {
    return this.until(() => this.messages.slice(from).find(pred), timeout, 'message');
  }

  waitResult(reqId: string, timeout = 4000): Promise<AnyMsg> {
    return this.waitFor((m) => m.type === 'result' && m.reqId === reqId, timeout);
  }

  async waitClose(timeout = 4000): Promise<{ code: number; reason: string }> {
    return this.until(() => this.closed ?? undefined, timeout, 'close');
  }

  results(reqId: string) { return this.messages.filter((m) => m.type === 'result' && m.reqId === reqId); }

  private until<T>(get: () => T | undefined, timeout: number, what: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`timeout waiting for ${what}; got ${JSON.stringify(this.messages)} closed=${JSON.stringify(this.closed)}`)), timeout);
      const check = () => {
        const v = get();
        if (v !== undefined) { clearTimeout(t); resolve(v); } else this.waiters.push(check);
      };
      check();
    });
  }
}

export class RejectedError extends Error {
  constructor(public status: number) { super(`upgrade rejected with ${status}`); }
}

export const uri = 'file:///w/a.py';
export const cmd = (reqId: string, command = 'undo') => ({ type: 'edit.command', reqId, target: { uri, version: 1 }, command });
export const ctxReq = (reqId: string) => ({ type: 'context.request', reqId });
export { LIMITS };
