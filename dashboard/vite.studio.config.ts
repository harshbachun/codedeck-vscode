import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// The Design Studio bundle (dev-only, served by the simulator at /__studio/). See docs/DESIGN_STUDIO.md.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'studio');

export default defineConfig({
  root,
  base: './',
  plugins: [react()],
  build: {
    outDir: path.resolve(root, '../../dist/studio'),
    emptyOutDir: true,
    sourcemap: false,
    // Two pages: the studio, and the tablet preview (the app at the Galaxy Tab A9+ app-area size).
    rollupOptions: { input: { index: path.resolve(root, 'index.html'), tablet: path.resolve(root, 'tablet.html') } },
  },
});
