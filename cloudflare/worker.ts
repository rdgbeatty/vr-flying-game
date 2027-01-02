import { exportRuns, missionRunLog, RunArchive, RunStore, RUN_EXPORT_PATH, type SqlDatabase } from '../src/server/run-archive.ts';
import { DurableObject } from 'cloudflare:workers';
import { SOCKET_PATH } from '../src/shared/protocol.ts';
import { HeadsetTiming } from '../src/server/headset-timing.ts';
import { MAX_MESSAGE_BYTES, RoomServer, TIMER_MS } from '../src/server/room-server.ts';
import { Profiles } from '../src/server/profiles.ts';

interface Env {
  ROOM_SERVER: DurableObjectNamespace<FlightRooms>;
  GAME_ORIGIN: string;
  FLIGHT_RUN_EXPORT_TOKEN?: string;
}

const MAX_ROOMS = 8;
const MAX_CONNECTIONS = 32;
type Connection = ReturnType<RoomServer['connect']>;

/**
 * What a socket keeps when the runtime hibernates this object, which it does after about ten seconds without a message
 * while no room is open. The client sees no disconnect, so it does not open its profile again.
 */
interface SavedConnection {
  joined: boolean;
  watchingGames: boolean;
  /** The profile's id, which is a hash of the recovery code. */
  profile?: string;
}

const saved = (socket: WebSocket) => socket.deserializeAttachment() as SavedConnection | null;

export default {
  fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === '/healthz' && (request.method === 'GET' || request.method === 'HEAD')) {
      const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
      return new Response(request.method === 'HEAD' ? null : '{"status":"ok"}', { headers });
    }
    if (path === RUN_EXPORT_PATH || path.startsWith(RUN_EXPORT_PATH + '/')) {
      if (!env.FLIGHT_RUN_EXPORT_TOKEN || request.method !== 'GET') return new Response(null, { status: 404 });
      return env.ROOM_SERVER.getByName('flight-rooms').fetch(request);
    }
    if (path !== SOCKET_PATH) return new Response('Not found', { status: 404 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('WebSocket upgrade required', { status: 426 });
    }
    if (request.headers.get('Origin') !== env.GAME_ORIGIN) {
      return new Response('Forbidden', { status: 403 });
    }
    return env.ROOM_SERVER.getByName('flight-rooms').fetch(request);
  },
} satisfies ExportedHandler<Env>;

export class FlightRooms extends DurableObject<Env> {
  private readonly database: SqlDatabase = {
    exec: (sql, ...args) => this.ctx.storage.sql.exec(sql, ...args).toArray(),
    transaction: (write) => this.ctx.storage.transactionSync(write),
  };
  private readonly archive = new RunArchive(new RunStore(this.database), (summary) => {
    console.info(missionRunLog(summary));
  });
  private readonly rooms = new RoomServer(new HeadsetTiming((report) => {
    console.info({ event: 'headset-timing', ...report });
  }), MAX_ROOMS, new Profiles(this.database), this.archive);
  private readonly connections = new Map<WebSocket, Connection>();
  /** What each socket last saved. */
  private readonly kept = new WeakMap<WebSocket, SavedConnection>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    let closed = 0, kept = 0;
    for (const socket of ctx.getWebSockets()) {
      // A room lives in memory. Ask clients to reconnect if the runtime replaced this instance.
      if (saved(socket)?.joined) {
        socket.close(1012, 'Room server restarted');
        closed++;
      } else {
        this.attachSocket(socket);
        kept++;
      }
    }
    // Workers Logs keeps no invocation outcomes, so this marks when the runtime replaced the instance.
    // A restart with players in rooms loses those rooms.
    console.info({ event: 'room-server-start', closedRoomSockets: closed, keptSockets: kept });
  }

  fetch(request: Request): Response | Promise<Response> {
    if (new URL(request.url).pathname !== SOCKET_PATH) {
      return exportRuns(request, this.env.FLIGHT_RUN_EXPORT_TOKEN, this.archive.store);
    }
    if (this.connections.size >= MAX_CONNECTIONS) {
      return new Response('Flight room server is busy', { status: 503 });
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    this.attachSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const connection = this.connections.get(socket);
    if (!connection) return;
    const pending = connection.receive(typeof message === 'string' && message.length <= MAX_MESSAGE_BYTES ? message : null);
    if (pending) await pending;
    this.save();
    if (this.rooms.hasRooms && this.timer === null) {
      this.rooms.resetClock();
      this.timer = setInterval(() => {
        try {
          this.rooms.advance();
          this.save();
        } catch (error) {
          console.error({ event: 'room-tick-error', message: String(error), stack: (error as Error)?.stack });
          throw error;
        }
        if (!this.rooms.hasRooms) {
          clearInterval(this.timer);
          this.timer = null;
        }
      }, TIMER_MS);
    }
  }

  webSocketClose(socket: WebSocket, code: number, reason: string) {
    this.detachSocket(socket);
    if (socket.readyState === WebSocket.CLOSED) return;
    if (code === 1005 || code === 1006) socket.close();
    else socket.close(code, reason);
  }

  webSocketError(socket: WebSocket) {
    this.detachSocket(socket);
    if (socket.readyState === WebSocket.OPEN) socket.close(1011, 'Connection error');
  }

  /** One player's message can change another's connection, such as the older window of the same player. */
  private save() {
    for (const [socket, { joined, watchingGames, profile }] of this.connections) {
      const last = this.kept.get(socket);
      if (last && last.joined === joined && last.watchingGames === watchingGames && last.profile === profile) continue;
      const next: SavedConnection = { joined, watchingGames, profile };
      this.kept.set(socket, next);
      socket.serializeAttachment(next);
    }
  }

  private attachSocket(socket: WebSocket) {
    const before = saved(socket);
    this.connections.set(socket, this.rooms.connect((message) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(message);
    }, before?.watchingGames, undefined, before?.profile));
  }

  private detachSocket(socket: WebSocket) {
    this.connections.get(socket)?.leave();
    this.connections.delete(socket);
  }
}
