// Exact VS Code colours sent by the extension: palette classes and keeping lines aligned through edits.
import { HEX_COLOR_RE, type PaintLine, type TextChange } from '../../shared/src';

const STYLE_ID = 'vscode-paint';
let lastPalette = '';

/** One CSS class per palette colour (.p0, .p1, ...), so rows only carry class names. */
export function applyPalette(palette: readonly string[]): void {
  const key = palette.join(',');
  if (key === lastPalette) return;
  lastPalette = key;
  let el = document.getElementById(STYLE_ID);
  if (!el) {
    el = document.createElement('style');
    el.id = STYLE_ID;
    document.head.appendChild(el);
  }
  el.textContent = palette.map((c, i) => (HEX_COLOR_RE.test(c) ? `.p${i}{color:${c}}` : '')).join('\n');
}

/**
 * Moves painted lines through text edits (ranges refer to the text before the edit). Edited lines keep
 * their old colours, new lines are unpainted, until the next paint arrives a few milliseconds later.
 */
export function shiftPaint(paint: ReadonlyArray<PaintLine | undefined>, changes: readonly TextChange[]): Array<PaintLine | undefined> {
  const out = paint.slice();
  const sorted = [...changes].sort((a, b) => b.startLine - a.startLine || b.startCharacter - a.startCharacter);
  for (const c of sorted) {
    const added = c.text.split(/\r\n|\n/).length;
    const removed = c.endLine - c.startLine + 1;
    const keep = out[c.startLine];
    const fill: Array<PaintLine | undefined> = new Array(added).fill(undefined);
    fill[0] = keep;
    out.splice(c.startLine, removed, ...fill);
  }
  return out;
}

/** A run of text with its palette colour and font style bits (1 italic, 2 bold, 4 underline, 8 strikethrough). */
export interface Run { text: string; color: number; font: number }

/** Cuts a line's text into runs; text past the painted length gets colour -1 (the editor foreground). */
export function paintRuns(text: string, line: PaintLine): Run[] {
  const out: Run[] = [];
  let pos = 0;
  for (let i = 0; i + 2 < line.length && pos < text.length; i += 3) {
    const len = line[i];
    out.push({ text: text.slice(pos, pos + len), color: line[i + 1], font: line[i + 2] });
    pos += len;
  }
  if (pos < text.length) out.push({ text: text.slice(pos), color: -1, font: 0 });
  return out;
}

export function runClass(r: Run): string | undefined {
  let c = r.color >= 0 ? `p${r.color}` : '';
  if (r.font & 1) c += ' fi';
  if (r.font & 2) c += ' fb';
  if (r.font & 4) c += ' fu';
  if (r.font & 8) c += ' fs';
  return c.trim() || undefined;
}
