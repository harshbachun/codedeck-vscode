'use strict';
const assert = require('node:assert');
const H = require('./helpers');

const { vscode } = H;
const text = (e) => e.document.getText();
const pos = (e) => [e.selection.active.line, e.selection.active.character];

describe('insertion (edit.generate / edit.insertLine)', function () {
  let s;
  before(async () => { s = await H.ensure(); });
  after(async () => { await H.closeAll(); });
  beforeEach(async () => { await H.closeAll(); });

  async function gen(editor, params, over = {}) {
    return s.client.request({ type: 'edit.generate', target: H.target(editor, over.target), params, reqId: over.reqId });
  }

  async function check(name, { content, line, ch = 0, params, expectText, expectCursor, tabs }) {
    const editor = await H.openPy(content, line, ch, { tabs });
    const original = text(editor);
    const versionBefore = editor.document.version;
    const r = await gen(editor, params);
    assert.strictEqual(r.ok, true, `${name}: ${JSON.stringify(r)}`);
    assert.strictEqual(text(editor), expectText, `${name}: text`);
    const cursor = expectCursor === 'end'
      ? [editor.document.lineCount - 1, editor.document.lineAt(editor.document.lineCount - 1).text.length]
      : expectCursor;
    assert.deepStrictEqual(pos(editor), cursor, `${name}: cursor`);
    assert.ok(editor.document.version > versionBefore, `${name}: version advanced`);
    assert.strictEqual(r.data && r.data.version, editor.document.version, `${name}: result carries the new version`);
    await vscode.commands.executeCommand('undo');
    assert.strictEqual(text(editor), original, `${name}: one undo restores the exact original`);
  }

  describe('every generator at column 0 of an empty file', () => {
    const cases = [
      ['function', { kind: 'function', name: 'add', params: [{ name: 'a' }, { name: 'b', default: '2' }] }, 'def add(a, b=2):\n    ', [1, 4]],
      ['if', { kind: 'if', condition: 'x > 1' }, 'if x > 1:\n    ', [1, 4]],
      ['ifElse', { kind: 'ifElse', condition: 'x' }, 'if x:\n    \nelse:\n    ', [1, 4]],
      ['ifElifElse', { kind: 'ifElifElse', conditions: ['a', 'b'], includeElse: true }, 'if a:\n    \nelif b:\n    \nelse:\n    ', [1, 4]],
      ['while', { kind: 'while', condition: 'x < 3' }, 'while x < 3:\n    ', [1, 4]],
      ['forRange', { kind: 'forRange', variable: 'i', stop: '5' }, 'for i in range(5):\n    ', [1, 4]],
      ['forRange start', { kind: 'forRange', variable: 'i', start: '1', stop: '5' }, 'for i in range(1, 5):\n    ', [1, 4]],
      ['forEach', { kind: 'forEach', variable: 'c', sequence: 'name' }, 'for c in name:\n    ', [1, 4]],
      ['input', { kind: 'input', variable: 'age', prompt: 'Age: ', valueType: 'int' }, 'age = int(input("Age: "))', 'end'],
      ['print', { kind: 'print', message: 'hi', fString: false }, 'print("hi")', 'end'],
      ['quick return', { kind: 'quick', statement: 'return' }, 'return ', 'end'],
      ['quick break', { kind: 'quick', statement: 'break' }, 'break', 'end'],
      ['quick comment', { kind: 'quick', statement: 'comment' }, '# ', 'end'],
    ];
    for (const [name, params, expectText, expectCursor] of cases) {
      it(name, () => check(name, { content: '', line: 0, params, expectText, expectCursor }));
    }
  });

  describe('placement', () => {
    it('inside a function (cursor on a code line) -> new line below, same indent', () => check('inside function', {
      content: 'def f():\n    x = 1', line: 1, ch: 9,
      params: { kind: 'if', condition: 'x > 0' },
      expectText: 'def f():\n    x = 1\n    if x > 0:\n        ', expectCursor: [3, 8],
    }));
    it('on a whitespace-only line -> replaces it, keeps its indent', () => check('whitespace-only', {
      content: 'def f():\n    ', line: 1, ch: 4,
      params: { kind: 'print', message: 'hi', fString: false },
      expectText: 'def f():\n    print("hi")', expectCursor: 'end',
    }));
    it('on a line ending with a colon -> new line below, one level deeper', () => check('after colon line', {
      content: 'if x:', line: 0, ch: 5,
      params: { kind: 'quick', statement: 'comment' },
      expectText: 'if x:\n    # ', expectCursor: 'end',
    }));
    it('on an empty line after a colon line -> derives the deeper indent', () => check('blank after colon', {
      content: 'if x:\n', line: 1,
      params: { kind: 'while', condition: 'n < 3' },
      expectText: 'if x:\n    while n < 3:\n        ', expectCursor: [2, 8],
    }));
    it('nested: colon line inside a block adds one more level', () => check('nested', {
      content: 'def f():\n    for a in b:', line: 1, ch: 4,
      params: { kind: 'if', condition: 'a' },
      expectText: 'def f():\n    for a in b:\n        if a:\n            ', expectCursor: [3, 12],
    }));
    it('tab-indented file uses tabs', () => check('tabs', {
      content: 'def f():\n\tx = 1', line: 1, ch: 6, tabs: true,
      params: { kind: 'quick', statement: 'return' },
      expectText: 'def f():\n\tx = 1\n\treturn ', expectCursor: 'end',
    }));
    it('tab-indented block opener adds a tab', () => check('tabs opener', {
      content: 'if x:', line: 0, ch: 5, tabs: true,
      params: { kind: 'while', condition: 'y' },
      expectText: 'if x:\n\twhile y:\n\t\t', expectCursor: [2, 2],
    }));
    it('code line with a colon in a trailing comment does not indent', () => check('comment colon', {
      content: 'x = 1  # todo:', line: 0, ch: 3,
      params: { kind: 'quick', statement: 'break' },
      expectText: 'x = 1  # todo:\nbreak', expectCursor: 'end',
    }));
  });

  describe('escaping survives the real snippet engine', () => {
    it('dollar, brace, backslash and quotes come out literally', () => check('escapes', {
      content: '', line: 0,
      params: { kind: 'input', variable: 'x', prompt: 'cost $5 } \\ "q"', valueType: 'str' },
      expectText: String.raw`x = input("cost $5 } \\ \"q\"")`, expectCursor: 'end',
    }));
    it('dollar-digit in a condition is not a tab stop', () => check('dollar condition', {
      content: '', line: 0,
      params: { kind: 'if', condition: 's == "$1"' },
      expectText: 'if s == "$1":\n    ', expectCursor: [1, 4],
    }));
    it('f-string braces', () => check('f-string', {
      content: '', line: 0,
      params: { kind: 'print', message: 'Total: {total}', fString: true },
      expectText: 'print(f"Total: {total}")', expectCursor: 'end',
    }));
  });

  describe('tab stops', () => {
    it('nextField moves through if/else placeholders', async () => {
      const editor = await H.openPy('', 0, 0);
      await gen(editor, { kind: 'ifElse', condition: 'x' });
      assert.deepStrictEqual(pos(editor), [1, 4]);
      const r = await s.client.request({ type: 'edit.command', target: H.docTarget(editor), command: 'nextField' });
      assert.strictEqual(r.ok, true, JSON.stringify(r));
      assert.deepStrictEqual(pos(editor), [3, 4]);
    });
  });

  describe('Insert Line', () => {
    const line = (editor, t, over) => s.client.request({ type: 'edit.insertLine', target: H.target(editor, over), text: t });
    it('empty line after a colon line gets the derived indent; cursor at the end', async () => {
      const editor = await H.openPy('if x:\n', 1);
      const r = await line(editor, '  print(1)  ');
      assert.strictEqual(r.ok, true, JSON.stringify(r));
      assert.strictEqual(text(editor), 'if x:\n    print(1)');
      assert.deepStrictEqual(pos(editor), [1, 12]);
      await vscode.commands.executeCommand('undo');
      assert.strictEqual(text(editor), 'if x:\n');
    });
    it('code line -> new line below', async () => {
      const editor = await H.openPy('x = 1', 0, 5);
      const r = await line(editor, 'y = 2');
      assert.strictEqual(r.ok, true);
      assert.strictEqual(text(editor), 'x = 1\ny = 2');
      assert.deepStrictEqual(pos(editor), [1, 5]);
    });
    it('text is literal, never a snippet', async () => {
      const editor = await H.openPy('', 0);
      const r = await line(editor, 'a = "$1 ${2:x} \\n"');
      assert.strictEqual(r.ok, true);
      assert.strictEqual(text(editor), 'a = "$1 ${2:x} \\n"');
    });
    it('empty after normalising -> INVALID_PARAMS and no edit', async () => {
      const editor = await H.openPy('x', 0, 1);
      const v = editor.document.version;
      const r = await line(editor, '   \t ');
      assert.strictEqual(r.ok, false);
      assert.strictEqual(r.error.code, 'INVALID_PARAMS');
      assert.strictEqual(editor.document.version, v);
    });
    it('a tab-indented file gets a tab-indented line', async () => {
      const editor = await H.openPy('if x:\n', 1, 0, { tabs: true });
      await line(editor, 'pass');
      assert.strictEqual(text(editor), 'if x:\n\tpass');
    });
  });

  describe('server-side validation (never trusts the browser)', () => {
    it('invalid generator params are refused and nothing is inserted', async () => {
      const editor = await H.openPy('', 0);
      const r = await gen(editor, { kind: 'function', name: 'class', params: [] });
      assert.strictEqual(r.ok, false);
      assert.ok(['INVALID_PARAMS', 'INVALID_MESSAGE'].includes(r.error.code), r.error.code);
      assert.strictEqual(text(editor), '');
    });
    it('duplicate parameters / bad default order refused', async () => {
      const editor = await H.openPy('', 0);
      for (const params of [
        { kind: 'function', name: 'f', params: [{ name: 'a' }, { name: 'a' }] },
        { kind: 'function', name: 'f', params: [{ name: 'a', default: '1' }, { name: 'b' }] },
        { kind: 'if', condition: '' },
        { kind: 'if', condition: 'x:' },
      ]) {
        const r = await gen(editor, params);
        assert.strictEqual(r.ok, false, JSON.stringify(params));
        assert.strictEqual(text(editor), '', JSON.stringify(params));
      }
    });
  });

  describe('idempotency against a real document', () => {
    it('a replayed reqId inserts only once', async () => {
      const editor = await H.openPy('', 0);
      const msg = { type: 'edit.generate', reqId: 'idem-1', target: H.target(editor), params: { kind: 'quick', statement: 'break' } };
      const a = await s.client.request(msg);
      const b = await s.client.request(msg);
      assert.deepStrictEqual(b, a);
      assert.strictEqual(text(editor), 'break');
    });
  });
});
