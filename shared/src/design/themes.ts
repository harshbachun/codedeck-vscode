// Starting themes. A theme is a partial token map (plus optional component styles and variants)
// layered over the original baseline. "Original" is empty: the dashboard exactly as it ships.
// All themes are dark, like the VS Code "Dark 2026" editor they sit next to, and keep body text at a
// contrast ratio of at least 7:1 on their background, and text on the accent at least 4.5:1 (checked
// by the unit tests). That is why iPadOS uses dark text on its blue: white on #0a84ff is only 3.6:1.
import type { ComponentStyle } from './config';

export interface ThemePreset {
  id: string;
  name: string;
  description: string;
  tokens: Readonly<Record<string, string>>;
  components?: Readonly<Record<string, ComponentStyle>>;
  variants?: Readonly<Record<string, string>>;
}

export const THEMES: readonly ThemePreset[] = [
  {
    id: 'ipados', name: 'iPadOS', description: 'System colours, grouped surfaces, solid bars and press feedback, as on an iPad in dark mode.',
    tokens: {
      // Bars: nothing ever scrolls behind them in this layout, so a backdrop blur only blurs the black
      // background. #18181a is exactly what #1c1c1e at 85% over black looked like; no blur saves the
      // Galaxy Tab A9+'s GPU (Adreno 619) four blur passes whenever a bar repaints (e.g. every sheet frame).
      'color.bg': '#000000', 'color.surface': '#1c1c1e', 'color.surface-2': '#2c2c2e', 'color.bar': '#18181a',
      'color.border': '#38383a', 'color.text': '#ffffff', 'color.muted': '#98989f',
      'color.accent': '#0a84ff', 'color.accent-text': '#001229',
      'color.ok': '#30d158', 'color.warn': '#ff9f0a', 'color.warn-bg': '#3a2a0a', 'color.err': '#ff453a', 'color.err-bg': '#3b1513',
      'font.ui': 'system', 'font.size': '15px', 'font.title-size': '19px', 'font.title-tracking': '-0.01em', 'font.line-height': '1.35',
      'radius.sm': '10px', 'radius.md': '12px', 'radius.lg': '16px',
      'shadow.sm': '0px 1px 2px 0px #0000004d', 'shadow.md': '0px 6px 20px 0px #00000059', 'shadow.lg': '0px 16px 44px 0px #00000073',
      'elevation.drawer': 'md',
      'material.blur': '0px', 'material.saturate': '1.8',
      'motion.ease': 'ease-out', 'motion.duration': '160ms', 'motion.press-scale': '0.97',
    },
    variants: { nav: 'tabs', buttons: 'native', topbar: 'original', cards: 'grouped' },
  },
  {
    id: 'liquid-glass', name: 'Liquid Glass', description: 'Translucent layered glass over a deep gradient, bright edges and soft depth.',
    tokens: {
      'color.bg': '#0a0c12', 'color.surface': '#ffffff14', 'color.surface-2': '#ffffff1f', 'color.bar': '#16181fa6',
      'color.border': '#ffffff26', 'color.text': '#f5f7fb', 'color.muted': '#aab2c3',
      'color.accent': '#5aa9ff', 'color.accent-text': '#06101f',
      'color.ok': '#4ade80', 'color.warn': '#fbbf24', 'color.warn-bg': '#fbbf2426', 'color.err': '#f87171', 'color.err-bg': '#f8717126',
      'font.title-size': '19px', 'font.title-tracking': '-0.01em',
      'radius.sm': '12px', 'radius.md': '16px', 'radius.lg': '22px',
      'shadow.sm': 'inset 0px 1px 0px 0px #ffffff1f, 0px 2px 8px 0px #00000040',
      'shadow.md': '0px 8px 24px 0px #00000059', 'shadow.lg': '0px 20px 50px 0px #00000080',
      'elevation.card': 'sm', 'elevation.bar': 'md', 'elevation.drawer': 'lg',
      'material.blur': '24px', 'material.saturate': '1.8',
      'motion.ease': 'ease-out', 'motion.duration': '200ms', 'motion.press-scale': '0.97',
    },
    components: {
      app: { props: { background: 'linear-gradient(160deg, #13203d 0%, #0a0c12 55%, #1b1233 100%)' } },
      card: { props: { blur: '16px' } },
    },
    variants: { nav: 'rail', buttons: 'translucent', topbar: 'floating', cards: 'elevated' },
  },
  {
    id: 'minimal-dark', name: 'Minimal Dark', description: 'Flat near-black, hairlines, no shadows, a monochrome accent. Nothing competes with the code.',
    tokens: {
      'color.bg': '#0e0e10', 'color.surface': '#141417', 'color.surface-2': '#1c1c20', 'color.bar': '#0e0e10',
      'color.border': '#27272b', 'color.text': '#ededef', 'color.muted': '#8b8b94',
      'color.accent': '#e8e8ea', 'color.accent-text': '#0e0e10',
      'color.ok': '#3fb950', 'color.warn': '#d29922', 'color.warn-bg': '#2a2110', 'color.err': '#f85149', 'color.err-bg': '#2d1214',
      'radius.sm': '6px', 'radius.md': '6px', 'radius.lg': '8px',
      'motion.ease': 'ease-out', 'motion.duration': '150ms', 'motion.press-scale': '0.98',
    },
    variants: { nav: 'tabs', buttons: 'minimal', topbar: 'minimal', cards: 'original' },
  },
  {
    id: 'professional', name: 'Professional', description: 'Slate neutrals, a confident blue, denser spacing and a sidebar. Crisp and fast.',
    tokens: {
      'color.bg': '#0b1220', 'color.surface': '#111a2e', 'color.surface-2': '#18233a', 'color.bar': '#0f1729',
      'color.border': '#24314d', 'color.text': '#e2e8f0', 'color.muted': '#94a3b8',
      'color.accent': '#60a5fa', 'color.accent-text': '#0b1220',
      'color.ok': '#22c55e', 'color.warn': '#f59e0b', 'color.warn-bg': '#3a2a0c', 'color.err': '#f87171', 'color.err-bg': '#3b1517',
      'font.ui': 'segoe', 'font.size': '14px', 'font.title-size': '16px',
      'space.2': '6px', 'space.3': '10px',
      'radius.sm': '6px', 'radius.md': '6px', 'radius.lg': '8px',
      'shadow.sm': '0px 1px 2px 0px #00000059', 'elevation.card': 'sm',
      'motion.ease': 'ease-out', 'motion.duration': '150ms', 'motion.press-scale': '0.98',
    },
    variants: { nav: 'sidebar', buttons: 'original', topbar: 'original', cards: 'elevated' },
  },
  {
    id: 'custom', name: 'Custom', description: 'Starts from the original values; every change is yours.',
    tokens: {},
  },
  {
    id: 'original', name: 'Original', description: 'The dashboard exactly as it ships today (the recoverable baseline).',
    tokens: {},
  },
];

export const THEME_BY_ID: ReadonlyMap<string, ThemePreset> = new Map(THEMES.map((t) => [t.id, t]));

/** The initial design direction when no saved design exists. */
export const DEFAULT_THEME_ID = 'ipados';
