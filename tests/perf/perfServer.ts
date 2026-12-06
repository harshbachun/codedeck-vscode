/*
 * Performance harness: serves the real built dashboard with a synthetic 1,500-line Python file.
 *   node tests/perf/run.mjs            (PERF_PORT, default 47700; PERF_BATCH=0 disables output batching;
 *                                       PERF_STATIC=<dir> serves another dashboard build, e.g. an older one)
 * Prints a URL with a one-time #pair= code. In the dashboard:
 *   Run         -> a print-loop burst: PERF_LINES (default 5000) one-line chunks, then exit
 *   tap a line  -> simulated typing in VS Code: 120 single-character doc.changes, one every 25 ms
 * Not part of `npm test`. Nothing here touches VS Code or the real device store.
 */
import path from 'node:path';
import { createCompanionServer, InMemoryDeviceStore, type Connection, type HandlerResult } from '../../extension/src/server/companionServer';
import { createOutputBatcher } from '../../extension/src/runner/outputBatcher';
import type { EditorInfo, RunOutput } from '../../shared/src';

const PORT = Number(process.env.PERF_PORT ?? 47700);
const LINES = Number(process.env.PERF_LINES ?? 5000);
const BATCH = process.env.PERF_BATCH !== '0';

function sampleFile(): string {
  const out: string[] = [];
  for (let f = 0; out.length < 1500; f++) {
    out.push(`def calculate_total_${f}(marks, bonus=0):`);
    out.push(`    """Adds up marks for student group ${f}."""`);
    out.push('    total = 0');
    out.push('    for mark in marks:');
    out.push('        if mark > 40 and mark <= 100:');
    out.push(`            total = total + mark  # counts ${f}`);
    out.push('        elif mark == 0:');
    out.push('            print("Missing mark", f"group {mark}")');
    out.push('    return total + bonus * 2.5');
    out.push('');
  }
  return out.join('\n');
}

let text = sampleFile();
let version = 1;
const uri = 'file:///c%3A/perf/big_file.py';
const editor = (): EditorInfo => ({
  uri, fileName: 'big_file.py', relativePath: 'big_file.py', languageId: 'python', version, isDirty: version > 1,
  isUntitled: false, text, truncated: false, cursor: { line: 10, character: 0 }, indent: { insertSpaces: true, tabSize: 4 },
});

let sent = 0;
const conns = new Set<Connection>();
const broadcast = (m: Parameters<Connection['send']>[0]) => { sent++; for (const c of conns) c.send(m); };
const batcher = createOutputBatcher((o) => broadcast({ type: 'run.output', ...o }));
const emitOutput = (o: RunOutput) => (BATCH ? batcher.push(o) : broadcast({ type: 'run.output', ...o }));

let runN = 0;
function runBurst(): void {
  const runId = `perf-${++runN}`;
  const startedAt = Date.now();
  sent = 0;
  broadcast({ type: 'run.started', run: { runId, file: 'big_file.py', interpreter: 'python', startedAt } });
  let i = 0;
  const step = () => {
    // ~50 lines per macrotask, like a fast unbuffered print loop read through a pipe.
    for (let k = 0; k < 50 && i < LINES; k++, i++) emitOutput({ runId, stream: 'stdout', data: `line ${i}: total = ${i * 7}\n` });
    if (i < LINES) { setImmediate(step); return; }
    batcher.flush();
    broadcast({ type: 'run.exited', runId, state: 'completed', exitCode: 0, durationMs: Date.now() - startedAt });
    console.log(`run ${runId}: ${LINES} chunks -> ${sent} messages (batching ${BATCH ? 'on' : 'off'})`);
  };
  setImmediate(step);
}

function typeBurst(line: number): void {
  let n = 0;
  const t = setInterval(() => {
    const lines = text.split('\n');
    const ch = lines[line].length;
    lines[line] += 'x';
    text = lines.join('\n');
    version++;
    broadcast({ type: 'doc.changes', uri, version, isDirty: true, changes: [{ startLine: line, startCharacter: ch, endLine: line, endCharacter: ch, text: 'x' }] });
    broadcast({ type: 'cursor', uri, line, character: ch + 1 });
    if (++n >= 120) clearInterval(t);
  }, 25);
}

async function main() {
  const server = createCompanionServer({
    port: PORT, hosts: ['127.0.0.1'], staticDir: path.resolve(process.env.PERF_STATIC ?? 'extension/media/dashboard'), devices: new InMemoryDeviceStore(),
    log: () => { /* quiet */ }, onIdle: () => { /* never stop */ },
    handler: {
      onConnected(conn) { conns.add(conn); conn.send({ type: 'context', context: { workspace: 'perf', editor: editor(), run: null } }); },
      onDisconnected(conn) { conns.delete(conn); },
      async handle(msg): Promise<HandlerResult> {
        if (msg.type === 'context.request') {
          for (const c of conns) c.send({ type: 'context', context: { workspace: 'perf', editor: editor(), run: null } });
          return { ok: true };
        }
        if (msg.type === 'run.start') { setImmediate(runBurst); return { ok: true, data: { runId: `perf-${runN + 1}` } as never }; }
        if (msg.type === 'cursor.set') { setTimeout(() => typeBurst(msg.line), 50); return { ok: true, data: { version } as never }; }
        return { ok: true, data: { version } as never };
      },
    },
  });
  await server.start();
  const { code } = server.createPairingCode();
  console.log(`perf server: http://127.0.0.1:${server.port}/#pair=${code}`);
  // Codes last 2 minutes; print a fresh one regularly so a device can be paired by hand.
  setInterval(() => { console.log(`pairing code: ${server.createPairingCode().code}`); }, 100_000);
  console.log(`batching ${BATCH ? 'on' : 'off'}, ${LINES} output chunks per run`);
}
void main();
