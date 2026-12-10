// System-bar colour reading (dashboard/src/systemBars.ts).
import { describe, expect, it } from 'vitest';
import { cssColorToHex, opaqueBackground } from '../../dashboard/src/systemBars';

describe('cssColorToHex', () => {
  it('reads opaque rgb/rgba as #rrggbb', () => {
    expect(cssColorToHex('rgb(28, 28, 30)')).toBe('#1c1c1e');
    expect(cssColorToHex('rgba(0, 0, 0, 1)')).toBe('#000000');
    expect(cssColorToHex('rgb(255 255 255)')).toBe('#ffffff');
    expect(cssColorToHex('rgb(10 20 30 / 100%)')).toBe('#0a141e');
  });
  it('treats anything see-through or unreadable as no colour', () => {
    expect(cssColorToHex('rgba(0, 0, 0, 0)')).toBeNull();
    expect(cssColorToHex('rgba(28, 28, 30, 0.8)')).toBeNull();
    expect(cssColorToHex('transparent')).toBeNull();
    expect(cssColorToHex('red')).toBeNull();
    expect(cssColorToHex('rgb(1,2,3); background:url(x)')).toBeNull();
  });
});

describe('opaqueBackground', () => {
  const tree = () => {
    const root = { parentElement: null, bg: 'rgb(0, 0, 0)' };
    const mid = { parentElement: root, bg: 'rgba(0, 0, 0, 0)' };
    const leaf = { parentElement: mid, bg: 'rgba(255, 0, 0, 0.5)' };
    return { root, mid, leaf };
  };
  const bgOf = (e: Element) => (e as unknown as { bg: string }).bg;
  it('blends see-through layers over the first opaque background beneath them', () => {
    const { leaf } = tree(); // 50% red over transparent over black
    expect(opaqueBackground(leaf as unknown as Element, bgOf)).toBe('#800000');
  });
  it('an opaque element is its own colour', () => {
    expect(opaqueBackground({ parentElement: null, bg: 'rgb(24, 24, 26)' } as unknown as Element, bgOf)).toBe('#18181a');
  });
  it('null when nothing is painted', () => {
    expect(opaqueBackground(null, bgOf)).toBeNull();
    expect(opaqueBackground({ parentElement: null, bg: 'transparent' } as unknown as Element, bgOf)).toBeNull();
  });
});
