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

/** Open and close timing (emil-design-eng: exits a little faster than entrances; both on the iOS sheet curve). */
export const SHEET_OPEN_MS = 500;
export const SHEET_CLOSE_MS = 350;

export interface SheetMove {
  /** px height the sheet has during the move: the larger of the two, so nothing is cut off on the way. */
  height: number;
  /** translateY at the start and the end of the move (px; 0 = the whole height is on screen). */
  fromOffset: number;
  toOffset: number;
  durationMs: number;
  /** px the content area leaves free for the sheet during the move: the smaller of the two, so the
   *  content only ever resizes underneath the sheet (once at the start, once at the end; never per frame). */
  coverDuring: number;
  /** true: jump straight to `to` (keyboard, reduced motion, or nothing to move). */
  instant: boolean;
}

/**
 * How the sheet gets from the height on screen now (`from`, which may be mid-move) to a detent's
 * height (`to`), moving only `transform` (animation-performance: composite-only).
 */
export function planSheetMove(from: number, to: number, opts: { instant?: boolean; reducedMotion?: boolean } = {}): SheetMove {
  const height = Math.max(from, to);
  const instant = !!opts.instant || !!opts.reducedMotion || Math.abs(from - to) < 1;
  return {
    height,
    fromOffset: height - from,
    toOffset: height - to,
    durationMs: instant ? 0 : to < from ? SHEET_CLOSE_MS : SHEET_OPEN_MS,
    coverDuring: instant ? to : Math.min(from, to),
    instant,
  };
}
