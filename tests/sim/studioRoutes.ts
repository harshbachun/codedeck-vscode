/*
 * Design-studio routes of the PC simulator (docs/DESIGN_STUDIO.md section 4), plugged into the
 * companion server through its `devRoutes` hook. Kept separate from simServer.ts so the route tests can run
 * the exact same code on an ephemeral port. Never used by the extension.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { DevRouteContext } from '../../extension/src/server/companionServer';
import { DESIGN_LIMITS, defaultStore, parseDesignStore } from '../../shared/src/design';

export const FIXTURE_NAMES = ['demo', 'worst-case', 'long-file', 'one-line', 'empty'] as const;
export type FixtureName = (typeof FIXTURE_NAMES)[number];

export interface StudioRoutesOptions {
  /** Built studio (dist/studio). May not exist: the static routes then answer 503. */
  distDir: string;
  /** Where the design store is kept (SIM_DESIGN_FILE). */
  designFile: string;
  /** Replaces the in-memory document; returns the file name now shown. Never writes anything. */
  switchFixture(name: FixtureName): string;
  /** Issues a fresh one-time pairing code, so the studio can pair its iframe itself (simulator only). */
  pairCode?(): string;
  log?(line: string): void;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};
const TEXT = 'text/plain; charset=utf-8';
const JSON_TYPE = 'application/json; charset=utf-8';
const FIXTURE_BODY_MAX = 1024;
/** Unread request bytes tolerated after a refusal before the connection is cut. */
const DISCARD_MAX = 8 * 1024 * 1024;
/** A design file larger than this is treated as bad without reading it all. */
const FILE_READ_MAX = 4 * 1024 * 1024;

export function defaultDesignFile(root: string): string {
  return path.join(root, '.sim-data', 'design-studio.json');
}

type ReadBody = { ok: true; text: string } | { ok: false; status: number; message: string };

/** Reads a request body up to `max` bytes; answers nothing itself. */
function readBody(req: http.IncomingMessage, max: number): Promise<ReadBody> {
  return new Promise((resolve) => {
    const declared = Number(req.headers['content-length'] ?? 0);
    if (Number.isFinite(declared) && declared > max) { resolve({ ok: false, status: 413, message: 'Too large' }); return; }
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = (r: ReadBody) => { if (!done) { done = true; resolve(r); } };
    req.on('data', (c: Buffer) => {
      if (done) return;
      size += c.length;
      if (size > max) { finish({ ok: false, status: 413, message: 'Too large' }); return; }
      chunks.push(c);
    });
    req.on('end', () => finish({ ok: true, text: Buffer.concat(chunks).toString('utf8') }));
    req.on('error', () => finish({ ok: false, status: 400, message: 'Request error' }));
    req.on('aborted', () => finish({ ok: false, status: 400, message: 'Request aborted' }));
  });
}

const isJsonType = (req: http.IncomingMessage): boolean => /^application\/json\s*(;|$)/i.test(String(req.headers['content-type'] ?? ''));

/**
 * Refuses a request whose body is not wanted. The reply waits until the client has finished sending (the body is
 * discarded meanwhile, up to a cap, then the socket is cut), so a client that closes after the response never sees a
 * connection reset instead of the status.
 */
function refuse(req: http.IncomingMessage, _res: http.ServerResponse, ctx: DevRouteContext, status: number, type: string, body: string): void {
  if (req.complete) { ctx.reply(status, type, body); return; }
  let seen = 0;
  req.on('data', (c: Buffer) => { seen += c.length; if (seen > DISCARD_MAX) req.destroy(); });
  req.on('end', () => ctx.reply(status, type, body));
  req.on('error', () => { /* client went away */ });
  req.resume();
}

function safeRelative(pathname: string): string | null {
  let rel: string;
  try { rel = decodeURIComponent(pathname.slice('/__studio/'.length)); } catch { return null; }
  if (rel === '') return 'index.html';
  if (rel.includes('\0') || rel.includes('\\') || rel.includes(':') || rel.startsWith('/')) return null;
  if (rel.split('/').some((s) => s === '..' || s === '.' || s === '')) return null;
  return rel;
}

export function createStudioRoutes(o: StudioRoutesOptions): (req: http.IncomingMessage, res: http.ServerResponse, ctx: DevRouteContext) => Promise<boolean> {
  const log = o.log ?? (() => { /* quiet */ });
  const badFile = `${o.designFile}.bad`;

  const json = (ctx: DevRouteContext, status: number, value: unknown, extra?: http.OutgoingHttpHeaders) => ctx.reply(status, JSON_TYPE, JSON.stringify(value), extra);
  const methodNotAllowed = (ctx: DevRouteContext, allow: string) => ctx.reply(405, TEXT, 'Method not allowed', { Allow: allow });

  function serveStatic(req: http.IncomingMessage, ctx: DevRouteContext): void {
    if (req.method !== 'GET' && req.method !== 'HEAD') { methodNotAllowed(ctx, 'GET, HEAD'); return; }
    const index = path.join(o.distDir, 'index.html');
    if (!fs.existsSync(index)) { ctx.reply(503, TEXT, 'Run npm run build:studio'); return; }
    const rel = safeRelative(ctx.pathname);
    if (rel === null) { ctx.reply(404, TEXT, 'Not found'); return; }
    const mime = MIME[path.extname(rel).toLowerCase()];
    if (!mime) { ctx.reply(404, TEXT, 'Not found'); return; }
    let rootReal: string;
    let fileReal: string;
    try {
      rootReal = fs.realpathSync(o.distDir);
      fileReal = fs.realpathSync(path.resolve(rootReal, rel));
    } catch { ctx.reply(404, TEXT, 'Not found'); return; }
    const inside = fileReal.startsWith(rootReal.endsWith(path.sep) ? rootReal : rootReal + path.sep);
    if (!inside || !fs.statSync(fileReal).isFile()) { ctx.reply(404, TEXT, 'Not found'); return; }
    ctx.reply(200, mime, fs.readFileSync(fileReal));
  }

  function getDesigns(ctx: DevRouteContext): void {
    let text: string;
    try {
      if (fs.statSync(o.designFile).size > FILE_READ_MAX) throw new Error('too large');
      text = fs.readFileSync(o.designFile, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') { json(ctx, 404, { error: 'none' }); return; }
      text = '';
    }
    const parsed = parseDesignStore(text);
    if (parsed.ok) { json(ctx, 200, parsed.value); return; }
    try { fs.renameSync(o.designFile, badFile); } catch (e) { log(`could not keep the bad design file: ${(e as Error).message}`); }
    log('design file was invalid: kept as .bad, serving the default store');
    json(ctx, 200, defaultStore(), { 'X-Design-Recovered': '1' });
  }

  async function putDesigns(req: http.IncomingMessage, res: http.ServerResponse, ctx: DevRouteContext): Promise<void> {
    if (!ctx.originOk) { refuse(req, res, ctx, 403, TEXT, 'Forbidden origin'); return; }
    if (!isJsonType(req)) { refuse(req, res, ctx, 415, TEXT, 'Content-Type must be application/json'); return; }
    const body = await readBody(req, DESIGN_LIMITS.storeBytes);
    if (!body.ok) { refuse(req, res, ctx, body.status, TEXT, body.message); return; }
    const parsed = parseDesignStore(body.text);
    if (!parsed.ok) { json(ctx, 400, { issues: parsed.issues }); return; }
    const tmp = `${o.designFile}.${process.pid}.${Date.now().toString(36)}.tmp`;
    try {
      fs.mkdirSync(path.dirname(o.designFile), { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify(parsed.value), 'utf8');
      fs.renameSync(tmp, o.designFile);
    } catch (e) {
      try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
      log(`design save failed: ${(e as Error).message}`);
      json(ctx, 500, { error: 'Could not save' });
      return;
    }
    json(ctx, 200, { ok: true, savedAt: Date.now() });
  }

  async function postFixture(req: http.IncomingMessage, res: http.ServerResponse, ctx: DevRouteContext): Promise<void> {
    if (!ctx.originOk) { refuse(req, res, ctx, 403, TEXT, 'Forbidden origin'); return; }
    if (!isJsonType(req)) { refuse(req, res, ctx, 415, TEXT, 'Content-Type must be application/json'); return; }
    const body = await readBody(req, FIXTURE_BODY_MAX);
    if (!body.ok) { refuse(req, res, ctx, body.status, TEXT, body.message); return; }
    let parsed: unknown;
    try { parsed = JSON.parse(body.text); } catch { json(ctx, 400, { error: 'Invalid JSON' }); return; }
    const name = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as { name?: unknown }).name : undefined;
    const keysOk = typeof parsed === 'object' && parsed !== null && Object.keys(parsed).every((k) => k === 'name');
    if (!keysOk || typeof name !== 'string' || !(FIXTURE_NAMES as readonly string[]).includes(name)) {
      json(ctx, 400, { error: `name must be one of ${FIXTURE_NAMES.join(', ')}` });
      return;
    }
    let file: string;
    try { file = o.switchFixture(name as FixtureName); } catch (e) {
      log(`fixture failed: ${(e as Error).message}`);
      json(ctx, 500, { error: 'Could not load the fixture' });
      return;
    }
    json(ctx, 200, { ok: true, file });
  }

  return async (req, res, ctx) => {
    const p = ctx.pathname;
    if (p === '/__studio') {
      if (req.method !== 'GET' && req.method !== 'HEAD') { methodNotAllowed(ctx, 'GET, HEAD'); return true; }
      ctx.reply(302, TEXT, 'Found', { Location: '/__studio/' });
      return true;
    }
    if (p === '/__studio/api/designs') {
      if (req.method === 'GET') getDesigns(ctx);
      else if (req.method === 'PUT') await putDesigns(req, res, ctx);
      else methodNotAllowed(ctx, 'GET, PUT');
      return true;
    }
    if (p === '/__studio/api/fixture') {
      if (req.method === 'POST') await postFixture(req, res, ctx);
      else methodNotAllowed(ctx, 'POST');
      return true;
    }
    if (p === '/__studio/api/pair-code' && o.pairCode) {
      if (req.method !== 'GET') { methodNotAllowed(ctx, 'GET'); return true; }
      // Same-origin fetches only: a page on another site gets 403 here (and could not read the body anyway,
      // there are no CORS headers). The Host check before devRoutes already blocks DNS rebinding.
      const site = req.headers['sec-fetch-site'];
      if (site !== 'same-origin' || (req.headers.origin !== undefined && !ctx.originOk)) { ctx.reply(403, TEXT, 'Forbidden'); return true; }
      json(ctx, 200, { code: o.pairCode() });
      return true;
    }
    if (p.startsWith('/__studio/api/') || p === '/__studio/api') { ctx.reply(404, TEXT, 'Not found'); return true; }
    serveStatic(req, ctx);
    return true;
  };
}
