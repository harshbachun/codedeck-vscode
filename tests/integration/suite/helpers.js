'use strict';
// Shared helpers for the integration suite. Everything goes through the real server + WebSocket
// protocol so the tests exercise the same path the tablet uses.
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const vscode = require('vscode');
const WebSocket = require('ws');

const EXT_ID = 'local-dev.tablet-companion';
const WORKSPACE = process.env.TABLET_TEST_WORKSPACE;
const TMP = process.env.TABLET_TEST_TMP || os.tmpdir();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class MemoryStore {
  constructor() { this.items = []; }
  async list() { return [...this.items]; }
  async add(d) { this.items.push(d); }
  async clear() { this.items = []; }
}

let state = null;

async function getApi() {
  const ext = vscode.extensions.getExtension(EXT_ID);
  if (!ext) throw new Error(`extension ${EXT_ID} not found`);
  const exp = await ext.activate();
  const api = (exp || ext.exports || {}).testApi;
  if (!api) throw new Error('extension did not export testApi');
  return api;
}

function httpPost(port, pathName, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1', port, path: pathName, method: 'POST', agent: false,
      headers: { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(data);
  });
}

class Client {
  constructor(port) {
    this.port = port;
    this.messages = [];
    this.closed = null;
    this.waiters = [];
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { Origin: `http://127.0.0.1:${port}` } });
    this.ws.on('message', (d) => { this.messages.push(JSON.parse(d.toString())); this.wake(); });
    this.ws.on('close', (code) => { this.closed = code; this.wake(); });
    this.opened = new Promise((res, rej) => { this.ws.on('open', res); this.ws.on('error', rej); });
    this.n = 0;
  }
  wake() { for (const w of this.waiters.splice(0)) w(); }
  send(m) { this.ws.send(JSON.stringify(m)); }
  waitFor(pred, timeout = 8000) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`timeout; messages=${JSON.stringify(this.messages.slice(-6))}`)), timeout);
      const check = () => {
        const m = this.messages.find(pred);
        if (m) { clearTimeout(t); resolve(m); } else this.waiters.push(check);
      };
      check();
    });
  }
  /** Send a request and wait for its single result. */
  async request(msg, timeout) {
    const reqId = msg.reqId || `q${++this.n}-${Date.now()}`;
    this.send({ ...msg, reqId });
    return this.waitFor((m) => m.type === 'result' && m.reqId === reqId, timeout);
  }
  close() { try { this.ws.terminate(); } catch { /* ignore */ } }
}

/** Start the server once for the whole run and open an authenticated client. */
async function ensure() {
  if (state) return state;
  const api = await getApi();
  const devices = new MemoryStore();
  // Port 0 = OS-assigned ephemeral port. Never the default 47615 (a real dev host may be using it).
  const server = await api.start({ port: 0, allowLan: false, devices, staticDir: null });
  if (!server) throw new Error('server did not start');
  if (server.port === 47615 || !server.port) throw new Error(`unexpected server port ${server.port}`);
  const { code } = server.createPairingCode();
  const r = await httpPost(server.port, '/api/pair', { code });
  if (r.status !== 200) throw new Error(`pairing failed: ${r.status} ${r.body}`);
  const { token } = JSON.parse(r.body);
  const client = new Client(server.port);
  await client.opened;
  client.send({ type: 'auth', token });
  await client.waitFor((m) => m.type === 'auth.ok');
  await client.waitFor((m) => m.type === 'context');
  state = { api, server, devices, client, token };
  return state;
}

async function shutdown() {
  if (!state) return;
  state.client.close();
  try { await state.api.stop(); } catch { /* ignore */ }
  state = null;
}

let fileCounter = 0;
function writeFile(name, content, dir = WORKSPACE) {
  const file = path.join(dir, name || `t${++fileCounter}.py`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
  return file;
}

async function openFile(file, opts = {}) {
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
  const editor = await vscode.window.showTextDocument(doc, { preview: false });
  if (opts.tabs) editor.options = { insertSpaces: false, tabSize: 4 };
  else if (opts.spaces !== false) editor.options = { insertSpaces: true, tabSize: 4 };
  return editor;
}

/** Create a python file with `content` and put the cursor at (line, character). */
async function openPy(content, line = 0, character = 0, opts = {}) {
  const file = writeFile(opts.name, content);
  const editor = await openFile(file, opts);
  const pos = new vscode.Position(line, character);
  editor.selection = new vscode.Selection(pos, pos);
  await sleep(50);
  return editor;
}

const target = (editor, over = {}) => ({
  uri: editor.document.uri.toString(), version: editor.document.version, cursorLine: editor.selection.active.line, ...over,
});
const docTarget = (editor, over = {}) => ({ uri: editor.document.uri.toString(), version: editor.document.version, ...over });

async function closeAll() {
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  await sleep(50);
}

/** Wait until the extension has stopped any run so tests do not interfere. */
async function waitNoRun(api) {
  const t0 = Date.now();
  while (api.runner.current && Date.now() - t0 < 5000) await sleep(50);
}

module.exports = {
  vscode, sleep, ensure, shutdown, openPy, openFile, writeFile, target, docTarget, closeAll, waitNoRun, getApi, EXT_ID, WORKSPACE, TMP,
};
