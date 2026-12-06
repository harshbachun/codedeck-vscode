// Computes the colours VS Code itself shows for the active editor and sends them to the tablet.
// The same engine VS Code uses (vscode-textmate + Oniguruma) runs the language's own grammar from the
// installed extensions against the active colour theme. Semantic tokens from the language server
// (Pylance) are layered on top, then bracket-pair colours. Only changed lines are sent.
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import * as tm from 'vscode-textmate';
import * as onig from 'vscode-oniguruma';
import { LIMITS, type PaintLine, type PaintMessage, type TextChange } from '../../../shared/src';
import {
  CORE_SEMANTIC_SCOPES, composeLine, styleFromThemeValue, decodeSemantic, diffLines, fontBits, Palette, parseSelector, resolveSemantic, shiftTokens,
  type BracketStack, type SemRule, type SemStyle, type SemTok,
} from './paintCore';
import { loadActiveTheme, resolveScope, type ActiveTheme } from './theme';

const PAINT_DELAY_MS = 10;
const SEMANTIC_DELAY_MS = 250;
const SEMANTIC_RETRY_MS = [500, 1500, 4000, 10000];

/** VS Code's default bracket-pair colours (editorBracketHighlight.foreground1-6) and the unexpected-bracket colour. */
const DEFAULT_BRACKETS = ['#FFD700', '#DA70D6', '#179FFF', '#00000000', '#00000000', '#00000000'];
const DEFAULT_UNEXPECTED = '#FF1212CC';

let onigReady: Promise<void> | null = null;
function loadOnig(): Promise<void> {
  onigReady ??= (async () => {
    const buf = await fs.promises.readFile(path.join(__dirname, 'onig.wasm'));
    await onig.loadWASM(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
  })();
  return onigReady;
}

interface GrammarIndex { byScope: Map<string, string>; byLang: Map<string, string>; injections: Map<string, string[]> }

function indexGrammars(): GrammarIndex {
  const byScope = new Map<string, string>();
  const byLang = new Map<string, string>();
  const injections = new Map<string, string[]>();
  for (const ext of vscode.extensions.all) {
    const gs = (ext.packageJSON?.contributes?.grammars ?? []) as Array<{ language?: string; scopeName?: string; path?: string; injectTo?: string[] }>;
    for (const g of gs) {
      if (!g.scopeName || !g.path) continue;
      byScope.set(g.scopeName, path.join(ext.extensionPath, g.path));
      if (g.language && !byLang.has(g.language)) byLang.set(g.language, g.scopeName);
      for (const target of g.injectTo ?? []) injections.set(target, [...(injections.get(target) ?? []), g.scopeName]);
    }
  }
  return { byScope, byLang, injections };
}

/** Token types and modifiers contributed by extensions (super types), and their semanticTokenScopes. */
function semanticContributions(): { supers: Map<string, string>; scopes: Array<{ selector: string; lang?: string; scopes: string[] }> } {
  const supers = new Map<string, string>();
  const scopes: Array<{ selector: string; lang?: string; scopes: string[] }> = [];
  for (const ext of vscode.extensions.all) {
    const c = ext.packageJSON?.contributes ?? {};
    for (const t of (c.semanticTokenTypes ?? []) as Array<{ id?: string; superType?: string }>) {
      if (t.id && t.superType) supers.set(t.id, t.superType);
    }
    for (const entry of (c.semanticTokenScopes ?? []) as Array<{ language?: string; scopes?: Record<string, string[]> }>) {
      for (const [selector, list] of Object.entries(entry.scopes ?? {})) {
        if (Array.isArray(list)) scopes.push({ selector, lang: entry.language, scopes: list.map(String) });
      }
    }
  }
  return { supers, scopes };
}


/** Everything that depends on the colour theme. Rebuilt when the theme or a colour setting changes. */
class ThemeEngine {
  readonly registry: tm.Registry;
  readonly palette = new Palette();
  readonly defaultFg: number;
  readonly semanticOn: boolean;
  readonly bracketColors: number[];
  readonly unexpected: number;
  private readonly semRules: SemRule[] = [];
  private readonly supers: Map<string, string>;
  private readonly grammars = new Map<string, Promise<tm.IGrammar | null>>();

  constructor(readonly active: ActiveTheme | null, private readonly index: GrammarIndex) {
    const colors = active?.theme.colors ?? {};
    const dark = active?.theme.type !== 'light' && active?.theme.type !== 'hcLight';
    const fg = colors['editor.foreground'] ?? (dark ? '#D4D4D4' : '#000000');
    const bg = colors['editor.background'] ?? (dark ? '#1E1E1E' : '#FFFFFF');
    this.defaultFg = this.palette.idx(fg);
    const settings: Array<tm.IRawTheme['settings'][number]> = [{ settings: { foreground: fg, background: bg } }];
    for (const r of active?.theme.rules ?? []) {
      if (r.selectors.length === 0) continue;
      settings.push({ scope: r.selectors, settings: { foreground: r.color, fontStyle: r.fontStyle } });
    }
    this.registry = new tm.Registry({
      onigLib: Promise.resolve({
        createOnigScanner: (sources: string[]) => new onig.OnigScanner(sources),
        createOnigString: (s: string) => new onig.OnigString(s),
      }),
      loadGrammar: async (scopeName: string) => {
        const file = index.byScope.get(scopeName);
        if (!file) return null;
        const text = await fs.promises.readFile(file, 'utf8');
        return tm.parseRawGrammar(text, file);
      },
      getInjections: (scopeName: string) => index.injections.get(scopeName),
      theme: { name: active?.id ?? 'default', settings },
    });

    // Bracket-pair colours: the theme's non-transparent editorBracketHighlight.foreground1-6, cycled by depth.
    const ed = vscode.workspace.getConfiguration('editor');
    const bracketsOn = ed.get<boolean>('bracketPairColorization.enabled', true);
    const list = DEFAULT_BRACKETS.map((d, i) => colors[`editorBracketHighlight.foreground${i + 1}`] ?? d)
      .filter((c) => !/^#(?:[0-9a-f]{3}0|[0-9a-f]{6}00)$/i.test(c));
    this.bracketColors = bracketsOn ? list.map((c) => this.palette.idx(c)) : [];
    this.unexpected = this.palette.idx(colors['editorBracketHighlight.unexpectedBracket.foreground'] ?? DEFAULT_UNEXPECTED);

    // Semantic rules: theme's semanticTokenColors and the user's customisations first, then the defaults
    // (core + extension semanticTokenScopes) resolved through the theme's TextMate rules.
    this.semanticOn = active?.semanticOn ?? false;
    const contrib = semanticContributions();
    this.supers = contrib.supers;
    if (active && this.semanticOn) {
      const add = (selector: string, style: SemStyle | null, lang?: string) => {
        if (!style) return;
        const p = parseSelector(selector);
        this.semRules.push({ type: p.type, mods: p.mods, lang: lang ?? p.lang, style });
      };
      const probe = (scopes: string[]): SemStyle | null => {
        for (const sc of scopes) {
          const last = sc.trim().split(/\s+/).pop() ?? '';
          const r = resolveScope(active.theme.rules, last);
          if (r) return { fg: r.color, font: r.bold === undefined && r.italic === undefined ? undefined : (r.italic ? 1 : 0) | (r.bold ? 2 : 0) };
        }
        return null;
      };
      for (const [sel, scopes] of Object.entries(CORE_SEMANTIC_SCOPES)) add(sel, probe(scopes));
      for (const c of contrib.scopes) add(c.selector, probe(c.scopes), c.lang);
      for (const [sel, v] of Object.entries(active.theme.semantic)) add(sel, styleFromThemeValue(v));
      const custom = ed.get<Record<string, unknown>>('semanticTokenColorCustomizations');
      const rules = { ...((custom?.rules as Record<string, unknown>) ?? {}), ...(((custom?.[`[${active.id}]`] as Record<string, unknown>)?.rules as Record<string, unknown>) ?? {}) };
      for (const [sel, v] of Object.entries(rules)) add(sel, styleFromThemeValue(v));
    }
  }

  grammarFor(languageId: string): Promise<tm.IGrammar | null> {
    const scope = this.index.byLang.get(languageId);
    if (!scope) return Promise.resolve(null);
    let g = this.grammars.get(scope);
    if (!g) {
      g = this.registry.loadGrammar(scope).catch(() => null);
      this.grammars.set(scope, g);
    }
    return g;
  }

  /** Palette index for a TextMate colour id. */
  private tmMap: number[] = [];
  tmColor = (id: number): number => {
    let i = this.tmMap[id];
    if (i === undefined) {
      const c = this.registry.getColorMap()[id];
      i = c ? this.palette.idx(c) : this.defaultFg;
      this.tmMap[id] = i;
    }
    return i;
  };

  hierarchy(type: string): string[] {
    const out = [type];
    let t = this.supers.get(type);
    while (t && out.length < 8 && !out.includes(t)) { out.push(t); t = this.supers.get(t); }
    return out;
  }

  resolve(type: string, mods: string[], lang: string): { fg?: number; font?: number } | null {
    const s = resolveSemantic(this.semRules, this.hierarchy(type), mods, lang);
    if (!s) return null;
    return { fg: s.fg ? this.palette.idx(s.fg) : undefined, font: s.font };
  }
}

interface LineCache { text: string; start: tm.StateStack; end: tm.StateStack; tokens: Uint32Array }

interface Semantic { uri: string; version: number; toks: SemTok[] }

/** Paints the active editor; owns the debounce timers and the record of what the tablet already has. */
export class Painter implements vscode.Disposable {
  private engine: ThemeEngine | null = null;
  private index: GrammarIndex | null = null;
  private cache: { uri: string; lines: LineCache[] } = { uri: '', lines: [] };
  private sem: Semantic | null = null;
  private semStyles: Array<{ fg?: number; font?: number }> = [];
  private semStyleKeys = new Map<string, number>();
  private legendKey = '';
  private sent: { uri: string; version: number; seq: number; keys: string[]; lines: PaintLine[] } | null = null;
  private seq = 0;
  private paintTimer: NodeJS.Timeout | null = null;
  private semTimer: NodeJS.Timeout | null = null;
  private semRetry = 0;
  private painting = false;
  private again = false;
  private disposed = false;

  constructor(private readonly broadcast: (msg: PaintMessage) => void) {}

  /** Theme, colour settings or installed extensions changed: rebuild everything and resend in full. */
  resetTheme(): void {
    this.engine = null;
    this.index = null;
    this.cache = { uri: '', lines: [] };
    this.semStyles = [];
    this.semStyleKeys.clear();
    this.legendKey = '';
    this.sem = null;
    this.sent = null;
    this.schedule(0);
    this.scheduleSemantic(0);
  }

  /** The tablet(s) just got a fresh context: the next paint is a full one. */
  resendFull(): void {
    const s = this.sent;
    const ed = vscode.window.activeTextEditor;
    if (s && ed && s.uri === ed.document.uri.toString()) {
      this.broadcast(this.fullMessage(s));
    }
    this.schedule(0);
  }

  /** A full paint for one newly connected tablet, if one is ready for the active editor. */
  fullPaint(): PaintMessage | null {
    const s = this.sent;
    const ed = vscode.window.activeTextEditor;
    return s && ed && s.uri === ed.document.uri.toString() ? this.fullMessage(s) : null;
  }

  activeChanged(): void {
    this.sem = null;
    this.semRetry = 0;
    this.schedule(0);
    this.scheduleSemantic(0);
  }

  docChanged(doc: vscode.TextDocument, changes: readonly TextChange[]): void {
    if (this.sem && this.sem.uri === doc.uri.toString()) {
      this.sem = { ...this.sem, version: doc.version, toks: shiftTokens(this.sem.toks, changes) };
    }
    this.schedule(PAINT_DELAY_MS);
    this.semRetry = 0;
    this.scheduleSemantic(SEMANTIC_DELAY_MS);
  }

  private fullMessage(s: NonNullable<Painter['sent']>): PaintMessage {
    return {
      type: 'paint', uri: s.uri, version: s.version, seq: s.seq, base: -1,
      palette: this.engine?.palette.colors ?? [], start: 0, removed: 0, lines: s.lines,
    };
  }

  private schedule(ms: number): void {
    if (this.disposed) return;
    if (this.paintTimer) clearTimeout(this.paintTimer);
    this.paintTimer = setTimeout(() => { this.paintTimer = null; void this.paint(); }, ms);
  }

  private scheduleSemantic(ms: number): void {
    if (this.disposed) return;
    if (this.semTimer) clearTimeout(this.semTimer);
    this.semTimer = setTimeout(() => { this.semTimer = null; void this.fetchSemantic(); }, ms);
  }

  private async ensureEngine(): Promise<ThemeEngine> {
    await loadOnig();
    if (!this.engine) {
      this.index ??= indexGrammars();
      this.engine = new ThemeEngine(loadActiveTheme(), this.index);
    }
    return this.engine;
  }

  private async fetchSemantic(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return;
    const engine = await this.ensureEngine();
    if (!engine.semanticOn) return;
    const doc = editor.document;
    const version = doc.version;
    const uri = doc.uri.toString();
    try {
      const legend = await vscode.commands.executeCommand<vscode.SemanticTokensLegend | undefined>('vscode.provideDocumentSemanticTokensLegend', doc.uri);
      const tokens = legend ? await vscode.commands.executeCommand<vscode.SemanticTokens | undefined>('vscode.provideDocumentSemanticTokens', doc.uri) : undefined;
      if (this.disposed || doc.version !== version || vscode.window.activeTextEditor?.document !== doc) return;
      if (!legend || !tokens) {
        // The language server may still be starting.
        if (this.semRetry < SEMANTIC_RETRY_MS.length) this.scheduleSemantic(SEMANTIC_RETRY_MS[this.semRetry++]);
        return;
      }
      if (engine !== this.engine) return;
      const legendKey = `${doc.languageId}|${legend.tokenTypes.join(',')}|${legend.tokenModifiers.join(',')}`;
      if (this.legendKey !== legendKey) { this.legendKey = legendKey; this.semStyleKeys.clear(); this.semStyles = []; }
      const toks = decodeSemantic(tokens.data, (type, mods) => this.styleIndex(engine, legend, doc.languageId, type, mods));
      this.sem = { uri, version, toks };
      this.schedule(0);
    } catch {
      /* no semantic provider: TextMate colours only */
    }
  }

  private styleIndex(engine: ThemeEngine, legend: vscode.SemanticTokensLegend, lang: string, type: number, mods: number): number {
    const key = `${type}:${mods}`;
    let i = this.semStyleKeys.get(key);
    if (i !== undefined) return i;
    const typeName = legend.tokenTypes[type];
    const modNames: string[] = [];
    for (let b = 0; b < legend.tokenModifiers.length; b++) if (mods & (1 << b)) modNames.push(legend.tokenModifiers[b]);
    const st = typeName ? engine.resolve(typeName, modNames, lang) : null;
    i = st ? this.semStyles.push(st) - 1 : -1;
    this.semStyleKeys.set(key, i);
    return i;
  }

  private async paint(): Promise<void> {
    if (this.painting) { this.again = true; return; }
    this.painting = true;
    try {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;
      const doc = editor.document;
      if (doc.getText().length > LIMITS.maxDocumentChars) return; // the tablet shows a truncated copy; it uses its own colours
      const engine = await this.ensureEngine();
      const grammar = await engine.grammarFor(doc.languageId);
      if (this.disposed || vscode.window.activeTextEditor?.document !== doc) return;
      this.render(engine, grammar, doc);
    } catch (e) {
      console.error('[tablet-companion] paint failed', e);
    } finally {
      this.painting = false;
      if (this.again) { this.again = false; this.schedule(0); }
    }
  }

  private render(engine: ThemeEngine, grammar: tm.IGrammar | null, doc: vscode.TextDocument): void {
    const uri = doc.uri.toString();
    const n = doc.lineCount;
    if (this.cache.uri !== uri) this.cache = { uri, lines: [] };
    const old = this.cache.lines;
    const fresh: LineCache[] = [];
    const sem = this.sem && this.sem.uri === uri ? this.sem.toks : [];
    // Semantic tokens grouped by line (they are sorted by position).
    const semByLine = new Map<number, SemTok[]>();
    for (const t of sem) { const a = semByLine.get(t.line); if (a) a.push(t); else semByLine.set(t.line, [t]); }

    const lines: PaintLine[] = new Array(n);
    const stack: BracketStack = [];
    let state: tm.StateStack = tm.INITIAL;
    // Line i's cached tokens are reused when its text and start state match (lines may have shifted, so try i and nearby).
    let oi = 0;
    for (let i = 0; i < n; i++) {
      const text = doc.lineAt(i).text;
      let tokens: Uint32Array | null = null;
      if (grammar) {
        let hit: LineCache | undefined;
        for (const j of [oi, i]) {
          const c = old[j];
          if (c && c.text === text && c.start.equals(state)) { hit = c; oi = j + 1; break; }
        }
        if (hit) {
          fresh.push(hit);
          tokens = hit.tokens;
          state = hit.end;
        } else {
          const r = grammar.tokenizeLine2(text, state, 500);
          fresh.push({ text, start: state, end: r.ruleStack, tokens: r.tokens });
          tokens = r.tokens;
          state = r.ruleStack;
          oi++;
        }
      }
      lines[i] = composeLine({
        text, tm: tokens, tmColor: engine.tmColor, defaultFg: engine.defaultFg,
        sem: semByLine.get(i) ?? [], semStyles: this.semStyles,
        bracketColors: engine.bracketColors, unexpected: engine.unexpected,
      }, stack);
    }
    this.cache.lines = fresh;
    this.send(uri, doc.version, lines);
  }

  private send(uri: string, version: number, lines: PaintLine[]): void {
    const keys = lines.map((l) => l.join(','));
    const prev = this.sent;
    const seq = ++this.seq;
    const palette = this.engine?.palette.colors ?? [];
    if (!prev || prev.uri !== uri) {
      this.sent = { uri, version, seq, keys, lines };
      this.broadcast({ type: 'paint', uri, version, seq, base: -1, palette, start: 0, removed: 0, lines });
      return;
    }
    const d = diffLines(prev.keys, keys);
    if (d.removed === 0 && d.added === 0 && prev.version === version) { this.seq--; return; }
    this.sent = { uri, version, seq, keys, lines };
    this.broadcast({
      type: 'paint', uri, version, seq, base: prev.seq, palette,
      start: d.start, removed: d.removed, lines: lines.slice(d.start, d.start + d.added),
    });
  }

  dispose(): void {
    this.disposed = true;
    if (this.paintTimer) clearTimeout(this.paintTimer);
    if (this.semTimer) clearTimeout(this.semTimer);
  }
}
