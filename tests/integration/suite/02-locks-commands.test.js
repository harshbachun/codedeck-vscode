'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./helpers');

const { vscode } = H;
const text = (e) => e.document.getText();

describe('target locks, commands, cursor', function () {
  let s;
  before(async () => { s = await H.ensure(); });
  after(async () => { await H.closeAll(); });
  beforeEach(async () => { await H.closeAll(); });

  const quick = { kind: 'quick', statement: 'break' };
  async function expectRefusal(editor, over, code, params = quick) {
    const before = text(editor);
    const v = editor.document.version;
    const r = await s.client.request({ type: 'edit.generate', target: H.target(editor, over), params });
    assert.strictEqual(r.ok, false, `expected refusal ${code}, got ${JSON.stringify(r)}`);
    assert.strictEqual(r.error.code, code);
    assert.strictEqual(text(editor), before, 'document must be untouched');
    assert.strictEqual(editor.document.version, v, 'version must be unchanged');
  }

  describe('edit.generate / edit.insertLine locks', () => {
    it('WRONG_DOCUMENT when the uri is not the active editor', async () => {
      const editor = await H.openPy('x = 1', 0, 5);
      await expectRefusal(editor, { uri: vscode.Uri.file(path.join(H.WORKSPACE, 'other.py')).toString() }, 'WRONG_DOCUMENT');
      await expectRefusal(editor, { uri: 'file:///definitely/not/open.py' }, 'WRONG_DOCUMENT');
    });
    it('NOT_PYTHON for a non-python document', async () => {
      const file = H.writeFile('plain.txt', 'hello');
      const editor = await H.openFile(file);
      assert.notStrictEqual(editor.document.languageId, 'python');
      await expectRefusal(editor, {}, 'NOT_PYTHON');
    });
    it('STALE_VERSION when the document changed after the preview', async () => {
      const editor = await H.openPy('x = 1', 0, 5);
      await expectRefusal(editor, { version: editor.document.version - 1 }, 'STALE_VERSION');
      await expectRefusal(editor, { version: editor.document.version + 1 }, 'STALE_VERSION');
    });
    it('STALE_VERSION after a real edit made in VS Code', async () => {
      const editor = await H.openPy('x = 1', 0, 5);
      const stale = H.target(editor);
      await editor.edit((b) => b.insert(new vscode.Position(0, 0), '# '));
      const r = await s.client.request({ type: 'edit.generate', target: stale, params: quick });
      assert.strictEqual(r.error.code, 'STALE_VERSION');
      assert.strictEqual(text(editor), '# x = 1');
    });
    it('CURSOR_MOVED when the cursor line differs', async () => {
      const editor = await H.openPy('a\nb\nc', 0, 0);
      await expectRefusal(editor, { cursorLine: 2 }, 'CURSOR_MOVED');
    });
    it('NO_EDITOR when no editor is open', async () => {
      await H.closeAll();
      const r = await s.client.request({
        type: 'edit.generate', target: { uri: 'file:///x.py', version: 1, cursorLine: 0 }, params: quick,
      });
      assert.strictEqual(r.ok, false);
      assert.strictEqual(r.error.code, 'NO_EDITOR');
    });
    it('check order: NO_EDITOR > WRONG_DOCUMENT > NOT_PYTHON > STALE_VERSION > CURSOR_MOVED', async () => {
      const py = await H.openPy('a\nb', 0, 0);
      await expectRefusal(py, { uri: 'file:///nope.py', version: 999, cursorLine: 1 }, 'WRONG_DOCUMENT');
      await expectRefusal(py, { version: 999, cursorLine: 1 }, 'STALE_VERSION');
      const txt = await H.openFile(H.writeFile('order.txt', 'a\nb'));
      await expectRefusal(txt, { version: 999, cursorLine: 1 }, 'NOT_PYTHON');
    });
    it('the same locks apply to Insert Line', async () => {
      const editor = await H.openPy('x = 1', 0, 5);
      const before = text(editor);
      const t = H.target(editor, { version: editor.document.version - 1 });
      const r = await s.client.request({ type: 'edit.insertLine', target: t, text: 'y = 2' });
      assert.strictEqual(r.error.code, 'STALE_VERSION');
      const r2 = await s.client.request({ type: 'edit.insertLine', target: H.target(editor, { cursorLine: 5 }), text: 'y = 2' });
      assert.strictEqual(r2.error.code, 'CURSOR_MOVED');
      assert.strictEqual(text(editor), before);
    });
  });

  describe('edit.command', () => {
    const cmd = (editor, command, over) => s.client.request({ type: 'edit.command', target: H.docTarget(editor, over), command });

    it('deleteLine deletes the cursor line and returns the new version', async () => {
      const editor = await H.openPy('a\nb\nc', 1, 0);
      const r = await cmd(editor, 'deleteLine');
      assert.strictEqual(r.ok, true, JSON.stringify(r));
      assert.strictEqual(text(editor), 'a\nc');
      assert.strictEqual(r.data.version, editor.document.version);
    });
    it('deleteLine needs a matching version; undo/redo/indent/outdent/nextField/save need only the uri', async () => {
      const editor = await H.openPy('a\nb', 0, 0);
      const stale = await cmd(editor, 'deleteLine', { version: editor.document.version + 5 });
      assert.strictEqual(stale.error.code, 'STALE_VERSION');
      assert.strictEqual(text(editor), 'a\nb');
      for (const c of ['undo', 'redo', 'nextField']) {
        const r = await cmd(editor, c, { version: 0 });
        assert.strictEqual(r.ok, true, `${c}: ${JSON.stringify(r)}`);
      }
    });
    it('wrong uri -> WRONG_DOCUMENT for every command, document untouched', async () => {
      const editor = await H.openPy('a\nb', 0, 0);
      for (const c of ['undo', 'redo', 'indent', 'outdent', 'deleteLine', 'nextField', 'save']) {
        const r = await cmd(editor, c, { uri: 'file:///other.py' });
        assert.strictEqual(r.ok, false, c);
        assert.strictEqual(r.error.code, 'WRONG_DOCUMENT', c);
      }
      assert.strictEqual(text(editor), 'a\nb');
    });
    it('no editor -> NO_EDITOR', async () => {
      await H.closeAll();
      const r = await s.client.request({ type: 'edit.command', target: { uri: 'file:///x.py', version: 1 }, command: 'undo' });
      assert.strictEqual(r.error.code, 'NO_EDITOR');
    });
    it('indent then outdent', async () => {
      const editor = await H.openPy('x', 0, 1);
      assert.strictEqual((await cmd(editor, 'indent')).ok, true);
      assert.strictEqual(text(editor), '    x');
      assert.strictEqual((await cmd(editor, 'outdent')).ok, true);
      assert.strictEqual(text(editor), 'x');
    });
    it('undo / redo through the protocol restore an insertion', async () => {
      const editor = await H.openPy('', 0);
      await s.client.request({ type: 'edit.generate', target: H.target(editor), params: { kind: 'if', condition: 'x' } });
      const inserted = text(editor);
      assert.strictEqual(inserted, 'if x:\n    ');
      assert.strictEqual((await cmd(editor, 'undo')).ok, true);
      assert.strictEqual(text(editor), '');
      assert.strictEqual((await cmd(editor, 'redo')).ok, true);
      assert.strictEqual(text(editor), inserted);
    });
    it('save writes the file; false from VS Code would be SAVE_FAILED', async () => {
      const file = H.writeFile(null, 'x = 1');
      const editor = await H.openFile(file);
      await editor.edit((b) => b.insert(new vscode.Position(0, 5), '\ny = 2'));
      assert.strictEqual(editor.document.isDirty, true);
      const r = await cmd(editor, 'save');
      assert.strictEqual(r.ok, true, JSON.stringify(r));
      assert.strictEqual(editor.document.isDirty, false);
      assert.strictEqual(fs.readFileSync(file, 'utf8'), 'x = 1\ny = 2');
    });
    it('every command except save is refused with NOT_PYTHON on a non-Python editor, and the text is untouched', async () => {
      const file = H.writeFile('plain-cmd.txt', 'a\nb');
      const editor = await H.openFile(file);
      assert.notStrictEqual(editor.document.languageId, 'python');
      const before = text(editor);
      const version = editor.document.version;
      for (const command of ['undo', 'redo', 'indent', 'outdent', 'deleteLine', 'nextField']) {
        const r = await cmd(editor, command);
        assert.strictEqual(r.ok, false, `${command}: ${JSON.stringify(r)}`);
        assert.strictEqual(r.error.code, 'NOT_PYTHON', command);
      }
      assert.strictEqual(text(editor), before);
      assert.strictEqual(editor.document.version, version);
    });
    it('save is still allowed on a non-Python editor', async () => {
      const file = H.writeFile('plain-save.txt', 'hello');
      const editor = await H.openFile(file);
      assert.notStrictEqual(editor.document.languageId, 'python');
      await editor.edit((b) => b.insert(new vscode.Position(0, 5), ' world'));
      assert.strictEqual(editor.document.isDirty, true);
      const r = await cmd(editor, 'save');
      assert.strictEqual(r.ok, true, JSON.stringify(r));
      assert.strictEqual(editor.document.isDirty, false);
      assert.strictEqual(fs.readFileSync(file, 'utf8'), 'hello world');
    });
    it('save refuses an untitled document with a typed error, not a crash', async () => {
      const doc = await vscode.workspace.openTextDocument({ language: 'python', content: 'x' });
      const editor = await vscode.window.showTextDocument(doc);
      const r = await cmd(editor, 'save');
      assert.strictEqual(r.ok, false);
      assert.strictEqual(r.error.code, 'UNTITLED');
      assert.strictEqual(doc.isDirty, true, 'nothing was saved');
    });
  });

  describe('cursor.set', () => {
    const set = (editor, line, over) => s.client.request({ type: 'cursor.set', target: H.docTarget(editor, over), line });
    it('moves the cursor to the line', async () => {
      const editor = await H.openPy('a\nb\nc', 0, 0);
      const r = await set(editor, 2);
      assert.strictEqual(r.ok, true, JSON.stringify(r));
      assert.strictEqual(editor.selection.active.line, 2);
    });
    it('STALE_VERSION / WRONG_DOCUMENT / out of range are refused and the cursor stays', async () => {
      const editor = await H.openPy('a\nb\nc', 1, 0);
      assert.strictEqual((await set(editor, 2, { version: editor.document.version + 1 })).error.code, 'STALE_VERSION');
      assert.strictEqual((await set(editor, 2, { uri: 'file:///o.py' })).error.code, 'WRONG_DOCUMENT');
      const far = await set(editor, 500);
      assert.strictEqual(far.ok, false);
      assert.strictEqual(editor.selection.active.line, 1);
    });
  });

  describe('context publication', () => {
    it('context.request returns a full context with the active editor', async () => {
      const editor = await H.openPy('print(1)\n', 0, 0);
      s.client.messages.length = 0;
      const r = await s.client.request({ type: 'context.request' });
      assert.strictEqual(r.ok, true);
      const ctx = await s.client.waitFor((m) => m.type === 'context');
      assert.strictEqual(ctx.context.editor.uri, editor.document.uri.toString());
      assert.strictEqual(ctx.context.editor.languageId, 'python');
      assert.strictEqual(ctx.context.editor.version, editor.document.version);
      assert.strictEqual(ctx.context.editor.text, 'print(1)\n');
      assert.deepStrictEqual(ctx.context.editor.indent, { insertSpaces: true, tabSize: 4 });
    });
    it('context.workspace is the workspace folder name, not a path', async () => {
      await H.openPy('x\n', 0, 0);
      s.client.messages.length = 0;
      await s.client.request({ type: 'context.request' });
      const ctx = await s.client.waitFor((m) => m.type === 'context');
      assert.strictEqual(ctx.context.workspace, path.basename(H.WORKSPACE));
      assert.ok(!/[\\/]/.test(ctx.context.workspace), 'workspace must not contain a path separator');
    });
    it('typing in VS Code produces doc.changes that reproduce the document', async () => {
      const editor = await H.openPy('abc', 0, 3);
      await H.sleep(200);
      s.client.messages.length = 0;
      await editor.edit((b) => b.insert(new vscode.Position(0, 3), 'd'));
      const m = await s.client.waitFor((x) => x.type === 'doc.changes');
      assert.strictEqual(m.uri, editor.document.uri.toString());
      assert.strictEqual(m.version, editor.document.version);
      assert.strictEqual(m.changes.length, 1);
      assert.strictEqual(m.changes[0].text, 'd');
    });
  });
});
