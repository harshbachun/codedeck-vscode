/* On-demand server soak: `npm run test:soak` (SOAK_MINUTES, default 15). Not part of the default Vitest include. */
import WebSocket from 'ws';
import { sha256hex, startHarness, httpReq, sleep } from '../helpers/server';

const MINUTES = Number(process.env.SOAK_MINUTES ?? 15);
const endAt = Date.now() + MINUTES * 60_000;
const gc: (() => void) | undefined = (globalThis as any).gc;
const stats: Record<string, number> = {};
const bump = (k: string, n = 1) => { stats[k] = (stats[k] ?? 0) + n; };
const unhandled: string[] = [];
process.on('uncaughtException', (e) => { unhandled.push('uncaught: ' + e.stack); bump('uncaughtException'); });
process.on('unhandledRejection', (e) => { unhandled.push('rejection: ' + String(e)); bump('unhandledRejection'); });

const running = () => Date.now() < endAt;
let rid = 0;
const nextId = () => `r${++rid}`;

/** Lean client: counts messages instead of storing them. */
function lean(port: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { Origin: `http://127.0.0.1:${port}` } });
  const c = { ws, results: 0, rateLimited: 0, errors: {} as Record<string, number>, authOk: false, closeCode: null as number | null, authFailed: false,
    last: null as any };
  ws.on('message', (d) => {
    let m: any; try { m = JSON.parse(d.toString()); } catch { bump('unparsable_from_server'); return; }
    c.last = m;
    if (m.type === 'auth.ok') c.authOk = true;
    else if (m.type === 'auth.failed') c.authFailed = true;
    else if (m.type === 'result') c.results++;
    else if (m.type === 'error') { c.errors[m.error?.code] = (c.errors[m.error?.code] ?? 0) + 1; if (m.error?.code === 'RATE_LIMITED') c.rateLimited++; }
  });
  ws.on('close', (code) => { c.closeCode = code; });
  ws.on('error', () => { /* counted by caller via open promise */ });
  const opened = new Promise<boolean>((res) => { ws.on('open', () => res(true)); ws.on('error', () => res(false)); ws.on('unexpected-response', () => res(false)); });
  return Object.assign(c, { opened });
}
async function until(pred: () => boolean, ms = 3000) { const t = Date.now(); while (!pred()) { if (Date.now() - t > ms) return false; await sleep(10); } return true; }

async function main() {
  const h = await startHarness();
  const srv: any = h.server;
  const heapSamples: { t: number; heap: number; conns: number; sockets: number }[] = [];
  const listenerSamples: any[] = [];
  const listeners = () => ({
    http: h.server && srv.httpServers.map((s: any) => ({ upgrade: s.listenerCount('upgrade'), request: s.listenerCount('request'), connection: s.listenerCount('connection'), error: s.listenerCount('error') })),
    wss: srv.wss ? { connection: srv.wss.listenerCount('connection'), clients: srv.wss.clients?.size } : null,
    // The replay cache is per connection (since 2026-12-04): report the total over open sockets.
    sockets: srv.sockets.size, authed: srv.authed.size,
    cache: [...srv.sockets].reduce((n: number, s: any) => n + (s.cache?.size ?? 0), 0),
    staticCache: srv.staticCache?.size ?? 0,
  });
  let maxConns = 0;
  const sample = () => {
    gc?.();
    const conns = h.server.connectionCount; maxConns = Math.max(maxConns, conns);
    heapSamples.push({ t: Math.round((Date.now() - (endAt - MINUTES * 60_000)) / 1000), heap: process.memoryUsage().heapUsed, conns, sockets: srv.sockets.size });
    listenerSamples.push(listeners());
    h.handler.calls.length = 0; h.logs.splice(0).forEach((l) => { if (/error/i.test(l)) bump('server_log_error:' + l.slice(0, 60)); else bump('server_log_other'); });
  };
  const maxHandlerActive = () => h.handler.maxActive;
  let idemCount = 0;
  const baseImpl = h.handler.impl;
  h.handler.impl = async (m) => { if (m.reqId.startsWith('idem')) idemCount++; return baseImpl(m); };

  const { token } = await h.pairToken();
  const startHeap = (() => { gc?.(); return process.memoryUsage().heapUsed; })();
  sample();
  const sampler = setInterval(sample, 30_000);

  // 3 steady clients at ~20 msg/s (limit 30/s); 4th slot is used by churn.
  const steady = async (i: number) => {
    while (running()) {
      const c = lean(h.port);
      if (!(await c.opened)) { bump('steady_open_fail'); await sleep(200); continue; }
      c.ws.send(JSON.stringify({ type: 'auth', token }));
      if (!(await until(() => c.authOk))) { bump('steady_auth_fail'); c.ws.terminate(); continue; }
      let sent = 0;
      const sessionEnd = Date.now() + 60_000;
      while (running() && Date.now() < sessionEnd && c.ws.readyState === WebSocket.OPEN) {
        const batch = 4;
        for (let k = 0; k < batch; k++) { c.ws.send(JSON.stringify({ type: 'context.request', reqId: nextId() })); sent++; }
        await sleep(200); // 20/s
      }
      await sleep(100);
      bump('steady_sent', sent); bump('steady_results', c.results);
      if (c.rateLimited) bump('UNEXPECTED_steady_rate_limited', c.rateLimited);
      if (c.closeCode !== null && running() && c.ws.readyState !== WebSocket.OPEN) bump('UNEXPECTED_steady_closed_' + c.closeCode);
      c.ws.close(); await sleep(50);
    }
  };

  const authedLean = async () => {
    const c = lean(h.port);
    if (!(await c.opened)) { bump('churn_open_fail'); return null; }
    c.ws.send(JSON.stringify({ type: 'auth', token }));
    if (!(await until(() => c.authOk || c.authFailed || c.closeCode !== null))) { bump('churn_auth_timeout'); c.ws.terminate(); return null; }
    if (!c.authOk) { bump('churn_auth_refused'); c.ws.terminate(); return null; }
    return c;
  };

  const scenarios: Record<string, () => Promise<void>> = {
    async pairConnect() {
      const code = h.server.createPairingCode().code;
      const r = await httpReq({ port: h.port, method: 'POST', path: '/api/pair', body: JSON.stringify({ code }) });
      if (r.status !== 200) { bump('pair_fail_' + r.status); return; }
      const t = JSON.parse(r.body).token;
      const c = lean(h.port); if (!(await c.opened)) { bump('pair_open_fail'); return; }
      c.ws.send(JSON.stringify({ type: 'auth', token: t }));
      if (!(await until(() => c.authOk || c.authFailed))) bump('pair_auth_timeout');
      else if (c.authOk) { c.ws.send(JSON.stringify({ type: 'context.request', reqId: nextId() })); await until(() => c.results > 0); if (!c.results) bump('pair_no_result'); bump('pair_ok'); }
      else bump('pair_auth_failed_' + (c.closeCode ?? 'x'));
      c.ws.close(); await sleep(30);
    },
    async burst() {
      const c = await authedLean(); if (!c) return;
      for (let i = 0; i < 50; i++) c.ws.send(JSON.stringify({ type: 'context.request', reqId: nextId() }));
      await sleep(300);
      if (c.rateLimited > 0) bump('burst50_rate_limited_ok'); else bump('DEFECT_burst50_no_rate_limit_error');
      if (c.closeCode !== null) bump('burst50_closed_' + c.closeCode);
      c.ws.terminate(); await sleep(30);
    },
    async hugeBurst() {
      const c = await authedLean(); if (!c) return;
      for (let i = 0; i < 300; i++) { try { c.ws.send(JSON.stringify({ type: 'context.request', reqId: nextId() })); } catch { break; } }
      const closed = await until(() => c.closeCode !== null, 3000);
      bump(closed ? 'burst300_closed_' + c.closeCode : 'DEFECT_burst300_not_closed');
      c.ws.terminate(); await sleep(30);
    },
    async malformed() {
      const c = await authedLean(); if (!c) return;
      for (const raw of ['{not json', '[]', 'null', '{"type":"nope","reqId":"a"}', '{"type":"context.request"}', '{"type":"context.request","reqId":"' + 'x'.repeat(100) + '"}',
        '{"type":"edit.command","reqId":"m1","command":123}', '\u0000\u0001', '{"__proto__":{"x":1},"type":"context.request","reqId":"pp1"}']) {
        c.ws.send(raw); await sleep(40);
      }
      await sleep(100);
      bump('malformed_errors', Object.values(c.errors).reduce((a, b) => a + b, 0));
      if (c.closeCode !== null) bump('malformed_closed_' + c.closeCode);
      c.ws.terminate(); await sleep(30);
    },
    async oversize() {
      const c = await authedLean(); if (!c) return;
      try { c.ws.send(JSON.stringify({ type: 'context.request', reqId: nextId(), pad: 'x'.repeat(70 * 1024) })); } catch { /* */ }
      const closed = await until(() => c.closeCode !== null, 3000);
      bump(closed ? 'oversize_closed_' + c.closeCode : 'DEFECT_oversize_not_closed');
      c.ws.terminate(); await sleep(30);
    },
    async binary() {
      const c = await authedLean(); if (!c) return;
      c.ws.send(Buffer.from([1, 2, 3]));
      const closed = await until(() => c.closeCode !== null, 3000);
      bump(closed ? 'binary_closed_' + c.closeCode : 'DEFECT_binary_not_closed');
      c.ws.terminate(); await sleep(30);
    },
    async abrupt() {
      const c = await authedLean(); if (!c) return;
      for (let i = 0; i < 5; i++) c.ws.send(JSON.stringify({ type: 'context.request', reqId: nextId() }));
      // destroy the raw socket mid-frame
      const sock: any = (c.ws as any)._socket;
      sock.write(Buffer.from([0x81, 0x7e, 0x10, 0x00, 0x41, 0x42]));
      sock.destroy(); bump('abrupt_destroy'); await sleep(50);
    },
    async idempotent() {
      const c = await authedLean(); if (!c) return;
      const id = 'idem' + nextId(); const before = idemCount;
      const m = JSON.stringify({ type: 'edit.command', reqId: id, target: { uri: 'file:///w/a.py', version: 1 }, command: 'undo' });
      c.ws.send(m); await until(() => c.results >= 1); c.ws.send(m); await until(() => c.results >= 2);
      if (idemCount - before === 1 && c.results === 2) bump('idempotent_ok'); else bump(`DEFECT_idempotent_calls${idemCount - before}_results${c.results}`);
      c.ws.close(); await sleep(30);
    },
    async storm() {
      const cs = Array.from({ length: 20 }, () => lean(h.port));
      const ok = await Promise.all(cs.map((c) => c.opened));
      const n = ok.filter(Boolean).length; bump('storm_accepted', n); bump('storm_refused', 20 - n);
      if (n > 8) bump('DEFECT_storm_pending_cap_exceeded');
      for (const c of cs) c.ws.terminate();
      await sleep(100);
    },
    async fifth() {
      const c = await authedLean(); if (!c) return;
      c.ws.close(); await sleep(30);
    },
  };
  const order = ['pairConnect', 'burst', 'malformed', 'idempotent', 'abrupt', 'oversize', 'storm', 'pairConnect', 'hugeBurst', 'binary', 'idempotent', 'abrupt', 'storm'];
  const churn = async () => {
    let i = 0;
    while (running()) {
      const name = order[i++ % order.length];
      try { await scenarios[name](); bump('scn_' + name); } catch (e) { bump('SCENARIO_EXCEPTION_' + name); unhandled.push(name + ': ' + (e as Error).stack); }
      await sleep(250);
    }
  };

  await Promise.all([steady(0), steady(1), steady(2), churn()]);
  clearInterval(sampler);
  // final: close everything
  await sleep(1500);
  const connsBeforeClose = h.server.connectionCount;
  sample();
  const endHeap = heapSamples[heapSamples.length - 1].heap;
  const finalConns = h.server.connectionCount, finalSockets = srv.sockets.size;
  const listenersAtEnd = listeners();
  await h.stop();
  const out = {
    minutes: MINUTES, heapStartMB: +(startHeap / 1048576).toFixed(1), heapEndMB: +(endHeap / 1048576).toFixed(1),
    heapSamplesMB: heapSamples.map((s) => `${s.t}s:${(s.heap / 1048576).toFixed(1)}/c${s.conns}/s${s.sockets}`).join(' '),
    maxConns, maxHandlerActive: maxHandlerActive(), connsBeforeClose, finalConns, finalSockets,
    devices: (await h.devices.list()).length, listenersAtEnd, firstListeners: listenerSamples[0], stats, unhandled: unhandled.slice(0, 5),
    gcAvailable: !!gc,
  };
  console.log(JSON.stringify(out, null, 1));
  process.exit(unhandled.length || Object.keys(stats).some((k) => k.startsWith('DEFECT') || k.startsWith('UNEXPECTED') || k.startsWith('SCENARIO')) || finalConns !== 0 ? 1 : 0);
}
void sha256hex;
main().catch((e) => { console.error('SOAK CRASH', e); process.exit(2); });
