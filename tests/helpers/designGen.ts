// Seeded generators of valid design values, built only from the schemas (used by the unit tests and the soak).
import {
  COMPONENTS, EASINGS, FONT_STACKS, STATE_PROPS, THEMES, TOKENS, TAB_IDS, VARIANT_GROUPS, PROP_BY_KEY,
  newDesign, type ComponentStyle, type DesignConfig, type DesignStore, type StyleMap, type ValueSpec,
} from '../../shared/src/design';

export type Rnd = () => number;

/** mulberry32: small, fast, seedable. */
export function seeded(seed: number): Rnd {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(r: Rnd, a: readonly T[]): T => a[Math.floor(r() * a.length)];
const int = (r: Rnd, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
const hex = (r: Rnd, digits: number) => '#' + Array.from({ length: digits }, () => '0123456789abcdefABCDEF'[int(r, 0, 21)]).join('');
const colour = (r: Rnd) => (r() < 0.1 ? 'transparent' : hex(r, pick(r, [3, 4, 6, 8])));
const num = (n: number, d: number) => String(Number(n.toFixed(d)));

function shadowLayer(r: Rnd): string {
  const spread = r() < 0.5 ? ` ${int(r, -100, 100)}px` : '';
  return `${r() < 0.3 ? 'inset ' : ''}${int(r, -100, 100)}px ${int(r, -100, 100)}px ${int(r, 0, 200)}px${spread} ${hex(r, pick(r, [6, 8]))}`;
}

/** A random value that satisfies `spec` (token references excluded; see `sampleProp`). */
export function sampleValue(spec: ValueSpec, r: Rnd, key = ''): string {
  switch (spec.kind) {
    case 'color': return colour(r);
    case 'fill': {
      if (r() < 0.6) return colour(r);
      const n = int(r, 2, 4);
      const stops = Array.from({ length: n }, (_v, i) => `${hex(r, 6)} ${Math.min(100, Math.round((i / (n - 1)) * 100))}%`);
      return `linear-gradient(${int(r, 0, 360)}deg, ${stops.join(', ')})`;
    }
    case 'length': {
      const unit = pick(r, spec.units ?? ['px']);
      const lo = spec.min ?? 0; const hi = spec.max ?? 100;
      return `${num(lo + r() * (hi - lo), unit === 'em' ? 3 : 0)}${unit}`;
    }
    case 'duration': return `${int(r, spec.min ?? 0, spec.max ?? 500)}ms`;
    case 'number': case 'ratio': return num((spec.min ?? 0) + r() * ((spec.max ?? 1) - (spec.min ?? 0)), 2);
    case 'enum': return pick(r, spec.options ?? []);
    case 'font': return pick(r, Object.keys(FONT_STACKS));
    case 'easing': return pick(r, Object.keys(EASINGS));
    case 'shadow': return r() < 0.15 ? 'none' : Array.from({ length: int(r, 1, 3) }, () => shadowLayer(r)).join(', ');
    default: throw new Error(`no sampler for ${spec.kind} (${key})`);
  }
}

/** Like sampleValue, but a prop that allows `token:` references uses one about a third of the time. */
export function sampleProp(key: string, r: Rnd): string {
  const spec = PROP_BY_KEY.get(key)!.spec;
  if (spec.tokenRefs && r() < 0.35) {
    const tokens = TOKENS.filter((t) => spec.tokenRefs!.includes(t.group));
    return `token:${pick(r, tokens).key}`;
  }
  return sampleValue(spec, r, key);
}

const subset = <T>(r: Rnd, a: readonly T[], p: number): T[] => a.filter(() => r() < p);

export function randomComponents(r: Rnd, density = 0.3): Record<string, ComponentStyle> {
  const out: Record<string, ComponentStyle> = {};
  for (const c of COMPONENTS) {
    if (r() > density) continue;
    const s: ComponentStyle = {};
    const props: StyleMap = {};
    for (const k of subset(r, c.props, 0.5)) props[k] = sampleProp(k, r);
    if (Object.keys(props).length) s.props = props;
    for (const st of c.states ?? []) {
      if (r() > 0.5) continue;
      const m: StyleMap = {};
      for (const k of subset(r, STATE_PROPS, 0.5)) m[k] = sampleProp(k, r);
      if (st === 'pressed' && r() < 0.5) m.scale = String(pick(r, ['0.94', '0.97', '0.99', '1']));
      if (Object.keys(m).length) s[st] = m;
    }
    if (c.hideable && r() < 0.3) s.hidden = true;
    if (r() < 0.3) s.transition = { duration: `${int(r, 0, 500)}ms`, easing: pick(r, Object.keys(EASINGS)) as never };
    if (Object.keys(s).length) out[c.id] = s;
  }
  return out;
}

export function randomDesign(id: string, r: Rnd, density = 0.3): DesignConfig {
  const d = newDesign(id, `Design ${int(r, 1, 999)} (${pick(r, ['a', 'b', 'c'])})`, pick(r, THEMES).id, int(r, 1, 2_000_000_000_000));
  for (const t of TOKENS) if (r() < 0.25) d.tokens[t.key] = sampleValue(t.spec, r, t.key);
  d.components = randomComponents(r, density);
  for (const g of VARIANT_GROUPS) if (r() < 0.5) d.variants[g.id] = pick(r, g.variants).id;
  d.layout = { codeSide: r() < 0.5 ? 'left' : 'right', tabOrder: [...TAB_IDS].sort(() => r() - 0.5) };
  return d;
}

export function randomStore(r: Rnd, count = int(r, 1, 6)): DesignStore {
  const designs = Array.from({ length: count }, (_v, i) => randomDesign(`d-${i + 1}`, r));
  return { schema: 1, activeId: pick(r, designs).id, designs };
}
