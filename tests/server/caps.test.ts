import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, Harness, RejectedError, startHarness } from '../helpers/server';

// Caps live in extension/src/server/companionServer.ts: 8 pending (unauthenticated) sockets, 4 authenticated.
const MAX_PENDING = 8;
const MAX_AUTHED = 4;

describe('ws: connection caps', () => {
  let h: Harness;
  beforeEach(async () => { h = await startHarness(); });
  afterEach(async () => { await h.stop(); });

  it('allows 8 pending sockets and refuses the 9th at the upgrade (503)', async () => {
    for (let i = 0; i < MAX_PENDING; i++) await h.connect();
    const ninth = new Client(h.port);
    h.clients.push(ninth);
    await expect(ninth.opened).rejects.toBeInstanceOf(RejectedError);
    expect(ninth.rejected).toBe(503);
    expect(h.server.connectionCount).toBe(0);
  });

  it('authenticated sockets do not count against the pending cap', async () => {
    const { token } = await h.pairToken();
    for (let i = 0; i < MAX_AUTHED; i++) await h.authed(token);
    for (let i = 0; i < MAX_PENDING; i++) await h.connect();
  });

  it('allows 4 authenticated sockets and refuses the 5th at auth (auth.failed + 4429)', async () => {
    const { token } = await h.pairToken();
    for (let i = 0; i < MAX_AUTHED; i++) await h.authed(token);
    expect(h.server.connectionCount).toBe(MAX_AUTHED);
    const fifth = await h.connect();
    fifth.send({ type: 'auth', token });
    const failed = await fifth.waitFor((m) => m.type === 'auth.failed');
    expect(failed.type).toBe('auth.failed');
    const closed = await fifth.waitClose();
    expect(closed.code).toBe(4429);
    expect(fifth.messages.some((m) => m.type === 'auth.ok')).toBe(false);
    expect(h.server.connectionCount).toBe(MAX_AUTHED);
  });

  it('a freed slot can be reused', async () => {
    const { token } = await h.pairToken();
    const first = await h.authed(token);
    for (let i = 1; i < MAX_AUTHED; i++) await h.authed(token);
    first.terminate();
    await first.waitClose();
    // allow the server to register the close
    for (let i = 0; i < 50 && h.server.connectionCount >= MAX_AUTHED; i++) await new Promise((r) => setTimeout(r, 20));
    const again = await h.connect();
    again.send({ type: 'auth', token });
    await again.waitFor((m) => m.type === 'auth.ok');
  });
});
