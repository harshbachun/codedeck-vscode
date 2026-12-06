// Hardware keyboard shortcuts (dashboard/src/shortcuts.ts).
import { describe, expect, it } from 'vitest';
import { EDIT_COMMANDS } from '../../shared/src';
import { matchShortcut, SHORTCUTS, type KeyLike, type Shortcut } from '../../dashboard/src/shortcuts';

const key = (code: string, mods: Partial<KeyLike> = {}): KeyLike =>
  ({ code, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, repeat: false, ...mods });
const ctrl = (code: string, mods: Partial<KeyLike> = {}) => key(code, { ctrlKey: true, ...mods });

describe('matchShortcut', () => {
  it('every editor command has a shortcut', () => {
    for (const c of EDIT_COMMANDS) expect(SHORTCUTS[c], c).toBeDefined();
  });

  it('no two shortcuts share a key', () => {
    const seen = new Map<string, Shortcut>();
    for (const [name, d] of Object.entries(SHORTCUTS) as [Shortcut, (typeof SHORTCUTS)[Shortcut]][]) {
      for (const code of [d.code, d.alt].filter(Boolean)) {
        const id = `${d.ctrl}|${code === d.alt ? false : d.shift}|${code}`;
        expect(seen.get(id), `${name} clashes with ${seen.get(id)}`).toBeUndefined();
        seen.set(id, name);
      }
    }
  });

  it.each<[KeyLike, Shortcut]>([
    [ctrl('KeyS'), 'save'],
    [ctrl('KeyZ'), 'undo'],
    [ctrl('KeyZ', { shiftKey: true }), 'redo'],
    [ctrl('KeyY'), 'redo'],
    [ctrl('BracketLeft'), 'outdent'],
    [ctrl('BracketRight'), 'indent'],
    [ctrl('Period'), 'nextField'],
    [ctrl('KeyK', { shiftKey: true }), 'deleteLine'],
    [key('F5'), 'run'],
    [key('F5', { shiftKey: true }), 'stop'],
    [ctrl('KeyJ'), 'output'],
  ])('%o is %s', (e, want) => {
    expect(matchShortcut(e, false)).toBe(want);
  });

  it('Cmd works like Ctrl', () => {
    expect(matchShortcut(key('KeyS', { metaKey: true }), false)).toBe('save');
  });

  it('ignores plain typing, Alt and wrong modifiers', () => {
    expect(matchShortcut(key('KeyS'), false)).toBeNull();
    expect(matchShortcut(ctrl('KeyS', { altKey: true }), false)).toBeNull();
    expect(matchShortcut(ctrl('KeyK'), false)).toBeNull(); // Delete line needs Shift
    expect(matchShortcut(ctrl('KeyY', { shiftKey: true }), false)).toBeNull();
    expect(matchShortcut(ctrl('F5'), false)).toBeNull();
  });

  it('in a text box, the box keeps its own undo, brackets and so on', () => {
    for (const k of [ctrl('KeyZ'), ctrl('KeyY'), ctrl('BracketRight'), ctrl('BracketLeft'), ctrl('Period'), ctrl('KeyK', { shiftKey: true })]) {
      expect(matchShortcut(k, true)).toBeNull();
    }
    expect(matchShortcut(ctrl('KeyS'), true)).toBe('save');
    expect(matchShortcut(key('F5'), true)).toBe('run');
    expect(matchShortcut(ctrl('KeyJ'), true)).toBe('output');
  });

  it('only repeatable commands repeat when held', () => {
    expect(SHORTCUTS.undo.repeat).toBe(true);
    expect(SHORTCUTS.indent.repeat).toBe(true);
    for (const s of ['save', 'deleteLine', 'run', 'stop', 'output'] as Shortcut[]) expect(SHORTCUTS[s].repeat, s).toBe(false);
  });
});
