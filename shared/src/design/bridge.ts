// postMessage bridge between the design studio page (parent, /__studio/) and the dashboard's design
// runtime (same-origin iframe). Both sides check `event.origin === location.origin` and the expected
// `event.source` before parsing, then accept only the exact shapes below. Nothing here can run code:
// the runtime only applies a validated design, reports rectangles and reports picks.
import { COMPONENT_BY_ID } from './components';
import { validateDesign, type DesignConfig } from './config';
import { TOKEN_BY_KEY, tokenGroupOf } from './tokens';
import { checkValue } from './values';
import { TAB_IDS, type TabId } from './variants';

export const BRIDGE_CHANNEL = 'tc-design';
export const BRIDGE_VERSION = 1;
/** Rectangles reported per component (instances beyond this are counted, not measured). */
export const BRIDGE_MAX_RECTS = 40;

export interface Rect { x: number; y: number; w: number; h: number }

/** Layout tokens that may be previewed live during a drag (written directly to one element). */
export const PREVIEW_TOKENS = ['layout.split', 'layout.drawer-max', 'layout.topbar-h'] as const;
export type PreviewToken = (typeof PREVIEW_TOKENS)[number];

export type StudioToFrame =
  | { ch: typeof BRIDGE_CHANNEL; type: 'hello'; version: number }
  | { ch: typeof BRIDGE_CHANNEL; type: 'apply'; design: DesignConfig }
  | { ch: typeof BRIDGE_CHANNEL; type: 'mode'; on: boolean }
  | { ch: typeof BRIDGE_CHANNEL; type: 'preview'; token: PreviewToken; value: string }
  | { ch: typeof BRIDGE_CHANNEL; type: 'preview-end' }
  | { ch: typeof BRIDGE_CHANNEL; type: 'show-tab'; tab: TabId };

export interface ComponentLayout { id: string; count: number; rects: Rect[] }

export type FrameToStudio =
  | { ch: typeof BRIDGE_CHANNEL; type: 'ready'; version: number }
  | { ch: typeof BRIDGE_CHANNEL; type: 'layout'; viewport: { w: number; h: number }; components: ComponentLayout[]; tab: TabId | null }
  | { ch: typeof BRIDGE_CHANNEL; type: 'hover'; id: string | null }
  | { ch: typeof BRIDGE_CHANNEL; type: 'pick'; id: string; additive: boolean }
  | { ch: typeof BRIDGE_CHANNEL; type: 'key'; key: 'undo' | 'redo' | 'escape' | 'toggle-mode' | 'parent' };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, max = 100000) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max;

export function parseStudioToFrame(data: unknown): StudioToFrame | null {
  if (!isObj(data) || data.ch !== BRIDGE_CHANNEL || typeof data.type !== 'string') return null;
  switch (data.type) {
    case 'hello': return num(data.version, 1000) ? { ch: BRIDGE_CHANNEL, type: 'hello', version: data.version as number } : null;
    case 'apply': {
      const r = validateDesign(data.design);
      return r.ok ? { ch: BRIDGE_CHANNEL, type: 'apply', design: r.value } : null;
    }
    case 'mode': return typeof data.on === 'boolean' ? { ch: BRIDGE_CHANNEL, type: 'mode', on: data.on } : null;
    case 'preview': {
      const token = data.token;
      if (typeof token !== 'string' || !(PREVIEW_TOKENS as readonly string[]).includes(token)) return null;
      const def = TOKEN_BY_KEY.get(token);
      if (!def || !checkValue(data.value, def.spec, tokenGroupOf).ok) return null;
      return { ch: BRIDGE_CHANNEL, type: 'preview', token: token as PreviewToken, value: data.value as string };
    }
    case 'preview-end': return { ch: BRIDGE_CHANNEL, type: 'preview-end' };
    case 'show-tab':
      return typeof data.tab === 'string' && (TAB_IDS as readonly string[]).includes(data.tab)
        ? { ch: BRIDGE_CHANNEL, type: 'show-tab', tab: data.tab as TabId } : null;
    default: return null;
  }
}

function parseRect(v: unknown): Rect | null {
  if (!isObj(v) || !num(v.x) || !num(v.y) || !num(v.w) || !num(v.h) || (v.w as number) < 0 || (v.h as number) < 0) return null;
  return { x: v.x as number, y: v.y as number, w: v.w as number, h: v.h as number };
}

export function parseFrameToStudio(data: unknown): FrameToStudio | null {
  if (!isObj(data) || data.ch !== BRIDGE_CHANNEL || typeof data.type !== 'string') return null;
  switch (data.type) {
    case 'ready': return num(data.version, 1000) ? { ch: BRIDGE_CHANNEL, type: 'ready', version: data.version as number } : null;
    case 'layout': {
      const vp = data.viewport;
      if (!isObj(vp) || !num(vp.w) || !num(vp.h) || !Array.isArray(data.components) || data.components.length > 200) return null;
      const components: ComponentLayout[] = [];
      for (const c of data.components) {
        if (!isObj(c) || typeof c.id !== 'string' || !COMPONENT_BY_ID.has(c.id) || !num(c.count) || !Array.isArray(c.rects)) return null;
        if (c.rects.length > BRIDGE_MAX_RECTS) return null;
        const rects: Rect[] = [];
        for (const r of c.rects) { const p = parseRect(r); if (!p) return null; rects.push(p); }
        components.push({ id: c.id, count: c.count as number, rects });
      }
      const tab = data.tab === null ? null : typeof data.tab === 'string' && (TAB_IDS as readonly string[]).includes(data.tab) ? data.tab as TabId : undefined;
      if (tab === undefined) return null;
      return { ch: BRIDGE_CHANNEL, type: 'layout', viewport: { w: vp.w as number, h: vp.h as number }, components, tab };
    }
    case 'hover':
      if (data.id === null) return { ch: BRIDGE_CHANNEL, type: 'hover', id: null };
      return typeof data.id === 'string' && COMPONENT_BY_ID.has(data.id) ? { ch: BRIDGE_CHANNEL, type: 'hover', id: data.id } : null;
    case 'pick':
      return typeof data.id === 'string' && COMPONENT_BY_ID.has(data.id) && typeof data.additive === 'boolean'
        ? { ch: BRIDGE_CHANNEL, type: 'pick', id: data.id, additive: data.additive } : null;
    case 'key':
      return typeof data.key === 'string' && ['undo', 'redo', 'escape', 'toggle-mode', 'parent'].includes(data.key)
        ? { ch: BRIDGE_CHANNEL, type: 'key', key: data.key as 'undo' } : null;
    default: return null;
  }
}
