// Pure helpers of the open-file switcher (FileSwitcher.tsx), unit-tested.

/** Stagger step between rows: 33 ms, closer past 10 rows (33 x sqrt(10 / rows)) so a long list doesn't wait. */
export function staggerStep(rows: number): number {
  return rows > 10 ? 33 * Math.sqrt(10 / rows) : 33;
}

/** The folder part of a relative path ("" for a file at the workspace root). */
export function folderOf(relativePath: string): string {
  const i = Math.max(relativePath.lastIndexOf('/'), relativePath.lastIndexOf('\\'));
  return i > 0 ? relativePath.slice(0, i) : '';
}

/** Popover width: a little wider than the trigger, 340 to 460 px, never wider than the screen allows. */
export function popoverWidth(triggerWidth: number, vw: number, edge = 12): number {
  return Math.min(Math.max(triggerWidth + 40, 340), 460, vw - edge * 2);
}

export interface PlaceInput {
  /** Screen y of the trigger's top edge, and screen x of the trigger's file icon. */
  anchorTop: number;
  anchorLeft: number;
  /** From the popover's left edge to its rows' file icon. */
  insetLeft: number;
  /** The chosen row: its top (from the popover's top, list scrolled to the top) and height. */
  rowTop: number;
  rowHeight: number;
  /** Natural height of the whole popover (label + every row + hint). */
  contentHeight: number;
  width: number;
  vw: number;
  vh: number;
  /** Margin from the bottom of the screen (default 12). */
  edge?: number;
  /** Margin from the sides (default 8: the code card's own inset is 12, so the icons still line up). */
  edgeX?: number;
}

/**
 * Lays the list over the trigger: its top edge on the trigger's top edge (covering the file name), its
 * rows' icons in line with the trigger's icon, opening downwards. When the screen below is too short it
 * ends at the edge and the rows scroll, scrolled so the chosen row is in view; it only moves up when
 * even a 200 px list would not fit below. Always kept inside the screen.
 */
export function placeOverTrigger(o: PlaceInput): { left: number; top: number; height: number; scrollTop: number } {
  const edge = o.edge ?? 12;
  const minH = Math.min(o.contentHeight, 200); // never a sliver
  let top = Math.max(o.anchorTop, edge);
  if (top + minH > o.vh - edge) top = Math.max(o.vh - edge - minH, edge);
  const height = Math.floor(Math.min(o.contentHeight, o.vh - edge - top));
  const maxScroll = Math.max(0, Math.floor(o.contentHeight - height));
  // The chosen row is in view (with the list's 6 px bottom padding), centred if it has to scroll.
  const hidden = o.rowTop + o.rowHeight + 6 > height;
  const scrollTop = hidden ? Math.min(Math.max(Math.round(o.rowTop + o.rowHeight / 2 - height / 2), 0), maxScroll) : 0;
  const edgeX = o.edgeX ?? 8;
  const left = Math.min(Math.max(o.anchorLeft - o.insetLeft, edgeX), o.vw - edgeX - o.width);
  return { left: Math.round(left), top: Math.round(top), height, scrollTop };
}
