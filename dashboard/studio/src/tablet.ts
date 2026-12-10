// Tablet preview (PC simulator only, served at /__studio/tablet.html; the tablet-sim-alt preview opens here).
// Shows the real dashboard at the size the Android app gives it on the user's Galaxy Tab A9+:
// - the screen is 1920 x 1200 px = 1280 x 800 CSS px (density 1.5);
// - landscape only, always scaled to fit (the user's setup);
// - Samsung swipe gestures, so no navigation bar: the app (MainActivity pads the WebView by the system
//   bars) loses only the status bar at the top. 24 px is the One UI default, not measured on the tablet.
import './tablet.css';

export const SCREEN = { w: 1280, h: 800 }; // CSS px, landscape
export const STATUS_BAR = 24;
export const APP_AREA = { w: SCREEN.w, h: SCREEN.h - STATUS_BAR }; // 1280 x 776
const BEZEL = 28;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const stage = $('tp-stage'); const device = $('tp-device'); const screen = $('tp-screen'); const app = $<HTMLIFrameElement>('tp-app');

function layout() {
  screen.style.width = `${SCREEN.w}px`; screen.style.height = `${SCREEN.h}px`;
  screen.style.setProperty('--status-h', `${STATUS_BAR}px`);
  app.style.width = `${APP_AREA.w}px`; app.style.height = `${APP_AREA.h}px`;
  const dw = SCREEN.w + BEZEL * 2; const dh = SCREEN.h + BEZEL * 2;
  device.style.width = `${dw}px`; device.style.height = `${dh}px`;
  const pad = 24;
  const s = Math.max(0.1, Math.min((stage.clientWidth - pad) / dw, (stage.clientHeight - pad) / dh));
  device.style.transform = `translate(-50%, -50%) scale(${s})`;
  $('tp-size').textContent = `Landscape, swipe gestures - screen ${SCREEN.w} x ${SCREEN.h}, app area ${APP_AREA.w} x ${APP_AREA.h} CSS px - shown at ${Math.round(s * 100)}%`;
}

new ResizeObserver(layout).observe(stage);

// System bars: the dashboard reports the colours at its top and bottom edges (dashboard/src/systemBars.ts),
// as the Android app's TabletBars bridge receives them, and the simulated status bar takes the top one.
// No navigation bar is drawn (swipe gestures); the bottom colour is shown in the title for reference.
const HEX = /^#[0-9a-f]{6}$/i;
const lightBg = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.6;
};
window.addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== app.contentWindow) return;
  const d = e.data as { ch?: unknown; top?: unknown; bottom?: unknown };
  if (d?.ch !== 'tc-bars' || typeof d.top !== 'string' || typeof d.bottom !== 'string' || !HEX.test(d.top) || !HEX.test(d.bottom)) return;
  const bar = document.querySelector<HTMLElement>('.tp-status');
  if (!bar) return;
  bar.style.background = d.top;
  bar.style.color = lightBg(d.top) ? '#111111' : '#e8eef5';
  bar.dataset.bottom = d.bottom;
  bar.title = `Status bar ${d.top}, navigation bar ${d.bottom} (as reported to the Android app)`;
});
const tick = () => { const d = new Date(); $('tp-clock').textContent = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
tick(); setInterval(tick, 30_000);
layout();
