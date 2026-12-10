import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as tm from 'vscode-textmate';
import * as onig from 'vscode-oniguruma';
import {
  composeLine, decodeSemantic, diffLines, matchScore, Palette, parseSelector, resolveSemantic, shiftTokens, type SemTok,
} from '../../extension/src/editor/paintCore';
import { paintRuns, runClass, shiftPaint } from '../../dashboard/src/paint';
import type { PaintLine } from '../../shared/src';

describe('semantic selectors', () => {
  it('parses type, modifiers and language', () => {
    expect(parseSelector('variable.readonly:python')).toEqual({ type: 'variable', mods: ['readonly'], lang: 'python' });
    expect(parseSelector('*.invalid')).toEqual({ type: '*', mods: ['invalid'], lang: undefined });
  });
  it('scores like VS Code: modifiers beat bare types, super types score lower', () => {
    const h = ['selfParameter', 'parameter'];
    expect(matchScore(parseSelector('parameter'), h, [], 'python')).toBe(99);
    expect(matchScore(parseSelector('selfParameter'), h, [], 'python')).toBe(100);
    expect(matchScore(parseSelector('selfParameter:python'), h, [], 'python')).toBe(110);
    expect(matchScore(parseSelector('selfParameter:java'), h, [], 'python')).toBe(-1);
    expect(matchScore(parseSelector('variable.readonly'), ['variable'], ['declaration'], 'python')).toBe(-1);
    expect(matchScore(parseSelector('variable.readonly'), ['variable'], ['readonly'], 'python')).toBe(200);
  });
  it('picks the best rule per property', () => {
    const rules = [
      { ...parseSelector('variable'), style: { fg: '#111111' } },
      { ...parseSelector('variable.readonly'), style: { fg: '#222222' } },
      { ...parseSelector('*.deprecated'), style: { font: 8 } },
    ];
    expect(resolveSemantic(rules, ['variable'], [], 'python')).toEqual({ fg: '#111111', font: undefined });
    expect(resolveSemantic(rules, ['variable'], ['readonly', 'deprecated'], 'python')).toEqual({ fg: '#222222', font: 8 });
    expect(resolveSemantic(rules, ['function'], [], 'python')).toBeNull();
  });
});

describe('semantic token data', () => {
  it('decodes relative positions and drops unstyled tokens', () => {
    const data = new Uint32Array([0, 4, 3, 1, 0, 0, 5, 2, 0, 0, 2, 1, 6, 1, 0]);
    expect(decodeSemantic(data, (t) => (t === 0 ? -1 : 7))).toEqual([
      { line: 0, char: 4, len: 3, style: 7 },
      { line: 2, char: 1, len: 6, style: 7 },
    ]);
  });
  it('moves tokens through edits, grows a token typed into, drops a token cut through', () => {
    const toks: SemTok[] = [{ line: 0, char: 0, len: 5, style: 1 }, { line: 0, char: 8, len: 3, style: 2 }, { line: 3, char: 2, len: 4, style: 3 }];
    // Type "s" at the end of the first token ("count" -> "counts").
    expect(shiftTokens(toks, [{ startLine: 0, startCharacter: 5, endLine: 0, endCharacter: 5, text: 's' }])).toEqual([
      { line: 0, char: 0, len: 6, style: 1 }, { line: 0, char: 9, len: 3, style: 2 }, { line: 3, char: 2, len: 4, style: 3 },
    ]);
    // Typing "(" after a token does not extend it.
    expect(shiftTokens(toks, [{ startLine: 0, startCharacter: 5, endLine: 0, endCharacter: 5, text: '(' }])[0]).toEqual({ line: 0, char: 0, len: 5, style: 1 });
    // A new line inserted above line 3 shifts it down.
    expect(shiftTokens(toks, [{ startLine: 1, startCharacter: 0, endLine: 1, endCharacter: 0, text: 'x = 1\n' }])[2]).toEqual({ line: 4, char: 2, len: 4, style: 3 });
    // Deleting across the middle token drops it.
    expect(shiftTokens(toks, [{ startLine: 0, startCharacter: 7, endLine: 0, endCharacter: 10, text: '' }]).map((t) => t.style)).toEqual([1, 3]);
  });
});

describe('composeLine', () => {
  const base = { tm: null, tmColor: (i: number) => i, defaultFg: 0, sem: [], semStyles: [], bracketColors: [1, 2, 3], unexpected: 9 };
  it('colours brackets by depth across lines and flags unexpected closers', () => {
    const stack: string[] = [];
    expect(composeLine({ ...base, text: 'f(a[0]' }, stack)).toEqual([1, 0, 0, 1, 1, 0, 1, 0, 0, 1, 2, 0, 1, 0, 0, 1, 2, 0]);
    expect(composeLine({ ...base, text: ')]' }, stack)).toEqual([1, 1, 0, 1, 9, 0]);
  });
  it('overlays semantic colours and run-length encodes', () => {
    const line = composeLine({ ...base, text: 'abcdef', sem: [{ line: 0, char: 2, len: 2, style: 0 }], semStyles: [{ fg: 5, font: 1 }] }, []);
    expect(line).toEqual([2, 0, 0, 2, 5, 1, 2, 0, 0]);
  });
});

describe('dashboard paint helpers', () => {
  it('cuts text into runs, unpainted tail in the editor foreground', () => {
    const runs = paintRuns('def foo', [3, 4, 2, 1, 0, 0]);
    expect(runs).toEqual([{ text: 'def', color: 4, font: 2 }, { text: ' ', color: 0, font: 0 }, { text: 'foo', color: -1, font: 0 }]);
    expect(runClass(runs[0])).toBe('p4 fb');
    expect(runClass(runs[2])).toBeUndefined();
  });
  it('keeps paint aligned with the text through edits', () => {
    const a: PaintLine = [1, 1, 0]; const b: PaintLine = [1, 2, 0]; const c: PaintLine = [1, 3, 0];
    expect(shiftPaint([a, b, c], [{ startLine: 1, startCharacter: 1, endLine: 1, endCharacter: 1, text: '\nzz\n' }])).toEqual([a, b, undefined, undefined, c]);
    expect(shiftPaint([a, b, c], [{ startLine: 0, startCharacter: 0, endLine: 1, endCharacter: 0, text: '' }])).toEqual([a, c]);
  });
  it('diffs line keys to the smallest splice', () => {
    expect(diffLines(['a', 'b', 'c'], ['a', 'x', 'y', 'c'])).toEqual({ start: 1, removed: 1, added: 2 });
    expect(diffLines(['a'], ['a'])).toEqual({ start: 1, removed: 0, added: 0 });
  });
});

// End to end with VS Code's own Python grammar and the Dark 2026 theme, when this machine has them.
const VSCODE = path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code');
function findBuiltin(rel: string): string | null {
  if (!fs.existsSync(VSCODE)) return null;
  for (const d of fs.readdirSync(VSCODE)) {
    const f = path.join(VSCODE, d, 'resources', 'app', 'extensions', rel);
    if (fs.existsSync(f)) return f;
  }
  return null;
}
const grammarFile = findBuiltin(path.join('python', 'syntaxes', 'MagicPython.tmLanguage.json'));
const themeFile = findBuiltin(path.join('theme-defaults', 'themes', '2026-dark.json'));

function loadRules(file: string): Array<{ scope: string[]; settings: { foreground?: string; fontStyle?: string } }> {
  const json = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, '')) as Record<string, unknown>;
  const base = typeof json.include === 'string' ? loadRules(path.join(path.dirname(file), json.include)) : [];
  const own = ((json.tokenColors ?? []) as Array<{ scope?: string | string[]; settings: { foreground?: string; fontStyle?: string } }>)
    .filter((r) => r.scope)
    .map((r) => ({ scope: Array.isArray(r.scope) ? r.scope : String(r.scope).split(',').map((x) => x.trim()), settings: r.settings }));
  return [...base, ...own];
}

describe.skipIf(!grammarFile || !themeFile)('real grammar + Dark 2026', () => {
  it('colours a Python line the way VS Code does (TextMate layer + brackets)', async () => {
    const wasm = fs.readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'));
    await onig.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer);
    const registry = new tm.Registry({
      onigLib: Promise.resolve({ createOnigScanner: (s: string[]) => new onig.OnigScanner(s), createOnigString: (s: string) => new onig.OnigString(s) }),
      loadGrammar: async (scope: string) => (scope === 'source.python' ? tm.parseRawGrammar(fs.readFileSync(grammarFile!, 'utf8'), grammarFile!) : null),
      theme: { name: 'Dark 2026', settings: [{ settings: { foreground: '#BBBEBF', background: '#121314' } }, ...loadRules(themeFile!)] },
    });
    const grammar = (await registry.loadGrammar('source.python'))!;
    const palette = new Palette();
    const fg = palette.idx('#BBBEBF');
    const tmColor = (id: number) => palette.idx(registry.getColorMap()[id] ?? '#BBBEBF');
    const brackets = ['#FFD700', '#DA70D6', '#179FFF'].map((c) => palette.idx(c));
    const text = 'def area(r):  # circle';
    const r = grammar.tokenizeLine2(text, tm.INITIAL);
    const line = composeLine({ text, tm: r.tokens, tmColor, defaultFg: fg, sem: [], semStyles: [], bracketColors: brackets, unexpected: palette.idx('#FF1212CC') }, []);
    const colourOf = (word: string) => {
      const at = text.indexOf(word);
      const run = paintRuns(text, line).reduce<{ pos: number; c: number }>((acc, x) => (acc.pos <= at && at < acc.pos + x.text.length && acc.c < 0 ? { pos: acc.pos, c: x.color } : { pos: acc.pos + (acc.c < 0 ? x.text.length : 0), c: acc.c }), { pos: 0, c: -1 });
      return palette.colors[run.c];
    };
    // `def` takes the theme's storage.type colour. Read it from the installed theme rather than typing it
    // in: VS Code updates change it (#569CD6 until Dec 2026, #FF7B72 since), and the painter must follow.
    const storage = loadRules(themeFile!).filter((x) => x.scope.includes('storage.type') && x.settings.foreground).pop();
    expect(colourOf('def')).toBe(storage!.settings.foreground!.toUpperCase());
    expect(colourOf('area')).toBe('#D2A8FF');
    expect(colourOf('(')).toBe('#FFD700');
    expect(colourOf('# circle')).toBe('#8B949E');
  });
});
