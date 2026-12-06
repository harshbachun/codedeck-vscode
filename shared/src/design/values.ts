// Design studio value grammar (PC simulator only).
// Every value a design configuration can hold is a short string checked here against a strict
// grammar, so generated CSS can never contain anything but the shapes below: no `;`, `{`, `}`,
// `<`, `url(`, `expression(` or free text ever reaches a stylesheet.

export type ValueKind =
  | 'color' | 'fill' | 'length' | 'number' | 'enum' | 'shadow' | 'font' | 'duration' | 'easing' | 'ratio';

export type Unit = 'px' | 'em' | 'vh' | 'ms';

export interface ValueSpec {
  kind: ValueKind;
  /** Inclusive bounds for length / number / duration / ratio. */
  min?: number;
  max?: number;
  /** Allowed units for `length` (first is the default unit in the studio). */
  units?: readonly Unit[];
  /** Allowed values for `enum`. */
  options?: readonly string[];
  /** Slider step for the studio. */
  step?: number;
  /** For `color`/`length`/`fill`: token groups a value may reference as `token:<key>`. */
  tokenRefs?: readonly string[];
}

/** Font stacks offered by the studio (no downloads: stacks only, plus the served editor font). */
export const FONT_STACKS = {
  system: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  apple: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", system-ui, sans-serif',
  segoe: '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif',
  roboto: 'Roboto, "Google Sans", "Noto Sans", system-ui, sans-serif',
  mono: '"JetBrains Mono", ui-monospace, "Cascadia Mono", Consolas, monospace',
} as const;
export type FontId = keyof typeof FONT_STACKS;
export const FONT_LABELS: Record<FontId, string> = {
  system: 'System UI', apple: 'Apple system (SF)', segoe: 'Segoe UI', roboto: 'Roboto (Android)', mono: 'JetBrains Mono',
};

/**
 * Easing curves. Deliberately no `ease-in`: it delays the moment the user watches most
 * (emilkowalski/skills: emil-design-eng, animate). Curves are the skill's strong variants.
 */
export const EASINGS = {
  'ease-out': 'cubic-bezier(0.23, 1, 0.32, 1)',
  'ease-in-out': 'cubic-bezier(0.77, 0, 0.175, 1)',
  drawer: 'cubic-bezier(0.32, 0.72, 0, 1)',
  ease: 'ease',
  linear: 'linear',
} as const;
export type EasingId = keyof typeof EASINGS;
export const EASING_LABELS: Record<EasingId, string> = {
  'ease-out': 'Ease out (enter / exit, press)',
  'ease-in-out': 'Ease in-out (on-screen movement)',
  drawer: 'Drawer (iOS sheet curve)',
  ease: 'Ease (hover, colour)',
  linear: 'Linear (progress only)',
};

/** UI motion above this needs a reason (skills: sub-300ms UI). The studio warns, the schema caps at 500ms. */
export const UI_DURATION_WARN_MS = 300;

const HEX = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const NUM = /^-?(?:\d{1,4})(?:\.\d{1,4})?$/;
const TOKEN_REF = /^token:([a-z]+(?:\.[a-z0-9-]+)+)$/;

export interface ValueResult { ok: boolean; message?: string }
const bad = (message: string): ValueResult => ({ ok: false, message });
const good: ValueResult = { ok: true };

export function isHexColor(v: string): boolean { return HEX.test(v); }

function parseLength(v: string): { n: number; unit: string } | null {
  const m = /^(-?\d{1,4}(?:\.\d{1,4})?)(px|em|vh|ms)$/.exec(v);
  return m ? { n: Number(m[1]), unit: m[2] } : null;
}

function inBounds(n: number, spec: ValueSpec): boolean {
  return Number.isFinite(n) && (spec.min === undefined || n >= spec.min) && (spec.max === undefined || n <= spec.max);
}

/** One shadow layer: `[inset ]X Y BLUR [SPREAD] #hex`, lengths in px. */
const SHADOW_LAYER = /^(inset )?(-?\d{1,3}(?:\.\d{1,2})?px) (-?\d{1,3}(?:\.\d{1,2})?px) (\d{1,3}(?:\.\d{1,2})?px)(?: (-?\d{1,3}(?:\.\d{1,2})?px))? (#[0-9a-fA-F]{3,8})$/;
export const MAX_SHADOW_LAYERS = 3;

export interface ShadowLayer { inset: boolean; x: number; y: number; blur: number; spread: number; color: string }

export function parseShadow(v: string): ShadowLayer[] | null {
  if (v === 'none') return [];
  const parts = v.split(', ');
  if (parts.length < 1 || parts.length > MAX_SHADOW_LAYERS) return null;
  const out: ShadowLayer[] = [];
  for (const p of parts) {
    const m = SHADOW_LAYER.exec(p);
    if (!m || !HEX.test(m[6])) return null;
    const x = parseFloat(m[2]); const y = parseFloat(m[3]); const blur = parseFloat(m[4]); const spread = m[5] ? parseFloat(m[5]) : 0;
    if (Math.abs(x) > 100 || Math.abs(y) > 100 || blur > 200 || Math.abs(spread) > 100) return null;
    out.push({ inset: !!m[1], x, y, blur, spread, color: m[6] });
  }
  return out;
}

export function formatShadow(layers: readonly ShadowLayer[]): string {
  if (layers.length === 0) return 'none';
  const r = (n: number) => `${Math.round(n * 100) / 100}px`;
  return layers.slice(0, MAX_SHADOW_LAYERS)
    .map((l) => `${l.inset ? 'inset ' : ''}${r(l.x)} ${r(l.y)} ${r(Math.max(0, l.blur))} ${r(l.spread)} ${l.color}`).join(', ');
}

/** `linear-gradient(<0-360>deg, #hex <0-100>%, ...)`, 2 to 4 stops. */
export interface GradientStop { color: string; at: number }
export interface Gradient { angle: number; stops: GradientStop[] }

export function parseGradient(v: string): Gradient | null {
  const m = /^linear-gradient\((\d{1,3})deg, (.+)\)$/.exec(v);
  if (!m) return null;
  const angle = Number(m[1]);
  if (angle > 360) return null;
  const stops: GradientStop[] = [];
  for (const s of m[2].split(', ')) {
    const sm = /^(#[0-9a-fA-F]{3,8}) (\d{1,3})%$/.exec(s);
    if (!sm || !HEX.test(sm[1]) || Number(sm[2]) > 100) return null;
    stops.push({ color: sm[1], at: Number(sm[2]) });
  }
  if (stops.length < 2 || stops.length > 4) return null;
  return { angle, stops };
}

export function formatGradient(g: Gradient): string {
  return `linear-gradient(${Math.round(g.angle) % 361}deg, ${g.stops.slice(0, 4).map((s) => `${s.color} ${Math.round(s.at)}%`).join(', ')})`;
}

/** `token:<key>` reference -> key, else null. */
export function tokenRef(v: string): string | null {
  const m = TOKEN_REF.exec(v);
  return m ? m[1] : null;
}

/**
 * Checks `v` against `spec`. `tokenExists(key, group)` tells whether a `token:` reference names a
 * real token of an allowed group (passed in to keep this module free of the token table).
 */
export function checkValue(v: unknown, spec: ValueSpec, tokenExists?: (key: string) => string | null): ValueResult {
  if (typeof v !== 'string') return bad('must be a string');
  if (v.length === 0 || v.length > 240) return bad('empty or too long');
  const ref = tokenRef(v);
  if (ref !== null) {
    if (!spec.tokenRefs || !tokenExists) return bad('token references are not allowed here');
    const group = tokenExists(ref);
    if (!group || !spec.tokenRefs.includes(group)) return bad(`unknown or wrong-type token "${ref}"`);
    return good;
  }
  switch (spec.kind) {
    case 'color':
      return HEX.test(v) || v === 'transparent' ? good : bad('expected #rgb, #rrggbb, #rrggbbaa or transparent');
    case 'fill':
      if (HEX.test(v) || v === 'transparent') return good;
      return parseGradient(v) ? good : bad('expected a colour or linear-gradient(<deg>, #hex <n>%, ...) with 2-4 stops');
    case 'length': {
      const l = parseLength(v);
      if (!l || l.unit === 'ms') return bad('expected a length like 12px');
      if (spec.units && !spec.units.includes(l.unit as Unit)) return bad(`unit must be ${spec.units.join(' or ')}`);
      return inBounds(l.n, spec) ? good : bad(`must be between ${spec.min} and ${spec.max}`);
    }
    case 'duration': {
      const l = parseLength(v);
      if (!l || l.unit !== 'ms') return bad('expected milliseconds like 160ms');
      return inBounds(l.n, spec) ? good : bad(`must be between ${spec.min}ms and ${spec.max}ms`);
    }
    case 'number':
    case 'ratio': {
      if (!NUM.test(v)) return bad('expected a number');
      return inBounds(Number(v), spec) ? good : bad(`must be between ${spec.min} and ${spec.max}`);
    }
    case 'enum':
      return spec.options?.includes(v) ? good : bad(`must be one of ${spec.options?.join(', ')}`);
    case 'font':
      return Object.prototype.hasOwnProperty.call(FONT_STACKS, v) ? good : bad('unknown font');
    case 'easing':
      return Object.prototype.hasOwnProperty.call(EASINGS, v) ? good : bad('unknown easing (ease-in is not offered)');
    case 'shadow':
      return parseShadow(v) ? good : bad('expected none or up to 3 layers "[inset ]Xpx Ypx Blurpx [Spreadpx] #hex"');
    default:
      return bad('unknown value kind');
  }
}

// ------------------------------------------------------------------ contrast (WCAG 2.x)

function hexToRgba(hex: string): [number, number, number, number] {
  let h = hex.slice(1);
  if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
}

/** Composites a possibly translucent colour over an opaque one. */
export function compositeOver(fg: string, bg: string): string {
  const [r1, g1, b1, a] = hexToRgba(fg);
  const [r2, g2, b2] = hexToRgba(bg);
  const mix = (x: number, y: number) => Math.round(x * a + y * (1 - a)).toString(16).padStart(2, '0');
  return `#${mix(r1, r2)}${mix(g1, g2)}${mix(b1, b2)}`;
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgba(hex).slice(0, 3).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio of two colours (alpha composited: fg over bg, bg over black). 1..21. */
export function contrastRatio(fg: string, bg: string): number {
  if (!HEX.test(fg) || !HEX.test(bg)) return 1;
  const solidBg = compositeOver(bg, '#000000');
  const solidFg = compositeOver(fg, solidBg);
  const a = luminance(solidFg); const b = luminance(solidBg);
  return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100;
}
