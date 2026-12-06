// The studio's single source of truth: the design store, per-design history, selection, frame layout,
// persistence and the postMessage bridge. A tiny external store read with useSyncExternalStore.
import { useSyncExternalStore } from 'react';
import {
  BRIDGE_CHANNEL, BRIDGE_VERSION, COMPONENT_BY_ID, DESIGN_LIMITS, VARIANT_GROUP_BY_ID, childrenOf, defaultStore, effectiveDesign,
  newDesign, parseFrameToStudio, validateDesign, validateDesignStore, TAB_IDS,
  type ComponentLayout, type DesignConfig, type DesignIssue, type DesignStore, type StudioToFrame, type TabId, type Rect,
} from '../../../shared/src/design';
import type { StateScope } from './edit';
import { restoreOriginal, resetDesign, setCodeSide, setTabOrder, setVariant } from './edit';

export type LeftTab = 'layers' | 'theme' | 'designs';
export type RightTab = 'inspect' | 'prototypes';
export type SaveStatus =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved'; at: number }
  | { kind: 'error'; reason: string };

export interface FrameState {
  ready: boolean;
  viewport: { w: number; h: number };
  components: Record<string, ComponentLayout>;
  tab: TabId | null;
  /** Increments on every distinct layout report. */
  seq: number;
}

export interface StudioState {
  phase: 'loading' | 'ready' | 'failed';
  loadIssues: string[];
  store: DesignStore;
  history: Record<string, { past: DesignConfig[]; future: DesignConfig[] }>;
  mode: boolean;
  selection: string[];
  hover: string | null;
  frame: FrameState;
  leftTab: LeftTab;
  rightTab: RightTab;
  zoom: 'fit' | number;
  stateScope: StateScope;
  save: SaveStatus;
  proto: { group: string; index: number } | null;
  fixture: string;
  notice: { text: string; id: number } | null;
  dragging: boolean;
}

export const HISTORY_LIMIT = 100;
export const FIXTURES = [
  { id: 'demo', label: 'Demo' }, { id: 'worst-case', label: 'Worst case' }, { id: 'long-file', label: 'Long file' },
  { id: 'one-line', label: 'One line' }, { id: 'empty', label: 'Empty' },
] as const;

let state: StudioState = {
  phase: 'loading', loadIssues: [], store: defaultStore(), history: {}, mode: false, selection: [], hover: null,
  frame: { ready: false, viewport: { w: 1280, h: 800 }, components: {}, tab: null, seq: 0 },
  leftTab: 'layers', rightTab: 'inspect', zoom: 'fit', stateScope: 'default', save: { kind: 'idle' }, proto: null,
  fixture: 'demo', notice: null, dragging: false,
};
const listeners = new Set<() => void>();

export const getState = (): StudioState => state;
export function subscribe(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l); }; }
function set(patch: Partial<StudioState>): void {
  state = { ...state, ...patch };
  for (const l of [...listeners]) l();
}
export function useStudio<T>(sel: (s: StudioState) => T): T {
  return useSyncExternalStore(subscribe, () => sel(state), () => sel(state));
}

export const activeOf = (s: StudioState): DesignConfig => s.store.designs.find((d) => d.id === s.store.activeId) ?? s.store.designs[0];
export const activeDesign = (): DesignConfig => activeOf(state);

/** What the frame shows: the saved design, with a prototype preview laid over it (never saved). */
export function appliedDesign(s: StudioState = state): DesignConfig {
  const d = activeOf(s);
  if (!s.proto) return d;
  const v = VARIANT_GROUP_BY_ID.get(s.proto.group)?.variants[s.proto.index];
  return v ? { ...d, variants: { ...d.variants, [s.proto.group]: v.id } } : d;
}

const sameDesign = (a: DesignConfig, b: DesignConfig) => JSON.stringify({ ...a, updatedAt: 0 }) === JSON.stringify({ ...b, updatedAt: 0 });

// ------------------------------------------------------------------ bridge (studio -> frame)

let frameWin: Window | null = null;
export function setFrameWindow(w: Window | null): void { frameWin = w; }

export function send(msg: StudioToFrame): void {
  frameWin?.postMessage(msg, location.origin);
}

let applyQueued = false;
function sendApply(): void { send({ ch: BRIDGE_CHANNEL, type: 'apply', design: appliedDesign() }); }
/** Coalesces bursts (slider drags) into one `apply` per frame. */
export function scheduleApply(): void {
  if (applyQueued) return;
  applyQueued = true;
  let done = false;
  const run = () => { if (done) return; done = true; applyQueued = false; sendApply(); };
  requestAnimationFrame(run);
  setTimeout(run, 80);
}

/** Immediate `apply` (used on drag release so the frame never flashes the old value before preview-end). */
export function applyNow(): void { sendApply(); }

export function sendHello(): void { send({ ch: BRIDGE_CHANNEL, type: 'hello', version: BRIDGE_VERSION }); }
export function showTab(tab: TabId): void { send({ ch: BRIDGE_CHANNEL, type: 'show-tab', tab }); }

// ------------------------------------------------------------------ notices

let noticeId = 0;
export function notify(text: string): void {
  const id = ++noticeId;
  set({ notice: { text, id } });
  setTimeout(() => { if (state.notice?.id === id) set({ notice: null }); }, 4500);
}

// ------------------------------------------------------------------ persistence

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let saving = false;
let dirty = false;

function markDirty(): void {
  dirty = true;
  if (state.save.kind !== 'saving') set({ save: { kind: 'saving' } });
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { void flushSave(); }, 500);
}

async function flushSave(): Promise<void> {
  if (saving) return;
  if (liveBase) { saveTimer = setTimeout(() => { void flushSave(); }, 500); return; }
  if (!dirty) return;
  saving = true; dirty = false;
  const body = JSON.stringify(state.store);
  try {
    if (new Blob([body]).size > DESIGN_LIMITS.storeBytes) throw new Error('the design store is larger than 512 KB');
    const res = await fetch('/__studio/api/designs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body });
    if (res.ok) {
      let at = Date.now();
      try { const j = (await res.json()) as { savedAt?: unknown }; if (typeof j.savedAt === 'number') at = j.savedAt; } catch { /* keep local time */ }
      if (!dirty) set({ save: { kind: 'saved', at } });
    } else {
      let reason = `server answered ${res.status}`;
      if (res.status === 413) reason = 'too large for the server';
      else if (res.status === 403) reason = 'blocked (cross-origin)';
      else if (res.status === 400) {
        try { const j = (await res.json()) as { issues?: DesignIssue[] }; const i = j.issues?.[0]; if (i) reason = `rejected: ${i.path} ${i.message}`; } catch { reason = 'rejected by the server'; }
      }
      set({ save: { kind: 'error', reason } });
    }
  } catch (e) {
    set({ save: { kind: 'error', reason: e instanceof Error ? e.message : 'server unreachable' } });
  } finally {
    saving = false;
    if (dirty) { saveTimer = setTimeout(() => { void flushSave(); }, 500); }
  }
}

export function retrySave(): void { markDirty(); }

export async function init(): Promise<void> {
  set({ phase: 'loading', loadIssues: [] });
  try {
    const res = await fetch('/__studio/api/designs', { cache: 'no-store' });
    if (res.status === 404) { start(defaultStore(), 'idle'); return; }
    if (!res.ok) { set({ phase: 'failed', loadIssues: [`The server answered ${res.status}. Is the simulator running with the studio routes?`] }); return; }
    const raw: unknown = await res.json();
    const r = validateDesignStore(raw);
    if (!r.ok) { set({ phase: 'failed', loadIssues: r.issues.map((i) => `${i.path}: ${i.message}`) }); return; }
    start(r.value, 'saved');
  } catch (e) {
    set({ phase: 'failed', loadIssues: [`Could not reach /__studio/api/designs (${e instanceof Error ? e.message : 'network error'}).`] });
  }
}

/** Continue with defaults after a failed load (the user chose to; this will overwrite on the next save). */
export function startWithDefaults(): void { start(defaultStore(), 'idle'); }

function start(store: DesignStore, saved: 'idle' | 'saved'): void {
  set({ phase: 'ready', store, history: {}, save: saved === 'saved' ? { kind: 'saved', at: Date.now() } : { kind: 'idle' } });
  const q = new URLSearchParams(location.search);
  const g = q.get('proto'); const v = Number(q.get('v'));
  if (g && VARIANT_GROUP_BY_ID.has(g)) openProto(g, Number.isInteger(v) && v >= 1 ? v - 1 : undefined);
  scheduleApply();
}

// ------------------------------------------------------------------ history and commits

let liveBase: DesignConfig | null = null;

function replaceActive(next: DesignConfig, extra: Partial<StudioState> = {}): void {
  set({ store: { ...state.store, designs: state.store.designs.map((d) => (d.id === next.id ? next : d)) }, ...extra });
}

function afterChange(): void { scheduleApply(); markDirty(); }

/** One committed change = one undo step. Returns false when nothing changed or the change was rejected. */
export function commit(mut: (d: DesignConfig) => DesignConfig): boolean {
  endLive();
  const cur = activeDesign();
  let next: DesignConfig;
  try { next = mut(cur); } catch { return false; }
  if (sameDesign(cur, next)) return false;
  const v = validateDesign({ ...next, updatedAt: Date.now() });
  if (!v.ok) { notify(`Change not applied: ${v.issues[0]?.path ?? ''} ${v.issues[0]?.message ?? 'invalid'}`.trim()); return false; }
  const h = state.history[cur.id] ?? { past: [], future: [] };
  const past = [...h.past, cur].slice(-HISTORY_LIMIT);
  replaceActive(v.value, { history: { ...state.history, [cur.id]: { past, future: [] } } });
  afterChange();
  return true;
}

/** Transient change during a drag: updates the design and the frame, but adds no history until endLive(). */
export function live(mut: (d: DesignConfig) => DesignConfig): boolean {
  const cur = activeDesign();
  let next: DesignConfig;
  try { next = mut(cur); } catch { return false; }
  if (sameDesign(cur, next)) return false;
  const v = validateDesign({ ...next, updatedAt: Date.now() });
  if (!v.ok) return false;
  if (!liveBase) liveBase = cur;
  replaceActive(v.value);
  scheduleApply();
  return true;
}

export function endLive(): void {
  if (!liveBase) return;
  const base = liveBase; liveBase = null;
  const cur = activeDesign();
  if (sameDesign(base, cur)) return;
  const h = state.history[base.id] ?? { past: [], future: [] };
  set({ history: { ...state.history, [base.id]: { past: [...h.past, base].slice(-HISTORY_LIMIT), future: [] } } });
  markDirty();
}

export function undo(): void {
  endLive();
  const cur = activeDesign();
  const h = state.history[cur.id];
  if (!h || h.past.length === 0) return;
  const prev = h.past[h.past.length - 1];
  replaceActive(prev, { history: { ...state.history, [cur.id]: { past: h.past.slice(0, -1), future: [...h.future, cur].slice(-HISTORY_LIMIT) } } });
  afterChange();
}

export function redo(): void {
  endLive();
  const cur = activeDesign();
  const h = state.history[cur.id];
  if (!h || h.future.length === 0) return;
  const next = h.future[h.future.length - 1];
  replaceActive(next, { history: { ...state.history, [cur.id]: { past: [...h.past, cur].slice(-HISTORY_LIMIT), future: h.future.slice(0, -1) } } });
  afterChange();
}

export const canUndo = (s: StudioState): boolean => (s.history[s.store.activeId]?.past.length ?? 0) > 0;
export const canRedo = (s: StudioState): boolean => (s.history[s.store.activeId]?.future.length ?? 0) > 0;

// ------------------------------------------------------------------ selection and modes

export function setMode(on: boolean): void {
  set({ mode: on, hover: on ? state.hover : null });
  send({ ch: BRIDGE_CHANNEL, type: 'mode', on });
}
export const toggleMode = (): void => setMode(!state.mode);

export function select(ids: string[]): void {
  const valid = ids.filter((i) => COMPONENT_BY_ID.has(i));
  const stateScope = valid.length ? state.stateScope : 'default';
  set({ selection: valid, stateScope });
  if (state.stateScope !== 'default' && !validStateFor(valid, state.stateScope)) set({ stateScope: 'default' });
}
function validStateFor(ids: string[], sc: StateScope): boolean {
  if (sc === 'default') return true;
  return ids.some((i) => COMPONENT_BY_ID.get(i)?.states?.includes(sc));
}
export function toggleSelect(id: string): void {
  const cur = state.selection;
  select(cur.includes(id) ? cur.filter((i) => i !== id) : [...cur, id]);
}
export function setHover(id: string | null): void { if (state.hover !== id) set({ hover: id }); }
export function setStateScope(s: StateScope): void { set({ stateScope: s }); }
export function selectParent(): void {
  const id = state.selection[0]; const p = id ? COMPONENT_BY_ID.get(id)?.parent : null;
  if (p) select([p]);
}
export function selectChild(): void {
  const id = state.selection[0]; if (!id) return;
  const c = childrenOf(id)[0];
  if (c) select([c.id]);
}
export function escape(): void {
  if (state.proto) { closeProto(); return; }
  if (state.selection.length) select([]);
}

export function setLeftTab(t: LeftTab): void { set({ leftTab: t }); }
export function setRightTab(t: RightTab): void { set({ rightTab: t }); }
export function setZoom(z: 'fit' | number): void { set({ zoom: z }); }
export function setDragging(b: boolean): void { if (state.dragging !== b) set({ dragging: b }); }

// ------------------------------------------------------------------ frame -> studio

const sameRects = (a: Rect[], b: Rect[]) => a.length === b.length && a.every((r, i) => r.x === b[i].x && r.y === b[i].y && r.w === b[i].w && r.h === b[i].h);

export function handleFrameMessage(data: unknown): void {
  const m = parseFrameToStudio(data);
  if (!m) return;
  switch (m.type) {
    case 'ready':
      set({ frame: { ...state.frame, ready: true } });
      sendApply();
      send({ ch: BRIDGE_CHANNEL, type: 'mode', on: state.mode });
      return;
    case 'layout': {
      const comps: Record<string, ComponentLayout> = {};
      let changed = Object.keys(state.frame.components).length !== m.components.length;
      for (const c of m.components) {
        comps[c.id] = c;
        const old = state.frame.components[c.id];
        if (!old || old.count !== c.count || !sameRects(old.rects, c.rects)) changed = true;
      }
      const vp = state.frame.viewport;
      if (vp.w !== m.viewport.w || vp.h !== m.viewport.h || state.frame.tab !== m.tab) changed = true;
      if (!changed) return;
      set({ frame: { ready: true, viewport: m.viewport, components: comps, tab: m.tab, seq: state.frame.seq + 1 } });
      return;
    }
    case 'hover': if (state.mode) setHover(m.id); return;
    case 'pick':
      if (!state.mode) return;
      if (m.additive) toggleSelect(m.id); else select([m.id]);
      return;
    case 'key':
      if (m.key === 'undo') undo();
      else if (m.key === 'redo') redo();
      else if (m.key === 'escape') escape();
      else if (m.key === 'parent') selectParent();
      else if (m.key === 'toggle-mode') toggleMode();
      return;
  }
}

// ------------------------------------------------------------------ prototypes

function writeProtoUrl(group: string | null, index: number): void {
  const u = new URL(location.href);
  if (group) { u.searchParams.set('proto', group); u.searchParams.set('v', String(index + 1)); }
  else { u.searchParams.delete('proto'); u.searchParams.delete('v'); }
  history.replaceState(null, '', u);
}

export function savedVariantIndex(group: string): number {
  const g = VARIANT_GROUP_BY_ID.get(group);
  if (!g) return 0;
  const id = effectiveDesign(activeDesign()).variants[group];
  return Math.max(0, g.variants.findIndex((v) => v.id === id));
}

export function openProto(group: string, index?: number): void {
  const g = VARIANT_GROUP_BY_ID.get(group);
  if (!g) return;
  const i = index !== undefined && index >= 0 && index < g.variants.length ? index : savedVariantIndex(group);
  set({ proto: { group, index: i }, rightTab: 'prototypes', selection: [g.component], stateScope: 'default' });
  writeProtoUrl(group, i);
  scheduleApply();
}

export function setProtoIndex(i: number): void {
  const p = state.proto; if (!p) return;
  const g = VARIANT_GROUP_BY_ID.get(p.group); if (!g || i < 0 || i >= g.variants.length) return;
  set({ proto: { group: p.group, index: i } });
  writeProtoUrl(p.group, i);
  scheduleApply();
}

export function closeProto(): void {
  if (!state.proto) return;
  set({ proto: null });
  writeProtoUrl(null, 0);
  scheduleApply();
}

export function applyProtoVariant(): void {
  const p = state.proto; if (!p) return;
  const v = VARIANT_GROUP_BY_ID.get(p.group)?.variants[p.index]; if (!v) return;
  commit((d) => setVariant(d, p.group, v.id));
  closeProto();
}

// ------------------------------------------------------------------ layout shortcuts

export function swapSides(): void {
  commit((d) => setCodeSide(d, d.layout.codeSide === 'left' ? 'right' : 'left'));
}
export function reorderTabs(order: TabId[]): void {
  if (order.length !== TAB_IDS.length) return;
  commit((d) => setTabOrder(d, order));
}

// ------------------------------------------------------------------ designs panel

export function uniqueId(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let slug = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 34);
  if (!slug) slug = 'design';
  if (!used.has(slug)) return slug;
  for (let n = 2; n < 1000; n++) { const c = `${slug}-${n}`; if (!used.has(c)) return c; }
  return `${slug}-${Date.now() % 100000}`;
}

function replaceStore(store: DesignStore, markSave = true): void {
  set({ store });
  if (markSave) markDirty();
  scheduleApply();
}

export function setActiveDesign(id: string): void {
  if (id === state.store.activeId || !state.store.designs.some((d) => d.id === id)) return;
  endLive();
  set({ proto: null });
  replaceStore({ ...state.store, activeId: id });
}

export function addDesign(name: string, theme: string): boolean {
  if (state.store.designs.length >= DESIGN_LIMITS.designs) { notify(`At most ${DESIGN_LIMITS.designs} designs`); return false; }
  const id = uniqueId(name, state.store.designs.map((d) => d.id));
  const d = newDesign(id, name, theme);
  const v = validateDesign(d);
  if (!v.ok) { notify(`${v.issues[0].path} ${v.issues[0].message}`); return false; }
  endLive();
  set({ proto: null, selection: [] });
  replaceStore({ ...state.store, activeId: id, designs: [...state.store.designs, v.value] });
  return true;
}

export function duplicateDesign(): boolean {
  if (state.store.designs.length >= DESIGN_LIMITS.designs) { notify(`At most ${DESIGN_LIMITS.designs} designs`); return false; }
  const src = activeDesign();
  const base = `${src.name} copy`.slice(0, DESIGN_LIMITS.nameChars);
  const id = uniqueId(base, state.store.designs.map((d) => d.id));
  const v = validateDesign({ ...src, id, name: base, updatedAt: Date.now() });
  if (!v.ok) { notify(`${v.issues[0].path} ${v.issues[0].message}`); return false; }
  endLive();
  set({ proto: null });
  replaceStore({ ...state.store, activeId: id, designs: [...state.store.designs, v.value] });
  return true;
}

/** Rename is a design commit, so it is undoable. Returns an error message, or null. */
export function renameDesign(name: string): string | null {
  const trimmed = name.trim();
  const v = validateDesign({ ...activeDesign(), name: trimmed });
  if (!v.ok) return v.issues[0].message;
  commit((d) => ({ ...d, name: trimmed }));
  return null;
}

export function deleteDesign(id: string): void {
  const designs = state.store.designs;
  if (designs.length <= 1) { notify('The last design cannot be deleted'); return; }
  endLive();
  const rest = designs.filter((d) => d.id !== id);
  const activeId = state.store.activeId === id ? rest[0].id : state.store.activeId;
  const { [id]: _gone, ...history } = state.history;
  void _gone;
  set({ history, proto: null });
  replaceStore({ ...state.store, activeId, designs: rest });
}

export const resetActiveDesign = (): boolean => commit((d) => resetDesign(d));
export const restoreActiveOriginal = (): boolean => commit((d) => restoreOriginal(d));

export interface ImportResult { ok: boolean; message: string; issues: DesignIssue[] }

export function importDesigns(incoming: DesignConfig[]): ImportResult {
  const room = DESIGN_LIMITS.designs - state.store.designs.length;
  if (incoming.length > room) return { ok: false, message: 'Not imported', issues: [{ path: 'store.designs', message: `only ${Math.max(room, 0)} more designs fit (limit ${DESIGN_LIMITS.designs})` }] };
  const taken = new Set(state.store.designs.map((d) => d.id));
  const added: DesignConfig[] = [];
  for (const d of incoming) {
    let id = d.id; let n = 2;
    while (taken.has(id)) { const suffix = `-${n++}`; id = `${d.id.slice(0, 40 - suffix.length)}${suffix}`; }
    taken.add(id);
    added.push({ ...d, id });
  }
  endLive();
  set({ proto: null });
  replaceStore({ ...state.store, activeId: added[0].id, designs: [...state.store.designs, ...added] });
  return { ok: true, message: `Imported ${added.length} design${added.length === 1 ? '' : 's'}`, issues: [] };
}

// ------------------------------------------------------------------ data fixtures

export async function setFixture(name: string): Promise<void> {
  const prev = state.fixture;
  set({ fixture: name });
  try {
    const res = await fetch('/__studio/api/fixture', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
    if (!res.ok) throw new Error(`server answered ${res.status}`);
  } catch (e) {
    set({ fixture: prev });
    notify(`Data not switched: ${e instanceof Error ? e.message : 'failed'}`);
  }
}
