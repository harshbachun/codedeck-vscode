// The tool ribbon and the Edit tab share one command list (dashboard/src/edit.ts).
import { describe, expect, it } from 'vitest';
import { EDIT_COMMANDS } from '../../shared/src';
import { EDIT_BUTTONS, EDIT_LABEL } from '../../dashboard/src/edit';
import { COMPONENTS } from '../../shared/src/design/components';
import { MATERIAL_SELECTORS } from '../../shared/src/design/css';

describe('edit buttons', () => {
  it('cover every protocol edit command exactly once', () => {
    const cmds = EDIT_BUTTONS.map((b) => b.cmd);
    expect(new Set(cmds).size).toBe(cmds.length);
    expect([...cmds].sort()).toEqual([...EDIT_COMMANDS].sort());
  });
  it('every command has a short, non-empty label', () => {
    for (const b of EDIT_BUTTONS) {
      expect(EDIT_LABEL[b.cmd]).toBe(b.label);
      expect(b.label.length).toBeGreaterThan(0);
      expect(b.label.length).toBeLessThanOrEqual(12);
    }
  });
  it('the ribbon is in the design registry and uses the bar material', () => {
    const ribbon = COMPONENTS.find((c) => c.id === 'ribbon');
    expect(ribbon).toMatchObject({ parent: 'app', kind: 'bar', selector: '.ribbon' });
    expect(COMPONENTS.find((c) => c.selector === '.rib-btn')?.parent).toBe('ribbon');
    expect(MATERIAL_SELECTORS).toContain('.ribbon');
  });
});
