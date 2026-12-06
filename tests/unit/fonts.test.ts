import { describe, expect, it } from 'vitest';
import { matchFontFiles, splitFamilies } from '../../extension/src/editor/fonts';

const files = [
  'C:/Windows/Fonts/CascadiaCode.ttf', 'C:/Windows/Fonts/CascadiaCodeItalic.ttf', 'C:/Windows/Fonts/CascadiaCodePL.ttf',
  'C:/Windows/Fonts/CascadiaMono.ttf', 'C:/Windows/Fonts/consola.ttf', 'C:/Windows/Fonts/readme.txt',
  'C:/Fonts/JetBrainsMono-VariableFont_wght.ttf', 'C:/Fonts/JetBrainsMono-Italic-VariableFont_wght.ttf',
  'C:/Fonts/FiraCode-Regular.ttf', 'C:/Fonts/FiraCode-Bold.ttf',
];

describe('editor font files', () => {
  it('splits a CSS font list', () => {
    expect(splitFamilies(`'Cascadia Code', Consolas, "Courier New", monospace`)).toEqual(['Cascadia Code', 'Consolas', 'Courier New', 'monospace']);
  });
  it('finds Cascadia Code (regular + italic) but not Cascadia Code PL or Cascadia Mono', () => {
    expect(matchFontFiles('Cascadia Code', files)).toEqual([
      { family: 'Cascadia Code', file: files[0], weight: '100 900', style: 'normal' },
      { family: 'Cascadia Code', file: files[1], weight: '100 900', style: 'italic' },
    ]);
  });
  it('handles variable and static weight files', () => {
    expect(matchFontFiles('JetBrains Mono', files).map((f) => [f.weight, f.style])).toEqual([['100 900', 'normal'], ['100 900', 'italic']]);
    expect(matchFontFiles('Fira Code', files).map((f) => f.weight)).toEqual(['400', '700']);
    expect(matchFontFiles('Nope', files)).toEqual([]);
  });
});
