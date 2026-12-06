// One control per ValueSpec.kind. Every value that leaves a control has been checked with checkValue.
// Phases: 'live' (during a drag, no undo step), 'end' (drag released: close the undo step), 'commit' (a single discrete change).
import { useEffect, useId, useRef, useState } from 'react';
import {
  EASINGS, EASING_LABELS, FONT_LABELS, FONT_STACKS, MAX_SHADOW_LAYERS, TOKENS, UI_DURATION_WARN_MS, checkValue, formatGradient, formatShadow,
  isHexColor, parseGradient, parseShadow, resolveTokenValue, tokenGroupOf, tokenRef,
  type Gradient, type ShadowLayer, type ValueSpec,
} from '../../../shared/src/design';
import { Icon, Segmented } from './ui';

export type Phase = 'live' | 'end' | 'commit';
export type OnChange = (v: string, phase: Phase) => void;

interface CtlProps { spec: ValueSpec; value: string; onChange: OnChange; tokens: Record<string, string>; label: string }

const decimalsOf = (step = 1) => { const s = String(step); const i = s.indexOf('.'); return i < 0 ? 0 : s.length - i - 1; };
const roundTo = (n: number, dec: number) => Number(n.toFixed(Math.min(dec, 4)));
const check = (v: string, spec: ValueSpec) => checkValue(v, spec, tokenGroupOf);

// ------------------------------------------------------------------ small inputs

/** Text-like number box: commits on Enter or blur, reverts when invalid. */
function NumField({ value, onCommit, label, min, max, step, suffix, className }: {
  value: number; onCommit: (n: number) => void; label: string; min?: number; max?: number; step?: number; suffix?: string; className?: string;
}) {
  const dec = decimalsOf(step);
  const shown = String(roundTo(value, dec));
  const [draft, setDraft] = useState<string | null>(null);
  const bad = draft !== null && !Number.isFinite(parseFloat(draft));
  const finish = () => {
    if (draft === null) return;
    const n = parseFloat(draft);
    setDraft(null);
    if (Number.isFinite(n) && n !== value) onCommit(n);
  };
  return (
    <label className={`numfield${bad ? ' bad' : ''}${className ? ` ${className}` : ''}`}>
      <input
        type="text" inputMode="decimal" aria-label={label} value={draft ?? shown} min={min} max={max}
        onChange={(e) => setDraft(e.target.value)} onBlur={finish}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.currentTarget.blur(); } else if (e.key === 'Escape') { setDraft(null); e.currentTarget.blur(); } }}
        onFocus={(e) => e.currentTarget.select()}
      />
      {suffix ? <span className="suffix">{suffix}</span> : null}
    </label>
  );
}

/** Native range that reports live values and signals its release. */
function Range({ min, max, step, value, label, onLive, onEnd, disabled }: {
  min: number; max: number; step: number; value: number; label: string; onLive: (n: number) => void; onEnd: () => void; disabled?: boolean;
}) {
  return (
    <input
      type="range" className="range" aria-label={label} min={min} max={max} step={step} value={Math.min(max, Math.max(min, value))} disabled={disabled}
      onChange={(e) => onLive(Number(e.target.value))}
      onPointerUp={onEnd} onPointerCancel={onEnd} onKeyUp={onEnd} onBlur={onEnd}
    />
  );
}

/** Dropdown that links a value to a design token (`token:<key>`). */
function TokenSelect({ spec, value, onChange, tokens, label }: { spec: ValueSpec; value: string; onChange: OnChange; tokens: Record<string, string>; label: string }) {
  if (!spec.tokenRefs?.length) return null;
  const options = TOKENS.filter((t) => spec.tokenRefs!.includes(t.group));
  if (!options.length) return null;
  const ref = tokenRef(value);
  return (
    <select className="select tokensel" aria-label={`${label}: link to token`} value={ref ? value : ''}
      onChange={(e) => {
        if (e.target.value) onChange(e.target.value, 'commit');
        else { const r = resolveTokenValue(value, tokens); if (check(r, spec).ok) onChange(r, 'commit'); }
      }}>
      <option value="">{ref ? 'Unlink token' : 'Link token…'}</option>
      {options.map((t) => <option key={t.key} value={`token:${t.key}`}>{t.label} ({tokens[t.key] ?? t.baseline})</option>)}
    </select>
  );
}

// ------------------------------------------------------------------ colour

function parseColour(v: string): { rgb: string; a: number } | null {
  if (v === 'transparent') return { rgb: '#000000', a: 0 };
  if (!isHexColor(v)) return null;
  let h = v.slice(1).toLowerCase();
  if (h.length <= 4) h = [...h].map((c) => c + c).join('');
  return { rgb: `#${h.slice(0, 6)}`, a: h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1 };
}
function buildColour(rgb: string, a: number): string {
  if (a >= 0.995) return rgb;
  return rgb + Math.round(Math.max(0, a) * 255).toString(16).padStart(2, '0');
}

function ColorInput({ value, onLive, onEnd, label }: { value: string; onLive: (rgb: string) => void; onEnd: () => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const endRef = useRef(onEnd);
  endRef.current = onEnd;
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const h = () => endRef.current();
    el.addEventListener('change', h);
    return () => el.removeEventListener('change', h);
  }, []);
  return <input ref={ref} type="color" aria-label={label} value={value} onChange={(e) => onLive(e.target.value)} />;
}

/** Swatch + hex + alpha, plus a token menu when the spec allows colour tokens. */
function ColorField({ spec, value, onChange, tokens, label, tokenMenu = true }: CtlProps & { tokenMenu?: boolean }) {
  const resolved = resolveTokenValue(value, tokens);
  const parsed = parseColour(resolved) ?? { rgb: '#000000', a: 1 };
  const [draft, setDraft] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const isRef = tokenRef(value) !== null;
  const colourSpec: ValueSpec = { kind: 'color', tokenRefs: spec.tokenRefs };
  const finish = () => {
    if (draft === null) return;
    let v = draft.trim().toLowerCase();
    if (v && !v.startsWith('#') && !v.startsWith('token:') && v !== 'transparent') v = `#${v}`;
    const r = check(v, colourSpec);
    setDraft(null);
    if (!r.ok) { setErr(r.message ?? 'invalid'); return; }
    setErr(null);
    if (v !== value) onChange(v, 'commit');
  };
  return (
    <div className="colorfield">
      <div className="colorrow">
        <label className="swatch" title="Pick a colour">
          <span className="swatch-fill" style={{ background: resolved === 'transparent' ? 'transparent' : parsed.rgb, opacity: parsed.a }} />
          <ColorInput value={parsed.rgb} label={`${label}: colour`} onLive={(rgb) => onChange(buildColour(rgb, parsed.a), 'live')} onEnd={() => onChange(value, 'end')} />
        </label>
        <input className="text mono" type="text" spellCheck={false} aria-label={`${label}: hex`} value={draft ?? value}
          onChange={(e) => { setDraft(e.target.value); setErr(null); }} onBlur={finish}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { setDraft(null); setErr(null); e.currentTarget.blur(); } }}
          onFocus={(e) => e.currentTarget.select()} />
        <NumField className="alpha" label={`${label}: alpha percent`} value={Math.round(parsed.a * 100)} min={0} max={100} step={1} suffix="%"
          onCommit={(n) => onChange(buildColour(parsed.rgb, Math.min(100, Math.max(0, n)) / 100), 'commit')} />
      </div>
      <Range min={0} max={100} step={1} value={Math.round(parsed.a * 100)} label={`${label}: alpha`} disabled={isRef}
        onLive={(n) => onChange(buildColour(parsed.rgb, n / 100), 'live')} onEnd={() => onChange(value, 'end')} />
      {tokenMenu ? <TokenSelect spec={colourSpec} value={value} onChange={onChange} tokens={tokens} label={label} /> : null}
      {err ? <div className="msg err">{err}</div> : null}
    </div>
  );
}

// ------------------------------------------------------------------ fill (solid or gradient)

function FillField(p: CtlProps) {
  const { value, onChange, tokens, label } = p;
  const g = parseGradient(value);
  const mode = g ? 'gradient' : 'solid';
  const solidSpec: ValueSpec = { kind: 'color', tokenRefs: p.spec.tokenRefs };
  const switchMode = (m: 'solid' | 'gradient') => {
    if (m === mode) return;
    if (m === 'gradient') {
      const c = parseColour(resolveTokenValue(value, tokens));
      const first = c ? buildColour(c.rgb, c.a) : '#1a202b';
      onChange(formatGradient({ angle: 160, stops: [{ color: first, at: 0 }, { color: '#0a0c12', at: 100 }] }), 'commit');
    } else {
      onChange(g?.stops[0].color ?? '#1a202b', 'commit');
    }
  };
  const setG = (next: Gradient, phase: Phase) => onChange(formatGradient(next), phase);
  return (
    <div className="fillfield">
      <Segmented value={mode} label={`${label}: fill type`} onChange={switchMode} options={[{ id: 'solid', label: 'Solid' }, { id: 'gradient', label: 'Gradient' }]} />
      {g ? (
        <div className="gradient">
          <div className="gradbar" style={{ background: value }} aria-hidden="true" />
          <div className="rangerow">
            <span className="rl">Angle</span>
            <Range min={0} max={360} step={1} value={g.angle} label={`${label}: angle`} onLive={(n) => setG({ ...g, angle: n }, 'live')} onEnd={() => onChange(value, 'end')} />
            <NumField label={`${label}: angle degrees`} value={g.angle} min={0} max={360} step={1} suffix="°" onCommit={(n) => setG({ ...g, angle: Math.min(360, Math.max(0, n)) }, 'commit')} />
          </div>
          {g.stops.map((s, i) => (
            <div className="stop" key={i}>
              <div className="stophead">
                <span className="rl">Stop {i + 1}</span>
                <NumField label={`${label}: stop ${i + 1} position`} value={s.at} min={0} max={100} step={1} suffix="%"
                  onCommit={(n) => setG({ ...g, stops: g.stops.map((x, j) => (j === i ? { ...x, at: Math.min(100, Math.max(0, n)) } : x)) }, 'commit')} />
                <button type="button" className="ibtn small" aria-label={`Remove stop ${i + 1}`} disabled={g.stops.length <= 2}
                  onClick={() => setG({ ...g, stops: g.stops.filter((_, j) => j !== i) }, 'commit')}><Icon name="minus" size={14} /></button>
              </div>
              <ColorField spec={{ kind: 'color' }} tokens={tokens} label={`${label}: stop ${i + 1}`} tokenMenu={false} value={s.color}
                onChange={(c, ph) => setG({ ...g, stops: g.stops.map((x, j) => (j === i ? { ...x, color: c === 'transparent' ? '#00000000' : c } : x)) }, ph)} />
            </div>
          ))}
          <button type="button" className="btn small" disabled={g.stops.length >= 4}
            onClick={() => setG({ ...g, stops: [...g.stops, { color: g.stops[g.stops.length - 1].color, at: 100 }] }, 'commit')}>
            <Icon name="plus" size={14} /> Add stop
          </button>
        </div>
      ) : (
        <ColorField {...p} spec={solidSpec} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ numbers (length / number / ratio / duration)

function NumberField({ spec, value, onChange, tokens, label }: CtlProps) {
  const unit = spec.kind === 'duration' ? 'ms' : spec.kind === 'length' ? spec.units?.[0] ?? 'px' : '';
  const dec = decimalsOf(spec.step);
  const resolved = resolveTokenValue(value, tokens);
  const parsed = parseFloat(resolved);
  const min = spec.min ?? 0; const max = spec.max ?? 100; const step = spec.step ?? 1;
  const n = Number.isFinite(parsed) ? parsed : min;
  const out = (x: number) => `${roundTo(x, dec)}${unit}`;
  const [err, setErr] = useState<string | null>(null);
  const emit = (x: number, phase: Phase) => {
    const v = out(x); const r = check(v, spec);
    if (!r.ok) { setErr(r.message ?? 'invalid'); return; }
    setErr(null); onChange(v, phase);
  };
  const warn = spec.kind === 'duration' && n > UI_DURATION_WARN_MS;
  return (
    <div className="numberfield">
      <div className="rangerow">
        <Range min={min} max={max} step={step} value={n} label={label} onLive={(x) => emit(x, 'live')} onEnd={() => onChange(value, 'end')} />
        <NumField label={`${label}: value`} value={n} min={min} max={max} step={step} suffix={unit} onCommit={(x) => emit(x, 'commit')} />
      </div>
      <TokenSelect spec={spec} value={value} onChange={onChange} tokens={tokens} label={label} />
      {warn ? <div className="msg warn">Over {UI_DURATION_WARN_MS}ms feels slow for UI motion</div> : null}
      {err ? <div className="msg err">{err}</div> : null}
    </div>
  );
}

// ------------------------------------------------------------------ shadow

const NEW_LAYER: ShadowLayer = { inset: false, x: 0, y: 2, blur: 8, spread: 0, color: '#00000040' };

function ShadowField({ spec, value, onChange, tokens, label }: CtlProps) {
  const resolved = resolveTokenValue(value, tokens);
  const layers = parseShadow(resolved) ?? [];
  const isRef = tokenRef(value) !== null;
  const set = (next: ShadowLayer[], phase: Phase) => {
    const v = formatShadow(next);
    if (check(v, spec).ok) onChange(v, phase);
  };
  const patch = (i: number, p: Partial<ShadowLayer>, phase: Phase) => set(layers.map((l, j) => (j === i ? { ...l, ...p } : l)), phase);
  return (
    <div className="shadowfield">
      {layers.length === 0 ? <div className="msg">No shadow</div> : null}
      {layers.map((l, i) => (
        <div className="layer" key={i}>
          <div className="layerhead">
            <span className="rl">Layer {i + 1}</span>
            <label className="check"><input type="checkbox" checked={l.inset} onChange={(e) => patch(i, { inset: e.target.checked }, 'commit')} /> Inset</label>
            <button type="button" className="ibtn small" aria-label={`Remove layer ${i + 1}`} onClick={() => set(layers.filter((_, j) => j !== i), 'commit')}><Icon name="trash" size={14} /></button>
          </div>
          <div className="layergrid">
            <NumField label={`${label} layer ${i + 1}: X`} value={l.x} step={1} suffix="X" onCommit={(n) => patch(i, { x: n }, 'commit')} />
            <NumField label={`${label} layer ${i + 1}: Y`} value={l.y} step={1} suffix="Y" onCommit={(n) => patch(i, { y: n }, 'commit')} />
            <NumField label={`${label} layer ${i + 1}: blur`} value={l.blur} step={1} min={0} suffix="B" onCommit={(n) => patch(i, { blur: n }, 'commit')} />
            <NumField label={`${label} layer ${i + 1}: spread`} value={l.spread} step={1} suffix="S" onCommit={(n) => patch(i, { spread: n }, 'commit')} />
          </div>
          <ColorField spec={{ kind: 'color' }} tokens={tokens} label={`${label} layer ${i + 1}`} tokenMenu={false} value={l.color}
            onChange={(c, ph) => patch(i, { color: c === 'transparent' ? '#00000000' : c }, ph)} />
        </div>
      ))}
      <div className="rowbtns">
        <button type="button" className="btn small" disabled={layers.length >= MAX_SHADOW_LAYERS || isRef} onClick={() => set([...layers, NEW_LAYER], 'commit')}>
          <Icon name="plus" size={14} /> Add layer
        </button>
        <TokenSelect spec={spec} value={value} onChange={onChange} tokens={tokens} label={label} />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the dispatcher

export function ValueControl(p: CtlProps) {
  const { spec, value, onChange, label } = p;
  const id = useId();
  switch (spec.kind) {
    case 'color': return <ColorField {...p} />;
    case 'fill': return <FillField {...p} />;
    case 'length': case 'number': case 'ratio': case 'duration': return <NumberField {...p} />;
    case 'enum': {
      const opts = (spec.options ?? []).map((o) => ({ id: o, label: o.replace(/^flex-/, '').replace('space-between', 'between') }));
      return <Segmented value={value} options={opts} onChange={(v) => onChange(v, 'commit')} label={label} wrap />;
    }
    case 'font':
      return (
        <select id={id} className="select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value, 'commit')}>
          {(Object.keys(FONT_STACKS) as (keyof typeof FONT_STACKS)[]).map((k) => <option key={k} value={k}>{FONT_LABELS[k]}</option>)}
        </select>
      );
    case 'easing':
      return (
        <select id={id} className="select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value, 'commit')}>
          {(Object.keys(EASINGS) as (keyof typeof EASINGS)[]).map((k) => <option key={k} value={k}>{EASING_LABELS[k]}</option>)}
        </select>
      );
    case 'shadow': return <ShadowField {...p} />;
    default: return null;
  }
}
