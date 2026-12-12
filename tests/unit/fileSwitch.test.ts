import { describe, expect, it } from 'vitest';
import { folderOf, placeOverTrigger, popoverWidth, staggerStep } from '../../dashboard/src/fileSwitch';

describe('file switcher helpers', () => {
  it('staggers 33 ms apart up to 10 rows, closer past that', () => {
    expect(staggerStep(1)).toBe(33);
    expect(staggerStep(10)).toBe(33);
    expect(staggerStep(40)).toBeCloseTo(16.5, 5);
    // the whole entrance of a long list stays short
    expect(staggerStep(100) * 99).toBeLessThan(1100);
  });

  it('takes the folder of a relative path', () => {
    expect(folderOf('lab_week5.py')).toBe('');
    expect(folderOf('fixtures/long-file.py')).toBe('fixtures');
    expect(folderOf('a/b/c.py')).toBe('a/b');
    expect(folderOf('C:\\Users\\x\\notes.py')).toBe('C:\\Users\\x');
    expect(folderOf('/abs.py')).toBe('');
  });

  it('sizes the list from the trigger, inside the screen', () => {
    expect(popoverWidth(150, 1280)).toBe(340);
    expect(popoverWidth(400, 1280)).toBe(440);
    expect(popoverWidth(900, 1280)).toBe(460);
    expect(popoverWidth(900, 400)).toBe(376);
  });

  // A9+ app area 1280 x 776; the trigger in the code card header: top edge at y 165, icon at x 28.
  const base = { anchorTop: 165, anchorLeft: 28, insetLeft: 19, width: 340, vw: 1280, vh: 776 };
  const ROW = 56; const LABEL = 38;
  const rowTop = (i: number) => LABEL + i * ROW;
  const content = (rows: number) => LABEL + rows * ROW + 6;

  it('puts the list top on the trigger top, icons in line, opening downwards', () => {
    for (const i of [0, 2, 5]) {
      const p = placeOverTrigger({ ...base, rowTop: rowTop(i), rowHeight: ROW, contentHeight: content(6) });
      expect(p.top).toBe(165); // whatever file is chosen
      expect(p.left + base.insetLeft).toBe(28);
      expect(p.height).toBe(content(6));
      expect(p.scrollTop).toBe(0);
    }
  });

  it('a long list ends at the bottom edge and scrolls the chosen row into view', () => {
    const p = placeOverTrigger({ ...base, rowTop: rowTop(0), rowHeight: ROW, contentHeight: content(40) });
    expect(p.top).toBe(165);
    expect(p.top + p.height).toBe(776 - 12);
    expect(p.scrollTop).toBe(0); // first row already in view
    const far = placeOverTrigger({ ...base, rowTop: rowTop(30), rowHeight: ROW, contentHeight: content(40) });
    expect(far.top).toBe(165);
    expect(far.scrollTop).toBeGreaterThan(0);
    expect(far.scrollTop).toBeLessThanOrEqual(content(40) - far.height); // the list really scrolls that far
    const rowOnScreen = far.top + rowTop(30) - far.scrollTop;
    expect(rowOnScreen).toBeGreaterThanOrEqual(far.top);
    expect(rowOnScreen + ROW).toBeLessThanOrEqual(far.top + far.height);
    const last = placeOverTrigger({ ...base, rowTop: rowTop(39), rowHeight: ROW, contentHeight: content(40) });
    expect(last.scrollTop).toBe(content(40) - last.height);
  });

  it('only moves up when not even 200 px fit below, and never leaves the screen', () => {
    const low = placeOverTrigger({ ...base, anchorTop: 700, rowTop: rowTop(0), rowHeight: ROW, contentHeight: content(6) });
    expect(low.top + low.height).toBeLessThanOrEqual(776 - 12);
    expect(low.height).toBe(200);
    const mid = placeOverTrigger({ ...base, anchorTop: 500, rowTop: rowTop(0), rowHeight: ROW, contentHeight: content(6) });
    expect(mid.top).toBe(500); // 264 px below is enough: stays on the trigger, rows scroll
    expect(mid.top + mid.height).toBe(776 - 12);
    expect(placeOverTrigger({ ...base, anchorTop: 2, rowTop: rowTop(0), rowHeight: ROW, contentHeight: content(6) }).top).toBe(12);
    const right = placeOverTrigger({ ...base, anchorLeft: 1270, rowTop: rowTop(0), rowHeight: ROW, contentHeight: content(6) });
    expect(right.left + 340).toBeLessThanOrEqual(1280 - 8);
  });
});
