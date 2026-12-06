// The simulator's preview-pane redirect (tests/sim/previewRedirect.ts).
import { describe, expect, it } from 'vitest';
import { previewLocation } from '../sim/previewRedirect';

describe('previewLocation', () => {
  it('sends the pane to the tablet frame on the same host name', () => {
    expect(previewLocation('localhost:47713', 47712)).toBe('http://localhost:47712/__studio/tablet.html');
    expect(previewLocation('127.0.0.1:47713', 47712)).toBe('http://127.0.0.1:47712/__studio/tablet.html');
  });
  it('refuses anything that is not this PC', () => {
    for (const h of [undefined, '', 'evil.test:47713', '192.168.1.5:47713', 'localhost.evil.test']) expect(previewLocation(h, 47712)).toBeNull();
  });
});
