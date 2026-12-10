// Spring easing for the tab highlight (dashboard/src/spring.ts).
import { describe, expect, it } from 'vitest';
import { appleSpring, springCurve } from '../../dashboard/src/spring';

describe('springCurve', () => {
  const c = springCurve(300, 30, 1); // Animate UI's tab spring

  it('starts at 0 and ends exactly at 1', () => {
    expect(c.points[0]).toBe(0);
    expect(c.points[c.points.length - 1]).toBe(1);
  });

  it('settles in a sensible time (about half a second)', () => {
    expect(c.durationMs).toBeGreaterThan(250);
    expect(c.durationMs).toBeLessThan(900);
  });

  it('is a valid CSS linear() easing with one point per sample', () => {
    expect(c.easing.startsWith('linear(0, ')).toBe(true);
    expect(c.easing.endsWith(', 1)')).toBe(true);
    expect(c.easing.split(',').length).toBe(c.points.length);
  });

  it('moves fast at first (steep start) and barely overshoots (damping 30 is near critical)', () => {
    expect(c.points[3]).toBeGreaterThan(0.2); // ~50 ms in
    expect(Math.max(...c.points)).toBeLessThan(1.02);
  });

  it('a stiffer spring settles sooner', () => {
    expect(springCurve(600, 45).durationMs).toBeLessThan(c.durationMs);
  });
});

describe('appleSpring + starting velocity', () => {
  it('damping ratio 1 at Animate UI speed: no overshoot', () => {
    const s = appleSpring(0.36, 1);
    expect(s.stiffness).toBeGreaterThan(290); expect(s.stiffness).toBeLessThan(320);
    expect(Math.max(...springCurve(s.stiffness, s.damping, s.mass).points)).toBeLessThanOrEqual(1.0005);
  });

  it('a lower damping ratio bounces', () => {
    const s = appleSpring(0.36, 0.6);
    expect(Math.max(...springCurve(s.stiffness, s.damping, s.mass).points)).toBeGreaterThan(1.05);
  });

  it('a move that starts already moving keeps that speed at first (no brick wall)', () => {
    const s = appleSpring(0.36, 1);
    const rest = springCurve(s.stiffness, s.damping, s.mass);
    const moving = springCurve(s.stiffness, s.damping, s.mass, { velocity: 6 }); // 6 progress/s
    expect(moving.points[1] - moving.points[0]).toBeGreaterThan(rest.points[1] - rest.points[0]);
    expect(moving.points[1]).toBeCloseTo(6 / 60, 1); // ~one frame at 6 progress/s
    expect(moving.points[moving.points.length - 1]).toBe(1);
  });

  it('starting velocity away from the target dips below 0 first, then still ends at 1', () => {
    const s = appleSpring(0.36, 1);
    const back = springCurve(s.stiffness, s.damping, s.mass, { velocity: -4 });
    expect(Math.min(...back.points)).toBeLessThan(0);
    expect(back.points[back.points.length - 1]).toBe(1);
  });
});
