import { PROTOCOL_VERSION, SOCKET_PATH } from '../shared/protocol.ts';
import type { ClientMessage, ServerMessage } from '../shared/protocol.ts';
import { publicSocketUrl } from '../shared/socket-url.ts';

type Message<T = ClientMessage> = T extends ClientMessage ? Omit<T, 'v'> : never;

export class FlightConnection {
  socket?: WebSocket;
  online = false;
  rtt: number | null = null;
  private nextPing = 0;
  private lastHeard = 0;

  constructor(private receive: (message: ServerMessage) => void, private changed: (online: boolean) => void) {}

  connect() {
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
    socket.onclose = () => this.disconnect(socket);
    socket.onerror = () => this.disconnect(socket);
  }

  private disconnect(socket: WebSocket) {
    if (this.socket !== socket) return;
    this.socket = undefined;
    this.online = false;
    this.rtt = null;
    socket.close();
    this.changed(false);
    window.setTimeout(() => this.connect(), 1200);
  }

  service(now: number) {
    const socket = this.socket;
    if (!this.online || !socket) return;
    if (now - this.lastHeard > 4500) {
      this.disconnect(socket);
    } else if (now >= this.nextPing) {
      this.nextPing = now + 1000;
      this.send({ type: 'ping', sent: now });
    }
  }

  send(message: Message) {
    const socket = this.socket;
    if (socket?.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > 16_384) {
      if (message.type !== 'headset-timing') this.disconnect(socket);
      return;
    }
    socket.send(JSON.stringify({ v: PROTOCOL_VERSION, ...message }));
  }
}
