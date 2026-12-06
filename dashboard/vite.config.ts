import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { DEFAULT_THEME_ID, designAttributes, designToCss, effectiveDesign, newDesign } from '../shared/src/design';

const root = path.dirname(fileURLToPath(import.meta.url));

// The tablet's built-in look: the iPadOS theme, compiled to CSS at build time from the same validated
// design layer the Design Studio uses. Only the finished CSS string and the <html> attributes reach the
// bundle (no design library, nothing read at run time). Saved studio designs never reach the tablet.
const VIRTUAL_ID = 'virtual:tc-default-design';
function defaultDesign(): Plugin {
  return {
    name: 'tc-default-design',
    resolveId: (id) => (id === VIRTUAL_ID ? `\0${VIRTUAL_ID}` : null),
    load(id) {
      if (id !== `\0${VIRTUAL_ID}`) return null;
      const d = newDesign('tablet-default', 'Tablet default', DEFAULT_THEME_ID, 0);
      return `export const css = ${JSON.stringify(designToCss(d))};\nexport const attrs = ${JSON.stringify(designAttributes(effectiveDesign(d)))};\n`;
    },
  };
}

export default defineConfig({
  root,
  base: './',
  plugins: [react(), defaultDesign()],
  build: {
    outDir: path.resolve(root, '../extension/media/dashboard'),
    emptyOutDir: true,
    sourcemap: false,
  },
});
