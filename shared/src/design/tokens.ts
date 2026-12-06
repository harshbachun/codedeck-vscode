// Global design tokens. Each token is one CSS custom property on :root that the dashboard
// stylesheet already reads (with the baseline value as its own fallback), so a token edit restyles
// every component that uses it without touching application source.
// Code-viewer colours (--code-bg, --tk-*, --sel, --caret, --guide, --line-h, --cursor-bg) are NOT
// tokens: they mirror the VS Code theme and stay untouched for readability.
import type { ValueSpec } from './values';

export type TokenGroup =
  | 'color' | 'typography' | 'spacing' | 'radius' | 'shadow' | 'border' | 'material' | 'elevation' | 'motion' | 'layout';

export interface TokenDef {
  key: string;
  cssVar: string;
  group: TokenGroup;
  label: string;
  /** Short hint shown under the control. */
  hint?: string;
  spec: ValueSpec;
  /** The dashboard's current (dark scheme) value: the recoverable original baseline. */
  baseline: string;
}

export const TOKEN_GROUP_LABELS: Record<TokenGroup, string> = {
  color: 'Colour', typography: 'Typography', spacing: 'Spacing', radius: 'Corner radii', shadow: 'Shadows',
  border: 'Borders', material: 'Materials', elevation: 'Elevation', motion: 'Motion', layout: 'Layout',
};

const color = (key: string, cssVar: string, label: string, baseline: string, hint?: string): TokenDef =>
  ({ key: `color.${key}`, cssVar, group: 'color', label, baseline, hint, spec: { kind: 'color' } });
const px = (group: TokenGroup, key: string, cssVar: string, label: string, baseline: string, min: number, max: number, hint?: string): TokenDef =>
  ({ key, cssVar, group, label, baseline, hint, spec: { kind: 'length', units: ['px'], min, max, step: 1 } });

export const ELEVATION_LEVELS = ['none', 'sm', 'md', 'lg'] as const;

export const TOKENS: readonly TokenDef[] = [
  // colour
  color('bg', '--bg', 'Background', '#11151c'),
  color('surface', '--surface', 'Surface', '#1a202b', 'Cards, top bar, tabs'),
  color('surface-2', '--surface-2', 'Raised fill', '#232b38', 'Secondary buttons, pills, keys'),
  color('bar', '--bar-bg', 'Bar material', '#1a202b', 'Top bar, tab bar, output drawer. Use alpha for translucency'),
  color('border', '--border', 'Separator', '#333d4d'),
  color('text', '--text', 'Text', '#e6eaf2'),
  color('muted', '--muted', 'Secondary text', '#9aa5b8'),
  color('accent', '--accent', 'Accent', '#4c8dff'),
  color('accent-text', '--accent-text', 'Text on accent', '#0b1220'),
  color('ok', '--ok', 'Success', '#4cc26b'),
  color('warn', '--warn', 'Warning', '#e3b341'),
  color('warn-bg', '--warn-bg', 'Warning fill', '#3a2f10'),
  color('err', '--err', 'Error', '#ff7b72'),
  color('err-bg', '--err-bg', 'Error fill', '#3d1b1e'),
  // typography
  { key: 'font.ui', cssVar: '--font', group: 'typography', label: 'Interface font', baseline: 'system', spec: { kind: 'font' },
    hint: 'The code viewer keeps the VS Code editor font' },
  px('typography', 'font.size', '--font-size', 'Body size', '15px', 12, 20),
  px('typography', 'font.title-size', '--title-size', 'Title size', '17px', 14, 28),
  { key: 'font.weight-strong', cssVar: '--weight-strong', group: 'typography', label: 'Emphasis weight', baseline: '600',
    spec: { kind: 'number', min: 400, max: 800, step: 100 } },
  { key: 'font.line-height', cssVar: '--line-height', group: 'typography', label: 'Body leading', baseline: '1.4',
    spec: { kind: 'number', min: 1.1, max: 1.8, step: 0.05 } },
  { key: 'font.tracking', cssVar: '--tracking', group: 'typography', label: 'Body tracking', baseline: '0em',
    spec: { kind: 'length', units: ['em'], min: -0.03, max: 0.08, step: 0.005 }, hint: 'Small text wants slightly positive tracking' },
  { key: 'font.title-tracking', cssVar: '--title-tracking', group: 'typography', label: 'Title tracking', baseline: '0em',
    spec: { kind: 'length', units: ['em'], min: -0.05, max: 0.05, step: 0.005 }, hint: 'Large text wants negative tracking' },
  // spacing
  px('spacing', 'space.1', '--space-1', 'Space XS', '4px', 2, 12),
  px('spacing', 'space.2', '--space-2', 'Space S', '8px', 4, 20),
  px('spacing', 'space.3', '--space-3', 'Space M', '12px', 6, 28),
  px('spacing', 'space.4', '--space-4', 'Space L', '16px', 8, 40),
  px('spacing', 'size.target', '--target', 'Touch target', '48px', 44, 64, 'Never below 44px'),
  // radii
  px('radius', 'radius.sm', '--radius-sm', 'Small', '8px', 0, 20),
  px('radius', 'radius.md', '--radius-md', 'Medium', '10px', 0, 24),
  px('radius', 'radius.lg', '--radius-lg', 'Large', '12px', 0, 32),
  px('radius', 'radius.pill', '--radius-pill', 'Pill', '999px', 0, 999),
  // shadows (the scale) and elevation (which surface uses which level)
  { key: 'shadow.sm', cssVar: '--shadow-sm', group: 'shadow', label: 'Small', baseline: 'none', spec: { kind: 'shadow' } },
  { key: 'shadow.md', cssVar: '--shadow-md', group: 'shadow', label: 'Medium', baseline: 'none', spec: { kind: 'shadow' } },
  { key: 'shadow.lg', cssVar: '--shadow-lg', group: 'shadow', label: 'Large', baseline: 'none', spec: { kind: 'shadow' } },
  { key: 'elevation.card', cssVar: '--card-shadow', group: 'elevation', label: 'Cards', baseline: 'none',
    spec: { kind: 'enum', options: ELEVATION_LEVELS } },
  { key: 'elevation.bar', cssVar: '--bar-shadow', group: 'elevation', label: 'Bars', baseline: 'none',
    spec: { kind: 'enum', options: ELEVATION_LEVELS } },
  { key: 'elevation.drawer', cssVar: '--drawer-shadow', group: 'elevation', label: 'Output drawer', baseline: 'none',
    spec: { kind: 'enum', options: ELEVATION_LEVELS } },
  // borders
  px('border', 'border.width', '--border-width', 'Hairline width', '1px', 0, 3),
  // materials
  px('material', 'material.blur', '--material-blur', 'Bar blur', '0px', 0, 40, 'Backdrop blur behind bars. 0 = opaque'),
  { key: 'material.saturate', cssVar: '--material-saturate', group: 'material', label: 'Bar vibrancy', baseline: '1',
    spec: { kind: 'number', min: 1, max: 2, step: 0.1 } },
  // motion
  { key: 'motion.ease', cssVar: '--ease', group: 'motion', label: 'Easing', baseline: 'ease', spec: { kind: 'easing' } },
  { key: 'motion.duration', cssVar: '--dur', group: 'motion', label: 'Duration', baseline: '150ms',
    spec: { kind: 'duration', min: 0, max: 500, step: 10 }, hint: 'UI motion stays under 300ms' },
  { key: 'motion.press-scale', cssVar: '--press-scale', group: 'motion', label: 'Press scale', baseline: '1',
    spec: { kind: 'number', min: 0.94, max: 1, step: 0.01 }, hint: '0.97 is the usual press feedback; 1 = none' },
  // layout (direct manipulation targets)
  { key: 'layout.split', cssVar: '--split', group: 'layout', label: 'Code / controls split', baseline: '0.6',
    spec: { kind: 'ratio', min: 0.35, max: 0.75, step: 0.01 }, hint: 'Share of the width given to the code viewer' },
  { key: 'layout.drawer-max', cssVar: '--drawer-max', group: 'layout', label: 'Output drawer height', baseline: '30vh',
    spec: { kind: 'length', units: ['vh'], min: 15, max: 60, step: 1 } },
  px('layout', 'layout.topbar-h', '--topbar-h', 'Top bar height', '52px', 40, 72),
];

export const TOKEN_BY_KEY: ReadonlyMap<string, TokenDef> = new Map(TOKENS.map((t) => [t.key, t]));

/** Returns the token's group if `key` is a token, for `token:` references. */
export function tokenGroupOf(key: string): string | null {
  return TOKEN_BY_KEY.get(key)?.group ?? null;
}

export const BASELINE_TOKENS: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(TOKENS.map((t) => [t.key, t.baseline])),
);
