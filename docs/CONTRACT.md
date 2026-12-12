# Implementation contract (authoritative)

> [Home](../Home.md) · [README](../README.md) · [Changelog](CHANGELOG.md)

Owner: the main agent (architect). Agents implement against this; they do not change it.
If something here is wrong or missing, report it instead of working around it.

## 1. Layout and ownership

| Path | Owner | Notes |
| --- | --- | --- |
| `shared/src/**` | main agent | Protocol, generators, validation, insertion planning. Read-only for agents. |
| `extension/**` (except `extension/media/dashboard/`) | extension-engineer | VS Code extension, server, runner. |
| `dashboard/**` | dashboard-engineer | React + Vite app. Builds into `extension/media/dashboard/` (generated). |
| `tests/**`, `vitest.config.ts` | qa-security-engineer | All automated tests and test config. |
| `sample-workspace/**`, `docs/**`, root `package.json` | main agent | Ask the main agent for script or dependency changes. |
| `shared/src/design/**` | main agent | Design Studio configuration layer (PC simulator only). See [DESIGN_STUDIO.md](DESIGN_STUDIO.md). |
| `dashboard/studio/**` | dashboard-engineer | Design Studio page; builds into `dist/studio/` (generated, never shipped to the tablet). |

Dependencies are installed once at the root (`node_modules/`). Do not run `npm install` for new
packages; ask the main agent. Available: typescript 7, esbuild, vite 8, @vitejs/plugin-react,
react 19, ws, @types/vscode 1.93, @vscode/python-extension, vitest 5, @vscode/test-electron, mocha.

Import shared code by relative path: `../../shared/src` (extension) or `../../shared/src` (dashboard src).
Never copy shared code. Generators, validation and insertion rules live only in `shared/src`.

## 2. Wire protocol

`shared/src/protocol.ts` is the protocol. Key rules:

- HTTP on `http://<host>:<port>` (default port 47615). `GET /` serves the dashboard,
  `GET /api/health`, `POST /api/pair` `{code}` -> `{token, deviceId}`. WebSocket at `/ws`.
- The first WebSocket message must be `auth` within `LIMITS.authTimeoutMs`.
- Every request with a `reqId` gets exactly one `result` message with the same `reqId`.
- `edit.generate` and `edit.insertLine` carry `target {uri, version, cursorLine}`. The extension
  refuses (no edit) unless: active editor exists (NO_EDITOR); its URI equals target.uri
  (WRONG_DOCUMENT); languageId is `python` (NOT_PYTHON); version equals target.version
  (STALE_VERSION); cursor line equals target.cursorLine (CURSOR_MOVED). Check in that order.
- `edit.command` and `cursor.set` carry `target {uri, version}`; URI must match the active editor.
  `deleteLine` and `cursor.set` also require the version to match. `undo`, `redo`, `indent`,
  `outdent`, `nextField`, `save` need the URI only.
- Results for `edit.*` return `data.version` (document version after the change).
- `doc.changes` is sent for each change event of the active document (incremental, ranges refer
  to the text before the event, apply with `applyTextChanges`). A full `context` is sent on
  connect, on active-editor switch, on editor option change, on save, and on `context.request`.
- Open files: `context.files` lists the files in VS Code's text tabs (`{uri, name, relativePath,
  isDirty}`, tab order across editor groups, each uri once, at most `LIMITS.maxOpenFiles`). When a tab
  opens, closes, moves, is renamed or changes unsaved state, a `files` message carries the new list
  (sent only if it differs from the last list every tablet has). `editor.open {uri}` shows a file that
  is already open in a tab, in that tab's group; any other uri -> NOT_OPEN, and nothing is opened. The
  new active editor then arrives as a normal full `context`. Not idempotent-cached (showing twice is harmless).

## 3. Extension module interfaces (needed by tests: no `vscode` import in these files)

### `extension/src/server/companionServer.ts`

```ts
export interface Device { id: string; tokenHash: string; createdAt: number; label: string }
export interface DeviceStore { list(): Promise<Device[]>; add(d: Device): Promise<void>; clear(): Promise<void> }
export class InMemoryDeviceStore implements DeviceStore { /* ... */ }

export interface Connection {
  readonly id: string;
  readonly deviceId: string;
  send(msg: ServerMessage): void;
  close(code?: number, reason?: string): void;
}
export type HandlerResult = { ok: true; data?: ResultData } | { ok: false; error: ProtocolError };
export type RequestMessage = Exclude<ClientMessage, { type: 'auth' } | { type: 'ping' }>;
export interface MessageHandler {
  onConnected(conn: Connection): void | Promise<void>;   // send the initial 'context'
  handle(msg: RequestMessage, conn: Connection): Promise<HandlerResult>;
  onDisconnected?(conn: Connection): void;
}
export interface ServerOptions {
  port: number;                 // 0 = random free port (tests)
  hosts: string[];              // loopback or private IPv4 only; anything else -> start() rejects
  staticDir: string | null;     // built dashboard dir, null in tests
  devices: DeviceStore;
  handler: MessageHandler;
  log?: (line: string) => void;
  limits?: Partial<typeof LIMITS>;  // tests may shrink timeouts and limits
  onIdle?: () => void;          // no authenticated connection for limits.idleStopMs
}
export interface CompanionServer {
  start(): Promise<void>;       // rejects with an Error whose .code is 'EADDRINUSE' if taken
  stop(): Promise<void>;        // closes every socket and listener
  createPairingCode(): { code: string; expiresAt: number };  // 6 digits, single use, replaces the previous one
  broadcast(msg: ServerMessage): void;   // authenticated connections only
  revokeAll(): Promise<void>;   // devices.clear() + close sockets with 4401
  readonly connectionCount: number;
  readonly port: number;        // actual port after start()
  readonly urls: string[];      // e.g. ['http://127.0.0.1:47615', 'http://192.168.100.148:47615']
}
export function createCompanionServer(opts: ServerOptions): CompanionServer;
export function isAllowedBindAddress(addr: string): boolean;  // 127.0.0.0/8, 10/8, 172.16/12, 192.168/16
export function privateIPv4Addresses(): string[];             // from os.networkInterfaces()
```

Server behaviour (tests assert these):

- One `http.Server` per host, same handler; WebSocket via `ws` in `noServer` mode on `upgrade`.
- `Host` header must be `<allowed host>:<port>` (allowed = configured hosts + `localhost`), else 403.
  This blocks DNS rebinding.
- Allowed origins: `http://<allowed host>:<port>`. `POST /api/pair` and the WS upgrade require an
  allowed `Origin`, else 403 (upgrade rejected before the handshake completes).
- Static files: only inside `staticDir` (no traversal), unknown path -> `index.html` only for
  `GET /`; otherwise 404. Headers: `Content-Security-Policy` (`default-src 'self'; connect-src 'self'
  ws://<host>:<port>; img-src 'self' data:; style-src 'self' 'unsafe-inline'`),
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`.
- `POST /api/pair`: JSON body max 1 KB, `{code: string}`. Correct, unexpired, unused code -> 200
  `{token, deviceId}`; the code is consumed. Wrong code -> 401. After `maxPairingAttempts` wrong
  attempts the current code is invalidated (later attempts 401 even with the right code). Expired -> 401.
- Token: 32 random bytes, base64url. Store only `sha256(token)` hex; compare with `timingSafeEqual`.
- WS: `maxPayload = maxMessageBytes` (oversize closes with 1009). No `auth` within `authTimeoutMs` ->
  close 4401. Bad token -> send `auth.failed`, close 4401. Before auth, any other message -> close 4401.
- After auth: `auth.ok`, then `handler.onConnected`. `ping` -> `pong`. Messages are parsed with
  `parseClientMessage`; failure -> `{type:'error'}` (and a `result` with ok:false if a `reqId` string
  was readable). Messages per connection are handled sequentially, in order.
- Rate limit: more than `messagesPerSecond` in a rolling second -> `error` RATE_LIMITED and the
  message is dropped; more than 3x the limit -> close 4429.
- Idempotency: for `IDEMPOTENT_TYPES`, the result is cached by `reqId` (LRU of
  `idempotencyCacheSize`, server-wide). A repeated `reqId` re-sends the cached result without calling
  the handler. A handler that throws -> result `INTERNAL` (not cached).
- Idle: `onIdle` fires when there has been no authenticated connection for `idleStopMs`
  (timer starts at `start()` and whenever the last connection closes).

### `extension/src/runner/pythonRunner.ts`

```ts
export interface RunRequest { command: string; args: string[]; file: string; cwd: string; env?: NodeJS.ProcessEnv }
export class PythonRunner extends EventEmitter {
  get current(): RunInfo | null;
  start(req: RunRequest): RunInfo;            // throws Error with .code 'ALREADY_RUNNING'
  write(runId: string, text: string): void;   // writes text + '\n'; emits stdin echo; throws .code 'NOT_RUNNING'
  stop(runId: string): Promise<void>;         // kills the process tree; resolves after 'exited'
  dispose(): void;
  // events: 'started' (RunInfo), 'output' ({runId, stream, data}), 'exited' ({runId, state, exitCode, durationMs})
}
```

- Spawns `command` with `[...args, '-u', file]`, `shell: false`, `windowsHide: true`, cwd,
  env + `PYTHONUNBUFFERED=1`, `PYTHONIOENCODING=utf-8`. Never a shell; never user text in argv.
- Output decoded as UTF-8 streaming; emitted as it arrives (partial lines included, so `input()`
  prompts show before Enter). Stop emitting after `maxRunOutputBytes` total, emit one stderr
  notice `\n[output truncated]\n`.
- Stop on Windows: `execFile('taskkill', ['/PID', String(pid), '/T', '/F'])`; elsewhere SIGKILL.
- `exited.state`: `stopped` if stop() was called, else `completed` for exit code 0, else `failed`.
  Spawn failure (e.g. ENOENT) -> stderr output with the reason, then `exited` failed, exitCode null.

## 4. Extension behaviour (VS Code side)

- Server is off until `Tablet Companion: Start` (or setting `tabletCompanion.autoStart`).
- Settings: `tabletCompanion.port` (47615), `tabletCompanion.allowLan` (true: loopback + private
  LAN IPv4; false: loopback only), `tabletCompanion.autoStart` (false),
  `tabletCompanion.idleStopMinutes` (30), `tabletCompanion.dev.exposePairingCode` (false: when true,
  write the current pairing code to `<first workspace folder>/.tablet-companion/pairing-code.txt`,
  for automated verification only).
- Commands: `tabletCompanion.start`, `.stop`, `.pair` (new code), `.revoke` (modal confirm),
  `.showMenu` (status bar click).
- Pairing notification shows URL + code with buttons "Open in browser" (opens
  `http://127.0.0.1:<port>/#pair=<code>`) and "New code".
- Device tokens: hashes in `context.secrets` (SecretStorage), JSON under one key.
- Insertion: `planInsertion` + `renderSnippet` from shared; `editor.insertSnippet(new SnippetString(text),
  rangeOrPosition, { undoStopBefore: true, undoStopAfter: true, keepWhitespace: true })`.
  `replaceLine` replaces the whole line range; `newLineBelow` inserts `'\n' + text` at the end of the
  cursor line. Indent unit from `editor.options` (`insertSpaces`, `tabSize`).
- Insert Line: same plan, plain `editor.edit` (no snippet), text from `normaliseInsertLineText`,
  cursor placed at the end of the inserted line. Empty text after normalising -> INVALID_PARAMS.
- Commands map: undo -> `undo`, redo -> `redo`, indent -> `editor.action.indentLines`, outdent ->
  `editor.action.outdentLines`, deleteLine -> `editor.action.deleteLines`, nextField ->
  `jumpToNextSnippetPlaceholder`, save -> `document.save()` (false -> SAVE_FAILED).
- Run: only the active editor's document, `python`, not untitled (UNTITLED), inside a workspace
  folder when one is open (OUTSIDE_WORKSPACE). Save first if dirty (failure -> SAVE_FAILED).
  Interpreter: Python extension API `environments.getActiveEnvironmentPath(uri).path`, else setting
  `python.defaultInterpreterPath` (if not plain `python`), else `py -3` on Windows / `python3`.
- Activation returns `{ testApi }` exposing the editor bridge and server for integration tests.

## 5. Dashboard behaviour

- Served by the extension from `extension/media/dashboard/` (Vite `base: './'`). It connects to
  `ws://${location.host}/ws`; no hard-coded host.
- Pairing: `#pair=<code>` in the URL auto-pairs; otherwise a 6-digit code form. Token in
  `localStorage` (`tabletCompanion.token`). `auth.failed` clears it and shows pairing again.
- Reconnect with back-off 1, 2, 4, 8, 15 s; `ping` every 10 s; no message for 25 s -> reconnect.
- After reconnect the server sends a full `context`. A request without a result when the socket
  dropped is shown as "unknown outcome; check the code" and is never auto-resent.
- Layout for 1280x800 CSS px landscape (Galaxy Tab A9+): top bar; code viewer left (~60%); control
  panel right with tabs Structures, Statements, Edit, Run; output drawer at the bottom. Touch targets
  >= 48 px. States: connecting, unpaired, disconnected/reconnecting, no editor, not Python,
  stale (STALE_VERSION / CURSOR_MOVED -> refresh and ask to confirm again), running, error.
- File switcher (`FileSwitcher.tsx`): the code card's file name is a button (44 px tall) that opens
  the list of `files` laid over it (its top edge on the button's top edge, opening downwards; 56 px
  rows: icon, name + folder, unsaved dot, check on the active file). A tap picks (on click, so scrolling
  never picks), a press scales the row (no highlight), a tap outside closes without reaching the code,
  arrows / Home / End / Enter / Escape work from a keyboard (with a highlight). With no `files` (older extension) the
  name is plain text.
- Previews come from `buildTemplate` + `renderPreview` using the editor's indent style and
  `planInsertion` for the base indent, so the preview equals what will be inserted.
