// Bundles the perf harness with esbuild (already installed) and runs it. usage: node tests/perf/run.mjs
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-perf-'));
const outfile = path.join(out, 'perf.cjs');
try {
  await build({ entryPoints: [path.join(here, 'perfServer.ts')], bundle: true, platform: 'node', format: 'cjs', outfile,
    external: ['ws', 'vscode'], logLevel: 'error', nodePaths: [path.join(root, 'node_modules')] });
  const r = spawnSync(process.execPath, [outfile], { stdio: 'inherit', cwd: root, env: { ...process.env, NODE_PATH: path.join(root, 'node_modules') } });
  process.exitCode = r.status ?? 1;
} finally { fs.rmSync(out, { recursive: true, force: true }); }
