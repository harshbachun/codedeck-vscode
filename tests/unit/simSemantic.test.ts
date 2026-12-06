// The simulator's Pylance-like name classification (tests/sim/semantic.ts).
import { describe, expect, it } from 'vitest';
import { classifyPython, type SimToken } from '../sim/semantic';

const kinds = (src: string) => {
  const lines = src.split('\n');
  return classifyPython(lines).map((t: SimToken) => `${lines[t.line].slice(t.char, t.char + t.len)}:${[t.type, ...t.mods].join('.')}`);
};

describe('classifyPython', () => {
  it('builtins: functions vs classes (as typeshed has them)', () => {
    expect(kinds('n = int(input("How many? "))\nprint(len(range(n)))')).toEqual([
      'n:variable', 'int:class.builtin', 'input:function.builtin', 'print:function.builtin', 'len:function.builtin', 'range:class.builtin', 'n:variable',
    ]);
  });
  it('definitions, parameters in their own body only, and calls', () => {
    const src = 'def calculate_average(numbers, extra=0):\n    return sum(numbers) / len(numbers)\nnumbers = [1]\nprint(calculate_average(numbers))';
    expect(kinds(src)).toEqual([
      'calculate_average:function.declaration', 'numbers:parameter.declaration', 'extra:parameter.declaration',
      'sum:function.builtin', 'numbers:parameter', 'len:function.builtin', 'numbers:parameter',
      'numbers:variable', 'print:function.builtin', 'calculate_average:function', 'numbers:variable',
    ]);
  });
  it('classes, self, methods, attributes, keyword arguments and decorators', () => {
    const src = 'class Student:\n    @staticmethod\n    def make(self, name: str):\n        self.name = name.strip()\nStudent.make(None, name="Ana")';
    expect(kinds(src)).toEqual([
      'Student:class.declaration', 'staticmethod:function.decorator', 'make:function.declaration',
      'self:selfParameter.declaration', 'name:parameter.declaration', 'str:class.builtin',
      'self:selfParameter', 'name:property', 'name:parameter', 'strip:method',
      'Student:class', 'make:method', 'name:parameter.keywordArgument',
    ]);
  });
  it('imports are modules; names inside strings and comments are skipped', () => {
    const src = 'import math as m\nfrom random import randint\nx = m.sqrt(randint(1, 9))  # print(x)\ns = "len(x) " + f"{x}"\nt = """\nprint(no)\n"""';
    expect(kinds(src)).toEqual([
      'math:module', 'm:module', 'random:module', 'randint:function',
      'x:variable', 'm:module', 'sqrt:method', 'randint:function', 's:variable', 't:variable',
    ]);
  });
  it('keywords and literals are left to the grammar; unicode names work', () => {
    expect(kinds('if True and not None:\n    tür_sayısı = 3\n    名前 = "テスト"')).toEqual(['tür_sayısı:variable', '名前:variable']);
  });
  it('positions are UTF-16 offsets on the right line', () => {
    const lines = ['x = "👋"; y = 1'];
    const y = classifyPython(lines).find((t) => t.char === lines[0].indexOf('y'));
    expect(y).toMatchObject({ line: 0, len: 1, type: 'variable' });
  });
  it('handles a long file quickly', () => {
    const lines: string[] = [];
    for (let i = 0; i < 300; i++) lines.push(`def f${i}(a, b):`, '    total = a + b', '    return total', '');
    const t0 = performance.now();
    const toks = classifyPython(lines);
    expect(performance.now() - t0).toBeLessThan(500);
    expect(toks.filter((t) => t.type === 'parameter' && t.mods.length === 0)).toHaveLength(600);
  });
});
