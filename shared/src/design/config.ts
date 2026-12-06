// Design configuration: the only thing the design studio edits. Plain JSON, validated on every
// load, save, import and bridge message. Effective design = original baseline + theme + overrides.
import { COMPONENT_BY_ID, PRESS_SCALE_SPEC, PROP_BY_KEY, STATE_PROPS, TRANSITION_DURATION_SPEC, type StateId } from './components';
import { DEFAULT_THEME_ID, THEME_BY_ID } from './themes';
import { BASELINE_TOKENS, TOKEN_BY_KEY, tokenGroupOf } from './tokens';
import { byteLength } from '../protocol';
import { checkValue, EASINGS, type EasingId } from './values';
import { CODE_SIDES, TAB_IDS, VARIANT_GROUP_BY_ID, VARIANT_GROUPS, type CodeSide, type TabId } from './variants';

export const DESIGN_SCHEMA = 1;

export const DESIGN_LIMITS = {
  /** Bytes of a serialized design store (PUT body and import file). */
  storeBytes: 512 * 1024,
  designs: 30,
  nameChars: 60,
  /** Property entries across all components and states of one design. The registry allows about 300
   *  today, so this only guards against future registry growth. */
  overrides: 400,
} as const;

export type StyleMap = Record<string, string>;

export interface ComponentStyle {
  props?: StyleMap;
  hover?: StyleMap;
  pressed?: StyleMap & { scale?: string };
  selected?: StyleMap;
  hidden?: boolean;
  transition?: { duration: string; easing: EasingId };
}

export interface DesignLayout {
  codeSide: CodeSide;
  tabOrder: TabId[];
}

export interface DesignConfig {
  schema: typeof DESIGN_SCHEMA;
  id: string;
  name: string;
  theme: string;
  tokens: StyleMap;
  components: Record<string, ComponentStyle>;
  variants: Record<string, string>;
  layout: DesignLayout;
  updatedAt: number;
}

export interface DesignStore {
  schema: typeof DESIGN_SCHEMA;
  activeId: string;
  designs: DesignConfig[];
}

export interface DesignIssue { path: string; message: string }
export type DesignParse<T> = { ok: true; value: T } | { ok: false; issues: DesignIssue[] };

const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
// Letters, digits, spaces and common punctuation; no control characters, no markup.
const NAME_RE = /^[\p{L}\p{N} ._'()+&,-]{1,60}$/u;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

export const DEFAULT_LAYOUT: Readonly<DesignLayout> = Object.freeze({ codeSide: 'left', tabOrder: [...TAB_IDS] });

export function newDesign(id: string, name: string, theme = DEFAULT_THEME_ID, now = Date.now()): DesignConfig {
  return { schema: DESIGN_SCHEMA, id, name, theme, tokens: {}, components: {}, variants: {}, layout: { codeSide: 'left', tabOrder: [...TAB_IDS] }, updatedAt: now };
}

/** The store used when nothing has been saved yet: one design in the initial (iPadOS) direction. */
export function defaultStore(now = Date.now()): DesignStore {
  return { schema: DESIGN_SCHEMA, activeId: 'my-design', designs: [newDesign('my-design', 'My design', DEFAULT_THEME_ID, now)] };
}

function checkStyleMap(map: unknown, path: string, allowed: readonly string[], issues: DesignIssue[], count: { n: number }): StyleMap {
  const out: StyleMap = {};
  if (map === undefined) return out;
  if (!isObj(map)) { issues.push({ path, message: 'must be an object' }); return out; }
  for (const [k, v] of Object.entries(map)) {
    if (k === 'scale' && path.endsWith('.pressed')) {
      const r = checkValue(v, PRESS_SCALE_SPEC);
      if (!r.ok) issues.push({ path: `${path}.scale`, message: r.message ?? 'invalid' }); else out.scale = v as string;
      count.n++;
      continue;
    }
    const def = PROP_BY_KEY.get(k);
    if (!def || !allowed.includes(k)) { issues.push({ path: `${path}.${k}`, message: 'property not editable here' }); continue; }
    const r = checkValue(v, def.spec, tokenGroupOf);
    if (!r.ok) issues.push({ path: `${path}.${k}`, message: r.message ?? 'invalid' }); else out[k] = v as string;
    count.n++;
  }
  return out;
}

function checkComponentStyle(id: string, raw: unknown, issues: DesignIssue[], count: { n: number }): ComponentStyle | null {
  const path = `components.${id}`;
  const def = COMPONENT_BY_ID.get(id);
  if (!def) { issues.push({ path, message: 'unknown component' }); return null; }
  if (!isObj(raw)) { issues.push({ path, message: 'must be an object' }); return null; }
  const out: ComponentStyle = {};
  for (const k of Object.keys(raw)) {
    if (!['props', 'hover', 'pressed', 'selected', 'hidden', 'transition'].includes(k)) issues.push({ path: `${path}.${k}`, message: 'unknown field' });
  }
  const props = checkStyleMap(raw.props, `${path}.props`, def.props, issues, count);
  if (Object.keys(props).length) out.props = props;
  const states: StateId[] = [...(def.states ?? [])];
  for (const st of ['hover', 'pressed', 'selected'] as const) {
    if (raw[st] === undefined) continue;
    if (!states.includes(st)) { issues.push({ path: `${path}.${st}`, message: 'component has no such state' }); continue; }
    const m = checkStyleMap(raw[st], `${path}.${st}`, STATE_PROPS, issues, count);
    if (Object.keys(m).length) out[st] = m;
  }
  if (raw.hidden !== undefined) {
    if (typeof raw.hidden !== 'boolean') issues.push({ path: `${path}.hidden`, message: 'must be true or false' });
    else if (raw.hidden && !def.hideable) issues.push({ path: `${path}.hidden`, message: 'this component cannot be hidden' });
    else if (raw.hidden) out.hidden = true;
  }
  if (raw.transition !== undefined) {
    const t = raw.transition;
    if (!isObj(t)) issues.push({ path: `${path}.transition`, message: 'must be an object' });
    else {
      const d = checkValue(t.duration, TRANSITION_DURATION_SPEC);
      const e = typeof t.easing === 'string' && own(EASINGS, t.easing);
      if (!d.ok) issues.push({ path: `${path}.transition.duration`, message: d.message ?? 'invalid' });
      if (!e) issues.push({ path: `${path}.transition.easing`, message: 'unknown easing (ease-in is not offered)' });
      if (d.ok && e) { out.transition = { duration: t.duration as string, easing: t.easing as EasingId }; count.n++; }
    }
  }
  return out;
}

export function validateDesign(raw: unknown, path = 'design'): DesignParse<DesignConfig> {
  const issues: DesignIssue[] = [];
  if (!isObj(raw)) return { ok: false, issues: [{ path, message: 'must be an object' }] };
  if (raw.schema !== DESIGN_SCHEMA) issues.push({ path: `${path}.schema`, message: `must be ${DESIGN_SCHEMA}` });
  const id = raw.id; const name = raw.name;
  if (typeof id !== 'string' || !ID_RE.test(id)) issues.push({ path: `${path}.id`, message: 'lowercase letters, digits and dashes, up to 40' });
  if (typeof name !== 'string' || !NAME_RE.test(name)) issues.push({ path: `${path}.name`, message: 'letters, digits, spaces and . _ \' ( ) + & , - ; 1 to 60 characters' });
  const theme = raw.theme;
  if (typeof theme !== 'string' || !THEME_BY_ID.has(theme)) issues.push({ path: `${path}.theme`, message: 'unknown theme' });
  const updatedAt = raw.updatedAt;
  if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt) || updatedAt < 0) issues.push({ path: `${path}.updatedAt`, message: 'must be a timestamp' });
  for (const k of Object.keys(raw)) {
    if (!['schema', 'id', 'name', 'theme', 'tokens', 'components', 'variants', 'layout', 'updatedAt'].includes(k)) issues.push({ path: `${path}.${k}`, message: 'unknown field' });
  }

  const tokens: StyleMap = {};
  if (raw.tokens !== undefined && !isObj(raw.tokens)) issues.push({ path: `${path}.tokens`, message: 'must be an object' });
  else for (const [k, v] of Object.entries((raw.tokens as Record<string, unknown>) ?? {})) {
    const def = TOKEN_BY_KEY.get(k);
    if (!def) { issues.push({ path: `${path}.tokens.${k}`, message: 'unknown token' }); continue; }
    const r = checkValue(v, def.spec, tokenGroupOf);
    if (!r.ok) issues.push({ path: `${path}.tokens.${k}`, message: r.message ?? 'invalid' }); else tokens[k] = v as string;
  }

  const count = { n: 0 };
  const components: Record<string, ComponentStyle> = {};
  if (raw.components !== undefined && !isObj(raw.components)) issues.push({ path: `${path}.components`, message: 'must be an object' });
  else for (const [k, v] of Object.entries((raw.components as Record<string, unknown>) ?? {})) {
    const c = checkComponentStyle(k, v, issues, count);
    if (c && Object.keys(c).length) components[k] = c;
  }
  if (count.n > DESIGN_LIMITS.overrides) issues.push({ path: `${path}.components`, message: `more than ${DESIGN_LIMITS.overrides} overrides` });

  const variants: Record<string, string> = {};
  if (raw.variants !== undefined && !isObj(raw.variants)) issues.push({ path: `${path}.variants`, message: 'must be an object' });
  else for (const [g, v] of Object.entries((raw.variants as Record<string, unknown>) ?? {})) {
    const grp = VARIANT_GROUP_BY_ID.get(g);
    if (!grp) { issues.push({ path: `${path}.variants.${g}`, message: 'unknown variant group' }); continue; }
    if (typeof v !== 'string' || !grp.variants.some((x) => x.id === v)) { issues.push({ path: `${path}.variants.${g}`, message: 'unknown variant' }); continue; }
    variants[g] = v;
  }

  let layout: DesignLayout = { codeSide: 'left', tabOrder: [...TAB_IDS] };
  if (raw.layout !== undefined) {
    const l = raw.layout;
    if (!isObj(l)) issues.push({ path: `${path}.layout`, message: 'must be an object' });
    else {
      const side = l.codeSide ?? 'left';
      const order = l.tabOrder ?? [...TAB_IDS];
      const sideOk = typeof side === 'string' && (CODE_SIDES as readonly string[]).includes(side);
      const orderOk = Array.isArray(order) && order.length === TAB_IDS.length
        && TAB_IDS.every((t) => order.includes(t));
      if (!sideOk) issues.push({ path: `${path}.layout.codeSide`, message: 'left or right' });
      if (!orderOk) issues.push({ path: `${path}.layout.tabOrder`, message: `a permutation of ${TAB_IDS.join(', ')}` });
      for (const k of Object.keys(l)) if (k !== 'codeSide' && k !== 'tabOrder') issues.push({ path: `${path}.layout.${k}`, message: 'unknown field' });
      if (sideOk && orderOk) layout = { codeSide: side as CodeSide, tabOrder: [...order] as TabId[] };
    }
  }

  if (issues.length) return { ok: false, issues };
  return {
    ok: true,
    value: { schema: DESIGN_SCHEMA, id: id as string, name: name as string, theme: theme as string, tokens, components, variants, layout, updatedAt: updatedAt as number },
  };
}

export function validateDesignStore(raw: unknown): DesignParse<DesignStore> {
  if (!isObj(raw)) return { ok: false, issues: [{ path: 'store', message: 'must be an object' }] };
  const issues: DesignIssue[] = [];
  if (raw.schema !== DESIGN_SCHEMA) issues.push({ path: 'store.schema', message: `must be ${DESIGN_SCHEMA}` });
  for (const k of Object.keys(raw)) if (!['schema', 'activeId', 'designs'].includes(k)) issues.push({ path: `store.${k}`, message: 'unknown field' });
  const list = raw.designs;
  const designs: DesignConfig[] = [];
  if (!Array.isArray(list) || list.length < 1 || list.length > DESIGN_LIMITS.designs) {
    issues.push({ path: 'store.designs', message: `1 to ${DESIGN_LIMITS.designs} designs` });
  } else {
    list.forEach((d, i) => {
      const r = validateDesign(d, `store.designs[${i}]`);
      if (r.ok) designs.push(r.value); else issues.push(...r.issues);
    });
    const ids = new Set(designs.map((d) => d.id));
    if (ids.size !== designs.length) issues.push({ path: 'store.designs', message: 'design ids must be unique' });
  }
  if (typeof raw.activeId !== 'string' || !designs.some((d) => d.id === raw.activeId)) issues.push({ path: 'store.activeId', message: 'must name one of the designs' });
  if (issues.length) return { ok: false, issues: issues.slice(0, 50) };
  return { ok: true, value: { schema: DESIGN_SCHEMA, activeId: raw.activeId as string, designs } };
}

/** Parses and validates a serialized store (import file, PUT body), enforcing the byte limit. */
export function parseDesignStore(text: string): DesignParse<DesignStore> {
  if (byteLength(text) > DESIGN_LIMITS.storeBytes) return { ok: false, issues: [{ path: 'store', message: 'file is larger than 512 KB' }] };
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, issues: [{ path: 'store', message: 'not valid JSON' }] }; }
  return validateDesignStore(raw);
}

// ------------------------------------------------------------------ effective design

export interface EffectiveDesign {
  tokens: Record<string, string>;
  components: Record<string, ComponentStyle>;
  variants: Record<string, string>;
  layout: DesignLayout;
}

function mergeStyle(a: ComponentStyle | undefined, b: ComponentStyle | undefined): ComponentStyle {
  if (!a) return b ?? {};
  if (!b) return a;
  const m = (x?: StyleMap, y?: StyleMap) => (x || y ? { ...(x ?? {}), ...(y ?? {}) } : undefined);
  const out: ComponentStyle = {};
  const props = m(a.props, b.props); if (props) out.props = props;
  const hover = m(a.hover, b.hover); if (hover) out.hover = hover;
  const pressed = m(a.pressed, b.pressed); if (pressed) out.pressed = pressed;
  const selected = m(a.selected, b.selected); if (selected) out.selected = selected;
  const hidden = b.hidden ?? a.hidden; if (hidden) out.hidden = true;
  const transition = b.transition ?? a.transition; if (transition) out.transition = transition;
  return out;
}

/** Baseline + theme + the design's own overrides. Variants default to each group's original. */
export function effectiveDesign(d: DesignConfig): EffectiveDesign {
  const theme = THEME_BY_ID.get(d.theme);
  const tokens = { ...BASELINE_TOKENS, ...(theme?.tokens ?? {}), ...d.tokens };
  const components: Record<string, ComponentStyle> = {};
  const ids = new Set([...Object.keys(theme?.components ?? {}), ...Object.keys(d.components)]);
  for (const id of ids) components[id] = mergeStyle(theme?.components?.[id], d.components[id]);
  const variants: Record<string, string> = {};
  for (const g of VARIANT_GROUPS) variants[g.id] = d.variants[g.id] ?? theme?.variants?.[g.id] ?? g.variants[0].id;
  return { tokens, components, variants, layout: { codeSide: d.layout.codeSide, tabOrder: [...d.layout.tabOrder] } };
}

/** Resolves a `token:` reference chain to a concrete value (references are one level deep). */
export function resolveTokenValue(v: string, tokens: Record<string, string>): string {
  const m = /^token:(.+)$/.exec(v);
  return m ? tokens[m[1]] ?? v : v;
}
