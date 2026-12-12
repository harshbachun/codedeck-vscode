import { describe, expect, it } from 'vitest';
import {
  applyTextChanges, byteLength, EDIT_COMMANDS, IDEMPOTENT_TYPES, LIMITS, parseClientMessage, parseGeneratorParams, TextChange,
} from '../../shared/src';

const parse = (v: unknown) => parseClientMessage(typeof v === 'string' ? v : JSON.stringify(v));
const okMsg = (v: unknown) => {
  const r = parse(v);
  if (!r.ok) throw new Error(`expected ok: ${JSON.stringify(r.error)}`);
  return r.value;
};
const code = (v: unknown) => {
  const r = parse(v);
  return r.ok ? 'OK' : r.error.code;
};
const target = { uri: 'file:///a.py', version: 3, cursorLine: 2 };
const doc = { uri: 'file:///a.py', version: 3 };
const gen = { kind: 'if', condition: 'x' };

describe('byteLength', () => {
  it('counts UTF-8 bytes', () => {
    expect(byteLength('')).toBe(0);
    expect(byteLength('abc')).toBe(3);
    expect(byteLength('é')).toBe(2); // 2-byte
    expect(byteLength('߿')).toBe(2);
    expect(byteLength('€')).toBe(3); // 3-byte
    expect(byteLength('ࠀ')).toBe(3);
    expect(byteLength('￿')).toBe(3);
    expect(byteLength('😀')).toBe(4); // surrogate pair
    expect(byteLength('aé€😀')).toBe(1 + 2 + 3 + 4);
  });
  it('lone surrogates count as 3 bytes (U+FFFD) and agree with Buffer', () => {
    for (const s of ['\ud800', '\udc00', 'a\ud800', '\ud800a', '\udc00\ud800', '\ud83d😀']) {
      expect(byteLength(s), JSON.stringify(s)).toBe(Buffer.byteLength(s, 'utf8'));
    }
    expect(byteLength('\ud800')).toBe(3);
    expect(byteLength('\udc00')).toBe(3);
  });
  it('matches Buffer.byteLength for mixed text', () => {
    const s = 'xé中😀 y€'.repeat(50);
    expect(byteLength(s)).toBe(Buffer.byteLength(s, 'utf8'));
  });
});

describe('parseClientMessage: size by UTF-8 bytes', () => {
  const mk = (n: number, ch: string) =>
    JSON.stringify({ type: 'context.request', reqId: 'r', pad: ch.repeat(n) });
  it('rejects a message under the char limit but over the byte limit', () => {
    // 3 bytes per char: 25000 chars = 75000 bytes > 65536, but 25000 chars < 65536
    const raw = mk(25000, '€');
    expect(raw.length).toBeLessThan(LIMITS.maxMessageBytes);
    expect(byteLength(raw)).toBeGreaterThan(LIMITS.maxMessageBytes);
    const r = parseClientMessage(raw);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('TOO_LARGE');
  });
  it('rejects 4-byte characters that exceed the byte limit', () => {
    const raw = mk(17000, '😀'); // 17000 pairs = 68000 bytes; 34000 UTF-16 units
    expect(raw.length).toBeLessThan(LIMITS.maxMessageBytes);
    const r = parseClientMessage(raw);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('TOO_LARGE');
  });
  it('boundary: exactly at the byte limit passes the size check, one byte over fails', () => {
    const base = JSON.stringify({ type: 'context.request', reqId: 'r', pad: '' });
    const fill = LIMITS.maxMessageBytes - byteLength(base);
    const at = parseClientMessage(JSON.stringify({ type: 'context.request', reqId: 'r', pad: 'a'.repeat(fill) }));
    // extra field "pad" is rejected as INVALID_MESSAGE, but it must not be TOO_LARGE
    expect(at.ok ? 'OK' : at.error.code).not.toBe('TOO_LARGE');
    const over = parseClientMessage(JSON.stringify({ type: 'context.request', reqId: 'r', pad: 'a'.repeat(fill + 1) }));
    expect(over.ok ? 'OK' : over.error.code).toBe('TOO_LARGE');
  });
});

describe('constants', () => {
  it('limits and sets', () => {
    expect(LIMITS.maxMessageBytes).toBe(65536);
    expect(LIMITS.maxReqIdLength).toBe(64);
    expect([...EDIT_COMMANDS]).toEqual(['undo', 'redo', 'indent', 'outdent', 'deleteLine', 'nextField', 'save']);
    expect([...IDEMPOTENT_TYPES].sort()).toEqual(['edit.command', 'edit.generate', 'edit.insertLine', 'run.start']);
  });
});

describe('parseClientMessage: valid messages', () => {
  it('auth', () => expect(okMsg({ type: 'auth', token: 't' })).toEqual({ type: 'auth', token: 't' }));
  it('ping', () => expect(okMsg({ type: 'ping' })).toEqual({ type: 'ping' }));
  it('context.request', () => expect(okMsg({ type: 'context.request', reqId: 'r-1_A' })).toEqual({ type: 'context.request', reqId: 'r-1_A' }));
  it('edit.generate', () => expect(okMsg({ type: 'edit.generate', reqId: 'r1', target, params: gen })).toEqual({ type: 'edit.generate', reqId: 'r1', target, params: gen }));
  it('edit.insertLine', () => expect(okMsg({ type: 'edit.insertLine', reqId: 'r1', target, text: 'x = 1' })).toEqual({ type: 'edit.insertLine', reqId: 'r1', target, text: 'x = 1' }));
  it('edit.insertLine allows tab and empty text (extension rejects empty after normalising)', () => {
    expect(code({ type: 'edit.insertLine', reqId: 'r1', target, text: 'a\tb' })).toBe('OK');
    expect(code({ type: 'edit.insertLine', reqId: 'r1', target, text: '' })).toBe('OK');
  });
  it('edit.command for every command', () => {
    for (const command of EDIT_COMMANDS) expect(okMsg({ type: 'edit.command', reqId: 'r1', target: doc, command })).toMatchObject({ command });
  });
  it('cursor.set', () => expect(okMsg({ type: 'cursor.set', reqId: 'r1', target: doc, line: 0 })).toMatchObject({ line: 0 }));
  it('editor.open', () => {
    expect(okMsg({ type: 'editor.open', reqId: 'r1', uri: 'file:///c%3A/w/a.py' })).toEqual({ type: 'editor.open', reqId: 'r1', uri: 'file:///c%3A/w/a.py' });
    expect(code({ type: 'editor.open', reqId: 'r1', uri: '' })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'editor.open', reqId: 'r1', uri: 7 })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'editor.open', reqId: 'r1' })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'editor.open', uri: 'file:///a.py' })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'editor.open', reqId: 'r1', uri: 'file:///a.py', viewColumn: 2 })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'editor.open', reqId: 'r1', uri: 'x'.repeat(LIMITS.maxUriLength + 1) })).toBe('INVALID_MESSAGE');
    expect(IDEMPOTENT_TYPES.has('editor.open')).toBe(false); // showing a tab twice is harmless
  });
  it('run.start / run.stdin / run.stop', () => {
    expect(okMsg({ type: 'run.start', reqId: 'r1', target: { uri: 'file:///a.py' } })).toEqual({ type: 'run.start', reqId: 'r1', target: { uri: 'file:///a.py' } });
    expect(okMsg({ type: 'run.stdin', reqId: 'r1', runId: 'run-1', text: 'hello world' })).toMatchObject({ text: 'hello world' });
    expect(okMsg({ type: 'run.stdin', reqId: 'r1', runId: 'run-1', text: '' })).toMatchObject({ text: '' });
    expect(okMsg({ type: 'run.stop', reqId: 'r1', runId: 'run-1' })).toMatchObject({ runId: 'run-1' });
  });
  it('reqId boundary: 64 ok, 65 rejected', () => {
    expect(code({ type: 'context.request', reqId: 'a'.repeat(64) })).toBe('OK');
    expect(code({ type: 'context.request', reqId: 'a'.repeat(65) })).toBe('INVALID_MESSAGE');
  });
});

describe('parseClientMessage: rejections', () => {
  it('non-JSON / non-object / no type -> INVALID_MESSAGE', () => {
    for (const raw of ['', 'not json', '{', 'null', '[]', '"x"', '42', 'true', '{}', '{"type":1}', '{"type":null}', '{"type":{}}']) {
      expect(code(raw), raw).toBe('INVALID_MESSAGE');
    }
  });
  it('unknown type -> UNKNOWN_TYPE', () => {
    for (const t of ['nope', 'AUTH', '', 'edit', 'constructor', '__proto__', 'toString', 'run.start ']) expect(code({ type: t }), t).toBe('UNKNOWN_TYPE');
  });
  it('oversize -> TOO_LARGE (character count)', () => {
    expect(code('x'.repeat(LIMITS.maxMessageBytes + 1))).toBe('TOO_LARGE');
    expect(code(JSON.stringify({ type: 'ping', pad: 'x'.repeat(LIMITS.maxMessageBytes) }))).toBe('TOO_LARGE');
  });
  it('oversize measured in BYTES, not UTF-16 units (multi-byte payload within char limit)', () => {
    const raw = JSON.stringify({ type: 'ping', pad: '€'.repeat(30000) });
    expect(raw.length).toBeLessThan(LIMITS.maxMessageBytes);
    expect(Buffer.byteLength(raw)).toBeGreaterThan(LIMITS.maxMessageBytes);
    expect(code(raw)).toBe('TOO_LARGE');
  });
  it('extra fields rejected on every type', () => {
    expect(code({ type: 'auth', token: 't', x: 1 })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'ping', x: 1 })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'context.request', reqId: 'r', x: 1 })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'edit.generate', reqId: 'r', target, params: gen, x: 1 })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'edit.insertLine', reqId: 'r', target, text: 'a', x: 1 })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'edit.command', reqId: 'r', target: doc, command: 'undo', x: 1 })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'cursor.set', reqId: 'r', target: doc, line: 1, x: 1 })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'run.start', reqId: 'r', target: { uri: 'u' }, x: 1 })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'run.stdin', reqId: 'r', runId: 'a', text: '', x: 1 })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'run.stop', reqId: 'r', runId: 'a', x: 1 })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'edit.generate', reqId: 'r', target: { ...target, extra: 1 }, params: gen })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'edit.command', reqId: 'r', target: { ...doc, cursorLine: 1 }, command: 'undo' })).toBe('INVALID_MESSAGE');
  });
  it('prototype pollution style keys are rejected, not merged', () => {
    expect(code('{"type":"ping","__proto__":{"admin":true}}')).toBe('INVALID_MESSAGE');
    expect(code('{"type":"auth","token":"t","constructor":{"prototype":{}}}')).toBe('INVALID_MESSAGE');
    expect(({} as Record<string, unknown>).admin).toBeUndefined();
  });
  it('bad reqId', () => {
    for (const reqId of ['', ' ', 'a b', 'a/b', 'a.b', 'é', 'a\n', 1, null, undefined, [], {}, true]) {
      expect(code({ type: 'context.request', reqId }), String(JSON.stringify(reqId))).toBe('INVALID_MESSAGE');
    }
    expect(code({ type: 'context.request' })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'run.stop', reqId: 'r', runId: 'bad id' })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'run.stop', reqId: 'r' })).toBe('INVALID_MESSAGE');
  });
  it('auth token rules', () => {
    for (const token of ['', 1, null, undefined, 'x'.repeat(LIMITS.maxTokenLength + 1)]) expect(code({ type: 'auth', token })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'auth', token: 'x'.repeat(LIMITS.maxTokenLength) })).toBe('OK');
    expect(code({ type: 'auth' })).toBe('INVALID_MESSAGE');
  });
  it('bad targets', () => {
    const bad = [
      { ...target, uri: '' }, { ...target, uri: 'a'.repeat(LIMITS.maxUriLength + 1) }, { ...target, uri: 5 },
      { ...target, version: -1 }, { ...target, version: 1.5 }, { ...target, version: '3' }, { ...target, version: null },
      { ...target, cursorLine: -1 }, { ...target, cursorLine: 0.5 }, { ...target, cursorLine: '1' },
      { uri: 'u', version: 1 }, null, 'x', [], {},
    ];
    for (const t of bad) expect(code({ type: 'edit.generate', reqId: 'r', target: t, params: gen }), JSON.stringify(t)).toBe('INVALID_MESSAGE');
    expect(code({ type: 'edit.generate', reqId: 'r', params: gen })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'edit.generate', reqId: 'r', target: { ...target, uri: 'a'.repeat(LIMITS.maxUriLength) }, params: gen })).toBe('OK');
    expect(code({ type: 'edit.generate', reqId: 'r', target: { ...target, version: Number.MAX_SAFE_INTEGER + 2 }, params: gen })).toBe('INVALID_MESSAGE');
  });
  it('doc targets for edit.command / cursor.set', () => {
    expect(code({ type: 'edit.command', reqId: 'r', target: { uri: 'u' }, command: 'undo' })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'cursor.set', reqId: 'r', target: doc, line: -1 })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'cursor.set', reqId: 'r', target: doc, line: 1.2 })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'cursor.set', reqId: 'r', target: doc, line: '1' })).toBe('INVALID_MESSAGE');
    expect(code({ type: 'cursor.set', reqId: 'r', target: doc })).toBe('INVALID_MESSAGE');
  });
  it('edit.command: command must be in the fixed list', () => {
    for (const command of ['', 'UNDO', 'format', 'workbench.action.files.save', 'rm -rf', 1, null, undefined]) {
      expect(code({ type: 'edit.command', reqId: 'r', target: doc, command }), String(command)).toBe('INVALID_MESSAGE');
    }
  });
  it('edit.insertLine text rules', () => {
    for (const text of ['a\nb', 'a\rb', 'a\u0000b', 'a\u001bb', 'a\u007fb', 'a\u0008b', 'x'.repeat(LIMITS.maxLineText + 1), 5, null]) {
      expect(code({ type: 'edit.insertLine', reqId: 'r', target, text }), JSON.stringify(text)).toBe('INVALID_MESSAGE');
    }
    expect(code({ type: 'edit.insertLine', reqId: 'r', target, text: 'x'.repeat(LIMITS.maxLineText) })).toBe('OK');
    expect(code({ type: 'edit.insertLine', reqId: 'r', target })).toBe('INVALID_MESSAGE');
  });
  it('run.stdin text: no CR/LF, max length', () => {
    for (const text of ['a\nb', 'a\r', '\n', 'x'.repeat(LIMITS.maxStdinText + 1), 1, null]) {
      expect(code({ type: 'run.stdin', reqId: 'r', runId: 'a', text }), JSON.stringify(text)).toBe('INVALID_MESSAGE');
    }
    expect(code({ type: 'run.stdin', reqId: 'r', runId: 'a', text: 'x'.repeat(LIMITS.maxStdinText) })).toBe('OK');
  });
  it('run.stdin text: tab allowed; CR LF NUL ESC DEL and other C0 controls rejected', () => {
    const stdin = (text: string) => code({ type: 'run.stdin', reqId: 'r', runId: 'a', text });
    expect(stdin('a\tb')).toBe('OK');
    expect(stdin('\t')).toBe('OK');
    for (const ch of ['\r', '\n', '\x00', '\x1b', '\x7f', '\x08', '\x0b', '\x0c', '\x1f']) {
      expect(stdin(`a${ch}b`), JSON.stringify(ch)).toBe('INVALID_MESSAGE');
    }
    expect(stdin('héllo wörld €')).toBe('OK');
  });
  it('run.start target', () => {
    for (const t of [{}, { uri: '' }, { uri: 1 }, { uri: 'u', extra: 1 }, null, 'u', undefined]) {
      expect(code({ type: 'run.start', reqId: 'r', target: t }), JSON.stringify(t)).toBe('INVALID_MESSAGE');
    }
  });
  it('never throws on hostile input', () => {
    const hostile = ['\u0000', '{"type":"edit.generate","reqId":"r","target":{"uri":"u","version":0,"cursorLine":0},"params":null}',
      '{"type":"edit.generate","reqId":"r","target":{"uri":"u","version":0,"cursorLine":0},"params":{"kind":"function","name":"f","params":[null]}}',
      '{"type":"edit.generate","reqId":"r","target":{"uri":"u","version":0,"cursorLine":0},"params":{"kind":"ifElifElse","conditions":[null],"includeElse":true}}',
      '[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[', '{"type":"' + 'a'.repeat(1000) + '"}', '\ud800'];
    for (const h of hostile) expect(() => parseClientMessage(h)).not.toThrow();
  });
});

describe('parseGeneratorParams', () => {
  it('valid for every kind (and strips nothing needed)', () => {
    const good: unknown[] = [
      { kind: 'function', name: 'f', params: [{ name: 'a' }, { name: 'b', default: '1' }] },
      { kind: 'if', condition: 'x' }, { kind: 'ifElse', condition: 'x' }, { kind: 'while', condition: 'x' },
      { kind: 'ifElifElse', conditions: ['a', 'b'], includeElse: true },
      { kind: 'forRange', variable: 'i', stop: '3' }, { kind: 'forRange', variable: 'i', start: '1', stop: '3' },
      { kind: 'forEach', variable: 'c', sequence: 's' },
      { kind: 'input', variable: 'a', prompt: 'p', valueType: 'str' }, { kind: 'input', variable: 'a', prompt: '', valueType: 'int' },
      { kind: 'input', variable: 'a', prompt: '', valueType: 'float' },
      { kind: 'print', message: 'm', fString: true },
      { kind: 'quick', statement: 'return' }, { kind: 'quick', statement: 'break' }, { kind: 'quick', statement: 'continue' }, { kind: 'quick', statement: 'comment' },
    ];
    for (const g of good) expect(parseGeneratorParams(g), JSON.stringify(g)).toEqual(g);
  });
  it('rejects structural problems', () => {
    const bad: unknown[] = [
      null, 'if', [], {}, { kind: 'nope' }, { kind: 5 },
      { kind: 'if' }, { kind: 'if', condition: 5 }, { kind: 'if', condition: 'x', extra: 1 }, { kind: 'if', condition: 'x'.repeat(201) },
      { kind: 'function', name: 'f' }, { kind: 'function', name: 'f', params: 'a' }, { kind: 'function', name: 'f', params: [null] },
      { kind: 'function', name: 'f', params: [{ name: 1 }] }, { kind: 'function', name: 'f', params: [{ name: 'a', default: 1 }] },
      { kind: 'function', name: 'f', params: [{ name: 'a', extra: 1 }] },
      { kind: 'function', name: 'f', params: Array.from({ length: 13 }, (_, i) => ({ name: `p${i}` })) },
      { kind: 'ifElifElse', conditions: ['a'], includeElse: 'yes' }, { kind: 'ifElifElse', conditions: [1], includeElse: true },
      { kind: 'ifElifElse', conditions: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], includeElse: true }, { kind: 'ifElifElse', conditions: ['a', 'b'] },
      { kind: 'forRange', variable: 'i' }, { kind: 'forRange', variable: 'i', start: 1, stop: '2' },
      { kind: 'forEach', variable: 'c' },
      { kind: 'input', variable: 'a', prompt: 'p', valueType: 'bool' }, { kind: 'input', variable: 'a', prompt: 'p' },
      { kind: 'print', message: 'm' }, { kind: 'print', message: 'm', fString: 'true' },
      { kind: 'quick', statement: 'exit' }, { kind: 'quick' },
    ];
    for (const b of bad) expect(parseGeneratorParams(b), JSON.stringify(b)).toBeNull();
  });
  it('12 parameters and 6 conditions are accepted at the boundary', () => {
    expect(parseGeneratorParams({ kind: 'function', name: 'f', params: Array.from({ length: 12 }, (_, i) => ({ name: `p${i}` })) })).not.toBeNull();
    expect(parseGeneratorParams({ kind: 'ifElifElse', conditions: ['a', 'b', 'c', 'd', 'e', 'f'], includeElse: false })).not.toBeNull();
  });
  it('structural parse accepts empty strings (semantic validation is separate)', () => {
    expect(parseGeneratorParams({ kind: 'function', name: '', params: [] })).not.toBeNull();
  });
});

const ch = (sl: number, sc: number, el: number, ec: number, text: string): TextChange => ({ startLine: sl, startCharacter: sc, endLine: el, endCharacter: ec, text });

describe('applyTextChanges', () => {
  it('no changes returns equal lines', () => expect(applyTextChanges(['a', 'b'], [])).toEqual(['a', 'b']));
  it('insert in a line', () => expect(applyTextChanges(['abc'], [ch(0, 1, 0, 1, 'X')])).toEqual(['aXbc']));
  it('delete within a line', () => expect(applyTextChanges(['abcdef'], [ch(0, 1, 0, 4, '')])).toEqual(['aef']));
  it('insert a newline splits the line', () => expect(applyTextChanges(['abcd'], [ch(0, 2, 0, 2, '\n')])).toEqual(['ab', 'cd']));
  it('CRLF in inserted text splits too', () => expect(applyTextChanges(['ad'], [ch(0, 1, 0, 1, 'b\r\nc')])).toEqual(['ab', 'cd']));
  it('multi-line insert', () => expect(applyTextChanges(['if x:', ''], [ch(1, 0, 1, 0, '    a\n    b')])).toEqual(['if x:', '    a', '    b']));
  it('delete across lines joins them', () => expect(applyTextChanges(['abc', 'def', 'ghi'], [ch(0, 1, 2, 1, '')])).toEqual(['ahi']));
  it('replace multiple lines with one', () => expect(applyTextChanges(['a', 'b', 'c', 'd'], [ch(1, 0, 2, 1, 'X')])).toEqual(['a', 'X', 'd']));
  it('delete a whole line', () => expect(applyTextChanges(['a', 'b', 'c'], [ch(1, 0, 2, 0, '')])).toEqual(['a', 'c']));
  it('append a line at end of document', () => expect(applyTextChanges(['a'], [ch(0, 1, 0, 1, '\nb')])).toEqual(['a', 'b']));
  it('several changes on one line all refer to pre-event text', () => {
    expect(applyTextChanges(['hello world'], [ch(0, 0, 0, 5, 'HELLO'), ch(0, 6, 0, 11, 'WORLD')])).toEqual(['HELLO WORLD']);
    expect(applyTextChanges(['hello world'], [ch(0, 0, 0, 5, 'HELLO'), ch(0, 6, 0, 11, 'WORLD')].reverse())).toEqual(['HELLO WORLD']);
  });
  it('several changes on different lines with line-count changes', () => {
    const lines = ['a', 'b', 'c'];
    const out = applyTextChanges(lines, [ch(0, 1, 0, 1, '\nz'), ch(2, 0, 2, 1, 'C')]);
    expect(out).toEqual(['a', 'z', 'b', 'C']);
  });
  it('does not mutate its input', () => {
    const lines = ['abc'];
    applyTextChanges(lines, [ch(0, 0, 0, 1, 'X')]);
    expect(lines).toEqual(['abc']);
  });
  it('round-trips a sequence of edits against a reference model', () => {
    // reference: operate on the joined string
    let text = 'def f():\n    return 1\n';
    let lines = text.split('\n');
    const edits: TextChange[][] = [
      [ch(1, 4, 1, 10, 'pass')],
      [ch(0, 0, 0, 0, '# c\n')],
      [ch(0, 0, 1, 0, '')],
      [ch(1, 4, 1, 8, '    x = 1\n    y = 2')],
    ];
    const toOffset = (t: string, l: number, c: number) => t.split('\n').slice(0, l).reduce((n, s) => n + s.length + 1, 0) + c;
    for (const e of edits) {
      const c = e[0];
      text = text.slice(0, toOffset(text, c.startLine, c.startCharacter)) + c.text + text.slice(toOffset(text, c.endLine, c.endCharacter));
      lines = applyTextChanges(lines, e);
      expect(lines.join('\n')).toBe(text);
    }
  });
});
