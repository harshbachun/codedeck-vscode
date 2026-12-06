// Finds the font files of VS Code's editor.fontFamily on this computer, so the server can hand the same
// font to the tablet (Android has no copy of fonts like JetBrains Mono or Cascadia Code).
// Only files picked here are ever served, by index and exact file name.
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface FontFile { family: string; file: string; weight: string; style: 'normal' | 'italic' }

const FONT_EXT = new Set(['.ttf', '.otf', '.woff', '.woff2']);
const GENERIC = new Set(['monospace', 'serif', 'sans-serif', 'cursive', 'fantasy', 'system-ui', 'ui-monospace']);
const MAX_FILES = 8;

/** "'Cascadia Code', Consolas, monospace" -> ['Cascadia Code', 'Consolas', 'monospace'] */
export function splitFamilies(list: string): string[] {
  return list.split(',').map((f) => f.trim().replace(/^['"]|['"]$/g, '').trim()).filter(Boolean);
}

const WEIGHTS: Array<[string, string]> = [
  ['extralight', '200'], ['ultralight', '200'], ['semibold', '600'], ['demibold', '600'], ['extrabold', '800'],
  ['ultrabold', '800'], ['thin', '100'], ['light', '300'], ['regular', '400'], ['medium', '500'], ['bold', '700'],
  ['black', '900'], ['heavy', '900'],
];
const OTHER = ['variablefont', 'variable', 'oblique', 'italic', 'wght', 'ital'];

/** Weight and style from what follows the family in a file name, or null if it names something else (e.g. "PL"). */
function describe(rest: string): { weight: string; style: 'normal' | 'italic' } | null {
  let r = rest.toLowerCase().replace(/[-_\s]/g, '');
  let weight = '';
  let style: 'normal' | 'italic' = 'normal';
  while (r.length > 0) {
    const w = WEIGHTS.find(([k]) => r.startsWith(k));
    if (w) { if (!weight) weight = w[1]; r = r.slice(w[0].length); continue; }
    const o = OTHER.find((k) => r.startsWith(k));
    if (o) { if (o === 'italic' || o === 'oblique' || o === 'ital') style = 'italic'; r = r.slice(o.length); continue; }
    return null;
  }
  // No weight in the name: a variable font (or a single-weight file, which the browser handles either way).
  return { weight: weight || '100 900', style };
}

/** The files (from `files`) that belong to `family`, in the given order. */
export function matchFontFiles(family: string, files: readonly string[]): FontFile[] {
  const want = family.toLowerCase().replace(/\s+/g, '');
  if (!want) return [];
  const out: FontFile[] = [];
  for (const file of files) {
    const ext = path.extname(file).toLowerCase();
    if (!FONT_EXT.has(ext)) continue;
    const base = path.basename(file, path.extname(file));
    const compact = base.toLowerCase().replace(/\s+/g, '');
    if (!compact.startsWith(want)) continue;
    const d = describe(base.replace(/\s+/g, '').slice(want.length));
    if (d) out.push({ family, file, ...d });
  }
  return out;
}

let listing: { at: number; files: string[] } | null = null;

/** Font files installed for this user and for the whole computer (re-read at most every 10 s). */
function installedFonts(): string[] {
  if (listing && Date.now() - listing.at < 10_000) return listing.files;
  const dirs = [
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts') : '',
    process.env.WINDIR ? path.join(process.env.WINDIR, 'Fonts') : '',
    process.platform === 'darwin' && process.env.HOME ? path.join(process.env.HOME, 'Library', 'Fonts') : '',
    process.platform === 'linux' && process.env.HOME ? path.join(process.env.HOME, '.local', 'share', 'fonts') : '',
  ].filter(Boolean);
  const files: string[] = [];
  for (const d of dirs) {
    try { for (const n of fs.readdirSync(d)) files.push(path.join(d, n)); } catch { /* missing folder */ }
  }
  listing = { at: Date.now(), files };
  return files;
}

/** Files of the first family in editor.fontFamily that is installed here (as VS Code would pick). */
export function editorFontFiles(fontFamily: string | undefined): FontFile[] {
  if (!fontFamily) return [];
  const all = installedFonts();
  for (const fam of splitFamilies(fontFamily)) {
    if (GENERIC.has(fam.toLowerCase())) return [];
    const found = matchFontFiles(fam, all);
    if (found.length > 0) return found.slice(0, MAX_FILES);
  }
  return [];
}

let served: FontFile[] = [];

export function setServedFonts(files: FontFile[]): void { served = files.slice(0, MAX_FILES); }

/** URL the dashboard loads a font from. */
export function fontUrl(index: number, f: FontFile): string {
  return `/fonts/${index}/${encodeURIComponent(path.basename(f.file))}`;
}

/** The served font at `index`, only if `name` is exactly its file name. */
export function servedFont(index: number, name: string): FontFile | undefined {
  const f = served[index];
  return f && path.basename(f.file) === name ? f : undefined;
}
