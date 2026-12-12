// Open-file switcher in the code block's header: tap the file name, pick another file open in VS Code.
// Built in-house after Animate UI's Base UI Select (animate-ui.com/docs/primitives/base-ui/select; no new
// dependencies), laid over the trigger: the list's top edge on the trigger's top edge (covering the file
// name), its icons in line with the trigger's, opening downwards; it only fades (no scale).
// The rows stagger in, the chosen row's check draws itself while the old one erases, the list holds
// 250 ms so the change is seen, and the trigger's name swaps (rises out, rises in) once the list has
// mostly faded (30% opacity), so the swap is seen.
//
// Tuned for touch (Galaxy Tab A9+): 56 px rows with an icon, the name and its folder. A pressed row or
// trigger scales to 0.97 (no highlight under the finger); a tap picks on click, so a scroll never picks;
// a tap outside closes without reaching the code underneath. The highlight surface is for an attached
// keyboard only: it appears on the first arrow key and glides between rows on a spring (stiffness 500,
// damping 40). The tablet can only switch between tabs already open in VS Code; it never opens a file by
// itself (the extension checks too).
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { OpenFile } from '../../shared/src';
import { client } from './client';
import { folderOf, placeOverTrigger, popoverWidth, staggerStep } from './fileSwitch';
import { springCurve } from './spring';

const EASE = 'cubic-bezier(0.215, 0.61, 0.355, 1)'; // Animate UI's soft ease-out (easeOutCubic)
const POPUP_MS = 220;
const POPUP_FADE_MS = 100;
const ROW_MS = 300;
const HOLD_MS = 250; // the list stays up while the new check draws itself
const SWAP_AT_MS = 75; // easeOutCubic reaches 70% (opacity 0.3) at a third of the 220 ms fade
const ERROR_MS = 4000;
const SPRING = springCurve(500, 40); // the keyboard highlight's glide
const EDGE = 12; // keep the popup this far from the screen edges

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const Svg = ({ children, className, size = 16 }: { children: ReactNode; className?: string; size?: number }) => (
  <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>
);
export const FileIcon = ({ className }: { className?: string }) => <Svg className={className}><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z" /><path d="M14 2v5a1 1 0 0 0 1 1h5" /><path d="m10 13-2 2 2 2" /><path d="m14 17 2-2-2-2" /></Svg>;
const Chevron = () => <Svg className="fsw-chev" size={14}><path d="m6 9 6 6 6-6" /></Svg>;
const Check = () => <Svg className="fsw-check" size={18}><path d="M20 6 9 17l-5-5" pathLength={1} /></Svg>;

type Phase = 'closed' | 'open' | 'closing';

interface Props {
  files: readonly OpenFile[];
  activeUri: string;
  /** The active file's path (relative), shown on the trigger. */
  path: string;
  dirty: boolean;
  /** Workspace name, shown under files at its root. */
  workspace: string | null;
  disabled: boolean;
}

export function FileSwitcher({ files, activeUri, path, dirty, workspace, disabled }: Props) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const hl = useRef<HTMLDivElement>(null);
  const rows = useRef<Array<HTMLDivElement | null>>([]);
  const [phase, setPhase] = useState<Phase>('closed');
  const phaseRef = useRef<Phase>('closed');
  const [width, setWidth] = useState(340);
  const [hi, setHi] = useState(-1); // keyboard-highlighted row (-1: none, as on touch)
  const hiRef = useRef(-1);
  const [pressed, setPressed] = useState(-1); // row under the finger (scaled down)
  const [chosen, setChosen] = useState<string | null>(null); // picked, before VS Code has switched
  const [error, setError] = useState<string | null>(null);
  const timers = useRef<number[]>([]);
  const closeAnims = useRef<Animation[]>([]);
  const busy = useRef(false); // between a pick and the close
  const reopened = useRef(false); // reopened mid-close: the entrance must not play again
  const byKeyboard = useRef(false);

  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); };
  useEffect(() => () => { timers.current.forEach((t) => window.clearTimeout(t)); }, []);
  const setPhaseBoth = (p: Phase) => { phaseRef.current = p; setPhase(p); };

  const selectedUri = chosen ?? activeUri;
  const selectedIndex = files.findIndex((f) => f.uri === selectedUri);

  // VS Code switched (or the pick failed and the context came back): forget the local pick.
  useEffect(() => { setChosen(null); }, [activeUri]);

  // ------------------------------------------------------------------ trigger value
  // The name rises out and the new one rises in. While the list lies over the trigger the swap waits
  // until the list has mostly faded out, so it is seen.
  const name = path.split(/[\\/]/).pop() || path;
  const [value, setValue] = useState({ name, key: 0 });
  const valueRef = useRef(value);
  const [leaving, setLeaving] = useState<{ name: string; key: number } | null>(null);
  const pendingName = useRef<string | null>(null);
  const swapTo = useCallback((n: string) => {
    pendingName.current = null;
    const v = valueRef.current;
    if (v.name === n) return;
    const next = { name: n, key: v.key + 1 };
    valueRef.current = next;
    setLeaving(v);
    setValue(next);
  }, []);
  const flushSwap = useCallback(() => { if (pendingName.current !== null) swapTo(pendingName.current); }, [swapTo]);
  useEffect(() => {
    if (phaseRef.current === 'closed') swapTo(name);
    else pendingName.current = name;
  }, [name, swapTo]);

  // ------------------------------------------------------------------ keyboard highlight
  const moveHighlight = useCallback((i: number) => {
    hiRef.current = i;
    setHi(i);
    const h = hl.current;
    const row = rows.current[i];
    if (!h || !row) return;
    const y = row.offsetTop;
    const shown = h.dataset.on === '1';
    let fromY = y;
    if (shown) {
      const t = getComputedStyle(h).transform;
      if (t && t !== 'none') fromY = new DOMMatrixReadOnly(t).m42;
    }
    for (const a of h.getAnimations()) a.cancel();
    h.style.height = `${row.offsetHeight}px`;
    h.style.transform = `translateY(${y}px)`;
    h.dataset.on = '1';
    if (!shown) { h.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease' }); return; }
    if (reducedMotion() || Math.abs(fromY - y) < 0.5) return; // jumps under reduced motion
    h.animate([{ transform: `translateY(${fromY}px)` }, { transform: `translateY(${y}px)` }], { duration: SPRING.durationMs, easing: SPRING.easing });
  }, []);
  const hideHighlight = () => {
    hiRef.current = -1;
    setHi(-1);
    if (hl.current) hl.current.dataset.on = '0';
  };

  // ------------------------------------------------------------------ open / close
  const open = (keyboard: boolean) => {
    if (disabled) return;
    if (phaseRef.current === 'closing') {
      // Reopened while it closes: pick up from where it is, without staggering again.
      for (const a of closeAnims.current) a.reverse();
      closeAnims.current = [];
      reopened.current = true;
      setPhaseBoth('open');
      return;
    }
    if (phaseRef.current === 'open') return;
    byKeyboard.current = keyboard;
    setError(null);
    setWidth(popoverWidth(trigger.current?.getBoundingClientRect().width ?? 0, window.innerWidth, EDGE));
    setPhaseBoth('open');
  };

  const close = useCallback((focusTrigger = true) => {
    if (phaseRef.current !== 'open') return;
    busy.current = false;
    setPressed(-1);
    const p = popup.current;
    if (focusTrigger) trigger.current?.focus({ preventScroll: true });
    if (!p) { setPhaseBoth('closed'); flushSwap(); return; }
    setPhaseBoth('closing');
    // Closing shows every row at once (no stagger) and only fades, over the trigger.
    for (const r of rows.current) for (const a of r?.getAnimations() ?? []) a.finish();
    const anim = p.animate([{ opacity: 1 }, { opacity: 0 }], { duration: POPUP_MS, easing: EASE, fill: 'forwards' });
    closeAnims.current = [anim];
    later(() => { if (phaseRef.current === 'closing') flushSwap(); }, reducedMotion() ? 0 : SWAP_AT_MS);
    anim.onfinish = () => {
      if (phaseRef.current !== 'closing') return; // reopened meanwhile (the animation was reversed)
      closeAnims.current = [];
      setPhaseBoth('closed');
      flushSwap();
    };
  }, [flushSwap]); // eslint-disable-line react-hooks/exhaustive-deps

  // Placement and entrance, before the first paint: the list's top on the trigger's top, then fade the box
  // in (0.1 s) while the rows bring the fade, one after another, sliding 8 px in from the right out of a
  // 4 px blur. Only rows that can be seen are staggered.
  useLayoutEffect(() => {
    if (phase !== 'open') return;
    if (reopened.current) { reopened.current = false; return; }
    const p = popup.current;
    const l = list.current;
    const t = trigger.current;
    if (!p || !l || !t) return;
    const sel = Math.max(selectedIndex, 0);
    const row = rows.current[sel];
    const rowIcon = row?.querySelector('.fsw-icon');
    const tIcon = t.querySelector('svg');
    if (row && rowIcon && tIcon) {
      p.style.top = '0px';
      p.style.left = '0px';
      p.style.maxHeight = 'none';
      l.scrollTop = 0;
      const pr = p.getBoundingClientRect();
      const rr = row.getBoundingClientRect();
      const place = placeOverTrigger({
        anchorTop: t.getBoundingClientRect().top,
        anchorLeft: tIcon.getBoundingClientRect().left,
        insetLeft: rowIcon.getBoundingClientRect().left - pr.left,
        rowTop: rr.top - pr.top,
        rowHeight: rr.height,
        contentHeight: pr.height,
        width: pr.width,
        vw: window.innerWidth,
        vh: window.innerHeight,
        edge: EDGE,
      });
      p.style.left = `${place.left}px`;
      p.style.top = `${place.top}px`;
      p.style.maxHeight = `${place.height}px`;
      l.scrollTop = place.scrollTop;
    }
    l.focus({ preventScroll: true });
    if (hl.current) hl.current.dataset.on = '0';
    hiRef.current = -1;
    setHi(-1);
    if (byKeyboard.current) moveHighlight(sel);
    if (reducedMotion()) { p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: POPUP_MS, easing: EASE }); return; }
    p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: POPUP_FADE_MS, easing: EASE });
    const top = l.scrollTop;
    const bottom = top + l.clientHeight;
    const visible = rows.current.filter((r): r is HTMLDivElement => !!r && r.offsetTop + r.offsetHeight > top && r.offsetTop < bottom);
    const step = staggerStep(visible.length);
    visible.forEach((r, i) => {
      r.animate(
        [{ opacity: 0, transform: 'translateX(8px)', filter: 'blur(4px)' }, { opacity: 1, transform: 'none', filter: 'none' }],
        { duration: ROW_MS, easing: EASE, delay: i * step, fill: 'backwards' },
      );
    });
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close on rotation / resize (the place would be stale), on losing the connection, or with no files.
  useEffect(() => {
    if (phase !== 'open') return;
    const onResize = () => close(false);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [phase, close]);
  useEffect(() => { if (disabled || files.length === 0) close(false); }, [disabled, files.length, close]);

  // ------------------------------------------------------------------ picking
  const pick = async (f: OpenFile) => {
    if (busy.current || phaseRef.current !== 'open') return;
    if (f.uri === activeUri) { close(); return; } // already showing: close at once
    busy.current = true;
    setChosen(f.uri); // the check draws itself here, the old one erases
    later(() => close(), reducedMotion() ? 0 : HOLD_MS);
    const r = await client.request({ type: 'editor.open', uri: f.uri });
    if (!r.ok) {
      setChosen(null);
      setError(r.message);
      later(() => setError(null), ERROR_MS);
    }
  };

  // ------------------------------------------------------------------ keys
  const onTriggerKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(true); }
  };
  const onTriggerClick = (e: MouseEvent) => {
    // Enter / Space on the focused trigger arrive as a click with no pointer position (detail 0).
    if (phaseRef.current === 'open') close(); else open(e.detail === 0);
  };
  const onListKey = (e: KeyboardEvent) => {
    const n = files.length;
    if (n === 0) return;
    const go = (i: number) => {
      e.preventDefault();
      const j = Math.min(Math.max(i, 0), n - 1);
      moveHighlight(j);
      rows.current[j]?.scrollIntoView({ block: 'nearest' });
    };
    const cur = hiRef.current < 0 ? Math.max(selectedIndex, 0) : hiRef.current;
    const first = hiRef.current < 0; // the first arrow shows the highlight where you are
    switch (e.key) {
      case 'ArrowDown': go(first ? cur : cur + 1); break;
      case 'ArrowUp': go(first ? cur : cur - 1); break;
      case 'Home': go(0); break;
      case 'End': go(n - 1); break;
      case 'PageDown': go(cur + 6); break;
      case 'PageUp': go(cur - 6); break;
      case 'Enter': case ' ': e.preventDefault(); if (files[cur]) void pick(files[cur]); break;
      case 'Escape': e.preventDefault(); close(); break;
      case 'Tab': close(); break;
      default: break;
    }
  };

  const listId = `${id}-list`;
  const optId = (i: number) => `${id}-opt-${i}`;
  const mounted = phase !== 'closed';
  const one = files.length === 1;

  return (
    <>
      <button
        ref={trigger} type="button" className="fsw-trigger" disabled={disabled}
        aria-haspopup="listbox" aria-expanded={phase === 'open'} aria-controls={mounted ? listId : undefined}
        aria-label={`File: ${path}${dirty ? ', unsaved changes' : ''}. Switch open file`} title={path}
        onClick={onTriggerClick} onKeyDown={onTriggerKey}
      >
        <FileIcon />
        <span className="fsw-value">
          {leaving && (
            <span key={`out-${leaving.key}`} className="fsw-name-out" aria-hidden="true" onAnimationEnd={() => setLeaving(null)}>{leaving.name}</span>
          )}
          <span key={value.key} className={value.key > 0 ? 'fsw-name-in' : undefined}>{value.name}</span>
        </span>
        {dirty && <span className="dirty" aria-hidden="true">{'●'}</span>}
        <Chevron />
      </button>
      {error && <span className="fsw-error" role="alert">{error}</span>}
      {mounted && createPortal(
        <>
          {/* A tap outside closes the list and goes no further (it would move the cursor in the code). */}
          <div className="fsw-scrim" data-phase={phase} onClick={() => close()} onContextMenu={(e) => e.preventDefault()} />
          <div ref={popup} className="fsw-popup" data-phase={phase} style={{ width }}>
            <div className="fsw-label" id={`${id}-label`}>Open in VS Code <span className="fsw-count">{files.length}</span></div>
            <div
              ref={list} id={listId} className="fsw-list" role="listbox" tabIndex={-1} aria-labelledby={`${id}-label`}
              aria-activedescendant={hi >= 0 ? optId(hi) : undefined} onKeyDown={onListKey}
            >
              <div ref={hl} className="fsw-highlight" aria-hidden="true" />
              {files.map((f, i) => {
                const folder = folderOf(f.relativePath) || (workspace ? workspace.replace(/ \(simulated\)$/, '') : '');
                return (
                  <div
                    key={f.uri} ref={(el) => { rows.current[i] = el; }} id={optId(i)} role="option"
                    aria-selected={f.uri === selectedUri} className="fsw-item" data-pressed={pressed === i ? '' : undefined}
                    onPointerDown={() => { if (hiRef.current >= 0) hideHighlight(); setPressed(i); }}
                    onPointerUp={() => setPressed(-1)}
                    onPointerCancel={() => setPressed(-1)} // a scroll took the touch
                    onPointerLeave={() => setPressed(-1)}
                    onClick={() => { void pick(f); }}
                  >
                    <FileIcon className="fsw-icon" />
                    <span className="fsw-text">
                      <span className="fsw-name">{f.name}{f.isDirty && <span className="dirty" aria-label="unsaved changes"> {'●'}</span>}</span>
                      {folder && <span className="fsw-path">{folder}</span>}
                    </span>
                    <Check />
                  </div>
                );
              })}
            </div>
            {one && <p className="fsw-hint">Open more files in VS Code to switch between them here.</p>}
          </div>
        </>,
        document.body,
      )}
    </>
  );
}
