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
const tick = () => { const d = new Date(); $('tp-clock').textContent = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
tick(); setInterval(tick, 30_000);
layout();
