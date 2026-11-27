import { existsSync, readFileSync } from 'node:fs';
import { createServer as httpServer, type RequestListener } from 'node:http';
import { createServer as httpsServer } from 'node:https';
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import sirv from 'sirv';
import { attachFlightServer } from './socket.ts';
import { HeadsetDiagnostics } from './headset-diagnostics.ts';
import { openLocalProfiles } from './local-profiles.ts';

const { values } = parseArgs({ options: {
  host: { type: 'string', default: '0.0.0.0' }, port: { type: 'string', default: '8443' },
  cert: { type: 'string' }, key: { type: 'string' },
  'socket-only': { type: 'boolean' },
  'allowed-origin': { type: 'string' },
  'profiles-db': { type: 'string' },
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
const request: RequestListener = (req, res) => {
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
const profileStore = openLocalProfiles(resolve(values['profiles-db'] ?? '.iwsdk/profiles/flight.sqlite'));
attachFlightServer(server, new HeadsetDiagnostics(resolve('.iwsdk', 'diagnostics', `headsets-${port}.jsonl`)), allowedOrigin, profileStore.profiles);
server.once('close', profileStore.close);
server.listen(port, values.host, () => {
  const scheme = values.cert ? 'https' : 'http';
  const host = values.host === '0.0.0.0' ? '<host-LAN-address>' : values.host;
  console.log(`Flight Sandbox at ${scheme}://${host}:${port}/`);
});
