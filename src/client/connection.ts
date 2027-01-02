import { PROTOCOL_VERSION, SOCKET_PATH } from '../shared/protocol.ts';
import type { ClientMessage, ServerMessage } from '../shared/protocol.ts';
import { publicSocketUrl } from '../shared/socket-url.ts';

type Message<T = ClientMessage> = T extends ClientMessage ? Omit<T, 'v'> : never;

/** Hearing nothing for this long means the connection is gone. */
const SILENCE_MS = 4500;
/** A gap this long between frames means this page froze, so the server's messages may still be waiting to be read. */
const FREEZE_MS = 1000;
/** Time after a freeze to read them. */
const CATCH_UP_MS = 2000;

export class FlightConnection {
  socket?: WebSocket;
  online = false;
  rtt: number | null = null;
  private nextPing = 0;
  private lastHeard = 0;
  private lastFrame = 0;
  private stopped = false;
  private timer?: number;

  private readonly receive: (message: ServerMessage) => void;
  private readonly changed: (online: boolean) => void;

  constructor(receive: (message: ServerMessage) => void, changed: (online: boolean) => void) {
    this.receive = receive;
    this.changed = changed;
  }

  /** Another window has the player. This one stays away until `connect`. */
  disconnect() {
    this.stopped = true;
    if (this.socket) this.lose(this.socket);
  }

  connect() {
    this.stopped = false;
    // Frames stop in a hidden page, and the server gives up the place of a player it has not heard from.
    this.timer ??= window.setInterval(() => this.service(performance.now()), 1000);
    if (this.socket) return;
    const configured = import.meta.env.VITE_FLIGHT_SOCKET_URL;
    const url = configured ? publicSocketUrl(configured) : new URL(SOCKET_PATH, location.href);
    if (!configured) url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = this.socket = new WebSocket(url);
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.online = true;
      this.lastHeard = performance.now();
      this.changed(true);
    };
    socket.onmessage = (event) => {
      if (this.socket !== socket) return;
      this.lastHeard = performance.now();
      const message = JSON.parse(event.data) as ServerMessage;
      if (message.type === 'pong') this.rtt = this.lastHeard - message.sent;
      else this.receive(message);
    };
    socket.onclose = () => this.lose(socket);
    socket.onerror = () => this.lose(socket);
  }

  private lose(socket: WebSocket) {
    if (this.socket !== socket) return;
    this.socket = undefined;
    this.online = false;
    this.rtt = null;
    socket.close();
    this.changed(false);
    window.setTimeout(() => { if (!this.stopped) this.connect(); }, 1200);
  }

  service(now: number) {
    if (now - this.lastFrame > FREEZE_MS) this.lastHeard = Math.max(this.lastHeard, now - SILENCE_MS + CATCH_UP_MS);
    this.lastFrame = now;
    const socket = this.socket;
    if (!this.online || !socket) return;
    if (now - this.lastHeard > SILENCE_MS) {
      this.lose(socket);
    } else if (now >= this.nextPing) {
      this.nextPing = now + 1000;
      this.send({ type: 'ping', sent: now });
    }
  }

  send(message: Message) {
    const socket = this.socket;
    if (socket?.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > 16_384) {
      if (message.type !== 'headset-timing') this.lose(socket);
      return;
    }
    socket.send(JSON.stringify({ v: PROTOCOL_VERSION, ...message }));
  }
}
