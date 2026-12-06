// Shared hooks: can we edit right now (and where), and a request runner with inline status.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { indentUnit, planInsertion, type EditCommand, type EditorInfo, type InsertionPlan } from '../../shared/src';
import { client, STALE_CODES, STALE_MESSAGE, type AppState, type Req, type ReqResult } from './client';

export type Editability =
  | { ok: true; ed: EditorInfo; cursorLine: number; plan: InsertionPlan; unit: string; lines: string[] }
  | { ok: false; reason: string; ed: EditorInfo | null };

export function computeEditability(s: AppState): Editability {
  const ed = s.editor;
  if (s.conn !== 'connected') {
    return { ok: false, ed, reason: s.conn === 'connecting' ? 'Connecting to VS Code...' : 'Not connected to VS Code.' };
  }
  if (!ed) return { ok: false, ed, reason: 'No editor open in VS Code. Open a Python file.' };
  if (ed.languageId !== 'python') {
    return { ok: false, ed, reason: `Not a Python file: ${ed.relativePath} (language: ${ed.languageId}). Open a .py file.` };
  }
  if (ed.truncated) return { ok: false, ed, reason: 'This file is too large to edit from the tablet.' };
  const cursorLine = Math.max(0, Math.min(ed.cursor.line, s.lines.length - 1));
  try {
    const plan = planInsertion(s.lines, cursorLine, ed.indent);
    return { ok: true, ed, cursorLine, plan, unit: indentUnit(ed.indent), lines: s.lines };
  } catch (e) {
    return { ok: false, ed, reason: (e as Error).message };
  }
}

export function useEditability(s: AppState): Editability {
  return useMemo(() => computeEditability(s), [s.conn, s.editor, s.lines]); // eslint-disable-line react-hooks/exhaustive-deps
}

export type Tone = 'ok' | 'error' | 'warn';
export interface Status { tone: Tone; text: string }

export function describeFailure(r: Extract<ReqResult, { ok: false }>): Status {
  if (STALE_CODES.includes(r.code)) return { tone: 'warn', text: STALE_MESSAGE };
  if (r.code === 'UNKNOWN_OUTCOME') return { tone: 'warn', text: r.message };
  return { tone: 'error', text: r.message };
}

/** Runs one request at a time and keeps an inline status for it. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const run = useCallback(async (req: Req, okText?: string): Promise<ReqResult> => {
    window.clearTimeout(timer.current);
    setBusy(true);
    setStatus(null);
    const r = await client.request(req);
    setBusy(false);
    if (r.ok) {
      if (okText) {
        setStatus({ tone: 'ok', text: okText });
        timer.current = window.setTimeout(() => setStatus(null), 4000);
      }
    } else {
      setStatus(describeFailure(r));
    }
    return r;
  }, []);

  return { busy, status, run, clear: () => setStatus(null) };
}

/** The editor commands, in the order the Edit tab shows them. The ribbon groups the same list. */
export const EDIT_BUTTONS: readonly { cmd: EditCommand; label: string; hint: string }[] = [
  { cmd: 'nextField', label: 'Next field', hint: 'Jump to the next placeholder' },
  { cmd: 'indent', label: 'Indent', hint: 'Move the line right' },
  { cmd: 'outdent', label: 'Outdent', hint: 'Move the line left' },
  { cmd: 'undo', label: 'Undo', hint: '' },
  { cmd: 'redo', label: 'Redo', hint: '' },
  { cmd: 'deleteLine', label: 'Delete line', hint: 'Removes the cursor line' },
  { cmd: 'save', label: 'Save', hint: 'Saves the file in VS Code' },
];
export const EDIT_LABEL: Readonly<Record<EditCommand, string>> = Object.fromEntries(EDIT_BUTTONS.map((b) => [b.cmd, b.label])) as Record<EditCommand, string>;

/** Sends one editor command for the open file (Edit tab and ribbon), with an inline status. */
export function useEditCommand(s: AppState) {
  const ed = s.editor;
  const { busy, status, run } = useAction();
  const [last, setLast] = useState('');
  const ready = s.conn === 'connected' && !!ed;
  const go = async (cmd: EditCommand, label: string = EDIT_LABEL[cmd]) => {
    if (!ed) return;
    setLast(label);
    await run({ type: 'edit.command', target: { uri: ed.uri, version: ed.version }, command: cmd }, `${label}: done.`);
  };
  /** The status with the failing command named, as the Edit tab shows it. */
  const shown: Status | null = status && (status.tone === 'ok' ? status : { ...status, text: `${last} failed. ${status.text}` });
  return { ready, busy, status: shown, go };
}
