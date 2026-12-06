// Design runtime: lets the design studio page restyle this dashboard live. It is inert unless the
// dashboard is framed by a same-origin parent under /__studio/ (see inStudioFrame) and is imported
// lazily from main.tsx, so production adds no code path and no listeners.
//
// Writes are limited to: one <style id="tc-design">, the data-ds* attributes on <html>, and one inline
// style on one element while a layout handle is being dragged. It never executes anything it receives:
// messages are origin/source checked and parsed by parseStudioToFrame first.
import {
  BRIDGE_CHANNEL, BRIDGE_MAX_RECTS, BRIDGE_VERSION, COMPONENTS, designAttributes, designToCss, effectiveDesign,
  parseStudioToFrame,
  type ComponentLayout, type DesignConfig, type FrameToStudio, type PreviewToken, type Rect, type StudioToFrame,
} from '../../../shared/src/design';
import { getReportedTab, inStudioFrame, onTabReported, setLayoutState } from './useDesignLayout';

const STYLE_ID = 'tc-design';
const EDIT_ATTR = 'data-ds-edit'; // Design Mode marker; variants.css turns it into `cursor: default`
const html = document.documentElement;

let started = false;
let seq = 0;
let designMode = false;
let lastHover: string | null = null;
let raf = 0;
let lastReport = '';
let observing = false;
let ro: ResizeObserver | null = null;
let mo: MutationObserver | null = null;
let observed: Element[] = [];
// CSS property names as written in a stylesheet (custom properties included), set with setProperty.
type PreviewProp = 'grid-template-columns' | 'height' | 'min-height';
let preview: { el: HTMLElement; prop: PreviewProp } | null = null;

function post(msg: FrameToStudio): void {
  try { window.parent.postMessage(msg, location.origin); } catch { /* parent gone */ }
}

// ------------------------------------------------------------------ apply
function applyDesign(design: DesignConfig): void {
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = STYLE_ID;
    document.head.appendChild(style); // last in <head>, so it wins ties against the app stylesheet
  }
  style.textContent = designToCss(design);

  const eff = effectiveDesign(design);
  const attrs = designAttributes(eff);
  for (const a of Array.from(html.attributes)) {
    if (a.name.startsWith('data-ds') && a.name !== EDIT_ATTR && !(a.name in attrs)) html.removeAttribute(a.name);
  }
  for (const [k, v] of Object.entries(attrs)) if (html.getAttribute(k) !== v) html.setAttribute(k, v);

  setLayoutState({ tabOrder: eff.layout.tabOrder });
  clearPreview(); // a committed value replaces any drag preview
  startObserving();
  lastReport = '';
  scheduleLayout();
}

// ------------------------------------------------------------------ drag preview
function clearPreview(): void {
  if (preview) { preview.el.style.removeProperty(preview.prop); preview.el.removeAttribute('data-dragging'); }
  preview = null;
}

function previewValue(token: PreviewToken, value: string): void {
  let target: { sel: string; prop: PreviewProp; css: string };
  if (token === 'layout.split') {
    const r = Number(value);
    if (!Number.isFinite(r)) return;
    const code = `minmax(0, ${Math.round(r * 1000) / 1000}fr)`;
    const controls = `minmax(0, ${Math.round((1 - r) * 1000) / 1000}fr)`;
    const right = html.getAttribute('data-ds-code-side') === 'right';
    target = { sel: '.main', prop: 'grid-template-columns', css: right ? `${controls} ${code}` : `${code} ${controls}` };
  } else if (token === 'layout.drawer-max') target = { sel: '.drawer[data-detent="medium"]', prop: 'height', css: `max(calc(var(--sheet-closed) + 140px), ${value})` }; // the medium detent's own formula, written to the sheet itself (no inherited variable per move)
  else target = { sel: '.topbar', prop: 'min-height', css: value };

  const el = document.querySelector<HTMLElement>(target.sel);
  if (!el) return;
  if (preview && (preview.el !== el || preview.prop !== target.prop)) clearPreview();
  el.style.setProperty(target.prop, target.css);
  if (target.sel.startsWith('.drawer')) el.setAttribute('data-dragging', ''); // follow the handle 1:1, no sheet easing
  preview = { el, prop: target.prop };
  scheduleLayout();
}

// ------------------------------------------------------------------ layout reports
function scheduleLayout(): void {
  if (raf) return;
  raf = requestAnimationFrame(() => { raf = 0; reportLayout(); });
}

const round = (n: number) => Math.round(n);

function measure(): ComponentLayout[] {
  const out: ComponentLayout[] = [];
  for (const def of COMPONENTS) {
    const rects: Rect[] = [];
    let count = 0;
    document.querySelectorAll(def.selector).forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      count++;
      if (rects.length < BRIDGE_MAX_RECTS) rects.push({ x: round(r.left), y: round(r.top), w: round(r.width), h: round(r.height) });
    });
    out.push({ id: def.id, count, rects });
  }
  return out;
}

function reportLayout(): void {
  syncObserved();
  const msg: FrameToStudio = {
    ch: BRIDGE_CHANNEL, type: 'layout', viewport: { w: window.innerWidth, h: window.innerHeight },
    components: measure(), tab: getReportedTab(),
  };
  const key = JSON.stringify(msg);
  if (key === lastReport) return;
  lastReport = key;
  post(msg);
}

/** (Re)attach the resize observer to the current .app / .main (they are replaced when pairing state changes). */
function syncObserved(): void {
  if (!observing || !ro) return;
  const els = ['.app', '.main'].map((s) => document.querySelector(s)).filter((e): e is Element => !!e);
  if (els.length === observed.length && els.every((e, i) => e === observed[i])) return;
  ro.disconnect();
  observed = els;
  for (const e of els) ro.observe(e);
}

function onScroll(e: Event): void {
  const t = e.target;
  if (t instanceof Element && (t.classList.contains('panel') || t.classList.contains('code'))) scheduleLayout();
}

function startObserving(): void {
  if (observing) return;
  observing = true;
  ro = new ResizeObserver(scheduleLayout);
  syncObserved();
  const root = document.getElementById('root');
  if (root) {
    mo = new MutationObserver(scheduleLayout);
    mo.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  }
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  window.addEventListener('resize', scheduleLayout);
  onTabReported(scheduleLayout);
}

// ------------------------------------------------------------------ Design Mode and keys
function pickId(target: EventTarget | null): string | null {
  for (let el = target instanceof Element ? target : null; el; el = el.parentElement) {
    for (const def of COMPONENTS) if (el.matches(def.selector)) return def.id;
  }
  return null;
}

function swallow(e: Event): void { e.preventDefault(); e.stopPropagation(); }

function onClickCapture(e: MouseEvent): void {
  swallow(e);
  const id = pickId(e.target);
  if (id) post({ ch: BRIDGE_CHANNEL, type: 'pick', id, additive: e.shiftKey });
}
function onMoveCapture(e: PointerEvent): void {
  const id = pickId(e.target);
  if (id !== lastHover) { lastHover = id; post({ ch: BRIDGE_CHANNEL, type: 'hover', id }); }
}
function onLeaveCapture(): void {
  if (lastHover !== null) { lastHover = null; post({ ch: BRIDGE_CHANNEL, type: 'hover', id: null }); }
}

function setDesignMode(on: boolean): void {
  if (on === designMode) return;
  designMode = on;
  if (on) {
    window.addEventListener('pointerdown', swallow, true);
    window.addEventListener('pointerup', swallow, true);
    window.addEventListener('click', onClickCapture, true);
    window.addEventListener('pointermove', onMoveCapture, true);
    html.addEventListener('pointerleave', onLeaveCapture);
    html.setAttribute(EDIT_ATTR, '');
  } else {
    window.removeEventListener('pointerdown', swallow, true);
    window.removeEventListener('pointerup', swallow, true);
    window.removeEventListener('click', onClickCapture, true);
    window.removeEventListener('pointermove', onMoveCapture, true);
    html.removeEventListener('pointerleave', onLeaveCapture);
    html.removeAttribute(EDIT_ATTR);
    onLeaveCapture();
  }
}

function typingTarget(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

/** Forwards studio shortcuts (also when Design Mode is off) so they work while focus is inside the frame. */
function onKeydown(e: KeyboardEvent): void {
  if (typingTarget(e.target)) return;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  let key: Extract<FrameToStudio, { type: 'key' }>['key'] | null = null;
  if (mod && !e.altKey && k === 'z') key = e.shiftKey ? 'redo' : 'undo';
  else if (mod && !e.altKey && !e.shiftKey && k === 'y') key = 'redo';
  else if (!mod && e.key === 'Escape') key = 'escape';
  else if (!mod && e.shiftKey && e.key === 'Enter') key = 'parent';
  else if (!mod && !e.shiftKey && !e.altKey && k === 'd') key = 'toggle-mode';
  if (!key) return;
  e.preventDefault();
  post({ ch: BRIDGE_CHANNEL, type: 'key', key });
}

// ------------------------------------------------------------------ bridge
function onMessage(event: MessageEvent): void {
  if (event.origin !== location.origin || event.source !== window.parent) return;
  const msg: StudioToFrame | null = parseStudioToFrame(event.data);
  if (!msg) return;
  switch (msg.type) {
    case 'hello': lastReport = ''; post({ ch: BRIDGE_CHANNEL, type: 'ready', version: BRIDGE_VERSION }); startObserving(); scheduleLayout(); break;
    case 'apply': applyDesign(msg.design); break;
    case 'mode': setDesignMode(msg.on); break;
    case 'preview': previewValue(msg.token, msg.value); break;
    case 'preview-end': clearPreview(); scheduleLayout(); break;
    case 'show-tab': setLayoutState({ tabRequest: { tab: msg.tab, seq: ++seq } }); break;
  }
}

/** Called once from main.tsx. Does nothing outside the studio frame. */
export function startDesignRuntime(): void {
  if (started || !inStudioFrame()) return;
  started = true;
  setLayoutState({ active: true });
  window.addEventListener('message', onMessage);
  window.addEventListener('keydown', onKeydown, true);
  post({ ch: BRIDGE_CHANNEL, type: 'ready', version: BRIDGE_VERSION });
}
