// The prototype skill's picker (PICKER.md). Markup, class names and CSS (studio.css) are verbatim; only the
// rendering syntax is React. data-position="top" because the canvas bottom is occupied by the output drawer.
// No replay button and no divider: the variants are static comparisons.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export function Picker({ names, current, onSelect }: { names: readonly string[]; current: number; onSelect: (i: number) => void }) {
  const picker = useRef<HTMLElement>(null);
  const highlight = useRef<HTMLSpanElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const [ready, setReady] = useState(false);

  const moveHighlight = () => {
    const el = items.current[current]; const hl = highlight.current;
    if (!el || !hl) return;
    hl.style.width = `${el.offsetWidth}px`;
    hl.style.transform = `translateX(${el.offsetLeft}px)`;
  };

  // Refs + a layout effect for the highlight measurement.
  useLayoutEffect(moveHighlight, [current, names]);
  useEffect(() => {
    window.addEventListener('resize', moveHighlight);
    return () => window.removeEventListener('resize', moveHighlight);
  });
  // Enable the slide only after first paint, so load doesn't animate.
  useEffect(() => {
    let a = requestAnimationFrame(() => { a = requestAnimationFrame(() => setReady(true)); });
    return () => cancelAnimationFrame(a);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const num = parseInt(e.key, 10);
      if (num >= 1 && num <= names.length) onSelect(num - 1);
      else if (e.key === 'ArrowRight') onSelect((current + 1) % names.length);
      else if (e.key === 'ArrowLeft') onSelect((current - 1 + names.length) % names.length);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [current, names.length, onSelect]);

  return (
    <nav className="proto-picker" data-position="top" data-ready={ready ? '' : undefined} aria-label="Prototype variants" ref={picker}>
      <span className="proto-picker-highlight" aria-hidden="true" ref={highlight}></span>
      {names.map((n, i) => (
        <button key={n} type="button" className="proto-picker-item" ref={(el) => { items.current[i] = el; }}
          data-active={i === current ? '' : undefined} aria-current={i === current ? 'true' : undefined} onClick={() => onSelect(i)}>{n}</button>
      ))}
    </nav>
  );
}
