// Bundles a simulator script with esbuild and runs it.
//   node tests/sim/run.mjs          -> the PC simulator (npm run sim)
//   node tests/sim/run.mjs soak [N] -> drives a fresh simulator N rounds over its WebSocket (npm run sim:soak)
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const entry = process.argv[2] === 'soak' ? 'simSoak.ts' : 'simServer.ts';
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-sim-'));
const outfile = path.join(out, 'sim.cjs');
try {
  await build({ entryPoints: [path.join(here, entry)], bundle: true, platform: 'node', format: 'cjs', outfile,
    external: ['ws'], logLevel: 'error', nodePaths: [path.join(root, 'node_modules')],
    // There is no VS Code here: extension modules may import it, but the simulator only calls their pure
    // functions (for example the theme's scope matching). An empty module stands in for it.
    plugins: [{ name: 'no-vscode', setup(b) {
      b.onResolve({ filter: /^vscode$/ }, () => ({ path: 'vscode', namespace: 'no-vscode' }));
      b.onLoad({ filter: /.*/, namespace: 'no-vscode' }, () => ({ contents: 'module.exports = {};', loader: 'js' }));
    } }] });
  const r = spawnSync(process.execPath, [outfile, ...process.argv.slice(3)], { stdio: 'inherit', cwd: root, env: { ...process.env, NODE_PATH: path.join(root, 'node_modules') } });
  process.exitCode = r.status ?? 1;
} finally { fs.rmSync(out, { recursive: true, force: true }); }
