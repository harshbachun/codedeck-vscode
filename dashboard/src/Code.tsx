// Code display: highlighted text for previews, and the tappable code viewer.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import type { PaintLine, PreviewStop } from '../../shared/src';
import { highlightLines, type Tok } from './highlight';
import type { AppState } from './client';
import { useAction, useEditability } from './edit';
import { StatusLine, folderName } from './ui';
import { paintRuns, runClass } from './paint';
import { columnsThatFit, wrapPos, wrapSegments } from './codeWrap';
import { CodeHeader } from './CodeHeader';

/** Exact VS Code colours for one line; falls back to the local highlighter until the line is painted. */
function Painted({ text, paint, toks }: { text: string; paint: PaintLine | undefined; toks: Tok[] }) {
  if (!paint) return <Toks toks={toks} />;
  if (text.length === 0) return <>{'\n'}</>;
  return <>{paintRuns(text, paint).map((r, i) => {
    const c = runClass(r);
    return c ? <span key={i} className={c}>{r.text}</span> : r.text;
  })}</>;
}

/** Visual column of a character (tabs expand to the next tab stop). */
function visualCol(text: string, ch: number, tabSize: number): number {
  let col = 0;
  for (let i = 0; i < ch && i < text.length; i++) col = text[i] === '\t' ? col + tabSize - (col % tabSize) : col + 1;
  return col + Math.max(0, ch - text.length);
}

function leadingCols(text: string, tabSize: number): number {
  let i = 0;
  while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i++;
  return visualCol(text, i, tabSize);
}

/** Indent guides per line, as VS Code draws them (blank lines take the smaller indent of their neighbours). */
function indentGuides(lines: readonly string[], tabSize: number): number[] {
  const n = lines.length;
  const own = lines.map((l) => (l.trim() === '' ? -1 : Math.floor(leadingCols(l, tabSize) / tabSize)));
  const out = new Array<number>(n).fill(0);
  let prev = 0;
  for (let i = 0; i < n; i++) { if (own[i] >= 0) prev = own[i]; out[i] = own[i] >= 0 ? own[i] : prev; }
  let next = 0;
  for (let i = n - 1; i >= 0; i--) { if (own[i] >= 0) next = own[i]; else out[i] = Math.min(out[i], next); }
  return out;
}

function Toks({ toks }: { toks: Tok[] }) {
  if (toks.length === 0) return <>{'\n'}</>;
  return <>{toks.map((t, i) => (t.kind === 'plain' ? t.text : <span key={i} className={`tk-${t.kind}`}>{t.text}</span>))}</>;
}

/** One preview line with markers (caret = where the cursor lands, numbers = later tab stops). */
function MarkedLine({ toks, marks }: { toks: Tok[]; marks: { ch: number; n: number }[] }) {
  const out: ReactNode[] = [];
  const pending = [...marks].sort((a, b) => a.ch - b.ch);
  let pos = 0;
  let key = 0;
  const flushMarks = (upTo: number) => {
    while (pending.length > 0 && pending[0].ch <= upTo) {
      const m = pending.shift()!;
      out.push(m.n === 1
        ? <span key={`m${key++}`} className="caret" title="Cursor lands here" />
        : <span key={`m${key++}`} className="stop-mark" title={`Next field ${m.n - 1}`}>{m.n}</span>);
    }
  };
  for (const t of toks) {
    let rest = t.text;
    while (rest.length > 0) {
      flushMarks(pos);
      const next = pending[0];
      const take = next && next.ch < pos + rest.length ? next.ch - pos : rest.length;
      const piece = rest.slice(0, take);
      out.push(t.kind === 'plain' ? piece : <span key={`t${key++}`} className={`tk-${t.kind}`}>{piece}</span>);
      pos += take;
      rest = rest.slice(take);
    }
  }
  flushMarks(Infinity);
  if (toks.length === 0 && out.length === 0) out.push('\n');
  return <>{out}</>;
}

/** Highlighted, whitespace-exact text (used for previews). `stops` are in visit order; the first is the cursor. */
export function CodeText({ lines, stops }: { lines: readonly string[]; stops?: readonly PreviewStop[] }) {
  const toks = useMemo(() => highlightLines(lines), [lines]);
  return (
    <pre className="code-pre">
      {toks.map((t, i) => {
        const marks = (stops ?? []).map((s, idx) => ({ ...s, n: idx + 1 })).filter((s) => s.line === i).map((s) => ({ ch: s.character, n: s.n }));
        return <div key={i} className="code-line"><MarkedLine toks={t} marks={marks} /></div>;
      })}
    </pre>
  );
}

interface RowProps {
  n: number; text: string; toks: Tok[]; paint: PaintLine | undefined; cursor: boolean;
  /** Visual column of the caret on this line, or -1. */
  caret: number;
  /** Selected visual columns on this line [selFrom, selTo); selTo -1 = to the end of the line; selFrom -1 = none. */
  selFrom: number; selTo: number;
  guides: number; tabSize: number;
  /** Columns per wrapped row, or 0 when lines do not wrap. */
  wrapCols: number;
  onTap: (n: number) => void;
}

const Row = memo(function Row(props: RowProps) {
  const { n, text, onTap, tabSize } = props;
  const width = visualCol(text, text.length, tabSize);
  return (
    <div
      className={props.cursor ? 'row-line cur' : 'row-line'} data-line={n} role="button" tabIndex={0}
      aria-label={`Line ${n + 1}: ${text.trim() === '' ? 'blank' : text}, move cursor here`}
      aria-current={props.cursor ? 'true' : undefined}
      onClick={() => onTap(n)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTap(n); } }}
    >
      <span className="gutter" aria-hidden="true">{n + 1}</span>
      <span className="text" aria-hidden="true">
        {Array.from({ length: props.guides }, (_, k) => <i key={`g${k}`} className="guide" style={{ left: `${k * tabSize}ch` }} />)}
        {props.selFrom >= 0 && wrapSegments(props.selFrom, props.selFrom + Math.max(0.5, (props.selTo < 0 ? width + 1 : props.selTo) - props.selFrom), props.wrapCols)
          .map((g) => <i key={`s${g.row}`} className="sel" style={{ left: `${g.left}ch`, width: `${g.width}ch`, ...rowBox(g.row, props.wrapCols) }} />)}
        <span className="txt"><Painted text={text} paint={props.paint} toks={props.toks} /></span>
        {props.caret >= 0 && (() => {
          const p = wrapPos(props.caret, props.wrapCols, width);
          return <i className="caret-bar" style={{ left: `${p.col}ch`, ...rowBox(p.row, props.wrapCols) }} />;
        })()}
      </span>
    </div>
  );
});

/** With wrapping, a mark covers one wrapped row (top/height in lines) instead of the whole line. */
function rowBox(row: number, wrapCols: number): CSSProperties {
  return wrapCols > 0 ? { top: `calc(${row} * var(--line-h))`, bottom: 'auto', height: 'var(--line-h)' } : {};
}

const WRAP_KEY = 'tabletCompanion.wrap';
const readWrap = () => { try { return localStorage.getItem(WRAP_KEY) === '1'; } catch { return false; } };

/** Columns that fit on one wrapped row of the viewer (0 while wrap is off). Re-measured on resize and text size. */
function useWrapColumns(box: RefObject<HTMLDivElement | null>, wrap: boolean, fileKey: string | undefined): number {
  const [cols, setCols] = useState(0);
  useLayoutEffect(() => {
    const b = box.current;
    if (!wrap || !b) { setCols(0); return; }
    // A ruler of 100 characters in the code font stays in the viewer while wrap is on: its width changes
    // when the web font arrives or the text size / theme font size changes, and that re-measures too
    // (measuring once with the fallback font gave one column too many, so the caret drifted per row).
    const ruler = document.createElement('span');
    ruler.textContent = '0'.repeat(100);
    ruler.setAttribute('aria-hidden', 'true');
    ruler.style.cssText = 'position:absolute;top:0;left:0;visibility:hidden;white-space:pre;pointer-events:none';
    b.appendChild(ruler);
    const measure = () => {
      const text = b.querySelector<HTMLElement>('.row-line .text');
      if (!text) return;
      const ch = ruler.getBoundingClientRect().width / 100;
      const cs = getComputedStyle(text);
      const inner = text.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      setCols(columnsThatFit(inner, ch));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(b);
    ro.observe(ruler);
    void document.fonts?.ready.then(measure);
    return () => { ro.disconnect(); ruler.remove(); };
  }, [box, wrap, fileKey]);
  return cols;
}

/** Key for a highlighted line: equal keys mean identical spans. */
function tokKey(toks: Tok[]): string {
  let k = '';
  for (const t of toks) k += t.kind + '\u0001' + t.text + '\u0002';
  return k;
}

/**
 * Re-highlights the whole file (string and parameter state can carry across lines), but hands
 * unchanged lines their previous token arrays, so the memoised rows skip re-rendering. Typing one
 * character then re-renders one row instead of every row in the file.
 */
function useStableTokens(lines: string[]): Tok[][] {
  const cache = useRef(new Map<string, Tok[]>());
  return useMemo(() => {
    const next = new Map<string, Tok[]>();
    const out = highlightLines(lines).map((t) => {
      const k = tokKey(t);
      const same = next.get(k) ?? cache.current.get(k) ?? t;
      next.set(k, same);
      return same;
    });
    cache.current = next;
    return out;
  }, [lines]);
}

export function CodeViewer({ state }: { state: AppState }) {
  const e = useEditability(state);
  const { status, run } = useAction();
  const toks = useStableTokens(state.lines);
  const ed = state.editor;
  const cursorLine = ed ? Math.min(ed.cursor.line, state.lines.length - 1) : -1;
  const tabSize = ed?.indent.tabSize ?? 4;
  const guides = useMemo(() => indentGuides(state.lines, tabSize), [state.lines, tabSize]);
  const box = useRef<HTMLDivElement>(null);
  const [wrap, setWrapState] = useState(readWrap);
  const setWrap = (on: boolean) => { setWrapState(on); try { localStorage.setItem(WRAP_KEY, on ? '1' : '0'); } catch { /* ignore */ } };
  const wrapCols = useWrapColumns(box, wrap, ed?.uri);

  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>(`[data-line="${cursorLine}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [cursorLine, ed?.uri]);

  // Follow VS Code's scrolling: the line at the top of the laptop editor goes to the top here too.
  const topLine = ed?.topLine;
  useEffect(() => {
    const b = box.current;
    if (!b || topLine === undefined) return;
    const el = b.querySelector<HTMLElement>(`[data-line="${topLine}"]`);
    if (el) b.scrollTop = el.offsetTop - b.offsetTop - (parseFloat(getComputedStyle(b).paddingTop) || 0);
  }, [state.viewTick, topLine, ed?.uri]);

  // Selection, in visual columns per line.
  const sel = useMemo(() => {
    if (!ed) return null;
    const a = ed.anchor ?? ed.cursor;
    const c = ed.cursor;
    if (a.line === c.line && a.character === c.character) return null;
    const [s, e] = a.line < c.line || (a.line === c.line && a.character < c.character) ? [a, c] : [c, a];
    return { s, e };
  }, [ed]);

  // One tap handler for the life of the viewer (reads the latest state through a ref), so rows stay memoised.
  const latest = useRef({ ed, canTap: state.conn === 'connected' && !!ed, run });
  latest.current = { ed, canTap: state.conn === 'connected' && !!ed, run };
  const tap = useCallback((n: number) => {
    const { ed: cur, canTap, run: go } = latest.current;
    if (!canTap || !cur) return;
    void go({ type: 'cursor.set', target: { uri: cur.uri, version: cur.version }, line: n });
  }, []);

  if (!ed) {
    const msg = state.conn === 'connected' || state.conn === 'reconnecting'
      ? 'No editor open in VS Code. Open a Python file to see it here.'
      : 'Waiting for VS Code...';
    return <div className="viewer empty-state"><p className="big" title={state.workspace ?? undefined}>{state.workspace ? folderName(state.workspace) : 'Tablet Companion'}</p><p>{msg}</p></div>;
  }

  return (
    <div className={`viewer${state.conn === 'connected' ? '' : ' dim'}${wrap ? ' wrap' : ''}`}>
      <CodeHeader path={ed.relativePath} lines={state.lines} truncated={!!ed.truncated} wrap={wrap} onWrap={setWrap} dirty={ed.isDirty}
        files={state.files} uri={ed.uri} workspace={state.workspace} connected={state.conn === 'connected'} />
      {!e.ok && e.ed && e.ed.languageId !== 'python' && (
        <div className="viewer-banner warn">
          Not a Python file: <b>{ed.relativePath}</b> (language: {ed.languageId}). Structures and statements are disabled.
        </div>
      )}
      {ed.truncated && <div className="viewer-banner warn">File too large: showing the first part only.</div>}
      <div className="code" ref={box} role="group" aria-label={`Code of ${ed.relativePath}`}>
        {toks.map((t, i) => {
          const text = state.lines[i] ?? '';
          let selFrom = -1; let selTo = -1;
          if (sel && i >= sel.s.line && i <= sel.e.line) {
            selFrom = i === sel.s.line ? visualCol(text, sel.s.character, tabSize) : 0;
            selTo = i === sel.e.line ? visualCol(text, sel.e.character, tabSize) : -1;
            if (selTo === selFrom) selFrom = -1;
          }
          return (
            <Row
              key={i} n={i} text={text} toks={t} paint={state.paint?.[i]} cursor={i === cursorLine}
              caret={i === cursorLine && ed ? visualCol(text, ed.cursor.character, tabSize) : -1}
              selFrom={selFrom} selTo={selTo} guides={guides[i] ?? 0} tabSize={tabSize} wrapCols={wrapCols} onTap={tap}
            />
          );
        })}
      </div>
      <div className="viewer-foot"><StatusLine status={status} /></div>
    </div>
  );
}
