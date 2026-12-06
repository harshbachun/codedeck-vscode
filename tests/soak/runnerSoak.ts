/* On-demand runner soak: `npm run test:soak:runner` (SOAK_RUNS, default 200). */
import { spawnSync } from 'node:child_process';
import { PythonRunner } from '../../extension/src/runner/pythonRunner';
import { cleanupTmp, record, req, script, sleep, waitUntil } from '../helpers/runner';

const RUNS = Number(process.env.SOAK_RUNS ?? 200);
const gc: (() => void) | undefined = (globalThis as any).gc;

function pyPids(): Set<number> {
  const r = spawnSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf8' });
  const s = new Set<number>();
  for (const line of r.stdout.split(/\r?\n/)) {
    const m = /^"([^"]+)","(\d+)"/.exec(line);
    if (m && /^(py|pyw|python|pythonw)\d*(\.\d+)?\.exe$/i.test(m[1])) s.add(Number(m[2]));
  }
  return s;
}
const mem = () => { gc?.(); const m = process.memoryUsage(); return { heapMB: +(m.heapUsed / 1048576).toFixed(1), rssMB: +(m.rss / 1048576).toFixed(1) }; };

async function main() {
  const before = pyPids();
  const progs = {
    print: script('print("hello")\nprint("world")'),
    input: script('n = input("Name: ")\nprint("Hi", n)'),
    fail: script('import sys\nsys.stderr.write("oops")\nsys.exit(3)'),
    loop: script('while True:\n    pass'),
  };
  const kinds = Object.keys(progs) as (keyof typeof progs)[];
  const fails: string[] = []; const stopMs: number[] = []; const samples: any[] = [{ run: 0, ...mem() }];
  const counts: Record<string, number> = {};
  for (let i = 0; i < RUNS; i++) {
    const kind = kinds[i % kinds.length];
    const runner = new PythonRunner(); const rec = record(runner);
    try {
      const info = runner.start(req(progs[kind]));
      if (kind === 'print') {
        await waitUntil(() => rec.exited.length > 0, 10000, 'exit');
        if (rec.text('stdout').replace(/\r\n/g, '\n') !== 'hello\nworld\n' || rec.exited[0].exitCode !== 0) fails.push(`${i} print bad`);
      } else if (kind === 'input') {
        await waitUntil(() => rec.text('stdout').includes('Name: '), 10000, 'prompt');
        runner.write(info.runId, 'Ada');
        await waitUntil(() => rec.exited.length > 0, 10000, 'exit');
        if (!rec.text('stdout').includes('Hi Ada') || rec.exited[0].exitCode !== 0) fails.push(`${i} input bad`);
      } else if (kind === 'fail') {
        await waitUntil(() => rec.exited.length > 0, 10000, 'exit');
        if (rec.exited[0].state !== 'failed' || rec.exited[0].exitCode !== 3 || rec.text('stderr') !== 'oops') fails.push(`${i} fail bad ${JSON.stringify(rec.exited[0])}`);
      } else {
        await sleep(150);
        const t = Date.now(); await runner.stop(info.runId); const d = Date.now() - t; stopMs.push(d);
        await waitUntil(() => rec.exited.length > 0, 3000, 'exit after stop');
        if (d > 1000) fails.push(`${i} stop took ${d}ms`);
        if (rec.exited[0].state !== 'stopped') fails.push(`${i} loop state ${rec.exited[0].state}`);
      }
      if (rec.exited.length !== 1) fails.push(`${i} ${kind} exited x${rec.exited.length}`);
      if (runner.current) fails.push(`${i} current not null`);
      counts[kind] = (counts[kind] ?? 0) + 1;
    } catch (e) { fails.push(`${i} ${kind}: ${(e as Error).message}`); }
    finally { runner.dispose(); }
    if ((i + 1) % 25 === 0) samples.push({ run: i + 1, ...mem() });
  }
  await sleep(1500);
  const after = pyPids();
  const orphans = [...after].filter((p) => !before.has(p));
  cleanupTmp();
  console.log(JSON.stringify({ runs: RUNS, counts, failures: fails.slice(0, 15), failureCount: fails.length, stopMs: { max: Math.max(...stopMs), avg: Math.round(stopMs.reduce((a, b) => a + b, 0) / stopMs.length) },
    memory: samples, orphanPythonPids: orphans, pythonPidsBefore: before.size, pythonPidsAfter: after.size }, null, 1));
  process.exit(fails.length || orphans.length ? 1 : 0);
}
main().catch((e) => { console.error('RUNNER SOAK CRASH', e); process.exit(2); });
