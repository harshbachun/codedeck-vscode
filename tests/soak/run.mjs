// Bundles a soak entry with esbuild (already installed) and runs it with --expose-gc.
// usage: node tests/soak/run.mjs [server|runner]   (SOAK_MINUTES / SOAK_RUNS env)
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const which = process.argv[2] ?? 'server';
const entry = path.join(here, which === 'runner' ? 'runnerSoak.ts' : 'soak.ts');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-soak-'));
const outfile = path.join(out, `${which}.cjs`);
try {
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', outfile, external: ['ws', 'vscode'], logLevel: 'error',
    nodePaths: [path.join(here, '..', '..', 'node_modules')] });
  const r = spawnSync(process.execPath, ['--expose-gc', outfile], { stdio: 'inherit', cwd: path.join(here, '..', '..'), env: { ...process.env, NODE_PATH: path.join(here, '..', '..', 'node_modules') } });
  process.exitCode = r.status ?? 1;
} finally { fs.rmSync(out, { recursive: true, force: true }); }
