// Control tabs: Structures, Statements (Insert Line + quick/input/print), Edit, Run.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GENERATORS, normaliseInsertLineText, LIMITS, type EditCommand, type GeneratorKind } from '../../shared/src';
import type { AppState } from './client';
import { client } from './client';
import { EDIT_BUTTONS, useAction, useEditability, useEditCommand } from './edit';
import { GeneratorForm, PreviewBox } from './Forms';
import { StatusLine } from './ui';
import { SHORTCUTS, useShortcuts } from './shortcuts';

function Disabled({ reason }: { reason: string }) {
  return <p className="disabled-note" role="note">{reason}</p>;
}

type Sel = GeneratorKind | 'insertLine';

function KindPicker({ kinds, value, onChange, extra }: {
  kinds: GeneratorKind[]; value: Sel; onChange: (k: Sel) => void; extra?: { id: Sel; label: string };
}) {
  const [fade, setFade] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const measure = () => {
    const el = ref.current;
    if (el) setFade(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
  };
  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  return (
    <div className={fade ? 'picker-wrap fade' : 'picker-wrap'}>
      <div className="picker" role="tablist" ref={ref} onScroll={measure}>
        {extra && (
          <button type="button" role="tab" aria-selected={value === extra.id} className={value === extra.id ? 'pick on' : 'pick'}
            onClick={() => onChange(extra.id)}>{extra.label}</button>
        )}
        {kinds.map((k) => {
          const info = GENERATORS.find((g) => g.kind === k)!;
          return (
            <button key={k} type="button" role="tab" aria-selected={value === k} className={value === k ? 'pick on' : 'pick'}
              onClick={() => onChange(k)}>{info.label}</button>
          );
        })}
      </div>
    </div>
  );
}

/** Keeps every form mounted (so typed values survive tab switches) and shows only the selected one. */
function GeneratorGroup({ group, state, extra }: {
  group: 'structures' | 'statements'; state: AppState; extra?: { id: Sel; label: string; node: ReactNode };
}) {
  const infos = GENERATORS.filter((g) => g.group === group);
  const [sel, setSel] = useState<Sel>(extra ? extra.id : infos[0].kind);
  const e = useEditability(state);
  return (
    <div className="tab-body">
      {!e.ok && <Disabled reason={e.reason} />}
      <KindPicker kinds={infos.map((i) => i.kind)} value={sel} onChange={setSel} extra={extra} />
      {extra && <div hidden={sel !== extra.id}>{extra.node}</div>}
      {infos.map((info) => (
        <div key={info.kind} hidden={info.kind !== sel}><GeneratorForm info={info} state={state} /></div>
      ))}
    </div>
  );
}

export function StructuresTab({ state }: { state: AppState }) {
  return <GeneratorGroup group="structures" state={state} />;
}

// ------------------------------------------------------------------ statements

const SYMBOLS = ['(', ')', '[', ']', ':', '=', '"', "'", '{', '}', ',', '.', '+', '-', '*', '/'];

function InsertLine({ state }: { state: AppState }) {
  const e = useEditability(state);
  const { busy, status, run } = useAction();
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const clean = normaliseInsertLineText(text);
  const tooLong = clean.length > LIMITS.maxLineText;
  const control = /[\u0000-\u0008\u000a-\u001f\u007f]/.test(clean);
  const err = tooLong ? `Use at most ${LIMITS.maxLineText} characters.` : control ? 'Control characters are not allowed.' : null;
  const canInsert = e.ok && clean !== '' && !err && !busy;

  const addSymbol = (s: string) => {
    const el = input.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + s + text.slice(end);
    setText(next);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + s.length, start + s.length); });
  };

  const insert = async () => {
    if (!e.ok || !canInsert) return;
    const r = await run(
      { type: 'edit.insertLine', target: { uri: e.ed.uri, version: e.ed.version, cursorLine: e.cursorLine }, text: clean },
      'Line inserted.',
    );
    if (r.ok) setText('');
    if (!window.matchMedia('(pointer: coarse)').matches) input.current?.focus();
    else (document.activeElement as HTMLElement | null)?.blur();
  };

  const where = e.ok ? `${e.ed.relativePath} : line ${e.cursorLine + 1} (${e.plan.mode === 'replaceLine' ? 'replaces the blank line' : 'inserted below the line'})` : null;
  const previewText = e.ok && clean !== '' ? e.plan.baseIndent + clean : null;

  return (
    <section className="card" aria-label="Insert Line">
      <h2 className="card-title">Insert Line</h2>
      <p className="evidence">Types one line at the cursor; indentation is added for you.</p>
      <div className="row">
        <input ref={input} className={err ? 'input mono err' : 'input mono'} value={text} placeholder="total = total + price"
          aria-label="Line of code" onChange={(ev) => setText(ev.target.value)}
          onKeyDown={(ev) => { if (ev.key === 'Enter') { ev.preventDefault(); void insert(); } }}
          autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false} enterKeyHint="send" />
        <button type="button" className="btn primary" disabled={!canInsert} onClick={insert}>Insert</button>
      </div>
      <div className="keys" aria-label="Symbol keys">
        {SYMBOLS.map((s) => (
          <button key={s} type="button" className="key mono" onMouseDown={(ev) => ev.preventDefault()} onClick={() => addSymbol(s)}>{s}</button>
        ))}
      </div>
      {err && <p className="issue err">{err}</p>}
      <div className="preview-head">
        <span className="field-label">Preview</span>
        <span className={where ? 'target' : 'target off'}>{where ?? (e.ok ? '' : e.reason)}</span>
      </div>
      <PreviewBox text={previewText} placeholderText="Type a line to see where it goes." />
      <StatusLine status={status} />
    </section>
  );
}

export function StatementsTab({ state }: { state: AppState }) {
  return <GeneratorGroup group="statements" state={state} extra={{ id: 'insertLine', label: 'Insert Line', node: <InsertLine state={state} /> }} />;
}

// ------------------------------------------------------------------ edit


export function EditTab({ state }: { state: AppState }) {
  const ed = state.editor;
  const { ready, busy, status, go } = useEditCommand(state);
  return (
    <div className="tab-body">
      {!ready && <Disabled reason={state.conn !== 'connected' ? 'Not connected to VS Code.' : 'No editor open in VS Code.'} />}
      <section className="card" aria-label="Edit">
        <h2 className="card-title">Edit</h2>
        {ed && <p className="evidence">{ed.relativePath}{ed.isDirty ? ' - unsaved changes' : ' - saved'}</p>}
        <div className="grid">
          {EDIT_BUTTONS.map((b) => (
            <button key={b.cmd} type="button" className={`btn big${b.cmd === 'deleteLine' ? ' danger' : ''}${b.cmd === 'save' ? ' primary' : ''}`}
              disabled={!ready || busy} title={b.hint} onClick={() => go(b.cmd, b.label)}>{b.label}</button>
          ))}
        </div>
        {status && <StatusLine status={status} />}
      </section>
      <section className="card" aria-label="Device">
        <h2 className="card-title">This device</h2>
        <UnpairButton />
      </section>
    </div>
  );
}

// Unpair asks in place, as an iPad app does (a destructive button, then Unpair / Cancel), not with a
// browser confirm() dialog. The question disappears on its own after 6 s.
function UnpairButton() {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const t = setTimeout(() => setAsking(false), 6000);
    return () => clearTimeout(t);
  }, [asking]);
  if (!asking) return <button type="button" className="btn ghost" onClick={() => setAsking(true)}>Unpair this device</button>;
  return (
    <div className="confirm" role="group" aria-label="Unpair this tablet from VS Code?">
      <p className="confirm-q">Unpair this tablet from VS Code? You will need a new pairing code.</p>
      <div className="actions">
        <button type="button" className="btn danger" onClick={() => client.forget()}>Unpair</button>
        <button type="button" className="btn ghost" autoFocus onClick={() => setAsking(false)}>Cancel</button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ run

export function runLabel(state: AppState): string {
  switch (state.runState) {
    case 'running': return 'Running';
    case 'completed': return `Finished (exit ${state.exitCode ?? '?'})`;
    case 'failed': return state.exitCode === null ? 'Failed to start' : `Failed (exit ${state.exitCode})`;
    case 'stopped': return 'Stopped';
    default: return 'Idle';
  }
}

/** `keys`: this copy answers F5 / Shift+F5 (only one copy should, the one always on screen). */
export function RunControls({ state, keys = false }: { state: AppState; keys?: boolean }) {
  const ed = state.editor;
  const { busy, status, run } = useAction();
  const running = state.runState === 'running' && !!state.run;
  const isPy = ed?.languageId === 'python';
  const canRun = state.conn === 'connected' && !!ed && isPy && !running && !busy;
  const start = () => { if (ed) void run({ type: 'run.start', target: { uri: ed.uri } }, 'Started.'); };
  const stop = () => { if (state.run) void run({ type: 'run.stop', runId: state.run.runId }, 'Stop requested.'); };
  const canStop = running && !busy && state.conn === 'connected';
  useShortcuts(keys ? ['run', 'stop'] : [], (s) => { if (s === 'run' && canRun) start(); else if (s === 'stop' && canStop) stop(); });
  return (
    <>
      <div className="actions">
        {running
          ? <button type="button" className="btn danger big run-btn" disabled={busy || state.conn !== 'connected'} onClick={stop}
              title={`Stop (${SHORTCUTS.stop.label})`} aria-keyshortcuts={SHORTCUTS.stop.aria}>Stop</button>
          : <button type="button" className="btn primary big run-btn" disabled={!canRun} onClick={start}
              title={`Run (${SHORTCUTS.run.label})`} aria-keyshortcuts={SHORTCUTS.run.aria}>Run</button>}
        <span className={`pill run-${state.runState}`}>{runLabel(state)}</span>
      </div>
      <StatusLine status={status} />
    </>
  );
}

export function RunTab({ state }: { state: AppState }) {
  const ed = state.editor;
  const reason = state.conn !== 'connected' ? 'Not connected to VS Code.'
    : !ed ? 'No editor open in VS Code.'
    : ed.languageId !== 'python' ? `Not a Python file: ${ed.relativePath} (language: ${ed.languageId}).`
    : null;
  return (
    <div className="tab-body">
      {reason && <Disabled reason={reason} />}
      <section className="card" aria-label="Run">
        <h2 className="card-title">Run</h2>
        <p className="evidence">{ed ? `Runs ${ed.relativePath} with the Python interpreter chosen in VS Code.` : 'Open a Python file in VS Code.'}</p>
        <RunControls state={state} />
        <dl className="facts">
          <dt>State</dt><dd>{runLabel(state)}</dd>
          <dt>File</dt><dd className="mono">{state.run?.file ?? ed?.relativePath ?? '-'}</dd>
          <dt>Interpreter</dt><dd className="mono">{state.run?.interpreter ?? '-'}</dd>
          {state.durationMs !== null && state.runState !== 'running' && (<><dt>Duration</dt><dd>{(state.durationMs / 1000).toFixed(2)} s</dd></>)}
        </dl>
        <p className="evidence">Output and input are in the drawer at the bottom.</p>
      </section>
    </div>
  );
}
