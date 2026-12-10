// Line wrapping for the code viewer (pure, unit-tested). With wrap on, every line breaks at exactly
// `cols` visual columns (monospace text, `white-space: break-spaces; word-break: break-all`), so a
// visual column maps to a row and a column by plain division, and the caret, selection and indent
// guides (positioned in `ch`) can be placed on the right wrapped row.

/**
 * Where visual column `col` sits when lines wrap at `cols` (cols <= 0: no wrapping). `lineEnd` = the
 * line's own width: a caret at the very end of a line that exactly fills its last row stays after the
 * last character (as VS Code shows it), not at the start of an empty row below.
 */
export function wrapPos(col: number, cols: number, lineEnd = -1): { row: number; col: number } {
  if (cols <= 0) return { row: 0, col };
  if (col > 0 && col === lineEnd && col % cols === 0) return { row: col / cols - 1, col: cols };
  return { row: Math.floor(col / cols), col: col % cols };
}

/** The selected span [from, to) as one rectangle per wrapped row (left/width in columns). */
export function wrapSegments(from: number, to: number, cols: number): { row: number; left: number; width: number }[] {
  if (to <= from) return [];
  if (cols <= 0) return [{ row: 0, left: from, width: to - from }];
  const out: { row: number; left: number; width: number }[] = [];
  let c = from;
  while (c < to) {
    const row = Math.floor(c / cols);
    const end = Math.min(to, (row + 1) * cols);
    out.push({ row, left: c - row * cols, width: end - c });
    c = end;
  }
  return out;
}

/** How many columns fit in `widthPx` of text `chPx` wide each (a hair of slack for sub-pixel widths). */
export function columnsThatFit(widthPx: number, chPx: number): number {
  if (!(chPx > 0) || !(widthPx > 0)) return 0;
  return Math.max(1, Math.floor((widthPx + 0.01) / chPx));
}
