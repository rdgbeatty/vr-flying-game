import type { RunArchive } from './run-archive.ts';
import type { HealthCursor } from './objectives/scripted.ts';
import { mission } from '../shared/missions/catalog.ts';
import { STEP } from '../shared/flight.ts';
import { PROTOCOL_VERSION, readClientMessage, type GameListing, type ServerMessage } from '../shared/protocol.ts';
import { Room } from './room.ts';
import { HEADSET_REPORT_MIN_INTERVAL_MS, type FlightDiagnostics } from './headset-timing.ts';
import { profileId, type Award, type Profiles } from './profiles.ts';

const ROOM_GRACE_MS = 5 * 60_000;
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

interface Connection {
  send: (message: string) => void;
  canSendSnapshot?: () => boolean;
  membership?: { room: Room; playerId: string; cursor: HealthCursor; lastRun?: string };
  headset?: { id: string; nextReportAt: number; nextHeadlineAt: number };
  profile?: string;
  openingProfile?: Promise<void>;
  watchingGames: boolean;
}

export class RoomServer {
  private readonly rooms = new Map<string, Room>();
  private readonly connections = new Set<Connection>();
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
        this.leave(connection);
        this.connections.delete(connection);
      },
      get joined() { return Boolean(connection.membership); },
      get watchingGames() { return connection.watchingGames; },
      get profile() { return connection.profile; },
    };
  }

  private leave(connection: Connection) {
    if (!connection.membership) return;
    const { room, playerId } = connection.membership;
    room.leave(playerId, performance.now());
    connection.membership = undefined;
    connection.watchingGames = false;
    if (room.listed) this.publishGames();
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
      if (room.channel && room.players.size) {
        games.push({ channel: room.channel, code: room.code, mode: room.mode, phase: room.phase, plan: { ...room.plan }, players: room.players.size });
      }
    }
    return { type: 'games', games } satisfies ServerMessage;
  }

  private publishGames() {
    let message: string | undefined;
    for (const connection of this.connections) {
      if (!connection.watchingGames || (connection.membership && !connection.membership.room.canBrowse)) continue;
      message ??= JSON.stringify(this.listedGames());
      connection.send(message);
    }
  }

  private sendRunSummary(connection: Connection) {
    const membership = connection.membership;
    const summary = membership?.room.lastRun;
    if (!membership || !summary || membership.lastRun === summary.id) return;
    connection.send(JSON.stringify({ type: 'run-summary', room: membership.room.code, summary } satisfies ServerMessage));
    membership.lastRun = summary.id;
  }

  private sendEarnings(connection: Connection, room: Room) {
    if (room.mode !== 'arcade' || !connection.profile) return;
    connection.send(JSON.stringify({
      type: 'earnings', room: room.code, ...room.debrief(connection.profile),
    } satisfies ServerMessage));
  }

  private async openProfile(connection: Connection, savedCode: string | undefined) {
    const send = (message: ServerMessage) => connection.send(JSON.stringify(message));
    if (connection.profile && connection.membership) {
      return send({ type: 'progress-error', message: 'Leave the room before switching flight profiles.' });
    }
    try {
      const code = savedCode ?? randomHex(32);
      const id = await profileId(code);
      if (!this.connections.has(connection)) return;
      const profile = savedCode ? this.profiles!.get(id) : this.profiles!.create(id);
      if (!profile) return send({ type: 'profile-missing', code });
      const membership = connection.membership;
      if (membership && !membership.room.setProfile(membership.playerId, id, profile)) {
        return send({ type: 'progress-error', message: 'This flight profile is already in the room.' });
      }
      connection.profile = id;
      send({ type: 'profile', profile, code });
      if (membership) this.sendEarnings(connection, membership.room);
    } catch {
      send({ type: 'progress-error', message: 'Flight profiles are unavailable. Try again shortly.' });
    }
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
          if (connection.membership?.room.mode === 'arcade') {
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
    for (const connection of this.connections) {
      const profile = connection.profile && changed.profiles.get(connection.profile);
      if (profile) {
        connection.membership?.room.setProfile(connection.membership.playerId, connection.profile!, profile);
        connection.send(JSON.stringify({ type: 'profile', profile } satisfies ServerMessage));
        if (connection.membership) this.sendEarnings(connection, connection.membership.room);
      }
    }
  }

  private receive(connection: Connection, text: string | null): void | Promise<void> {
    const send = (message: ServerMessage) => connection.send(JSON.stringify(message));
    const error = (message: string) => send({ type: 'error', message });
    const message = text === null ? null : readClientMessage(text);
    if (!message) return error('Invalid message or protocol version. Reload the game if it has been updated.');
    const now = performance.now();
    if (message.type === 'ping') return send({ type: 'pong', sent: message.sent });
    if (message.type === 'watch-games') {
      // Someone may join by invite just as a lone player starts looking, so this is not an error.
      connection.watchingGames = message.watching && (!connection.membership || connection.membership.room.canBrowse);
      if (connection.watchingGames) send(this.listedGames());
      return;
    }
    if (message.type === 'profile-open' || message.type === 'purchase' || (message.type === 'create' && message.mode === 'arcade')) {
      const unavailable = () => send({ type: 'progress-error', message: 'Flight progression is unavailable. Try again shortly.' });
      if (!this.profiles) return unavailable();
      if (message.type === 'profile-open') {
        return connection.openingProfile ??= this.openProfile(connection, message.code)
          .finally(() => { connection.openingProfile = undefined; });
      }
      if (!connection.profile) return error('Open a flight profile first.');
      if (this.retryAwardsAt) return unavailable();
      if (message.type === 'purchase') {
        const membership = connection.membership;
        if (membership && membership.room.phase !== 'briefing' && membership.room.players.get(membership.playerId)?.seat) {
          return error('Return to the lobby before buying anything.');
        }
        try {
          const profile = this.profiles.purchase(connection.profile, message.item);
          if (!profile) return send({ type: 'progress-error', message: 'You need more credits for that.' });
          if (membership) membership.room.setProfile(membership.playerId, connection.profile, profile);
          return send({ type: 'profile', profile });
        } catch {
          return unavailable();
        }
      }
    }
    if (message.type === 'leave') {
      this.leave(connection);
      return send({ type: 'left' });
    }
    if (message.type === 'create' || message.type === 'join' || message.type === 'join-game') {
      const previous = connection.membership;
      if (previous && !(message.type === 'join-game' && previous.room.canBrowse)) return error('Leave the current room first.');
      // A client may open its saved profile alongside the join. Check that identity before abandoning a room.
      if (previous && connection.openingProfile && message.type === 'join-game' && this.rooms.get(message.code)?.mode === 'arcade') {
        return connection.openingProfile.then(() => {
          if (!this.connections.has(connection) || connection.membership !== previous) return;
          if (!connection.profile) return error('Open a flight profile first.');
          return this.receive(connection, text);
        });
      }
      let room: Room | undefined;
      let profile: ReturnType<Profiles['get']>;
      try {
        profile = connection.profile ? this.profiles?.get(connection.profile) : undefined;
      } catch {
        return error('Flight profiles are unavailable. Try again shortly.');
      }
      if (message.type === 'create') {
        if (this.rooms.size >= this.maxRooms) return error('The server is at its room limit.');
        let code: string;
        do { code = randomHex(5).toUpperCase(); } while (this.rooms.has(code));
        room = new Room(code, {
          mode: message.mode, channel: message.listed ? this.newChannel() : undefined, archive: this.archive,
          awardsPending: () => this.pendingAwards.some((entry) => entry.room === room),
          award: (run, award) => this.pendingAwards.push({ room: room!, run, award }),
        });
        this.rooms.set(code, room);
      } else {
        room = this.rooms.get(message.code);
        if (message.type === 'join-game' && (!room?.listed || !room.players.size)) {
          return error('This game is no longer listed. Choose another game.');
        }
      }
      if (!room) return error('Room not found. Check the code or create a new room.');
      if (room.players.size >= 2) return error('The room already has two players.');
      const profileId = room.mode === 'arcade' ? connection.profile : undefined;
      if (profileId && [...room.players.values()].some((player) => player.profileId === profileId)) {
        return error('This flight profile is already in the room.');
      }
      const playerId = crypto.randomUUID();
      if (!room.join(playerId, now)) return error('The room already has two players.');
      if (profileId && profile) room.setProfile(playerId, profileId, profile);
      if (previous) {
        previous.room.leave(previous.playerId, now);
        previous.room.close(now);
        this.rooms.delete(previous.room.code);
      }
      connection.membership = { room, playerId, cursor: { health: [] } };
      connection.watchingGames = false;
      send({ type: 'welcome', v: PROTOCOL_VERSION, playerId, code: room.code,
        ...(this.diagnostics ? { headsetLogging: true } : {}),
      });
      this.sendEarnings(connection, room);
      if (connection.canSendSnapshot?.() !== false) {
        this.sendRunSummary(connection);
        send(room.snapshot(connection.membership.cursor));
      }
      if (room.listed) this.publishGames();
      return;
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
        headset: headset.id, aircraft: room.plan.aircraft.join('+'), mission: room.activity, seat: seat.role, players: room.players.size,
      }, message.report, headline);
      return;
    }
    if (!connection.membership) return error('Join a room first.');
    const { room, playerId } = connection.membership;
    if (message.type === 'open-game') {
      if (room.owner() !== playerId) return error('Only the host can open or close a game.');
      if (room.phase !== 'briefing') return error('Return to the briefing first.');
      if (message.open && room.listed) return;
      if (!message.open && !room.listed && room.players.size === 1) return;
      room.channel = message.open ? this.newChannel() : undefined;
      if (!message.open) {
        for (const guest of this.connections) {
          if (guest !== connection && guest.membership?.room === room) {
            this.leave(guest);
            guest.send(JSON.stringify({ type: 'left', closed: true } satisfies ServerMessage));
          }
        }
      }
      this.publishGames();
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
    }
  }

  close() {
    const now = performance.now();
    for (const room of this.rooms.values()) room.close(now);
    this.archive?.close(now);
    this.rooms.clear();
  }

  advance() {
    const now = performance.now();
    const gap = now - this.last;
    const due = this.carry + gap;
    this.carry = Math.min(due, STEP_MS * MAX_CATCH_UP);
    this.diagnostics?.scheduler(now, gap, due - this.carry);
    this.last = now;
    for (const [code, room] of this.rooms) {
      if (room.emptySince !== null && now - room.emptySince > ROOM_GRACE_MS) {
        room.close(now);
        this.rooms.delete(code);
      }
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
      const membership = connection.membership;
      if (!membership || connection.canSendSnapshot?.() === false) continue;
      const { room, cursor } = membership;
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
