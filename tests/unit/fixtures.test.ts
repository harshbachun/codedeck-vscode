// The simulator's break-ui fixtures (docs/DESIGN_STUDIO.md section 4): plausible worst cases inside the course limits.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIXTURE_NAMES } from '../sim/studioRoutes';

const dir = path.join(process.cwd(), 'tests', 'sim', 'fixtures');
const read = (n: string) => fs.readFileSync(path.join(dir, `${n}.py`), 'utf8');
const names = ['worst-case', 'long-file', 'one-line', 'empty'] as const;

describe('fixture files', () => {
  it('exist for every non-demo fixture name', () => {
    for (const n of FIXTURE_NAMES) if (n !== 'demo') expect(fs.existsSync(path.join(dir, `${n}.py`)), n).toBe(true);
    expect([...FIXTURE_NAMES]).toEqual(['demo', 'worst-case', 'long-file', 'one-line', 'empty']);
  });
  it('empty.py is 0 bytes and one-line.py is one line', () => {
    expect(fs.statSync(path.join(dir, 'empty.py')).size).toBe(0);
    expect(read('one-line').replace(/\n$/, '').split('\n')).toHaveLength(1);
    expect(read('one-line').trim().length).toBeGreaterThan(0);
  });
  it('long-file.py is about 1,500 realistic lines', () => {
    const lines = read('long-file').split('\n');
    expect(lines.length).toBeGreaterThanOrEqual(1400);
    expect(lines.length).toBeLessThanOrEqual(1600);
    expect(lines.filter((l) => l.startsWith('def ')).length).toBeGreaterThan(50);
    expect(lines.filter((l) => l.startsWith('#')).length).toBeGreaterThan(20);
  });
  it('worst-case.py has every awkward shape', () => {
    const text = read('worst-case');
    const lines = text.split('\n');
    expect(lines.some((l) => [...l].length === 160)).toBe(true);
    expect(/^[^\x00-\x7f]\S*\s*=|^\S*[^\x00-\x7f]\S*\s*=/m.test(text)).toBe(true); // non-Latin identifier
    expect(/["'][^"'\n]*\p{Extended_Pictographic}[^"'\n]*["']/u.test(text)).toBe(true); // emoji in a string
    const depth = Math.max(...lines.filter((l) => l.trim()).map((l) => (l.length - l.trimStart().length) / 4));
    expect(depth).toBeGreaterThanOrEqual(8);
    expect(/["'][^"'\n]*\t[^"'\n]*["']/.test(text)).toBe(true); // tab inside a string
    expect(Math.max(...lines.filter((l) => l.trimStart().startsWith('#')).map((l) => l.length))).toBeGreaterThan(200); // very long comment
  });
  it.each(names)('%s stays within the course limits (no classes, decorators, type hints, comprehensions, lambdas, string methods)', (n) => {
    const text = read(n);
    // strip string literals and comments so the checks see only code
    const code = text.split('\n').map((l) => l.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""').replace(/#.*$/, '')).join('\n');
    expect(code).not.toMatch(/^\s*class\s/m);
    expect(code).not.toMatch(/^\s*@/m);
    expect(code).not.toMatch(/\blambda\b/);
    expect(code).not.toMatch(/->/);
    expect(code).not.toMatch(/\bdef\s+\w+\([^)]*:\s*\w/); // parameter annotations
    expect(code).not.toMatch(/^\s*\w+\s*:\s*\w+\s*=/m); // annotated assignment
    expect(code).not.toMatch(/[\[({][^\]})\n]*\sfor\s+\w+\s+in\s/); // comprehensions and generators
    expect(code).not.toMatch(/"{2}\.(upper|lower|strip|lstrip|rstrip|split|join|replace|format|startswith|endswith|find|title|capitalize|count|isdigit|isalpha|center)\(/);
    expect(code).not.toMatch(/\.(upper|lower|strip|lstrip|rstrip|split|join|replace|format|startswith|endswith|title|capitalize|isdigit|isalpha)\(/);
    expect(code).not.toMatch(/\b(import|from)\s+\w/);
  });
  it.each(names)('%s uses LF line endings and valid UTF-8', (n) => {
    const buf = fs.readFileSync(path.join(dir, `${n}.py`));
    expect(buf.includes(13)).toBe(false);
    expect(new TextDecoder('utf-8', { fatal: true }).decode(buf)).toBeTypeOf('string');
  });

  const python = process.platform === 'win32' ? 'python' : 'python3';
  const have = spawnSync(python, ['--version']).status === 0;
  it.skipIf(!have).each(names)('%s compiles and long runs finish (real Python)', (n) => {
    const file = path.join(dir, `${n}.py`);
    const compile = spawnSync(python, ['-I', '-c', 'import sys; compile(open(sys.argv[1], encoding="utf-8").read(), sys.argv[1], "exec")', file], { encoding: 'utf8' });
    expect(compile.status, compile.stderr).toBe(0);
    const run = spawnSync(python, ['-I', '-X', 'utf8', file], { encoding: 'utf8', timeout: 10000, env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, input: '' });
    expect(run.status, run.stderr).toBe(0);
  });
});
