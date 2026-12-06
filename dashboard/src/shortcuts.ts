// Hardware keyboard shortcuts (Apple HIG, Designing for iPadOS: support an attached keyboard).
// Keys follow VS Code where it has one, so they feel familiar on the laptop and the tablet.
// Cmd works as Ctrl, for keyboards that have it. Keys are matched by physical position (e.code),
// so the bracket keys work on any layout.
import { useEffect, useRef } from 'react';
import type { EditCommand } from '../../shared/src';

export type Shortcut = EditCommand | 'run' | 'stop' | 'output';

interface Def { label: string; aria: string; code: string; ctrl: boolean; shift: boolean; alt?: string; repeat: boolean; inField: boolean }

// inField: still works while typing in a text box (the others belong to the box's own text there).
// repeat: holding the key down repeats it.
export const SHORTCUTS: Readonly<Record<Shortcut, Def>> = {
  save:       { label: 'Ctrl+S',       aria: 'Control+S',       code: 'KeyS',         ctrl: true,  shift: false, repeat: false, inField: true },
  undo:       { label: 'Ctrl+Z',       aria: 'Control+Z',       code: 'KeyZ',         ctrl: true,  shift: false, repeat: true,  inField: false },
  redo:       { label: 'Ctrl+Shift+Z', aria: 'Control+Shift+Z', code: 'KeyZ',         ctrl: true,  shift: true,  alt: 'KeyY', repeat: true, inField: false },
  outdent:    { label: 'Ctrl+[',       aria: 'Control+[',       code: 'BracketLeft',  ctrl: true,  shift: false, repeat: true,  inField: false },
  indent:     { label: 'Ctrl+]',       aria: 'Control+]',       code: 'BracketRight', ctrl: true,  shift: false, repeat: true,  inField: false },
  nextField:  { label: 'Ctrl+.',       aria: 'Control+.',       code: 'Period',       ctrl: true,  shift: false, repeat: true,  inField: false },
  deleteLine: { label: 'Ctrl+Shift+K', aria: 'Control+Shift+K', code: 'KeyK',         ctrl: true,  shift: true,  repeat: false, inField: false },
  run:        { label: 'F5',           aria: 'F5',              code: 'F5',           ctrl: false, shift: false, repeat: false, inField: true },
  stop:       { label: 'Shift+F5',     aria: 'Shift+F5',        code: 'F5',           ctrl: false, shift: true,  repeat: false, inField: true },
  output:     { label: 'Ctrl+J',       aria: 'Control+J',       code: 'KeyJ',         ctrl: true,  shift: false, repeat: false, inField: true },
};

export interface KeyLike { code: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; repeat: boolean }

/** True when the key goes to a text box (its own undo, brackets and so on). */
export function isTextField(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return false;
  return !!el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
}

/** Which shortcut a key press is, or null. Pure, so it is unit-tested. Key repeat is left to the caller. */
export function matchShortcut(e: KeyLike, inField: boolean): Shortcut | null {
  if (e.altKey) return null;
  const ctrl = e.ctrlKey || e.metaKey;
  for (const name of Object.keys(SHORTCUTS) as Shortcut[]) {
    const d = SHORTCUTS[name];
    if (d.ctrl !== ctrl) continue;
    // Ctrl+Y is the other common Redo; it has no Shift.
    const main = e.code === d.code && d.shift === e.shiftKey;
    const other = !!d.alt && e.code === d.alt && !e.shiftKey;
    if (!main && !other) continue;
    if (inField && !d.inField) return null;
    return name;
  }
  return null;
}

/**
 * Listens for the given shortcuts while the component is shown. `handle` runs for each match; the
 * browser's own action for that key (Save page, Reload, Downloads) is always blocked.
 */
export function useShortcuts(names: readonly Shortcut[], handle: (s: Shortcut) => void): void {
  const ref = useRef(handle);
  ref.current = handle;
  const key = names.join();
  useEffect(() => {
    const own = new Set(key.split(','));
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const s = matchShortcut(e, isTextField(e.target));
      if (!s || !own.has(s)) return;
      e.preventDefault();
      if (e.repeat && !SHORTCUTS[s].repeat) return; // held down: once only
      ref.current(s);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [key]);
}
