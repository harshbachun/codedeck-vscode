// Turns a validated design into one stylesheet plus a few <html> data attributes.
// Defence in depth: every value is checked again here and skipped if it does not match its grammar,
// so even a design that bypassed validation cannot inject CSS.
import { COMPONENT_BY_ID, COMPONENTS, PRESS_SCALE_SPEC, PROPS, STATE_PROPS, TRANSITION_DURATION_SPEC, TRANSITION_PROPERTIES } from './components';
import { effectiveDesign, type ComponentStyle, type DesignConfig, type EffectiveDesign, type StyleMap } from './config';
import { BASELINE_TOKENS, TOKEN_BY_KEY, TOKENS, tokenGroupOf } from './tokens';
import { checkValue, compositeOver, EASINGS, FONT_STACKS, isHexColor, tokenRef, type FontId } from './values';
import { VARIANT_GROUPS } from './variants';

/** Every generated rule is scoped under this, which also out-ranks the dashboard's variant rules on ties by source order. */
export const DESIGN_SCOPE = 'html[data-ds]';
/** Bars that take the global material (backdrop blur) when `material.blur` > 0. */
export const MATERIAL_SELECTORS = ['.topbar', '.tab-ribbon', '.ribbon', '.drawer'] as const; // the bars, not the tab track inside one

function cssVarOf(tokenKey: string): string | null {
  return TOKEN_BY_KEY.get(tokenKey)?.cssVar ?? null;
}

/** CSS text of a token's value (font ids, easing ids, elevation levels and the split ratio need mapping). */
function tokenCss(key: string, value: string): string[] {
  const def = TOKEN_BY_KEY.get(key);
  if (!def || !checkValue(value, def.spec, tokenGroupOf).ok) return [];
  switch (def.spec.kind) {
    case 'font': return [`${def.cssVar}: ${FONT_STACKS[value as FontId]};`];
    case 'easing': return [`${def.cssVar}: ${EASINGS[value as keyof typeof EASINGS]};`];
    case 'ratio': {
      const r = Number(value);
      return [`${def.cssVar}: ${r};`, `--split-code: ${Math.round(r * 1000) / 1000}fr;`, `--split-controls: ${Math.round((1 - r) * 1000) / 1000}fr;`];
    }
    default:
      if (def.group === 'elevation') return [`${def.cssVar}: ${value === 'none' ? 'none' : `var(--shadow-${value})`};`];
      return [`${def.cssVar}: ${value};`];
  }
}

/** A component property value as CSS: `token:` references become live var() links. */
function propValueCss(v: string): string {
  const ref = tokenRef(v);
  if (ref) {
    const cssVar = cssVarOf(ref);
    return cssVar ? `var(${cssVar})` : '';
  }
  return v;
}

/** Declarations in registry (PROPS) order, so equal designs give identical CSS whatever their key order. */
function declarations(map: StyleMap | undefined, allowed: readonly string[]): string[] {
  const out: string[] = [];
  if (!map) return out;
  for (const def of PROPS) {
    const k = def.key;
    if (!Object.prototype.hasOwnProperty.call(map, k) || !allowed.includes(k)) continue;
    const raw = map[k];
    if (!checkValue(raw, def.spec, tokenGroupOf).ok) continue;
    if (k === 'fontFamily') { out.push(`font-family: ${FONT_STACKS[raw as FontId]};`); continue; }
    const v = propValueCss(raw);
    if (v) out.push(def.css(v));
  }
  return out;
}

function rule(selector: string, decls: string[]): string {
  return decls.length ? `${selector} { ${decls.join(' ')} }` : '';
}

function componentCss(id: string, style: ComponentStyle): string[] {
  const def = COMPONENT_BY_ID.get(id);
  if (!def) return [];
  const sel = `${DESIGN_SCOPE} ${def.selector}`;
  const out: string[] = [];
  if (style.hidden && def.hideable) out.push(`${sel} { display: none !important; }`);
  out.push(rule(sel, declarations(style.props, def.props)));
  const states = def.states ?? [];
  if (states.includes('hover') && style.hover) {
    const r = rule(`${sel}:hover:not(:disabled)`, declarations(style.hover, STATE_PROPS));
    if (r) out.push(`@media (hover: hover) and (pointer: fine) { ${r} }`); // touch fires phantom hovers
  }
  if (states.includes('pressed') && style.pressed) {
    const decls = declarations(style.pressed, STATE_PROPS);
    const scale = style.pressed.scale;
    const hasScale = scale !== undefined && checkValue(scale, PRESS_SCALE_SPEC).ok && scale !== '1';
    if (hasScale) decls.push(`transform: scale(${scale});`);
    out.push(rule(`${sel}:active:not(:disabled)`, decls));
    if (hasScale) out.push(`@media (prefers-reduced-motion: reduce) { ${sel}:active:not(:disabled) { transform: none; } }`);
  }
  if (states.includes('selected') && style.selected && def.selectedSelector) {
    out.push(rule(`${DESIGN_SCOPE} ${def.selectedSelector}`, declarations(style.selected, STATE_PROPS)));
  }
  const t = style.transition;
  if (t && checkValue(t.duration, TRANSITION_DURATION_SPEC).ok && Object.prototype.hasOwnProperty.call(EASINGS, t.easing)) {
    out.push(`${sel} { transition-property: ${TRANSITION_PROPERTIES}; transition-duration: ${t.duration}; transition-timing-function: ${EASINGS[t.easing]}; }`);
  }
  return out.filter(Boolean);
}

/** The stylesheet for an effective design. Empty for the untouched original. */
export function effectiveDesignCss(e: EffectiveDesign): string {
  const parts: string[] = [];
  const tokenDecls: string[] = [];
  for (const t of TOKENS) {
    const v = e.tokens[t.key];
    if (v !== undefined && v !== BASELINE_TOKENS[t.key]) tokenDecls.push(...tokenCss(t.key, v));
  }
  if (tokenDecls.length) parts.push(`${DESIGN_SCOPE} { ${tokenDecls.join(' ')} }`);

  const blur = e.tokens['material.blur'];
  if (blur && blur !== '0px' && checkValue(blur, TOKEN_BY_KEY.get('material.blur')!.spec).ok) {
    const sels = MATERIAL_SELECTORS.map((s) => `${DESIGN_SCOPE} ${s}`).join(', ');
    parts.push(`${sels} { -webkit-backdrop-filter: blur(var(--material-blur)) saturate(var(--material-saturate)); backdrop-filter: blur(var(--material-blur)) saturate(var(--material-saturate)); }`);
    // Reduced transparency: solid bars (the bar colour composited over the background), no blur.
    const bar = e.tokens['color.bar']; const bg = e.tokens['color.bg'];
    const solid = bar && bg && isHexColor(bar) && isHexColor(bg) ? compositeOver(bar, compositeOver(bg, '#000000')) : null;
    parts.push(`@media (prefers-reduced-transparency: reduce) { ${sels} { -webkit-backdrop-filter: none; backdrop-filter: none; }${solid ? ` ${DESIGN_SCOPE} { --bar-bg: ${solid}; }` : ''} }`);
  }

  // Registry order, so output is deterministic.
  for (const c of COMPONENTS) {
    const style = e.components[c.id];
    if (style) parts.push(...componentCss(c.id, style));
  }
  return parts.join('\n');
}

export function designToCss(d: DesignConfig): string {
  return effectiveDesignCss(effectiveDesign(d));
}

/** Attributes the runtime sets on <html>: variant per group and the code side. */
export function designAttributes(e: EffectiveDesign): Record<string, string> {
  const attrs: Record<string, string> = { 'data-ds': 'on', 'data-ds-code-side': e.layout.codeSide };
  for (const g of VARIANT_GROUPS) {
    const v = e.variants[g.id];
    attrs[`data-ds-${g.id}`] = g.variants.some((x) => x.id === v) ? v : g.variants[0].id;
  }
  return attrs;
}
