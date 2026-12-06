import { describe, expect, it } from 'vitest';
import {
  indentUnit, leadingWhitespace, normaliseInsertLineText, opensBlock, planInsertion, stripComment,
} from '../../shared/src';

const SP = { insertSpaces: true, tabSize: 4 };
const TAB = { insertSpaces: false, tabSize: 4 };

describe('indentUnit', () => {
  it('spaces by tabSize, clamped 1..8; tab when not insertSpaces', () => {
    expect(indentUnit(SP)).toBe('    ');
    expect(indentUnit({ insertSpaces: true, tabSize: 2 })).toBe('  ');
    expect(indentUnit({ insertSpaces: true, tabSize: 0 })).toBe(' ');
    expect(indentUnit({ insertSpaces: true, tabSize: 99 })).toBe(' '.repeat(8));
    expect(indentUnit(TAB)).toBe('\t');
  });
});

describe('leadingWhitespace / stripComment / opensBlock', () => {
  it('leadingWhitespace takes spaces and tabs only', () => {
    expect(leadingWhitespace('  \t x')).toBe('  \t ');
    expect(leadingWhitespace('x')).toBe('');
    expect(leadingWhitespace('')).toBe('');
  });
  it('stripComment ignores # inside strings', () => {
    expect(stripComment('x = 1  # note')).toBe('x = 1  ');
    expect(stripComment('s = "a # b"  # c')).toBe('s = "a # b"  ');
    expect(stripComment("s = 'a # b'")).toBe("s = 'a # b'");
    expect(stripComment('s = "a\\"#b"')).toBe('s = "a\\"#b"');
  });
  it('opensBlock', () => {
    for (const l of ['if x:', 'def f():', 'else:', 'if x:   ', 'if x:  # why', 'if s == "#":', "while True:\t"]) expect(opensBlock(l), l).toBe(true);
    for (const l of ['x = 1  # note:', 'x = "a:"', 'print(1)', '', '# comment:', 'd = {1: 2}']) expect(opensBlock(l), l).toBe(false);
  });
});

describe('planInsertion', () => {
  it('first line of empty document', () => {
    expect(planInsertion([''], 0, SP)).toEqual({ mode: 'replaceLine', line: 0, baseIndent: '' });
    expect(planInsertion([], 0, SP)).toEqual({ mode: 'replaceLine', line: 0, baseIndent: '' });
  });
  it('first line with code -> new line below, no indent', () => {
    expect(planInsertion(['x = 1'], 0, SP)).toEqual({ mode: 'newLineBelow', line: 0, baseIndent: '' });
  });
  it('whitespace-only line keeps its own indentation', () => {
    expect(planInsertion(['def f():', '        '], 1, SP)).toEqual({ mode: 'replaceLine', line: 1, baseIndent: '        ' });
    expect(planInsertion(['if x:', '\t'], 1, TAB)).toEqual({ mode: 'replaceLine', line: 1, baseIndent: '\t' });
  });
  it('empty line after a colon line gets +1 unit', () => {
    expect(planInsertion(['def f():', ''], 1, SP).baseIndent).toBe('    ');
    expect(planInsertion(['def f():', ''], 1, TAB).baseIndent).toBe('\t');
    expect(planInsertion(['  def f():', ''], 1, { insertSpaces: true, tabSize: 2 }).baseIndent).toBe('    ');
  });
  it('empty line after a normal line keeps that indentation', () => {
    expect(planInsertion(['def f():', '    x = 1', ''], 2, SP).baseIndent).toBe('    ');
  });
  it('empty line skips blank lines above to find the previous code line', () => {
    expect(planInsertion(['def f():', '    x = 1', '', '   ', ''], 4, SP).baseIndent).toBe('    ');
  });
  it('empty line at top-level after top-level code stays at column 0', () => {
    expect(planInsertion(['x = 1', ''], 1, SP)).toEqual({ mode: 'replaceLine', line: 1, baseIndent: '' });
  });
  it('code line ending in colon -> below, +1 unit', () => {
    expect(planInsertion(['if x:'], 0, SP)).toEqual({ mode: 'newLineBelow', line: 0, baseIndent: '    ' });
    expect(planInsertion(['    if x:'], 0, SP).baseIndent).toBe('        ');
  });
  it('code line with colon inside a comment or string does not add a unit', () => {
    expect(planInsertion(['    x = 1  # todo:'], 0, SP).baseIndent).toBe('    ');
    expect(planInsertion(['    s = "a:"'], 0, SP).baseIndent).toBe('    ');
  });
  it('colon line whose comment contains # or quotes', () => {
    expect(planInsertion(['if x:  # see "a" and #b'], 0, SP).baseIndent).toBe('    ');
    expect(planInsertion(['if s == "#":'], 0, SP).baseIndent).toBe('    ');
  });
  it('tab-indented code', () => {
    expect(planInsertion(['def f():', '\tx = 1'], 1, TAB).baseIndent).toBe('\t');
    expect(planInsertion(['def f():', '\tif x:'], 1, TAB).baseIndent).toBe('\t\t');
  });
  it('tab-indented file but spaces style: keeps existing whitespace, adds a space unit', () => {
    expect(planInsertion(['\tif x:'], 0, SP).baseIndent).toBe('\t    ');
  });
  it('deep nesting', () => {
    const lines = ['def f():', '    for a in b:', '        while c:', '            if d:'];
    expect(planInsertion(lines, 3, SP).baseIndent).toBe(' '.repeat(16));
    expect(planInsertion([...lines, ''], 4, SP)).toEqual({ mode: 'replaceLine', line: 4, baseIndent: ' '.repeat(16) });
  });
  it('windows-style trailing carriage return is not required to be handled but must not crash', () => {
    expect(() => planInsertion(['if x:\r', ''], 1, SP)).not.toThrow();
  });
  it('rejects out-of-range cursor lines', () => {
    expect(() => planInsertion(['a'], -1, SP)).toThrow(RangeError);
    expect(() => planInsertion(['a'], 1, SP)).toThrow(RangeError);
    expect(() => planInsertion([], 1, SP)).toThrow(RangeError);
  });
});

describe('normaliseInsertLineText', () => {
  it('trims leading and trailing spaces/tabs only', () => {
    expect(normaliseInsertLineText('   x = 1  ')).toBe('x = 1');
    expect(normaliseInsertLineText('\t\tx\t')).toBe('x');
    expect(normaliseInsertLineText('   ')).toBe('');
    expect(normaliseInsertLineText('a  b')).toBe('a  b');
  });
});
