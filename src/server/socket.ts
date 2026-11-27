import type { EventEmitter } from 'node:events';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { randomBytes, randomUUID } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import { STEP } from '../shared/flight.ts';
import { PROTOCOL_VERSION, readClientMessage, SOCKET_PATH } from '../shared/protocol.ts';
import type { ServerMessage } from '../shared/protocol.ts';
import { Room } from './room.ts';
import { HEADSET_REPORT_MIN_INTERVAL_MS, type HeadsetDiagnostics } from './headset-diagnostics.ts';

const ROOM_GRACE_MS = 5 * 60_000;
const MAX_ROOMS = 100;
const STEP_MS = STEP * 1000;
const SNAPSHOT_MS = 1000 / 20;
const MAX_CATCH_UP = 4;

interface Connection {
  socket: WebSocket;
  membership?: { room: Room; playerId: string };
  alive: boolean;
  headset?: { id: string; nextReportAt: number; nextHeadlineAt: number };
}

export function attachFlightServer(server: EventEmitter, diagnostics?: HeadsetDiagnostics, allowedOrigin?: string) {
  const rooms = new Map<string, Room>();
  const connections = new Set<Connection>();
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 4096 });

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

  function send(connection: Connection, message: ServerMessage | string) {
    const { socket } = connection;
    if (socket.readyState === WebSocket.OPEN && socket.bufferedAmount < 64_000) {
      socket.send(typeof message === 'string' ? message : JSON.stringify(message));
    }
  }

  function leave(connection: Connection) {
    if (!connection.membership) return;
    const { room, playerId } = connection.membership;
    room.leave(playerId, performance.now());
    connection.membership = undefined;
  }

  sockets.on('connection', (socket) => {
    const connection: Connection = { socket, alive: true };
    connections.add(connection);
    const error = (message: string) => send(connection, { type: 'error', message });
    socket.on('pong', () => { connection.alive = true; });
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      leave(connection);
      connections.delete(connection);
    });
    socket.on('message', (raw, binary) => {
      const message = binary ? null : readClientMessage(raw.toString());
      if (!message) return error('Invalid message or protocol version.');
      const now = performance.now();
      if (message.type === 'ping') return send(connection, { type: 'pong', sent: message.sent });
      if (message.type === 'leave') {
        leave(connection);
        return send(connection, { type: 'left' });
      }
      if (message.type === 'create' || message.type === 'join') {
        if (connection.membership) return error('Leave the current room first.');
        let room: Room | undefined;
        if (message.type === 'create') {
          if (rooms.size >= MAX_ROOMS) return error('The server is at its room limit.');
          let code: string;
          do { code = randomBytes(5).toString('hex').toUpperCase(); } while (rooms.has(code));
          room = new Room(code, message.layout, message.activity, message.intensity, message.assistedCrew);
          rooms.set(code, room);
        } else {
          room = rooms.get(message.code);
        }
        if (!room) return error('Room not found. Check the code or create a new room.');
        const playerId = randomUUID();
        if (!room.join(playerId)) return error('The room already has two players.');
        connection.membership = { room, playerId };
        send(connection, { type: 'welcome', v: PROTOCOL_VERSION, playerId, code: room.code,
          ...(diagnostics ? { headsetLogging: true } : {}),
        });
        return send(connection, room.snapshot());
      }
      if (message.type === 'headset-timing') {
        if (!diagnostics || !connection.membership) return;
        const { room, playerId } = connection.membership;
        const seat = room.players.get(playerId)?.seat;
        if (!seat) return;
        const headset = connection.headset ??= { id: randomBytes(6).toString('hex'), nextReportAt: 0, nextHeadlineAt: 0 };
        if (now < headset.nextReportAt) return;
        headset.nextReportAt = now + HEADSET_REPORT_MIN_INTERVAL_MS;
        const headline = now >= headset.nextHeadlineAt;
        if (headline) headset.nextHeadlineAt = now + 29_000;
        diagnostics.write(now, {
          headset: headset.id, layout: room.layout, mission: room.activity, seat: seat.role, players: room.players.size,
        }, message.report, headline);
        return;
      }
      if (!connection.membership) return error('Join a room first.');
      const { room, playerId } = connection.membership;
      const problem = room.handle(playerId, message, now);
      if (problem) error(problem);
    });
  });

  let last = performance.now();
  let carry = 0;
  let published = last;
  const tick = setInterval(() => {
    const now = performance.now();
    const gap = now - last;
    const due = carry + gap;
    carry = Math.min(due, STEP_MS * MAX_CATCH_UP);
    diagnostics?.scheduler(now, gap, due - carry);
    last = now;
    for (const [code, room] of rooms) {
      if (room.emptySince !== null && now - room.emptySince > ROOM_GRACE_MS) rooms.delete(code);
    }
    for (; carry >= STEP_MS; carry -= STEP_MS) {
      for (const room of rooms.values()) room.step(now);
    }
    if (now - published >= SNAPSHOT_MS) {
      published += SNAPSHOT_MS * Math.floor((now - published) / SNAPSHOT_MS);
      const snapshots = new Map<Room, string>();
      for (const connection of connections) {
        const room = connection.membership?.room;
        if (!room) continue;
        let snapshot = snapshots.get(room);
        if (!snapshot) {
          snapshot = JSON.stringify(room.snapshot());
          snapshots.set(room, snapshot);
        }
        send(connection, snapshot);
      }
    }
  }, 10);
  const heartbeat = setInterval(() => {
    for (const connection of connections) {
      if (!connection.alive) {
        leave(connection);
        connection.socket.terminate();
      } else {
        connection.alive = false;
        connection.socket.ping();
      }
    }
  }, 2000);

  function close() {
    clearInterval(tick);
    clearInterval(heartbeat);
    for (const connection of connections) connection.socket.terminate();
    sockets.close();
    diagnostics?.close();
  }
  server.once('close', close);
  return { close };
}
