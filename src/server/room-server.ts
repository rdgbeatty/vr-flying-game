import type { RunArchive } from './run-archive.ts';
import type { HealthCursor } from './objectives/scripted.ts';
import { mission } from '../shared/missions/catalog.ts';
import { STEP } from '../shared/flight.ts';
import { sharedCrew } from '../shared/missions/plan.ts';
import type { Profile } from '../shared/progression.ts';
import { PROTOCOL_VERSION, readClientMessage, type ClientMessage, type GameListing, type ServerMessage } from '../shared/protocol.ts';
import { Room } from './room.ts';
import { HEADSET_REPORT_MIN_INTERVAL_MS, type FlightDiagnostics } from './headset-timing.ts';
import { profileId, type Award, type Profiles } from './profiles.ts';

/** How long a place waits for a player nobody else is waiting for. */
const ROOM_GRACE_MS = 5 * 60_000;
/** How long the other player waits for someone whose window closed, which covers a reload in a headset. */
const GONE_MS = 30_000;
/** The same for a window that is open but silent, such as a headset put down. A hidden browser tab still speaks once a minute. */
const SILENT_MS = 90_000;
const STEP_MS = STEP * 1000;
const SNAPSHOT_MS = 1000 / 20;
/** About 1.5 cm on the radio's dial. Eight rooms always fit. */
const CHANNEL_GAP = 4000;
const MAX_CATCH_UP = 4;
export const TIMER_MS = 10;
export const MAX_MESSAGE_BYTES = 4096;

function randomHex(bytes: number) {
  const random = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(random, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

type Enter = Extract<ClientMessage, { type: 'fly' | 'create' | 'join' | 'join-game' }>;

/**
 * A player's place in a flight or a room. It belongs to their flight profile, so it outlives the window it was taken in, and
 * the newest window has it. Practice has no profiles, so there a place goes with its connection.
 */
interface Member {
  room: Room;
  playerId: string;
  profile?: string;
  connection?: Connection;
  heardAt: number;
  cursor: HealthCursor;
  lastRun?: string;
}

interface Connection {
  send: (message: string) => void;
  canSendSnapshot?: () => boolean;
  member?: Member;
  headset?: { id: string; nextReportAt: number; nextHeadlineAt: number };
  profile?: string;
  openingProfile?: Promise<void>;
  watchingGames: boolean;
}

export class RoomServer {
  private readonly rooms = new Map<string, Room>();
  private readonly connections = new Set<Connection>();
  private readonly members = new Set<Member>();
  private readonly diagnostics?: FlightDiagnostics;
  private readonly maxRooms: number;
  private readonly profiles?: Profiles;
  private readonly archive?: RunArchive;
  private last = performance.now();
  private carry = 0;
  private published = this.last;
  private pendingAwards: { room: Room; run: number; award: Award }[] = [];
  private retryAwardsAt = 0;

  constructor(diagnostics?: FlightDiagnostics, maxRooms = 100, profiles?: Profiles, archive?: RunArchive) {
    this.diagnostics = diagnostics;
    this.maxRooms = maxRooms;
    this.profiles = profiles;
    this.archive = archive;
  }

  get hasRooms() { return this.rooms.size > 0; }

  /** Every room, oldest first. */
  playing() { return [...this.rooms.values()]; }

  resetClock() {
    this.last = this.published = performance.now();
    this.carry = 0;
  }

  /** `watchingGames` and `profile` restore a connection that outlived the server instance it opened on. */
  connect(send: Connection['send'], watchingGames = false, canSendSnapshot?: Connection['canSendSnapshot'], profile?: string) {
    const connection: Connection = { send, watchingGames, canSendSnapshot, profile };
    this.connections.add(connection);
    return {
      receive: (text: string | null) => this.receive(connection, text),
      leave: () => {
        this.detach(connection);
        this.connections.delete(connection);
      },
      get joined() { return Boolean(connection.member); },
      get watchingGames() { return connection.watchingGames; },
      get profile() { return connection.profile; },
    };
  }

  /** The window is gone. The player's place waits for their next one. */
  private detach(connection: Connection) {
    const { member } = connection, now = performance.now();
    if (!member) return;
    if (!member.profile) return this.depart(member, now, !member.room.solo);
    connection.member = member.connection = undefined;
    member.heardAt = now;
    member.room.away(member.playerId, now);
    if (member.room.listed) this.publishGames();
  }

  /** The player is out, and so is a room that nobody is left in, unless `keep` has it wait for someone to return. */
  private depart(member: Member, now: number, keep = false) {
    const { room, playerId, connection } = member;
    this.members.delete(member);
    if (connection) {
      connection.member = undefined;
      connection.watchingGames = false;
    }
    room.leave(playerId, now);
    if (!room.players.size && !keep) this.remove(room, now);
    if (room.listed) this.publishGames();
  }

  private remove(room: Room, now: number) {
    room.close(now);
    this.rooms.delete(room.code);
  }

  private attach(connection: Connection, member: Member) {
    const { room, playerId } = member;
    connection.member = member;
    connection.watchingGames = false;
    member.connection = connection;
    member.heardAt = performance.now();
    member.cursor = { health: [] };
    member.lastRun = undefined;
    const send = (message: ServerMessage) => connection.send(JSON.stringify(message));
    send({ type: 'welcome', v: PROTOCOL_VERSION, playerId, code: room.code,
      ...(room.solo ? { solo: true } : {}), ...(this.diagnostics ? { headsetLogging: true } : {}),
    });
    this.sendEarnings(connection, room);
    if (connection.canSendSnapshot?.() !== false) {
      this.sendRunSummary(connection);
      send(room.snapshot(member.cursor));
    }
    if (room.listed) this.publishGames();
  }

  /** Listed, with someone there to play with. */
  private open(room: Room) {
    return room.listed && [...this.members].some((member) => member.room === room && member.connection);
  }

  /** Five digits that are also the game's place on the radio's dial, so games keep apart from each other and from its ends. */
  private newChannel() {
    const used = [...this.rooms.values()].flatMap(({ channel }) => channel ? [Number(channel)] : []);
    const places = 100_000 - 2 * CHANNEL_GAP, start = Math.floor(Math.random() * places);
    // From a random start, the first place clear of every other game. A server with too many rooms for that takes any free number.
    const free = (gap: number) => {
      for (let i = 0; i < places; i++) {
        const number = CHANNEL_GAP + (start + i) % places;
        if (used.every((other) => Math.abs(other - number) >= gap)) return number;
      }
    };
    return String(free(CHANNEL_GAP) ?? free(1)).padStart(5, '0');
  }

  private listedGames() {
    const games: GameListing[] = [];
    for (const room of this.rooms.values()) {
      if (this.open(room)) {
        games.push({ channel: room.channel!, code: room.code, mode: room.mode, phase: room.phase, plan: { ...room.plan }, players: room.players.size });
      }
    }
    return { type: 'games', games } satisfies ServerMessage;
  }

  private publishGames() {
    let message: string | undefined;
    for (const connection of this.connections) {
      if (!connection.watchingGames) continue;
      message ??= JSON.stringify(this.listedGames());
      connection.send(message);
    }
  }

  private sendRunSummary(connection: Connection) {
    const { member } = connection;
    const summary = member?.room.lastRun;
    if (!member || !summary || member.lastRun === summary.id) return;
    connection.send(JSON.stringify({ type: 'run-summary', room: member.room.code, summary } satisfies ServerMessage));
    member.lastRun = summary.id;
  }

  private sendEarnings(connection: Connection, room: Room) {
    if (room.mode !== 'arcade' || !connection.profile) return;
    connection.send(JSON.stringify({
      type: 'earnings', room: room.code, ...room.debrief(connection.profile),
    } satisfies ServerMessage));
  }

  /** The newest window wins: it takes the player's place, and the window that had it is told so. */
  private async openProfile(connection: Connection, code: string, create: boolean) {
    const send = (message: ServerMessage) => connection.send(JSON.stringify(message));
    try {
      const id = await profileId(code);
      if (!this.connections.has(connection)) return;
      if (connection.member && connection.profile !== id) {
        return send({ type: 'progress-error', message: 'Leave the room before switching flight profiles.' });
      }
      const profile = this.profiles!.get(id) ?? (create ? this.profiles!.create(id) : undefined);
      if (!profile) return send({ type: 'profile-missing', code });
      for (const other of this.connections) {
        if (other === connection || other.profile !== id) continue;
        this.detach(other);
        other.profile = undefined;
        other.watchingGames = false;
        other.send(JSON.stringify({ type: 'replaced' } satisfies ServerMessage));
      }
      connection.profile = id;
      send({ type: 'profile', profile, code });
      const member = [...this.members].find((entry) => entry.profile === id);
      if (member && member.connection !== connection) this.attach(connection, member);
    } catch {
      send({ type: 'progress-error', message: 'Flight profiles are unavailable. Try again shortly.' });
    }
  }

  /** A profile's credits, items or missions changed, whatever changed them. */
  private profileChanged(id: string, profile: Profile) {
    for (const { room, playerId, profile: owner } of this.members) if (owner === id) room.setProfile(playerId, id, profile);
    for (const connection of this.connections) {
      if (connection.profile === id) connection.send(JSON.stringify({ type: 'profile', profile } satisfies ServerMessage));
    }
  }

  /** Starts a flight, opens a room, or takes the other place in one. */
  private enter(connection: Connection, message: Enter, now: number) {
    const send = (reply: ServerMessage) => connection.send(JSON.stringify(reply));
    const error = (text: string) => send({ type: 'error', message: text });
    const previous = connection.member;
    let room = message.type === 'join' || message.type === 'join-game' ? this.rooms.get(message.code) : undefined;
    if (message.type === 'join' || message.type === 'join-game') {
      if (room && room === previous?.room) return this.attach(connection, previous);
      if (message.type === 'join-game' && !(room && this.open(room))) return error('This game is no longer listed. Choose another game.');
      if (!room || room.solo) return error('Room not found. Check the code or create a new room.');
    } else if (previous && !previous.room.solo) return error('Leave the current room first.');

    const mode = room?.mode ?? (message as Extract<Enter, { mode: unknown }>).mode;
    const { profile: id } = connection;
    let profile: Profile | undefined;
    if (mode === 'arcade') {
      if (!this.profiles || (!room && this.retryAwardsAt)) {
        return send({ type: 'progress-error', message: 'Flight progression is unavailable. Try again shortly.' });
      }
      try {
        profile = id ? this.profiles.get(id) : undefined;
      } catch {
        return error('Flight profiles are unavailable. Try again shortly.');
      }
      if (!profile) return error('Open a flight profile first.');
    }
    if (room && room.players.size >= 2) return error('The room already has two players.');

    if (message.type === 'create' && previous?.room.mode === mode) {
      // A friend is asked along during a flight alone.
      previous.room.solo = false;
      previous.room.channel = message.listed ? this.newChannel() : undefined;
      return this.attach(connection, previous);
    }
    const playerId = crypto.randomUUID();
    if (message.type === 'fly' || message.type === 'create') {
      if (this.rooms.size >= this.maxRooms) return error('The server is at its room limit.');
      let code: string;
      do { code = randomHex(5).toUpperCase(); } while (this.rooms.has(code));
      const opened: Room = room = new Room(code, {
        mode: message.mode, channel: message.type === 'create' && message.listed ? this.newChannel() : undefined, archive: this.archive,
        awardsPending: () => this.pendingAwards.some((entry) => entry.room === opened),
        award: (run, award) => this.pendingAwards.push({ room: opened, run, award }),
      });
      room.solo = message.type === 'fly';
    }
    if (!room) return;
    room.join(playerId, now);
    if (id && profile) room.setProfile(playerId, id, profile);
    if (message.type === 'fly' || message.type === 'create') {
      const { plan, seat } = message;
      const problem = (plan && room.handle(playerId, { v: PROTOCOL_VERSION, type: 'plan', plan }, now)) ??
        (seat === 'observer' && sharedCrew(room.plan) ? room.handle(playerId, { v: PROTOCOL_VERSION, type: 'claim', seat: 'blue/observer' }, now) : undefined) ??
        (room.solo ? room.handle(playerId, { v: PROTOCOL_VERSION, type: 'launch' }, now) : undefined);
      if (problem) return error(problem);
      this.rooms.set(room.code, room);
    }
    if (previous) this.depart(previous, now);
    const member: Member = { room, playerId, ...(profile ? { profile: id } : {}), heardAt: now, cursor: { health: [] } };
    this.members.add(member);
    this.attach(connection, member);
  }

  private saveAwards(now: number) {
    if (!this.pendingAwards.length || now < this.retryAwardsAt) return;
    const batch = this.pendingAwards;
    let changed: ReturnType<Profiles['award']>;
    try {
      changed = this.profiles!.award(batch.map(({ award }) => award));
    } catch {
      if (!this.retryAwardsAt) {
        for (const connection of this.connections) {
          if (connection.member?.room.mode === 'arcade') {
            connection.send(JSON.stringify({
              type: 'progress-error', message: 'Earnings are waiting to save. Keep this room open and try again shortly.',
            } satisfies ServerMessage));
          }
        }
      }
      this.retryAwardsAt = now + 2000;
      return;
    }
    this.retryAwardsAt = 0;
    this.pendingAwards = [];
    const paid = new Set(changed.paid);
    for (const { room, run, award } of batch) if (paid.has(award)) room.recordAward(run, award);
    for (const [id, profile] of changed.profiles) {
      this.profileChanged(id, profile);
      const rooms = new Set(batch.filter(({ award }) => award.profile === id).map(({ room }) => room));
      for (const connection of this.connections) if (connection.profile === id) for (const room of rooms) this.sendEarnings(connection, room);
    }
  }

  private receive(connection: Connection, text: string | null): void | Promise<void> {
    const send = (message: ServerMessage) => connection.send(JSON.stringify(message));
    const error = (message: string) => send({ type: 'error', message });
    const message = text === null ? null : readClientMessage(text);
    if (!message) return error('Invalid message or protocol version. Reload the game if it has been updated.');
    const now = performance.now();
    if (connection.member) connection.member.heardAt = now;
    if (message.type === 'ping') return send({ type: 'pong', sent: message.sent });
    if (message.type === 'watch-games') {
      // Someone may be joining as they look, so this is not an error.
      connection.watchingGames = message.watching && !connection.member;
      if (connection.watchingGames) send(this.listedGames());
      return;
    }
    if (message.type === 'profile-open' || message.type === 'purchase') {
      const unavailable = () => send({ type: 'progress-error', message: 'Flight progression is unavailable. Try again shortly.' });
      if (!this.profiles) return unavailable();
      if (message.type === 'profile-open') {
        return connection.openingProfile ??= this.openProfile(connection, message.code, Boolean(message.create))
          .finally(() => { connection.openingProfile = undefined; });
      }
      if (!connection.profile) return error('Open a flight profile first.');
      if (this.retryAwardsAt) return unavailable();
      const { member } = connection;
      if (member && member.room.phase !== 'briefing' && member.room.players.get(member.playerId)?.seat) {
        return error('Return to the lobby before buying anything.');
      }
      try {
        const profile = this.profiles.purchase(connection.profile, message.item);
        if (!profile) return send({ type: 'progress-error', message: 'You need more credits for that.' });
        return this.profileChanged(connection.profile, profile);
      } catch {
        return unavailable();
      }
    }
    if (message.type === 'fly' || message.type === 'create' || message.type === 'join' || message.type === 'join-game') {
      // Who is asking comes first, and a profile may still be opening.
      if (connection.openingProfile) {
        return connection.openingProfile.then(() => this.connections.has(connection) ? this.receive(connection, text) : undefined);
      }
      return this.enter(connection, message, now);
    }
    if (message.type === 'leave') {
      const { member } = connection;
      if (!member) return;
      this.depart(member, now);
      return send({ type: 'left', room: member.room.code });
    }
    if (message.type === 'headset-timing') {
      if (!this.diagnostics || !connection.member) return;
      const { room, playerId } = connection.member;
      const seat = room.players.get(playerId)?.seat;
      if (!seat) return;
      const headset = connection.headset ??= { id: randomHex(6), nextReportAt: 0, nextHeadlineAt: 0 };
      if (now < headset.nextReportAt) return;
      headset.nextReportAt = now + HEADSET_REPORT_MIN_INTERVAL_MS;
      const headline = now >= headset.nextHeadlineAt;
      if (headline) headset.nextHeadlineAt = now + 29_000;
      this.diagnostics.write(now, {
        headset: headset.id, aircraft: room.plan.aircraft.join('+'), mission: room.activity, seat: seat.role, players: room.players.size,
      }, message.report, headline);
      return;
    }
    const { member } = connection;
    if (!member) return error('Join a room first.');
    const { room, playerId } = member;
    if (message.type === 'close') {
      if (room.owner() !== playerId) return error('Only the host can close a game.');
      if (room.phase !== 'briefing') return error('Return to the briefing first.');
      // The guests go first, so none of them becomes the host for a moment.
      for (const guest of [...this.members].filter((entry) => entry.room === room).reverse()) {
        const { connection: window } = guest;
        this.depart(guest, now);
        window?.send(JSON.stringify({ type: 'left', room: room.code, ...(guest === member ? {} : { closed: true }) } satisfies ServerMessage));
      }
      return;
    }
    if ((message.type === 'restart' || message.type === 'fly-next' || message.type === 'briefing' || message.type === 'launch') &&
      this.pendingAwards.some((entry) => entry.room === room)) {
      return error('Wait for your earnings to save before starting another flight.');
    }
    const { phase, plan } = room;
    const problem = room.handle(playerId, message, now);
    if (problem) error(problem);
    else {
      if (room.listed && (room.phase !== phase || room.plan !== plan)) this.publishGames();
      if (message.type === 'restart' || message.type === 'fly-next') this.sendEarnings(connection, room);
      if (room.solo && room.phase === 'briefing') this.land(member, now);
    }
  }

  /** A flight alone has no briefing to go back to. The player plans the next one without the server. */
  private land(member: Member, now: number) {
    const { connection, room } = member;
    if (connection) {
      this.sendRunSummary(connection);
      connection.send(JSON.stringify({ type: 'left', room: room.code, plan: room.plan } satisfies ServerMessage));
    }
    this.depart(member, now);
  }

  close() {
    const now = performance.now();
    for (const room of this.rooms.values()) room.close(now);
    this.archive?.close(now);
    this.rooms.clear();
    this.members.clear();
  }

  advance() {
    const now = performance.now();
    const gap = now - this.last;
    const due = this.carry + gap;
    this.carry = Math.min(due, STEP_MS * MAX_CATCH_UP);
    this.diagnostics?.scheduler(now, gap, due - this.carry);
    this.last = now;
    for (const room of this.rooms.values()) {
      if (room.emptySince !== null && now - room.emptySince > ROOM_GRACE_MS) this.remove(room, now);
    }
    for (const member of this.members) {
      const { room, connection, heardAt } = member;
      const patience = room.players.size < 2 ? ROOM_GRACE_MS : connection ? SILENT_MS : GONE_MS;
      if (now - heardAt <= patience) continue;
      this.depart(member, now);
      connection?.send(JSON.stringify({ type: 'left', room: room.code, away: true } satisfies ServerMessage));
    }
    let directoryChanged = false;
    for (; this.carry >= STEP_MS; this.carry -= STEP_MS) {
      for (const room of this.rooms.values()) {
        const phase = room.phase;
        room.step(now);
        if (room.listed && room.players.size && room.phase !== phase) directoryChanged = true;
      }
    }
    this.archive?.advance(now);
    this.saveAwards(now);
    if (directoryChanged) this.publishGames();
    if (now - this.published < SNAPSHOT_MS) return;
    this.published += SNAPSHOT_MS * Math.floor((now - this.published) / SNAPSHOT_MS);
    const snapshots = new Map<Room, string>();
    for (const connection of this.connections) {
      const { member } = connection;
      if (!member || connection.canSendSnapshot?.() === false) continue;
      const { room, cursor } = member;
      this.sendRunSummary(connection);
      if (mission(room.activity).theater) {
        connection.send(JSON.stringify(room.snapshot(cursor)));
        continue;
      }
      let snapshot = snapshots.get(room);
      if (!snapshot) {
        snapshot = JSON.stringify(room.snapshot());
        snapshots.set(room, snapshot);
      }
      connection.send(snapshot);
    }
  }
}
