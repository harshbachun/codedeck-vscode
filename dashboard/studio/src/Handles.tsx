// Direct-manipulation handles (split edge, drawer top, top bar bottom) drawn from the registry `resize` lists.
// Contract: Pointer Events + setPointerCapture, grab offset respected, 1:1 tracking by writing the handle's
// transform and sending `preview` (no React state per move), rubber band beyond the bounds, release projection +
// snap within 12px, clamp, ONE undo step, then `preview-end`.
import { useRef, type RefObject } from 'react';
import {
  BRIDGE_CHANNEL, COMPONENTS, TOKEN_BY_KEY, type DesignLayout, type ComponentLayout, type PreviewToken,
} from '../../../shared/src/design';
import { setToken } from './edit';
import { activeOf, applyNow, commit, getState, send, setDragging, subscribe, swapSides, useStudio } from './store';

const HIT = 44;
const SNAP_PX = 12;
const DECEL = 0.998;

interface Geo {
  id: string;
  token: PreviewToken;
  axis: 'x' | 'y';
  /** Position of the edge along the axis, iframe px. */
  edge: number;
  /** Extent of the hit strip across the axis, iframe px. */
  from: number;
  length: number;
  toValue: (pos: number) => number;
  toPos: (v: number) => number;
  min: number;
  max: number;
  snaps: number[];
  /** Dimension used by the rubber band (d). */
  extent: number;
  fmt: (v: number) => string;
  label: string;
}

function geometry(comps: Record<string, ComponentLayout>, vp: { w: number; h: number }, layout: DesignLayout): Geo[] {
  const out: Geo[] = [];
  for (const def of COMPONENTS) {
    for (const h of def.resize ?? []) {
      const rect = comps[def.id]?.rects[0];
      const tok = TOKEN_BY_KEY.get(h.token);
      if (!rect || !tok) continue;
      const min = tok.spec.min ?? 0; const max = tok.spec.max ?? 1;
      if (h.token === 'layout.split') {
        const code = comps['code-pane']?.rects[0];
        const left = layout.codeSide === 'left';
        const toValue = (p: number) => { const r = (p - rect.x) / rect.w; return left ? r : 1 - r; };
        const toPos = (v: number) => rect.x + (left ? v : 1 - v) * rect.w;
        const edge = code ? (left ? code.x + code.w : code.x) : toPos(Number(tok.baseline));
        out.push({ id: 'split', token: 'layout.split', axis: 'x', edge, from: rect.y, length: rect.h, toValue, toPos, min, max, snaps: [0.5, 0.6, 0.667], extent: rect.w, fmt: (v) => v.toFixed(3), label: 'Split' });
      } else if (h.token === 'layout.drawer-max') {
        const bottom = rect.y + rect.h;
        out.push({ id: 'drawer', token: 'layout.drawer-max', axis: 'y', edge: rect.y, from: rect.x, length: rect.w,
          toValue: (p) => ((bottom - p) / vp.h) * 100, toPos: (v) => bottom - (v * vp.h) / 100, min, max, snaps: [20, 30, 40], extent: vp.h,
          fmt: (v) => `${Math.round(v * 10) / 10}vh`, label: 'Drawer' });
      } else if (h.token === 'layout.topbar-h') {
        out.push({ id: 'topbar', token: 'layout.topbar-h', axis: 'y', edge: rect.y + rect.h, from: rect.x, length: rect.w,
          toValue: (p) => p - rect.y, toPos: (v) => rect.y + v, min, max, snaps: [44, 52, 64], extent: vp.h,
          fmt: (v) => `${Math.round(v)}px`, label: 'Top bar' });
      }
    }
  }
  return out;
}

interface Drag {
  pointerId: number;
  geo: Geo;
  k: number;
  origin: number;
  grab: number;
  samples: { t: number; p: number }[];
  pos: number;
  value: number;
  raf: number;
  pending: string | null;
}

const rubber = (o: number, d: number) => (o * d * 0.55) / (d + 0.55 * Math.abs(o));

function Handle({ geo, stage, scale }: { geo: Geo; stage: RefObject<HTMLDivElement | null>; scale: number }) {
  const el = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const drag = useRef<Drag | null>(null);

  const bounds = (g: Geo) => { const a = g.toPos(g.min); const b = g.toPos(g.max); return { lo: Math.min(a, b), hi: Math.max(a, b) }; };
  const valueAt = (g: Geo, pos: number) => Math.min(g.max, Math.max(g.min, g.toValue(pos)));

  const flushPreview = (d: Drag) => {
    d.raf = 0;
    if (d.pending) { send({ ch: BRIDGE_CHANNEL, type: 'preview', token: d.geo.token, value: d.pending }); d.pending = null; }
  };

  const reset = () => {
    const node = el.current; if (node) { node.style.transform = ''; delete node.dataset.active; }
    setDragging(false);
  };

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || drag.current || getState().dragging) return;
    e.preventDefault();
    const node = el.current; const sb = stage.current?.getBoundingClientRect();
    if (!node || !sb) return;
    node.setPointerCapture(e.pointerId);
    const kk = sb.width / 1280;
    const origin = geo.axis === 'x' ? sb.left : sb.top;
    const ptr = ((geo.axis === 'x' ? e.clientX : e.clientY) - origin) / kk;
    const grab = ptr - geo.edge;
    drag.current = { pointerId: e.pointerId, geo, k: kk, origin, grab, samples: [{ t: e.timeStamp, p: geo.edge }], pos: geo.edge, value: valueAt(geo, geo.edge), raf: 0, pending: null };
    node.dataset.active = '1';
    setDragging(true);
  };

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current; const node = el.current;
    if (!d || !node || e.pointerId !== d.pointerId) return;
    const g = d.geo;
    const ptr = ((g.axis === 'x' ? e.clientX : e.clientY) - d.origin) / d.k;
    const raw = ptr - d.grab;
    const { lo, hi } = bounds(g);
    const clamped = Math.min(hi, Math.max(lo, raw));
    d.pos = clamped;
    d.value = valueAt(g, clamped);
    // Rubber band: past the bounds the handle follows with decreasing resistance, the layout stays clamped.
    const over = raw - clamped;
    const visual = clamped + (over === 0 ? 0 : rubber(over, g.extent));
    const delta = (visual - g.edge) * d.k;
    node.style.transform = g.axis === 'x' ? `translate3d(${delta}px, 0, 0)` : `translate3d(0, ${delta}px, 0)`;
    d.samples.push({ t: e.timeStamp, p: clamped });
    while (d.samples.length > 12) d.samples.shift();
    if (tip.current) tip.current.textContent = g.id === 'split' ? `${Math.round(d.value * 100)}%` : g.fmt(d.value);
    d.pending = g.fmt(d.value);
    if (!d.raf) d.raf = requestAnimationFrame(() => flushPreview(d));
  };

  const finish = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const d = drag.current; const node = el.current;
    if (!d || !node || e.pointerId !== d.pointerId) return;
    drag.current = null;
    if (node.hasPointerCapture(e.pointerId)) node.releasePointerCapture(e.pointerId);
    cancelAnimationFrame(d.raf);
    const g = d.geo;
    if (cancelled) { send({ ch: BRIDGE_CHANNEL, type: 'preview-end' }); reset(); return; }
    // Momentum: project where the handle would coast to, then snap if a snap point is within 12px.
    // Only samples from the last 100ms count: a pointer that rested before release carries no momentum.
    const recent = d.samples.filter((p) => e.timeStamp - p.t <= 100);
    const dt = recent.length > 1 ? recent[recent.length - 1].t - recent[0].t : 0;
    const v = dt > 0 ? ((recent[recent.length - 1].p - recent[0].p) / dt) * 1000 : 0; // px/s
    const { lo, hi } = bounds(g);
    let target = Math.min(hi, Math.max(lo, d.pos + (v / 1000) * DECEL / (1 - DECEL)));
    let value = valueAt(g, target);
    let best = SNAP_PX + 1;
    for (const s of g.snaps) {
      const sp = g.toPos(s);
      const dist = Math.abs(sp - target);
      if (dist <= SNAP_PX && dist < best) { best = dist; value = Math.min(g.max, Math.max(g.min, s)); }
    }
    target = g.toPos(value);
    // One undo step, then preview-end (apply first so the frame never flashes the old value).
    commit((design) => setToken(design, g.token, g.fmt(value)));
    applyNow();
    send({ ch: BRIDGE_CHANNEL, type: 'preview-end' });
    // Keep the handle where the layout is going until the frame reports the new geometry.
    if (node) {
      const delta = (target - g.edge) * d.k;
      node.style.transform = g.axis === 'x' ? `translate3d(${delta}px, 0, 0)` : `translate3d(0, ${delta}px, 0)`;
    }
    const seq0 = getState().frame.seq;
    let done = false;
    const end = () => { if (done) return; done = true; unsub(); reset(); };
    const unsub = subscribe(() => { if (getState().frame.seq !== seq0) end(); });
    setTimeout(end, 250);
  };

  const horizontal = geo.axis === 'x';
  const style = horizontal
    ? { left: geo.edge * scale - HIT / 2, top: geo.from * scale, width: HIT, height: geo.length * scale }
    : { top: geo.edge * scale - HIT / 2, left: geo.from * scale, height: HIT, width: geo.length * scale };
  return (
    <div ref={el} className={`handle ${horizontal ? 'hx' : 'hy'}`} style={style} role="slider" aria-label={`${geo.label} handle`} aria-orientation={horizontal ? 'horizontal' : 'vertical'}
      aria-valuemin={geo.min} aria-valuemax={geo.max} aria-valuenow={Math.round(geo.toValue(geo.edge) * 1000) / 1000}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={(e) => finish(e, false)} onPointerCancel={(e) => finish(e, true)}>
      <span className="handle-bar" />
      <span className="handle-tip" ref={tip} />
    </div>
  );
}

export function Handles({ stage, scale }: { stage: RefObject<HTMLDivElement | null>; scale: number }) {
  const mode = useStudio((s) => s.mode);
  const comps = useStudio((s) => s.frame.components);
  const vp = useStudio((s) => s.frame.viewport);
  const layout = useStudio((s) => activeOf(s).layout);
  const dragging = useStudio((s) => s.dragging);
  const frozen = useRef<Geo[]>([]);
  const mainSelected = useStudio((s) => s.selection.includes('main'));
  if (!mode) return null;
  if (!dragging) frozen.current = geometry(comps, vp, layout);
  const main = comps.main?.rects[0];
  return (
    <>
      {frozen.current.map((g) => <Handle key={g.id} geo={g} stage={stage} scale={scale} />)}
      {mainSelected && main ? (
        <button type="button" className="swapchip" style={{ left: (main.x + main.w / 2) * scale, top: (main.y + 8) * scale }} onClick={swapSides}>
          Swap sides
        </button>
      ) : null}
    </>
  );
}
