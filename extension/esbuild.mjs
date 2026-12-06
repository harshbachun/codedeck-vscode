// Bundles src/extension.ts -> dist/extension.js. Run from the project root: npm run build:extension
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));

await build({
  entryPoints: [path.join(here, 'src', 'extension.ts')],
  outfile: path.join(here, 'dist', 'extension.js'),
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  external: ['vscode', 'bufferutil', 'utf-8-validate'],
  sourcemap: true,
  logLevel: 'info',
});

// The TextMate regex engine (Oniguruma) is WebAssembly; the painter loads it from next to extension.js.
const require = createRequire(import.meta.url);
mkdirSync(path.join(here, 'dist'), { recursive: true });
copyFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'), path.join(here, 'dist', 'onig.wasm'));
