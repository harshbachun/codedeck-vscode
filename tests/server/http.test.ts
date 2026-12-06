import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import zlib from 'node:zlib';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createCompanionServer, InMemoryDeviceStore, isAllowedBindAddress, privateIPv4Addresses,
} from '../../extension/src/server/companionServer';
import { Harness, httpReq, makeHandler, pairReq, sha256hex, sleep, startHarness } from '../helpers/server';

describe('bind address rules', () => {
  it('isAllowedBindAddress', () => {
    for (const a of ['127.0.0.1', '127.255.255.254', '10.0.0.1', '10.255.255.255', '172.16.0.1', '172.31.255.255', '192.168.0.1', '192.168.100.148']) {
      expect(isAllowedBindAddress(a), a).toBe(true);
    }
    for (const a of ['0.0.0.0', '8.8.8.8', '172.15.255.255', '172.32.0.1', '192.169.0.1', '11.0.0.1', '169.254.1.1', '100.64.0.1', '255.255.255.255',
      '', 'localhost', '::', '::ffff:8.8.8.8', '127.0.0.1.evil.com', '1.2.3', '300.1.1.1', '10.0.0.1 ', '10.0.0.1/8', '192.168.1.1:80']) {
      expect(isAllowedBindAddress(a), JSON.stringify(a)).toBe(false);
    }
  });
  it('privateIPv4Addresses only returns allowed addresses', () => {
    for (const a of privateIPv4Addresses()) expect(isAllowedBindAddress(a), a).toBe(true);
  });
  it('start() rejects non-private / wildcard hosts', async () => {
    for (const hosts of [['0.0.0.0'], ['8.8.8.8'], ['127.0.0.1', '8.8.8.8'], ['example.com'], ['::']]) {
      const s = createCompanionServer({ port: 0, hosts, staticDir: null, devices: new InMemoryDeviceStore(), handler: makeHandler() });
      await expect(s.start(), JSON.stringify(hosts)).rejects.toBeTruthy();
      await s.stop().catch(() => undefined);
    }
  });
  it('start() rejects with EADDRINUSE when the port is taken', async () => {
    const a = await startHarness();
    try {
      const b = createCompanionServer({ port: a.port, hosts: ['127.0.0.1'], staticDir: null, devices: new InMemoryDeviceStore(), handler: makeHandler() });
      await expect(b.start()).rejects.toMatchObject({ code: 'EADDRINUSE' });
      await b.stop().catch(() => undefined);
    } finally { await a.stop(); }
  });
});

describe('http: host and origin', () => {
  let h: Harness;
  beforeEach(async () => { h = await startHarness(); });
  afterEach(async () => { await h.stop(); });

  it('health ok with correct Host, also via localhost', async () => {
    expect((await httpReq({ port: h.port, path: '/api/health' })).status).toBe(200);
    expect((await httpReq({ port: h.port, path: '/api/health', host: `localhost:${h.port}` })).status).toBe(200);
  });
  it('rejects wrong Host (DNS rebinding) with 403', async () => {
    for (const host of [`evil.com:${h.port}`, 'evil.com', '127.0.0.1', `127.0.0.1:${h.port + 1}`, `192.168.1.5:${h.port}`, `127.0.0.1.evil.com:${h.port}`, `evil.com:${h.port}@127.0.0.1`]) {
      const r = await httpReq({ port: h.port, path: '/api/health', host });
      expect(r.status, JSON.stringify(host)).toBe(403);
    }
  });
  it('rejects wrong Host on every route', async () => {
    const bad = `evil.com:${h.port}`;
    expect((await httpReq({ port: h.port, path: '/', host: bad })).status).toBe(403);
    expect((await pairReq(h.port, '000000', { host: bad })).status).toBe(403);
  });
  it('pairing rejects missing or foreign Origin with 403 and does not consume the code', async () => {
    const { code } = h.server.createPairingCode();
    for (const origin of [null, 'http://evil.com', `http://evil.com:${h.port}`, 'null', `https://127.0.0.1:${h.port}`, `http://127.0.0.1:${h.port + 1}`, 'http://127.0.0.1', `http://127.0.0.1:${h.port}.evil.com`]) {
      expect((await pairReq(h.port, code, { origin })).status, String(origin)).toBe(403);
    }
    expect((await pairReq(h.port, code)).status).toBe(200);
  });
  it('pairing accepts localhost origin', async () => {
    const { code } = h.server.createPairingCode();
    const r = await pairReq(h.port, code, { host: `localhost:${h.port}`, origin: `http://localhost:${h.port}` });
    expect(r.status).toBe(200);
  });
  it('CORS: never reflects an arbitrary Origin', async () => {
    const r = await httpReq({ port: h.port, path: '/api/health', origin: 'http://evil.com' });
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('http: pairing', () => {
  let h: Harness;
  beforeEach(async () => { h = await startHarness({ limits: { pairingCodeTtlMs: 400 } }); });
  afterEach(async () => { await h.stop(); });

  it('createPairingCode returns a 6-digit code with a future expiry', () => {
    const c = h.server.createPairingCode();
    expect(c.code).toMatch(/^\d{6}$/);
    expect(c.expiresAt).toBeGreaterThan(Date.now());
    expect(c.expiresAt).toBeLessThanOrEqual(Date.now() + 400 + 50);
  });
  it('success returns token and deviceId; store holds only sha256(token)', async () => {
    const { code } = h.server.createPairingCode();
    const r = await pairReq(h.port, code);
    expect(r.status).toBe(200);
    const j = JSON.parse(r.body);
    expect(j.token).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 bytes base64url
    expect(typeof j.deviceId).toBe('string');
    const list = await h.devices.list();
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe(j.deviceId);
    expect(list[0].tokenHash).toBe(sha256hex(j.token));
    expect(JSON.stringify(list)).not.toContain(j.token);
    expect(h.logs.join('\n')).not.toContain(j.token);
    expect(h.logs.join('\n')).not.toContain(code);
  });
  it('tokens are unique per pairing', async () => {
    const a = await h.pairToken();
    const b = await h.pairToken();
    expect(a.token).not.toBe(b.token);
    expect(a.deviceId).not.toBe(b.deviceId);
  });
  it('code is single use', async () => {
    const { code } = h.server.createPairingCode();
    expect((await pairReq(h.port, code)).status).toBe(200);
    expect((await pairReq(h.port, code)).status).toBe(401);
    expect(await h.devices.list()).toHaveLength(1);
  });
  it('wrong code -> 401 and no device added', async () => {
    const { code } = h.server.createPairingCode();
    const wrong = code === '000000' ? '000001' : '000000';
    const r = await pairReq(h.port, wrong);
    expect(r.status).toBe(401);
    expect(r.body).not.toContain(code);
    expect(await h.devices.list()).toHaveLength(0);
  });
  it('no code ever issued -> 401', async () => {
    expect((await pairReq(h.port, '123456')).status).toBe(401);
  });
  it('a new code replaces the previous one', async () => {
    const a = h.server.createPairingCode().code;
    let b = h.server.createPairingCode().code;
    while (b === a) b = h.server.createPairingCode().code;
    expect((await pairReq(h.port, a)).status).toBe(401);
    expect((await pairReq(h.port, b)).status).toBe(200);
  });
  it('expired code -> 401', async () => {
    const { code } = h.server.createPairingCode();
    await sleep(600);
    expect((await pairReq(h.port, code)).status).toBe(401);
  });
  it('locks out after maxPairingAttempts wrong tries, even for the right code', async () => {
    const { code } = h.server.createPairingCode();
    const wrong = code === '111111' ? '222222' : '111111';
    for (let i = 0; i < 5; i++) expect((await pairReq(h.port, wrong)).status).toBe(401);
    expect((await pairReq(h.port, code)).status).toBe(401);
    expect(await h.devices.list()).toHaveLength(0);
  });
  it('four wrong tries do not lock out', async () => {
    const { code } = h.server.createPairingCode();
    const wrong = code === '111111' ? '222222' : '111111';
    for (let i = 0; i < 4; i++) await pairReq(h.port, wrong);
    expect((await pairReq(h.port, code)).status).toBe(200);
  });
  it('malformed bodies never pair', async () => {
    h.server.createPairingCode();
    const code = h.server.createPairingCode().code;
    for (const body of ['', 'not json', '[]', 'null', '{}', JSON.stringify({ code: Number(code) }), JSON.stringify({ code: [code] }), JSON.stringify({ code: { $ne: '' } }), JSON.stringify({ Code: code })]) {
      const r = await httpReq({ port: h.port, method: 'POST', path: '/api/pair', body });
      expect(r.status, body).toBeGreaterThanOrEqual(400);
      expect(r.status, body).toBeLessThan(500);
    }
  });
  it('body over 1 KB is refused and the server keeps working', async () => {
    const big = JSON.stringify({ code: '1'.repeat(5000) });
    const r = await httpReq({ port: h.port, method: 'POST', path: '/api/pair', body: big }).catch(() => ({ status: 0 }));
    expect(r.status === 0 || (r.status >= 400 && r.status < 500)).toBe(true);
    expect((await httpReq({ port: h.port, path: '/api/health' })).status).toBe(200);
  });
  it('GET/PUT /api/pair do not pair', async () => {
    expect((await httpReq({ port: h.port, path: '/api/pair' })).status).toBeGreaterThanOrEqual(400);
    expect((await httpReq({ port: h.port, method: 'PUT', path: '/api/pair', body: '{}' })).status).toBeGreaterThanOrEqual(400);
  });
  it('unknown API route is 404', async () => {
    expect((await httpReq({ port: h.port, path: '/api/devices' })).status).toBe(404);
  });
});

describe('http: static files and headers', () => {
  let h: Harness;
  let root: string;
  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-static-'));
    fs.mkdirSync(path.join(root, 'dist', 'assets'), { recursive: true });
    fs.writeFileSync(path.join(root, 'secret.txt'), 'TOP-SECRET');
    fs.writeFileSync(path.join(root, 'dist', 'index.html'), '<!doctype html><title>dash</title>');
    fs.writeFileSync(path.join(root, 'dist', 'assets', 'app.js'), 'console.log(1)');
    h = await startHarness({ staticDir: path.join(root, 'dist') });
  });
  afterEach(async () => { await h.stop(); fs.rmSync(root, { recursive: true, force: true }); });

  it('serves index.html at /', async () => {
    const r = await httpReq({ port: h.port, path: '/' });
    expect(r.status).toBe(200);
    expect(r.body).toContain('<title>dash</title>');
    expect(String(r.headers['content-type'])).toMatch(/text\/html/);
  });
  it('serves assets with a JS content type', async () => {
    const r = await httpReq({ port: h.port, path: '/assets/app.js' });
    expect(r.status).toBe(200);
    expect(String(r.headers['content-type'])).toMatch(/javascript/);
  });
  it('unknown path is 404 (index fallback only for GET /)', async () => {
    for (const p of ['/nope', '/nope.js', '/assets/missing.js', '/index.htm']) expect((await httpReq({ port: h.port, path: p })).status, p).toBe(404);
  });
  it('query string on / still serves index', async () => {
    expect((await httpReq({ port: h.port, path: '/?x=1' })).status).toBe(200);
  });
  it('POST / is not served', async () => {
    expect((await httpReq({ port: h.port, method: 'POST', path: '/', body: '{}' })).status).toBeGreaterThanOrEqual(400);
  });
  it('blocks path traversal', async () => {
    const attempts = ['/../secret.txt', '/..%2fsecret.txt', '/%2e%2e/secret.txt', '/%2e%2e%2fsecret.txt', '/assets/../../secret.txt', '/assets/..%2f..%2fsecret.txt',
      '/..\\secret.txt', '/assets/..\\..\\secret.txt', '/%5c..%5csecret.txt', '/....//secret.txt', '//../secret.txt', '/..%00/secret.txt', '/%00', '/assets/app.js%00.png',
      '/%252e%252e/secret.txt', '/C:/Windows/win.ini', '/assets/%2e%2e/%2e%2e/secret.txt'];
    for (const p of attempts) {
      const r = await httpReq({ port: h.port, path: p }).catch(() => ({ status: 0, body: '' }));
      expect(r.body, p).not.toContain('TOP-SECRET');
      expect(r.body, p).not.toContain('[fonts]');
      expect(r.status === 0 || r.status >= 400, `${p} -> ${r.status}`).toBe(true);
    }
  });
  it('sets security headers on static responses', async () => {
    const r = await httpReq({ port: h.port, path: '/' });
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['content-security-policy']).toBe(
      `default-src 'self'; connect-src 'self' ws://127.0.0.1:${h.port}; img-src 'self' data:; style-src 'self' 'unsafe-inline'`);
  });
  it('hashed assets are cacheable and gzipped when asked; index.html stays no-store', async () => {
    const big = 'console.log("tablet companion");\n'.repeat(200);
    fs.writeFileSync(path.join(root, 'dist', 'assets', 'big.js'), big);
    const get = (p: string, enc?: string) => new Promise<{ headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: h.port, path: p, headers: enc ? { 'Accept-Encoding': enc } : {} }, (res) => {
        const parts: Buffer[] = [];
        res.on('data', (c) => parts.push(c));
        res.on('end', () => resolve({ headers: res.headers, body: Buffer.concat(parts) }));
      });
      req.on('error', reject);
      req.end();
    });
    const gz = await get('/assets/big.js', 'gzip, deflate');
    expect(gz.headers['content-encoding']).toBe('gzip');
    expect(gz.headers.vary).toBe('Accept-Encoding');
    expect(gz.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(gz.body.length).toBeLessThan(big.length / 4);
    expect(zlib.gunzipSync(gz.body).toString('utf8')).toBe(big);
    expect(gz.headers['x-content-type-options']).toBe('nosniff');
    const plain = await get('/assets/big.js');
    expect(plain.headers['content-encoding']).toBeUndefined();
    expect(plain.body.toString('utf8')).toBe(big);
    // A changed file on disk is served fresh, not from the cache.
    await new Promise((r) => setTimeout(r, 20));
    fs.writeFileSync(path.join(root, 'dist', 'assets', 'big.js'), big + '// v2\n');
    expect((await get('/assets/big.js')).body.toString('utf8')).toBe(big + '// v2\n');
    expect((await get('/', 'gzip')).headers['cache-control']).toBe('no-store');
  });
  it('sets nosniff / no-store on API responses too', async () => {
    const r = await httpReq({ port: h.port, path: '/api/health' });
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['cache-control']).toBe('no-store');
    const p = await pairReq(h.port, '000000');
    expect(p.headers['cache-control']).toBe('no-store');
  });
  it('does not advertise the server stack', async () => {
    const r = await httpReq({ port: h.port, path: '/' });
    expect(String(r.headers['x-powered-by'] ?? '')).toBe('');
  });
});
