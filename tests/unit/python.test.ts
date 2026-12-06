import { describe, expect, it } from 'vitest';
import {
  checkExpression, checkIdentifier, checkStringText, PYTHON_BUILTINS, PYTHON_KEYWORDS, pythonStringContent,
} from '../../shared/src';

const sev = (name: string) => checkIdentifier(name, 'f', 'name').map((i) => i.severity);

describe('checkIdentifier', () => {
  it('accepts ordinary identifiers', () => {
    for (const n of ['x', '_x', 'total_2', 'A', '__init__', 'a'.repeat(64)]) expect(checkIdentifier(n, 'f', 'name')).toEqual([]);
  });
  it('rejects empty', () => expect(sev('')).toEqual(['error']));
  it('rejects longer than 64', () => expect(sev('a'.repeat(65))).toEqual(['error']));
  it('rejects leading digit with the start-letter message', () => {
    const [i] = checkIdentifier('1abc', 'f', 'name');
    expect(i.severity).toBe('error');
    expect(i.message).toMatch(/start with a letter or underscore/);
  });
  it('rejects spaces, hyphens, punctuation and non-ASCII', () => {
    for (const n of ['a b', 'a-b', 'a.b', 'a(b)', 'é', 'naïve', 'a\n', ' a', 'a;b', '$x']) expect(sev(n)).toEqual(['error']);
  });
  it('rejects every keyword as an error', () => {
    for (const k of PYTHON_KEYWORDS) expect(sev(k), k).toEqual(['error']);
    expect(PYTHON_KEYWORDS.size).toBe(35);
  });
  it('warns (not errors) on built-in shadowing', () => {
    for (const b of ['list', 'print', 'input', 'str', 'sum', 'max', 'min', 'len', 'id', 'type']) expect(sev(b), b).toEqual(['warning']);
    for (const b of PYTHON_BUILTINS) expect(sev(b), b).toEqual(['warning']);
  });
  it('does not treat non-keyword near-matches as keywords', () => {
    for (const n of ['Class', 'IF', 'none', 'true', 'class_', '_class']) expect(sev(n), n).toEqual([]);
  });
  it('reports the supplied field', () => expect(checkIdentifier('', 'params.2.name', 'x')[0].field).toBe('params.2.name'));
});

describe('checkExpression', () => {
  const req = { required: true };
  it('required empty/whitespace is an error; optional empty is fine', () => {
    expect(checkExpression('', 'f', 'cond', req)).toHaveLength(1);
    expect(checkExpression('   ', 'f', 'cond', req)).toHaveLength(1);
    expect(checkExpression('  ', 'f', 'cond', { required: false })).toEqual([]);
  });
  it('rejects newlines and control characters', () => {
    expect(checkExpression('a\nb', 'f', 'c', req)[0].message).toMatch(/one line/);
    expect(checkExpression('a\rb', 'f', 'c', req)[0].message).toMatch(/one line/);
    expect(checkExpression('a\u0000b', 'f', 'c', req)[0].message).toMatch(/control/);
    expect(checkExpression('a\u001bb', 'f', 'c', req)[0].message).toMatch(/control/);
    expect(checkExpression('a\u007fb', 'f', 'c', req)[0].message).toMatch(/control/);
  });
  it('allows tabs', () => expect(checkExpression('a\t+ b', 'f', 'c', req)).toEqual([]));
  it('enforces max length (default 200)', () => {
    expect(checkExpression('x'.repeat(200), 'f', 'c', req)).toEqual([]);
    expect(checkExpression('x'.repeat(201), 'f', 'c', req)).toHaveLength(1);
    expect(checkExpression('x'.repeat(11), 'f', 'c', { required: true, maxLength: 10 })).toHaveLength(1);
  });
  it('trailing colon only rejected when asked', () => {
    expect(checkExpression('x > 1:', 'f', 'c', { required: true, noTrailingColon: true })).toHaveLength(1);
    expect(checkExpression('x > 1:  ', 'f', 'c', { required: true, noTrailingColon: true })).toHaveLength(1);
    expect(checkExpression('x > 1:', 'f', 'c', req)).toEqual([]);
    expect(checkExpression('d[1:2]', 'f', 'c', { required: true, noTrailingColon: true })).toEqual([]);
  });
});

describe('checkStringText / pythonStringContent', () => {
  it('rejects newline, control chars, overlength', () => {
    expect(checkStringText('a\nb', 'f', 'm')).toHaveLength(1);
    expect(checkStringText('a\u0000', 'f', 'm')).toHaveLength(1);
    expect(checkStringText('x'.repeat(201), 'f', 'm')).toHaveLength(1);
    expect(checkStringText('x'.repeat(5), 'f', 'm', 4)).toHaveLength(1);
  });
  it('accepts empty, quotes, backslashes, braces', () => {
    for (const t of ['', 'say "hi"', "it's", 'C:\dir', '{x}', '$5']) expect(checkStringText(t, 'f', 'm')).toEqual([]);
  });
  it('escapes backslash then double quote', () => {
    expect(pythonStringContent('a"b')).toBe('a\\"b');
    expect(pythonStringContent('a\\b')).toBe('a\\\\b');
    expect(pythonStringContent('\\"')).toBe('\\\\\\"');
    expect(pythonStringContent("it's")).toBe("it's");
  });
});
