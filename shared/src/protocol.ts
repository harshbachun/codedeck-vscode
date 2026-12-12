// Wire protocol between the dashboard (browser) and the extension (authoritative).
// JSON text frames over one WebSocket at ws://<host>:<port>/ws.
// The browser never sends code to insert: generators carry structured params, Insert Line
// carries one validated line of text, commands are names from a fixed list.

import { GENERATOR_KINDS, GeneratorParams, InputValueType, QuickStatement } from './generators';
import { IndentStyle } from './insertion';

export const PROTOCOL_VERSION = 1;
export const DEFAULT_PORT = 47615;
export const WS_PATH = '/ws';
export const PAIR_PATH = '/api/pair';
export const HEALTH_PATH = '/api/health';

export const LIMITS = {
  maxMessageBytes: 64 * 1024,
  maxReqIdLength: 64,
  maxUriLength: 2048,
  maxTokenLength: 200,
  maxLineText: 500,
  maxStdinText: 4096,
  maxFieldLength: 200,
  messagesPerSecond: 30,
  authTimeoutMs: 5_000,
  pairingCodeTtlMs: 120_000,
  maxPairingAttempts: 5,
  idleStopMs: 30 * 60_000,
  maxDocumentChars: 200_000,
  heartbeatMs: 10_000,
  idempotencyCacheSize: 100,
  maxRunOutputBytes: 1_000_000,
  /** Open files listed for the switcher (VS Code's text tabs, first ones kept). */
  maxOpenFiles: 100,
} as const;

// ---------------------------------------------------------------- shared shapes

/** Identifies the exact document state an edit was previewed against. */
export interface EditTarget { uri: string; version: number; cursorLine: number }
export interface DocTarget { uri: string; version: number }

export type EditCommand = 'undo' | 'redo' | 'indent' | 'outdent' | 'deleteLine' | 'nextField' | 'save';
export const EDIT_COMMANDS: readonly EditCommand[] = ['undo', 'redo', 'indent', 'outdent', 'deleteLine', 'nextField', 'save'];

export type RunStream = 'stdout' | 'stderr' | 'stdin';
export type RunEndState = 'completed' | 'failed' | 'stopped';

export interface EditorInfo {
  uri: string;
  fileName: string;
  /** Path relative to the workspace folder, or the full path if outside it. */
  relativePath: string;
  languageId: string;
  version: number;
  isDirty: boolean;
  isUntitled: boolean;
  /** Full text, unless truncated (document longer than LIMITS.maxDocumentChars). */
  text: string;
  truncated: boolean;
  cursor: { line: number; character: number };
  /** Other end of the selection (equals cursor when nothing is selected). */
  anchor?: { line: number; character: number };
  /** First line visible in VS Code (the tablet scrolls to match). */
  topLine?: number;
  indent: IndentStyle;
}

export interface RunInfo { runId: string; file: string; interpreter: string; startedAt: number }

/** Code token categories, matching how VS Code colours Python. */
export type TokenKind = 'kw' | 'storage' | 'const' | 'op' | 'type' | 'bi' | 'fn' | 'var' | 'param' | 'str' | 'cmt' | 'num';
export interface TokenStyle { color?: string; bold?: boolean; italic?: boolean }

/** Colours taken from the active VS Code colour theme. Colours are #rgb / #rrggbb / #rrggbbaa. */
export interface CodeTheme {
  name: string;
  dark: boolean;
  background?: string;
  foreground?: string;
  lineNumber?: string;
  activeLineNumber?: string;
  lineHighlight?: string;
  selection?: string;
  cursor?: string;
  indentGuide?: string;
  /** editor.fontFamily, as a CSS font-family list. */
  fontFamily?: string;
  /** editor.fontSize in px, and the line height in px (0 = automatic). */
  fontSize?: number;
  lineHeight?: number;
  /** Font files the laptop serves for editor.fontFamily (the tablet rarely has fonts like Cascadia Code). */
  fontFaces?: Array<{ family: string; url: string; weight: string; style: 'normal' | 'italic' }>;
  /** editor.fontLigatures: false turns ligatures off (VS Code's default). */
  fontLigatures?: boolean;
  tokens: Partial<Record<TokenKind, TokenStyle>>;
}

/**
 * Exact colours of the open file, computed by the extension with VS Code's own grammar, theme,
 * semantic tokens and bracket-pair colours. One line = flat [length, paletteIndex, fontStyle, ...];
 * fontStyle bits: 1 italic, 2 bold, 4 underline, 8 strikethrough.
 */
export type PaintLine = number[];
export interface PaintMessage {
  type: 'paint';
  uri: string;
  version: number;
  /** Sequence number of this paint, and of the paint it builds on (-1 = full replacement). */
  seq: number;
  base: number;
  palette: string[];
  /** Replace `removed` lines starting at `start` with `lines`. */
  start: number;
  removed: number;
  lines: PaintLine[];
}

export const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/** One file open in a VS Code text tab (listed once, even when open in several editor groups). */
export interface OpenFile {
  uri: string;
  /** The tab's label, normally the file name. */
  name: string;
  /** Path relative to the workspace folder, or the full path if outside it. */
  relativePath: string;
  isDirty: boolean;
}

export interface EditorContext {
  workspace: string | null;
  editor: EditorInfo | null;
  run: RunInfo | null;
  /** Active VS Code theme colours; absent or null when they could not be read. */
  theme?: CodeTheme | null;
  /** Files open in VS Code's text tabs, in tab order (absent from older extensions). */
  files?: OpenFile[];
}

/** One VS Code content change. Ranges refer to the document BEFORE this event. */
export interface TextChange {
  startLine: number;
  startCharacter: number;
  endLine: number;
  endCharacter: number;
  text: string;
}

export type ErrorCode =
  | 'UNAUTHORIZED' | 'INVALID_MESSAGE' | 'UNKNOWN_TYPE' | 'TOO_LARGE' | 'RATE_LIMITED'
  | 'NO_EDITOR' | 'NOT_PYTHON' | 'WRONG_DOCUMENT' | 'STALE_VERSION' | 'CURSOR_MOVED'
  | 'INVALID_PARAMS' | 'EDIT_FAILED' | 'SAVE_FAILED' | 'UNTITLED' | 'OUTSIDE_WORKSPACE'
  | 'ALREADY_RUNNING' | 'NOT_RUNNING' | 'NO_INTERPRETER' | 'NOT_OPEN' | 'INTERNAL';

export interface ProtocolError { code: ErrorCode; message: string }

// ---------------------------------------------------------------- client -> server

export type ClientMessage =
  | { type: 'auth'; token: string }
  | { type: 'ping' }
  | { type: 'context.request'; reqId: string }
  | { type: 'edit.generate'; reqId: string; target: EditTarget; params: GeneratorParams }
  | { type: 'edit.insertLine'; reqId: string; target: EditTarget; text: string }
  | { type: 'edit.command'; reqId: string; target: DocTarget; command: EditCommand }
  | { type: 'cursor.set'; reqId: string; target: DocTarget; line: number }
  /** Shows a file that is already open in a VS Code tab (never opens a new one). */
  | { type: 'editor.open'; reqId: string; uri: string }
  | { type: 'run.start'; reqId: string; target: { uri: string } }
  | { type: 'run.stdin'; reqId: string; runId: string; text: string }
  | { type: 'run.stop'; reqId: string; runId: string };

export type ClientMessageType = ClientMessage['type'];

/** Requests that change the document: the router replays the cached result for a repeated reqId. */
export const IDEMPOTENT_TYPES: ReadonlySet<ClientMessageType> = new Set([
  'edit.generate', 'edit.insertLine', 'edit.command', 'run.start',
]);

// ---------------------------------------------------------------- server -> client

export type ResultData = { version?: number; line?: number; runId?: string };

export type ServerMessage =
  | { type: 'auth.ok'; deviceId: string; protocol: number }
  | { type: 'auth.failed'; reason: string }
  | { type: 'pong' }
  | { type: 'context'; context: EditorContext }
  | { type: 'doc.changes'; uri: string; version: number; isDirty: boolean; changes: TextChange[] }
  | { type: 'cursor'; uri: string; line: number; character: number; anchorLine?: number; anchorCharacter?: number }
  | { type: 'view'; uri: string; topLine: number }
  /** The open files changed (a tab opened, closed, moved, or its unsaved state changed). */
  | { type: 'files'; files: OpenFile[] }
  | PaintMessage
  | { type: 'result'; reqId: string; ok: true; data?: ResultData }
  | { type: 'result'; reqId: string; ok: false; error: ProtocolError }
  | { type: 'run.started'; run: RunInfo }
  | { type: 'run.output'; runId: string; stream: RunStream; data: string }
  | { type: 'run.exited'; runId: string; state: RunEndState; exitCode: number | null; durationMs: number }
  | { type: 'error'; error: ProtocolError };

// ---------------------------------------------------------------- HTTP pairing

export interface PairRequest { code: string }
export interface PairResponse { token: string; deviceId: string }

// ---------------------------------------------------------------- runtime validation

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: ProtocolError };

const fail = (code: ErrorCode, message: string): { ok: false; error: ProtocolError } => ({ ok: false, error: { code, message } });

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const isInt = (v: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const isReqId = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= LIMITS.maxReqIdLength && /^[A-Za-z0-9_-]+$/.test(v);
const hasOnly = (o: Obj, keys: string[]) => Object.keys(o).every((k) => keys.includes(k));

function parseDocTarget(v: unknown): DocTarget | null {
  if (!isObj(v) || !hasOnly(v, ['uri', 'version'])) return null;
  if (!isStr(v.uri, LIMITS.maxUriLength) || v.uri.length === 0 || !isInt(v.version)) return null;
  return { uri: v.uri, version: v.version };
}

function parseEditTarget(v: unknown): EditTarget | null {
  if (!isObj(v) || !hasOnly(v, ['uri', 'version', 'cursorLine'])) return null;
  if (!isStr(v.uri, LIMITS.maxUriLength) || v.uri.length === 0 || !isInt(v.version) || !isInt(v.cursorLine)) return null;
  return { uri: v.uri, version: v.version, cursorLine: v.cursorLine };
}

const F = LIMITS.maxFieldLength;

/** Structural check of generator params (types and shape only; see validateGenerator for rules). */
export function parseGeneratorParams(v: unknown): GeneratorParams | null {
  if (!isObj(v) || typeof v.kind !== 'string' || !(GENERATOR_KINDS as readonly string[]).includes(v.kind)) return null;
  switch (v.kind) {
    case 'function': {
      if (!hasOnly(v, ['kind', 'name', 'params']) || !isStr(v.name, F) || !Array.isArray(v.params) || v.params.length > 12) return null;
      const params = [];
      for (const p of v.params) {
        if (!isObj(p) || !hasOnly(p, ['name', 'default']) || !isStr(p.name, F)) return null;
        if (p.default !== undefined && !isStr(p.default, F)) return null;
        params.push(p.default === undefined ? { name: p.name } : { name: p.name, default: p.default as string });
      }
      return { kind: 'function', name: v.name, params };
    }
    case 'if': case 'ifElse': case 'while':
      if (!hasOnly(v, ['kind', 'condition']) || !isStr(v.condition, F)) return null;
      return { kind: v.kind, condition: v.condition };
    case 'ifElifElse':
      if (!hasOnly(v, ['kind', 'conditions', 'includeElse']) || !Array.isArray(v.conditions) || v.conditions.length > 6) return null;
      if (!v.conditions.every((c) => isStr(c, F)) || typeof v.includeElse !== 'boolean') return null;
      return { kind: 'ifElifElse', conditions: v.conditions as string[], includeElse: v.includeElse };
    case 'forRange':
      if (!hasOnly(v, ['kind', 'variable', 'start', 'stop']) || !isStr(v.variable, F) || !isStr(v.stop, F)) return null;
      if (v.start !== undefined && !isStr(v.start, F)) return null;
      return v.start === undefined
        ? { kind: 'forRange', variable: v.variable, stop: v.stop }
        : { kind: 'forRange', variable: v.variable, start: v.start as string, stop: v.stop };
    case 'forEach':
      if (!hasOnly(v, ['kind', 'variable', 'sequence']) || !isStr(v.variable, F) || !isStr(v.sequence, F)) return null;
      return { kind: 'forEach', variable: v.variable, sequence: v.sequence };
    case 'input':
      if (!hasOnly(v, ['kind', 'variable', 'prompt', 'valueType']) || !isStr(v.variable, F) || !isStr(v.prompt, F)) return null;
      if (!(['str', 'int', 'float'] as unknown[]).includes(v.valueType)) return null;
      return { kind: 'input', variable: v.variable, prompt: v.prompt, valueType: v.valueType as InputValueType };
    case 'print':
      if (!hasOnly(v, ['kind', 'message', 'fString']) || !isStr(v.message, F) || typeof v.fString !== 'boolean') return null;
      return { kind: 'print', message: v.message, fString: v.fString };
    case 'quick':
      if (!hasOnly(v, ['kind', 'statement']) || !(['return', 'break', 'continue', 'comment'] as unknown[]).includes(v.statement)) return null;
      return { kind: 'quick', statement: v.statement as QuickStatement };
  }
  return null;
}

/** UTF-8 byte length of a JS string (no DOM or Node APIs, so it works on both sides). */
export function byteLength(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) { n += 4; i++; } else n += 3;
    } else n += 3;
  }
  return n;
}

/** Parse and structurally validate one client frame. Never throws. */
export function parseClientMessage(raw: string): Parsed<ClientMessage> {
  if (raw.length > LIMITS.maxMessageBytes || byteLength(raw) > LIMITS.maxMessageBytes) {
    return fail('TOO_LARGE', 'Message too large.');
  }
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return fail('INVALID_MESSAGE', 'Message is not valid JSON.'); }
  if (!isObj(v) || typeof v.type !== 'string') return fail('INVALID_MESSAGE', 'Message has no type.');
  const bad = (what: string) => fail('INVALID_MESSAGE', `Invalid ${v && (v as Obj).type} message: ${what}.`);
  switch (v.type) {
    case 'auth':
      if (!hasOnly(v, ['type', 'token']) || !isStr(v.token, LIMITS.maxTokenLength) || v.token.length === 0) return bad('token');
      return { ok: true, value: { type: 'auth', token: v.token } };
    case 'ping':
      if (!hasOnly(v, ['type'])) return bad('fields');
      return { ok: true, value: { type: 'ping' } };
    case 'context.request':
      if (!hasOnly(v, ['type', 'reqId']) || !isReqId(v.reqId)) return bad('reqId');
      return { ok: true, value: { type: 'context.request', reqId: v.reqId } };
    case 'edit.generate': {
      if (!hasOnly(v, ['type', 'reqId', 'target', 'params']) || !isReqId(v.reqId)) return bad('reqId');
      const target = parseEditTarget(v.target);
      if (!target) return bad('target');
      const params = parseGeneratorParams(v.params);
      if (!params) return bad('params');
      return { ok: true, value: { type: 'edit.generate', reqId: v.reqId, target, params } };
    }
    case 'edit.insertLine': {
      if (!hasOnly(v, ['type', 'reqId', 'target', 'text']) || !isReqId(v.reqId)) return bad('reqId');
      const target = parseEditTarget(v.target);
      if (!target) return bad('target');
      if (!isStr(v.text, LIMITS.maxLineText) || /[\r\n\u0000-\u0008\u000b-\u001f\u007f]/.test(v.text)) return bad('text');
      return { ok: true, value: { type: 'edit.insertLine', reqId: v.reqId, target, text: v.text } };
    }
    case 'edit.command': {
      if (!hasOnly(v, ['type', 'reqId', 'target', 'command']) || !isReqId(v.reqId)) return bad('reqId');
      const target = parseDocTarget(v.target);
      if (!target) return bad('target');
      if (!(EDIT_COMMANDS as readonly unknown[]).includes(v.command)) return bad('command');
      return { ok: true, value: { type: 'edit.command', reqId: v.reqId, target, command: v.command as EditCommand } };
    }
    case 'cursor.set': {
      if (!hasOnly(v, ['type', 'reqId', 'target', 'line']) || !isReqId(v.reqId)) return bad('reqId');
      const target = parseDocTarget(v.target);
      if (!target || !isInt(v.line)) return bad('target');
      return { ok: true, value: { type: 'cursor.set', reqId: v.reqId, target, line: v.line } };
    }
    case 'editor.open':
      if (!hasOnly(v, ['type', 'reqId', 'uri']) || !isReqId(v.reqId)) return bad('reqId');
      if (!isStr(v.uri, LIMITS.maxUriLength) || v.uri.length === 0) return bad('uri');
      return { ok: true, value: { type: 'editor.open', reqId: v.reqId, uri: v.uri } };
    case 'run.start': {
      if (!hasOnly(v, ['type', 'reqId', 'target']) || !isReqId(v.reqId)) return bad('reqId');
      const t = v.target;
      if (!isObj(t) || !hasOnly(t, ['uri']) || !isStr(t.uri, LIMITS.maxUriLength) || t.uri.length === 0) return bad('target');
      return { ok: true, value: { type: 'run.start', reqId: v.reqId, target: { uri: t.uri } } };
    }
    case 'run.stdin':
      if (!hasOnly(v, ['type', 'reqId', 'runId', 'text']) || !isReqId(v.reqId) || !isReqId(v.runId)) return bad('ids');
      // One line of input: no newlines or other control characters (tab is allowed).
      if (!isStr(v.text, LIMITS.maxStdinText) || /[\u0000-\u0008\u000a-\u001f\u007f]/.test(v.text)) return bad('text');
      return { ok: true, value: { type: 'run.stdin', reqId: v.reqId, runId: v.runId, text: v.text } };
    case 'run.stop':
      if (!hasOnly(v, ['type', 'reqId', 'runId']) || !isReqId(v.reqId) || !isReqId(v.runId)) return bad('ids');
      return { ok: true, value: { type: 'run.stop', reqId: v.reqId, runId: v.runId } };
    default:
      return fail('UNKNOWN_TYPE', `Unknown message type.`);
  }
}

/** Apply VS Code content changes (ranges refer to the pre-event text) to a list of lines. */
export function applyTextChanges(lines: string[], changes: readonly TextChange[]): string[] {
  const sorted = [...changes].sort((a, b) => b.startLine - a.startLine || b.startCharacter - a.startCharacter);
  let out = lines;
  for (const c of sorted) {
    const before = (out[c.startLine] ?? '').slice(0, c.startCharacter);
    const after = (out[c.endLine] ?? '').slice(c.endCharacter);
    const inserted = (before + c.text + after).split(/\r\n|\n/);
    out = [...out.slice(0, c.startLine), ...inserted, ...out.slice(c.endLine + 1)];
  }
  return out;
}
