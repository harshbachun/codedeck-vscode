// Pure helpers for the painter (no vscode import, so they can be unit tested).
// The colouring rules follow VS Code: TextMate colours first, semantic-token colours on top,
// bracket-pair colours on top of both.
import type { PaintLine, TextChange } from '../../../shared/src';

/** vscode-textmate encoded token metadata (tokenizeLine2). */
export const META = {
  typeOffset: 8, typeMask: 0b11 << 8,
  fontOffset: 11, fontMask: 0b1111 << 11,
  fgOffset: 15, fgMask: 0b111111111 << 15,
} as const;
/** Standard token types: 0 other, 1 comment, 2 string, 3 regex. */
export const enum StdType { Other = 0, Comment = 1, String = 2, RegEx = 3 }

/** Font style bits, same values as vscode-textmate: 1 italic, 2 bold, 4 underline, 8 strikethrough. */
export function fontBits(fontStyle: string | undefined): number | undefined {
  if (fontStyle === undefined) return undefined;
  let b = 0;
  for (const w of fontStyle.split(/\s+/)) {
    if (w === 'italic') b |= 1; else if (w === 'bold') b |= 2; else if (w === 'underline') b |= 4; else if (w === 'strikethrough') b |= 8;
  }
  return b;
}

/** Appends colours as needed and hands back stable indices. */
export class Palette {
  readonly colors: string[] = [];
  private readonly map = new Map<string, number>();
  idx(color: string): number {
    const c = color.toUpperCase();
    let i = this.map.get(c);
    if (i === undefined) { i = this.colors.length; this.colors.push(c); this.map.set(c, i); }
    return i;
  }
}

// ---- semantic token styling

/** Defaults VS Code registers for the standard semantic token types and modifiers (TextMate scopes to probe). */
export const CORE_SEMANTIC_SCOPES: Record<string, string[]> = {
  comment: ['comment'], string: ['string'], keyword: ['keyword.control'], number: ['constant.numeric'],
  regexp: ['constant.regexp'], operator: ['keyword.operator'], namespace: ['entity.name.namespace'],
  type: ['entity.name.type', 'support.type'], struct: ['entity.name.type.struct'],
  class: ['entity.name.type.class', 'support.class'], interface: ['entity.name.type.interface'],
  enum: ['entity.name.type.enum'], typeParameter: ['entity.name.type.parameter'],
  function: ['entity.name.function', 'support.function'], member: ['entity.name.function.member', 'support.function'],
  method: ['entity.name.function.member', 'support.function'], macro: ['entity.name.function.preprocessor'],
  variable: ['variable.other.readwrite', 'entity.name.variable'], parameter: ['variable.parameter'],
  property: ['variable.other.property'], enumMember: ['variable.other.enummember'], event: ['variable.other.event'],
  decorator: ['entity.name.decorator', 'entity.name.function'],
  'variable.readonly': ['variable.other.constant'], 'property.readonly': ['variable.other.constant.property'],
  'type.defaultLibrary': ['support.type'], 'class.defaultLibrary': ['support.class'],
  'interface.defaultLibrary': ['support.class'], 'variable.defaultLibrary': ['support.variable', 'support.other.variable'],
  'variable.defaultLibrary.readonly': ['support.constant'], 'property.defaultLibrary': ['support.variable.property'],
  'property.defaultLibrary.readonly': ['support.constant.property'], 'function.defaultLibrary': ['support.function'],
  'member.defaultLibrary': ['support.function'],
};

export interface SemStyle { fg?: string; font?: number }
export interface SemRule { type: string; mods: string[]; lang?: string; style: SemStyle }

/** A semanticTokenColors value (colour string or style object) as a style. */
export function styleFromThemeValue(v: unknown): SemStyle | null {
  if (typeof v === 'string') return { fg: v };
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const style: SemStyle = {};
  if (typeof o.foreground === 'string') style.fg = o.foreground;
  let font = typeof o.fontStyle === 'string' ? fontBits(o.fontStyle) : undefined;
  const flag = (k: string, bit: number) => { if (typeof o[k] === 'boolean') font = o[k] ? (font ?? 0) | bit : (font ?? 0) & ~bit; };
  flag('italic', 1); flag('bold', 2); flag('underline', 4); flag('strikethrough', 8);
  if (font !== undefined) style.font = font;
  return style.fg !== undefined || style.font !== undefined ? style : null;
}

/** "type.mod1.mod2:lang" (type may be *). */
export function parseSelector(sel: string): { type: string; mods: string[]; lang?: string } {
  const [head, lang] = sel.split(':');
  const [type, ...mods] = head.trim().split('.');
  return { type: type || '*', mods, lang: lang?.trim() || undefined };
}

/**
 * Score of a selector against a token, as VS Code's token classification registry computes it:
 * -1 = no match; language +10; type +100 (minus the distance up the super-type chain); +100 per modifier.
 */
export function matchScore(rule: { type: string; mods: string[]; lang?: string }, hierarchy: string[], mods: string[], lang: string): number {
  let score = 0;
  if (rule.lang !== undefined) {
    if (rule.lang !== lang) return -1;
    score += 10;
  }
  if (rule.type !== '*') {
    const level = hierarchy.indexOf(rule.type);
    if (level < 0) return -1;
    score += 100 - level;
  }
  for (const m of rule.mods) if (!mods.includes(m)) return -1;
  return score + rule.mods.length * 100;
}

/** Best style per property (later rules win ties, as in VS Code). */
export function resolveSemantic(rules: SemRule[], hierarchy: string[], mods: string[], lang: string): SemStyle | null {
  let fg: string | undefined; let fgScore = -1;
  let font: number | undefined; let fontScore = -1;
  for (const r of rules) {
    const s = matchScore(r, hierarchy, mods, lang);
    if (s < 0) continue;
    if (r.style.fg !== undefined && s >= fgScore) { fg = r.style.fg; fgScore = s; }
    if (r.style.font !== undefined && s >= fontScore) { font = r.style.font; fontScore = s; }
  }
  return fg === undefined && font === undefined ? null : { fg, font };
}

/** A semantic token in absolute document coordinates; `style` indexes a resolved style table. */
export interface SemTok { line: number; char: number; len: number; style: number }

/** Decodes VS Code's relative semantic-token data (5 numbers per token). */
export function decodeSemantic(data: Uint32Array, styleOf: (type: number, mods: number) => number): SemTok[] {
  const out: SemTok[] = [];
  let line = 0; let char = 0;
  for (let i = 0; i + 4 < data.length; i += 5) {
    const dl = data[i];
    line += dl;
    char = dl === 0 ? char + data[i + 1] : data[i + 1];
    const style = styleOf(data[i + 3], data[i + 4]);
    if (style >= 0) out.push({ line, char, len: data[i + 2], style });
  }
  return out;
}

/**
 * Moves semantic tokens through text edits (ranges refer to the text before the edit), so colours
 * stay put while fresh tokens are fetched. Typing inside or at the end of a token grows it; tokens
 * an edit cuts through are dropped.
 */
export function shiftTokens(toks: SemTok[], changes: readonly TextChange[]): SemTok[] {
  let cur = toks;
  const sorted = [...changes].sort((a, b) => b.startLine - a.startLine || b.startCharacter - a.startCharacter);
  for (const c of sorted) {
    const parts = c.text.split(/\r\n|\n/);
    const dl = parts.length - 1 - (c.endLine - c.startLine);
    const endCharNew = parts.length === 1 ? c.startCharacter + parts[0].length : parts[parts.length - 1].length;
    const simple = c.startLine === c.endLine && parts.length === 1;
    const insertion = simple && c.startCharacter === c.endCharacter;
    const delta = c.text.length - (c.endCharacter - c.startCharacter);
    const next: SemTok[] = [];
    for (const t of cur) {
      const end = t.char + t.len;
      const inside = simple && t.line === c.startLine && t.char <= c.startCharacter && c.endCharacter <= end
        && !(insertion && t.char === c.startCharacter) // typing before a token moves it
        && !(insertion && end === c.startCharacter && !/^\w+$/.test(c.text)); // only word characters extend a token
      if (inside) {
        if (t.len + delta > 0) next.push({ ...t, len: t.len + delta });
      } else if (t.line < c.startLine || (t.line === c.startLine && end <= c.startCharacter)) {
        next.push(t);
      } else if (t.line > c.endLine) {
        next.push({ ...t, line: t.line + dl });
      } else if (t.line === c.endLine && t.char >= c.endCharacter) {
        next.push({ ...t, line: t.line + dl, char: endCharNew + (t.char - c.endCharacter) });
      }
      // otherwise the edit cuts through the token: drop it
    }
    cur = next;
  }
  return cur;
}

// ---- bracket pairs

const OPEN = '([{';
const CLOSE = ')]}';

/** Bracket nesting carried from line to line. */
export type BracketStack = string[];

// ---- composing one line

export interface LineInput {
  text: string;
  /** tokenizeLine2 output: [startIndex, metadata, ...]; null = no grammar. */
  tm: Uint32Array | null;
  /** TextMate colour-map index -> palette index. */
  tmColor: (id: number) => number;
  defaultFg: number;
  sem: readonly SemTok[];
  semStyles: ReadonlyArray<{ fg?: number; font?: number }>;
  /** Palette indices of the bracket colours (empty = bracket colouring off), and the unexpected-bracket colour. */
  bracketColors: readonly number[];
  unexpected: number;
}

/** Composes the final colours of one line and run-length encodes them. Mutates `stack`. */
export function composeLine(inp: LineInput, stack: BracketStack): PaintLine {
  const n = inp.text.length;
  if (n === 0) return [];
  const fg = new Int32Array(n).fill(inp.defaultFg);
  const font = new Uint8Array(n);
  const type = new Uint8Array(n);
  const tm = inp.tm;
  if (tm) {
    for (let i = 0; i < tm.length; i += 2) {
      const start = tm[i];
      const end = i + 2 < tm.length ? tm[i + 2] : n;
      const meta = tm[i + 1];
      const c = inp.tmColor((meta & META.fgMask) >>> META.fgOffset);
      const f = (meta & META.fontMask) >>> META.fontOffset;
      const t = (meta & META.typeMask) >>> META.typeOffset;
      for (let k = start; k < end && k < n; k++) { fg[k] = c; font[k] = f; type[k] = t; }
    }
  }
  for (const s of inp.sem) {
    const st = inp.semStyles[s.style];
    if (!st) continue;
    for (let k = s.char; k < s.char + s.len && k < n; k++) {
      if (st.fg !== undefined) fg[k] = st.fg;
      if (st.font !== undefined) font[k] = st.font;
    }
  }
  if (inp.bracketColors.length > 0) {
    for (let k = 0; k < n; k++) {
      const ch = inp.text[k];
      const o = OPEN.indexOf(ch);
      const cl = o < 0 ? CLOSE.indexOf(ch) : -1;
      if ((o < 0 && cl < 0) || type[k] !== StdType.Other) continue;
      if (o >= 0) {
        fg[k] = inp.bracketColors[stack.length % inp.bracketColors.length];
        stack.push(ch);
      } else if (stack.length > 0 && stack[stack.length - 1] === OPEN[cl]) {
        stack.pop();
        fg[k] = inp.bracketColors[stack.length % inp.bracketColors.length];
      } else {
        fg[k] = inp.unexpected;
      }
    }
  }
  const out: PaintLine = [];
  let runStart = 0;
  for (let k = 1; k <= n; k++) {
    if (k === n || fg[k] !== fg[runStart] || font[k] !== font[runStart]) {
      out.push(k - runStart, fg[runStart], font[runStart]);
      runStart = k;
    }
  }
  return out;
}

/** Smallest splice that turns `prev` into `next` (compared by key). */
export function diffLines(prev: readonly string[], next: readonly string[]): { start: number; removed: number; added: number } {
  let start = 0;
  const max = Math.min(prev.length, next.length);
  while (start < max && prev[start] === next[start]) start++;
  let tail = 0;
  while (tail < max - start && prev[prev.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  return { start, removed: prev.length - start - tail, added: next.length - start - tail };
}
