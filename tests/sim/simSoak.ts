/*
 * Repeated end-to-end check against the PC simulator, as a tablet would use it.  npm run sim:soak [rounds]
 * Starts its own simulator (port 47711), pairs, then each round: taps a line, inserts a function, a statement
 * and a line, indents/outdents, deletes a line, undoes everything, redoes, undoes again, and runs the program
 * with typed input. After every step it checks, like the dashboard does:
 *  - the text rebuilt from doc.changes equals the simulator's text;
 *  - the colours rebuilt from paint diffs (seq/base) equal a fresh full paint, and every line's runs cover it exactly;
 * and at the end of each round that the file is back to its original text. Prints step latencies.
 * Design rounds run alongside (docs/DESIGN_STUDIO.md): each round saves a random valid design store from the schemas
 * and reads it back equal, refuses invalid / cross-origin / oversize saves, and every FIXTURE_EVERY rounds switches the
 * simulator's document to a break-ui fixture (paint and text mirrors must still match a fresh full paint, undo is
 * cleared, stale targets are refused) and back. A temporary SIM_DESIGN_FILE is used, and at the end the simulator is
 * restarted to check the last saved store survives.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyTextChanges, type PaintLine } from '../../shared/src';
import { DESIGN_LIMITS, defaultStore, parseDesignStore, type DesignStore } from '../../shared/src/design';
import { Client, httpReq, type AnyMsg } from '../helpers/server';
import { randomStore, seeded } from '../helpers/designGen';

const ROUNDS = Number(process.argv[2] ?? 10);
const PORT = 47711;
const FIXTURE_EVERY = 3;
const FIXTURES = ['long-file', 'worst-case', 'one-line', 'empty'] as const;
const lat: Record<string, number[]> = {};
let failures = 0;

function fail(msg: string): void { failures++; console.error(`FAIL: ${msg}`); }

/** Starts a simulator on PORT; resolves with the pairing code once both the open: and studio: lines are printed (they must carry the same code). */
async function startSim(designFile: string): Promise<{ sim: ChildProcess; code: string }> {
  const sim = spawn(process.execPath, [path.join('tests', 'sim', 'run.mjs')], { env: { ...process.env, SIM_PORT: String(PORT), SIM_DESIGN_FILE: designFile }, stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    const code = await new Promise<string>((resolve, reject) => {
      let buf = '';
      sim.stdout!.on('data', (d: Buffer) => {
        buf += d.toString();
        const open = /open: http:\/\/127\.0\.0\.1:\d+\/#pair=(\d+)/.exec(buf);
        const studio = /studio: http:\/\/127\.0\.0\.1:\d+\/__studio\/#pair=(\d+)/.exec(buf);
        if (open && studio) { if (open[1] === studio[1]) resolve(open[1]); else reject(new Error('open: and studio: lines print different pairing codes')); }
      });
      sim.on('exit', () => reject(new Error('simulator exited')));
      setTimeout(() => reject(new Error('simulator did not print the open: and studio: lines')), 25000);
    });
    return { sim, code };
  } catch (e) { killSim(sim); throw e; }
}

function killSim(sim: ChildProcess): void {
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(sim.pid), '/T', '/F'], { stdio: 'ignore' }); else sim.kill();
}

async function main(): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-soak-'));
  const designFile = path.join(dataDir, 'design-studio.json');
  let { sim, code } = await startSim(designFile);
  try {
    const r = await httpReq({ port: PORT, method: 'POST', path: '/api/pair', body: JSON.stringify({ code }) });
    if (r.status !== 200) throw new Error(`pairing failed ${r.status}`);
    const c = new Client(PORT);
    await c.opened;
    c.send({ type: 'auth', token: JSON.parse(r.body).token });
    await c.waitFor((m) => m.type === 'auth.ok');
    const ctx0 = await c.waitFor((m) => m.type === 'context');
    const ed = ctx0.context.editor;
    const original: string[] = ed.text.split('\n');

    // ---- the tablet's mirrors
    let text = original.slice();
    let version: number = ed.version;
    let mirror: { seq: number; lines: PaintLine[] } | null = null;
    let cursorLine = 0;
    let seen = 0;
    let paintVersion = 0; // newest document version a paint has arrived for
    const pump = () => {
      for (; seen < c.messages.length; seen++) {
        const m = c.messages[seen];
        if (m.type === 'doc.changes') { text = applyTextChanges(text, m.changes); version = m.version; }
        else if (m.type === 'cursor') cursorLine = m.line;
        else if (m.type === 'context') { text = m.context.editor.text.split('\n'); version = m.context.editor.version; cursorLine = m.context.editor.cursor.line; }
        else if (m.type === 'paint') {
          paintVersion = Math.max(paintVersion, m.version);
          if (m.base === -1) mirror = { seq: m.seq, lines: m.lines.slice() };
          else if (mirror && mirror.seq === m.base) {
            const lines = mirror.lines.slice();
            lines.splice(m.start, m.removed, ...m.lines);
            mirror = { seq: m.seq, lines };
          } else { fail(`paint seq gap: have ${mirror?.seq}, got base ${m.base}`); mirror = null; }
        }
      }
    };

    let n = 0;
    const call = async (label: string, msg: Record<string, unknown>, expectOk = true): Promise<AnyMsg> => {
      const reqId = `r${++n}`;
      const t0 = performance.now();
      c.send({ ...msg, reqId });
      const res = await c.waitResult(reqId, 8000);
      (lat[label] ??= []).push(performance.now() - t0);
      if (expectOk && !res.ok) fail(`${label}: ${JSON.stringify(res.error)}`);
      await new Promise((r) => setTimeout(r, 40)); // let the paint diff arrive, as the dashboard would
      if (text.length > 400) { // a long document paints slowly: wait until the stream is quiet
        for (let last = -1, i = 0; i < 50 && c.messages.length !== last; i++) { last = c.messages.length; await new Promise((r) => setTimeout(r, 60)); }
      }
      pump();
      // An edit is painted a little later (as in VS Code): wait for the paint of this version, not for a
      // quiet moment, which a long file (slow to tokenize) can outlast. Up to 5 s.
      for (let i = 0; i < 250 && paintVersion < version; i++) { await new Promise((r) => setTimeout(r, 20)); pump(); }
      return res;
    };
    const target = () => ({ uri: ed.uri, version, cursorLine });

    /** Asks for a fresh context + full paint on a second connection-free path and compares. */
    const verify = async (step: string) => {
      const before = mirror ? mirror.lines.map((l) => l.join(',')) : null;
      const beforeText = text.join('\n');
      const from = c.messages.length;
      await call('verify', { type: 'context.request' });
      const ctx = await c.waitFor((m) => m.type === 'context', 4000, from);
      const full = await c.waitFor((m) => m.type === 'paint' && m.base === -1, 4000, from);
      const serverText: string = ctx.context.editor.text;
      if (serverText !== beforeText) fail(`${step}: text mirror differs from simulator`);
      const fresh = (full.lines as PaintLine[]).map((l) => l.join(','));
      if (!before || before.length !== fresh.length || before.some((k, i) => k !== fresh[i])) fail(`${step}: colour mirror differs from a full paint`);
      serverText.split('\n').forEach((line, i) => {
        const runs = full.lines[i] as number[];
        let len = 0;
        for (let k = 0; k < runs.length; k += 3) len += runs[k];
        if (len !== line.length) fail(`${step}: line ${i + 1} runs cover ${len} of ${line.length} chars`);
      });
      pump();
    };

    await new Promise((r) => setTimeout(r, 100));
    pump();
    // ---- studio helpers
    const timed = async <T>(label: string, fn: () => Promise<T>): Promise<T> => {
      const t0 = performance.now();
      const r = await fn();
      (lat[label] ??= []).push(performance.now() - t0);
      return r;
    };
    const put = (body: string, origin?: string | null) => httpReq({ port: PORT, method: 'PUT', path: '/__studio/api/designs', body, origin });
    const getDesigns = () => httpReq({ port: PORT, path: '/__studio/api/designs' });
    let lastSaved: DesignStore | null = null;

    const designRound = async (round: number) => {
      const store = randomStore(seeded(round * 7919), 1 + (round % 6));
      const w = await timed('design.put', () => put(JSON.stringify(store)));
      if (w.status !== 200 || JSON.parse(w.body).ok !== true) fail(`design ${round}: PUT ${w.status} ${w.body.slice(0, 200)}`);
      else lastSaved = store;
      const r = await timed('design.get', getDesigns);
      if (r.status !== 200 || JSON.stringify(JSON.parse(r.body)) !== JSON.stringify(store)) fail(`design ${round}: GET did not return the saved store (${r.status})`);
      if (r.headers['x-design-recovered']) fail(`design ${round}: a good file was reported as recovered`);

      // invalid stores are refused and leave the saved one untouched
      const bad = JSON.parse(JSON.stringify(store)) as DesignStore;
      const kind = round % 4;
      if (kind === 0) (bad.designs[0].tokens as Record<string, string>)['color.bg'] = 'red;}';
      else if (kind === 1) bad.activeId = 'no-such-design';
      else if (kind === 2) bad.designs = Array.from({ length: DESIGN_LIMITS.designs + 1 }, (_v, i) => ({ ...bad.designs[0], id: `x-${i}` }));
      else (bad.designs[0] as unknown as Record<string, unknown>).evil = '</style>';
      const b = await put(JSON.stringify(bad));
      if (b.status !== 400 || !Array.isArray(JSON.parse(b.body).issues)) fail(`design ${round}: invalid store not refused with issues (${b.status})`);
      const nonJson = await put('{not json');
      if (nonJson.status !== 400) fail(`design ${round}: bad JSON gave ${nonJson.status}`);

      // cross-origin and oversize
      for (const origin of ['http://evil.test', null]) {
        const x = await put(JSON.stringify(defaultStore()), origin);
        if (x.status !== 403) fail(`design ${round}: origin ${String(origin)} gave ${x.status}, expected 403`);
      }
      const big = await put('x'.repeat(DESIGN_LIMITS.storeBytes + 1024));
      if (big.status !== 413) fail(`design ${round}: oversize gave ${big.status}, expected 413`);
      const after = await getDesigns();
      if (after.status !== 200 || JSON.stringify(JSON.parse(after.body)) !== JSON.stringify(store)) fail(`design ${round}: a refused save changed the stored design`);
    };

    const switchTo = async (name: string): Promise<AnyMsg> => {
      const from = c.messages.length;
      const res = await timed('fixture', () => httpReq({ port: PORT, method: 'POST', path: '/__studio/api/fixture', body: JSON.stringify({ name }) }));
      if (res.status !== 200 || JSON.parse(res.body).ok !== true) fail(`fixture ${name}: ${res.status} ${res.body}`);
      const ctx = await c.waitFor((m) => m.type === 'context', 8000, from);
      await c.waitFor((m) => m.type === 'paint' && m.base === -1, 8000, from);
      await new Promise((r) => setTimeout(r, 60));
      pump();
      return ctx;
    };

    const fixtureRound = async (name: (typeof FIXTURES)[number], round: number) => {
      const v0 = version;
      const ctx = await switchTo(name);
      const onDisk = fs.readFileSync(path.join('tests', 'sim', 'fixtures', `${name}.py`), 'utf8').replace(/\r\n/g, '\n');
      if (ctx.context.editor.text !== onDisk) fail(`fixture ${name}: document text differs from the fixture file`);
      if (text.join('\n') !== onDisk) fail(`fixture ${name}: text mirror differs from the fixture file`);
      if (ctx.context.editor.version <= v0) fail(`fixture ${name}: version not bumped (${v0} -> ${ctx.context.editor.version})`);
      if (ctx.context.editor.isDirty) fail(`fixture ${name}: fresh document is dirty`);
      await verify(`fixture ${name}`);
      // a target from before the switch is stale
      const stale = await call('stale', { type: 'edit.insertLine', target: { uri: ed.uri, version: v0, cursorLine: 0 }, text: 'x = 1' }, false);
      if (stale.ok || stale.error?.code !== 'STALE_VERSION') fail(`fixture ${name}: pre-switch target not refused: ${JSON.stringify(stale)}`);
      // undo history was cleared: undo changes nothing
      await call('command', { type: 'edit.command', target: { uri: ed.uri, version }, command: 'undo' });
      if (text.join('\n') !== onDisk) fail(`fixture ${name}: undo after the switch reached the previous document`);
      // the fixture is editable and undoable
      await call('cursor.set', { type: 'cursor.set', target: { uri: ed.uri, version }, line: 0 });
      await call('insertLine', { type: 'edit.insertLine', target: target(), text: `total = ${round}  # (fixture) [edit] {x}` });
      await verify(`fixture ${name} insert`);
      if (text.join('\n') === onDisk) fail(`fixture ${name}: insert changed nothing`);
      await call('command', { type: 'edit.command', target: { uri: ed.uri, version }, command: 'undo' });
      await verify(`fixture ${name} undo`);
      if (text.join('\n') !== onDisk) fail(`fixture ${name}: undo did not restore the fixture text`);
      // the fixture file on disk was never written
      if (fs.readFileSync(path.join('tests', 'sim', 'fixtures', `${name}.py`), 'utf8').replace(/\r\n/g, '\n') !== onDisk) fail(`fixture ${name}: file on disk changed`);
      // Run works on the worst cases (unicode output, empty program)
      if (name === 'worst-case' || name === 'empty') {
        const f = c.messages.length;
        const run = await call('run.start', { type: 'run.start', target: { uri: ed.uri } });
        const exit = await c.waitFor((m) => m.type === 'run.exited' && m.runId === run.data?.runId, 10000, f);
        const out = c.messages.slice(f).filter((m) => m.type === 'run.output').map((m) => m.data).join('');
        if (exit.state !== 'completed' || exit.exitCode !== 0) fail(`fixture ${name}: run ${exit.state} ${exit.exitCode}: ${out.slice(0, 200)}`);
        if (name === 'worst-case' && !out.includes('\u{1F44B}')) fail('fixture worst-case: emoji missing from the output');
        pump();
      }
      // back to the demo document for the remaining edit rounds
      const back = await switchTo('demo');
      if (back.context.editor.text !== original.join('\n')) fail(`fixture ${name}: switching back did not restore the demo document`);
      await verify(`fixture ${name} back to demo`);
    };

    for (let round = 1; round <= ROUNDS; round++) {
      await call('cursor.set', { type: 'cursor.set', target: { uri: ed.uri, version }, line: 7 }); // blank line 8
      await call('generate', { type: 'edit.generate', target: target(), params: { kind: 'function', name: `show_${round}`, params: [{ name: 'marks' }] } });
      await verify('generate function');
      await call('generate', { type: 'edit.generate', target: target(), params: { kind: 'print', message: 'Total: {marks}', fString: true } });
      await verify('generate print');
      await call('insertLine', { type: 'edit.insertLine', target: target(), text: 'total = total + marks  # (bracket) [test] {x}' });
      await verify('insert line');
      await call('command', { type: 'edit.command', target: { uri: ed.uri, version }, command: 'indent' });
      await call('command', { type: 'edit.command', target: { uri: ed.uri, version }, command: 'outdent' });
      await call('command', { type: 'edit.command', target: { uri: ed.uri, version }, command: 'deleteLine' });
      await verify('indent/outdent/delete');
      // stale version must be refused, as in VS Code
      const stale = await call('stale', { type: 'edit.insertLine', target: { ...target(), version: version - 1 }, text: 'x = 1' }, false);
      if (stale.ok || stale.error?.code !== 'STALE_VERSION') fail(`stale edit not refused: ${JSON.stringify(stale)}`);
      for (let i = 0; i < 6; i++) await call('command', { type: 'edit.command', target: { uri: ed.uri, version }, command: 'undo' });
      await verify('undo all');
      if (text.join('\n') !== original.join('\n')) fail(`round ${round}: undo did not restore the original`);
      await call('command', { type: 'edit.command', target: { uri: ed.uri, version }, command: 'redo' });
      await call('command', { type: 'edit.command', target: { uri: ed.uri, version }, command: 'undo' });
      await verify('redo/undo');

      // run with input
      const from = c.messages.length;
      const t0 = performance.now();
      const run = await call('run.start', { type: 'run.start', target: { uri: ed.uri } });
      const runId = run.data?.runId;
      await c.waitFor((m) => m.type === 'run.output' && /students/.test(m.data), 8000, from);
      await call('stdin', { type: 'run.stdin', runId, text: String(round) });
      await c.waitFor((m) => m.type === 'run.output' && /name/.test(m.data), 8000, from);
      await call('stdin', { type: 'run.stdin', runId, text: 'Sim' });
      const exit = await c.waitFor((m) => m.type === 'run.exited' && m.runId === runId, 8000, from);
      (lat['run total'] ??= []).push(performance.now() - t0);
      const out = c.messages.slice(from).filter((m) => m.type === 'run.output').map((m) => m.data).join('');
      if (exit.state !== 'completed' || exit.exitCode !== 0) fail(`round ${round}: run ${exit.state} ${exit.exitCode}: ${out}`);
      if (out.includes('\u001b[')) fail(`round ${round}: ANSI codes in output`);
      if (!out.includes(String((round + 4) / 2))) fail(`round ${round}: unexpected output ${JSON.stringify(out)}`);
      pump();

      // ---- design rounds: save / read back / refuse
      await designRound(round);
      if (round % FIXTURE_EVERY === 0) await fixtureRound(FIXTURES[(round / FIXTURE_EVERY - 1) % FIXTURES.length], round);
      process.stdout.write(`round ${round}/${ROUNDS} ${failures ? 'with failures' : 'ok'}\n`);
    }
    c.terminate();

    // ---- restart: the last saved design must survive, and the studio page must answer
    const studioPage = await httpReq({ port: PORT, path: '/__studio/' });
    if (![200, 503].includes(studioPage.status)) fail(`studio page answered ${studioPage.status}`);
    killSim(sim);
    await new Promise((r) => setTimeout(r, 800));
    ({ sim, code } = await startSim(designFile));
    const again = await getDesigns();
    if (!lastSaved) fail('no design was ever saved');
    else if (again.status !== 200 || JSON.stringify(JSON.parse(again.body)) !== JSON.stringify(lastSaved)) fail(`restart: saved design lost (${again.status})`);
    else if (!parseDesignStore(again.body).ok) fail('restart: stored design no longer validates');
    // a damaged file is recovered, not fatal
    killSim(sim);
    await new Promise((r) => setTimeout(r, 800));
    fs.writeFileSync(designFile, '{damaged');
    ({ sim, code } = await startSim(designFile));
    const rec = await getDesigns();
    if (rec.status !== 200 || rec.headers['x-design-recovered'] !== '1' || !fs.existsSync(`${designFile}.bad`)) fail(`restart: damaged file not recovered (${rec.status})`);
    void code;
    const p = (a: number[], q: number) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))];
    console.log('\nlatency (ms)        n     p50     p95     max');
    for (const [k, a] of Object.entries(lat)) console.log(`${k.padEnd(14)} ${String(a.length).padStart(6)} ${p(a, 0.5).toFixed(1).padStart(7)} ${p(a, 0.95).toFixed(1).padStart(7)} ${Math.max(...a).toFixed(1).padStart(7)}`);
    console.log(failures ? `\n${failures} failure(s)` : `\nall ${ROUNDS} rounds passed`);
  } finally {
    killSim(sim);
    await new Promise((r) => setTimeout(r, 500));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  process.exit(failures ? 1 : 0);
}
void main().catch((e) => { console.error(e); process.exit(1); });
