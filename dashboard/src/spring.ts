// A spring as a CSS easing (pure, unit-tested). Samples spring physics into a CSS `linear()` curve, so
// a move runs as a plain Web Animation on the compositor with no animation library. The tab highlight
// uses Apple's critically damped spring at Animate UI's speed (TabRibbon.tsx).

export interface SpringCurve {
  /** ms until the spring has settled (within `restDelta` of the end and nearly still). */
  durationMs: number;
  /** CSS easing: `linear(0, 0.12, ..., 1)` sampled evenly over the duration. */
  easing: string;
  /** progress values (0 = start, 1 = end) at each sample. */
  points: number[];
}

/**
 * Apple's designer parameters (Designing Fluid Interfaces, WWDC 2018) as physics: `response` is roughly
 * the time in seconds to reach the target, `dampingRatio` 1 = no overshoot, < 1 = bounce.
 */
export function appleSpring(response: number, dampingRatio = 1, mass = 1): { stiffness: number; damping: number; mass: number } {
  const stiffness = mass * (2 * Math.PI / response) ** 2;
  return { stiffness, damping: 2 * dampingRatio * Math.sqrt(stiffness * mass), mass };
}

/**
 * Progress of a spring from 0 to 1, sampled every `stepMs` until it settles. `velocity` is the
 * starting speed in progress per second (Apple's relative velocity: px/s divided by the px to go),
 * so an interrupted move carries on at the speed it already had instead of starting from rest.
 */
export function springCurve(stiffness = 300, damping = 30, mass = 1, opts: { stepMs?: number; restDelta?: number; maxMs?: number; velocity?: number } = {}): SpringCurve {
  const step = opts.stepMs ?? 1000 / 60;
  const restDelta = opts.restDelta ?? 0.001;
  const maxMs = opts.maxMs ?? 2000;
  const dt = 1 / 1000; // 1 ms physics steps (x is progress, v is progress per second)
  let x = 0; let v = opts.velocity ?? 0; let t = 0; let nextSample = 0;
  const points: number[] = [];
  for (;;) {
    if (t >= nextSample - 1e-9) { points.push(x); nextSample += step; }
    const settled = Math.abs(1 - x) < restDelta && Math.abs(v) < restDelta * 10;
    if ((settled && t > 0) || t >= maxMs) break;
    const a = (-stiffness * (x - 1) - damping * v) / mass; // semi-implicit Euler
    v += a * dt; x += v * dt; t += 1;
  }
  points[points.length - 1] = 1;
  const round = (n: number) => +n.toFixed(4);
  return { durationMs: Math.round((points.length - 1) * step), easing: `linear(${points.map(round).join(', ')})`, points };
}
