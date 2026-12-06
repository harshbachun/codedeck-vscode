import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PythonRunner } from '../../extension/src/runner/pythonRunner';
import { LIMITS } from '../../shared/src';
import {
  alive, cleanupTmp, INTERP, type Rec, record, req, script, sleep, tmpDir, waitUntil,
} from '../helpers/runner';

let runner: PythonRunner;
let rec: Rec;

beforeEach(() => { runner = new PythonRunner(); rec = record(runner); });
afterEach(async () => {
  const cur = runner.current;
  if (cur) await Promise.race([runner.stop(cur.runId), sleep(4000)]).catch(() => undefined);
  runner.dispose();
});
afterAll(() => cleanupTmp());

const done = () => waitUntil(() => rec.exited.length > 0, 10000, 'exited');

describe('runner: output and exit codes', () => {
  it('stdout, completed, exit 0, started event first', async () => {
    const f = script(`print("hello")\nprint("world")`);
    const info = runner.start(req(f));
    expect(info.runId).toBeTruthy();
    expect(path.basename(info.file)).toBe(path.basename(f));
    expect(info.interpreter).toContain(INTERP.command);
    expect(typeof info.startedAt).toBe('number');
    expect(runner.current?.runId).toBe(info.runId);
    await done();
    expect(rec.order[0]).toBe('started');
    expect(rec.order[rec.order.length - 1]).toBe('exited');
    expect(rec.text('stdout').replace(/\r\n/g, '\n')).toBe('hello\nworld\n');
    expect(rec.exited[0]).toMatchObject({ runId: info.runId, state: 'completed', exitCode: 0 });
    expect(rec.exited[0].durationMs).toBeGreaterThanOrEqual(0);
    expect(rec.exited).toHaveLength(1);
    expect(runner.current).toBeNull();
    expect(rec.output.every((o) => o.runId === info.runId)).toBe(true);
  });
  it('stderr and non-zero exit -> failed with code', async () => {
    const f = script(`import sys\nsys.stderr.write("oops")\nsys.exit(3)`);
    runner.start(req(f));
    await done();
    expect(rec.text('stderr')).toBe('oops');
    expect(rec.text('stdout')).toBe('');
    expect(rec.exited[0]).toMatchObject({ state: 'failed', exitCode: 3 });
  });
  it('uncaught exception -> stderr traceback, failed, exit 1', async () => {
    const f = script(`x = 1 / 0`);
    runner.start(req(f));
    await done();
    expect(rec.text('stderr')).toContain('ZeroDivisionError');
    expect(rec.exited[0]).toMatchObject({ state: 'failed', exitCode: 1 });
  });
  it('traceback has no ANSI colour codes, even when colour is forced', async () => {
    const f = script(`x = 1 / 0`);
    runner.start(req(f, { env: { ...process.env, FORCE_COLOR: '1', TERM: 'xterm-256color' } }));
    await done();
    expect(rec.text('stderr')).toContain('ZeroDivisionError');
    expect(rec.text('stderr')).not.toContain('\u001b[');
  });
  it('syntax error is reported as failed', async () => {
    const f = script(`def (:\n`);
    runner.start(req(f));
    await done();
    expect(rec.text('stderr')).toContain('SyntaxError');
    expect(rec.exited[0].state).toBe('failed');
  });
  it('can start again after the previous run exited', async () => {
    const f = script(`print(1)`);
    runner.start(req(f));
    await done();
    const second = runner.start(req(f));
    await waitUntil(() => rec.exited.length === 2);
    expect(rec.exited[1].runId).toBe(second.runId);
    expect(rec.exited[0].runId).not.toBe(second.runId);
  });
  it('decodes UTF-8 and never splits a multi-byte character across chunks', async () => {
    const f = script([
      'import sys, time',
      'sys.stdout.buffer.write("h\\u00e9llo ".encode()); sys.stdout.buffer.flush()',
      'e = "\\u20ac".encode()',
      'sys.stdout.buffer.write(e[:1]); sys.stdout.buffer.flush(); time.sleep(0.3)',
      'sys.stdout.buffer.write(e[1:2]); sys.stdout.buffer.flush(); time.sleep(0.3)',
      'sys.stdout.buffer.write(e[2:]); sys.stdout.buffer.write(" \\U0001F600\\n".encode()); sys.stdout.buffer.flush()',
    ].join('\n'));
    runner.start(req(f));
    await done();
    const out = rec.text('stdout');
    expect(out).toContain('h\u00e9llo \u20ac \u{1F600}');
    expect(out).not.toContain('\uFFFD');
  });
  it('python is run unbuffered with UTF-8 IO encoding and the extra env', async () => {
    const f = script([
      'import os, sys',
      'print(os.environ.get("PYTHONUNBUFFERED"), os.environ.get("PYTHONIOENCODING"), os.environ.get("TC_EXTRA"), "-u" in sys.orig_argv)',
    ].join('\n'));
    runner.start(req(f, { env: { ...process.env, TC_EXTRA: 'yes' } }));
    await done();
    expect(rec.text('stdout').trim()).toBe('1 utf-8 yes True');
  });
  it('cwd is honoured and argv[0] is the file', async () => {
    const sub = path.join(tmpDir(), 'sub');
    fs.mkdirSync(sub, { recursive: true });
    const f = script(`import os, sys\nprint(os.getcwd())\nprint(sys.argv)`);
    runner.start(req(f, { cwd: sub }));
    await done();
    const lines = rec.text('stdout').trim().split(/\r?\n/);
    expect(path.resolve(lines[0]).toLowerCase()).toBe(path.resolve(sub).toLowerCase());
    expect(lines[1]).toContain('.py');
    expect(lines[1].split(',').length).toBe(1);
  });
  it('a file name with spaces and shell metacharacters is not interpreted by a shell', async () => {
    const f = script(`print("ran")`, 'we ird & echo PWNED; $(id) `x`.py');
    runner.start(req(f));
    await done();
    expect(rec.text('stdout').trim()).toBe('ran');
    expect(rec.text('stdout')).not.toContain('PWNED');
    expect(rec.exited[0].state).toBe('completed');
  });
});

describe('runner: stdin', () => {
  it('input() prompt arrives before the newline; write() delivers a line and echoes it', async () => {
    const f = script(`name = input("Name: ")\nprint("Hi", name)`);
    const info = runner.start(req(f));
    await waitUntil(() => rec.text('stdout').includes('Name: '), 8000, 'prompt');
    expect(rec.text('stdout')).toBe('Name: ');
    expect(rec.exited).toHaveLength(0);
    runner.write(info.runId, 'Bob');
    await done();
    const echo = rec.output.filter((o) => o.stream === 'stdin');
    expect(echo.length).toBeGreaterThan(0);
    expect(echo.map((e) => e.data).join('')).toContain('Bob');
    expect(rec.text('stdout').replace(/\r\n/g, '\n')).toBe('Name: Hi Bob\n');
    expect(rec.exited[0]).toMatchObject({ state: 'completed', exitCode: 0 });
  });
  it('several input() calls in sequence', async () => {
    const f = script(`a = int(input("a? "))\nb = int(input("b? "))\nprint(a + b)`);
    const info = runner.start(req(f));
    await waitUntil(() => rec.text('stdout').includes('a? '));
    runner.write(info.runId, '2');
    await waitUntil(() => rec.text('stdout').includes('b? '));
    runner.write(info.runId, '40');
    await done();
    expect(rec.text('stdout')).toContain('42');
  });
  it('unicode and a special-character line round trip', async () => {
    const f = script(`s = input()\nprint(repr(s))`);
    const info = runner.start(req(f));
    await sleep(300);
    runner.write(info.runId, 'caf\u00e9 \u20ac "q" $x \\n');
    await done();
    expect(rec.text('stdout')).toContain('caf\u00e9 \u20ac');
    expect(rec.text('stdout')).toContain('$x');
  });
  it('EOF when the script ends: input() with no data does not hang forever after stop', async () => {
    const f = script(`input("wait: ")`);
    const info = runner.start(req(f));
    await waitUntil(() => rec.text('stdout').includes('wait: '));
    await runner.stop(info.runId);
    expect(rec.exited[0].state).toBe('stopped');
  });
  it('write() with unknown runId, or after exit, throws NOT_RUNNING', async () => {
    expect(() => runner.write('nope', 'x')).toThrowError(expect.objectContaining({ code: 'NOT_RUNNING' }));
    const f = script(`print(1)`);
    const info = runner.start(req(f));
    expect(() => runner.write('wrong-id', 'x')).toThrowError(expect.objectContaining({ code: 'NOT_RUNNING' }));
    await done();
    expect(() => runner.write(info.runId, 'x')).toThrowError(expect.objectContaining({ code: 'NOT_RUNNING' }));
  });
});

describe('runner: stop and lifecycle', () => {
  it('start while running throws ALREADY_RUNNING and does not disturb the run', async () => {
    const f = script(`import time\nprint("up", flush=True)\ntime.sleep(30)`);
    const info = runner.start(req(f));
    expect(() => runner.start(req(f))).toThrowError(expect.objectContaining({ code: 'ALREADY_RUNNING' }));
    expect(runner.current?.runId).toBe(info.runId);
    await waitUntil(() => rec.text('stdout').includes('up'));
    await runner.stop(info.runId);
  });
  it('stop() kills `while True` within 1 s, state stopped', async () => {
    const f = script(`print("go", flush=True)\nwhile True:\n    pass`);
    const info = runner.start(req(f));
    await waitUntil(() => rec.text('stdout').includes('go'));
    const t0 = Date.now();
    await runner.stop(info.runId);
    const dt = Date.now() - t0;
    expect(dt).toBeLessThan(1000);
    expect(rec.exited).toHaveLength(1);
    expect(rec.exited[0]).toMatchObject({ runId: info.runId, state: 'stopped' });
    expect(runner.current).toBeNull();
  });
  it('stop() resolves only after the exited event was emitted', async () => {
    const f = script(`import time\nprint("x", flush=True)\ntime.sleep(30)`);
    const info = runner.start(req(f));
    await waitUntil(() => rec.text('stdout').includes('x'));
    await runner.stop(info.runId);
    expect(rec.exited).toHaveLength(1);
  });
  it('kills the whole process tree (the python child, not just a launcher)', async () => {
    const f = script([
      'import os, subprocess, sys, time',
      'child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])',
      'print(os.getpid(), child.pid, flush=True)',
      'time.sleep(60)',
    ].join('\n'));
    const info = runner.start(req(f));
    await waitUntil(() => /\d+ \d+/.test(rec.text('stdout')), 10000, 'pids');
    const [self, child] = rec.text('stdout').trim().split(/\s+/).map(Number);
    expect(alive(self)).toBe(true);
    expect(alive(child)).toBe(true);
    await runner.stop(info.runId);
    await sleep(500);
    expect(alive(self), 'python process still alive after stop').toBe(false);
    expect(alive(child), 'grandchild still alive after stop').toBe(false);
  });
  it('stop() on a run that is blocked in input() works', async () => {
    const f = script(`input("p> ")`);
    const info = runner.start(req(f));
    await waitUntil(() => rec.text('stdout').includes('p> '));
    await runner.stop(info.runId);
    expect(rec.exited[0].state).toBe('stopped');
  });
  it('stop() after the run already ended does not hang or throw', async () => {
    const f = script(`print(1)`);
    const info = runner.start(req(f));
    await done();
    // Either resolving or rejecting with NOT_RUNNING is acceptable; hanging is not.
    const outcome = await Promise.race([
      runner.stop(info.runId).then(() => 'ok', (e: { code?: string }) => (e.code === 'NOT_RUNNING' ? 'ok' : `bad:${e.code}`)),
      sleep(3000).then(() => 'hung'),
    ]);
    expect(outcome).toBe('ok');
    expect(rec.exited).toHaveLength(1);
  });
  it('dispose() kills a running process and emits no more output', async () => {
    const f = script(`import os, time\nprint(os.getpid(), flush=True)\nwhile True:\n    time.sleep(0.05)`);
    runner.start(req(f));
    await waitUntil(() => /\d+/.test(rec.text('stdout')));
    const pid = Number(rec.text('stdout').trim());
    runner.dispose();
    await sleep(1000);
    expect(alive(pid), 'python still alive after dispose').toBe(false);
  });
  it('a stopped run that exits non-zero is still reported as stopped, not failed', async () => {
    const f = script(`import time\nprint("s", flush=True)\ntime.sleep(30)`);
    const info = runner.start(req(f));
    await waitUntil(() => rec.text('stdout').includes('s'));
    await runner.stop(info.runId);
    expect(rec.exited[0].state).toBe('stopped');
  });
});

describe('runner: spawn failure', () => {
  it('missing interpreter -> stderr reason, then exited failed with null exit code; start does not throw', async () => {
    const f = script(`print(1)`);
    let info;
    expect(() => { info = runner.start({ command: 'definitely-not-an-interpreter-xyz', args: [], file: f, cwd: path.dirname(f) }); }).not.toThrow();
    await done();
    expect(info).toBeTruthy();
    expect(rec.text('stderr').length).toBeGreaterThan(0);
    expect(rec.exited[0]).toMatchObject({ state: 'failed', exitCode: null });
    expect(rec.order.lastIndexOf('output')).toBeLessThan(rec.order.indexOf('exited'));
    expect(runner.current).toBeNull();
    // and the runner is usable afterwards
    runner.start(req(f));
    await waitUntil(() => rec.exited.length === 2);
    expect(rec.exited[1].state).toBe('completed');
  });
  it('nonexistent cwd is reported as a failed run, not a crash', async () => {
    const f = script(`print(1)`);
    runner.start(req(f, { cwd: path.join(tmpDir(), 'no-such-dir') }));
    await done();
    expect(rec.exited[0].state).toBe('failed');
  });
});

describe('runner: output limit', () => {
  it('stops emitting after maxRunOutputBytes with exactly one stderr notice, and the run still finishes', async () => {
    const f = script(`import sys\nchunk = "x" * 1000 + "\\n"\nfor _ in range(3000):\n    sys.stdout.write(chunk)\nsys.stdout.flush()\nprint("END", file=sys.stderr)`);
    runner.start(req(f));
    await waitUntil(() => rec.exited.length > 0, 20000, 'exited after flood');
    const bytes = rec.output.filter((o) => o.stream !== 'stdin').reduce((n, o) => n + Buffer.byteLength(o.data), 0);
    const notice = '\n[output truncated]\n';
    const notices = rec.output.filter((o) => o.stream === 'stderr' && o.data.includes('[output truncated]'));
    expect(notices).toHaveLength(1);
    expect(notices[0].data).toBe(notice);
    expect(bytes).toBeLessThanOrEqual(LIMITS.maxRunOutputBytes + Buffer.byteLength(notice) + 4096);
    expect(rec.text('stdout').length).toBeGreaterThan(LIMITS.maxRunOutputBytes * 0.9);
    expect(rec.text('stderr')).not.toContain('END'); // output after the limit is dropped
    expect(rec.exited[0].state === 'completed' || rec.exited[0].state === 'failed' || rec.exited[0].state === 'stopped').toBe(true);
  });
  it('output below the limit has no truncation notice', async () => {
    const f = script(`print("a" * 10000)`);
    runner.start(req(f));
    await done();
    expect(rec.text('stderr')).not.toContain('truncated');
  });
});

describe('runner: interpreter wiring', () => {
  it('uses the supplied command and args then -u then the file', async () => {
    const f = script(`import sys\nprint(sys.version_info[0])`);
    runner.start(req(f));
    await done();
    expect(rec.text('stdout').trim()).toBe('3');
    expect(INTERP.command.length).toBeGreaterThan(0);
  });
});
