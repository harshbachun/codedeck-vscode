import { describe, expect, it } from 'vitest';
import {
  buildTemplate, escapeSnippetText, GENERATOR_KINDS, GeneratorParams, renderPreview, renderSnippet, validateGenerator,
} from '../../shared/src';

const U = '    ';
const snip = (p: GeneratorParams, base = '', unit = U) => renderSnippet(buildTemplate(p), base, unit);
const prev = (p: GeneratorParams, base = '', unit = U) => renderPreview(buildTemplate(p), base, unit);
const errs = (p: GeneratorParams) => validateGenerator(p).errors.map((e) => e.field);

describe('validateGenerator: function', () => {
  const f = (name: string, params: { name: string; default?: string }[] = []): GeneratorParams => ({ kind: 'function', name, params });
  it('accepts valid', () => expect(validateGenerator(f('add', [{ name: 'a' }, { name: 'b', default: '2' }])).ok).toBe(true));
  it('rejects bad names', () => {
    for (const n of ['', '1x', 'a b', 'def', 'é']) expect(validateGenerator(f(n)).ok, n).toBe(false);
  });
  it('warns on built-in function name but stays ok', () => {
    const r = validateGenerator(f('print'));
    expect(r.ok).toBe(true);
    expect(r.warnings).toHaveLength(1);
  });
  it('flags duplicate parameters on the later one', () => {
    const r = validateGenerator(f('f', [{ name: 'a' }, { name: 'b' }, { name: 'a' }]));
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => e.field)).toEqual(['params.2.name']);
  });
  it('requires non-default parameters before default ones', () => {
    const r = validateGenerator(f('f', [{ name: 'a', default: '1' }, { name: 'b' }]));
    expect(r.ok).toBe(false);
    expect(r.errors[0].field).toBe('params.1.name');
  });
  it('allows defaults after defaults and blank default counts as none', () => {
    expect(validateGenerator(f('f', [{ name: 'a', default: '1' }, { name: 'b', default: '2' }])).ok).toBe(true);
    expect(validateGenerator(f('f', [{ name: 'a', default: '  ' }, { name: 'b' }])).ok).toBe(true);
    expect(validateGenerator(f('f', [{ name: 'a', default: '' }, { name: 'b', default: '1' }, { name: 'c' }])).ok).toBe(false);
  });
  it('rejects a multi-line default and keyword parameter', () => {
    expect(validateGenerator(f('f', [{ name: 'a', default: '1\n2' }])).ok).toBe(false);
    expect(validateGenerator(f('f', [{ name: 'class' }])).ok).toBe(false);
  });
  it('rejects more than 12 parameters', () => {
    const many = Array.from({ length: 13 }, (_, i) => ({ name: `p${i}` }));
    expect(errs(f('f', many))).toContain('params');
    expect(validateGenerator(f('f', many.slice(0, 12))).ok).toBe(true);
  });
  it('warns when a parameter shares the function name', () => {
    const r = validateGenerator(f('f', [{ name: 'f' }]));
    expect(r.ok).toBe(true);
    expect(r.warnings.some((w) => w.field === 'name')).toBe(true);
  });
});

describe('validateGenerator: other kinds', () => {
  it('conditions: required, no colon, one line', () => {
    for (const kind of ['if', 'ifElse', 'while'] as const) {
      expect(validateGenerator({ kind, condition: '' }).ok).toBe(false);
      expect(validateGenerator({ kind, condition: 'x:' }).ok).toBe(false);
      expect(validateGenerator({ kind, condition: 'a\nb' }).ok).toBe(false);
      expect(validateGenerator({ kind, condition: 'x > 1' }).ok).toBe(true);
    }
  });
  it('ifElifElse needs 2..6 valid conditions', () => {
    expect(validateGenerator({ kind: 'ifElifElse', conditions: [], includeElse: true }).ok).toBe(false);
    expect(validateGenerator({ kind: 'ifElifElse', conditions: ['a'], includeElse: true }).ok).toBe(false);
    expect(validateGenerator({ kind: 'ifElifElse', conditions: ['a', 'b'], includeElse: false }).ok).toBe(true);
    expect(validateGenerator({ kind: 'ifElifElse', conditions: ['a', 'b', 'c', 'd', 'e', 'f'], includeElse: true }).ok).toBe(true);
    expect(validateGenerator({ kind: 'ifElifElse', conditions: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], includeElse: true }).ok).toBe(false);
    expect(errs({ kind: 'ifElifElse', conditions: ['a', ''], includeElse: true })).toEqual(['conditions.1']);
  });
  it('forRange: variable identifier, stop required, start optional', () => {
    expect(validateGenerator({ kind: 'forRange', variable: 'i', stop: '10' }).ok).toBe(true);
    expect(validateGenerator({ kind: 'forRange', variable: 'i', start: '', stop: '10' }).ok).toBe(true);
    expect(validateGenerator({ kind: 'forRange', variable: 'i', stop: '' }).ok).toBe(false);
    expect(validateGenerator({ kind: 'forRange', variable: 'for', stop: '3' }).ok).toBe(false);
    expect(validateGenerator({ kind: 'forRange', variable: 'i', start: 'a\nb', stop: '3' }).ok).toBe(false);
  });
  it('forEach: variable and sequence', () => {
    expect(validateGenerator({ kind: 'forEach', variable: 'c', sequence: 'name' }).ok).toBe(true);
    expect(validateGenerator({ kind: 'forEach', variable: 'c', sequence: '' }).ok).toBe(false);
    expect(validateGenerator({ kind: 'forEach', variable: '1c', sequence: 'x' }).ok).toBe(false);
    expect(validateGenerator({ kind: 'forEach', variable: 'c', sequence: 'x:' }).ok).toBe(false);
  });
  it('input: variable identifier; prompt one line; empty prompt ok', () => {
    expect(validateGenerator({ kind: 'input', variable: 'age', prompt: '', valueType: 'int' }).ok).toBe(true);
    expect(validateGenerator({ kind: 'input', variable: 'my age', prompt: '', valueType: 'int' }).ok).toBe(false);
    expect(validateGenerator({ kind: 'input', variable: 'a', prompt: 'x\ny', valueType: 'str' }).ok).toBe(false);
  });
  it('print: message one line, empty ok', () => {
    expect(validateGenerator({ kind: 'print', message: '', fString: false }).ok).toBe(true);
    expect(validateGenerator({ kind: 'print', message: 'a\nb', fString: false }).ok).toBe(false);
  });
  it('quick always valid', () => {
    for (const statement of ['return', 'break', 'continue', 'comment'] as const) expect(validateGenerator({ kind: 'quick', statement }).ok).toBe(true);
  });
});

describe('buildTemplate', () => {
  it('throws on invalid params', () => {
    expect(() => buildTemplate({ kind: 'if', condition: '' })).toThrow(/Invalid if/);
    expect(() => buildTemplate({ kind: 'function', name: 'def', params: [] })).toThrow();
  });
  it('covers all 10 kinds in GENERATOR_KINDS', () => expect(GENERATOR_KINDS).toHaveLength(10));
});

describe('exact snippets (4-space unit, base indent empty)', () => {
  const cases: [string, GeneratorParams, string][] = [
    ['function no params', { kind: 'function', name: 'greet', params: [] }, 'def greet():\n    $0'],
    ['function params+default', { kind: 'function', name: 'add', params: [{ name: 'a' }, { name: 'b', default: ' 2 ' }] }, 'def add(a, b=2):\n    $0'],
    ['if', { kind: 'if', condition: ' x > 1 ' }, 'if x > 1:\n    $0'],
    ['ifElse', { kind: 'ifElse', condition: 'x' }, 'if x:\n    $1\nelse:\n    $0'],
    ['ifElifElse with else', { kind: 'ifElifElse', conditions: ['a', 'b', 'c'], includeElse: true }, 'if a:\n    $1\nelif b:\n    $2\nelif c:\n    $3\nelse:\n    $0'],
    ['ifElifElse without else', { kind: 'ifElifElse', conditions: ['a', 'b'], includeElse: false }, 'if a:\n    $1\nelif b:\n    $0'],
    ['while', { kind: 'while', condition: 'n < 3' }, 'while n < 3:\n    $0'],
    ['forRange stop only', { kind: 'forRange', variable: 'i', stop: '5' }, 'for i in range(5):\n    $0'],
    ['forRange start+stop', { kind: 'forRange', variable: 'i', start: '1', stop: '5' }, 'for i in range(1, 5):\n    $0'],
    ['forRange blank start', { kind: 'forRange', variable: 'i', start: '  ', stop: '5' }, 'for i in range(5):\n    $0'],
    ['forEach', { kind: 'forEach', variable: 'c', sequence: 'name' }, 'for c in name:\n    $0'],
    ['input str', { kind: 'input', variable: 'name', prompt: 'Name: ', valueType: 'str' }, 'name = input("Name: ")$0'],
    ['input int', { kind: 'input', variable: 'age', prompt: 'Age: ', valueType: 'int' }, 'age = int(input("Age: "))$0'],
    ['input float', { kind: 'input', variable: 'x', prompt: 'x', valueType: 'float' }, 'x = float(input("x"))$0'],
    ['input no prompt', { kind: 'input', variable: 'x', prompt: '', valueType: 'str' }, 'x = input()$0'],
    ['print', { kind: 'print', message: 'Hello', fString: false }, 'print("Hello")$0'],
    ['print f-string', { kind: 'print', message: 'Hi', fString: true }, 'print(f"Hi")$0'],
    ['print empty', { kind: 'print', message: '', fString: false }, 'print()$0'],
    ['quick return', { kind: 'quick', statement: 'return' }, 'return $0'],
    ['quick break', { kind: 'quick', statement: 'break' }, 'break$0'],
    ['quick continue', { kind: 'quick', statement: 'continue' }, 'continue$0'],
    ['quick comment', { kind: 'quick', statement: 'comment' }, '# $0'],
  ];
  for (const [name, params, expected] of cases) it(name, () => expect(snip(params)).toBe(expected));

  it('applies base indent to every line and tab unit', () => {
    expect(snip({ kind: 'ifElse', condition: 'x' }, '        ')).toBe('        if x:\n            $1\n        else:\n            $0');
    expect(snip({ kind: 'if', condition: 'x' }, '\t', '\t')).toBe('\tif x:\n\t\t$0');
  });
});

describe('snippet escaping', () => {
  it('escapeSnippetText escapes backslash, dollar, close-brace only', () => {
    expect(escapeSnippetText('a$b}c\\d')).toBe('a\\$b\\}c\\\\d');
    expect(escapeSnippetText('{x}')).toBe('{x\\}');
    expect(escapeSnippetText('plain "q" \'s\'')).toBe('plain "q" \'s\'');
    expect(escapeSnippetText('$1 ${2:x}')).toBe('\\$1 \\${2:x\\}');
  });
  it('dollar in a condition cannot create a tab stop', () => {
    expect(snip({ kind: 'if', condition: 's == "$1"' })).toBe('if s == "\\$1":\n    $0');
  });
  it('close brace in a condition is escaped', () => {
    expect(snip({ kind: 'if', condition: 'd == {}' })).toBe('if d == {\\}:\n    $0');
  });
  it('print f-string braces are escaped for the snippet but literal in the preview', () => {
    const p: GeneratorParams = { kind: 'print', message: 'Total: {total}', fString: true };
    expect(snip(p)).toBe('print(f"Total: {total\\}")$0');
    expect(prev(p).text).toBe('print(f"Total: {total}")');
  });
  it('quotes and backslashes: Python-escaped first, then snippet-escaped', () => {
    const p: GeneratorParams = { kind: 'input', variable: 'x', prompt: 'say "hi" \\ $5 }', valueType: 'str' };
    expect(snip(p)).toBe(String.raw`x = input("say \\"hi\\" \\\\ \$5 \}")$0`);
    expect(prev(p).text).toBe(String.raw`x = input("say \"hi\" \\ $5 }")`);
  });
  it('single quotes in strings need no escaping', () => {
    expect(snip({ kind: 'print', message: "it's", fString: false })).toBe(`print("it's")$0`);
  });
  it('quick comment text never contains an unescaped dollar other than the stop', () => {
    expect(snip({ kind: 'quick', statement: 'comment' }).match(/\$/g)).toHaveLength(1);
  });
});

describe('renderPreview', () => {
  it('text equals snippet with stops removed (no special chars)', () => {
    const all: GeneratorParams[] = [
      { kind: 'function', name: 'f', params: [{ name: 'a', default: '1' }] },
      { kind: 'ifElifElse', conditions: ['a', 'b', 'c'], includeElse: true },
      { kind: 'forRange', variable: 'i', start: '1', stop: '9' },
      { kind: 'input', variable: 'n', prompt: 'N: ', valueType: 'int' },
      { kind: 'quick', statement: 'return' },
    ];
    for (const p of all) expect(prev(p, '    ').text).toBe(snip(p, '    ').replace(/\$\d/g, ''));
  });
  it('cursor lands on first tab stop ($1 before $0)', () => {
    const p = prev({ kind: 'ifElse', condition: 'x' });
    expect(p.cursor).toEqual({ line: 1, character: 4 });
    expect(p.stops.map((s) => s.stop)).toEqual([1, 0]);
    expect(p.stops[1]).toEqual({ stop: 0, line: 3, character: 4 });
  });
  it('orders $1,$2,$3 then $0 for if/elif/else', () => {
    const p = prev({ kind: 'ifElifElse', conditions: ['a', 'b', 'c'], includeElse: true });
    expect(p.stops.map((s) => s.stop)).toEqual([1, 2, 3, 0]);
  });
  it('end-of-line stops: character is after the text', () => {
    const p = prev({ kind: 'print', message: 'hi', fString: false }, '  ');
    expect(p.cursor).toEqual({ line: 0, character: '  print("hi")'.length });
  });
  it('quick comment cursor after "# "', () => expect(prev({ kind: 'quick', statement: 'comment' }).cursor).toEqual({ line: 0, character: 2 }));
  it('base indent offsets stop characters', () => {
    expect(prev({ kind: 'if', condition: 'x' }, '        ').cursor).toEqual({ line: 1, character: 12 });
    expect(prev({ kind: 'if', condition: 'x' }, '\t', '\t').cursor).toEqual({ line: 1, character: 2 });
  });
});
