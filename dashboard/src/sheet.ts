// Output sheet maths (pure, unit-tested): detents, momentum projection and rubber-banding.
// Formulas from emilkowalski/skills apple-design (Designing Fluid Interfaces, WWDC 2018).

export type Detent = 'closed' | 'medium' | 'large';
export const DETENTS: readonly Detent[] = ['closed', 'medium', 'large'];

/** Where a fling comes to rest (apple-design: exponential decay; 0.99 = a snappy sheet). */
export function projectMomentum(velocityPxPerS: number, decelerationRate = 0.99): number {
  return ((velocityPxPerS / 1000) * decelerationRate) / (1 - decelerationRate);
}

/** Resistance past a boundary: the further past, the less the sheet follows. */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

/** Detent nearest to where the release is heading (current height + projected momentum). */
export function pickDetent(height: number, velocityPxPerS: number, heights: Record<Detent, number>): Detent {
  const projected = height + projectMomentum(velocityPxPerS);
  let best: Detent = 'closed';
  for (const d of DETENTS) if (Math.abs(heights[d] - projected) < Math.abs(heights[best] - projected)) best = d;
  return best;
}
