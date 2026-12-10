// Output drawer: stdout/stderr/stdin echo, stdin box, Run/Stop and state.
// It is an iPad-style sheet with three heights (detents): closed (run bar only), medium and large.
// Drag the grabber or any empty part of the bar; a fling carries on to where it was heading.
// It lies over the content (position: absolute) and moves with `transform` only, never `height`
// (animation-performance: composite-only); the content area resizes underneath it once per move.
// Gesture rules (emilkowalski/skills gestures + apple-design):
// - track phase: the sheet follows the finger 1:1, written straight to the element (no React state
//   per move, no transition), with rubber-banding past the smallest and largest heights;
// - release phase: momentum projection picks the detent, then the iOS sheet curve finishes the move
//   (500 ms to open, 350 ms to close: exits are faster than entrances);
// - interruptible: touching or toggling a moving sheet starts from where it is on screen;
// - keyboard (Ctrl+J, arrow keys on the grabber): no animation (emil-design-eng).
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { LIMITS } from '../../shared/src';
import { client, type AppState } from './client';
import { useAction } from './edit';
import { RunControls } from './Controls';
import { StatusLine } from './ui';
import { DETENTS, pickDetent, planSheetMove, rubberband, type Detent } from './sheet';
import { SHORTCUTS, useShortcuts } from './shortcuts';

const TAP_SLOP = 6; // px of movement before a press on the grabber counts as a drag, not a tap
const VELOCITY_WINDOW = 100; // ms of pointer history used for the release velocity
const RUBBER_BELOW = 16; // px: the most a closed sheet can be pushed down
const RUBBER_ABOVE = 96; // px: the most a large sheet can be pulled past its height

function measureDetents(drawer: HTMLElement): Record<Detent, number> {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;width:0;top:0;left:0';
  drawer.appendChild(probe);
  const out = {} as Record<Detent, number>;
  for (const d of DETENTS) { probe.style.height = `var(--sheet-${d})`; out[d] = probe.getBoundingClientRect().height; }
  probe.remove();
  return out;
}

interface Drag {
  pointerId: number; startY: number; startH: number; moved: boolean; onGrabber: boolean;
  heights: Record<Detent, number>; samples: { t: number; y: number }[];
  /** px height held while dragging (largest detent + its stretch), moved by transform only. */
  boxH: number;
}

/** Height of the sheet on screen now: the app's bottom edge minus the sheet's top (includes a running transform). */
function visibleHeight(s: HTMLElement): number {
  const parent = s.parentElement;
  const bottom = parent ? parent.getBoundingClientRect().bottom : window.innerHeight;
  return bottom - s.getBoundingClientRect().top;
}

/** Shows `visible` px of a sheet that is `boxH` px tall (the rest is below the app's edge, clipped). */
function place(s: HTMLElement, boxH: number, visible: number) {
  s.style.height = `${boxH}px`;
  s.style.transform = `translateY(${boxH - visible}px)`;
}

/** Applies inline styles without a transition (so nothing moves on screen). */
function withoutTransition(s: HTMLElement, fn: () => void) {
  s.style.transition = 'none';
  fn();
  void s.offsetHeight; // commit before the transition comes back
  s.style.transition = '';
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function OutputDrawer({ state }: { state: AppState }) {
  const [detent, setDetentState] = useState<Detent>('closed');
  const [text, setText] = useState('');
  const { busy, status, run } = useAction();
  const sheet = useRef<HTMLElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const input = useRef<HTMLInputElement>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const running = state.runState === 'running' && !!state.run;
  const open = detent !== 'closed';

  const settleTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(settleTimer.current), []);

  /** How much of the content area the sheet takes (the content area's bottom padding), on the app element. */
  const setCover = (px: number) => { sheet.current?.parentElement?.style.setProperty('--sheet-cover', `${Math.round(px)}px`); };

  /** Back to the CSS detent height with no inline height or transform (no visual change). */
  const settle = (s: HTMLElement) => {
    withoutTransition(s, () => { s.style.height = ''; s.style.transform = ''; s.style.removeProperty('--sheet-dur'); });
    setCover(s.getBoundingClientRect().height);
  };

  // Moves to a detent from wherever the sheet is on screen now, by transform only. `instant` for the
  // keyboard. The attribute is written straight away too (React state lags a render when keys repeat).
  const setDetent = (d: Detent, opts: { instant?: boolean } = {}) => {
    const s = sheet.current;
    setDetentState(d);
    if (!s) return;
    window.clearTimeout(settleTimer.current);
    const to = measureDetents(s)[d];
    const from = visibleHeight(s);
    s.dataset.detent = d;
    const m = planSheetMove(from, to, { instant: opts.instant, reducedMotion: reducedMotion() });
    if (m.instant) { settle(s); return; }
    s.style.setProperty('--sheet-dur', `${m.durationMs}ms`);
    withoutTransition(s, () => place(s, m.height, from));
    s.style.transform = `translateY(${m.toOffset}px)`;
    setCover(m.coverDuring);
    settleTimer.current = window.setTimeout(() => settle(s), m.durationMs + 40);
  };

  // The closed height follows the bar's real height (it wraps on narrow screens), and the content
  // area follows the settled sheet (window resize, keyboard, wrapping).
  useLayoutEffect(() => {
    const el = head.current; const s = sheet.current;
    if (!el || !s) return;
    const ro = new ResizeObserver(() => s.style.setProperty('--sheet-head-h', `${el.offsetHeight}px`));
    ro.observe(el);
    s.style.setProperty('--sheet-head-h', `${el.offsetHeight}px`);
    const so = new ResizeObserver(() => { if (!s.style.height) setCover(s.getBoundingClientRect().height); });
    so.observe(s);
    return () => { ro.disconnect(); so.disconnect(); };
  }, []);

  // Collapsed while idle; opens when a run starts or the first output arrives.
  const hadOutput = useRef(false);
  useEffect(() => { if (state.runState === 'running') setDetent(sheet.current?.dataset.detent === 'large' ? 'large' : 'medium'); }, [state.runState]);
  useEffect(() => {
    const has = state.output.length > 0;
    if (has && !hadOutput.current && sheet.current?.dataset.detent === 'closed') setDetent('medium');
    hadOutput.current = has;
  }, [state.output.length]);
  useEffect(() => {
    const el = body.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [state.output, detent]);

  // The element's attribute is the live value (React state lags by a render when keys repeat fast).
  const current = (): Detent => (sheet.current?.dataset.detent as Detent | undefined) ?? detent;
  const toggle = (opts: { instant?: boolean } = {}) => setDetent(current() === 'closed' ? 'medium' : 'closed', opts);
  useShortcuts(['output'], () => toggle({ instant: true }));

  // ------------------------------------------------------------------ gesture
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const s = sheet.current;
    if (!s || drag.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const t = e.target as HTMLElement;
    const onGrabber = !!t.closest('.grabber');
    if (!onGrabber && t.closest('button, input, a, select, textarea')) return; // controls keep their taps
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    // Catch the sheet where it is on screen (it may be mid-animation), not where it was heading.
    window.clearTimeout(settleTimer.current);
    const startH = visibleHeight(s);
    const heights = measureDetents(s);
    const boxH = Math.max(heights.large + RUBBER_ABOVE, startH);
    drag.current = { pointerId: e.pointerId, startY: e.clientY, startH, moved: false, onGrabber, heights, boxH, samples: [{ t: e.timeStamp, y: e.clientY }] };
    s.setAttribute('data-dragging', '');
    place(s, boxH, startH); // one layout now; every move after this is transform only
    setCover(Math.min(startH, heights.closed));
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current; const s = sheet.current;
    if (!d || !s || e.pointerId !== d.pointerId) return;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.abs(dy) < TAP_SLOP) return;
    d.moved = true;
    const min = d.heights.closed; const max = d.heights.large;
    let h = d.startH - dy;
    // The dimension is the most the sheet can ever overshoot: a closed bar barely gives (16 px),
    // a full sheet stretches a little further (96 px).
    if (h < min) h = min - rubberband(min - h, RUBBER_BELOW);
    else if (h > max) h = max + rubberband(h - max, RUBBER_ABOVE);
    place(s, d.boxH, h); // 1:1, transform only, no React state
    d.samples.push({ t: e.timeStamp, y: e.clientY });
    while (d.samples.length > 2 && e.timeStamp - d.samples[0].t > VELOCITY_WINDOW) d.samples.shift();
  };

  const finish = (e: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const d = drag.current; const s = sheet.current;
    if (!d || !s || e.pointerId !== d.pointerId) return;
    drag.current = null;
    const h = visibleHeight(s);
    let target: Detent;
    if (!d.moved && d.onGrabber && !cancelled) {
      target = (s.dataset.detent as Detent) ?? 'closed'; // a tap: the grabber's click toggles
    } else {
      const first = d.samples[0]; const last = d.samples[d.samples.length - 1];
      const dt = last.t - first.t;
      const velocity = !cancelled && dt > 0 ? (-(last.y - first.y) / dt) * 1000 : 0; // px/s, + = growing
      target = pickDetent(h, velocity, d.heights);
      if (d.onGrabber) suppressClick.current = true;
    }
    s.removeAttribute('data-dragging');
    setDetent(target); // starts from where the finger left it
  };

  const onGrabberClick = () => {
    if (suppressClick.current) { suppressClick.current = false; return; }
    toggle();
  };
  const onGrabberKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const i = DETENTS.indexOf(current());
    if (e.key === 'ArrowUp' && i < DETENTS.length - 1) { e.preventDefault(); setDetent(DETENTS[i + 1], { instant: true }); }
    else if (e.key === 'ArrowDown' && i > 0) { e.preventDefault(); setDetent(DETENTS[i - 1], { instant: true }); }
  };

  const send = async () => {
    if (!state.run || !running || busy) return;
    if (text.length > LIMITS.maxStdinText || /[\r\n]/.test(text)) return;
    const r = await run({ type: 'run.stdin', runId: state.run.runId, text });
    if (r.ok) setText('');
    input.current?.focus();
  };

  return (
    <footer ref={sheet} className={open ? 'drawer open' : 'drawer'} data-detent={detent}>
      <div className="sheet-head" ref={head} onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={(e) => finish(e, false)} onPointerCancel={(e) => finish(e, true)}>
        <button type="button" className="grabber" aria-label={`Output panel size: ${detent}. Arrow keys resize; tap to ${open ? 'close' : 'open'}.`}
          onClick={onGrabberClick} onKeyDown={onGrabberKey}><span aria-hidden="true" /></button>
        <div className="drawer-bar">
          <button type="button" className="btn ghost" aria-expanded={open} onClick={() => toggle()}
            title={`${open ? 'Hide' : 'Show'} output (${SHORTCUTS.output.label})`} aria-keyshortcuts={SHORTCUTS.output.aria}>{open ? 'Hide output' : 'Show output'}</button>
          <RunControls state={state} keys />
          <span className="spacer" />
          <button type="button" className="btn ghost" disabled={state.output.length === 0} onClick={() => client.clearOutput()}>Clear</button>
        </div>
      </div>
      <div className="sheet-body" aria-hidden={!open}>
        <div className="output" ref={body} role="log" aria-live="off"
          onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}>
          {state.output.length === 0
            ? <span className="muted">Output appears here when you run the file.</span>
            : state.output.map((c) => <span key={c.id} className={`out-${c.stream}`}>{c.stream === 'stdin' ? `> ${c.text}` : c.text}</span>)}
          {state.runState !== 'idle' && state.runState !== 'running' && (
            <div className={`out-end ${state.runState}`}>
              {state.runState === 'completed' ? 'Process finished' : state.runState === 'stopped' ? 'Process stopped' : 'Process failed'}
              {state.exitCode !== null ? ` with exit code ${state.exitCode}` : ''}.
            </div>
          )}
        </div>
        <div className="stdin-row">
          <input ref={input} className="input mono" value={text} disabled={!running} aria-label="Program input"
            placeholder={running ? 'Type input for the program, then Enter' : 'Input is available while the program runs'}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void send(); } }}
            autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false} enterKeyHint="send" />
          <button type="button" className="btn primary" disabled={!running || busy} onClick={send}>Send</button>
          <StatusLine status={status} />
        </div>
      </div>
    </footer>
  );
}
