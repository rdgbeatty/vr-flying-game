import type { RunArchive } from './run-archive.ts';
import type { EventEmitter } from 'node:events';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { SOCKET_PATH } from '../shared/protocol.ts';
import type { HeadsetDiagnostics } from './headset-diagnostics.ts';
import { MAX_MESSAGE_BYTES, RoomServer, TIMER_MS } from './room-server.ts';
import type { Profiles } from './profiles.ts';

export function attachFlightServer(server: EventEmitter, diagnostics?: HeadsetDiagnostics, allowedOrigin?: string, profiles?: Profiles, archive?: RunArchive) {
  const rooms = new RoomServer(diagnostics, undefined, profiles, archive);
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  const alive = new WeakSet<WebSocket>();

  server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (request.url !== SOCKET_PATH) return;
    // Avoid accepting browser connections initiated by a different site.
    const origin = request.headers.origin;
    if (origin && origin !== allowedOrigin) {
      let allowed = false;
      try { allowed = new URL(origin).host === request.headers.host; } catch { /* reject malformed origins */ }
      if (!allowed) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        return;
      }
    }
    sockets.handleUpgrade(request, socket, head, (ws) => sockets.emit('connection', ws));
  });

  sockets.on('connection', (socket) => {
    const canSend = () => socket.readyState === WebSocket.OPEN && socket.bufferedAmount < 64_000;
    const connection = rooms.connect((message) => {
      if (canSend()) socket.send(message);
    }, false, canSend);
    alive.add(socket);
    socket.on('pong', () => { alive.add(socket); });
    socket.on('error', () => socket.terminate());
    socket.on('close', connection.leave);
    socket.on('message', (raw, binary) => connection.receive(binary ? null : raw.toString()));
  });

  const tick = setInterval(() => rooms.advance(), TIMER_MS);
  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) {
      if (alive.delete(socket)) socket.ping();
      else socket.terminate();
    }
  }, 2000);

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    clearInterval(tick);
    clearInterval(heartbeat);
    for (const socket of sockets.clients) socket.terminate();
    sockets.close();
    rooms.close();
    diagnostics?.close();
  }
  server.once('close', close);
  return { close, rooms };
}
