// PC simulator only: pair this page by itself.
// The simulator (tests/sim) serves GET /__studio/api/pair-code, a fresh one-time pairing code for
// same-origin pages (the Design Studio already uses it). The real extension has no such route, and the
// tablet opens the dashboard on the PC's Wi-Fi address, so this only ever runs for a browser on this PC
// talking to the simulator. Anything unexpected (no route, HTML, a bad body, a network error) -> null.

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
export const SIM_PAIR_PATH = '/__studio/api/pair-code';
/** Query flag the tablet preview adds to its dashboard iframe (dashboard/studio/tablet.html). */
export const DEMO_PAIR_FLAG = 'demo-pair';

/**
 * Demo pairing (tablet preview on the PC simulator only): the page always starts on the pairing screen
 * and any 6-digit code typed in connects (the page swaps in a real one-time code from the simulator, so
 * the server's own check is unchanged). Needs the flag AND a loopback host; the tablet never has either.
 */
export function isDemoPairing(search: string, hostname: string): boolean {
  return isLoopbackHost(hostname) && new URLSearchParams(search).has(DEMO_PAIR_FLAG);
}

export function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK.has(hostname.toLowerCase());
}

/** A 6-digit code from the simulator, or null when this is not the simulator. */
export async function fetchSimPairCode(hostname: string, get: typeof fetch = fetch): Promise<string | null> {
  if (!isLoopbackHost(hostname)) return null;
  try {
    const res = await get(SIM_PAIR_PATH, { cache: 'no-store', credentials: 'same-origin' });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('application/json')) return null;
    const body = (await res.json()) as { code?: unknown };
    return typeof body.code === 'string' && /^\d{6}$/.test(body.code) ? body.code : null;
  } catch {
    return null;
  }
}
