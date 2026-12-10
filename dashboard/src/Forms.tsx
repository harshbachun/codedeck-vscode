// Generator forms: fields, live validation, exact preview, target and Insert.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildTemplate,
  renderPreview,
  validateGenerator,
  type FunctionParam,
  type GeneratorInfo,
  type GeneratorKind,
  type GeneratorParams,
  type InputValueType,
  type PreviewStop,
  type QuickStatement,
  type ValidationResult,
} from '../../shared/src';
import type { AppState } from './client';
import { useAction, useEditability } from './edit';
import { StatusLine } from './ui';
import { CodeText } from './Code';

type PerKind<K extends GeneratorKind> = Extract<GeneratorParams, { kind: K }>;

export function defaultParams(kind: GeneratorKind): GeneratorParams {
  switch (kind) {
    case 'function': return { kind, name: '', params: [] };
    case 'if': return { kind, condition: '' };
    case 'ifElse': return { kind, condition: '' };
    case 'ifElifElse': return { kind, conditions: ['', ''], includeElse: true };
    case 'while': return { kind, condition: '' };
    case 'forRange': return { kind, variable: 'i', start: '', stop: '' };
    case 'forEach': return { kind, variable: 'item', sequence: '' };
    case 'input': return { kind, variable: '', prompt: '', valueType: 'str' };
    case 'print': return { kind, message: '', fString: false };
    case 'quick': return { kind, statement: 'return' };
  }
}

/** Params as sent to the extension: no empty optional values. */
function toWire(p: GeneratorParams): GeneratorParams {
  if (p.kind === 'function') {
    return {
      ...p,
      params: p.params.map((x): FunctionParam =>
        x.default !== undefined && x.default.trim() !== '' ? { name: x.name, default: x.default } : { name: x.name }),
    };
  }
  if (p.kind === 'forRange' && (p.start ?? '').trim() === '') {
    return { kind: 'forRange', variable: p.variable, stop: p.stop };
  }
  return p;
}

function hasError(v: ValidationResult, field: string): boolean {
  return v.errors.some((e) => e.field === field);
}
function hasWarning(v: ValidationResult, field: string): boolean {
  return v.warnings.some((e) => e.field === field);
}

function Field(props: {
  label: string; value: string; onChange: (v: string) => void; v: ValidationResult; field: string;
  placeholder?: string; mono?: boolean; hint?: string;
}) {
  const cls = hasError(props.v, props.field) ? 'input err' : hasWarning(props.v, props.field) ? 'input warn' : 'input';
  return (
    <label className="field">
      <span className="field-label">{props.label}</span>
      <input
        className={`${cls}${props.mono === false ? '' : ' mono'}`}
        value={props.value}
        placeholder={props.placeholder}
        onChange={(e) => props.onChange(e.target.value)}
        autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false}
      />
      {props.hint && <span className="field-hint">{props.hint}</span>}
    </label>
  );
}

function Segmented<T extends string>(props: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="segmented" role="radiogroup">
      {props.options.map((o) => (
        <button
          key={o.value} type="button" role="radio" aria-checked={props.value === o.value}
          className={props.value === o.value ? 'seg on' : 'seg'} onClick={() => props.onChange(o.value)}
        >{o.label}</button>
      ))}
    </div>
  );
}

function Toggle(props: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={props.checked} className={props.checked ? 'toggle on' : 'toggle'}
      onClick={() => props.onChange(!props.checked)}>
      <span className="knob" />{props.label}
    </button>
  );
}

// ------------------------------------------------------------------ per-kind fields

function FunctionFields({ p, set, v }: { p: PerKind<'function'>; set: (p: PerKind<'function'>) => void; v: ValidationResult }) {
  const setParam = (i: number, patch: Partial<FunctionParam>) =>
    set({ ...p, params: p.params.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const chipsRef = useRef<HTMLDivElement>(null);
  const prevLen = useRef(p.params.length);
  useEffect(() => {
    if (p.params.length > prevLen.current) {
      const inputs = chipsRef.current?.querySelectorAll<HTMLInputElement>('input[data-role="param-name"]');
      inputs?.[inputs.length - 1]?.focus();
    }
    prevLen.current = p.params.length;
  }, [p.params.length]);
  return (
    <>
      <Field label="Function name" field="name" v={v} value={p.name} placeholder="calculate_total" onChange={(name) => set({ ...p, name })} />
      <div className="field">
        <div className="field-head">
          <span className="field-label">Parameters ({p.params.length}/12)</span>
          <button type="button" className="btn ghost" disabled={p.params.length >= 12}
            onClick={() => set({ ...p, params: [...p.params, { name: '' }] })}>+ Add parameter</button>
        </div>
        <div className="chips" ref={chipsRef}>
          {p.params.map((x, i) => {
            const bad = hasError(v, `params.${i}.name`) || hasError(v, `params.${i}.default`);
            return (
              <div className={bad ? 'chip err' : 'chip'} key={i}>
                <input className="chip-input mono" data-role="param-name" aria-label={`Parameter ${i + 1} name`} placeholder="name" value={x.name}
                  onChange={(e) => setParam(i, { name: e.target.value })}
                  autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false} />
                <span className="chip-eq">=</span>
                <input className="chip-input mono" aria-label={`Parameter ${i + 1} default value`} placeholder="default (optional)" value={x.default ?? ''}
                  onChange={(e) => setParam(i, { default: e.target.value })}
                  autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false} />
                <button type="button" className="chip-x" aria-label={`Remove parameter ${i + 1}`}
                  onClick={() => set({ ...p, params: p.params.filter((_, j) => j !== i) })}>&times;</button>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

function ElifFields({ p, set, v }: { p: PerKind<'ifElifElse'>; set: (p: PerKind<'ifElifElse'>) => void; v: ValidationResult }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const prevLen = useRef(p.conditions.length);
  useEffect(() => {
    if (p.conditions.length > prevLen.current) {
      const inputs = boxRef.current?.querySelectorAll<HTMLInputElement>('input');
      inputs?.[inputs.length - 1]?.focus();
    }
    prevLen.current = p.conditions.length;
  }, [p.conditions.length]);
  return (
    <div ref={boxRef}>
      {p.conditions.map((c, i) => (
        <div className="row" key={i}>
          <Field label={i === 0 ? 'if condition' : `elif condition ${i}`} field={`conditions.${i}`} v={v} value={c}
            placeholder="x > 0" onChange={(t) => set({ ...p, conditions: p.conditions.map((x, j) => (j === i ? t : x)) })} />
          {i >= 2 && (
            <button type="button" className="btn icon" aria-label={`Remove condition ${i + 1}`}
              onClick={() => set({ ...p, conditions: p.conditions.filter((_, j) => j !== i) })}>&times;</button>
          )}
        </div>
      ))}
      <div className="row wrap">
        <button type="button" className="btn ghost" disabled={p.conditions.length >= 6}
          onClick={() => set({ ...p, conditions: [...p.conditions, ''] })}>+ Add elif</button>
        <Toggle label="Include else" checked={p.includeElse} onChange={(includeElse) => set({ ...p, includeElse })} />
      </div>
    </div>
  );
}

function Fields({ p, set, v }: { p: GeneratorParams; set: (p: GeneratorParams) => void; v: ValidationResult }) {
  switch (p.kind) {
    case 'function':
      return <FunctionFields p={p} set={set} v={v} />;
    case 'if':
    case 'ifElse':
    case 'while':
      return <Field label="Condition" field="condition" v={v} value={p.condition} placeholder="score >= 50" onChange={(condition) => set({ ...p, condition })} />;
    case 'ifElifElse':
      return <ElifFields p={p} set={set} v={v} />;
    case 'forRange':
      return (
        <>
          <Field label="Loop variable" field="variable" v={v} value={p.variable} onChange={(variable) => set({ ...p, variable })} />
          <div className="row">
            <Field label="Start (optional)" field="start" v={v} value={p.start ?? ''} placeholder="1" onChange={(start) => set({ ...p, start })} />
            <Field label="Stop" field="stop" v={v} value={p.stop} placeholder="10" onChange={(stop) => set({ ...p, stop })} />
          </div>
        </>
      );
    case 'forEach':
      return (
        <>
          <Field label="Loop variable" field="variable" v={v} value={p.variable} onChange={(variable) => set({ ...p, variable })} />
          <Field label="List or string" field="sequence" v={v} value={p.sequence} placeholder="names" onChange={(sequence) => set({ ...p, sequence })} />
        </>
      );
    case 'input':
      return (
        <>
          <Field label="Variable name" field="variable" v={v} value={p.variable} placeholder="age" onChange={(variable) => set({ ...p, variable })} />
          <Field label="Prompt text" field="prompt" v={v} mono={false} value={p.prompt} placeholder="Enter your age: " onChange={(prompt) => set({ ...p, prompt })} />
          <div className="field">
            <span className="field-label">Convert to</span>
            <Segmented<InputValueType> value={p.valueType} onChange={(valueType) => set({ ...p, valueType })}
              options={[{ value: 'str', label: 'text (str)' }, { value: 'int', label: 'whole number (int)' }, { value: 'float', label: 'decimal (float)' }]} />
          </div>
        </>
      );
    case 'print':
      return (
        <>
          <Field label="Message" field="message" v={v} mono={false} value={p.message} placeholder="Total: {total}" onChange={(message) => set({ ...p, message })} />
          <Toggle label="f-string (use {variables} in the text)" checked={p.fString} onChange={(fString) => set({ ...p, fString })} />
        </>
      );
    case 'quick':
      return (
        <div className="field">
          <span className="field-label">Statement</span>
          <Segmented<QuickStatement> value={p.statement} onChange={(statement) => set({ kind: 'quick', statement })}
            options={[{ value: 'return', label: 'return' }, { value: 'break', label: 'break' }, { value: 'continue', label: 'continue' }, { value: 'comment', label: '# comment' }]} />
        </div>
      );
  }
}

// ------------------------------------------------------------------ the form

/** Flatten params into field-name -> value, matching the `field` names used by validateGenerator. */
function flatten(p: unknown, prefix = '', out = new Map<string, string>()): Map<string, string> {
  if (Array.isArray(p)) {
    out.set(`${prefix}#len`, String(p.length));
    p.forEach((x, i) => flatten(x, `${prefix}.${i}`, out));
  } else if (p && typeof p === 'object') {
    for (const [k, x] of Object.entries(p)) flatten(x, prefix === '' ? k : `${prefix}.${k}`, out);
  } else {
    out.set(prefix, String(p));
  }
  return out;
}

/** Fields whose value differs between two param sets (a list resize touches the list itself). */
function changedFields(a: GeneratorParams, b: GeneratorParams): { touched: string[]; resized: string[] } {
  const fa = flatten(a);
  const fb = flatten(b);
  const touched: string[] = [];
  const resized: string[] = [];
  for (const [k, val] of fb) {
    if (fa.get(k) !== val && k.endsWith('#len')) resized.push(k.slice(0, -4));
  }
  for (const [k, val] of fb) {
    if (fa.get(k) === val) continue;
    if (k.endsWith('#len')) touched.push(k.slice(0, -4));
    else if (!resized.some((list) => k.startsWith(list + '.'))) touched.push(k);
  }
  return { touched, resized };
}

export function GeneratorForm({ info, state }: { info: GeneratorInfo; state: AppState }) {
  const [params, setParamsRaw] = useState<GeneratorParams>(() => defaultParams(info.kind));
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [attempted, setAttempted] = useState(false);
  const e = useEditability(state);
  const { busy, status, run } = useAction();

  const sectionRef = useRef<HTMLElement>(null);
  const [resetTick, setResetTick] = useState(0);
  useEffect(() => {
    if (resetTick === 0) return;
    if (window.matchMedia('(pointer: coarse)').matches) {
      // Touch: avoid raising the soft keyboard; park focus on the heading instead.
      headingRef.current?.focus({ preventScroll: true });
      return;
    }
    sectionRef.current?.querySelector<HTMLElement>('input, button[role="radio"], button[role="switch"]')?.focus();
  }, [resetTick]);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const setParams = (next: GeneratorParams) => {
    const { touched: t, resized } = changedFields(params, next);
    setTouched((prev) => {
      const s = new Set(prev);
      for (const list of resized) for (const k of [...s]) if (k.startsWith(`${list}.`)) s.delete(k);
      t.forEach((k) => s.add(k));
      return s;
    });
    setParamsRaw(next);
  };

  const v = useMemo(() => validateGenerator(params), [params]);
  // Errors appear only for edited fields (or after an Insert attempt); warnings always.
  const shown = useMemo<ValidationResult>(
    () => {
      // Parameter issues (duplicate name, default ordering) depend on other rows, so any touched
      // parameter field reveals them; otherwise they would hide until an Insert attempt.
      const paramTouched = [...touched].some((k) => k.startsWith('params.'));
      return {
        ...v,
        errors: v.errors.filter((i) => attempted || touched.has(i.field) || (i.field.startsWith('params.') && paramTouched)),
      };
    },
    [v, touched, attempted],
  );
  const preview = useMemo(() => {
    if (!v.ok || !e.ok) return null;
    try { return renderPreview(buildTemplate(params), e.plan.baseIndent, e.unit); } catch { return null; }
  }, [v, params, e]);

  const canInsert = v.ok && e.ok && !busy && preview !== null;
  const insertLine = e.ok ? (e.plan.mode === 'replaceLine' ? e.cursorLine + 1 : e.cursorLine + 2) : 0;

  const insert = async () => {
    if (!e.ok || !canInsert) return;
    const r = await run(
      { type: 'edit.generate', target: { uri: e.ed.uri, version: e.ed.version, cursorLine: e.cursorLine }, params: toWire(params) },
      `Inserted ${info.label} at line ${insertLine}.`,
    );
    if (r.ok) {
      // Reset so a second tap cannot insert the same code twice.
      setParamsRaw(defaultParams(info.kind));
      setTouched(new Set());
      setAttempted(false);
      setResetTick((n) => n + 1);
    }
  };

  const targetText = e.ok
    ? `${e.ed.relativePath} : line ${e.cursorLine + 1} (${e.plan.mode === 'replaceLine' ? 'replaces the blank line' : 'inserted below the line'})`
    : null;

  return (
    <section className="card" aria-label={info.label} ref={sectionRef}>
      <h2 className="card-title" tabIndex={-1} ref={headingRef}>{info.label}</h2>
      <p className="evidence">{info.topic} - {info.evidence}</p>
      <Fields p={params} set={setParams} v={shown} />
      <Issues v={shown} />
      <div className="preview-head">
        <span className="field-label">Preview</span>
        {targetText ? <span className="target">{targetText}</span> : <span className="target off">{e.ok ? '' : e.reason}</span>}
      </div>
      <PreviewBox
        text={preview?.text ?? null}
        marks={preview ? preview.stops : undefined}
        placeholderText={v.ok ? (e.ok ? '' : 'Preview unavailable.') : 'Complete the fields above to see the preview.'}
      />
      <div className="actions sticky-actions">
        <span className="guard">
          <button type="button" className="btn primary insert-btn" disabled={!canInsert} onClick={insert}>
            {busy ? 'Inserting...' : e.ok ? `Insert at line ${insertLine}` : 'Insert'}
          </button>
          {!v.ok && <span className="guard-hit" onClick={() => setAttempted(true)} aria-hidden="true" />}
        </span>
        <StatusLine status={status} />
      </div>
    </section>
  );
}

export function Issues({ v }: { v: ValidationResult }) {
  if (v.errors.length === 0 && v.warnings.length === 0) return null;
  return (
    <ul className="issues">
      {v.errors.map((i, n) => <li key={`e${n}`} className="issue err">{i.message}</li>)}
      {v.warnings.map((i, n) => <li key={`w${n}`} className="issue warn">{i.message}</li>)}
    </ul>
  );
}

export function PreviewBox({ text, placeholderText, marks }: {
  text: string | null; placeholderText: string; marks?: readonly PreviewStop[];
}) {
  const lines = useMemo(() => (text === null ? [] : text.split('\n')), [text]);
  if (text === null) return <div className="preview empty">{placeholderText}</div>;
  return (
    <div className="preview">
      <CodeText lines={lines} stops={marks} />
      {marks && marks.length > 0 && (
        <p className="preview-key">
          <span className="caret" /> cursor lands here
          {marks.length > 1 && <> <span className="stop-mark">2</span> next field (use Next field on the Edit tab)</>}
        </p>
      )}
    </div>
  );
}
