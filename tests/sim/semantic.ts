// Simulated Pylance semantic tokens for the PC simulator.
// In VS Code, Pylance classifies every name (function, class, parameter, variable, module, ...) and
// VS Code colours it from the theme. The simulator has no Pylance, so this file classifies names the
// way Pylance does for the code students write (no type inference): definitions, parameters in their
// function, builtins, imports, attributes, keyword arguments and decorators. Colours are then resolved
// with the extension's own rules (paintCore.resolveSemantic), exactly as in VS Code.
// Pure: no file system, no VS Code. Tested in tests/unit/simSemantic.test.ts.

export interface SimToken { line: number; char: number; len: number; type: string; mods: string[] }

const KEYWORDS = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del',
  'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal',
  'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield', 'match', 'case',
]);
/** Builtins that are classes in typeshed (Pylance: class + builtin). */
export const BUILTIN_CLASSES = new Set([
  'bool', 'bytearray', 'bytes', 'complex', 'dict', 'enumerate', 'filter', 'float', 'frozenset', 'int', 'list', 'map',
  'memoryview', 'object', 'property', 'range', 'reversed', 'set', 'slice', 'staticmethod', 'classmethod', 'str',
  'super', 'tuple', 'type', 'zip', 'BaseException', 'Exception', 'ArithmeticError', 'AssertionError', 'AttributeError',
  'EOFError', 'FileNotFoundError', 'ImportError', 'IndexError', 'KeyError', 'KeyboardInterrupt', 'LookupError',
  'NameError', 'NotImplementedError', 'OSError', 'OverflowError', 'RecursionError', 'RuntimeError', 'StopIteration',
  'SyntaxError', 'TypeError', 'ValueError', 'ZeroDivisionError',
]);
/** Builtins that are functions (Pylance: function + builtin). */
export const BUILTIN_FUNCTIONS = new Set([
  'abs', 'all', 'any', 'ascii', 'bin', 'breakpoint', 'callable', 'chr', 'compile', 'delattr', 'dir', 'divmod', 'eval',
  'exec', 'format', 'getattr', 'globals', 'hasattr', 'hash', 'help', 'hex', 'id', 'input', 'isinstance', 'issubclass',
  'iter', 'len', 'locals', 'max', 'min', 'next', 'oct', 'open', 'ord', 'pow', 'print', 'repr', 'round', 'setattr',
  'sorted', 'sum', 'vars', '__import__',
]);

interface Word { line: number; char: number; text: string; prev: string; next: string; depth: number; prevPunct: string }
interface FnScope { indent: number; params: Set<string>; startLine: number; endLine: number }

const IDENT = /[A-Za-z_À-￿][\wÀ-￿]*/y;

/** Lexes identifiers outside strings and comments, tracking (), [], {} depth and multi-line strings. */
function lex(lines: readonly string[]): Word[] {
  const words: Word[] = [];
  let open: string | null = null; // the open triple quote, if inside a multi-line string
  let depth = 0;
  let lastWord = ''; // previous identifier/keyword on the logical line ('' after punctuation)
  let lastPunct = '';
  for (let ln = 0; ln < lines.length; ln++) {
    const s = lines[ln];
    let i = 0;
    if (depth === 0 && open === null) { lastWord = ''; lastPunct = ''; }
    while (i < s.length) {
      if (open) {
        const end = s.indexOf(open, i);
        if (end < 0) { i = s.length; break; }
        i = end + 3; open = null; continue;
      }
      const c = s[i];
      if (c === '#') break;
      if (c === ' ' || c === '\t') { i++; continue; }
      // String (with an optional prefix such as f, r, b, rb).
      const pre = /^[rRbBuUfF]{0,2}(['"])/.exec(s.slice(i, i + 3));
      if (pre && (pre[0].length === 1 || /[rRbBuUfF]/.test(c))) {
        const q = pre[1]; const start = i + pre[0].length - 1;
        if (s.startsWith(q.repeat(3), start)) {
          const end = s.indexOf(q.repeat(3), start + 3);
          if (end < 0) { open = q.repeat(3); i = s.length; break; }
          i = end + 3;
        } else {
          let j = start + 1;
          while (j < s.length && s[j] !== q) j += s[j] === '\\' ? 2 : 1;
          i = j + 1;
        }
        lastWord = ''; lastPunct = 'str';
        continue;
      }
      IDENT.lastIndex = i;
      const m = IDENT.exec(s);
      if (m && !/\d/.test(c)) {
        const text = m[0];
        let k = i + text.length;
        while (k < s.length && (s[k] === ' ' || s[k] === '\t')) k++;
        const next = s.slice(k, k + 2);
        words.push({ line: ln, char: i, text, prev: lastWord, next, depth, prevPunct: lastPunct });
        lastWord = text; lastPunct = '';
        i += text.length;
        continue;
      }
      if (/\d/.test(c)) { const n = /\d[\w.]*/y; n.lastIndex = i; n.exec(s); i = n.lastIndex; lastWord = ''; lastPunct = 'num'; continue; }
      if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') depth = Math.max(0, depth - 1);
      lastPunct = c === '.' ? '.' : c === '@' ? '@' : c; lastWord = c === '.' ? lastWord : '';
      i++;
    }
  }
  return words;
}

const EMPTY: ReadonlySet<string> = new Set();
const indentOf = (s: string) => /^[ \t]*/.exec(s)![0].replace(/\t/g, '    ').length;

/** Pylance-like semantic tokens for a Python document. */
export function classifyPython(lines: readonly string[]): SimToken[] {
  const words = lex(lines);
  const userFns = new Set<string>(); const userClasses = new Set<string>(); const modules = new Set<string>();
  const fromImported = new Set<string>(); // `from m import x`: Pylance knows what x is; guessed from use below
  const scopes: FnScope[] = [];

  // Pass 1: definitions, imports and each function's parameters.
  for (let w = 0; w < words.length; w++) {
    const x = words[w];
    if (x.prev === 'def') {
      userFns.add(x.text);
      const params = new Set<string>();
      for (let k = w + 1; k < words.length && words[k].line >= x.line; k++) {
        const p = words[k];
        if (p.depth === 0 && p.line > x.line) break;
        if (p.depth === 1 && (p.prevPunct === '(' || p.prevPunct === ',' || p.prevPunct === '*') && p.prev === '') params.add(p.text);
        if (p.depth === 0 && p.line === x.line && p.char > x.char + x.text.length && p.prevPunct === ')') break;
      }
      const indent = indentOf(lines[x.line]);
      let endLine = lines.length;
      for (let l = x.line + 1; l < lines.length; l++) {
        const t = lines[l].trim();
        if (t === '' || t.startsWith('#')) continue;
        if (indentOf(lines[l]) <= indent) { endLine = l; break; }
      }
      scopes.push({ indent, params, startLine: x.line, endLine });
    } else if (x.prev === 'class') userClasses.add(x.text);
    else if (x.prev === 'import' || (x.prev === 'as' && words.some((y) => y.line === x.line && y.text === 'import'))) {
      const fromLine = words.some((y) => y.line === x.line && y.text === 'from');
      if (!fromLine) modules.add(x.text); else fromImported.add(x.text);
    } else if (x.prev === 'from') modules.add(x.text);
  }

  // Parameters visible on each line (inside the body of the function that declares them).
  const paramLines: Array<Set<string> | undefined> = [];
  for (const sc of scopes) {
    for (let l = sc.startLine; l < sc.endLine; l++) {
      const set = (paramLines[l] ??= new Set<string>());
      for (const p of sc.params) set.add(p);
    }
  }
  const paramsAt = (line: number): ReadonlySet<string> => paramLines[line] ?? EMPTY;

  // Pass 2: classify every name.
  const out: SimToken[] = [];
  for (let w = 0; w < words.length; w++) {
    const x = words[w];
    if (KEYWORDS.has(x.text)) continue;
    const call = x.next.startsWith('(');
    const tok = (type: string, mods: string[] = []) => out.push({ line: x.line, char: x.char, len: x.text.length, type, mods });
    if (x.prev === 'def') { tok(x.text.startsWith('__') && x.text.endsWith('__') ? 'magicFunction' : 'function', ['declaration']); continue; }
    if (x.prev === 'class') { tok('class', ['declaration']); continue; }
    if (x.prevPunct === '@') { tok('function', ['decorator']); continue; }
    if (x.prevPunct === '.') { tok(call ? 'method' : 'property'); continue; }
    if (modules.has(x.text) && !paramsAt(x.line).has(x.text)) { tok('module'); continue; }
    const fn = scopes.find((s) => s.startLine === x.line && s.params.has(x.text) && x.depth >= 1);
    if (fn) { tok(x.text === 'self' ? 'selfParameter' : x.text === 'cls' ? 'clsParameter' : 'parameter', ['declaration']); continue; }
    if (x.depth > 0 && x.next.startsWith('=') && !x.next.startsWith('==') && (x.prevPunct === '(' || x.prevPunct === ',')) { tok('parameter', ['keywordArgument']); continue; }
    if (paramsAt(x.line).has(x.text)) { tok(x.text === 'self' ? 'selfParameter' : x.text === 'cls' ? 'clsParameter' : 'parameter'); continue; }
    if (userClasses.has(x.text)) { tok('class'); continue; }
    if (userFns.has(x.text)) { tok('function'); continue; }
    if (fromImported.has(x.text)) { tok(/^[A-Z]/.test(x.text) ? 'class' : call || x.prev === 'import' ? 'function' : 'variable'); continue; }
    if (BUILTIN_CLASSES.has(x.text)) { tok('class', ['builtin']); continue; }
    if (BUILTIN_FUNCTIONS.has(x.text)) { tok('function', ['builtin']); continue; }
    tok('variable');
  }
  return out;
}
