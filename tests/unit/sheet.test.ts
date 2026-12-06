// Output sheet maths (dashboard/src/sheet.ts): where releases land and how edges resist.
import { describe, expect, it } from 'vitest';
import { DETENTS, pickDetent, projectMomentum, rubberband } from '../../dashboard/src/sheet';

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
