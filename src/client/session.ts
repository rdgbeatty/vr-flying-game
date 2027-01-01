import type { DeskFigure } from '../shared/crew-pose.ts';
import type { RunSummary } from '../shared/run-stats.ts';
import { theaterTargets } from './theater-targets.ts';
import { maps } from '../shared/maps.ts';
import { mission } from '../shared/missions/catalog.ts';
import { PROTOCOL_VERSION, ROOM_CODE } from '../shared/protocol.ts';
import type { ClientMessage, GameListing, ServerMessage, Snapshot } from '../shared/protocol.ts';
import type { Profile, Item } from '../shared/progression.ts';
import { samePlan, type FlightPlan, type RoomMode } from '../shared/missions/plan.ts';
import type { Archetype } from '../shared/aircraft.ts';
import { deriveSeat, unseated, type SeatContext } from './seat-context.ts';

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
  /** Forgets a saved code the server no longer knows, such as after a progression reset. */
  forget(): void;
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
  lastRun?: RunSummary;

  get debriefStats() {
    const { snapshot, lastRun } = this;
    return snapshot?.phase === 'debrief' && lastRun?.run === snapshot.strike?.run ? lastRun : undefined;
  }
  games: GameListing[] | undefined;
  /** A create or join request is waiting for the server. */
  requestPending = false;
  notice = 'Connecting to server…';
  progressMessage: string | null = null;
  /** Room code to join: from an invite link, the desktop form, or the last room before a disconnect. */
  inviteCode = '';
  /** A game to create once the flight profile opens: whether to list it. */
  private pendingStart?: { listed: boolean; mode: RoomMode };
  /** A profile-open request is waiting for the server. */
  private profileRequested = false;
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
      if (saved) this.openProfile(saved);
      this.notice = '';
      const code = this.inviteCode.toUpperCase();
      if (ROOM_CODE.test(code)) this.join(code);
    } else {
      this.profile = undefined;
      this.profileRequested = false;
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
        this.profileRequested = false;
        this.profile = message.profile;
        if (message.code) {
          this.savedProfile.save(message.code);
          this.recoveryCode = message.code;
        }
        this.progressMessage = null;
        this.seat = deriveSeat(this.snapshot, this.playerId, this.profile);
        if (this.pendingStart) {
          const { mode, listed } = this.pendingStart;
          this.pendingStart = undefined;
          this.requestPending = false;
          this.create(mode, listed);
        }
        break;
      case 'profile-missing':
        this.profileRequested = false;
        // A saved code the server no longer knows, such as after a progression reset: start a fresh profile.
        if (message.code === this.savedProfile.load()) {
          this.savedProfile.forget();
          if (this.pendingStart || this.requestPending || this.code) this.openProfile();
          break;
        }
        this.progressMessage = 'Flight profile code was not found.';
        break;
      case 'progress-error':
        this.requestPending = false;
        this.pendingStart = undefined;
        this.profileRequested = false;
        this.progressMessage = message.message;
        if (this.seat.seat) this.notice = message.message;
        break;
      case 'run-summary':
        if (message.room !== this.code) return;
        this.lastRun = message.summary;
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
        if (this.code && this.code !== message.code) this.clearRoom();
        this.watching = false;
        this.games = undefined;
        this.headsetLogging = message.headsetLogging === true;
        this.playerId = message.playerId;
        this.code = this.inviteCode = message.code;
        this.notice = '';
        this.events.joined(message.code);
        break;
      case 'left':
        this.watching = false;
        this.games = undefined;
        this.clearRoom();
        this.inviteCode = '';
        this.notice = message.closed ? 'The host closed the game.' : '';
        this.events.left();
        break;
      case 'error':
        this.requestPending = false;
        this.notice = message.message === 'Invalid message or protocol version.'
          ? 'The game and server are on different versions. Reload this page and try again.' : message.message;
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
    if (snapshot.strike?.theater) {
      const definition = mission(snapshot.strike.activity);
      const terrain = maps[definition.map].terrain;
      snapshot.strike.targets = theaterTargets(snapshot.strike, definition.theater!, (x, z) => terrain.heightAt(x, z), previous?.strike);
    }
    this.snapshot = snapshot;
    this.seat = deriveSeat(snapshot, this.playerId, this.profile);
    this.events.snapshot(previous, before);
    if (!previous || roomViewChanged(previous, snapshot)) this.events.changed();
  }

  private clearRoom() {
    this.requestPending = false;
    this.headsetLogging = false;
    this.code = this.playerId = undefined;
    this.snapshot = undefined;
    this.earnings = undefined;
    this.lastRun = undefined;
    this.seat = unseated;
    this.events.cleared();
  }

  private get canBrowse() {
    return !this.code || (this.snapshot?.phase === 'briefing' && !this.snapshot.listed && this.snapshot.players === 1);
  }

  /** Subscribes to the listed-game directory only while a lobby view shows it. */
  watchGames(wanted: boolean) {
    const watching = this.canBrowse && this.online && wanted;
    if (this.watching === watching) return;
    this.watching = watching;
    this.games = undefined;
    this.send({ type: 'watch-games', watching });
  }

  openProfile(code?: string) {
    this.profileRequested = true;
    this.send(code === undefined ? { type: 'profile-open' } : { type: 'profile-open', code });
  }

  /** Opens the saved flight profile, or a new one for a new player, unless that is done or under way. */
  ensureProfile() {
    if (this.online && !this.profile && !this.profileRequested) this.openProfile(this.savedProfile.load() ?? undefined);
  }

  purchase(item: Item) { this.send({ type: 'purchase', item }); }

  /**
   * Creates a room, which opens in the briefing. Arcade needs a flight profile, so a player without one gets a new
   * profile first and the game starts when it opens. Sandbox is unscored and only reachable from a test URL.
   */
  create(mode: RoomMode, listed: boolean) {
    if (!this.online || this.code || this.requestPending) return;
    if (mode === 'arcade' && !this.profile) {
      this.pendingStart = { mode, listed };
      this.requestPending = true;
      this.ensureProfile();
      this.events.changed();
      return;
    }
    this.request({ type: 'create', mode, ...(listed ? { listed: true as const } : {}) });
  }

  /** The host's new plan. Other players see it in the next snapshot. */
  setPlan(plan: FlightPlan) { this.send({ type: 'plan', plan }); }
  /** A guest proposes a plan for the host to accept, or withdraws it with null. */
  suggest(plan: FlightPlan | null) { this.send({ type: 'suggest', plan }); }
  /** Chooses the aircraft this player flies: the crew's aircraft for the host, their own single-seater for a guest. */
  setAircraft(archetype: Archetype) { this.send({ type: 'aircraft', archetype }); }
  openGame(open: boolean) { this.send({ type: 'open-game', open }); }
  sendDesk(figure: DeskFigure) { this.send({ type: 'desk', figure }); }
  setReady(ready: boolean) { this.send({ type: 'ready', ready }); }
  launch() { this.send({ type: 'launch' }); }
  /** The host returns everyone to the briefing. */
  openBriefing() { this.send({ type: 'briefing' }); }

  /** The local player is the room host. */
  get hosting() { return Boolean(this.snapshot && this.snapshot.host === this.playerId); }

  /** Nobody else is in the flight. */
  get aloneAboard() { return Boolean(this.snapshot?.seats.every(({ occupant }) => !occupant || occupant === this.playerId)); }

  /** The local player's seat in the briefing, if chosen. */
  get reservation() { return this.snapshot?.seats.find((seat) => seat.occupant === this.playerId); }

  /** Joins by invite code, or from the listed-game directory when `listed` is set. */
  join(code: string, listed = false) {
    if (!this.online || this.requestPending || (this.code && !(listed && this.canBrowse))) return;
    this.notice = '';
    // Arcade crews need a flight profile to take a seat; open one alongside the join.
    this.ensureProfile();
    this.request({ type: listed ? 'join-game' : 'join', code });
  }

  leave() { this.send({ type: 'leave' }); }
  claim(seat: string) { this.send({ type: 'claim', seat }); }
  release() { this.send({ type: 'release' }); }

  requestSeatSwap(from: string, seat: string, peer: string) {
    this.send({ type: 'request-seat-swap', from, seat, peer, seq: this.nextSequence() });
  }

  endMission() {
    const strike = this.snapshot?.strike;
    if (strike) this.send({ type: 'end-mission', run: strike.run });
  }

  /** After a completed mission, launches the next one for the whole crew ([ADR 65](../../docs/adr/65-mission-pacing.md)). */
  flyNext() {
    const strike = this.snapshot?.strike;
    if (strike && this.snapshot?.next) this.send({ type: 'fly-next', seq: this.nextSequence(), run: strike.run });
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

/** Whether the lobby or a seated action changed between snapshots. */
function roomViewChanged(previous: Snapshot, next: Snapshot) {
  if (previous.players !== next.players || previous.phase !== next.phase || previous.host !== next.host ||
    previous.strike?.run !== next.strike?.run || previous.strike?.complete !== next.strike?.complete ||
    previous.seats.length !== next.seats.length || previous.seatSwap?.id !== next.seatSwap?.id) return true;
  if (!samePlan(previous.plan, next.plan)) return true;
  if ((previous.crewAircraft ?? []).join() !== (next.crewAircraft ?? []).join() ||
    (previous.crewMissions ?? []).join() !== (next.crewMissions ?? []).join()) return true;
  if (previous.buyers?.join() !== next.buyers?.join() || previous.listed !== next.listed ||
    previous.channel !== next.channel || previous.starting !== next.starting) return true;
  if (previous.issue !== next.issue || previous.next !== next.next || previous.suggestion?.by !== next.suggestion?.by ||
    (previous.suggestion && next.suggestion && !samePlan(previous.suggestion.plan, next.suggestion.plan))) return true;
  return next.seats.some((seat, index) => {
    const before = previous.seats[index];
    return before.id !== seat.id || before.occupant !== seat.occupant || before.ready !== seat.ready;
  });
}
