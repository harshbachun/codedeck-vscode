// Output drawer: stdout/stderr/stdin echo, stdin box, Run/Stop and state.
// It is an iPad-style sheet with three heights (detents): closed (run bar only), medium and large.
// Drag the grabber or any empty part of the bar; a fling carries on to where it was heading.
// Gesture rules (emilkowalski/skills gestures + apple-design):
// - track phase: the height follows the finger 1:1, written straight to the element (no React state
//   per move, no transition), with rubber-banding past the smallest and largest heights;
// - release phase: momentum projection picks the detent, then the iOS sheet curve finishes the move;
// - interruptible: touching a moving sheet catches it where it is on screen.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { LIMITS } from '../../shared/src';
import { client, type AppState } from './client';
import { useAction } from './edit';
import { RunControls } from './Controls';
import { StatusLine } from './ui';
import { DETENTS, pickDetent, rubberband, type Detent } from './sheet';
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
}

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

  // The attribute is written straight away too, so a release changes height and transition in the
  // same frame (the CSS transition then starts from the height the finger left).
  const setDetent = (d: Detent) => {
    if (sheet.current) sheet.current.dataset.detent = d;
    setDetentState(d);
  };

  // The closed height follows the bar's real height (it wraps on narrow screens).
  useLayoutEffect(() => {
    const el = head.current; const s = sheet.current;
    if (!el || !s) return;
    const ro = new ResizeObserver(() => s.style.setProperty('--sheet-head-h', `${el.offsetHeight}px`));
    ro.observe(el);
    s.style.setProperty('--sheet-head-h', `${el.offsetHeight}px`);
    return () => ro.disconnect();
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
  const toggle = () => setDetent(current() === 'closed' ? 'medium' : 'closed');
  useShortcuts(['output'], toggle);

  // ------------------------------------------------------------------ gesture
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const s = sheet.current;
    if (!s || drag.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const t = e.target as HTMLElement;
    const onGrabber = !!t.closest('.grabber');
    if (!onGrabber && t.closest('button, input, a, select, textarea')) return; // controls keep their taps
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    // Catch the sheet where it is on screen (it may be mid-animation), not where it was heading.
    const startH = s.getBoundingClientRect().height;
    drag.current = { pointerId: e.pointerId, startY: e.clientY, startH, moved: false, onGrabber, heights: measureDetents(s), samples: [{ t: e.timeStamp, y: e.clientY }] };
    s.setAttribute('data-dragging', '');
    s.style.height = `${startH}px`;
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
    s.style.height = `${h}px`; // 1:1, no React state
    d.samples.push({ t: e.timeStamp, y: e.clientY });
    while (d.samples.length > 2 && e.timeStamp - d.samples[0].t > VELOCITY_WINDOW) d.samples.shift();
  };

  const finish = (e: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const d = drag.current; const s = sheet.current;
    if (!d || !s || e.pointerId !== d.pointerId) return;
    drag.current = null;
    const h = s.getBoundingClientRect().height;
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
    s.style.height = '';
    setDetent(target);
  };

  const onGrabberClick = () => {
    if (suppressClick.current) { suppressClick.current = false; return; }
    toggle();
  };
  const onGrabberKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const i = DETENTS.indexOf(current());
    if (e.key === 'ArrowUp' && i < DETENTS.length - 1) { e.preventDefault(); setDetent(DETENTS[i + 1]); }
    else if (e.key === 'ArrowDown' && i > 0) { e.preventDefault(); setDetent(DETENTS[i - 1]); }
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
          <button type="button" className="btn ghost" aria-expanded={open} onClick={toggle}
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
