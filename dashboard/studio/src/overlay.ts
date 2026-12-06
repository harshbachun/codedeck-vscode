// Imperative selection overlay. Positions are written straight to DOM nodes in one rAF (never React state),
// because layout reports arrive in bursts. Boxes are in canvas pixels (iframe px * scale) so outlines stay crisp.
import { COMPONENT_BY_ID } from '../../../shared/src/design';
import { getState } from './store';

let lastSig = '';

function box(cls: string, x: number, y: number, w: number, h: number): HTMLDivElement {
  const el = document.createElement('div');
  el.className = cls;
  el.style.transform = `translate(${x}px, ${y}px)`;
  el.style.width = `${Math.max(0, w)}px`;
  el.style.height = `${Math.max(0, h)}px`;
  return el;
}

export function paintOverlay(root: HTMLElement, scale: number): void {
  const s = getState();
  const sel = s.mode ? s.selection : [];
  const hov = s.mode && s.hover && !sel.includes(s.hover) ? s.hover : null;
  const sig = JSON.stringify([scale, sel, hov, sel.concat(hov ? [hov] : []).map((id) => s.frame.components[id]?.rects)]);
  if (sig === lastSig && root.childElementCount > 0) return;
  if (sig === lastSig && sel.length === 0 && !hov) return;
  lastSig = sig;
  const frag = document.createDocumentFragment();
  const draw = (id: string, cls: string) => {
    const layout = s.frame.components[id]; const def = COMPONENT_BY_ID.get(id);
    if (!layout || !def) return;
    layout.rects.forEach((r, i) => {
      frag.appendChild(box(cls, r.x * scale, r.y * scale, r.w * scale, r.h * scale));
      if (i === 0) {
        const label = document.createElement('div');
        label.className = `ov-label ${cls}`;
        label.textContent = `${def.name}  ${Math.round(r.w)} × ${Math.round(r.h)}`;
        const below = r.y * scale < 20;
        label.style.transform = `translate(${Math.max(0, r.x * scale)}px, ${below ? r.y * scale + 2 : r.y * scale - 19}px)`;
        frag.appendChild(label);
      }
    });
  };
  if (hov) draw(hov, 'ov-hover');
  for (const id of sel) draw(id, 'ov-selected');
  root.replaceChildren(frag);
}

export function resetOverlaySignature(): void { lastSig = ''; }
