import { PROTOCOL_VERSION, ROOM_CODE } from '../shared/protocol.ts';
import type { ClientMessage, GameListing, ServerMessage, Snapshot } from '../shared/protocol.ts';
import type { Profile, Sortie, Unlock } from '../shared/progression.ts';
import { deriveSeat, unseated, type SeatContext } from './seat-context.ts';
import { mission } from '../shared/missions/catalog.ts';
import type { LobbyOptions } from './settings.ts';

/** A client message before the connection adds the protocol version. */
export type OutgoingMessage<T = ClientMessage> = T extends ClientMessage ? Omit<T, 'v'> : never;
export type Earnings = Extract<ServerMessage, { type: 'earnings' }>;

export interface SessionTransport {
  readonly online: boolean;
  send(message: OutgoingMessage): void;
}

/** Where the browser keeps the flight profile recovery code. */
export interface SavedProfile {
  load(): string | null;
  save(code: string): void;
}

export interface SessionEvents {
  /** Lobby-visible state changed. Views re-render. */
  changed(): void;
  /** A newer room snapshot arrived. `before` is the seat context from the previous snapshot. */
  snapshot(previous: Snapshot | undefined, before: SeatContext): void;
  /** The server confirmed room membership. */
  joined(code: string): void;
  /** The player left the room on purpose. */
  left(): void;
  /** Room state was cleared after leaving or disconnecting. */
  cleared(): void;
  /** The server rejected a request. */
  rejected(): void;
}

/**
 * Everything the client knows from the server, and the requests a player can make.
 * It has no DOM or Three.js dependencies so lobby rules can be tested in Node.
 */
export class ClientSession {
  code: string | undefined;
  playerId: string | undefined;
  headsetLogging = false;
  snapshot: Snapshot | undefined;
  /** Derived from the snapshot, player and profile whenever one of them changes. */
  seat: SeatContext = unseated;
  profile: Profile | undefined;
  recoveryCode = '';
  earnings: Earnings | undefined;
  games: GameListing[] | undefined;
  /** A create or join request is waiting for the server. */
  requestPending = false;
  notice = 'Connecting to server…';
  progressMessage: string | null = null;
  /** Room code to join: from an invite link, the desktop form, or the last room before a disconnect. */
  inviteCode = '';
  private watching = false;
  private sequence = 0;
  private readonly transport: SessionTransport;
  private readonly savedProfile: SavedProfile;
  private readonly events: SessionEvents;

  constructor(transport: SessionTransport, savedProfile: SavedProfile, events: SessionEvents) {
    this.transport = transport;
    this.savedProfile = savedProfile;
    this.events = events;
  }

  get online() { return this.transport.online; }

  /** Input and crew messages share one increasing sequence per connection. */
  nextSequence() { return ++this.sequence; }

  send(message: OutgoingMessage) { this.transport.send(message); }

  setNotice(message: string) {
    if (this.notice === message) return;
    this.notice = message;
    this.events.changed();
  }

  connectionChanged(online: boolean) {
    if (online) {
      const saved = this.savedProfile.load();
      if (saved) this.send({ type: 'profile-open', code: saved });
      this.notice = '';
      const code = this.inviteCode.toUpperCase();
      if (ROOM_CODE.test(code)) this.join(code);
    } else {
      this.profile = undefined;
      this.watching = false;
      this.games = undefined;
      const formerCode = this.code;
      this.clearRoom();
      if (formerCode) this.inviteCode = formerCode;
      this.notice = 'Disconnected. Reconnecting to the server…';
    }
    this.events.changed();
  }

  receive(message: ServerMessage) {
    switch (message.type) {
      case 'snapshot':
        if (message.code === this.code) this.receiveSnapshot(message);
        return;
      case 'games':
        if (!this.watching) return;
        this.games = message.games;
        break;
      case 'profile':
        this.profile = message.profile;
        if (message.code) {
          this.savedProfile.save(message.code);
          this.recoveryCode = message.code;
        }
        this.progressMessage = null;
        this.seat = deriveSeat(this.snapshot, this.playerId, this.profile);
        break;
      case 'progress-error':
        this.requestPending = false;
        this.progressMessage = message.message;
        if (this.seat.seat) this.notice = message.message;
        break;
      case 'earnings':
        this.earnings = message;
        break;
      case 'welcome':
        if (message.v !== PROTOCOL_VERSION) {
          this.notice = 'Protocol version mismatch. Reload or restart the server.';
          break;
        }
        this.requestPending = false;
        this.headsetLogging = message.headsetLogging === true;
        this.playerId = message.playerId;
        this.code = this.inviteCode = message.code;
        this.notice = '';
        this.events.joined(message.code);
        break;
      case 'left':
        this.clearRoom();
        this.inviteCode = '';
        this.notice = '';
        this.events.left();
        break;
      case 'error':
        this.requestPending = false;
        this.notice = message.message;
        this.events.rejected();
        break;
      default:
        return;
    }
    this.events.changed();
  }

  private receiveSnapshot(snapshot: Snapshot) {
    const previous = this.snapshot;
    if (previous && snapshot.tick < previous.tick) return;
    const before = this.seat;
    this.snapshot = snapshot;
    this.seat = deriveSeat(snapshot, this.playerId, this.profile);
    this.events.snapshot(previous, before);
    if (!previous || previous.players !== snapshot.players || previous.strike?.run !== snapshot.strike?.run ||
      previous.sortie?.ended !== snapshot.sortie?.ended ||
      snapshot.seats.some((seat, index) => previous.seats[index].occupant !== seat.occupant)) this.events.changed();
  }

  private clearRoom() {
    this.requestPending = false;
    this.headsetLogging = false;
    this.code = this.playerId = undefined;
    this.snapshot = undefined;
    this.earnings = undefined;
    this.seat = unseated;
    this.events.cleared();
  }

  /** Subscribes to the listed-game directory only while a lobby view shows it. */
  watchGames(wanted: boolean) {
    const watching = !this.code && this.online && wanted;
    if (this.watching === watching) return;
    this.watching = watching;
    this.games = undefined;
    this.send({ type: 'watch-games', watching });
  }

  openProfile(code?: string) {
    this.send(code === undefined ? { type: 'profile-open' } : { type: 'profile-open', code });
  }

  purchase(unlock: Unlock) { this.send({ type: 'purchase', unlock }); }

  createSortie(sortie: Sortie, listed: boolean) {
    if (!this.profile || this.code || this.requestPending) return;
    this.request({ type: 'create-sortie', sortie, ...(listed ? { listed: true as const } : {}) });
  }

  createSandbox({ layout, activity, intensity, assistedCrew, listed }: LobbyOptions) {
    if (!this.online || this.requestPending) return;
    this.request({
      type: 'create', layout, activity,
      ...(listed ? { listed: true as const } : {}),
      ...(layout !== 'separate' && assistedCrew ? { assistedCrew: true as const } : {}),
      ...(mission(activity).intensity ? { intensity } : {}),
    });
  }

  /** Joins by invite code, or from the listed-game directory when `listed` is set. */
  join(code: string, listed = false) {
    if (!this.online || this.code || this.requestPending) return;
    this.notice = '';
    this.request({ type: listed ? 'join-game' : 'join', code });
  }

  leave() { this.send({ type: 'leave' }); }
  claim(seat: string) { this.send({ type: 'claim', seat }); }
  release() { this.send({ type: 'release' }); }

  endSortie() {
    const strike = this.snapshot?.strike;
    if (strike) this.send({ type: 'end-sortie', run: strike.run });
  }

  restart() {
    const strike = this.snapshot?.strike;
    if (strike) this.send({ type: 'restart', seq: this.nextSequence(), run: strike.run });
  }

  private request(message: OutgoingMessage) {
    this.requestPending = true;
    this.send(message);
    this.events.changed();
  }
}
