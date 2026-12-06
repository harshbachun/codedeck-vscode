// Galaxy Tab A9+ performance choices in the built-in theme (shared/src/design/themes.ts).
import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME_ID, THEME_BY_ID, designToCss, newDesign } from '../../shared/src/design';
import { compositeOver } from '../../shared/src/design/values';

describe('built-in tablet theme', () => {
  const t = THEME_BY_ID.get(DEFAULT_THEME_ID)!;
  it('bars are solid and unblurred (nothing scrolls behind them)', () => {
    expect(t.tokens['material.blur']).toBe('0px');
    expect(designToCss(newDesign('a', 'A', DEFAULT_THEME_ID, 1))).not.toContain('backdrop-filter');
  });
  it('the solid bar colour is exactly what the translucent bar looked like over the background', () => {
    expect(t.tokens['color.bar']).toBe(compositeOver('#1c1c1ed9', t.tokens['color.bg']!));
  });
});
