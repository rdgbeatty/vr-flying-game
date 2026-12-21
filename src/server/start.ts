import { exportRuns, RUN_EXPORT_PATH } from './run-archive.ts';
import { existsSync, readFileSync } from 'node:fs';
import { createServer as httpServer, type RequestListener } from 'node:http';
import { createServer as httpsServer } from 'node:https';
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import sirv from 'sirv';
import { attachFlightServer } from './socket.ts';
import { HeadsetDiagnostics } from './headset-diagnostics.ts';
import { openLocalRunArchive } from './local-run-archive.ts';
import { openLocalProfiles } from './local-profiles.ts';

const { values } = parseArgs({ options: {
  host: { type: 'string', default: '0.0.0.0' }, port: { type: 'string', default: '8443' },
  cert: { type: 'string' }, key: { type: 'string' },
  'socket-only': { type: 'boolean' },
  'allowed-origin': { type: 'string' },
  'profiles-db': { type: 'string' },
  // For the browser regression, which buys aircraft and tools that would take many missions to earn.
  'starting-credits': { type: 'string', default: '0' },
  'run-archive-db': { type: 'string' },
} });
if (Boolean(values.cert) !== Boolean(values.key)) throw new Error('Pass both --cert and --key for HTTPS.');
const port = Number(values.port);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Use a port from 1 to 65535.');
const allowedOrigin = values['allowed-origin'];
if (allowedOrigin) {
  const url = new URL(allowedOrigin);
  if (url.protocol !== 'https:' || url.origin !== allowedOrigin) {
    throw new Error('Pass an HTTPS origin with no trailing slash to --allowed-origin.');
  }
}
const dist = resolve('dist');
const socketOnly = values['socket-only'];
if (!socketOnly && !existsSync(resolve(dist, 'index.html'))) throw new Error('Run npm run build before starting LAN play.');
const serve = socketOnly ? undefined : sirv(dist, { dev: true });
const diagnostics = new HeadsetDiagnostics(resolve('.iwsdk', 'diagnostics', `headsets-${port}.jsonl`));
const startingCredits = Number(values['starting-credits']);
if (!Number.isInteger(startingCredits) || startingCredits < 0) throw new Error('Pass a whole number to --starting-credits.');
const profileStore = openLocalProfiles(resolve(values['profiles-db'] ?? '.iwsdk/profiles/flight.sqlite'), startingCredits);
const runStore = openLocalRunArchive(resolve(values['run-archive-db'] ?? `.iwsdk/diagnostics/runs-${port}.sqlite`),
  (summary) => diagnostics.missionRun(summary));
const request: RequestListener = (req, res) => {
  const path = req.url?.split('?', 1)[0];
  if (req.method === 'GET' && (path === RUN_EXPORT_PATH || path?.startsWith(RUN_EXPORT_PATH + '/'))) {
    const request = new Request('http://localhost' + req.url, { headers: { Authorization: req.headers.authorization ?? '' } });
    void exportRuns(request, process.env.FLIGHT_RUN_EXPORT_TOKEN, runStore.archive.store).then(async (response) => {
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(await response.text());
    }).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    return;
  }
  if ((req.method === 'GET' || req.method === 'HEAD') && req.url === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end('{"status":"ok"}');
  }
  if (serve) return serve(req, res);
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
};
const server = values.cert && values.key
  ? httpsServer({ cert: readFileSync(values.cert), key: readFileSync(values.key) }, request)
  : httpServer(request);
const flight = attachFlightServer(server, diagnostics, allowedOrigin, profileStore.profiles, runStore.archive);
server.once('close', profileStore.close);
server.once('close', runStore.close);
function shutdown() {
  flight.close();
  server.close();
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
server.listen(port, values.host, () => {
  const scheme = values.cert ? 'https' : 'http';
  const host = values.host === '0.0.0.0' ? '<host-LAN-address>' : values.host;
  console.log(`Flight Sandbox at ${scheme}://${host}:${port}/`);
});
