// Reads the active VS Code colour theme and resolves the colours the dashboard needs.
// VS Code has no API for token colours, so this loads the theme file contributed by the
// extension that provides it (built-in themes included), follows "include" chains and
// applies TextMate scope matching for the Python scopes VS Code uses.
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { editorFontFiles, fontUrl, setServedFonts } from './fonts';
import { CodeTheme, HEX_COLOR_RE, TokenKind, TokenStyle } from '../../../shared/src';

export interface Rule { selectors: string[]; color?: string; fontStyle?: string }
export interface Loaded { colors: Record<string, string>; rules: Rule[]; semantic: Record<string, unknown>; semanticHighlighting?: boolean; type?: string }

/** TextMate scopes for each token kind when only the TextMate grammar colours the code. */
const SCOPES: Record<TokenKind, string[]> = {
  kw: ['keyword.control.flow.python'],
  storage: ['storage.type.function.python'],
  const: ['constant.language.python'],
  op: ['keyword.operator.logical.python'],
  type: ['support.type.python'],
  bi: ['support.function.builtin.python'],
  fn: ['entity.name.function.python'],
  var: [],
  param: ['variable.parameter.function.language.python'],
  str: ['string.quoted.double.python'],
  cmt: ['comment.line.number-sign.python'],
  num: ['constant.numeric.dec.python'],
};

/** With semantic highlighting on, Pylance's tokens replace these. The scope lists are VS Code's
 *  semantic-to-TextMate fallbacks (first list that the theme styles wins). Pylance marks builtins
 *  with its own "builtin" modifier, which has no scope of its own, so print/len use the function colour. */
const SEMANTIC_SCOPES: Partial<Record<TokenKind, { semantic: string[]; scopes: string[] }>> = {
  var: { semantic: ['variable'], scopes: ['variable.other.readwrite', 'entity.name.variable'] },
  param: { semantic: ['parameter'], scopes: ['variable.parameter'] },
  fn: { semantic: ['function'], scopes: ['entity.name.function', 'support.function'] },
  bi: { semantic: ['function'], scopes: ['entity.name.function', 'support.function'] },
  type: { semantic: ['class'], scopes: ['entity.name.type.class', 'support.class', 'entity.name.type', 'support.type'] },
  const: { semantic: ['builtinConstant'], scopes: ['constant.language.python'] },
};

/** Strips // and block comments and trailing commas (theme files are JSONC). */
export function parseJsonc(text: string): unknown {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
    } else { out += c; i++; }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

export function loadThemeFile(file: string, depth = 0): Loaded {
  const empty: Loaded = { colors: {}, rules: [], semantic: {} };
  if (depth > 8 || !file.toLowerCase().endsWith('.json')) return empty;
  const json = parseJsonc(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
  const base = typeof json.include === 'string' ? loadThemeFile(path.join(path.dirname(file), json.include), depth + 1) : empty;
  const rules = [...base.rules];
  const tc = json.tokenColors;
  if (Array.isArray(tc)) {
    for (const r of tc as Array<Record<string, unknown>>) {
      const settings = (r.settings ?? {}) as Record<string, unknown>;
      const scope = r.scope;
      const selectors = (Array.isArray(scope) ? scope : typeof scope === 'string' ? scope.split(',') : [])
        .map((s) => String(s).trim()).filter(Boolean);
      rules.push({
        selectors,
        color: typeof settings.foreground === 'string' ? settings.foreground : undefined,
        fontStyle: typeof settings.fontStyle === 'string' ? settings.fontStyle : undefined,
      });
    }
  }
  return {
    colors: { ...base.colors, ...((json.colors as Record<string, string>) ?? {}) },
    rules,
    semantic: { ...base.semantic, ...((json.semanticTokenColors as Record<string, unknown>) ?? {}) },
    semanticHighlighting: typeof json.semanticHighlighting === 'boolean' ? json.semanticHighlighting : base.semanticHighlighting,
    type: typeof json.type === 'string' ? json.type : base.type,
  };
}

/** TextMate matching: a selector matches when it equals the scope or is a dotted prefix of it.
 *  More matched segments win; later rules win ties (as in VS Code). */
export function resolveScope(rules: Rule[], scope: string): TokenStyle | null {
  let color: string | undefined; let colorScore = -1;
  let font: string | undefined; let fontScore = -1;
  for (const r of rules) {
    for (const raw of r.selectors) {
      const parts = raw.split(/\s+/);
      // Descendant selectors ("a b") need ancestor scopes we do not track; keep only "source(.python) x".
      if (parts.length > 2 || (parts.length === 2 && !/^source(\.python)?$/.test(parts[0]))) continue;
      const sel = parts[parts.length - 1];
      if (!sel || !(scope === sel || scope.startsWith(sel + '.'))) continue;
      const score = sel.split('.').length;
      if (r.color && score >= colorScore) { color = r.color; colorScore = score; }
      if (r.fontStyle !== undefined && score >= fontScore) { font = r.fontStyle; fontScore = score; }
    }
  }
  if (!color && font === undefined) return null;
  return {
    color: color && HEX_COLOR_RE.test(color) ? color : undefined,
    bold: font?.includes('bold') || undefined,
    italic: font?.includes('italic') || undefined,
  };
}

function semanticStyle(sem: Record<string, unknown>, key: string): TokenStyle | null {
  const v = sem[key];
  if (typeof v === 'string' && HEX_COLOR_RE.test(v)) return { color: v };
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const color = typeof o.foreground === 'string' && HEX_COLOR_RE.test(o.foreground) ? o.foreground : undefined;
    return { color, bold: o.bold === true || undefined, italic: o.italic === true || undefined };
  }
  return null;
}

function findThemeFile(id: string): { file: string; uiTheme: string } | null {
  for (const ext of vscode.extensions.all) {
    const themes = (ext.packageJSON?.contributes?.themes ?? []) as Array<{ id?: string; label?: string; path?: string; uiTheme?: string }>;
    for (const t of themes) {
      if ((t.id ?? t.label) === id && t.path) return { file: path.join(ext.extensionPath, t.path), uiTheme: t.uiTheme ?? '' };
    }
  }
  return null;
}

/** editor.fontFamily / fontSize / lineHeight, as VS Code applies them (lineHeight < 8 is a multiple of fontSize). */
function editorFont(): Pick<CodeTheme, 'fontFamily' | 'fontSize' | 'lineHeight' | 'fontFaces' | 'fontLigatures'> {
  const ed = vscode.workspace.getConfiguration('editor');
  const fam = ed.get<string>('fontFamily', '');
  const size = ed.get<number>('fontSize', 14);
  const lh = ed.get<number>('lineHeight', 0);
  const fontSize = typeof size === 'number' && size >= 6 && size <= 100 ? size : 14;
  const lineHeight = typeof lh === 'number' && lh > 0 ? (lh < 8 ? Math.round(lh * fontSize) : lh) : 0;
  // Only font names (letters, digits, spaces, quotes, commas, hyphens) reach the page's CSS.
  const fontFamily = typeof fam === 'string' && /^[\w\s'",.-]{1,200}$/.test(fam) ? fam : undefined;
  const files = editorFontFiles(fontFamily);
  setServedFonts(files);
  const fontFaces = files.map((f, i) => ({ family: f.family, url: fontUrl(i, f), weight: f.weight, style: f.style }));
  const lig = ed.get<boolean | string>('fontLigatures', false);
  const fontLigatures = lig === true || (typeof lig === 'string' && lig.trim() !== '' && lig.trim() !== 'false');
  return { fontFamily, fontSize, lineHeight, fontFaces, fontLigatures };
}

function hex(v: string | undefined): string | undefined {
  return v && HEX_COLOR_RE.test(v) ? v : undefined;
}

export interface ActiveTheme { id: string; theme: Loaded; semanticOn: boolean }

/** The active colour theme with the user's settings.json token overrides applied, or null. */
export function loadActiveTheme(): ActiveTheme | null {
  try {
    const workbench = vscode.workspace.getConfiguration('workbench');
    const id = workbench.get<string>('colorTheme');
    if (!id) return null;
    const found = findThemeFile(id);
    if (!found) return null;
    const t = loadThemeFile(found.file);
    // User overrides from settings.json ("editor.tokenColorCustomizations.textMateRules").
    const custom = vscode.workspace.getConfiguration('editor').get<Record<string, unknown>>('tokenColorCustomizations');
    const textMate = custom?.textMateRules;
    if (Array.isArray(textMate)) {
      for (const r of textMate as Array<Record<string, unknown>>) {
        const s = (r.settings ?? {}) as Record<string, unknown>;
        const scope = r.scope;
        t.rules.push({
          selectors: (Array.isArray(scope) ? scope : typeof scope === 'string' ? scope.split(',') : []).map((x) => String(x).trim()),
          color: typeof s.foreground === 'string' ? s.foreground : undefined,
          fontStyle: typeof s.fontStyle === 'string' ? s.fontStyle : undefined,
        });
      }
    }
    const semCfg = vscode.workspace.getConfiguration('editor').get<boolean | string>('semanticHighlighting.enabled', 'configuredByTheme');
    const semanticOn = semCfg === true || (semCfg === 'configuredByTheme' && t.semanticHighlighting === true);
    return { id, theme: t, semanticOn };
  } catch {
    return null;
  }
}

/** Builds the dashboard theme from the active VS Code colour theme, or null if it cannot be read. */
export function readCodeTheme(): CodeTheme | null {
  try {
    const active = loadActiveTheme();
    if (!active) return null;
    const { id, theme: t, semanticOn } = active;

    const tokens: Partial<Record<TokenKind, TokenStyle>> = {};
    for (const kind of Object.keys(SCOPES) as TokenKind[]) {
      let style: TokenStyle | null = null;
      const sem = semanticOn ? SEMANTIC_SCOPES[kind] : undefined;
      if (sem) {
        for (const key of sem.semantic) { style = semanticStyle(t.semantic, key); if (style) break; }
        if (!style) for (const scope of sem.scopes) { style = resolveScope(t.rules, scope); if (style) break; }
      } else {
        for (const scope of SCOPES[kind]) { style = resolveScope(t.rules, scope); if (style) break; }
      }
      if (style) tokens[kind] = style;
    }
    const kind = vscode.window.activeColorTheme.kind;
    return {
      name: id,
      dark: kind === vscode.ColorThemeKind.Dark || kind === vscode.ColorThemeKind.HighContrast,
      background: hex(t.colors['editor.background']),
      foreground: hex(t.colors['editor.foreground']),
      lineNumber: hex(t.colors['editorLineNumber.foreground']),
      activeLineNumber: hex(t.colors['editorLineNumber.activeForeground']),
      lineHighlight: hex(t.colors['editor.lineHighlightBackground']),
      selection: hex(t.colors['editor.selectionBackground']),
      cursor: hex(t.colors['editorCursor.foreground']),
      indentGuide: hex(t.colors['editorIndentGuide.background1'] ?? t.colors['editorIndentGuide.background']),
      ...editorFont(),
      tokens,
    };
  } catch {
    return null;
  }
}
