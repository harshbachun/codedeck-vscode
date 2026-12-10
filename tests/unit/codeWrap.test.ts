// Wrapped-row maths for the code viewer (dashboard/src/codeWrap.ts).
import { describe, expect, it } from 'vitest';
import { columnsThatFit, wrapPos, wrapSegments } from '../../dashboard/src/codeWrap';

describe('wrapPos', () => {
  it('no wrapping: everything on row 0', () => expect(wrapPos(57, 0)).toEqual({ row: 0, col: 57 }));
  it('wraps by plain division', () => {
    expect(wrapPos(0, 40)).toEqual({ row: 0, col: 0 });
    expect(wrapPos(39, 40)).toEqual({ row: 0, col: 39 });
    expect(wrapPos(40, 40)).toEqual({ row: 1, col: 0 });
    expect(wrapPos(95, 40)).toEqual({ row: 2, col: 15 });
  });
  it('a caret at the end of a line that exactly fills its last row stays after the last character', () => {
    expect(wrapPos(80, 40, 80)).toEqual({ row: 1, col: 40 });
    expect(wrapPos(80, 40, 95)).toEqual({ row: 2, col: 0 }); // mid-line: start of the next row
    expect(wrapPos(0, 40, 0)).toEqual({ row: 0, col: 0 });
  });
});

describe('wrapSegments', () => {
  it('no wrapping: one rectangle', () => expect(wrapSegments(4, 20, 0)).toEqual([{ row: 0, left: 4, width: 16 }]));
  it('empty or reversed spans: nothing', () => {
    expect(wrapSegments(5, 5, 40)).toEqual([]);
    expect(wrapSegments(9, 5, 40)).toEqual([]);
  });
  it('splits a span across wrapped rows', () => {
    expect(wrapSegments(30, 95, 40)).toEqual([
      { row: 0, left: 30, width: 10 }, { row: 1, left: 0, width: 40 }, { row: 2, left: 0, width: 15 },
    ]);
  });
  it('a span inside one row stays one rectangle', () => expect(wrapSegments(42, 50, 40)).toEqual([{ row: 1, left: 2, width: 8 }]));
  it('handles a half-column caret-width span', () => expect(wrapSegments(12, 12.5, 40)).toEqual([{ row: 0, left: 12, width: 0.5 }]));
});

describe('columnsThatFit', () => {
  it('floors to whole columns', () => expect(columnsThatFit(400, 9)).toBe(44));
  it('tolerates sub-pixel rounding at an exact fit', () => expect(columnsThatFit(899.999, 9)).toBe(100));
  it('never returns less than 1, and 0 for unmeasured sizes', () => {
    expect(columnsThatFit(3, 9)).toBe(1);
    expect(columnsThatFit(0, 9)).toBe(0);
    expect(columnsThatFit(400, 0)).toBe(0);
  });
});
