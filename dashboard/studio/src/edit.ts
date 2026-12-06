// Pure helpers that read and write a DesignConfig. Every function returns a new design (never mutates)
// and prunes empty maps so the saved JSON only holds real overrides.
import {
  COMPONENT_BY_ID, DEFAULT_LAYOUT, THEME_BY_ID, TOKEN_BY_KEY, TAB_IDS, compositeOver, contrastRatio, effectiveDesign, isHexColor,
  resolveTokenValue, tokenRef,
  type ComponentDef, type ComponentStyle, type DesignConfig, type StateId, type TabId,
} from '../../../shared/src/design';

export type Scope = 'props' | StateId;
export type StateScope = 'default' | StateId;
export const scopeOf = (s: StateScope): Scope => (s === 'default' ? 'props' : s);

export type Source = 'design' | 'theme' | 'original';
export const SOURCE_LABEL: Record<Source, string> = { design: 'This design', theme: 'Theme', original: 'Original' };

type Loose = Record<string, unknown>;

export function ownValue(d: DesignConfig, comp: string, scope: Scope, key: string): string | undefined {
  const map = d.components[comp]?.[scope] as Record<string, string> | undefined;
  return map?.[key];
}

export function themeValue(d: DesignConfig, comp: string, scope: Scope, key: string): string | undefined {
  const map = THEME_BY_ID.get(d.theme)?.components?.[comp]?.[scope] as Record<string, string> | undefined;
  return map?.[key];
}

export function sourceOf(d: DesignConfig, comp: string, scope: Scope, key: string): Source {
  if (ownValue(d, comp, scope, key) !== undefined) return 'design';
  if (themeValue(d, comp, scope, key) !== undefined) return 'theme';
  return 'original';
}

function pruneComponent(components: Record<string, ComponentStyle>, comp: string): void {
  const c = components[comp] as Loose | undefined;
  if (!c) return;
  for (const k of ['props', 'hover', 'pressed', 'selected'] as const) {
    const m = c[k] as Record<string, unknown> | undefined;
    if (m && Object.keys(m).length === 0) delete c[k];
  }
  if (c.hidden === false) delete c.hidden;
  if (Object.keys(c).length === 0) delete components[comp];
}

function withComponents(d: DesignConfig, fn: (components: Record<string, ComponentStyle>) => void): DesignConfig {
  const components: Record<string, ComponentStyle> = {};
  for (const [id, style] of Object.entries(d.components)) {
    const s = style as Loose;
    const copy: Loose = { ...s };
    for (const k of ['props', 'hover', 'pressed', 'selected', 'transition']) if (s[k]) copy[k] = { ...(s[k] as Loose) };
    components[id] = copy as ComponentStyle;
  }
  fn(components);
  return { ...d, components };
}

/** Sets (or, with null, removes) one property of one component. */
export function setComponentValue(d: DesignConfig, comp: string, scope: Scope, key: string, value: string | null): DesignConfig {
  return withComponents(d, (components) => {
    const c = (components[comp] ??= {}) as Loose;
    const map = (c[scope] ??= {}) as Record<string, string>;
    if (value === null) delete map[key]; else map[key] = value;
    pruneComponent(components, comp);
  });
}

export function setHidden(d: DesignConfig, comp: string, hidden: boolean): DesignConfig {
  return withComponents(d, (components) => {
    const c = (components[comp] ??= {}) as Loose;
    if (hidden) c.hidden = true; else delete c.hidden;
    pruneComponent(components, comp);
  });
}

export function setTransition(d: DesignConfig, comp: string, tr: { duration: string; easing: string } | null): DesignConfig {
  return withComponents(d, (components) => {
    const c = (components[comp] ??= {}) as Loose;
    if (tr) c.transition = { ...tr }; else delete c.transition;
    pruneComponent(components, comp);
  });
}

export function resetComponent(d: DesignConfig, comp: string): DesignConfig {
  return withComponents(d, (components) => { delete components[comp]; });
}

export function setToken(d: DesignConfig, key: string, value: string | null): DesignConfig {
  const tokens = { ...d.tokens };
  if (value === null) delete tokens[key]; else tokens[key] = value;
  return { ...d, tokens };
}

export function setVariant(d: DesignConfig, group: string, id: string | null): DesignConfig {
  const variants = { ...d.variants };
  if (id === null) delete variants[group]; else variants[group] = id;
  return { ...d, variants };
}

export function setCodeSide(d: DesignConfig, side: 'left' | 'right'): DesignConfig {
  return { ...d, layout: { ...d.layout, codeSide: side } };
}

export function setTabOrder(d: DesignConfig, order: TabId[]): DesignConfig {
  return { ...d, layout: { ...d.layout, tabOrder: order } };
}

/** Clear every override, keep the theme. */
export function resetDesign(d: DesignConfig): DesignConfig {
  return { ...d, tokens: {}, components: {}, variants: {}, layout: { codeSide: DEFAULT_LAYOUT.codeSide, tabOrder: [...TAB_IDS] } };
}

/** Theme "original" and everything cleared. */
export function restoreOriginal(d: DesignConfig): DesignConfig {
  return { ...resetDesign(d), theme: 'original' };
}

export function countOverrides(d: DesignConfig): number {
  let n = Object.keys(d.tokens).length + Object.keys(d.variants).length;
  for (const c of Object.values(d.components)) {
    const s = c as Loose;
    for (const k of ['props', 'hover', 'pressed', 'selected']) if (s[k]) n += Object.keys(s[k] as Loose).length;
    if (s.transition) n += 1;
    if (s.hidden) n += 1;
  }
  return n;
}

// ------------------------------------------------------------------ starter values

/** Value a control starts from when the property is still the original (the original value is not measurable here). */
export function starterValue(key: string, scope: Scope, tokens: Record<string, string>, comp?: string): string {
  const t = (k: string, fb: string) => tokens[k] ?? fb;
  if (scope === 'props' && key === 'color' && comp === 'btn-primary') return t('color.accent-text', '#0b1220');
  if (scope !== 'props') {
    switch (key) {
      case 'background': return t('color.surface-2', '#232b38');
      case 'color': return t('color.text', '#e6eaf2');
      case 'borderColor': return t('color.border', '#333d4d');
      case 'shadow': return 'none';
      case 'opacity': return '1';
      case 'scale': return t('motion.press-scale', '1') === '1' ? '0.97' : t('motion.press-scale', '0.97');
      default: return '';
    }
  }
  switch (key) {
    case 'background': return t('color.surface', '#1a202b');
    case 'color': return t('color.text', '#e6eaf2');
    case 'borderColor': return t('color.border', '#333d4d');
    case 'borderWidth': return t('border.width', '1px');
    case 'radius': return t('radius.md', '10px');
    case 'shadow': return 'none';
    case 'blur': return '0px';
    case 'opacity': return '1';
    case 'fontFamily': return t('font.ui', 'system');
    case 'fontSize': return t('font.size', '15px');
    case 'fontWeight': return t('font.weight-strong', '600');
    case 'lineHeight': return t('font.line-height', '1.4');
    case 'letterSpacing': return t('font.tracking', '0em');
    case 'textAlign': return 'left';
    case 'minHeight': return t('size.target', '48px');
    case 'paddingX': return t('space.3', '12px');
    case 'paddingY': return t('space.2', '8px');
    case 'gap': return t('space.2', '8px');
    case 'marginY': return '0px';
    case 'justify': return 'flex-start';
    case 'align': return 'stretch';
    case 'direction': return 'row';
    case 'columns': return '2';
    default: return '';
  }
}

// ------------------------------------------------------------------ contrast

function resolveColour(v: string | undefined, tokens: Record<string, string>): string | null {
  if (!v) return null;
  const r = resolveTokenValue(v, tokens);
  if (isHexColor(r)) return r;
  if (r === 'transparent') return null;
  const g = /^linear-gradient\(\d+deg, (#[0-9a-fA-F]{3,8}) /.exec(r);
  return g ? g[1] : null;
}

/** Token a component's original fill comes from, where it is not the surface. */
const DEFAULT_FILL: Record<string, string> = {
  'btn-primary': 'color.accent', 'btn-danger': 'color.err', btn: 'color.surface-2', chip: 'color.surface-2', segment: 'color.surface-2',
  key: 'color.surface-2', 'status-pill': 'color.surface-2', input: 'color.bg', banner: 'color.warn-bg',
};

/** Solid background a component paints over (own fill, else the nearest ancestor's, else the token default). */
export function solidBackground(d: DesignConfig, comp: string, scope: Scope = 'props'): string {
  const eff = effectiveDesign(d);
  const walk = (id: string | null, sc: Scope, depth: number): string => {
    const def = id ? COMPONENT_BY_ID.get(id) : undefined;
    if (!id || !def || depth > 12) return eff.tokens['color.bg'] ?? '#000000';
    const own = eff.components[id]?.[sc]?.background ?? eff.components[id]?.props?.background;
    const c = resolveColour(own, eff.tokens);
    const parent = () => walk(def.parent, 'props', depth + 1);
    if (c) return isHexColor(c) && c.length > 7 ? compositeOver(c, parent()) : c;
    if (def.kind === 'region' && def.id !== 'app') return parent();
    if (def.kind === 'region') return eff.tokens['color.bg'] ?? '#000000';
    if (def.kind === 'text') return parent();
    const tok = DEFAULT_FILL[def.id];
    if (tok) { const c = resolveColour(eff.tokens[tok], eff.tokens); if (c) return compositeOver(c, parent()); }
    const fillTok = resolveColour(eff.tokens['color.surface'], eff.tokens) ?? '#1a202b';
    return def.kind === 'bar' ? compositeOver(resolveColour(eff.tokens['color.bar'], eff.tokens) ?? fillTok, parent()) : compositeOver(fillTok, parent());
  };
  return walk(comp, scope, 0);
}

export function textContrast(d: DesignConfig, comp: string, scope: Scope, value: string): number | null {
  const eff = effectiveDesign(d);
  const fg = resolveColour(value, eff.tokens);
  if (!fg) return null;
  const bg = solidBackground(d, comp, scope);
  return contrastRatio(fg, bg);
}

export function tokenColour(d: DesignConfig, key: string): string {
  const eff = effectiveDesign(d);
  return resolveColour(eff.tokens[key], eff.tokens) ?? '#000000';
}

export function isTokenValue(v: string): boolean { return tokenRef(v) !== null; }

export function tokenSource(d: DesignConfig, key: string): 'own' | 'theme' | 'baseline' {
  if (d.tokens[key] !== undefined) return 'own';
  if (THEME_BY_ID.get(d.theme)?.tokens[key] !== undefined) return 'theme';
  return 'baseline';
}

export function tokenSpecOk(key: string): boolean { return TOKEN_BY_KEY.has(key); }

export function propsOf(def: ComponentDef): readonly string[] { return def.props; }
