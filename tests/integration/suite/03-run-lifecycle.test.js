'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const H = require('./helpers');

const { vscode } = H;

describe('run and server lifecycle', function () {
  let s;
  before(async () => { s = await H.ensure(); });
  after(async () => { await H.closeAll(); });
  beforeEach(async () => { await H.closeAll(); });
  afterEach(async () => {
    const cur = s.api.runner.current;
    if (cur) await Promise.race([s.api.runner.stop(cur.runId).catch(() => undefined), H.sleep(4000)]);
    await H.waitNoRun(s.api);
  });

  const start = (editor, over) => s.client.request({ type: 'run.start', target: { uri: editor.document.uri.toString(), ...over } });
  const mark = () => s.client.messages.length;
  const out = (from, runId, stream) => s.client.messages.slice(from)
    .filter((m) => m.type === 'run.output' && m.runId === runId && (!stream || m.stream === stream)).map((m) => m.data).join('');

  it('runs the active file, streams stdout, reports completed', async () => {
    const editor = await H.openPy('print("hello run")\n');
    const from = mark();
    const r = await start(editor);
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    const runId = r.data.runId;
    assert.ok(runId);
    const ex = await s.client.waitFor((m) => m.type === 'run.exited' && m.runId === runId, 15000);
    assert.strictEqual(ex.state, 'completed');
    assert.strictEqual(ex.exitCode, 0);
    assert.ok(out(from, runId, 'stdout').includes('hello run'));
    assert.ok(s.client.messages.slice(from).some((m) => m.type === 'run.started' && m.run.runId === runId));
  });

  it('dirty documents are saved before running', async () => {
    const file = H.writeFile(null, 'print("old")\n');
    const editor = await H.openFile(file);
    await editor.edit((b) => b.replace(new vscode.Range(0, 0, 0, 12), 'print("new")'));
    assert.strictEqual(editor.document.isDirty, true);
    const from = mark();
    const r = await start(editor);
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    await s.client.waitFor((m) => m.type === 'run.exited' && m.runId === r.data.runId, 15000);
    assert.ok(out(from, r.data.runId, 'stdout').includes('new'));
    assert.strictEqual(editor.document.isDirty, false);
  });

  it('input() round trip: prompt before Enter, stdin echo, completes', async () => {
    const editor = await H.openPy('name = input("Name: ")\nprint("Hi", name)\n');
    const from = mark();
    const r = await start(editor);
    const runId = r.data.runId;
    await s.client.waitFor((m) => m.type === 'run.output' && m.runId === runId && m.data.includes('Name: '), 15000);
    assert.ok(!out(from, runId, 'stdout').includes('\n'), 'prompt must arrive without a newline');
    const w = await s.client.request({ type: 'run.stdin', runId, text: 'Ada' });
    assert.strictEqual(w.ok, true, JSON.stringify(w));
    const ex = await s.client.waitFor((m) => m.type === 'run.exited' && m.runId === runId, 15000);
    assert.strictEqual(ex.state, 'completed');
    assert.ok(out(from, runId, 'stdout').includes('Hi Ada'));
    assert.ok(out(from, runId, 'stdin').includes('Ada'));
  });

  it('stop kills a while True loop quickly; state stopped; second start allowed', async () => {
    const editor = await H.openPy('print("spin", flush=True)\nwhile True:\n    pass\n');
    const from = mark();
    const r = await start(editor);
    const runId = r.data.runId;
    await s.client.waitFor((m) => m.type === 'run.output' && m.runId === runId && m.data.includes('spin'), 15000);
    const again = await start(editor);
    assert.strictEqual(again.ok, false);
    assert.strictEqual(again.error.code, 'ALREADY_RUNNING');
    const t0 = Date.now();
    const st = await s.client.request({ type: 'run.stop', runId });
    assert.strictEqual(st.ok, true, JSON.stringify(st));
    const ex = await s.client.waitFor((m) => m.type === 'run.exited' && m.runId === runId, 5000);
    assert.ok(Date.now() - t0 < 2500, 'stop took too long');
    assert.strictEqual(ex.state, 'stopped');
    assert.ok(from >= 0);
    await H.waitNoRun(s.api);
    const third = await H.openPy('print(1)\n');
    const r3 = await start(third);
    assert.strictEqual(r3.ok, true, JSON.stringify(r3));
  });

  it('run.stop / run.stdin with an unknown runId -> NOT_RUNNING', async () => {
    const a = await s.client.request({ type: 'run.stop', runId: 'nope' });
    assert.strictEqual(a.error.code, 'NOT_RUNNING');
    const b = await s.client.request({ type: 'run.stdin', runId: 'nope', text: 'x' });
    assert.strictEqual(b.error.code, 'NOT_RUNNING');
  });

  it('untitled documents are refused with UNTITLED', async () => {
    const doc = await vscode.workspace.openTextDocument({ language: 'python', content: 'print(1)' });
    const editor = await vscode.window.showTextDocument(doc);
    const r = await start(editor);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error.code, 'UNTITLED');
  });

  it('files outside the workspace are refused with OUTSIDE_WORKSPACE', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-outside-'));
    try {
      const file = H.writeFile('outside.py', 'print(1)\n', dir);
      const editor = await H.openFile(file);
      const r = await start(editor);
      assert.strictEqual(r.ok, false);
      assert.strictEqual(r.error.code, 'OUTSIDE_WORKSPACE');
    } finally {
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* VS Code may still hold the folder; the OS temp cleaner removes it */ }
    }
  });

  it('only the active editor can be run: a different uri is refused', async () => {
    const editor = await H.openPy('print(1)\n');
    const r = await start(editor, { uri: vscode.Uri.file(path.join(H.WORKSPACE, 'other.py')).toString() });
    assert.strictEqual(r.ok, false);
    assert.ok(['WRONG_DOCUMENT', 'NO_EDITOR'].includes(r.error.code), r.error.code);
  });

  it('non-python file cannot be run', async () => {
    const editor = await H.openFile(H.writeFile('r.txt', 'print(1)'));
    const r = await start(editor);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error.code, 'NOT_PYTHON');
  });

  describe('server commands', () => {
    it('start command with dev.exposePairingCode writes pairing-code.txt in the first workspace folder', async function () {
      this.timeout(30000);
      await s.client.close();
      await s.api.stop();
      const cfg = vscode.workspace.getConfiguration('tabletCompanion');
      await cfg.update('port', 50000 + Math.floor(Math.random() * 10000), vscode.ConfigurationTarget.Workspace);
      await cfg.update('allowLan', false, vscode.ConfigurationTarget.Workspace);
      await cfg.update('dev.exposePairingCode', true, vscode.ConfigurationTarget.Workspace);
      const file = path.join(H.WORKSPACE, '.tablet-companion', 'pairing-code.txt');
      fs.rmSync(file, { force: true });
      // Commands may show non-modal notifications that never resolve; do not await their completion.
      void vscode.commands.executeCommand('tabletCompanion.start');
      const t0 = Date.now();
      while (!s.api.server && Date.now() - t0 < 10000) await H.sleep(100);
      assert.ok(s.api.server, 'server should be running after the start command');
      void vscode.commands.executeCommand('tabletCompanion.pair');
      const t1 = Date.now();
      while (!fs.existsSync(file) && Date.now() - t1 < 10000) await H.sleep(100);
      assert.ok(fs.existsSync(file), 'pairing-code.txt should exist');
      assert.match(fs.readFileSync(file, 'utf8').trim(), /^\d{6}$/);
      void vscode.commands.executeCommand('tabletCompanion.stop');
      const t2 = Date.now();
      while (s.api.server && Date.now() - t2 < 10000) await H.sleep(100);
      assert.strictEqual(s.api.server, null, 'server should be stopped after the stop command');
      await cfg.update('dev.exposePairingCode', undefined, vscode.ConfigurationTarget.Workspace);
      await H.shutdown();
    });
  });
});

after(async () => { await H.shutdown(); });
