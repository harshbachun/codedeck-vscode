// The simulator's /__studio routes (tests/sim/studioRoutes.ts, the code simServer.ts plugs into devRoutes),
// served by the real companion server on an ephemeral port with a temporary design file and dist folder.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DESIGN_LIMITS, defaultStore, newDesign, parseDesignStore, type DesignStore } from '../../shared/src/design';
import { startHarness, type Harness } from '../helpers/server';
import { randomStore, seeded } from '../helpers/designGen';
import { createStudioRoutes, FIXTURE_NAMES, type FixtureName } from '../sim/studioRoutes';

interface Res { status: number; headers: http.IncomingHttpHeaders; body: string; raw: Buffer }
interface Opts { method?: string; path: string; body?: string | Buffer; type?: string | null; origin?: string | null; headers?: Record<string, string> }

let tmp = '';
let dist = '';
let designFile = '';
let h: Harness | null = null;
let switched: FixtureName[] = [];

function req(port: number, o: Opts): Promise<Res> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { Host: `127.0.0.1:${port}`, ...(o.headers ?? {}) };
    const origin = o.origin === undefined ? `http://127.0.0.1:${port}` : o.origin;
    if (origin !== null) headers.Origin = origin;
    if (o.body !== undefined) {
      const type = o.type === undefined ? 'application/json' : o.type;
      if (type !== null) headers['Content-Type'] = type;
      headers['Content-Length'] = String(Buffer.byteLength(o.body));
    }
    const r = http.request({ host: '127.0.0.1', port, method: o.method ?? 'GET', path: o.path, headers, setHost: false, agent: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { const raw = Buffer.concat(chunks); resolve({ status: res.statusCode ?? 0, headers: res.headers, body: raw.toString('utf8'), raw }); });
      res.on('error', reject);
    });
    r.on('error', reject);
    r.setTimeout(8000, () => r.destroy(new Error('http timeout')));
    if (o.body !== undefined) r.write(o.body);
    r.end();
  });
}

async function startServer(): Promise<Harness> {
  const routes = createStudioRoutes({
    distDir: dist, designFile,
    switchFixture: (name) => { switched.push(name); return name === 'demo' ? 'lab_week5.py' : `${name}.py`; },
  });
  return startHarness({ devRoutes: routes });
}

const validStore = (n = 1, seed = 1): DesignStore => randomStore(seeded(seed), n);
const put = (port: number, body: string | object, o: Partial<Opts> = {}) =>
  req(port, { method: 'PUT', path: '/__studio/api/designs', body: typeof body === 'string' ? body : JSON.stringify(body), ...o });
const get = (port: number, p = '/__studio/api/designs', o: Partial<Opts> = {}) => req(port, { path: p, ...o });
const fixture = (port: number, body: unknown, o: Partial<Opts> = {}) =>
  req(port, { method: 'POST', path: '/__studio/api/fixture', body: typeof body === 'string' ? body : JSON.stringify(body), ...o });

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-studio-test-'));
  dist = path.join(tmp, 'dist');
  designFile = path.join(tmp, 'data', 'design-studio.json');
  fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>studio</title><script src="./assets/app.js"></script>');
  fs.writeFileSync(path.join(dist, 'assets', 'app.js'), 'console.log(1);');
  fs.writeFileSync(path.join(dist, 'assets', 'app.css'), 'body{}');
  fs.writeFileSync(path.join(dist, 'assets', 'data.bin'), 'x');
  fs.writeFileSync(path.join(tmp, 'secret.txt'), 'TOP SECRET');
  fs.mkdirSync(path.join(tmp, 'dist-evil'));
  fs.writeFileSync(path.join(tmp, 'dist-evil', 'x.js'), 'evil');
  switched = [];
});
afterEach(async () => { await h?.stop(); h = null; fs.rmSync(tmp, { recursive: true, force: true }); });

describe('static files and redirects', () => {
  it('GET /__studio redirects to /__studio/', async () => {
    h = await startServer();
    const r = await get(h.port, '/__studio');
    expect(r.status).toBe(302);
    expect(r.headers.location).toBe('/__studio/');
  });
  it('serves index.html and assets with the right types and the security headers', async () => {
    h = await startServer();
    const idx = await get(h.port, '/__studio/');
    expect(idx.status).toBe(200);
    expect(idx.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(idx.body).toContain('<title>studio</title>');
    expect(idx.headers['x-content-type-options']).toBe('nosniff');
    expect(idx.headers['content-security-policy']).toContain("default-src 'self'");
    expect((await get(h.port, '/__studio/index.html')).status).toBe(200);
    const js = await get(h.port, '/__studio/assets/app.js');
    expect(js.status).toBe(200);
    expect(js.headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect((await get(h.port, '/__studio/assets/app.css')).headers['content-type']).toBe('text/css; charset=utf-8');
    expect((await get(h.port, '/__studio/assets/app.js?v=1')).status).toBe(200);
  });
  it('HEAD works, other methods are 405 with Allow', async () => {
    h = await startServer();
    const head = await req(h.port, { method: 'HEAD', path: '/__studio/' });
    expect(head.status).toBe(200);
    expect(head.body).toBe('');
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
      const r = await req(h.port, { method, path: '/__studio/' });
      expect(r.status, method).toBe(405);
      expect(r.headers.allow).toContain('GET');
    }
    expect((await req(h.port, { method: 'POST', path: '/__studio' })).status).toBe(405);
  });
  it('answers 503 "Run npm run build:studio" when index.html is missing', async () => {
    fs.rmSync(path.join(dist, 'index.html'));
    h = await startServer();
    for (const p of ['/__studio/', '/__studio/index.html', '/__studio/assets/app.js']) {
      const r = await get(h.port, p);
      expect(r.status, p).toBe(503);
      expect(r.body).toBe('Run npm run build:studio');
      expect(r.headers['x-content-type-options']).toBe('nosniff');
    }
    // the API still works without a build
    expect((await get(h.port)).status).toBe(404);
  });
  it('answers 503 when dist/studio does not exist at all', async () => {
    fs.rmSync(dist, { recursive: true, force: true });
    h = await startServer();
    expect((await get(h.port, '/__studio/')).status).toBe(503);
  });
  it('unknown files, unknown types and directories are 404', async () => {
    h = await startServer();
    for (const p of ['/__studio/nope.js', '/__studio/assets/', '/__studio/assets', '/__studio/assets/data.bin', '/__studio/.env', '/__studio/assets/app.js.map']) {
      expect((await get(h.port, p)).status, p).toBe(404);
    }
  });
  it('rejects path traversal in every encoding', async () => {
    h = await startServer();
    const attempts = [
      '/__studio/..%2fsecret.txt', '/__studio/%2e%2e%2fsecret.txt', '/__studio/%2E%2E%2Fsecret.txt', '/__studio/..%5csecret.txt', '/__studio/assets/..%2f..%2fsecret.txt',
      '/__studio/assets/%2e%2e%2f%2e%2e%2fsecret.txt', '/__studio/..%2fdist-evil%2fx.js', '/__studio/%252e%252e%252fsecret.txt', '/__studio/..%00%2fsecret.txt',
      '/__studio/%00', '/__studio/assets/app.js%00.png', '/__studio//secret.txt', '/__studio/%2fsecret.txt', '/__studio/C:/Windows/win.ini', '/__studio/C%3a%5cWindows%5cwin.ini',
      '/__studio/assets/app.js::$DATA', '/__studio/..%c0%afsecret.txt', '/__studio/%ZZ', '/__studio/..%2f..%2f..%2f..%2f..%2f..%2f..%2f..%2fWindows%2fwin.ini', '/__studio/.%2fassets%2fapp.js',
      '/__studio/assets%5c..%5c..%5csecret.txt', '/__studio/....//secret.txt',
    ];
    for (const p of attempts) {
      const r = await get(h.port, p);
      expect(r.status, p).toBe(404);
      expect(r.body, p).not.toContain('SECRET');
      expect(r.body, p).not.toContain('evil');
    }
  });
  it('does not follow a link out of dist/studio', async () => {
    try { fs.symlinkSync(path.join(tmp, 'secret.txt'), path.join(dist, 'assets', 'link.js'), 'file'); } catch { return; } // no symlink privilege on this machine
    h = await startServer();
    const r = await get(h.port, '/__studio/assets/link.js');
    expect(r.status).toBe(404);
    expect(r.body).not.toContain('SECRET');
  });
});

describe('GET/PUT /__studio/api/designs', () => {
  it('404 {error:"none"} before anything is saved', async () => {
    h = await startServer();
    const r = await get(h.port);
    expect(r.status).toBe(404);
    expect(JSON.parse(r.body)).toEqual({ error: 'none' });
  });
  it('PUT then GET round-trips the store exactly and reports savedAt', async () => {
    h = await startServer();
    const s = validStore(5);
    const before = Date.now();
    const w = await put(h.port, s);
    expect(w.status).toBe(200);
    const j = JSON.parse(w.body);
    expect(j.ok).toBe(true);
    expect(j.savedAt).toBeGreaterThanOrEqual(before);
    const r = await get(h.port);
    expect(r.status).toBe(200);
    expect(r.headers['x-design-recovered']).toBeUndefined();
    expect(r.headers['content-type']).toContain('application/json');
    expect(JSON.parse(r.body)).toEqual(s);
    expect(parseDesignStore(fs.readFileSync(designFile, 'utf8')).ok).toBe(true);
  });
  it('accepts application/json with a charset and the localhost origin', async () => {
    h = await startServer();
    expect((await put(h.port, validStore(), { type: 'application/json; charset=utf-8' })).status).toBe(200);
    expect((await put(h.port, validStore(), { origin: `http://localhost:${h.port}` })).status).toBe(200);
  });
  it('a later PUT replaces the earlier one, and no temp files are left behind', async () => {
    h = await startServer();
    await put(h.port, validStore(2, 1));
    const second = validStore(3, 2);
    await put(h.port, second);
    expect(JSON.parse((await get(h.port)).body)).toEqual(second);
    expect(fs.readdirSync(path.dirname(designFile))).toEqual(['design-studio.json']);
  });
  it('twenty concurrent PUTs leave one valid, complete store', async () => {
    h = await startServer();
    const stores = Array.from({ length: 20 }, (_v, i) => validStore(4, 100 + i));
    const rs = await Promise.all(stores.map((s) => put(h!.port, s)));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    const final = JSON.parse((await get(h.port)).body);
    expect(stores.some((s) => JSON.stringify(s) === JSON.stringify(final))).toBe(true);
    expect(fs.readdirSync(path.dirname(designFile))).toEqual(['design-studio.json']);
  });
  it('cross-origin, missing or hostile Origin is 403 and nothing is written', async () => {
    h = await startServer();
    for (const origin of ['http://evil.test', `http://evil.test:${h.port}`, `http://127.0.0.1:${h.port + 1}`, `https://127.0.0.1:${h.port}`, 'null', '', null]) {
      const r = await put(h.port, validStore(), { origin });
      expect(r.status, String(origin)).toBe(403);
    }
    expect(fs.existsSync(designFile)).toBe(false);
  });
  it('a cross-origin PUT cannot overwrite an existing design', async () => {
    h = await startServer();
    const good = validStore(2);
    await put(h.port, good);
    expect((await put(h.port, validStore(3, 9), { origin: 'http://evil.test' })).status).toBe(403);
    expect(JSON.parse((await get(h.port)).body)).toEqual(good);
  });
  it('the Host check still comes first: wrong Host is 403 even with a valid Origin', async () => {
    h = await startServer();
    const r = await req(h.port, { method: 'PUT', path: '/__studio/api/designs', body: JSON.stringify(validStore()), headers: { Host: 'evil.test' } });
    expect(r.status).toBe(403);
    expect(fs.existsSync(designFile)).toBe(false);
  });
  it('wrong or missing Content-Type is 415', async () => {
    h = await startServer();
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data', 'application/jsonx', 'text/json', null]) {
      expect((await put(h.port, validStore(), { type })).status, String(type)).toBe(415);
    }
    expect(fs.existsSync(designFile)).toBe(false);
  });
  it('invalid JSON is 400 with issues', async () => {
    h = await startServer();
    for (const body of ['', '{', 'null', '[]', '"x"', '{"schema":1}', 'undefined']) {
      const r = await put(h.port, body);
      expect(r.status, body).toBe(400);
      const j = JSON.parse(r.body);
      expect(Array.isArray(j.issues)).toBe(true);
      expect(j.issues.length).toBeGreaterThan(0);
      expect(typeof j.issues[0].path).toBe('string');
      expect(typeof j.issues[0].message).toBe('string');
    }
    expect(fs.existsSync(designFile)).toBe(false);
  });
  it('an invalid store is 400 with issues that name the problem, and the saved store is untouched', async () => {
    h = await startServer();
    const good = validStore(2);
    await put(h.port, good);
    const bad = JSON.parse(JSON.stringify(good)) as DesignStore;
    (bad.designs[0].tokens as Record<string, string>)['color.bg'] = 'red;}';
    bad.activeId = 'nope';
    const r = await put(h.port, bad);
    expect(r.status).toBe(400);
    const paths: string[] = JSON.parse(r.body).issues.map((i: { path: string }) => i.path);
    expect(paths.some((p) => p.includes('color.bg'))).toBe(true);
    expect(paths).toContain('store.activeId');
    expect(JSON.parse((await get(h.port)).body)).toEqual(good);
  });
  it('rejects 31 designs, duplicate ids and unknown fields', async () => {
    h = await startServer();
    const many = { schema: 1, activeId: 'd-0', designs: Array.from({ length: 31 }, (_v, i) => newDesign(`d-${i}`, `D ${i}`, 'original', 1)) };
    expect((await put(h.port, many)).status).toBe(400);
    const d = newDesign('same', 'Same', 'original', 1);
    expect((await put(h.port, { schema: 1, activeId: 'same', designs: [d, d] })).status).toBe(400);
    expect((await put(h.port, { ...defaultStore(), extra: true })).status).toBe(400);
  });
  it('oversize body is 413 (Content-Length and streaming), exactly at the limit is accepted', async () => {
    h = await startServer();
    const json = JSON.stringify(defaultStore(1));
    const atLimit = json + ' '.repeat(DESIGN_LIMITS.storeBytes - Buffer.byteLength(json));
    expect(Buffer.byteLength(atLimit)).toBe(DESIGN_LIMITS.storeBytes);
    expect((await put(h.port, atLimit)).status).toBe(200);
    expect((await put(h.port, atLimit + ' ')).status).toBe(413);
    expect((await put(h.port, 'x'.repeat(DESIGN_LIMITS.storeBytes * 3))).status).toBe(413);
    // chunked, no Content-Length: the server must still stop reading
    const status = await new Promise<number>((resolve, reject) => {
      const r = http.request({ host: '127.0.0.1', port: h!.port, method: 'PUT', path: '/__studio/api/designs', headers: {
        Host: `127.0.0.1:${h!.port}`, Origin: `http://127.0.0.1:${h!.port}`, 'Content-Type': 'application/json', 'Transfer-Encoding': 'chunked' }, agent: false, setHost: false }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
      r.on('error', (e) => (/ECONNRESET|EPIPE/.test(String(e)) ? resolve(413) : reject(e)));
      const chunk = Buffer.alloc(64 * 1024, 32);
      for (let i = 0; i < 12; i++) r.write(chunk);
      r.end();
    });
    expect(status).toBe(413);
    // a normal request still works afterwards
    expect((await put(h.port, validStore())).status).toBe(200);
  });
  it('wrong methods are 405 with Allow', async () => {
    h = await startServer();
    for (const method of ['POST', 'DELETE', 'PATCH', 'OPTIONS']) {
      const r = await req(h.port, { method, path: '/__studio/api/designs', body: '{}' });
      expect(r.status, method).toBe(405);
      expect(r.headers.allow).toBe('GET, PUT');
    }
  });
  it('a bad design file is recovered: default store, X-Design-Recovered, bad file kept as .bad', async () => {
    h = await startServer();
    fs.mkdirSync(path.dirname(designFile), { recursive: true });
    for (const [i, garbage] of ['not json at all', '{"schema":1,"activeId":"x","designs":[]}', '', '{"schema":2}'].entries()) {
      fs.writeFileSync(designFile, garbage);
      const r = await get(h.port);
      expect(r.status, garbage).toBe(200);
      expect(r.headers['x-design-recovered']).toBe('1');
      const s = JSON.parse(r.body);
      expect(parseDesignStore(r.body).ok).toBe(true);
      expect(s.designs).toHaveLength(1);
      expect(fs.readFileSync(`${designFile}.bad`, 'utf8'), String(i)).toBe(garbage);
      expect(fs.existsSync(designFile)).toBe(false);
      expect((await get(h.port)).status).toBe(404); // nothing saved again yet
    }
  });
  it('a file larger than the limit is recovered without being parsed as a design', async () => {
    h = await startServer();
    fs.mkdirSync(path.dirname(designFile), { recursive: true });
    fs.writeFileSync(designFile, ' '.repeat(DESIGN_LIMITS.storeBytes + 10));
    const r = await get(h.port);
    expect(r.headers['x-design-recovered']).toBe('1');
  });
  it('a recovered store can be saved over normally', async () => {
    h = await startServer();
    fs.mkdirSync(path.dirname(designFile), { recursive: true });
    fs.writeFileSync(designFile, '{broken');
    await get(h.port);
    const s = validStore(2);
    expect((await put(h.port, s)).status).toBe(200);
    expect(JSON.parse((await get(h.port)).body)).toEqual(s);
  });
  it('the saved design survives a simulator restart (new server, same file)', async () => {
    h = await startServer();
    const s = validStore(6, 77);
    await put(h.port, s);
    await h.stop();
    h = await startServer();
    const r = await get(h.port);
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual(s);
  });
  it('the design file lives only where SIM_DESIGN_FILE points', async () => {
    h = await startServer();
    await put(h.port, validStore());
    expect(fs.readdirSync(tmp).sort()).toEqual(['data', 'dist', 'dist-evil', 'secret.txt']);
  });
});

describe('POST /__studio/api/fixture', () => {
  it('switches to each known fixture and returns its file name', async () => {
    h = await startServer();
    for (const name of FIXTURE_NAMES) {
      const r = await fixture(h.port, { name });
      expect(r.status, name).toBe(200);
      expect(JSON.parse(r.body)).toEqual({ ok: true, file: name === 'demo' ? 'lab_week5.py' : `${name}.py` });
    }
    expect(switched).toEqual([...FIXTURE_NAMES]);
  });
  it('rejects bad names, extra fields and wrong shapes with 400 and does not switch', async () => {
    h = await startServer();
    for (const body of [{ name: 'nope' }, { name: '' }, { name: '../secret' }, { name: 'long-file.py' }, { name: 'LONG-FILE' }, { name: 'worst-case ' }, { name: '__proto__' }, { name: 'constructor' },
      { name: 5 }, { name: null }, { name: ['demo'] }, {}, { name: 'demo', file: '/etc/passwd' }, [], 'demo', 5, null, '{', '']) {
      const r = await fixture(h.port, typeof body === 'string' ? body : body);
      expect(r.status, JSON.stringify(body)).toBe(400);
    }
    expect(switched).toEqual([]);
  });
  it('cross-origin or missing Origin is 403, wrong Content-Type is 415, and nothing switches', async () => {
    h = await startServer();
    for (const origin of ['http://evil.test', `http://evil.test:${h.port}`, 'null', null]) expect((await fixture(h.port, { name: 'empty' }, { origin })).status, String(origin)).toBe(403);
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', null]) expect((await fixture(h.port, { name: 'empty' }, { type })).status, String(type)).toBe(415);
    expect(switched).toEqual([]);
  });
  it('a body over 1 KB is 413', async () => {
    h = await startServer();
    expect((await fixture(h.port, JSON.stringify({ name: 'demo', pad: 'x'.repeat(2000) }))).status).toBe(413);
    expect(switched).toEqual([]);
  });
  it('wrong methods are 405', async () => {
    h = await startServer();
    for (const method of ['GET', 'PUT', 'DELETE', 'PATCH']) {
      const r = await req(h.port, { method, path: '/__studio/api/fixture', body: method === 'GET' ? undefined : '{}' });
      expect(r.status, method).toBe(405);
      expect(r.headers.allow).toBe('POST');
    }
  });
  it('a failing switch is a 500 that does not leak the error', async () => {
    const routes = createStudioRoutes({ distDir: dist, designFile, switchFixture: () => { throw new Error('ENOENT C:\\secret\\path'); } });
    h = await startHarness({ devRoutes: routes });
    const r = await fixture(h.port, { name: 'demo' });
    expect(r.status).toBe(500);
    expect(r.body).not.toContain('secret');
  });
});

describe('other /__studio paths', () => {
  it('unknown api paths are 404 and never fall through to the static handler', async () => {
    h = await startServer();
    for (const p of ['/__studio/api/', '/__studio/api/nope', '/__studio/api/designs/extra', '/__studio/api/fixtures']) expect((await get(h.port, p)).status, p).toBe(404);
  });
  it('every response, including errors, carries the security headers', async () => {
    h = await startServer();
    const rs = await Promise.all([get(h.port, '/__studio/nope'), get(h.port), put(h.port, '{', {}), put(h.port, {}, { origin: 'http://evil.test' }), fixture(h.port, { name: 'x' }), get(h.port, '/__studio')]);
    for (const r of rs) {
      expect(r.headers['x-content-type-options']).toBe('nosniff');
      expect(r.headers['content-security-policy']).toBeTruthy();
      expect(r.headers['referrer-policy']).toBe('no-referrer');
      expect(r.headers['cache-control']).toBe('no-store');
    }
  });
});

describe('GET /__studio/api/pair-code (simulator self-pairing)', () => {
  async function startWithCodes(): Promise<{ codes: string[] }> {
    const codes: string[] = [];
    let n = 100000;
    const routes = createStudioRoutes({ distDir: dist, designFile, switchFixture: () => 'x.py', pairCode: () => { const c = String(n++); codes.push(c); return c; } });
    h = await startHarness({ devRoutes: routes });
    return { codes };
  }
  const same = { 'Sec-Fetch-Site': 'same-origin' };
  it('returns a fresh code to a same-origin page fetch', async () => {
    const { codes } = await startWithCodes();
    const r = await get(h!.port, '/__studio/api/pair-code', { headers: same });
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual({ code: '100000' });
    expect(r.headers['cache-control']).toBe('no-store');
    expect(codes).toEqual(['100000']);
  });
  it('refuses requests that are not a same-origin fetch, without minting a code', async () => {
    const { codes } = await startWithCodes();
    const port = h!.port;
    const cases: Array<[string, Partial<Opts>]> = [
      ['no Sec-Fetch-Site', { origin: null }],
      ['cross-site', { headers: { 'Sec-Fetch-Site': 'cross-site' } }],
      ['same-site', { headers: { 'Sec-Fetch-Site': 'same-site' } }],
      ['foreign Origin', { headers: same, origin: 'http://evil.test' }],
    ];
    for (const [name, o] of cases) expect((await get(port, '/__studio/api/pair-code', o)).status, name).toBe(403);
    expect((await req(port, { method: 'POST', path: '/__studio/api/pair-code', headers: same, body: '{}' })).status).toBe(405);
    expect(codes).toEqual([]);
  });
  it('is 404 when the server was not given a code source', async () => {
    h = await startServer();
    expect((await get(h.port, '/__studio/api/pair-code', { headers: same })).status).toBe(404);
  });
});
