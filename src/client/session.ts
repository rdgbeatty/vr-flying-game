import type { DeskFigure } from '../shared/crew-pose.ts';
import type { RunSummary } from '../shared/run-stats.ts';
import { theaterTargets } from './theater-targets.ts';
import { maps } from '../shared/maps.ts';
import { mission, type Activity } from '../shared/missions/catalog.ts';
import { PROTOCOL_VERSION, ROOM_CODE } from '../shared/protocol.ts';
import type { ClientMessage, GameListing, SeatSnapshot, ServerMessage, Snapshot } from '../shared/protocol.ts';
import { clearedMissions, type Profile, type Item } from '../shared/progression.ts';
import {
  aircraftSlots, defaultPlan, lessonToBuy, planProblem, samePlan, sharedCrew, type FlightPlan, type RoomMode,
} from '../shared/missions/plan.ts';
import { aircraftDefinitions, seatId, type Archetype, type SeatRole } from '../shared/aircraft.ts';
import { deriveSeat, unseated, type SeatContext } from './seat-context.ts';

/** A client message before the connection adds the protocol version. */
export type OutgoingMessage<T = ClientMessage> = T extends ClientMessage ? Omit<T, 'v'> : never;
export type Earnings = Extract<ServerMessage, { type: 'earnings' }>;

export interface SessionTransport {
  readonly online: boolean;
  send(message: OutgoingMessage): void;
  /** Goes back to the server after `disconnect`. */
  connect(): void;
  /** Leaves the server and stays away. */
  disconnect(): void;
}

/** Where the browser keeps the flight profile recovery code. */
export interface SavedProfile {
  load(): string | null;
  save(code: string): void;
}

/** What the lobby plans with: a room's briefing, or the player's own plan while they are alone. */
export type Briefing = Pick<Snapshot, 'mode' | 'phase' | 'plan' | 'players' | 'host' | 'seats' | 'aircraft' | 'suggestion' | 'issue' |
  'buyers' | 'crewAircraft' | 'crewMissions'>;

/** The player, in a briefing that has nobody else in it and no server. */
const alone = 'me';
const closedNotice = 'The host closed the game.';
/** Another window of this browser, or another device, has the player's flight now. */
const replacedNotice = 'Playing in another window.';

function newRecoveryCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('');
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
  /** Room state was cleared after leaving or disconnecting, or a flight alone is over. */
  cleared(solo: boolean): void;
  /** The server rejected a request. */
  rejected(): void;
}

/**
 * Everything the client knows from the server, and the requests a player can make.
 * It has no DOM or Three.js dependencies so lobby rules can be tested in Node.
 */
export class ClientSession {
  /** The server's name for the room or the flight alone that the player is in. At the desk alone there is none. */
  code: string | undefined;
  /** In a flight of their own, which has no room ([ADR 103](../../docs/adr/103-rooms-are-for-two.md)). */
  solo = false;
  playerId: string | undefined;
  readonly mode: RoomMode;
  /** What the player will fly next. They make it alone, and a room they open starts with it. */
  draft: FlightPlan;
  /** Their place in a two-seater. */
  draftSeat: SeatRole = 'pilot';
  /** Another window took over. This one waits for `resume`. */
  replaced = false;
  headsetLogging = false;
  snapshot: Snapshot | undefined;
  /** Derived from the snapshot, player and profile whenever one of them changes. */
  seat: SeatContext = unseated;
  profile: Profile | undefined;
  recoveryCode = '';
  earnings: Earnings | undefined;
  /** The latest finished run, and the room or flight it was in. Every room counts its runs from one. */
  lastRun?: RunSummary;
  lastRunRoom?: string;
  /** The room or flight that the player was last in. */
  private lastCode?: string;

  get debriefStats() {
    const { snapshot, lastRun, lastRunRoom, code } = this;
    return snapshot?.phase === 'debrief' && lastRunRoom === code && lastRun?.run === snapshot.strike?.run ? lastRun : undefined;
  }
  games: GameListing[] | undefined;
  /** A create or join request is waiting for the server. */
  requestPending = false;
  notice = 'Connecting to server…';
  progressMessage: string | null = null;
  /** Room code to join: from an invite link, the desktop form, or the last room before a disconnect. */
  inviteCode = '';
  /** What to ask for once the flight profile opens. */
  private afterProfile?: OutgoingMessage;
  /** A profile-open request is waiting for the server. */
  private profileRequested = false;
  private watching = false;
  private sequence = 0;
  private readonly transport: SessionTransport;
  private readonly savedProfile: SavedProfile;
  private readonly events: SessionEvents;

  constructor(transport: SessionTransport, savedProfile: SavedProfile, events: SessionEvents, mode: RoomMode = 'arcade') {
    this.mode = mode;
    this.draft = defaultPlan(mode);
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
      this.notice = '';
      if (this.recoveryCode || this.savedProfile.load()) this.openProfile();
      const code = this.inviteCode.toUpperCase();
      if (ROOM_CODE.test(code)) this.join(code);
    } else {
      const { code, solo } = this;
      this.clearRoom();
      this.profile = undefined;
      this.profileRequested = false;
      this.watching = false;
      this.games = undefined;
      if (code && !solo) this.inviteCode = code;
      if (!this.replaced) this.notice = 'Disconnected. Reconnecting to the server…';
    }
    this.events.changed();
  }

  /** Plays in this window again after another one took over. */
  resume() {
    if (!this.replaced) return;
    this.replaced = false;
    this.notice = 'Connecting to server…';
    this.transport.connect();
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
        if (!this.code) this.checkDraft();
        if (this.afterProfile) {
          this.send(this.afterProfile);
          this.afterProfile = undefined;
        }
        break;
      case 'profile-missing':
        this.profileRequested = false;
        this.progressMessage = 'Flight profile code was not found.';
        break;
      case 'replaced':
        this.replaced = true;
        this.clearRoom();
        this.inviteCode = '';
        this.notice = replacedNotice;
        this.transport.disconnect();
        this.events.left();
        break;
      case 'progress-error':
        this.requestPending = false;
        this.afterProfile = undefined;
        this.profileRequested = false;
        this.progressMessage = message.message;
        if (this.seat.seat) this.notice = message.message;
        break;
      case 'run-summary':
        if (message.room !== (this.code ?? this.lastCode)) return;
        this.lastRun = message.summary;
        this.lastRunRoom = message.room;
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
        this.code = this.lastCode = message.code;
        this.solo = message.solo === true;
        this.notice = '';
        if (this.solo) break;
        this.inviteCode = message.code;
        this.events.joined(message.code);
        break;
      case 'left':
        // The player may have landed already, and asked for something else since.
        if (message.room !== this.code) return;
        this.watching = false;
        this.games = undefined;
        this.clearRoom();
        if (message.plan) this.draft = { mission: message.plan.mission, aircraft: message.plan.aircraft.slice(0, 1) };
        this.inviteCode = '';
        this.notice = message.closed ? closedNotice : message.away ? 'You were away for too long, so your place was given up.' : '';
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
    // Back alone, the player goes on with the same plan and aircraft.
    const { reservation, plane } = this;
    if (snapshot.plan.mission !== this.draft.mission || plane !== this.draft.aircraft[0]) {
      this.draft = { mission: snapshot.plan.mission, aircraft: [plane] };
    }
    if (reservation) this.draftSeat = reservation.role;
    this.events.snapshot(previous, before);
    if (!previous || roomViewChanged(previous, snapshot)) this.events.changed();
  }

  private clearRoom() {
    const { solo } = this;
    this.requestPending = false;
    this.afterProfile = undefined;
    this.headsetLogging = false;
    this.code = this.playerId = undefined;
    this.solo = false;
    this.snapshot = undefined;
    this.seat = unseated;
    if (!solo) this.draftSeat = 'pilot';
    this.checkDraft();
    this.events.cleared(solo);
  }

  /** A friend may have brought the aircraft or opened the mission. Without them the player starts from their own. */
  private checkDraft() {
    const { profile, mode, draft } = this;
    if (mode === 'arcade' && profile && planProblem(draft, mode, { owned: profile.owned, cleared: clearedMissions(profile) })) {
      this.draft = defaultPlan(mode);
    }
  }

  /** Subscribes to the listed-game directory only while a lobby view shows it. */
  watchGames(wanted: boolean) {
    const watching = !this.code && this.online && wanted;
    if (this.watching === watching) return;
    this.watching = watching;
    this.games = undefined;
    this.send({ type: 'watch-games', watching });
  }

  /**
   * Opens this player's flight profile. The browser keeps the code before the server hears of it, so two windows of a new
   * player share one profile.
   */
  private openProfile() {
    const code = this.recoveryCode || this.savedProfile.load() || newRecoveryCode();
    this.savedProfile.save(code);
    this.profileRequested = true;
    this.send({ type: 'profile-open', code, create: true });
  }

  /** Opens a profile from another browser. */
  restoreProfile(code: string) {
    this.profileRequested = true;
    this.send({ type: 'profile-open', code });
  }

  /** Opens the saved flight profile, or a new one for a new player, unless that is done or under way. */
  ensureProfile() {
    if (this.online && !this.profile && !this.profileRequested) this.openProfile();
  }

  purchase(item: Item) { this.send({ type: 'purchase', item }); }

  /** Starts a flight alone with the player's own plan. */
  fly() {
    if (!this.online || this.code || this.requestPending) return;
    this.request({ type: 'fly', mode: this.mode, plan: this.draft, ...this.place() });
  }

  /** Opens a room for a friend: with this plan, or around the flight the player is in. */
  host(listed: boolean) {
    if (!this.online || (this.code && !this.solo) || this.requestPending) return;
    this.request({ type: 'create', mode: this.mode, ...(listed ? { listed: true as const } : {}), plan: this.draft, ...this.place() });
  }

  private place() { return sharedCrew(this.draft) && this.draftSeat === 'observer' ? { seat: 'observer' as const } : {}; }

  /** The new plan, from the host or from a player alone. In a room the others see it in the next snapshot. */
  setPlan(plan: FlightPlan) {
    if (this.code) return this.send({ type: 'plan', plan });
    this.draft = { mission: plan.mission, aircraft: plan.aircraft.slice(0, 1) };
    if (!sharedCrew(this.draft)) this.draftSeat = 'pilot';
    this.events.changed();
  }
  /** A guest proposes a plan for the host to accept, or withdraws it with null. */
  suggest(plan: FlightPlan | null) { this.send({ type: 'suggest', plan }); }
  /** Chooses the aircraft this player flies: the crew's aircraft for the host, their own single-seater for a guest. */
  setAircraft(archetype: Archetype) {
    if (this.code) this.send({ type: 'aircraft', archetype });
    else this.setPlan({ mission: this.draft.mission, aircraft: [archetype] });
  }
  /** The host sends the other player away and is alone again. */
  closeGame() { this.send({ type: 'close' }); }
  sendDesk(figure: DeskFigure) { this.send({ type: 'desk', figure }); }
  setReady(ready: boolean) { this.send({ type: 'ready', ready }); }
  launch() {
    if (this.code) this.send({ type: 'launch' });
    else this.fly();
  }
  /** The host returns everyone to the briefing. A flight alone is over at once, because its plan needs no server. */
  openBriefing() {
    this.send({ type: 'briefing' });
    if (!this.solo) return;
    this.clearRoom();
    this.events.changed();
  }

  /** This player decides the plan: the room's host, or a player alone. */
  get hosting() { return this.code ? Boolean(this.snapshot && this.snapshot.host === this.playerId) : true; }

  /** This player in `briefing`. */
  get self() { return this.code ? this.playerId : alone; }

  /** The briefing the player is in, which is their own plan while they are alone. None during a flight. */
  get briefing(): Briefing | undefined {
    const { snapshot, code, mode, draft, draftSeat, profile } = this;
    if (code) return snapshot?.phase === 'briefing' ? snapshot : undefined;
    const aircraftId = aircraftSlots[0];
    const shared = sharedCrew(draft);
    const seats = aircraftDefinitions[draft.aircraft[0]].stations.map(({ role }): SeatSnapshot => ({
      id: seatId(aircraftId, role), aircraftId, role, occupant: role === (shared ? draftSeat : 'pilot') ? alone : null,
    }));
    const wallet = { owned: profile?.owned ?? [], balance: profile?.balance ?? 0 };
    const cleared: readonly Activity[] = clearedMissions(profile);
    const issue = planProblem(draft, mode, mode === 'arcade' ? { owned: wallet.owned, cleared } : undefined);
    const buys = mode === 'arcade' && !(shared && draftSeat === 'observer') && lessonToBuy(draft, wallet);
    return { mode, phase: 'briefing', plan: draft, players: 1, host: alone, seats, aircraft: [],
      ...(issue ? { issue } : {}), ...(buys ? { buyers: [alone] } : {}) };
  }

  /** The aircraft this player flies. */
  get plane(): Archetype {
    const { aircraft } = this.snapshot?.plan ?? this.draft;
    return aircraft[this.reservation?.aircraftId === aircraftSlots[1] ? 1 : 0] ?? aircraft[0];
  }

  /** Nobody else is in the flight. */
  get aloneAboard() { return Boolean(this.snapshot?.seats.every(({ occupant }) => !occupant || occupant === this.playerId)); }

  /** The local player's seat in the briefing, if chosen. */
  get reservation() {
    const { self } = this;
    return (this.code ? this.snapshot : this.briefing)?.seats.find((seat) => seat.occupant === self);
  }

  /** Joins by invite code, or from the listed-game directory when `listed` is set. */
  join(code: string, listed = false) {
    if (!this.online || this.requestPending || this.code) return;
    this.notice = '';
    this.request({ type: listed ? 'join-game' : 'join', code });
  }

  leave() { this.send({ type: 'leave' }); }
  claim(seat: string) {
    if (this.code) return this.send({ type: 'claim', seat });
    this.draftSeat = this.briefing?.seats.find(({ id }) => id === seat)?.role ?? 'pilot';
    this.events.changed();
  }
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

  /** Only practice has players without a profile, and an invitation does not say which it is for. */
  private request(message: Extract<OutgoingMessage, { type: 'fly' | 'create' | 'join' | 'join-game' }>) {
    this.requestPending = true;
    if (this.profile || ('mode' in message && message.mode === 'sandbox')) this.send(message);
    else {
      this.afterProfile = message;
      this.ensureProfile();
    }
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
