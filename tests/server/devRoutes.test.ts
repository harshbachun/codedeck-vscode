// The optional `devRoutes` hook of the companion server (docs/DESIGN_STUDIO.md section 3), tested with the real server.
import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import type { DevRouteContext } from '../../extension/src/server/companionServer';
import { httpReq, startHarness, type Harness } from '../helpers/server';

type Hook = (req: http.IncomingMessage, res: http.ServerResponse, ctx: DevRouteContext) => Promise<boolean>;

let h: Harness | null = null;
afterEach(async () => { await h?.stop(); h = null; });

const SECURITY = ['content-security-policy', 'x-content-type-options', 'referrer-policy', 'cache-control'] as const;

describe('without devRoutes (what the extension runs)', () => {
  it('GET /__studio/ is 404 and GET /__studio is 404', async () => {
    h = await startHarness();
    expect((await httpReq({ port: h.port, path: '/__studio/' })).status).toBe(404);
    expect((await httpReq({ port: h.port, path: '/__studio' })).status).toBe(404);
    expect((await httpReq({ port: h.port, path: '/__studio/api/designs' })).status).toBe(404);
    // The dashboard's simulator-only self-pairing asks here; the extension never hands out a code.
    expect((await httpReq({ port: h.port, path: '/__studio/api/pair-code' })).status).toBe(404);
  });
  it('PUT /__studio/api/designs is 405 and POST /__studio/api/fixture is 405', async () => {
    h = await startHarness();
    expect((await httpReq({ port: h.port, method: 'PUT', path: '/__studio/api/designs', body: '{}' })).status).toBe(405);
    expect((await httpReq({ port: h.port, method: 'POST', path: '/__studio/api/fixture', body: '{}' })).status).toBe(405);
  });
  it('everything else is unchanged: health, pairing and 404s keep their headers', async () => {
    h = await startHarness();
    const r = await httpReq({ port: h.port, path: '/api/health' });
    expect(r.status).toBe(200);
    for (const k of SECURITY) expect(r.headers[k], k).toBeTruthy();
    expect((await httpReq({ port: h.port, path: '/nope' })).status).toBe(404);
  });
});

describe('with devRoutes', () => {
  const start = async (hook: Hook) => { h = await startHarness({ devRoutes: hook }); return h; };

  it('is not called for the Host check failure: a foreign Host is 403 first', async () => {
    let calls = 0;
    const s = await start(async (_q, _s, ctx) => { calls++; ctx.reply(200, 'text/plain', 'hi'); return true; });
    for (const host of ['evil.test', `evil.test:${s.port}`, `127.0.0.1:${s.port + 1}`, '10.0.0.1:' + s.port, '']) {
      const r = await httpReq({ port: s.port, path: '/__studio/', host });
      expect(r.status, host).toBe(403);
    }
    expect(calls).toBe(0);
    expect((await httpReq({ port: s.port, path: '/__studio/' })).status).toBe(200);
    expect(calls).toBe(1);
  });

  it('only runs for /__studio and /__studio/*', async () => {
    const seen: string[] = [];
    const s = await start(async (_q, _s, ctx) => { seen.push(ctx.pathname); return false; });
    for (const p of ['/', '/api/health', '/api/pair', '/__studiox', '/__studio-evil/', '/_studio/', '/__STUDIO/', '/x/__studio/', '/fonts/a.woff2']) await httpReq({ port: s.port, path: p });
    expect(seen).toEqual([]);
    for (const p of ['/__studio', '/__studio/', '/__studio/a.js', '/__studio/api/designs']) await httpReq({ port: s.port, path: p });
    expect(seen).toEqual(['/__studio', '/__studio/', '/__studio/a.js', '/__studio/api/designs']);
  });

  it('gets a normalised pathname without the query string', async () => {
    const seen: string[] = [];
    const s = await start(async (_q, _s, ctx) => { seen.push(ctx.pathname); return false; });
    await httpReq({ port: s.port, path: '/__studio/a.js?x=1&y=2' });
    await httpReq({ port: s.port, path: '/__studio/?q' });
    expect(seen).toEqual(['/__studio/a.js', '/__studio/']);
  });

  it('dot segments that leave /__studio are resolved before routing (hook not called, no escape)', async () => {
    const seen: string[] = [];
    const s = await start(async (_q, _s, ctx) => { seen.push(ctx.pathname); return false; });
    expect((await httpReq({ port: s.port, path: '/__studio/../api/health' })).status).toBe(200);
    expect((await httpReq({ port: s.port, path: '/__studio/%2e%2e/api/health' })).status).toBe(200);
    expect(seen).toEqual([]);
  });

  it('originOk is true only for an allowed Origin', async () => {
    const got: boolean[] = [];
    const s = await start(async (_q, _s, ctx) => { got.push(ctx.originOk); ctx.reply(200, 'text/plain', 'ok'); return true; });
    const p = s.port;
    await httpReq({ port: p, path: '/__studio/', origin: `http://127.0.0.1:${p}` });
    await httpReq({ port: p, path: '/__studio/', origin: `http://localhost:${p}` });
    await httpReq({ port: p, path: '/__studio/', origin: 'http://evil.test' });
    await httpReq({ port: p, path: '/__studio/', origin: `http://evil.test:${p}` });
    await httpReq({ port: p, path: '/__studio/', origin: `http://127.0.0.1:${p + 1}` });
    await httpReq({ port: p, path: '/__studio/', origin: `https://127.0.0.1:${p}` });
    await httpReq({ port: p, path: '/__studio/', origin: 'null' });
    await httpReq({ port: p, path: '/__studio/', origin: '' });
    await httpReq({ port: p, path: '/__studio/', origin: null });
    expect(got).toEqual([true, true, false, false, false, false, false, false, false]);
  });

  it('a handled request ends there: later routes (pairing, health) are not reached', async () => {
    const s = await start(async (_q, _s, ctx) => { ctx.reply(418, 'text/plain', 'teapot'); return true; });
    const r = await httpReq({ port: s.port, path: '/__studio/anything' });
    expect(r.status).toBe(418);
    expect(r.body).toBe('teapot');
  });

  it('unhandled requests fall through unchanged: 404 for GET, 405 for other methods', async () => {
    const s = await start(async () => false);
    expect((await httpReq({ port: s.port, path: '/__studio/' })).status).toBe(404);
    expect((await httpReq({ port: s.port, path: '/__studio' })).status).toBe(404);
    expect((await httpReq({ port: s.port, method: 'PUT', path: '/__studio/api/designs', body: '{}' })).status).toBe(405);
    expect((await httpReq({ port: s.port, method: 'POST', path: '/__studio/api/fixture', body: '{}' })).status).toBe(405);
    expect((await httpReq({ port: s.port, method: 'DELETE', path: '/__studio/x' })).status).toBe(405);
  });

  it('replies made through ctx.reply carry the security headers; extra headers are merged and win', async () => {
    const s = await start(async (_q, _s, ctx) => {
      ctx.reply(200, 'application/json', '{}', { 'X-Design-Recovered': '1', 'Cache-Control': 'max-age=0' });
      return true;
    });
    const r = await httpReq({ port: s.port, path: '/__studio/api/designs' });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('application/json');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    expect(r.headers['content-security-policy']).toContain("default-src 'self'");
    expect(r.headers['content-security-policy']).toContain(`ws://127.0.0.1:${s.port}`);
    expect(r.headers['x-design-recovered']).toBe('1');
    expect(r.headers['cache-control']).toBe('max-age=0');
  });

  it('Buffer bodies and HEAD requests work', async () => {
    const s = await start(async (_q, _s, ctx) => { ctx.reply(200, 'image/png', Buffer.from([1, 2, 3, 4])); return true; });
    const r = await httpReq({ port: s.port, path: '/__studio/a.png' });
    expect(Buffer.from(r.body, 'latin1').length).toBeGreaterThan(0);
    const head = await httpReq({ port: s.port, method: 'HEAD', path: '/__studio/a.png' });
    expect(head.status).toBe(200);
    expect(head.body).toBe('');
  });

  it('exposes method, headers and body of the original request', async () => {
    let seen: { method?: string; ct?: string; body: string } = { body: '' };
    const s = await start(async (req, _s, ctx) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      seen = { method: req.method, ct: req.headers['content-type'], body: Buffer.concat(chunks).toString('utf8') };
      ctx.reply(200, 'text/plain', 'ok');
      return true;
    });
    await httpReq({ port: s.port, method: 'PUT', path: '/__studio/api/designs', body: '{"a":1}' });
    expect(seen).toEqual({ method: 'PUT', ct: 'application/json', body: '{"a":1}' });
  });

  it('a throwing hook answers 500 with the security headers and the server keeps serving', async () => {
    const s = await start(async () => { throw new Error('boom'); });
    const r = await httpReq({ port: s.port, path: '/__studio/' });
    expect(r.status).toBe(500);
    expect(r.body).not.toContain('boom'); // internals are not leaked
    for (const k of SECURITY) expect(r.headers[k], k).toBeTruthy();
    expect((await httpReq({ port: s.port, path: '/api/health' })).status).toBe(200);
    expect(s.logs.some((l) => l.includes('boom'))).toBe(true);
  });

  it('a hook whose promise rejects asynchronously answers 500 too', async () => {
    const s = await start(() => new Promise<boolean>((_r, rej) => setTimeout(() => rej(new Error('late')), 20)));
    expect((await httpReq({ port: s.port, path: '/__studio/x' })).status).toBe(500);
    expect((await httpReq({ port: s.port, path: '/api/health' })).status).toBe(200);
  });

  it('a hook that throws after sending headers just closes the connection (no second reply, server survives)', async () => {
    const s = await start(async (_q, res) => { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.write('partial'); throw new Error('mid'); });
    await httpReq({ port: s.port, path: '/__studio/x' }).catch(() => undefined);
    expect((await httpReq({ port: s.port, path: '/api/health' })).status).toBe(200);
  });

  it('slow hooks do not block other requests', async () => {
    const s = await start(async (_q, _s, ctx) => { await new Promise((r) => setTimeout(r, 300)); ctx.reply(200, 'text/plain', 'slow'); return true; });
    const t0 = Date.now();
    const slow = httpReq({ port: s.port, path: '/__studio/' });
    const fast = await httpReq({ port: s.port, path: '/api/health' });
    expect(fast.status).toBe(200);
    expect(Date.now() - t0).toBeLessThan(250);
    expect((await slow).status).toBe(200);
  });

  it('does not weaken pairing or the WebSocket: Origin is still required there', async () => {
    const s = await start(async (_q, _s, ctx) => { ctx.reply(200, 'text/plain', 'ok'); return true; });
    const { code } = s.server.createPairingCode();
    const bad = await httpReq({ port: s.port, method: 'POST', path: '/api/pair', body: JSON.stringify({ code }), origin: 'http://evil.test' });
    expect(bad.status).toBe(403);
    const good = await httpReq({ port: s.port, method: 'POST', path: '/api/pair', body: JSON.stringify({ code }) });
    expect(good.status).toBe(200);
  });
});
