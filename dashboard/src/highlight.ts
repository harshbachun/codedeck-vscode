// Small Python highlighter: keywords, builtins, strings (incl. f-strings, triple quotes), comments, numbers.
import { PYTHON_BUILTINS, PYTHON_KEYWORDS, type TokenKind } from '../../shared/src';

export type TokKind = TokenKind | 'plain';

// Same categories VS Code's Python grammar and language server use, so theme colours line up.
const STORAGE = new Set(['def', 'class', 'lambda', 'global', 'nonlocal']);
const CONSTS = new Set(['True', 'False', 'None']);
const WORD_OPS = new Set(['and', 'or', 'not', 'is', 'in']);
const TYPES = new Set(['int', 'float', 'str', 'bool', 'list', 'dict', 'tuple', 'set', 'range', 'type', 'object', 'bytes', 'complex', 'frozenset']);

function wordKind(w: string, rest: string, sawFor: boolean): TokKind {
  if (PYTHON_KEYWORDS.has(w)) {
    if (STORAGE.has(w)) return 'storage';
    if (CONSTS.has(w)) return 'const';
    if (w === 'in' && sawFor) return 'kw';
    if (WORD_OPS.has(w)) return 'op';
    return 'kw';
  }
  if (TYPES.has(w)) return 'type';
  if (PYTHON_BUILTINS.has(w)) return 'bi';
  if (/^\s*\(/.test(rest)) return 'fn';
  return 'var';
}
export interface Tok { kind: TokKind; text: string }

const STRING_PREFIXES = new Set(['f', 'r', 'b', 'u', 'fr', 'rf', 'br', 'rb']);
const WORD = /[A-Za-z_][A-Za-z0-9_]*/y;
const NUM = /(?:\d[\d_]*(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y;

/** Highlight every line; carries triple-quoted string state across lines. */
export function highlightLines(lines: readonly string[]): Tok[][] {
  const st: { triple: string | null } = { triple: null };
  // Parameters of the enclosing def(s), so their uses in the body get the parameter colour (as Pylance does).
  const scopes: Array<{ indent: number; names: Set<string> }> = [];
  return lines.map((line) => {
    const out: Tok[] = [];
    if (!st.triple && line.trim() !== '' && !line.trimStart().startsWith('#')) {
      const indent = line.length - line.trimStart().length;
      while (scopes.length > 0 && indent <= scopes[scopes.length - 1].indent) scopes.pop();
    }
    const isParam = (w: string) => scopes.some((sc) => sc.names.has(w));
    let header: Set<string> | null = null;
    let depth = 0;
    const push = (kind: TokKind, text: string) => {
      if (!text) return;
      const last = out[out.length - 1];
      if (last && last.kind === kind) last.text += text;
      else out.push({ kind, text });
    };
    let i = 0;
    let afterDef = false;
    let sawFor = false;
    while (i < line.length) {
      if (st.triple) {
        const end = line.indexOf(st.triple, i);
        if (end < 0) { push('str', line.slice(i)); i = line.length; }
        else { push('str', line.slice(i, end + 3)); i = end + 3; st.triple = null; }
        continue;
      }
      const c = line[i];
      if (c === '#') { push('cmt', line.slice(i)); break; }
      if (c === '"' || c === "'") { i = readString(line, i, i, push, (t) => { st.triple = t; }); continue; }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(line[i + 1] ?? ''))) {
        NUM.lastIndex = i;
        const m = NUM.exec(line);
        if (m) { push('num', m[0]); i += m[0].length; continue; }
      }
      if (/[A-Za-z_]/.test(c)) {
        WORD.lastIndex = i;
        const w = WORD.exec(line)![0];
        const next = line[i + w.length];
        if ((next === '"' || next === "'") && STRING_PREFIXES.has(w.toLowerCase())) {
          i = readString(line, i, i + w.length, push, (t) => { st.triple = t; });
          continue;
        }
        const rest = line.slice(i + w.length);
        if (afterDef) {
          push('fn', w); afterDef = false;
          header = new Set();
          scopes.push({ indent: line.length - line.trimStart().length, names: header });
        } else if (header && depth === 1 && !PYTHON_KEYWORDS.has(w) && /^\s*[,=)]/.test(rest) && !/^\s*==/.test(rest)
          && /[(,]\s*$/.test(line.slice(0, i))) {
          header.add(w); push('param', w);
        } else if (depth > 0 && /^\s*=(?!=)/.test(rest) && !PYTHON_KEYWORDS.has(w)) {
          push('param', w); // keyword argument at a call site
        } else if (isParam(w) && !PYTHON_KEYWORDS.has(w)) {
          push('param', w);
        } else {
          push(wordKind(w, rest, sawFor), w);
          afterDef = w === 'def';
          if (w === 'for') sawFor = true;
        }
        i += w.length;
        continue;
      }
      if (c !== ' ' && c !== '\t') afterDef = false;
      if (c === '(' || c === '[' || c === '{') depth++;
      else if ((c === ')' || c === ']' || c === '}') && depth > 0) depth--;
      push('plain', c);
      i++;
    }
    return out;
  });
}

/** Reads a string literal whose prefix starts at `start` and whose opening quote is at `q`. Returns the new index. */
function readString(
  line: string,
  start: number,
  q: number,
  push: (k: TokKind, t: string) => void,
  openTriple: (t: string) => void,
): number {
  const quote = line[q];
  if (line.startsWith(quote.repeat(3), q)) {
    const t = quote.repeat(3);
    const end = line.indexOf(t, q + 3);
    if (end < 0) { push('str', line.slice(start)); openTriple(t); return line.length; }
    push('str', line.slice(start, end + 3));
    return end + 3;
  }
  let j = q + 1;
  while (j < line.length) {
    if (line.charCodeAt(j) === 92) { j += 2; continue; }
    if (line[j] === quote) { j++; break; }
    j++;
  }
  j = Math.min(j, line.length);
  push('str', line.slice(start, j));
  return j;
}
