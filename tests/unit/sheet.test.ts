// Output sheet maths (dashboard/src/sheet.ts): where releases land and how edges resist.
import { describe, expect, it } from 'vitest';
import { DETENTS, pickDetent, planSheetMove, projectMomentum, rubberband, SHEET_CLOSE_MS, SHEET_OPEN_MS } from '../../dashboard/src/sheet';

const H = { closed: 75, medium: 240, large: 568 }; // measured at 1280x800

describe('projectMomentum', () => {
  it('is zero at rest and scales linearly with velocity', () => {
    expect(projectMomentum(0)).toBe(0);
    expect(projectMomentum(1000)).toBeCloseTo(99, 5); // 0.99 / 0.01
    expect(projectMomentum(-2000)).toBeCloseTo(-198, 5);
  });
});

describe('rubberband', () => {
  it('never exceeds its dimension, however far the finger goes', () => {
    for (const o of [1, 10, 100, 1000, 1e6]) expect(rubberband(o, 16)).toBeLessThan(16);
    expect(rubberband(1e6, 96)).toBeLessThan(96);
  });
  it('gives less the further past the edge (each extra px moves the sheet less)', () => {
    const a = rubberband(20, 96); const b = rubberband(40, 96) - a; const c = rubberband(60, 96) - rubberband(40, 96);
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(c);
  });
  it('is zero at the edge and keeps its sign', () => {
    expect(rubberband(0, 96)).toBe(0);
    expect(rubberband(-50, 96)).toBeLessThan(0);
  });
});

describe('pickDetent', () => {
  it('at rest, picks the nearest height', () => {
    expect(pickDetent(80, 0, H)).toBe('closed');
    expect(pickDetent(195, 0, H)).toBe('medium');
    expect(pickDetent(500, 0, H)).toBe('large');
  });
  it('a flick carries on in its direction (velocity beats distance)', () => {
    expect(pickDetent(110, 1500, H)).toBe('medium'); // just above closed, flicked up
    expect(pickDetent(260, 3000, H)).toBe('large'); // near medium, flicked hard up
    expect(pickDetent(500, -3000, H)).toBe('medium'); // near large, flicked hard down
    expect(pickDetent(240, -2500, H)).toBe('closed');
  });
  it('a gentle drift does not jump a detent', () => {
    expect(pickDetent(240, 200, H)).toBe('medium');
    expect(pickDetent(240, -200, H)).toBe('medium');
  });
  it('always returns one of the detents, even for extreme or odd input', () => {
    for (const [h, v] of [[-1e6, 0], [1e6, 0], [240, 1e9], [240, -1e9], [240, Number.NaN]] as const) {
      expect(DETENTS).toContain(pickDetent(h, v, H));
    }
  });
});

describe('planSheetMove (transform-only sheet moves)', () => {
  it('opening: full new height at once, slides up from the old position, 500 ms', () => {
    const m = planSheetMove(75, 233);
    expect(m).toEqual({ height: 233, fromOffset: 158, toOffset: 0, durationMs: SHEET_OPEN_MS, coverDuring: 75, instant: false });
  });

  it('closing: keeps the old height so nothing is cut off, slides down, and is faster than opening', () => {
    const m = planSheetMove(233, 75);
    expect(m).toEqual({ height: 233, fromOffset: 0, toOffset: 158, durationMs: SHEET_CLOSE_MS, coverDuring: 75, instant: false });
    expect(SHEET_CLOSE_MS).toBeLessThan(SHEET_OPEN_MS);
  });

  it('interrupted mid-move: starts from the height on screen now', () => {
    const m = planSheetMove(150, 75); // was opening, now closing from 150 px
    expect(m.fromOffset).toBe(0);
    expect(m.toOffset).toBe(75);
    expect(m.height).toBe(150);
  });

  it('the content area only ever gives the sheet the smaller of the two heights while it moves', () => {
    for (const [a, b] of [[75, 233], [233, 75], [233, 600], [600, 233]]) expect(planSheetMove(a, b).coverDuring).toBe(Math.min(a, b));
  });

  it('keyboard, reduced motion and no-op moves are instant and end at the target', () => {
    for (const m of [planSheetMove(75, 233, { instant: true }), planSheetMove(75, 233, { reducedMotion: true }), planSheetMove(233, 233.4)]) {
      expect(m.instant).toBe(true);
      expect(m.durationMs).toBe(0);
    }
    expect(planSheetMove(75, 233, { instant: true }).coverDuring).toBe(233);
  });
});
