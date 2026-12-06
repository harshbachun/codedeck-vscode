// Design configuration layer (shared/src/design): value grammar, injection resistance, store limits,
// generated CSS, theme contrast and the postMessage bridge. Imported from the design folder directly.
import { describe, expect, it } from 'vitest';
import {
  BASELINE_TOKENS, BRIDGE_CHANNEL, BRIDGE_MAX_RECTS, COMPONENTS, COMPONENT_BY_ID, DEFAULT_THEME_ID, DESIGN_LIMITS, DESIGN_SCHEMA,
  EASINGS, FONT_STACKS, MAX_SHADOW_LAYERS, PREVIEW_TOKENS, PROPS, PROP_BY_KEY, STATE_PROPS, THEMES, THEME_BY_ID, TOKENS, TOKEN_BY_KEY,
  TAB_IDS, VARIANT_GROUPS, checkValue, compositeOver, contrastRatio, defaultStore, designAttributes, designToCss, effectiveDesign,
  formatGradient, formatShadow, newDesign, parseDesignStore, parseFrameToStudio, parseGradient, parseShadow, parseStudioToFrame,
  resolveTokenValue, tokenGroupOf, tokenRef, validateDesign, validateDesignStore,
  type ComponentStyle, type DesignConfig, type DesignStore, type ValueSpec,
} from '../../shared/src/design';
import { randomDesign, randomStore, sampleProp, sampleValue, seeded } from '../helpers/designGen';

const ok = (v: unknown, spec: ValueSpec, refs = true) => checkValue(v, spec, refs ? tokenGroupOf : undefined).ok;
const base = (over: Partial<DesignConfig> = {}): DesignConfig => ({ ...newDesign('d1', 'Design one', 'original', 1000), ...over });
const store = (designs: DesignConfig[] = [base()], activeId = designs[0]?.id): DesignStore => ({ schema: DESIGN_SCHEMA, activeId: activeId as string, designs });
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

// ---------------------------------------------------------------- value grammar
describe('value grammar: colours', () => {
  const spec: ValueSpec = { kind: 'color' };
  it.each(['#fff', '#FFFF', '#a1b2c3', '#a1b2c3d4', 'transparent'])('accepts %s', (v) => expect(ok(v, spec)).toBe(true));
  it.each(['#ff', '#fffff', '#fffffff', '#ggg', 'red', 'rgb(0,0,0)', 'rgba(0,0,0,.5)', 'hsl(0 0% 0%)', '#fff ', ' #fff', '#fff\n', '#fff ', 'fff', '', 'currentColor', 'inherit', 'var(--x)', '#ｆｆｆ', 'TRANSPARENT'])(
    'rejects %j', (v) => expect(ok(v, spec)).toBe(false));
  it('rejects non-strings', () => { for (const v of [1, null, undefined, {}, [], true, ['#fff']]) expect(ok(v, spec)).toBe(false); });
  it('rejects anything over 240 characters', () => expect(ok('#' + 'a'.repeat(240), spec)).toBe(false));
});

describe('value grammar: lengths, numbers, durations', () => {
  const px: ValueSpec = { kind: 'length', units: ['px'], min: 0, max: 40 };
  it.each(['0px', '40px', '12px', '12.5px', '0.0001px'])('length accepts %s', (v) => expect(ok(v, px)).toBe(true));
  it.each(['41px', '-1px', '12em', '12', '12 px', '1e3px', '12.12345px', '.5px', '+5px', '12PX', '12px;', '12px\n', '5vh', '10ms', '--1px', '12pxpx', '99999px'])(
    'length rejects %j', (v) => expect(ok(v, px)).toBe(false));
  it('negative lengths work only where the minimum allows', () => {
    const em: ValueSpec = { kind: 'length', units: ['em'], min: -0.03, max: 0.08 };
    expect(ok('-0.03em', em)).toBe(true);
    expect(ok('-0.031em', em)).toBe(false);
    expect(ok('0.081em', em)).toBe(false);
    expect(ok('0.08px', em)).toBe(false);
  });
  it('a length spec never accepts the ms unit', () => expect(ok('100ms', { kind: 'length', min: 0, max: 500 })).toBe(false));
  const dur: ValueSpec = { kind: 'duration', min: 0, max: 500 };
  it.each(['0ms', '160ms', '500ms'])('duration accepts %s', (v) => expect(ok(v, dur)).toBe(true));
  it.each(['501ms', '-1ms', '0.2s', '160', '160px', '160 ms', 'infinite'])('duration rejects %j', (v) => expect(ok(v, dur)).toBe(false));
  const n: ValueSpec = { kind: 'number', min: 0.94, max: 1 };
  it.each(['0.94', '1', '0.97', '1.0'])('number accepts %s', (v) => expect(ok(v, n)).toBe(true));
  it.each(['0.93', '1.01', 'NaN', 'Infinity', '1e0', '0x1', '.97', '0,97', '1 ', '12345', '-1'])('number rejects %j', (v) => expect(ok(v, n)).toBe(false));
});

describe('value grammar: enum, font, easing', () => {
  it('enum accepts only listed options', () => {
    const e: ValueSpec = { kind: 'enum', options: ['row', 'column'] };
    expect(ok('row', e)).toBe(true);
    for (const v of ['Row', 'row ', 'rows', 'row;', 'constructor']) expect(ok(v, e)).toBe(false);
  });
  it('font and easing ids are exact own keys (no prototype names)', () => {
    for (const k of Object.keys(FONT_STACKS)) expect(ok(k, { kind: 'font' })).toBe(true);
    for (const k of ['Arial', 'serif', 'constructor', '__proto__', 'toString', 'hasOwnProperty', 'System', '']) expect(ok(k, { kind: 'font' })).toBe(false);
    for (const k of Object.keys(EASINGS)) expect(ok(k, { kind: 'easing' })).toBe(true);
    for (const k of ['ease-in', 'cubic-bezier(0,0,0,0)', 'constructor', '__proto__', 'step-end']) expect(ok(k, { kind: 'easing' })).toBe(false);
  });
  it('never offers ease-in', () => expect(Object.keys(EASINGS)).not.toContain('ease-in'));
});

describe('value grammar: shadows', () => {
  const spec: ValueSpec = { kind: 'shadow' };
  it.each([
    'none', '0px 1px 2px #0000004d', '0px 1px 2px 3px #000', '-4px -4px 0px #fff', 'inset 0px 1px 0px 0px #ffffff1f',
    '0px 1px 2px 0px #000, inset 0px 1px 0px 0px #fff, 1px 1px 1px 1px #abcd', '100px 100px 200px 100px #000000', '0.5px 0.25px 1.75px #0008',
  ])('accepts %s', (v) => expect(ok(v, spec)).toBe(true));
  it.each([
    '', '0px 1px #000', '0px 1px 2px', '0px 1px 2px red', '0px 1px 2px rgb(0,0,0)', '0px 1px -2px #000', '101px 0px 0px #000', '0px 101px 0px #000',
    '0px 0px 201px #000', '0px 0px 0px 101px #000', '0px 0px 0px -101px #000', 'inset0px 1px 2px #000', 'outset 0px 1px 2px #000', '0px 1px 2px #00',
    '0px 1px 2px #0000000000', '0 1 2 #000', '0px  1px 2px #000', '0px 1px 2px #000,0px 1px 2px #000', '0px 1px 2px #000; color: red',
    '0px 1px 2px #000}', 'url(x) 0px 1px 2px #000', '0px 1px 2px #000\n', '1.234px 0px 0px #000', 'NONE', 'None',
  ])('rejects %j', (v) => expect(ok(v, spec)).toBe(false));
  it('allows up to three layers and rejects a fourth', () => {
    const layer = '0px 1px 2px #000';
    expect(MAX_SHADOW_LAYERS).toBe(3);
    for (let n = 1; n <= 3; n++) expect(ok(Array(n).fill(layer).join(', '), spec)).toBe(true);
    expect(ok(Array(4).fill(layer).join(', '), spec)).toBe(false);
  });
  it('parse/format round-trips and reports inset and spread', () => {
    const layers = parseShadow('inset 1px 2px 3px 4px #0a0b0c, 0px 0px 5px #fff')!;
    expect(layers).toHaveLength(2);
    expect(layers[0]).toEqual({ inset: true, x: 1, y: 2, blur: 3, spread: 4, color: '#0a0b0c' });
    expect(layers[1].inset).toBe(false);
    expect(layers[1].spread).toBe(0);
    expect(parseShadow(formatShadow(layers))).toEqual(layers);
    expect(formatShadow([])).toBe('none');
    expect(parseShadow('none')).toEqual([]);
  });
});

describe('value grammar: gradients (fill)', () => {
  const spec: ValueSpec = { kind: 'fill' };
  const g = (stops: string, angle = '160') => `linear-gradient(${angle}deg, ${stops})`;
  it.each([g('#000 0%, #fff 100%'), g('#000 0%, #888 50%, #fff 100%', '0'), g('#000 0%, #111 30%, #222 60%, #333 100%', '360'), '#fff', 'transparent'])(
    'accepts %s', (v) => expect(ok(v, spec)).toBe(true));
  it.each([
    g('#000 0%'), g('#000 0%, #111 25%, #222 50%, #333 75%, #444 100%'), g('#000 0%, #fff 100%', '361'), g('#000 0%, #fff 101%'),
    g('#000 0%, red 100%'), g('#000, #fff'), g('#000 0 %, #fff 100%'), 'radial-gradient(#000 0%, #fff 100%)', 'linear-gradient(to right, #000 0%, #fff 100%)',
    'linear-gradient(160deg, url(x) 0%, #fff 100%)', g('#000 0%, #fff 100%') + ';', g('#000 0%,#fff 100%'), 'repeating-linear-gradient(160deg, #000 0%, #fff 100%)',
    g('#000 0%, #fff 100%', '-10'), g('#000 0%, #fff 100%', '1000'),
  ])('rejects %j', (v) => expect(ok(v, spec)).toBe(false));
  it('parses and formats', () => {
    const p = parseGradient(g('#102030 0%, #ffffff 100%', '90'))!;
    expect(p.angle).toBe(90);
    expect(p.stops).toEqual([{ color: '#102030', at: 0 }, { color: '#ffffff', at: 100 }]);
    expect(parseGradient(formatGradient(p))).toEqual(p);
  });
  it('a gradient is not a plain colour', () => expect(ok(g('#000 0%, #fff 100%'), { kind: 'color' })).toBe(false));
});

describe('value grammar: token references by group', () => {
  const colorRef: ValueSpec = { kind: 'color', tokenRefs: ['color'] };
  const radiusRef: ValueSpec = { kind: 'length', units: ['px'], min: 0, max: 40, tokenRefs: ['radius'] };
  const spaceRef: ValueSpec = { kind: 'length', units: ['px'], min: 0, max: 40, tokenRefs: ['spacing'] };
  const shadowRef: ValueSpec = { kind: 'shadow', tokenRefs: ['shadow'] };
  it('accepts a token of the allowed group', () => {
    expect(ok('token:color.accent', colorRef)).toBe(true);
    expect(ok('token:radius.md', radiusRef)).toBe(true);
    expect(ok('token:space.2', spaceRef)).toBe(true);
    expect(ok('token:shadow.md', shadowRef)).toBe(true);
  });
  it('rejects a token of another group', () => {
    expect(ok('token:radius.md', colorRef)).toBe(false);
    expect(ok('token:color.accent', radiusRef)).toBe(false);
    expect(ok('token:space.2', radiusRef)).toBe(false);
    expect(ok('token:radius.md', spaceRef)).toBe(false);
    expect(ok('token:elevation.card', shadowRef)).toBe(false);
  });
  it('rejects unknown, malformed or injected references', () => {
    for (const v of ['token:color.nope', 'token:', 'token:color', 'token:Color.accent', 'token:color.accent;', 'token:color.accent}', 'token:color.accent ', 'token: color.accent',
      'token:color.accent\n', 'token:color.accent, red', 'token:__proto__', 'token:constructor.x', 'TOKEN:color.accent', 'var(--accent)']) expect(ok(v, colorRef)).toBe(false);
  });
  it('rejects references where the spec offers none, or without a resolver', () => {
    expect(ok('token:color.accent', { kind: 'color' })).toBe(false);
    expect(ok('token:color.accent', colorRef, false)).toBe(false);
    expect(ok('token:color.accent', { kind: 'number', min: 0, max: 1 })).toBe(false);
  });
  it('tokenRef parses only the exact shape', () => {
    expect(tokenRef('token:color.accent')).toBe('color.accent');
    expect(tokenRef('token:color.surface-2')).toBe('color.surface-2');
    expect(tokenRef('xtoken:color.accent')).toBeNull();
    expect(tokenRef('token:color.accent\n')).toBeNull();
  });
  it('token specs themselves never accept references (one level only)', () => {
    for (const t of TOKENS) expect(t.spec.tokenRefs).toBeUndefined();
  });
  it('every component property allowing references names only real groups, and resolution is one level', () => {
    const groups = new Set(TOKENS.map((t) => t.group));
    for (const p of PROPS) for (const g of p.spec.tokenRefs ?? []) expect(groups.has(g as never)).toBe(true);
    expect(resolveTokenValue('token:color.accent', { 'color.accent': '#123456' })).toBe('#123456');
    expect(resolveTokenValue('#fff', {})).toBe('#fff');
    expect(resolveTokenValue('token:color.nope', {})).toBe('token:color.nope');
  });
});

describe('registry sanity', () => {
  it('baseline tokens satisfy their own specs', () => {
    for (const t of TOKENS) expect(checkValue(t.baseline, t.spec, tokenGroupOf), `${t.key}=${t.baseline}`).toEqual({ ok: true });
  });
  it('token keys and css variables are unique', () => {
    expect(new Set(TOKENS.map((t) => t.key)).size).toBe(TOKENS.length);
    expect(new Set(TOKENS.map((t) => t.cssVar)).size).toBe(TOKENS.length);
    for (const t of TOKENS) expect(t.cssVar).toMatch(/^--[a-z0-9-]+$/);
  });
  it('touch-target token never goes below 44px', () => {
    const t = TOKEN_BY_KEY.get('size.target')!;
    expect(ok('44px', t.spec)).toBe(true);
    expect(ok('43px', t.spec)).toBe(false);
  });
  it('component ids and selectors are unique, props exist, parents exist', () => {
    expect(new Set(COMPONENTS.map((c) => c.id)).size).toBe(COMPONENTS.length);
    expect(new Set(COMPONENTS.map((c) => c.selector)).size).toBe(COMPONENTS.length);
    for (const c of COMPONENTS) {
      for (const p of c.props) expect(PROP_BY_KEY.has(p), `${c.id}.${p}`).toBe(true);
      if (c.parent) expect(COMPONENT_BY_ID.has(c.parent), `${c.id} parent`).toBe(true);
      if (c.states?.includes('selected')) expect(c.selectedSelector, `${c.id} selectedSelector`).toBeTruthy();
      expect(c.selector).not.toMatch(/[{};<>]|url\(|expression/);
      for (const r of c.resize ?? []) expect((PREVIEW_TOKENS as readonly string[]).includes(r.token)).toBe(true);
    }
  });
  it('only brand, crumbs and evidence can be hidden (Run, Insert, pairing never)', () => {
    expect(COMPONENTS.filter((c) => c.hideable).map((c) => c.id).sort()).toEqual(['brand', 'crumbs', 'evidence']);
  });
  it('every state property is a real property', () => { for (const k of STATE_PROPS) expect(PROP_BY_KEY.has(k)).toBe(true); });
  it('themes have unique ids, a default exists and the original theme changes nothing', () => {
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length);
    expect(THEME_BY_ID.has(DEFAULT_THEME_ID)).toBe(true);
    expect(designToCss(newDesign('o', 'Original', 'original', 1))).toBe('');
  });
  it('every theme token, component and variant passes validation', () => {
    for (const t of THEMES) {
      const d = base({ theme: t.id, tokens: { ...t.tokens }, components: clone(t.components ?? {}), variants: { ...(t.variants ?? {}) } });
      const r = validateDesign(d);
      expect(r.ok, `${t.id}: ${JSON.stringify(r.ok ? [] : r.issues)}`).toBe(true);
    }
  });
});

// ---------------------------------------------------------------- injection
const PAYLOADS = [
  'red;}', '#fff;}body{display:none}', '#fff; background: url(http://evil.test/x)', '</style><script>alert(1)</script>', 'url(http://evil.test/x)',
  'expression(alert(1))', '#fff\n}', '#fff\r\n', '#fff ', '#fff ', '‮#fff', '\u0000', '＃ｆｆｆ', '#ffｆ', '#fff/**/', '#fff/*',
  '"', "'", '\\', '\\3b', '@import url(x)', '{}', 'token:color.bg;x', 'var(--x)', '0px 0px 0px #000;}', '0px; color: red', '1px}', '12px\n',
  ' ', '﻿#fff', '​#fff', '<', '</', '<!--', '--></style>', '#fff !important', 'inherit', 'calc(1px + 1px)',
];

/** A design identical to `d` except that `mutate` has put `bad` into one field. */
function withBad(mutate: (d: DesignConfig, bad: string) => void, bad: string): DesignConfig {
  const d = base();
  mutate(d, bad);
  return d;
}

describe('CSS injection: every string field rejects hostile values and the CSS skips them', () => {
  // [description, mutate, a valid design without the field used to prove the CSS is unchanged]
  type Field = { name: string; mutate: (d: DesignConfig, bad: string) => void };
  const fields: Field[] = [];
  for (const t of TOKENS) fields.push({ name: `token ${t.key}`, mutate: (d, bad) => { d.tokens[t.key] = bad; } });
  for (const c of COMPONENTS) {
    for (const p of c.props) fields.push({ name: `${c.id}.props.${p}`, mutate: (d, bad) => { d.components[c.id] = { props: { [p]: bad } }; } });
    for (const st of c.states ?? []) {
      for (const p of STATE_PROPS) fields.push({ name: `${c.id}.${st}.${p}`, mutate: (d, bad) => { d.components[c.id] = { [st]: { [p]: bad } } as ComponentStyle; } });
    }
    if (c.states?.includes('pressed')) fields.push({ name: `${c.id}.pressed.scale`, mutate: (d, bad) => { d.components[c.id] = { pressed: { scale: bad } }; } });
    fields.push({ name: `${c.id}.transition.duration`, mutate: (d, bad) => { d.components[c.id] = { transition: { duration: bad, easing: 'ease' } }; } });
    fields.push({ name: `${c.id}.transition.easing`, mutate: (d, bad) => { d.components[c.id] = { transition: { duration: '100ms', easing: bad as never } }; } });
  }
  fields.push({ name: 'name', mutate: (d, bad) => { d.name = bad; } });
  fields.push({ name: 'id', mutate: (d, bad) => { d.id = bad; } });
  fields.push({ name: 'theme', mutate: (d, bad) => { d.theme = bad; } });
  for (const g of VARIANT_GROUPS) fields.push({ name: `variants.${g.id}`, mutate: (d, bad) => { d.variants[g.id] = bad; } });
  fields.push({ name: 'layout.codeSide', mutate: (d, bad) => { d.layout.codeSide = bad as never; } });
  fields.push({ name: 'layout.tabOrder[0]', mutate: (d, bad) => { d.layout.tabOrder[0] = bad as never; } });

  it('covers every token, property, state and variant group', () => expect(fields.length).toBeGreaterThan(300));

  it('validateDesign refuses every payload in every field', () => {
    const failures: string[] = [];
    // A name or id is data, never CSS: these payloads use only characters the name/id grammar allows (they are checked not to reach CSS below).
    const harmlessText = new Set(['expression(alert(1))', "'", 'var(--x)', 'inherit', 'calc(1px + 1px)']);
    for (const f of fields) for (const bad of PAYLOADS) {
      if ((f.name === 'name' || f.name === 'id') && harmlessText.has(bad)) continue;
      if (validateDesign(withBad(f.mutate, bad)).ok) failures.push(`${f.name} accepted ${JSON.stringify(bad)}`);
    }
    expect(failures).toEqual([]);
  });

  it('designToCss skips a bypassed payload: output equals the design without it, and has no hostile text', () => {
    const failures: string[] = [];
    // Themes with overrides give the output something to compare against.
    for (const theme of ['original', 'ipados', 'liquid-glass']) {
      const clean = designToCss({ ...base(), theme });
      for (const f of fields) for (const bad of PAYLOADS) {
        const d = { ...withBad(f.mutate, bad), theme };
        // fields that name the design itself do not reach CSS at all
        if (f.name === 'name' || f.name === 'id') { if (designToCss(d) !== clean) failures.push(`${f.name} changed css`); continue; }
        if (f.name === 'theme') continue; // an unknown theme falls back to no theme, covered below
        if (f.name.startsWith('variants.') || f.name.startsWith('layout.')) { if (designToCss(d) !== clean) failures.push(`${f.name} changed css`); continue; }
        const css = designToCss(d);
        // On the original theme nothing else is in the stylesheet, so a skipped field leaves it exactly empty/unchanged.
        if (theme === 'original' && css !== clean) failures.push(`${theme}/${f.name} with ${JSON.stringify(bad)} changed the stylesheet`);
        if (/url\(|expression|<\/?style|<script|@import|\\3b|;\s*}\s*body|evil/i.test(css)) failures.push(`${theme}/${f.name}: hostile text in css`);
        if (css.length) for (const r of parseCss(css)) for (const sel of r.selector.split(',')) if (!sel.trim().startsWith('html[data-ds]')) failures.push(`${f.name}: unscoped ${sel}`);
      }
    }
    expect(failures.slice(0, 10)).toEqual([]);
  });

  it('an unknown theme produces no theme styles', () => expect(designToCss({ ...base(), theme: 'nope;}' })).toBe(''));

  it('hostile unknown keys (tokens, components, props) never reach the stylesheet', () => {
    const d = base({
      tokens: { 'color.bg}body{x:y': '#000', '__proto__': '#000', 'constructor': '#fff', 'color.bg;': '#000' } as never,
      components: { 'btn}{': { props: { background: '#000' } }, constructor: { props: { color: '#000' } }, '__proto__': { props: { color: '#111' } } } as never,
    });
    d.components.btn = { props: { 'background}x{': '#000', constructor: '#000', radius: '4px;}' } as never };
    expect(designToCss(d)).toBe('');
  });

  it('non-hideable components cannot be hidden even if validation is bypassed', () => {
    const d = base({ components: { 'btn-primary': { hidden: true }, drawer: { hidden: true }, 'pair-card': { hidden: true } } });
    expect(designToCss(d)).toBe('');
    expect(designToCss(base({ components: { brand: { hidden: true } } }))).toContain('display: none !important');
  });

  it('prototype-polluting JSON is rejected and Object.prototype stays clean', () => {
    const text = '{"schema":1,"activeId":"d1","designs":[{"schema":1,"id":"d1","name":"x","theme":"original","updatedAt":1,"tokens":{"__proto__":{"polluted":"#000"}},'
      + '"components":{"__proto__":{"props":{"color":"#000"}}},"variants":{"__proto__":"x"},"layout":{"__proto__":{"codeSide":"right"}}}],"__proto__":{"x":1}}';
    const r = parseDesignStore(text);
    expect(r.ok).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).codeSide).toBeUndefined();
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });

  it('name accepts letters and digits of any script but no markup, emoji or controls', () => {
    for (const n of ['My design', 'Ünïcode ñame', '名前 1', 'a.b_c-d (e) + f & g, h', "it's fine", 'x'.repeat(60)]) expect(validateDesign(base({ name: n })).ok, n).toBe(true);
    for (const n of ['', 'x'.repeat(61), 'a;b', 'a{b}', '<b>', 'a"b', 'a/b', 'a\\b', 'a\nb', 'a\tb', 'a:b', 'a#b', 'a!b', 'emoji \u{1F600}', 'a‮b', 'a​b', 123 as never, null as never]) {
      expect(validateDesign(base({ name: n as string })).ok, JSON.stringify(n)).toBe(false);
    }
  });
});

// ---------------------------------------------------------------- store limits
describe('validateDesign', () => {
  it('accepts a minimal design and returns a normalised copy', () => {
    const raw = { schema: 1, id: 'a', name: 'A', theme: 'original', updatedAt: 5 };
    const r = validateDesign(raw);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.layout).toEqual({ codeSide: 'left', tabOrder: [...TAB_IDS] });
      expect(r.value.tokens).toEqual({});
    }
  });
  it('rejects wrong shapes and unknown fields with a path', () => {
    for (const raw of [null, 1, 'x', [], undefined]) expect(validateDesign(raw).ok).toBe(false);
    const cases: Array<[string, (d: Record<string, unknown>) => void, string]> = [
      ['schema', (d) => { d.schema = 2; }, 'design.schema'],
      ['extra field', (d) => { d.extra = 1; }, 'design.extra'],
      ['id upper', (d) => { d.id = 'Bad'; }, 'design.id'],
      ['id empty', (d) => { d.id = ''; }, 'design.id'],
      ['id long', (d) => { d.id = 'a'.repeat(41); }, 'design.id'],
      ['id dash first', (d) => { d.id = '-a'; }, 'design.id'],
      ['id underscore', (d) => { d.id = 'a_b'; }, 'design.id'],
      ['theme', (d) => { d.theme = 'nope'; }, 'design.theme'],
      ['updatedAt neg', (d) => { d.updatedAt = -1; }, 'design.updatedAt'],
      ['updatedAt string', (d) => { d.updatedAt = '5'; }, 'design.updatedAt'],
      ['updatedAt NaN', (d) => { d.updatedAt = NaN; }, 'design.updatedAt'],
      ['updatedAt Infinity', (d) => { d.updatedAt = Infinity; }, 'design.updatedAt'],
      ['tokens array', (d) => { d.tokens = []; }, 'design.tokens'],
      ['tokens unknown', (d) => { d.tokens = { 'color.nope': '#fff' }; }, 'design.tokens.color.nope'],
      ['components array', (d) => { d.components = []; }, 'design.components'],
      ['unknown component', (d) => { d.components = { nope: {} }; }, 'components.nope'],
      ['component not object', (d) => { d.components = { btn: 'x' }; }, 'components.btn'],
      ['component unknown field', (d) => { d.components = { btn: { zzz: 1 } }; }, 'components.btn.zzz'],
      ['unknown prop', (d) => { d.components = { btn: { props: { zzz: '1px' } } }; }, 'components.btn.props.zzz'],
      ['prop not allowed for component', (d) => { d.components = { 'code-pane': { props: { background: '#fff' } } }; }, 'components.code-pane.props.background'],
      ['variants array', (d) => { d.variants = []; }, 'design.variants'],
      ['unknown variant group', (d) => { d.variants = { zzz: 'a' }; }, 'design.variants.zzz'],
      ['unknown variant', (d) => { d.variants = { nav: 'zzz' }; }, 'design.variants.nav'],
      ['variant not string', (d) => { d.variants = { nav: 3 }; }, 'design.variants.nav'],
      ['layout array', (d) => { d.layout = []; }, 'design.layout'],
      ['codeSide', (d) => { d.layout = { codeSide: 'top' }; }, 'design.layout.codeSide'],
      ['tabOrder short', (d) => { d.layout = { tabOrder: ['run'] }; }, 'design.layout.tabOrder'],
      ['tabOrder duplicate', (d) => { d.layout = { tabOrder: ['run', 'run', 'edit', 'structures'] }; }, 'design.layout.tabOrder'],
      ['tabOrder unknown', (d) => { d.layout = { tabOrder: ['run', 'edit', 'structures', 'zzz'] }; }, 'design.layout.tabOrder'],
      ['layout extra', (d) => { d.layout = { x: 1 }; }, 'design.layout.x'],
    ];
    for (const [label, mut, path] of cases) {
      const raw = { schema: 1, id: 'a', name: 'A', theme: 'original', updatedAt: 5 } as Record<string, unknown>;
      mut(raw);
      const r = validateDesign(raw);
      expect(r.ok, label).toBe(false);
      if (!r.ok) expect(r.issues.some((i) => i.path.endsWith(path) || i.path === path), `${label}: ${JSON.stringify(r.issues)}`).toBe(true);
    }
  });
  it('an invalid design returns issues and no value', () => {
    const r = validateDesign({ schema: 1, id: 'a', name: 'A', theme: 'original', updatedAt: 5, tokens: { 'color.bg': 'red' } });
    expect(r.ok).toBe(false);
    expect('value' in r).toBe(false);
  });
  it('accepts a valid tabOrder permutation and codeSide right', () => {
    const r = validateDesign(base({ layout: { codeSide: 'right', tabOrder: ['run', 'edit', 'statements', 'structures'] } }));
    expect(r.ok).toBe(true);
  });
});

describe('components: states, scale, hidden, transition', () => {
  const v = (components: Record<string, unknown>) => validateDesign({ ...base(), components });
  it('states are accepted only where the component declares them', () => {
    const states = ['hover', 'pressed', 'selected'] as const;
    for (const c of COMPONENTS) for (const st of states) {
      const allowed = (c.states ?? []).includes(st);
      const r = v({ [c.id]: { [st]: { color: '#abcdef' } } });
      expect(r.ok, `${c.id}.${st} should be ${allowed ? 'accepted' : 'rejected'}`).toBe(allowed);
    }
  });
  it('state maps accept only STATE_PROPS', () => {
    const tab = 'tab';
    for (const p of PROPS) {
      if ((STATE_PROPS as readonly string[]).includes(p.key)) continue;
      expect(v({ [tab]: { hover: { [p.key]: sampleValue(p.spec, seeded(1)) } } }).ok, p.key).toBe(false);
    }
    for (const p of STATE_PROPS) expect(v({ [tab]: { hover: { [p]: sampleProp(p, seeded(2)) } } }).ok, p).toBe(true);
  });
  it('scale is only valid under pressed and within 0.94 to 1', () => {
    expect(v({ btn: { pressed: { scale: '0.97' } } }).ok).toBe(true);
    expect(v({ btn: { pressed: { scale: '0.94' } } }).ok).toBe(true);
    expect(v({ btn: { pressed: { scale: '1' } } }).ok).toBe(true);
    for (const s of ['0.93', '1.01', '0', 'x', '0.97;']) expect(v({ btn: { pressed: { scale: s } } }).ok, s).toBe(false);
    expect(v({ btn: { hover: { scale: '0.97' } } }).ok).toBe(false);
    expect(v({ btn: { props: { scale: '0.97' } } }).ok).toBe(false);
  });
  it('hidden: true only for hideable components; booleans only', () => {
    for (const c of COMPONENTS) {
      expect(v({ [c.id]: { hidden: true } }).ok, c.id).toBe(!!c.hideable);
      expect(v({ [c.id]: { hidden: false } }).ok, `${c.id} false`).toBe(true);
    }
    for (const bad of ['true', 1, null, 'yes']) expect(v({ brand: { hidden: bad } }).ok, String(bad)).toBe(false);
  });
  it('transition needs a duration 0..500ms and an offered easing', () => {
    expect(v({ btn: { transition: { duration: '160ms', easing: 'ease-out' } } }).ok).toBe(true);
    expect(v({ btn: { transition: { duration: '0ms', easing: 'linear' } } }).ok).toBe(true);
    expect(v({ btn: { transition: { duration: '500ms', easing: 'drawer' } } }).ok).toBe(true);
    for (const t of [{ duration: '501ms', easing: 'ease' }, { duration: '160ms', easing: 'ease-in' }, { duration: '0.2s', easing: 'ease' }, { duration: '160ms' }, { easing: 'ease' }, 'x', [], null]) {
      expect(v({ btn: { transition: t } }).ok, JSON.stringify(t)).toBe(false);
    }
  });
  it('a design cannot hold more than one override per property but the largest possible design is within the override limit', () => {
    // Every property of every component, every state property and one transition each: the registry's ceiling.
    let ceiling = 0;
    for (const c of COMPONENTS) ceiling += c.props.length + (c.states ?? []).length * STATE_PROPS.length + ((c.states ?? []).includes('pressed') ? 1 : 0) + 1;
    // Note for the owner: this ceiling is below DESIGN_LIMITS.overrides, so the 400-override check cannot trigger.
    expect(ceiling).toBeLessThanOrEqual(DESIGN_LIMITS.overrides);
  });
});

describe('validateDesignStore / parseDesignStore', () => {
  const designsOf = (n: number) => Array.from({ length: n }, (_v, i) => base({ id: `d-${i}`, name: `Design ${i}` }));
  it('defaultStore is valid and uses the first design as active', () => {
    const s = defaultStore(5);
    expect(validateDesignStore(s).ok).toBe(true);
    expect(s.activeId).toBe(s.designs[0].id);
  });
  it('accepts 1 and 30 designs, rejects 0 and 31', () => {
    for (const n of [1, 2, 30]) expect(validateDesignStore(store(designsOf(n))).ok, String(n)).toBe(true);
    for (const n of [0, 31, 100]) {
      const r = validateDesignStore({ schema: 1, activeId: 'd-0', designs: designsOf(n) });
      expect(r.ok, String(n)).toBe(false);
    }
    expect(DESIGN_LIMITS.designs).toBe(30);
  });
  it('designs must be an array', () => {
    for (const bad of [null, {}, 'x', 5]) expect(validateDesignStore({ schema: 1, activeId: 'd1', designs: bad }).ok).toBe(false);
  });
  it('ids must be unique', () => {
    const r = validateDesignStore(store([base(), base({ name: 'Other' })], 'd1'));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.map((i) => i.message).join()).toContain('unique');
  });
  it('activeId must name a design', () => {
    for (const a of ['zzz', '', 5, null, undefined]) expect(validateDesignStore({ schema: 1, activeId: a, designs: [base()] }).ok, String(a)).toBe(false);
  });
  it('unknown store fields and wrong schema are rejected', () => {
    expect(validateDesignStore({ ...store(), extra: 1 }).ok).toBe(false);
    expect(validateDesignStore({ ...store(), schema: 2 }).ok).toBe(false);
    expect(validateDesignStore({ ...store(), schema: undefined }).ok).toBe(false);
    for (const bad of [null, [], 'x', 5]) expect(validateDesignStore(bad).ok).toBe(false);
  });
  it('one bad design makes the whole store invalid, with the index in the path', () => {
    const ds = designsOf(3);
    (ds[1].tokens as Record<string, string>)['color.bg'] = 'red';
    const r = validateDesignStore(store(ds, 'd-0'));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0].path).toContain('store.designs[1]');
  });
  it('caps issues at 50', () => {
    const ds = designsOf(30).map((d) => ({ ...d, schema: 9, theme: 'x', id: 'BAD', name: '' }));
    const r = validateDesignStore({ schema: 1, activeId: 'x', designs: ds });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.length).toBeLessThanOrEqual(50);
  });
  it('size limit: exactly 512 KB passes, one more fails', () => {
    const json = JSON.stringify(store());
    const pad = DESIGN_LIMITS.storeBytes - json.length;
    expect(DESIGN_LIMITS.storeBytes).toBe(512 * 1024);
    expect(parseDesignStore(json + ' '.repeat(pad)).ok).toBe(true);
    const r = parseDesignStore(json + ' '.repeat(pad + 1));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0].message).toMatch(/512 KB/);
  });
  it('not JSON, JSON null, arrays and empty text are rejected without throwing', () => {
    for (const t of ['', '{', 'null', '[]', '1', '"x"', 'undefined', '{"schema":1', '\u0000', '{"a":1}{"b":2}']) expect(parseDesignStore(t).ok, JSON.stringify(t)).toBe(false);
  });
  it('JSON round trip of random valid stores is lossless', () => {
    const r = seeded(7);
    for (let i = 0; i < 60; i++) {
      const s = randomStore(r);
      const p = parseDesignStore(JSON.stringify(s));
      expect(p.ok, `${i}: ${JSON.stringify(p.ok ? [] : p.issues.slice(0, 3))}`).toBe(true);
      if (p.ok) expect(p.value).toEqual(s);
    }
  });
  it('the byte limit measures characters, so multi-byte text cannot sneak past it as bytes', () => {
    // A name is limited to 60 characters, so a store cannot grow by string content: the biggest valid store is far below the limit.
    const full = store(Array.from({ length: 30 }, (_v, i) => ({ ...randomDesign(`d-${i}`, seeded(i), 1), name: '名'.repeat(60) })));
    const text = JSON.stringify(full);
    expect(Buffer.byteLength(text)).toBeLessThan(DESIGN_LIMITS.storeBytes);
    expect(parseDesignStore(text).ok).toBe(true);
  });
});

// ---------------------------------------------------------------- CSS generation
interface Rule { selector: string; body: string; media: string[] }
/** Minimal parser for what designToCss emits: rules and nested @media blocks (values never contain braces). */
function parseCss(css: string, media: string[] = []): Rule[] {
  const out: Rule[] = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open < 0) { expect(css.slice(i).trim(), 'trailing css').toBe(''); break; }
    const prelude = css.slice(i, open).trim();
    let depth = 1; let j = open + 1;
    while (j < css.length && depth > 0) { if (css[j] === '{') depth++; else if (css[j] === '}') depth--; j++; }
    expect(depth, `unbalanced braces after ${prelude}`).toBe(0);
    const inner = css.slice(open + 1, j - 1);
    if (prelude.startsWith('@media')) out.push(...parseCss(inner, [...media, prelude]));
    else out.push({ selector: prelude, body: inner.trim(), media });
    i = j;
  }
  return out;
}

function fullDesign(theme = 'ipados', seed = 3): DesignConfig {
  const r = seeded(seed);
  const d = randomDesign('full', r, 1);
  d.theme = theme;
  d.tokens['material.blur'] = '20px';
  d.tokens['color.bar'] = '#112233cc';
  d.tokens['color.bg'] = '#101010';
  for (const c of COMPONENTS) if (c.states?.includes('pressed')) { d.components[c.id] ??= {}; d.components[c.id].pressed = { ...(d.components[c.id].pressed ?? {}), scale: '0.96', color: '#abcdef' }; }
  for (const c of COMPONENTS) if (c.states?.includes('hover')) { d.components[c.id] ??= {}; d.components[c.id].hover = { ...(d.components[c.id].hover ?? {}), color: '#fedcba' }; }
  return d;
}

describe('designToCss', () => {
  it('a full design validates before it is rendered', () => {
    const r = validateDesign(fullDesign());
    expect(r.ok, JSON.stringify(r.ok ? [] : r.issues.slice(0, 3))).toBe(true);
  });
  it('is empty for Original, for custom without overrides, and for an empty design on any baseline token', () => {
    expect(designToCss(newDesign('a', 'A', 'original', 1))).toBe('');
    expect(designToCss(newDesign('a', 'A', 'custom', 1))).toBe('');
    // overrides equal to the baseline add nothing
    expect(designToCss(base({ tokens: { ...BASELINE_TOKENS } }))).toBe('');
  });
  it('is not empty for the default (iPadOS) theme', () => expect(designToCss(newDesign('a', 'A', DEFAULT_THEME_ID, 1)).length).toBeGreaterThan(100));
  it('is deterministic: same input, same output, whatever the key order', () => {
    const d = fullDesign('liquid-glass');
    const a = designToCss(d);
    expect(designToCss(clone(d))).toBe(a);
    const shuffled = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).reverse());
    const rev: DesignConfig = {
      ...d, tokens: shuffled(d.tokens) as never,
      components: shuffled(d.components) as never,
    };
    expect(designToCss(rev)).toBe(a);
  });
  it('does not change the design it renders', () => {
    const d = fullDesign();
    const before = JSON.stringify(d);
    designToCss(d);
    expect(JSON.stringify(d)).toBe(before);
  });

  const everyTheme = THEMES.map((t) => [t.id, fullDesign(t.id)] as const);
  it.each(everyTheme)('every rule is scoped under html[data-ds] (%s)', (_id, d) => {
    const css = designToCss(d);
    expect(css.length).toBeGreaterThan(0);
    const rules = parseCss(css);
    expect(rules.length).toBeGreaterThan(10);
    for (const r of rules) {
      for (const sel of r.selector.split(',')) expect(sel.trim().startsWith('html[data-ds]'), `unscoped: ${sel.trim()}`).toBe(true);
      expect(r.body.length).toBeGreaterThan(0);
    }
  });
  it.each(everyTheme)('hover rules live only inside the hover media query (%s)', (_id, d) => {
    const rules = parseCss(designToCss(d));
    const hovers = rules.filter((r) => r.selector.includes(':hover'));
    expect(hovers.length).toBeGreaterThan(0);
    for (const r of hovers) expect(r.media, r.selector).toEqual(['@media (hover: hover) and (pointer: fine)']);
    for (const r of rules.filter((x) => !x.selector.includes(':hover'))) expect(r.media.join()).not.toContain('hover: hover');
  });
  it.each(everyTheme)('never uses transition: all, never contains hostile text (%s)', (_id, d) => {
    const css = designToCss(d);
    expect(css).not.toMatch(/transition\s*:\s*all/i);
    expect(css).not.toMatch(/transition-property\s*:[^;]*\ball\b/i);
    expect(css).not.toMatch(/url\(|expression\(|@import|<|javascript:|!important\s*!important/i);
    for (const r of parseCss(css)) for (const decl of r.body.split(';')) {
      if (decl.includes('transition-property')) expect(decl).toContain('transform, background-color, color, border-color, box-shadow, opacity');
    }
  });
  it('transitions use the fixed property list, the chosen duration and an offered easing curve', () => {
    const css = designToCss(base({ components: { btn: { transition: { duration: '160ms', easing: 'ease-out' } } } }));
    expect(css).toContain('html[data-ds] .btn { transition-property: transform, background-color, color, border-color, box-shadow, opacity; transition-duration: 160ms; transition-timing-function: cubic-bezier(0.23, 1, 0.32, 1); }');
  });
  it('pressed scale adds a transform and a reduced-motion override; scale 1 adds neither', () => {
    const scaled = designToCss(base({ components: { btn: { pressed: { scale: '0.97' } } } }));
    expect(scaled).toContain(':active:not(:disabled) { transform: scale(0.97); }');
    expect(scaled).toMatch(/prefers-reduced-motion: reduce\) \{ html\[data-ds\] \.btn:active:not\(:disabled\) \{ transform: none; \} \}/);
    const unscaled = designToCss(base({ components: { btn: { pressed: { scale: '1' } } } }));
    expect(unscaled).toBe('');
  });
  it('blur above zero adds the material rule and the reduced-transparency fallback, with a solid bar colour', () => {
    const css = designToCss(base({ tokens: { 'material.blur': '20px', 'color.bar': '#00000080', 'color.bg': '#ffffff' } }));
    expect(css).toContain('backdrop-filter: blur(var(--material-blur))');
    expect(css).toContain('@media (prefers-reduced-transparency: reduce)');
    expect(css).toMatch(/--bar-bg: #[0-9a-f]{6};/);
    expect(designToCss(base({ tokens: { 'material.blur': '0px' } }))).toBe('');
  });
  it('token references become live var() links; unknown ones are dropped', () => {
    const css = designToCss(base({ components: { btn: { props: { background: 'token:color.accent', radius: 'token:radius.lg' } } } }));
    expect(css).toContain('background: var(--accent);');
    expect(css).toContain('border-radius: var(--radius-lg);');
    expect(designToCss(base({ components: { btn: { props: { background: 'token:color.zzz' } } } }))).toBe('');
  });
  it('fonts and easings are written from fixed tables, never from the stored string', () => {
    const css = designToCss(base({ tokens: { 'font.ui': 'mono', 'motion.ease': 'drawer' }, components: { brand: { props: { fontFamily: 'apple' } } } }));
    expect(css).toContain(`--font: ${FONT_STACKS.mono};`);
    expect(css).toContain(`--ease: ${EASINGS.drawer};`);
    expect(css).toContain(`font-family: ${FONT_STACKS.apple};`);
  });
  it('elevation tokens map to shadow variables and the split ratio sets both columns', () => {
    const css = designToCss(base({ tokens: { 'elevation.card': 'md', 'elevation.bar': 'none', 'layout.split': '0.5' } }));
    expect(css).toContain('--card-shadow: var(--shadow-md);');
    expect(css).toContain('--split-code: 0.5fr;');
    expect(css).toContain('--split-controls: 0.5fr;');
  });
  it('random valid designs always produce scoped, hostile-free css (200 designs)', () => {
    const r = seeded(99);
    for (let i = 0; i < 200; i++) {
      const d = randomDesign(`r-${i}`, r, 0.6);
      expect(validateDesign(d).ok, `design ${i}`).toBe(true);
      const css = designToCss(d);
      for (const rule of parseCss(css)) for (const sel of rule.selector.split(',')) expect(sel.trim().startsWith('html[data-ds]'), `${i}: ${sel}`).toBe(true);
      expect(css).not.toMatch(/transition\s*:\s*all|url\(|expression|@import|</i);
    }
  });
  it('designAttributes sets data-ds, the code side and one attribute per variant group, falling back to the original', () => {
    const e = effectiveDesign(base({ layout: { codeSide: 'right', tabOrder: [...TAB_IDS] }, variants: { nav: 'rail' } }));
    const a = designAttributes(e);
    expect(a['data-ds']).toBe('on');
    expect(a['data-ds-code-side']).toBe('right');
    expect(a['data-ds-nav']).toBe('rail');
    for (const g of VARIANT_GROUPS) expect(Object.keys(a)).toContain(`data-ds-${g.id}`);
    const bypass = designAttributes({ ...e, variants: { ...e.variants, nav: 'bogus"x' } });
    expect(bypass['data-ds-nav']).toBe(VARIANT_GROUPS.find((g) => g.id === 'nav')!.variants[0].id);
  });
  it('effectiveDesign layers baseline, theme and overrides in that order', () => {
    const e = effectiveDesign(base({ theme: 'ipados', tokens: { 'color.accent': '#010203' } }));
    expect(e.tokens['color.accent']).toBe('#010203');
    expect(e.tokens['color.bg']).toBe(THEME_BY_ID.get('ipados')!.tokens['color.bg']);
    expect(e.tokens['space.1']).toBe(BASELINE_TOKENS['space.1']);
  });
});

// ---------------------------------------------------------------- contrast
describe('theme contrast (WCAG)', () => {
  const solid = (c: string, over: string) => compositeOver(c, over);
  it('contrastRatio matches known values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBe(21);
    expect(contrastRatio('#ffffff', '#ffffff')).toBe(1);
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 1);
    expect(contrastRatio('not a colour', '#fff')).toBe(1);
  });
  it.each(THEMES.map((t) => t.id))('%s meets the minimum ratios on its effective colours', (id) => {
    const t = effectiveDesign(newDesign('t', 'T', id)).tokens;
    const bg = solid(t['color.bg'], '#000000');
    const surface = solid(t['color.surface'], bg); // translucent surfaces sit on the background
    const accent = solid(t['color.accent'], surface);
    expect(contrastRatio(t['color.text'], bg), 'text on bg >= 7').toBeGreaterThanOrEqual(7);
    expect(contrastRatio(t['color.muted'], surface), 'muted on surface >= 4.5').toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t['color.accent-text'], accent), 'accent-text on accent >= 4.5').toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(accent, surface), 'accent vs surface >= 3 (UI component)').toBeGreaterThanOrEqual(3);
  });
  const statusRatios = (id: string) => {
    const t = effectiveDesign(newDesign('t', 'T', id)).tokens;
    const bg = solid(t['color.bg'], '#000000');
    return (['color.warn', 'color.err'] as const).map((fg) => contrastRatio(t[fg], solid(t[fg === 'color.warn' ? 'color.warn-bg' : 'color.err-bg'], bg)));
  };
  it.each(THEMES.map((t) => t.id))('%s: text on surface is at least 7:1', (id) => {
    const t = effectiveDesign(newDesign('t', 'T', id)).tokens;
    const surface = solid(t['color.surface'], solid(t['color.bg'], '#000000'));
    expect(contrastRatio(t['color.text'], surface)).toBeGreaterThanOrEqual(7);
  });
  it.each(THEMES.map((t) => t.id).filter((id) => id !== 'professional'))('%s: warning and error text on their fills is at least 4.5:1', (id) => {
    for (const r of statusRatios(id)) expect(r).toBeGreaterThanOrEqual(4.5);
  });
  // Was a defect (4.27:1); fixed in themes.ts on 2026-12-05 (err #f87171 on #3b1517 = 5.81:1).
  it('professional: error text on the error fill is at least 4.5:1', () => {
    for (const r of statusRatios('professional')) expect(r).toBeGreaterThanOrEqual(4.5);
  });
});

// ---------------------------------------------------------------- bridge
describe('bridge: studio to frame', () => {
  const m = (o: Record<string, unknown>) => ({ ch: BRIDGE_CHANNEL, ...o });
  it('parses every valid message', () => {
    expect(parseStudioToFrame(m({ type: 'hello', version: 1 }))).toEqual(m({ type: 'hello', version: 1 }));
    expect(parseStudioToFrame(m({ type: 'mode', on: true }))).toEqual(m({ type: 'mode', on: true }));
    expect(parseStudioToFrame(m({ type: 'preview-end' }))).toEqual(m({ type: 'preview-end' }));
    expect(parseStudioToFrame(m({ type: 'show-tab', tab: 'run' }))).toEqual(m({ type: 'show-tab', tab: 'run' }));
    expect(parseStudioToFrame(m({ type: 'preview', token: 'layout.split', value: '0.5' }))).toEqual(m({ type: 'preview', token: 'layout.split', value: '0.5' }));
    const d = base();
    const apply = parseStudioToFrame(m({ type: 'apply', design: d }));
    expect(apply).toEqual(m({ type: 'apply', design: d }));
  });
  it('rejects the wrong channel, shape or type', () => {
    for (const bad of [null, undefined, 1, 'x', [], {}, { type: 'hello', version: 1 }, { ch: 'other', type: 'hello', version: 1 }, m({}), m({ type: 5 }), m({ type: 'nope' }),
      m({ type: '__proto__' }), m({ type: 'constructor' }), { ch: BRIDGE_CHANNEL + ' ', type: 'hello', version: 1 }]) {
      expect(parseStudioToFrame(bad), JSON.stringify(bad)).toBeNull();
    }
  });
  it('rejects bad field types', () => {
    for (const bad of [m({ type: 'hello', version: '1' }), m({ type: 'hello', version: NaN }), m({ type: 'hello', version: 1001 }), m({ type: 'hello' }),
      m({ type: 'mode', on: 'true' }), m({ type: 'mode' }), m({ type: 'show-tab', tab: 'nope' }), m({ type: 'show-tab', tab: 3 }), m({ type: 'show-tab' }),
      m({ type: 'apply' }), m({ type: 'apply', design: null }), m({ type: 'apply', design: { ...base(), theme: 'nope' } }), m({ type: 'apply', design: { ...base(), tokens: { 'color.bg': 'red;}' } } })]) {
      expect(parseStudioToFrame(bad), JSON.stringify(bad)).toBeNull();
    }
  });
  it('preview accepts only layout tokens with in-range values', () => {
    const p = (token: unknown, value: unknown) => parseStudioToFrame(m({ type: 'preview', token, value }));
    expect(p('layout.split', '0.35')).not.toBeNull();
    expect(p('layout.split', '0.75')).not.toBeNull();
    expect(p('layout.drawer-max', '15vh')).not.toBeNull();
    expect(p('layout.drawer-max', '60vh')).not.toBeNull();
    expect(p('layout.topbar-h', '40px')).not.toBeNull();
    expect(p('layout.topbar-h', '72px')).not.toBeNull();
    for (const [t, v] of [
      ['layout.split', '0.34'], ['layout.split', '0.76'], ['layout.split', '1'], ['layout.split', 'NaN'], ['layout.split', '0.5;'], ['layout.split', 0.5],
      ['layout.drawer-max', '14vh'], ['layout.drawer-max', '61vh'], ['layout.drawer-max', '30px'], ['layout.drawer-max', '30'],
      ['layout.topbar-h', '39px'], ['layout.topbar-h', '73px'], ['layout.topbar-h', '52em'], ['layout.topbar-h', 'url(x)'],
      ['color.bg', '#000'], ['font.ui', 'system'], ['motion.duration', '100ms'], ['space.1', '4px'], ['nope', '1'], ['__proto__', '1'], [3, '1'], [null, '1'], [undefined, undefined],
    ] as Array<[unknown, unknown]>) expect(p(t, v), `${String(t)}=${String(v)}`).toBeNull();
  });
  it('ignores extra fields instead of passing them through', () => {
    const r = parseStudioToFrame(m({ type: 'mode', on: true, evil: '<script>' }));
    expect(r).toEqual(m({ type: 'mode', on: true }));
  });
});

describe('bridge: frame to studio', () => {
  const m = (o: Record<string, unknown>) => ({ ch: BRIDGE_CHANNEL, ...o });
  const rect = { x: 1, y: 2, w: 3, h: 4 };
  const layout = (components: unknown, extra: Record<string, unknown> = {}) => m({ type: 'layout', viewport: { w: 1024, h: 768 }, components, tab: 'run', ...extra });
  it('parses every valid message', () => {
    expect(parseFrameToStudio(m({ type: 'ready', version: 1 }))).toEqual(m({ type: 'ready', version: 1 }));
    expect(parseFrameToStudio(m({ type: 'hover', id: null }))).toEqual(m({ type: 'hover', id: null }));
    expect(parseFrameToStudio(m({ type: 'hover', id: 'btn' }))).toEqual(m({ type: 'hover', id: 'btn' }));
    expect(parseFrameToStudio(m({ type: 'pick', id: 'card', additive: true }))).toEqual(m({ type: 'pick', id: 'card', additive: true }));
    for (const key of ['undo', 'redo', 'escape', 'toggle-mode', 'parent']) expect(parseFrameToStudio(m({ type: 'key', key }))).toEqual(m({ type: 'key', key }));
    expect(parseFrameToStudio(layout([{ id: 'btn', count: 2, rects: [rect, rect] }]))).toEqual(layout([{ id: 'btn', count: 2, rects: [rect, rect] }]));
    expect(parseFrameToStudio(layout([], { tab: null }))).toEqual(layout([], { tab: null }));
  });
  it('rejects the wrong channel, shape or type', () => {
    for (const bad of [null, 1, 'x', [], {}, { type: 'ready', version: 1 }, { ch: 'x', type: 'ready', version: 1 }, m({ type: 'nope' }), m({ type: 5 }), m({ type: 'constructor' })]) {
      expect(parseFrameToStudio(bad), JSON.stringify(bad)).toBeNull();
    }
  });
  it('rejects unknown components, ids, keys and wrong types', () => {
    for (const bad of [
      m({ type: 'hover', id: 'nope' }), m({ type: 'hover', id: 5 }), m({ type: 'hover' }), m({ type: 'hover', id: 'constructor' }), m({ type: 'hover', id: '__proto__' }),
      m({ type: 'pick', id: 'nope', additive: false }), m({ type: 'pick', id: 'btn', additive: 'yes' }), m({ type: 'pick', id: 'btn' }), m({ type: 'pick', additive: true }),
      m({ type: 'key', key: 'delete' }), m({ type: 'key', key: 5 }), m({ type: 'key' }), m({ type: 'ready', version: 'x' }), m({ type: 'ready', version: 5000 }),
      layout([{ id: 'nope', count: 1, rects: [] }]), layout([{ id: 'btn', count: 'x', rects: [] }]), layout([{ id: 'btn', count: 1 }]), layout([{ id: 'btn', count: 1, rects: 'x' }]),
      layout('x'), layout(null), layout([null]), layout([{ id: 3, count: 1, rects: [] }]), layout([], { tab: 'nope' }), layout([], { tab: 3 }), layout([], { tab: undefined }),
      m({ type: 'layout', viewport: null, components: [], tab: null }), m({ type: 'layout', viewport: { w: 'x', h: 1 }, components: [], tab: null }), m({ type: 'layout', viewport: { w: 1 }, components: [], tab: null }),
    ]) expect(parseFrameToStudio(bad), JSON.stringify(bad)).toBeNull();
  });
  it('rejects bad rectangles', () => {
    const bad: unknown[] = [null, 1, 'x', [], { x: 1, y: 2, w: 3 }, { ...rect, w: -1 }, { ...rect, h: -0.1 }, { ...rect, x: NaN }, { ...rect, y: Infinity }, { ...rect, x: '1' }, { ...rect, w: 100001 }, { ...rect, x: -100001 }];
    for (const r of bad) expect(parseFrameToStudio(layout([{ id: 'btn', count: 1, rects: [r] }])), JSON.stringify(r)).toBeNull();
  });
  it(`rects over the limit (${BRIDGE_MAX_RECTS}) are refused, at the limit accepted`, () => {
    expect(parseFrameToStudio(layout([{ id: 'btn', count: 40, rects: Array(BRIDGE_MAX_RECTS).fill(rect) }]))).not.toBeNull();
    expect(parseFrameToStudio(layout([{ id: 'btn', count: 41, rects: Array(BRIDGE_MAX_RECTS + 1).fill(rect) }]))).toBeNull();
  });
  it('more than 200 components are refused', () => {
    const c = { id: 'btn', count: 1, rects: [rect] };
    expect(parseFrameToStudio(layout(Array(200).fill(c)))).not.toBeNull();
    expect(parseFrameToStudio(layout(Array(201).fill(c)))).toBeNull();
  });
  it('drops extra fields from parsed messages', () => {
    const r = parseFrameToStudio(layout([{ id: 'btn', count: 1, rects: [{ ...rect, extra: 1 }], evil: 'x' }], { evil: 'y' })) as unknown as Record<string, unknown>;
    expect(r.evil).toBeUndefined();
    expect(JSON.stringify(r)).not.toContain('evil');
    expect(JSON.stringify(r)).not.toContain('extra');
  });
});
