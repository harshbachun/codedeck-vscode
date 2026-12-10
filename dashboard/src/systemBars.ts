// System-bar colours: the tablet's status bar and navigation bar take the colour of the app's top and
// bottom edges, on every screen (pairing, the app, any theme). The page reads the background actually
// painted at those edges and reports it, only when it changes:
// - in the Android app, to MainActivity's `TabletBars` bridge (it accepts "#RRGGBB" only);
// - in the PC tablet preview (an iframe on a loopback host), to the frame page by postMessage, which
//   paints its simulated status bar the same way.
import { isLoopbackHost } from './simPair';

export const BARS_CHANNEL = 'tc-bars';

type Rgba = [number, number, number, number];

/** "rgb(r, g, b)" / "rgba(r, g, b, a)" (comma or space syntax) -> [r, g, b, a]; null if unreadable. */
export function parseCssColor(c: string): Rgba | null {
  const m = /^rgba?\(\s*(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)(?:\s*[,/]\s*(\d*\.?\d+)(%?))?\s*\)$/i.exec(c.trim());
  if (!m) return null;
  const a = m[4] === undefined ? 1 : parseFloat(m[4]) / (m[5] ? 100 : 1);
  const ch = (v: string) => Math.max(0, Math.min(255, parseFloat(v)));
  return [ch(m[1]), ch(m[2]), ch(m[3]), Math.max(0, Math.min(1, a))];
}

const toHex = ([r, g, b]: Rgba) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** "#rrggbb" for a fully opaque colour, else null. */
export function cssColorToHex(c: string): string | null {
  const p = parseCssColor(c);
  return p && p[3] >= 1 ? toHex(p) : null;
}

/**
 * The colour you see behind `el`: its background and its ancestors', see-through layers blended over
 * the first opaque one beneath them (a frosted bar over black reads as the mix, not as black).
 * null when nothing opaque is painted.
 */
export function opaqueBackground(el: Element | null, bgOf: (e: Element) => string): string | null {
  const layers: Rgba[] = [];
  for (let e = el; e; e = e.parentElement) {
    const p = parseCssColor(bgOf(e));
    if (!p || p[3] <= 0) continue;
    if (p[3] >= 1) {
      let out: Rgba = p;
      for (let i = layers.length - 1; i >= 0; i--) {
        const [r, g, b, a] = layers[i];
        out = [r * a + out[0] * (1 - a), g * a + out[1] * (1 - a), b * a + out[2] * (1 - a), 1];
      }
      return toHex(out);
    }
    layers.push(p);
  }
  return null;
}

interface NativeBars { setColors(top: string, bottom: string): void }

let last = '';
let queued = 0;

function report() {
  queued = 0;
  const w = window.innerWidth; const h = window.innerHeight;
  if (!w || !h) return;
  const bg = (e: Element) => getComputedStyle(e).backgroundColor;
  const fallback = opaqueBackground(document.body, bg) ?? '#000000';
  // 1 px in from each edge: h - 0.5 rounds to h, which is outside the page and hits nothing.
  const top = opaqueBackground(document.elementFromPoint(w / 2, 1), bg) ?? fallback;
  const bottom = opaqueBackground(document.elementFromPoint(w / 2, h - 1), bg) ?? fallback;
  const key = `${top}|${bottom}`;
  if (key === last) return;
  last = key;
  const native = (window as unknown as { TabletBars?: NativeBars }).TabletBars;
  if (native) { native.setColors(top, bottom); return; }
  if (window.parent !== window && isLoopbackHost(location.hostname)) {
    window.parent.postMessage({ ch: BARS_CHANNEL, top, bottom }, location.origin);
  }
}

/** Re-reads the edges on the next frame (several calls in one frame cost one read). */
export function nudgeSystemBars() {
  if (!queued) queued = requestAnimationFrame(report);
}

/** Watches for anything that can change the edge colours: renders, theme and scheme changes, resizes. */
export function startSystemBars() {
  nudgeSystemBars();
  new MutationObserver(nudgeSystemBars).observe(document.documentElement, { attributes: true, childList: true, subtree: true });
  window.addEventListener('resize', nudgeSystemBars);
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', nudgeSystemBars);
}
