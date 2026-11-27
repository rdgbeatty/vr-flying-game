import { STEP } from '../shared/flight.ts';
import { PROTOCOL_VERSION, readClientMessage, type ServerMessage } from '../shared/protocol.ts';
import { Room } from './room.ts';
import { HEADSET_REPORT_MIN_INTERVAL_MS, type FlightDiagnostics } from './headset-timing.ts';

const ROOM_GRACE_MS = 5 * 60_000;
const STEP_MS = STEP * 1000;
const SNAPSHOT_MS = 1000 / 20;
const MAX_CATCH_UP = 4;
export const TIMER_MS = 10;
export const MAX_MESSAGE_BYTES = 4096;

function randomHex(bytes: number) {
  const random = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(random, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

interface Connection {
  send: (message: string) => void;
  membership?: { room: Room; playerId: string };
  headset?: { id: string; nextReportAt: number; nextHeadlineAt: number };
}

export class RoomServer {
  private readonly rooms = new Map<string, Room>();
  private readonly connections = new Set<Connection>();
  private readonly diagnostics?: FlightDiagnostics;
  private readonly maxRooms: number;
  private last = performance.now();
  private carry = 0;
  private published = this.last;

  constructor(diagnostics?: FlightDiagnostics, maxRooms = 100) {
    this.diagnostics = diagnostics;
    this.maxRooms = maxRooms;
  }

  get hasRooms() { return this.rooms.size > 0; }

  resetClock() {
    this.last = this.published = performance.now();
    this.carry = 0;
  }

  connect(send: Connection['send']) {
    const connection: Connection = { send };
    this.connections.add(connection);
    return {
      receive: (text: string | null) => this.receive(connection, text),
      leave: () => {
        this.leave(connection);
        this.connections.delete(connection);
      },
      get joined() { return Boolean(connection.membership); },
    };
  }

  private leave(connection: Connection) {
    if (!connection.membership) return;
    const { room, playerId } = connection.membership;
    room.leave(playerId, performance.now());
    connection.membership = undefined;
  }

  private receive(connection: Connection, text: string | null) {
    const send = (message: ServerMessage) => connection.send(JSON.stringify(message));
    const error = (message: string) => send({ type: 'error', message });
    const message = text === null ? null : readClientMessage(text);
    if (!message) return error('Invalid message or protocol version.');
    const now = performance.now();
    if (message.type === 'ping') return send({ type: 'pong', sent: message.sent });
    if (message.type === 'leave') {
      this.leave(connection);
      return send({ type: 'left' });
    }
    if (message.type === 'create' || message.type === 'join') {
      if (connection.membership) return error('Leave the current room first.');
      let room: Room | undefined;
      if (message.type === 'create') {
        if (this.rooms.size >= this.maxRooms) return error('The server is at its room limit.');
        let code: string;
        do { code = randomHex(5).toUpperCase(); } while (this.rooms.has(code));
        room = new Room(code, message.layout, message.activity, message.intensity, message.assistedCrew);
        this.rooms.set(code, room);
      } else {
        room = this.rooms.get(message.code);
      }
      if (!room) return error('Room not found. Check the code or create a new room.');
      const playerId = crypto.randomUUID();
      if (!room.join(playerId)) return error('The room already has two players.');
      connection.membership = { room, playerId };
      send({ type: 'welcome', v: PROTOCOL_VERSION, playerId, code: room.code,
        ...(this.diagnostics ? { headsetLogging: true } : {}),
      });
      return send(room.snapshot());
    }
    if (message.type === 'headset-timing') {
      if (!this.diagnostics || !connection.membership) return;
      const { room, playerId } = connection.membership;
      const seat = room.players.get(playerId)?.seat;
      if (!seat) return;
      const headset = connection.headset ??= { id: randomHex(6), nextReportAt: 0, nextHeadlineAt: 0 };
      if (now < headset.nextReportAt) return;
      headset.nextReportAt = now + HEADSET_REPORT_MIN_INTERVAL_MS;
      const headline = now >= headset.nextHeadlineAt;
      if (headline) headset.nextHeadlineAt = now + 29_000;
      this.diagnostics.write(now, {
        headset: headset.id, layout: room.layout, mission: room.activity, seat: seat.role, players: room.players.size,
      }, message.report, headline);
      return;
    }
    if (!connection.membership) return error('Join a room first.');
    const { room, playerId } = connection.membership;
    const problem = room.handle(playerId, message, now);
    if (problem) error(problem);
  }

  advance() {
    const now = performance.now();
    const gap = now - this.last;
    const due = this.carry + gap;
    this.carry = Math.min(due, STEP_MS * MAX_CATCH_UP);
    this.diagnostics?.scheduler(now, gap, due - this.carry);
    this.last = now;
    for (const [code, room] of this.rooms) {
      if (room.emptySince !== null && now - room.emptySince > ROOM_GRACE_MS) this.rooms.delete(code);
    }
    for (; this.carry >= STEP_MS; this.carry -= STEP_MS) {
      for (const room of this.rooms.values()) room.step(now);
    }
    if (now - this.published < SNAPSHOT_MS) return;
    this.published += SNAPSHOT_MS * Math.floor((now - this.published) / SNAPSHOT_MS);
    const snapshots = new Map<Room, string>();
    for (const connection of this.connections) {
      const room = connection.membership?.room;
      if (!room) continue;
      let snapshot = snapshots.get(room);
      if (!snapshot) {
        snapshot = JSON.stringify(room.snapshot());
        snapshots.set(room, snapshot);
      }
      connection.send(snapshot);
    }
  }
}
