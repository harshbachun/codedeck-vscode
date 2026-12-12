/*
 * PC simulator of the whole Tablet Companion, for trying every change locally before it goes near the tablet.
 *   npm run sim              (SIM_PORT, default 47710; SIM_FILE, default sample-workspace/lab_week5.py)
 * Runs the real companion server and the real built dashboard, with a simulated VS Code editor:
 *  - the file is loaded into memory; edits change only that copy (the file on disk is never written);
 *  - colours come from VS Code's own Python grammar + the Dark 2026 theme + bracket-pair colours
 *    (same paintCore as the extension), plus semantic colours: names are classified the way Pylance does
 *    (tests/sim/semantic.ts) and coloured with VS Code's rules and the installed Pylance's scope map;
 *  - the editor font is VS Code's (editor.fontFamily from settings.json), served like the extension does;
 *  - structures, statements, undo/redo, indent/outdent, delete line and cursor taps all work;
 *  - Run executes the in-memory text with the real PythonRunner (python on PATH) from a temp folder.
 * Prints a URL with a one-time #pair= code (plus the design studio URL with the same code), and a fresh code every 100 s.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as tm from 'vscode-textmate';
import * as onig from 'vscode-oniguruma';
import { createCompanionServer, type Connection, type HandlerResult } from '../../extension/src/server/companionServer';
import { InMemoryDeviceStore } from '../../extension/src/server/deviceStore';
import { startPreviewRedirect, TABLET_PREVIEW_PATH } from './previewRedirect';
import { createOutputBatcher } from '../../extension/src/runner/outputBatcher';
import { PythonRunner } from '../../extension/src/runner/pythonRunner';
import {
  composeLine, CORE_SEMANTIC_SCOPES, diffLines, Palette, parseSelector, resolveSemantic, styleFromThemeValue,
  type BracketStack, type SemRule, type SemStyle, type SemTok,
} from '../../extension/src/editor/paintCore';
import { loadThemeFile, resolveScope } from '../../extension/src/editor/theme';
import { classifyPython } from './semantic';
import { editorFontFiles, fontUrl, setServedFonts } from '../../extension/src/editor/fonts';
import {
  applyTextChanges, buildTemplate, indentUnit, normaliseInsertLineText, planInsertion, renderPreview, validateGenerator,
  type CodeTheme, type EditorInfo, type ErrorCode, type OpenFile, type PaintLine, type ServerMessage, type TextChange,
} from '../../shared/src';
import { createStudioRoutes, defaultDesignFile, type FixtureName } from './studioRoutes';

const ROOT = process.cwd();
const PORT = Number(process.env.SIM_PORT ?? 47710);
const FILE = path.resolve(ROOT, process.env.SIM_FILE ?? 'sample-workspace/lab_week5.py');
const DESIGN_FILE = path.resolve(ROOT, process.env.SIM_DESIGN_FILE ?? path.relative(ROOT, defaultDesignFile(ROOT)));
const FIXTURES = path.join(ROOT, 'tests', 'sim', 'fixtures');
const STYLE = { insertSpaces: true, tabSize: 4 };
const UNIT = indentUnit(STYLE);

// ------------------------------------------------------------------ VS Code install, settings, theme

function vscodeExtensionsDir(): string {
  const base = path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code');
  for (const d of fs.existsSync(base) ? fs.readdirSync(base) : []) {
    const p = path.join(base, d, 'resources', 'app', 'extensions');
    if (fs.existsSync(p)) return p;
  }
  throw new Error('VS Code is not installed in the usual place; the simulator needs its Python grammar and themes.');
}
const EXT = vscodeExtensionsDir();

function jsonc(file: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1')) as Record<string, unknown>;
}

function userSettings(): Record<string, unknown> {
  try { return jsonc(path.join(process.env.APPDATA ?? '', 'Code', 'User', 'settings.json')); } catch { return {}; }
}

interface Rule { scope: string[]; settings: { foreground?: string; fontStyle?: string } }
function loadTheme(file: string): { colors: Record<string, string>; rules: Rule[] } {
  const j = jsonc(file);
  const base = typeof j.include === 'string' ? loadTheme(path.join(path.dirname(file), j.include)) : { colors: {}, rules: [] };
  const own = ((j.tokenColors ?? []) as Array<{ scope?: string | string[]; settings: Rule['settings'] }>).filter((r) => r.scope)
    .map((r) => ({ scope: Array.isArray(r.scope) ? r.scope : String(r.scope).split(',').map((x) => x.trim()), settings: r.settings }));
  return { colors: { ...base.colors, ...((j.colors as Record<string, string>) ?? {}) }, rules: [...base.rules, ...own] };
}

const settings = userSettings();
const themeName = typeof settings['workbench.colorTheme'] === 'string' ? settings['workbench.colorTheme'] as string : 'Dark 2026';
const themeFile = themeName === 'Dark 2026' || !settings['workbench.colorTheme']
  ? path.join(EXT, 'theme-defaults', 'themes', '2026-dark.json')
  : path.join(EXT, 'theme-defaults', 'themes', '2026-dark.json'); // the simulator only ships the default theme
const theme = loadTheme(themeFile);
const fg = theme.colors['editor.foreground'] ?? '#BBBEBF';
const bg = theme.colors['editor.background'] ?? '#121314';

const fontFamily = typeof settings['editor.fontFamily'] === 'string' ? settings['editor.fontFamily'] as string : undefined;
const fontSize = typeof settings['editor.fontSize'] === 'number' ? settings['editor.fontSize'] as number : 14;
const fontFiles = editorFontFiles(fontFamily);
setServedFonts(fontFiles);

const codeTheme: CodeTheme = {
  name: `${themeName} (simulated)`, dark: true, background: bg, foreground: fg,
  lineNumber: theme.colors['editorLineNumber.foreground'], activeLineNumber: theme.colors['editorLineNumber.activeForeground'],
  lineHighlight: theme.colors['editor.lineHighlightBackground'], selection: theme.colors['editor.selectionBackground'],
  cursor: theme.colors['editorCursor.foreground'], indentGuide: theme.colors['editorIndentGuide.background1'],
  fontFamily, fontSize, lineHeight: 0,
  fontFaces: fontFiles.map((f, i) => ({ family: f.family, url: fontUrl(i, f), weight: f.weight, style: f.style })),
  fontLigatures: settings['editor.fontLigatures'] === true,
  tokens: {},
};

// ------------------------------------------------------------------ painting (same core as the extension)

const palette = new Palette();
const defaultFg = palette.idx(fg);
const brackets = ['#FFD700', '#DA70D6', '#179FFF'].map((c) => palette.idx(c));
const unexpected = palette.idx('#FF1212CC');
let grammar: tm.IGrammar;
let registry: tm.Registry;

async function loadGrammar(): Promise<void> {
  const wasm = fs.readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'));
  await onig.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer);
  const grammars: Record<string, string> = {
    'source.python': path.join(EXT, 'python', 'syntaxes', 'MagicPython.tmLanguage.json'),
    'source.regexp.python': path.join(EXT, 'python', 'syntaxes', 'MagicRegExp.tmLanguage.json'),
  };
  registry = new tm.Registry({
    onigLib: Promise.resolve({ createOnigScanner: (s: string[]) => new onig.OnigScanner(s), createOnigString: (s: string) => new onig.OnigString(s) }),
    loadGrammar: async (scope: string) => (grammars[scope] ? tm.parseRawGrammar(fs.readFileSync(grammars[scope], 'utf8'), grammars[scope]) : null),
    theme: { name: themeName, settings: [{ settings: { foreground: fg, background: bg } }, ...theme.rules] },
  });
  grammar = (await registry.loadGrammar('source.python'))!;
}

// ------------------------------------------------------------------ semantic colours (as VS Code + Pylance)

/** Pylance's contributed token types (super types) and scope map, from the installed extension if any. */
function pylanceContributions(): { supers: Map<string, string>; scopes: Array<{ selector: string; lang?: string; scopes: string[] }> } {
  const supers = new Map<string, string>(); const scopes: Array<{ selector: string; lang?: string; scopes: string[] }> = [];
  try {
    const dir = path.join(os.homedir(), '.vscode', 'extensions');
    const pick = fs.readdirSync(dir).filter((d) => d.startsWith('ms-python.vscode-pylance-')).sort().pop();
    if (!pick) return { supers, scopes };
    const c = (JSON.parse(fs.readFileSync(path.join(dir, pick, 'package.json'), 'utf8')) as { contributes?: Record<string, unknown> }).contributes ?? {};
    for (const t of (c.semanticTokenTypes ?? []) as Array<{ id?: string; superType?: string }>) if (t.id && t.superType) supers.set(t.id, t.superType);
    for (const e of (c.semanticTokenScopes ?? []) as Array<{ language?: string; scopes?: Record<string, string[]> }>) {
      for (const [selector, list] of Object.entries(e.scopes ?? {})) if (Array.isArray(list)) scopes.push({ selector, lang: e.language, scopes: list.map(String) });
    }
  } catch { /* no Pylance: core scopes only */ }
  return { supers, scopes };
}

const semTheme = loadThemeFile(themeFile);
const semCfg = settings['editor.semanticHighlighting.enabled'];
const semanticOn = semCfg === true || (semCfg !== false && semTheme.semanticHighlighting === true);
const pylance = pylanceContributions();
const semRules: SemRule[] = [];
if (semanticOn) {
  // Same order as the extension's painter: core scopes, extension scopes, theme colours, user rules.
  const add = (selector: string, style: SemStyle | null, lang?: string) => {
    if (!style) return;
    const p = parseSelector(selector);
    semRules.push({ type: p.type, mods: p.mods, lang: lang ?? p.lang, style });
  };
  const probe = (scopes: string[]): SemStyle | null => {
    for (const sc of scopes) {
      const r = resolveScope(semTheme.rules, sc.trim().split(/\s+/).pop() ?? '');
      if (r) return { fg: r.color, font: r.bold === undefined && r.italic === undefined ? undefined : (r.italic ? 1 : 0) | (r.bold ? 2 : 0) };
    }
    return null;
  };
  for (const [sel, scopes] of Object.entries(CORE_SEMANTIC_SCOPES)) add(sel, probe(scopes));
  for (const c of pylance.scopes) add(c.selector, probe(c.scopes), c.lang);
  for (const [sel, v] of Object.entries(semTheme.semantic)) add(sel, styleFromThemeValue(v));
  const custom = settings['editor.semanticTokenColorCustomizations'] as Record<string, unknown> | undefined;
  for (const [sel, v] of Object.entries((custom?.rules as Record<string, unknown>) ?? {})) add(sel, styleFromThemeValue(v));
}
const hierarchy = (type: string): string[] => {
  const out = [type]; let t = pylance.supers.get(type);
  while (t && out.length < 8 && !out.includes(t)) { out.push(t); t = pylance.supers.get(t); }
  return out;
};
const semStyles: Array<{ fg?: number; font?: number }> = [];
const semStyleKeys = new Map<string, number>();
function semStyleIndex(type: string, mods: string[]): number {
  const key = `${type}.${mods.join('.')}`;
  let i = semStyleKeys.get(key);
  if (i === undefined) {
    const s = resolveSemantic(semRules, hierarchy(type), mods, 'python');
    i = s ? semStyles.push({ fg: s.fg ? palette.idx(s.fg) : undefined, font: s.font }) - 1 : -1;
    semStyleKeys.set(key, i);
  }
  return i;
}

function paintAll(lines: readonly string[]): PaintLine[] {
  let state = tm.INITIAL;
  const stack: BracketStack = [];
  const colorMap = registry.getColorMap();
  const semByLine = new Map<number, SemTok[]>();
  if (semanticOn) {
    for (const t of classifyPython(lines)) {
      const style = semStyleIndex(t.type, t.mods);
      if (style < 0) continue;
      const list = semByLine.get(t.line) ?? [];
      list.push({ line: t.line, char: t.char, len: t.len, style });
      semByLine.set(t.line, list);
    }
  }
  return lines.map((text, i) => {
    const r = grammar.tokenizeLine2(text, state, 500);
    state = r.ruleStack;
    return composeLine({
      text, tm: r.tokens, tmColor: (id) => (colorMap[id] ? palette.idx(colorMap[id]) : defaultFg), defaultFg,
      sem: semByLine.get(i) ?? [], semStyles, bracketColors: brackets, unexpected,
    }, stack);
  });
}

// ------------------------------------------------------------------ simulated editor

const fileUri = (f: string) => 'file:///' + f.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_m, d: string) => `${d.toLowerCase()}%3A`).split('/').map(encodeURIComponent).join('/').replace(/%253A/g, '%3A');
const readLines = (f: string) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').split('\n');
type Snap = { lines: string[]; cursor: { line: number; character: number } };

// The simulated VS Code has several files open in tabs (the switcher lists them): every .py file beside
// SIM_FILE, then the studio's fixture files. Each keeps its own text, version, cursor and undo history in
// memory; only the active one is shown and edited. Nothing is ever written to disk.
interface SimDoc { file: string; uri: string; lines: string[]; version: number; dirty: boolean; cursor: { line: number; character: number }; undo: Snap[]; redo: Snap[] }
const WORKSPACE = path.dirname(FILE);
const openOrder = [
  FILE,
  ...fs.readdirSync(WORKSPACE).filter((n) => n.endsWith('.py')).map((n) => path.join(WORKSPACE, n)).filter((f) => f !== FILE),
  ...(['long-file', 'worst-case', 'one-line', 'empty'] as const).map((n) => path.join(FIXTURES, `${n}.py`)),
];
const docs = new Map<string, SimDoc>();
const docFor = (file: string): SimDoc => {
  let d = docs.get(file);
  if (!d) { d = { file, uri: fileUri(file), lines: readLines(file), version: 1, dirty: false, cursor: { line: 0, character: 0 }, undo: [], redo: [] }; docs.set(file, d); }
  return d;
};
const relPath = (f: string) => (f.startsWith(WORKSPACE + path.sep) ? path.relative(WORKSPACE, f) : `fixtures/${path.basename(f)}`).replace(/\\/g, '/');

// The active document, as plain variables (the handlers below predate several files).
let currentFile = FILE;
let uri = fileUri(FILE);
let lines = readLines(FILE);
let version = 1;
let dirty = false;
let cursor = { line: 0, character: 0 };
let undo: Snap[] = [];
let redo: Snap[] = [];
docs.set(FILE, { file: FILE, uri, lines, version, dirty, cursor, undo, redo });

/** Makes `file` the active editor: the current one keeps its state, the new one's comes back. */
function activate(file: string): void {
  docs.set(currentFile, { file: currentFile, uri, lines, version, dirty, cursor, undo, redo });
  const d = docFor(file);
  ({ uri, lines, version, dirty, cursor, undo, redo } = d);
  currentFile = file;
  sent = null; // the next paint is a full one
}

const openFiles = (): OpenFile[] => openOrder.map((f) => {
  const d = f === currentFile ? { dirty } : docs.get(f) ?? { dirty: false };
  return { uri: fileUri(f), name: path.basename(f), relativePath: relPath(f), isDirty: d.dirty };
});

const editor = (): EditorInfo => ({
  uri, fileName: path.basename(currentFile), relativePath: relPath(currentFile), languageId: 'python', version, isDirty: dirty,
  isUntitled: false, text: lines.join('\n'), truncated: false, cursor, anchor: cursor, topLine: 0, indent: STYLE,
});

const conns = new Set<Connection>();
const broadcast = (m: ServerMessage) => { for (const c of conns) c.send(m); };
const context = (): ServerMessage => ({ type: 'context', context: { workspace: `${path.basename(WORKSPACE)} (simulated)`, editor: editor(), run: runner.current, theme: codeTheme, files: openFiles() } });

let sent: { seq: number; keys: string[]; lines: PaintLine[] } | null = null;
let seq = 0;
function paintMessage(full: boolean): ServerMessage {
  const painted = paintAll(lines);
  const keys = painted.map((l) => l.join(','));
  const prev = sent;
  const s = ++seq;
  sent = { seq: s, keys, lines: painted };
  if (full || !prev) return { type: 'paint', uri, version, seq: s, base: -1, palette: palette.colors, start: 0, removed: 0, lines: painted };
  const d = diffLines(prev.keys, keys);
  return { type: 'paint', uri, version, seq: s, base: prev.seq, palette: palette.colors, start: d.start, removed: d.removed, lines: painted.slice(d.start, d.start + d.added) };
}

/** Applies one edit to the in-memory file and tells every tablet, exactly like VS Code's change events. */
function edit(change: TextChange, newCursor: typeof cursor, record = true): void {
  if (record) { undo.push({ lines: lines.slice(), cursor }); redo.length = 0; }
  const wasDirty = dirty;
  lines = applyTextChanges(lines, [change]);
  version++;
  dirty = true;
  cursor = newCursor;
  broadcast({ type: 'doc.changes', uri, version, isDirty: true, changes: [change] });
  broadcast({ type: 'cursor', uri, line: cursor.line, character: cursor.character });
  if (!wasDirty) broadcast({ type: 'files', files: openFiles() }); // VS Code's tab shows the unsaved dot
  setTimeout(() => broadcast(paintMessage(false)), 10); // the extension paints a few ms after a change, too
}

function replaceAll(next: string[], newCursor: typeof cursor): void {
  const last = lines.length - 1;
  edit({ startLine: 0, startCharacter: 0, endLine: last, endCharacter: lines[last].length, text: next.join('\n') }, newCursor, false);
}

/** Studio fixture switch: makes that file active, reloaded from disk with no undo/redo, and tells every tablet. */
function switchFixture(name: FixtureName): string {
  const next = name === 'demo' ? FILE : path.join(FIXTURES, `${name}.py`);
  activate(next);
  lines = readLines(next);
  version++;
  dirty = false;
  cursor = { line: 0, character: 0 };
  undo = [];
  redo = [];
  broadcast(context());
  broadcast(paintMessage(true));
  return path.basename(next);
}

const err = (code: ErrorCode, message: string): HandlerResult => ({ ok: false, error: { code, message } });

function lockEdit(t: { uri: string; version: number; cursorLine: number }): HandlerResult | null {
  if (t.uri !== uri) return err('WRONG_DOCUMENT', 'The active file changed.');
  if (t.version !== version) return err('STALE_VERSION', 'The file changed. Refresh and try again.');
  if (t.cursorLine !== cursor.line) return err('CURSOR_MOVED', 'The cursor moved. Refresh and try again.');
  return null;
}

function insertText(text: string, landing: { line: number; character: number }): { line: number } {
  const plan = planInsertion(lines, cursor.line, STYLE);
  const at = plan.line;
  if (plan.mode === 'replaceLine') {
    edit({ startLine: at, startCharacter: 0, endLine: at, endCharacter: lines[at].length, text }, { line: at + landing.line, character: landing.character });
    return { line: at };
  }
  const end = lines[at].length;
  edit({ startLine: at, startCharacter: end, endLine: at, endCharacter: end, text: '\n' + text }, { line: at + 1 + landing.line, character: landing.character });
  return { line: at + 1 };
}

// ------------------------------------------------------------------ running

const runner = new PythonRunner();
const batcher = createOutputBatcher((o) => broadcast({ type: 'run.output', runId: o.runId, stream: o.stream, data: o.data }));
runner.on('started', (run) => { batcher.flush(); broadcast({ type: 'run.started', run }); });
runner.on('output', (o) => batcher.push(o));
runner.on('exited', (x) => { batcher.flush(); broadcast({ type: 'run.exited', runId: x.runId, state: x.state, exitCode: x.exitCode, durationMs: x.durationMs }); });
const runDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-sim-run-'));
const python = process.env.SIM_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');

// ------------------------------------------------------------------ server

async function main(): Promise<void> {
  await loadGrammar();
  const server = createCompanionServer({
    port: PORT, hosts: ['127.0.0.1'], staticDir: path.resolve(ROOT, 'extension/media/dashboard'), devices: new InMemoryDeviceStore(),
    log: (l) => { if (process.env.SIM_VERBOSE) console.log(l); }, onIdle: () => { /* never stop */ },
    devRoutes: createStudioRoutes({
      distDir: path.resolve(ROOT, 'dist/studio'), designFile: DESIGN_FILE, switchFixture,
      pairCode: () => server.createPairingCode().code, // called per request, after `server` exists
      log: (l) => { if (process.env.SIM_VERBOSE) console.log(`studio: ${l}`); },
    }),
    handler: {
      onConnected(conn) { conns.add(conn); conn.send(context()); conn.send(paintMessage(true)); },
      onDisconnected(conn) { conns.delete(conn); },
      async handle(msg): Promise<HandlerResult> {
        switch (msg.type) {
          case 'context.request': broadcast(context()); broadcast(paintMessage(true)); return { ok: true };
          case 'editor.open': {
            const file = openOrder.find((f) => fileUri(f) === msg.uri);
            if (!file) return err('NOT_OPEN', 'That file is no longer open in VS Code.');
            if (file !== currentFile) {
              activate(file);
              broadcast(context()); // VS Code's active-editor change sends a full context, then paints
              broadcast(paintMessage(true));
            }
            return { ok: true };
          }
          case 'cursor.set': {
            if (msg.target.uri !== uri) return err('WRONG_DOCUMENT', 'The active file changed.');
            if (msg.target.version !== version) return err('STALE_VERSION', 'The file changed. Refresh and try again.');
            if (msg.line < 0 || msg.line >= lines.length) return err('INVALID_PARAMS', 'Line is outside the file.');
            cursor = { line: msg.line, character: lines[msg.line].length };
            broadcast({ type: 'cursor', uri, line: cursor.line, character: cursor.character });
            return { ok: true, data: { version, line: msg.line } };
          }
          case 'edit.generate': {
            const v = validateGenerator(msg.params);
            if (!v.ok) return err('INVALID_PARAMS', v.errors[0]?.message ?? 'Invalid parameters.');
            const locked = lockEdit(msg.target);
            if (locked) return locked;
            const plan = planInsertion(lines, cursor.line, STYLE);
            const p = renderPreview(buildTemplate(msg.params), plan.baseIndent, UNIT);
            insertText(p.text, p.cursor);
            return { ok: true, data: { version } };
          }
          case 'edit.insertLine': {
            const text = normaliseInsertLineText(msg.text);
            if (text === '') return err('INVALID_PARAMS', 'Line is empty.');
            const locked = lockEdit(msg.target);
            if (locked) return locked;
            const plan = planInsertion(lines, cursor.line, STYLE);
            const full = plan.baseIndent + text;
            const r = insertText(full, { line: 0, character: full.length });
            return { ok: true, data: { version, line: r.line } };
          }
          case 'edit.command': {
            if (msg.target.uri !== uri) return err('WRONG_DOCUMENT', 'The active file changed.');
            const c = msg.command;
            if (c === 'save') { dirty = false; broadcast(context()); broadcast(paintMessage(true)); return { ok: true, data: { version } }; }
            if (c === 'undo' || c === 'redo') {
              const from = c === 'undo' ? undo : redo;
              const to = c === 'undo' ? redo : undo;
              const snap = from.pop();
              if (snap) { to.push({ lines: lines.slice(), cursor }); replaceAll(snap.lines, snap.cursor); }
              return { ok: true, data: { version } };
            }
            const ln = cursor.line;
            if (c === 'indent') edit({ startLine: ln, startCharacter: 0, endLine: ln, endCharacter: 0, text: UNIT }, { line: ln, character: cursor.character + UNIT.length });
            else if (c === 'outdent') {
              const n = Math.min(UNIT.length, lines[ln].length - lines[ln].trimStart().length);
              if (n > 0) edit({ startLine: ln, startCharacter: 0, endLine: ln, endCharacter: n, text: '' }, { line: ln, character: Math.max(0, cursor.character - n) });
            } else if (c === 'deleteLine') {
              if (msg.target.version !== version) return err('STALE_VERSION', 'The file changed. Refresh and try again.');
              if (lines.length === 1) edit({ startLine: 0, startCharacter: 0, endLine: 0, endCharacter: lines[0].length, text: '' }, { line: 0, character: 0 });
              else if (ln < lines.length - 1) edit({ startLine: ln, startCharacter: 0, endLine: ln + 1, endCharacter: 0, text: '' }, { line: ln, character: 0 });
              else edit({ startLine: ln - 1, startCharacter: lines[ln - 1].length, endLine: ln, endCharacter: lines[ln].length, text: '' }, { line: ln - 1, character: 0 });
            }
            return { ok: true, data: { version } };
          }
          case 'run.start': {
            if (msg.target.uri !== uri) return err('WRONG_DOCUMENT', 'The active file changed.');
            if (runner.current) return err('ALREADY_RUNNING', 'A program is already running.');
            const file = path.join(runDir, path.basename(currentFile));
            fs.writeFileSync(file, lines.join('\n'), 'utf8');
            dirty = false;
            const info = runner.start({ command: python, args: [], file, cwd: runDir });
            return { ok: true, data: { runId: info.runId } };
          }
          case 'run.stdin':
            try { runner.write(msg.runId, msg.text); return { ok: true }; } catch { return err('NOT_RUNNING', 'No program is running.'); }
          case 'run.stop':
            try { await runner.stop(msg.runId); return { ok: true }; } catch { return err('NOT_RUNNING', 'No program is running.'); }
          default:
            return err('INVALID_PARAMS', 'Not supported by the simulator.');
        }
      },
    },
  });
  await server.start();
  console.log(`simulator: ${path.relative(ROOT, FILE)} in memory, theme ${themeName}, font ${fontFamily ?? '(default)'} (${fontFiles.length} file(s) served), semantic colours ${semanticOn ? `on (${semRules.length} rules${pylance.scopes.length ? ", Pylance scope map" : ", no Pylance found"})` : "off"}`);
  const pair = server.createPairingCode(); // one code for both lines: the studio hands it to its dashboard iframe
  console.log(`open: http://127.0.0.1:${server.port}/#pair=${pair.code}`);
  console.log(`studio: http://127.0.0.1:${server.port}/__studio/#pair=${pair.code}`);
  setInterval(() => console.log(`pairing code: ${server.createPairingCode().code}`), 100_000);
  // The browser preview pane opens this port and is sent on to the tablet-framed preview.
  const previewPort = Number(process.env.SIM_PREVIEW_PORT ?? 0);
  if (previewPort > 0) {
    startPreviewRedirect(previewPort, server.port);
    console.log(`tablet preview: http://localhost:${server.port}${TABLET_PREVIEW_PATH} (via port ${previewPort})`);
  }
  const shutdown = () => { void server.stop().finally(() => { fs.rmSync(runDir, { recursive: true, force: true }); process.exit(0); }); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
void main().catch((e) => { console.error(e); process.exit(1); });
