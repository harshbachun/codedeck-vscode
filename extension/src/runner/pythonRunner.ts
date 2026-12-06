// Runs one Python file at a time. No `vscode` import. Never uses a shell.

import { ChildProcess, execFile, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';
import * as path from 'node:path';
import { LIMITS, RunEndState, RunInfo, RunStream } from '../../../shared/src';

export interface RunRequest { command: string; args: string[]; file: string; cwd: string; env?: NodeJS.ProcessEnv }
export interface RunOutput { runId: string; stream: RunStream; data: string }
export interface RunExit { runId: string; state: RunEndState; exitCode: number | null; durationMs: number }

interface Active {
  info: RunInfo;
  child: ChildProcess;
  stopRequested: boolean;
  finished: boolean;
  bytes: number;
  truncated: boolean;
  decoders: { stdout: StringDecoder; stderr: StringDecoder };
  waiters: Array<() => void>;
}

function codeError(code: string, message: string): Error & { code: string } {
  const e = new Error(message) as Error & { code: string };
  e.code = code;
  return e;
}

export class PythonRunner extends EventEmitter {
  private active: Active | null = null;
  private readonly maxBytes: number;

  constructor(opts: { maxOutputBytes?: number } = {}) {
    super();
    this.maxBytes = opts.maxOutputBytes ?? LIMITS.maxRunOutputBytes;
  }

  get current(): RunInfo | null { return this.active?.info ?? null; }

  start(req: RunRequest): RunInfo {
    if (this.active) throw codeError('ALREADY_RUNNING', 'A program is already running.');
    const info: RunInfo = {
      runId: randomUUID(),
      file: path.basename(req.file),
      interpreter: [req.command, ...req.args].join(' '),
      startedAt: Date.now(),
    };
    // No ANSI colour codes: Python 3.13+ may colour tracebacks, and the tablet shows plain text.
    const env = { ...(req.env ?? process.env), PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', PYTHON_COLORS: '0', NO_COLOR: '1' };
    let child: ChildProcess;
    try {
      child = spawn(req.command, [...req.args, '-u', req.file], {
        shell: false, windowsHide: true, cwd: req.cwd, env, stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (e) {
      // Synchronous spawn failure (e.g. invalid arguments): report like an async failure.
      const a = this.makeActive(info, null);
      this.emit('started', info);
      queueMicrotask(() => this.failSpawn(a, e as Error));
      return info;
    }
    const a = this.makeActive(info, child);
    this.emit('started', info);

    child.stdout?.on('data', (b: Buffer) => this.onData(a, 'stdout', b));
    child.stderr?.on('data', (b: Buffer) => this.onData(a, 'stderr', b));
    child.stdin?.on('error', () => { /* process ended before stdin was written */ });
    child.on('error', (e) => this.failSpawn(a, e));
    child.on('close', (code) => this.finish(a, code));
    return info;
  }

  write(runId: string, text: string): void {
    const a = this.active;
    if (!a || a.info.runId !== runId || a.finished || !a.child.stdin || a.child.stdin.destroyed) {
      throw codeError('NOT_RUNNING', 'No program is running.');
    }
    const line = text + '\n';
    a.child.stdin.write(line, 'utf8');
    this.emitOutput(a.info.runId, 'stdin', line);
  }

  stop(runId: string): Promise<void> {
    const a = this.active;
    if (!a || a.info.runId !== runId || a.finished) {
      return Promise.reject(codeError('NOT_RUNNING', 'No program is running.'));
    }
    a.stopRequested = true;
    return new Promise<void>((resolve) => {
      a.waiters.push(resolve);
      this.kill(a);
      // Safety net: never hang if the OS does not report the exit.
      setTimeout(() => { if (!a.finished) this.finish(a, null); }, 5000).unref();
    });
  }

  dispose(): void {
    const a = this.active;
    if (a && !a.finished) {
      a.stopRequested = true;
      this.kill(a);
    }
    this.removeAllListeners();
  }

  // ------------------------------------------------------------------ internals

  private makeActive(info: RunInfo, child: ChildProcess | null): Active {
    const a: Active = {
      info, child: child as ChildProcess, stopRequested: false, finished: false, bytes: 0, truncated: false,
      decoders: { stdout: new StringDecoder('utf8'), stderr: new StringDecoder('utf8') }, waiters: [],
    };
    this.active = a;
    return a;
  }

  private kill(a: Active): void {
    const pid = a.child?.pid;
    if (!pid) return;
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => { /* exit event follows */ });
    } else {
      try { a.child.kill('SIGKILL'); } catch { /* already gone */ }
    }
  }

  private emitOutput(runId: string, stream: RunStream, data: string): void {
    if (data.length === 0) return;
    const out: RunOutput = { runId, stream, data };
    this.emit('output', out);
  }

  private onData(a: Active, stream: 'stdout' | 'stderr', chunk: Buffer): void {
    if (a.truncated || a.finished) return;
    let buf = chunk;
    const remaining = this.maxBytes - a.bytes;
    let overflow = false;
    if (buf.length > remaining) { buf = buf.subarray(0, Math.max(0, remaining)); overflow = true; }
    a.bytes += buf.length;
    this.emitOutput(a.info.runId, stream, a.decoders[stream].write(buf));
    if (overflow) {
      a.truncated = true;
      this.emitOutput(a.info.runId, 'stderr', '\n[output truncated]\n');
    }
  }

  private failSpawn(a: Active, e: Error & { code?: string }): void {
    if (a.finished) return;
    this.emitOutput(a.info.runId, 'stderr', `Could not start Python: ${e.message}\n`);
    this.finish(a, null);
  }

  private finish(a: Active, code: number | null): void {
    if (a.finished) return;
    a.finished = true;
    if (!a.truncated) {
      this.emitOutput(a.info.runId, 'stdout', a.decoders.stdout.end());
      this.emitOutput(a.info.runId, 'stderr', a.decoders.stderr.end());
    }
    if (this.active === a) this.active = null;
    const exit: RunExit = {
      runId: a.info.runId,
      state: a.stopRequested ? 'stopped' : code === 0 ? 'completed' : 'failed',
      exitCode: code,
      durationMs: Date.now() - a.info.startedAt,
    };
    this.emit('exited', exit);
    for (const w of a.waiters.splice(0)) w();
  }
}
