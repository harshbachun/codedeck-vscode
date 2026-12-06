// Applies the colours of the active VS Code theme (sent by the extension) to the code views.
import { HEX_COLOR_RE, type CodeTheme, type TokenKind } from '../../shared/src';

const STYLE_ID = 'vscode-theme';
let lastKey = '';

/** undefined: leave as is; null: back to the dashboard's own colours. */
export function applyCodeTheme(theme: CodeTheme | null | undefined): void {
  if (theme === undefined) return;
  const key = JSON.stringify(theme);
  if (key === lastKey) return;
  lastKey = key;
  document.getElementById(STYLE_ID)?.remove();
  if (!theme) return;

  const ok = (c: string | undefined) => (c && HEX_COLOR_RE.test(c) ? c : undefined);
  const css: string[] = [];
  const bg = ok(theme.background);
  const fg = ok(theme.foreground);
  const ln = ok(theme.lineNumber);
  const box: string[] = [];
  if (bg) box.push(`--code-bg: ${bg}`, `background: ${bg}`);
  if (fg) box.push(`color: ${fg}`);
  if (box.length) css.push(`.viewer, .preview { ${box.join('; ')}; color-scheme: ${theme.dark ? 'dark' : 'light'}; }`);
  if (ln) css.push(`.viewer .gutter { color: ${ln}; }`);
  const vars: string[] = [];
  const sel = ok(theme.selection);
  const caret = ok(theme.cursor);
  const guide = ok(theme.indentGuide);
  if (sel) vars.push(`--sel: ${sel}`);
  if (caret) vars.push(`--caret: ${caret}`);
  if (guide) vars.push(`--guide: ${guide}`);
  if (vars.length) css.push(`.viewer { ${vars.join('; ')}; }`);
  const hl = ok(theme.lineHighlight);
  if (hl) css.push(`.viewer .row-line.cur { background: ${hl}; border-left-color: transparent; }`);
  const aln = ok(theme.activeLineNumber);
  if (aln) css.push(`.viewer .row-line.cur .gutter { color: ${aln}; }`);
  // editor.fontFamily (only plain font names get through), with the dashboard's monospace list as fallback.
  const fam = theme.fontFamily && /^[\w\s'",.-]{1,200}$/.test(theme.fontFamily) ? theme.fontFamily : '';
  // Android maps "Courier New" / generic families to a serif typewriter face, so those go; the dashboard's
  // own monospace list follows whatever VS Code fonts the tablet does have.
  const own = fam.split(',').map((f) => f.trim()).filter((f) => f && !/^['"]?(courier( new)?|monospace|serif|sans-serif)['"]?$/i.test(f));
  if (own.length) css.push(`.viewer .code { font-family: ${own.join(', ')}, var(--mono); }`);
  // The editor font's own files, served by the laptop (Android has no JetBrains Mono, Cascadia Code, ...).
  for (const f of theme.fontFaces ?? []) {
    if (!/^[\w\s.-]{1,80}$/.test(f.family) || !/^\/fonts\/\d{1,2}\/[\w%.-]{1,200}$/.test(f.url)) continue;
    if (!/^\d{3}( \d{3})?$/.test(f.weight) || (f.style !== 'normal' && f.style !== 'italic')) continue;
    css.push(`@font-face { font-family: '${f.family}'; src: url('${f.url}'); font-weight: ${f.weight}; font-style: ${f.style}; font-display: swap; }`);
  }
  // VS Code leaves ligatures off unless editor.fontLigatures is set; browsers turn them on by default.
  css.push(`.viewer .code { font-variant-ligatures: ${theme.fontLigatures ? 'normal' : 'none'}; font-feature-settings: ${theme.fontLigatures ? 'normal' : '"liga" 0, "calt" 0'}; }`);
  // Compact rows: VS Code's own font size and line height (automatic = 1.35 x font size, as on Windows).
  const size = typeof theme.fontSize === 'number' && theme.fontSize >= 6 && theme.fontSize <= 100 ? theme.fontSize : 0;
  if (size) {
    const lh = typeof theme.lineHeight === 'number' && theme.lineHeight >= size && theme.lineHeight <= 200 ? theme.lineHeight : Math.round(size * 1.35);
    // As a ratio (em), so the rows grow with the text when the tablet's system text size is larger
    // (the web view scales font sizes only); at 100% it is exactly lh px, as VS Code draws it.
    const r = +(lh / size).toFixed(6);
    css.push(`.viewer .code { font-size: ${size}px; line-height: ${r}; --line-h: ${r}em; }`);
  }
  for (const [kind, s] of Object.entries(theme.tokens) as Array<[TokenKind, NonNullable<CodeTheme['tokens'][TokenKind]>]>) {
    const rules = [`font-weight: ${s.bold ? 700 : 'normal'}`, `font-style: ${s.italic ? 'italic' : 'normal'}`];
    const c = ok(s.color);
    if (c) rules.push(`color: ${c}`);
    css.push(`.tk-${kind} { ${rules.join('; ')}; }`);
  }
  const el = document.createElement('style');
  el.id = STYLE_ID;
  el.textContent = css.join('\n');
  document.head.appendChild(el);
}
