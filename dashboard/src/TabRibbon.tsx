// Tab ribbon: the four control-panel tabs in their own bar under the top bar (a segmented control).
// Behaviour follows Animate UI's Base UI Tabs (animate-ui.com/docs/primitives/base-ui/tabs), built here
// without the library (no new dependencies):
// - the highlight slides to the chosen tab as a Web Animation of transform + width, starting from
//   wherever it is on screen and at the speed it already had (apple-design: interruptible, velocity
//   carried through a re-target, no "brick wall"). Spring: Animate UI's speed (response 0.36 s) but
//   critically damped (damping ratio 1), because a tap carries no momentum to overshoot with;
// - press feedback on touch-down: the pressed tab's label brightens at once;
// - tab colours change over 200 ms ease;
// - the incoming panel fades in from a small blur and 12 px along the tab order over 300 ms
//   (usePanelEntrance); the outgoing one goes at once, so nobody waits for an exit;
// - keyboard (arrow keys, Home, End): no movement (emil-design-eng); reduced motion: the highlight
//   cross-fades into place instead of sliding, and the panel only fades (apple-design 14).
import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { appleSpring, springCurve, type SpringCurve } from './spring';
import type { TabId } from '../../shared/src/design/variants';

export type TabHow = 'pointer' | 'keyboard' | 'program';

const SPRING = appleSpring(0.36, 1); // = stiffness ~305, damping ~35 (Animate UI: 300 / 30, ratio 0.87)
const STEP_MS = 1000 / 60;

/** The highlight move in flight, so an interruption can read its speed. */
interface Flight { fromX: number; toX: number; curve: SpringCurve; anim: Animation }

/** Speed of a flight right now in px/s, from its sampled curve (0 when it is not running). */
function flightVelocity(f: Flight | null): number {
  if (!f || (f.anim.playState !== 'running' && f.anim.playState !== 'paused')) return 0;
  const t = Number(f.anim.currentTime ?? 0);
  const p = f.curve.points; const i = Math.min(p.length - 2, Math.max(0, Math.floor(t / STEP_MS)));
  return ((p[i + 1] - p[i]) / STEP_MS) * 1000 * (f.toX - f.fromX);
}
const PANEL_IN = { durationMs: 300, easing: 'cubic-bezier(0.25, 0.1, 0.35, 1)', slide: 12, blur: 4 };

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const linearOk = () => typeof CSS !== 'undefined' && CSS.supports?.('transition-timing-function', 'linear(0, 1)');

interface Props {
  order: readonly TabId[];
  tab: TabId;
  meta: Record<TabId, { label: string; icon: ReactNode }>;
  onChange: (id: TabId, how: TabHow) => void;
  /** How the current tab was chosen (set by the caller just before `tab` changes). */
  how: RefObject<TabHow>;
}

export function TabRibbon({ order, tab, meta, onChange, how }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const hl = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);
  const flight = useRef<Flight | null>(null);

  // Highlight: jump on first paint, keyboard, reduced motion or resize; spring otherwise.
  useLayoutEffect(() => {
    const l = list.current; const h = hl.current;
    if (!l || !h) return;
    const move = (mode: 'slide' | 'fade' | 'jump') => {
      const btn = l.querySelector<HTMLElement>(`[data-tab="${tab}"]`);
      if (!btn) return;
      // Presentation values: where the highlight is on screen now, and how fast it is going.
      const lr = l.getBoundingClientRect(); const hr = h.getBoundingClientRect();
      const from = { x: hr.left - lr.left - l.clientLeft, w: hr.width };
      const to = { x: btn.offsetLeft, w: btn.offsetWidth };
      const speed = flightVelocity(flight.current);
      flight.current = null;
      for (const a of h.getAnimations()) a.cancel();
      h.style.transform = `translateX(${to.x}px)`; h.style.width = `${to.w}px`;
      if (mode === 'jump') return;
      if (mode === 'fade') { h.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease' }); return; }
      const dist = to.x - from.x;
      if (Math.abs(dist) < 0.5) return;
      if (!linearOk()) {
        h.animate([{ transform: `translateX(${from.x}px)`, width: `${from.w}px` }, { transform: `translateX(${to.x}px)`, width: `${to.w}px` }],
          { duration: 400, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' });
        return;
      }
      // Apple's relative velocity: px/s divided by the px still to go.
      const curve = springCurve(SPRING.stiffness, SPRING.damping, SPRING.mass, { stepMs: STEP_MS, velocity: speed / dist });
      const anim = h.animate(
        [{ transform: `translateX(${from.x}px)`, width: `${from.w}px` }, { transform: `translateX(${to.x}px)`, width: `${to.w}px` }],
        { duration: curve.durationMs, easing: curve.easing },
      );
      flight.current = { fromX: from.x, toX: to.x, curve, anim };
    };
    move(!placed.current || how.current !== 'pointer' ? 'jump' : reducedMotion() ? 'fade' : 'slide');
    placed.current = true;
    // Text size, font load, window size. Only on a real size change: a ResizeObserver also fires once
    // as soon as it starts observing, which would cancel the slide that just began.
    let size = `${l.offsetWidth}x${l.offsetHeight}`;
    const ro = new ResizeObserver(() => {
      const now = `${l.offsetWidth}x${l.offsetHeight}`;
      if (now !== size) { size = now; move('jump'); }
    });
    ro.observe(l);
    return () => ro.disconnect();
  }, [tab, order, how]);

  // ARIA tabs pattern: arrows move between tabs (selection follows focus), Home/End jump.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = order.indexOf(tab);
    let next = -1;
    if (e.key === 'ArrowRight') next = (i + 1) % order.length;
    else if (e.key === 'ArrowLeft') next = (i - 1 + order.length) % order.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = order.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(order[next], 'keyboard');
    list.current?.querySelector<HTMLElement>(`[data-tab="${order[next]}"]`)?.focus();
  };

  return (
    <div className="tab-ribbon">
      <div ref={list} className="tabs" role="tablist" aria-label="Control panel" onKeyDown={onKeyDown}>
        <span ref={hl} className="tab-highlight" aria-hidden="true" />
        {order.map((id) => (
          <button key={id} type="button" role="tab" id={`tab-${id}`} aria-controls={`panel-${id}`} data-tab={id}
            aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} className={tab === id ? 'tab on' : 'tab'}
            onClick={() => onChange(id, 'pointer')}>
            {meta[id].icon}<span className="tab-label">{meta[id].label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Animate UI's panel entrance: fade in from a 4 px blur, 12 px along the tab order, 300 ms. */
export function usePanelEntrance(container: RefObject<HTMLElement | null>, order: readonly TabId[], tab: TabId, how: RefObject<TabHow>) {
  const prev = useRef(tab);
  useLayoutEffect(() => {
    const from = prev.current; prev.current = tab;
    if (from === tab || how.current !== 'pointer') return;
    const el = container.current?.querySelector<HTMLElement>(`[data-panel="${tab}"]`);
    if (!el) return;
    for (const a of el.getAnimations()) a.cancel();
    if (reducedMotion()) { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease' }); return; }
    const dir = order.indexOf(tab) > order.indexOf(from) ? 1 : -1;
    el.animate(
      [{ opacity: 0, filter: `blur(${PANEL_IN.blur}px)`, transform: `translateX(${dir * PANEL_IN.slide}px)` }, { opacity: 1, filter: 'blur(0px)', transform: 'none' }],
      { duration: PANEL_IN.durationMs, easing: PANEL_IN.easing },
    );
  }, [tab, order, how, container]);
}
