// Simulator-only self-pairing (dashboard/src/simPair.ts).
import { describe, expect, it, vi } from 'vitest';
import { fetchSimPairCode, isLoopbackHost, SIM_PAIR_PATH } from '../../dashboard/src/simPair';

const reply = (status: number, body: string, type = 'application/json; charset=utf-8') =>
  vi.fn(async () => new Response(body, { status, headers: { 'Content-Type': type } })) as unknown as typeof fetch;

describe('isLoopbackHost', () => {
  it('only this PC', () => {
    for (const h of ['127.0.0.1', 'localhost', 'LOCALHOST', '[::1]']) expect(isLoopbackHost(h)).toBe(true);
    for (const h of ['192.168.1.20', '10.0.0.5', 'example.com', '127.0.0.1.evil.test', '']) expect(isLoopbackHost(h)).toBe(false);
  });
});

describe('fetchSimPairCode', () => {
  it('returns the simulator code, asking the same origin without caching', async () => {
    const get = reply(200, '{"code":"123456"}');
    expect(await fetchSimPairCode('localhost', get)).toBe('123456');
    expect(get).toHaveBeenCalledWith(SIM_PAIR_PATH, expect.objectContaining({ cache: 'no-store', credentials: 'same-origin' }));
  });
  it('never asks when the page is on the Wi-Fi address (the tablet)', async () => {
    const get = reply(200, '{"code":"123456"}');
    expect(await fetchSimPairCode('192.168.1.20', get)).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });
  it('the real extension (no route, or an HTML page) gives null', async () => {
    expect(await fetchSimPairCode('127.0.0.1', reply(404, 'Not found', 'text/plain'))).toBeNull();
    expect(await fetchSimPairCode('127.0.0.1', reply(200, '<!doctype html>', 'text/html'))).toBeNull();
    expect(await fetchSimPairCode('127.0.0.1', reply(403, 'Forbidden', 'text/plain'))).toBeNull();
  });
  it('rejects bad bodies and network errors', async () => {
    for (const b of ['{"code":"12345"}', '{"code":123456}', '{"code":"12a456"}', '{}', 'not json']) {
      expect(await fetchSimPairCode('localhost', reply(200, b))).toBeNull();
    }
    const boom = vi.fn(async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    expect(await fetchSimPairCode('localhost', boom)).toBeNull();
  });
});
