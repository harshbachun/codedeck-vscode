// PC simulator only: a tiny listener whose only job is to send the browser preview pane to the
// tablet-framed preview. The pane can only open a server's origin (no path), so the tablet-sim-alt
// launch config points it at this port (SIM_PREVIEW_PORT) and this answers every request with a
// redirect to http://<same host>:<SIM_PORT>/__studio/tablet.html. Keeping the host the pane used
// (localhost or 127.0.0.1) keeps the dashboard's saved pairing on one origin.
import http from 'node:http';

const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1']);
export const TABLET_PREVIEW_PATH = '/__studio/tablet.html';

/** Where to send a request, or null to refuse it (only loopback host names are accepted). */
export function previewLocation(hostHeader: string | undefined, simPort: number): string | null {
  const name = (hostHeader ?? '').replace(/:\d+$/, '').toLowerCase();
  if (!LOOPBACK_NAMES.has(name)) return null;
  return `http://${name}:${simPort}${TABLET_PREVIEW_PATH}`;
}

export function startPreviewRedirect(port: number, simPort: number): http.Server {
  const srv = http.createServer((req, res) => {
    const to = previewLocation(req.headers.host, simPort);
    if (!to) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Forbidden'); return; }
    res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' });
    res.end();
  });
  srv.listen(port, '127.0.0.1');
  return srv;
}
