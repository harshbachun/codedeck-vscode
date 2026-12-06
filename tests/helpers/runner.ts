import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PythonRunner, RunRequest } from '../../extension/src/runner/pythonRunner';

export interface Interp { command: string; args: string[] }

function detect(): Interp {
  const candidates: Interp[] = process.platform === 'win32'
    ? [{ command: 'py', args: ['-3'] }, { command: 'python', args: [] }]
    : [{ command: 'python3', args: [] }, { command: 'python', args: [] }];
  for (const c of candidates) {
    const r = spawnSync(c.command, [...c.args, '--version'], { encoding: 'utf8' });
    if (r.status === 0) return c;
  }
  throw new Error('no Python interpreter found for runner tests');
}
export const INTERP = detect();

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

let dir: string | null = null;
export function tmpDir(): string {
  if (!dir) dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-run-'));
  return dir;
}
export function cleanupTmp() { if (dir) { fs.rmSync(dir, { recursive: true, force: true }); dir = null; } }

let n = 0;
export function script(code: string, name?: string): string {
  const file = path.join(tmpDir(), name ?? `s${n++}.py`);
  fs.writeFileSync(file, code.replace(/^\n/, ''), 'utf8');
  return file;
}

export interface Rec {
  started: any[]; output: { runId: string; stream: string; data: string }[]; exited: any[]; order: string[];
  text(stream: string): string;
}

export function record(r: PythonRunner): Rec {
  const rec: Rec = {
    started: [], output: [], exited: [], order: [],
    text: (s) => rec.output.filter((o) => o.stream === s).map((o) => o.data).join(''),
  };
  r.on('started', (i) => { rec.started.push(i); rec.order.push('started'); });
  r.on('output', (o) => { rec.output.push(o); rec.order.push('output'); });
  r.on('exited', (e) => { rec.exited.push(e); rec.order.push('exited'); });
  return rec;
}

export async function waitUntil(pred: () => boolean, timeout = 8000, what = 'condition'): Promise<void> {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > timeout) throw new Error(`timeout waiting for ${what}`);
    await sleep(15);
  }
}

export function req(file: string, extra: Partial<RunRequest> = {}): RunRequest {
  return { command: INTERP.command, args: INTERP.args, file, cwd: path.dirname(file), ...extra };
}

export function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch { return false; }
}
