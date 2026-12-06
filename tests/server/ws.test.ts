import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { Client, cmd, ctxReq, Harness, httpReq, RejectedError, sleep, startHarness, uri } from '../helpers/server';

describe('ws: handshake guards', () => {
  let h: Harness;
  beforeEach(async () => { h = await startHarness(); });
  afterEach(async () => { await h.stop(); });

  it('rejects missing / foreign Origin before the handshake (403)', async () => {
    for (const origin of [null, 'http://evil.com', `http://evil.com:${h.port}`, 'null', `http://127.0.0.1:${h.port + 1}`, `https://127.0.0.1:${h.port}`]) {
      const c = new Client(h.port, { origin });
      await expect(c.opened, String(origin)).rejects.toBeInstanceOf(RejectedError);
      expect(c.rejected, String(origin)).toBe(403);
      c.terminate();
    }
    expect(h.server.connectionCount).toBe(0);
  });
  it('rejects wrong Host header on upgrade (403)', async () => {
    const c = new Client(h.port, { host: `evil.com:${h.port}` });
    await expect(c.opened).rejects.toBeInstanceOf(RejectedError);
    expect(c.rejected).toBe(403);
  });
  it('accepts the localhost origin', async () => {
    const c = new Client(h.port, { origin: `http://localhost:${h.port}`, host: `localhost:${h.port}` });
    await c.opened;
    c.terminate();
  });
  it('only /ws upgrades', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${h.port}/other`, { headers: { Origin: h.origin } });
    const outcome = await new Promise<string>((res) => {
      ws.on('open', () => res('open')); ws.on('error', () => res('error')); ws.on('unexpected-response', () => res('rejected'));
    });
    expect(outcome).not.toBe('open');
    ws.terminate();
  });
});

describe('ws: authentication', () => {
  it('no auth within authTimeoutMs -> close 4401', async () => {
    const h = await startHarness({ limits: { authTimeoutMs: 250 } });
    try {
      const c = await h.connect();
      const t0 = Date.now();
      expect((await c.waitClose()).code).toBe(4401);
      expect(Date.now() - t0).toBeLessThan(2500);
    } finally { await h.stop(); }
  });
  it('good token -> auth.ok then context; counted as a connection', async () => {
    const h = await startHarness();
    try {
      const { token, deviceId } = await h.pairToken();
      const c = await h.connect();
      c.send({ type: 'auth', token });
      const ok = await c.waitFor((m) => m.type === 'auth.ok');
      expect(ok.deviceId).toBe(deviceId);
      expect(ok.protocol).toBe(1);
      await c.waitFor((m) => m.type === 'context');
      expect(c.messages.map((m) => m.type).slice(0, 2)).toEqual(['auth.ok', 'context']);
      expect(h.handler.connected).toBe(1);
      expect(h.server.connectionCount).toBe(1);
      c.terminate();
      await sleep(300);
      expect(h.server.connectionCount).toBe(0);
      expect(h.handler.disconnected).toBe(1);
    } finally { await h.stop(); }
  });
  it('the same token works on several connections', async () => {
    const h = await startHarness();
    try {
      const { token } = await h.pairToken();
      await h.authed(token);
      await h.authed(token);
      expect(h.server.connectionCount).toBe(2);
    } finally { await h.stop(); }
  });
  it('wrong token -> auth.failed then 4401; handler never connected', async () => {
    const h = await startHarness();
    try {
      await h.pairToken();
      const c = await h.connect();
      c.send({ type: 'auth', token: 'wrong-token' });
      await c.waitFor((m) => m.type === 'auth.failed');
      expect((await c.waitClose()).code).toBe(4401);
      expect(h.handler.connected).toBe(0);
      expect(c.messages.find((m) => m.type === 'context')).toBeUndefined();
    } finally { await h.stop(); }
  });
  it('altered tokens fail', async () => {
    const h = await startHarness();
    try {
      const { token } = await h.pairToken();
      const swapped = token.toUpperCase() === token ? token.toLowerCase() : token.toUpperCase();
      for (const t of [`${token}x`, token.slice(1), swapped, ` ${token}`]) {
        const c = await h.connect();
        c.send({ type: 'auth', token: t });
        expect((await c.waitClose()).code).toBe(4401);
      }
    } finally { await h.stop(); }
  });
  it('any other message before auth -> close 4401, nothing handled', async () => {
    const h = await startHarness();
    try {
      for (const m of [{ type: 'ping' }, ctxReq('r1'), cmd('r2'), 'garbage', '{"type":"nope"}']) {
        const c = await h.connect();
        c.send(m);
        expect((await c.waitClose()).code, JSON.stringify(m)).toBe(4401);
        expect(c.messages.find((x) => x.type === 'result' || x.type === 'pong')).toBeUndefined();
      }
      expect(h.handler.calls).toHaveLength(0);
    } finally { await h.stop(); }
  });
  it('oversized token in auth -> 4401', async () => {
    const h = await startHarness();
    try {
      const c = await h.connect();
      c.send({ type: 'auth', token: 'x'.repeat(300) });
      expect((await c.waitClose()).code).toBe(4401);
    } finally { await h.stop(); }
  });
  it('revokeAll clears devices, closes sockets with 4401, token no longer works', async () => {
    const h = await startHarness();
    try {
      const { token } = await h.pairToken();
      const c = await h.authed(token);
      await h.server.revokeAll();
      expect((await c.waitClose()).code).toBe(4401);
      expect(await h.devices.list()).toHaveLength(0);
      const c2 = await h.connect();
      c2.send({ type: 'auth', token });
      await c2.waitFor((m) => m.type === 'auth.failed');
      expect((await c2.waitClose()).code).toBe(4401);
    } finally { await h.stop(); }
  });
  it('a token removed from the store is refused (store is the source of truth)', async () => {
    const h = await startHarness();
    try {
      const { token } = await h.pairToken();
      await h.devices.clear();
      const c = await h.connect();
      c.send({ type: 'auth', token });
      expect((await c.waitClose()).code).toBe(4401);
    } finally { await h.stop(); }
  });
});

describe('ws: protocol handling after auth', () => {
  let h: Harness;
  let c: Client;
  beforeEach(async () => { h = await startHarness(); c = await h.authed(); });
  afterEach(async () => { await h.stop(); });

  it('ping -> pong', async () => {
    c.send({ type: 'ping' });
    await c.waitFor((m) => m.type === 'pong');
  });
  it('malformed JSON -> error INVALID_MESSAGE, connection stays open', async () => {
    c.send('{not json');
    const e = await c.waitFor((m) => m.type === 'error');
    expect(e.error.code).toBe('INVALID_MESSAGE');
    c.send({ type: 'ping' });
    await c.waitFor((m) => m.type === 'pong');
    expect(c.closed).toBeNull();
  });
  it('unknown type -> error UNKNOWN_TYPE', async () => {
    c.send({ type: 'rm.rf' });
    expect((await c.waitFor((m) => m.type === 'error')).error.code).toBe('UNKNOWN_TYPE');
    expect(h.handler.calls).toHaveLength(0);
  });
  it('a second auth message after auth is never passed to the handler', async () => {
    c.send({ type: 'auth', token: 'x' });
    await sleep(200);
    expect(h.handler.calls).toHaveLength(0);
  });
  it('invalid request with readable reqId -> error AND result ok:false with that reqId', async () => {
    c.send({ type: 'edit.generate', reqId: 'bad1', target: { uri, version: 1, cursorLine: 0 }, params: { kind: 'nope' } });
    const r = await c.waitResult('bad1');
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe('INVALID_MESSAGE');
    await c.waitFor((m) => m.type === 'error');
    expect(h.handler.calls).toHaveLength(0);
    expect(c.results('bad1')).toHaveLength(1);
  });
  it('request with a malformed reqId string is refused (error, never handled, any result is ok:false)', async () => {
    c.send({ type: 'context.request', reqId: 'bad id!' });
    await c.waitFor((m) => m.type === 'error');
    await sleep(100);
    expect(c.messages.filter((m) => m.type === 'result' && m.ok === true)).toHaveLength(0);
    expect(h.handler.calls).toHaveLength(0);
  });
  it('request with a non-string reqId gets an error and no result', async () => {
    c.send({ type: 'context.request', reqId: 42 });
    await c.waitFor((m) => m.type === 'error');
    await sleep(100);
    expect(c.messages.filter((m) => m.type === 'result')).toHaveLength(0);
  });
  it('valid request reaches handler and gets exactly one result with the same reqId', async () => {
    h.handler.impl = async () => ({ ok: true, data: { version: 7 } });
    c.send(cmd('ok1', 'indent'));
    const r = await c.waitResult('ok1');
    expect(r).toMatchObject({ type: 'result', reqId: 'ok1', ok: true, data: { version: 7 } });
    await sleep(100);
    expect(c.results('ok1')).toHaveLength(1);
    expect(h.handler.calls).toHaveLength(1);
  });
  it('handler error results are passed through unchanged', async () => {
    h.handler.impl = async () => ({ ok: false, error: { code: 'STALE_VERSION', message: 'stale' } });
    c.send(cmd('e1', 'deleteLine'));
    expect(await c.waitResult('e1')).toMatchObject({ ok: false, error: { code: 'STALE_VERSION', message: 'stale' } });
  });
  it('handles messages of one connection sequentially and in order', async () => {
    const order: string[] = [];
    h.handler.impl = async (m) => {
      const id = (m as { reqId: string }).reqId;
      order.push(`start:${id}`);
      await sleep(id === 'a' ? 150 : 5);
      order.push(`end:${id}`);
      return { ok: true };
    };
    c.send(ctxReq('a'));
    c.send(ctxReq('b'));
    c.send(ctxReq('c'));
    await c.waitResult('c');
    expect(order).toEqual(['start:a', 'end:a', 'start:b', 'end:b', 'start:c', 'end:c']);
    expect(h.handler.maxActive).toBe(1);
    const idx = (id: string) => c.messages.findIndex((m) => m.type === 'result' && m.reqId === id);
    expect(idx('a')).toBeLessThan(idx('b'));
    expect(idx('b')).toBeLessThan(idx('c'));
  });
  it('a throwing handler -> INTERNAL result, connection keeps working, message not leaked', async () => {
    h.handler.impl = async () => { throw new Error('boom /secret/path'); };
    c.send(cmd('t1'));
    const r = await c.waitResult('t1');
    expect(r).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(JSON.stringify(r)).not.toContain('/secret/path');
    h.handler.impl = async () => ({ ok: true });
    c.send(ctxReq('t2'));
    expect((await c.waitResult('t2')).ok).toBe(true);
  });
  it('broadcast reaches authenticated connections only', async () => {
    const unauth = await h.connect();
    h.server.broadcast({ type: 'cursor', uri, line: 3, character: 1 });
    expect(await c.waitFor((m) => m.type === 'cursor')).toMatchObject({ line: 3 });
    await sleep(150);
    expect(unauth.messages).toHaveLength(0);
  });
});

describe('ws: idempotency', () => {
  let h: Harness;
  let c: Client;
  afterEach(async () => { await h.stop(); });

  it('repeated reqId for idempotent types replays the cached result without calling the handler', async () => {
    h = await startHarness();
    c = await h.authed();
    h.handler.impl = async () => ({ ok: true, data: { version: h.handler.calls.length } });
    const msgs = [
      cmd('dup-cmd'),
      { type: 'edit.generate', reqId: 'dup-gen', target: { uri, version: 1, cursorLine: 0 }, params: { kind: 'quick', statement: 'break' } },
      { type: 'edit.insertLine', reqId: 'dup-line', target: { uri, version: 1, cursorLine: 0 }, text: 'x = 1' },
      { type: 'run.start', reqId: 'dup-run', target: { uri } },
    ];
    for (const m of msgs) {
      c.send(m);
      const first = await c.waitResult(m.reqId);
      c.send(m);
      await sleep(120);
      expect(c.results(m.reqId), m.type).toHaveLength(2);
      expect(c.results(m.reqId)[1]).toEqual(first);
    }
    expect(h.handler.calls).toHaveLength(4);
  });
  it('the replay cache is per connection: another client reusing a reqId is handled afresh', async () => {
    h = await startHarness();
    c = await h.authed();
    c.send(cmd('x-conn'));
    await c.waitResult('x-conn');
    const c2 = await h.authed();
    c2.send(cmd('x-conn'));
    await c2.waitResult('x-conn');
    expect(h.handler.calls).toHaveLength(2);
  });
  it('non-idempotent types are re-handled each time', async () => {
    h = await startHarness();
    c = await h.authed();
    c.send(ctxReq('same'));
    await c.waitResult('same');
    c.send(ctxReq('same'));
    await sleep(150);
    expect(h.handler.calls).toHaveLength(2);
    expect(c.results('same')).toHaveLength(2);
  });
  it('an error result for an idempotent request is also replayed', async () => {
    h = await startHarness();
    c = await h.authed();
    h.handler.impl = async () => ({ ok: false, error: { code: 'STALE_VERSION', message: 's' } });
    c.send(cmd('err1'));
    await c.waitResult('err1');
    c.send(cmd('err1'));
    await sleep(150);
    expect(h.handler.calls).toHaveLength(1);
    expect(c.results('err1')).toHaveLength(2);
  });
  it('thrown handler error is not cached', async () => {
    h = await startHarness();
    c = await h.authed();
    h.handler.impl = async () => { throw new Error('x'); };
    c.send(cmd('thr'));
    expect((await c.waitResult('thr')).error.code).toBe('INTERNAL');
    h.handler.impl = async () => ({ ok: true, data: { version: 9 } });
    c.send(cmd('thr'));
    await sleep(150);
    expect(h.handler.calls).toHaveLength(2);
    expect(c.results('thr')[1]).toMatchObject({ ok: true, data: { version: 9 } });
  });
  it('cache is an LRU bounded by idempotencyCacheSize', async () => {
    h = await startHarness({ limits: { idempotencyCacheSize: 3, messagesPerSecond: 1000 } });
    c = await h.authed();
    for (const id of ['r1', 'r2', 'r3', 'r4']) { c.send(cmd(id)); await c.waitResult(id); }
    expect(h.handler.calls).toHaveLength(4);
    c.send(cmd('r4')); // still cached
    await sleep(100);
    expect(h.handler.calls).toHaveLength(4);
    c.send(cmd('r1')); // evicted
    await sleep(100);
    expect(h.handler.calls).toHaveLength(5);
  });
});

describe('ws: limits', () => {
  let h: Harness;
  afterEach(async () => { await h.stop(); });

  it('oversize frame closes with 1009', async () => {
    h = await startHarness();
    const c = await h.authed();
    c.sendRaw(JSON.stringify({ type: 'ping', pad: 'x'.repeat(70_000) }));
    expect((await c.waitClose()).code).toBe(1009);
  });
  it('oversize frame before auth also closes the socket', async () => {
    h = await startHarness();
    const c = await h.connect();
    c.sendRaw('x'.repeat(70_000));
    expect([1009, 4401]).toContain((await c.waitClose()).code);
  });
  it('frame of multi-byte characters over the byte limit closes with 1009', async () => {
    h = await startHarness();
    const c = await h.authed();
    c.sendRaw(JSON.stringify({ type: 'ping', pad: '€'.repeat(30_000) }));
    expect((await c.waitClose()).code).toBe(1009);
  });
  it('rate limit: excess messages get RATE_LIMITED and are dropped, connection stays', async () => {
    h = await startHarness({ limits: { messagesPerSecond: 5 } });
    const c = await h.authed();
    for (let i = 0; i < 12; i++) c.send(ctxReq(`m${i}`));
    await c.waitFor((m) => m.type === 'error' && m.error.code === 'RATE_LIMITED');
    await sleep(300);
    expect(h.handler.calls.length).toBeLessThan(12);
    expect(h.handler.calls.length).toBeGreaterThanOrEqual(4); // the auth frame already used one slot
    expect(c.closed).toBeNull();
  });
  it('more than 3x the limit closes with 4429', async () => {
    h = await startHarness({ limits: { messagesPerSecond: 5 } });
    const c = await h.authed();
    for (let i = 0; i < 40; i++) { try { c.send(ctxReq(`f${i}`)); } catch { break; } }
    expect((await c.waitClose()).code).toBe(4429);
  });
  it('the window is rolling: after a pause the client may send again', async () => {
    h = await startHarness({ limits: { messagesPerSecond: 5 } });
    const c = await h.authed();
    for (let i = 0; i < 4; i++) c.send(ctxReq(`p${i}`)); // auth frame counts as the 5th
    await sleep(1300);
    c.send(ctxReq('after'));
    expect((await c.waitResult('after')).ok).toBe(true);
    expect(c.messages.find((m) => m.type === 'error')).toBeUndefined();
  });
});

describe('server lifecycle', () => {
  it('stop() closes every socket and the listener', async () => {
    const h = await startHarness();
    const a = await h.authed();
    const b = await h.authed();
    const un = await h.connect();
    const t0 = Date.now();
    await h.server.stop();
    expect(Date.now() - t0).toBeLessThan(3000);
    await Promise.all([a.waitClose(), b.waitClose(), un.waitClose()]);
    expect(h.server.connectionCount).toBe(0);
    await expect(httpReq({ port: h.port, path: '/api/health' })).rejects.toBeTruthy();
    await h.stop();
  });
  it('stop() is safe to call twice', async () => {
    const h = await startHarness();
    await h.server.stop();
    await expect(h.server.stop()).resolves.toBeUndefined();
  });
  it('urls lists http URLs with the actual port', async () => {
    const h = await startHarness();
    try {
      expect(h.server.port).toBeGreaterThan(0);
      expect(h.server.urls).toContain(`http://127.0.0.1:${h.server.port}`);
    } finally { await h.stop(); }
  });
  it('onIdle fires after idleStopMs without an authenticated connection, not while one is connected', async () => {
    const h = await startHarness({ limits: { idleStopMs: 300 } });
    try {
      await sleep(600);
      expect(h.idle).toBeGreaterThanOrEqual(1);
      const c = await h.authed();
      await sleep(100);
      const before = h.idle;
      await sleep(700);
      expect(h.idle).toBe(before); // must not fire while authenticated
      c.terminate();
      await sleep(900);
      expect(h.idle).toBeGreaterThan(before); // restarts when the last connection closes
    } finally { await h.stop(); }
  });
  it('logs never contain tokens or pairing codes', async () => {
    const h = await startHarness();
    try {
      const { token, code } = await h.pairToken();
      const c = await h.authed(token);
      c.send(ctxReq('l1'));
      await c.waitResult('l1');
      const bad = await h.connect();
      bad.send({ type: 'auth', token: 'secret-bad-token' });
      await bad.waitClose();
      const log = h.logs.join('\n');
      expect(log).not.toContain(token);
      expect(log).not.toContain('secret-bad-token');
      expect(log).not.toContain(code);
    } finally { await h.stop(); }
  });
});
