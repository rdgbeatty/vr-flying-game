import type { RunSummary } from './run-stats.ts';
import { archetypes, type Archetype, type SeatRole } from './aircraft.ts';
import type { FixedWingTelemetry, FlightCommand, FlightPose } from './flight-state.ts';
import { clamp } from './flight-math.ts';
import { readCrewPose, readDeskFigure, type CrewPose, type DeskFigure } from './crew-pose.ts';
import { readLaserRay, type LaserRay } from './laser.ts';
import type { Vec3 } from './flight-math.ts';

import { crewActions, type CrewAction, type CrewReadout } from './weapons.ts';
import { readPlan, roomModes, type FlightPlan, type RoomMode } from './missions/plan.ts';
import type { Activity, StrikeSnapshot, WeaponCommand, WeaponReadout } from './strike.ts';
import { items, type Item, type Profile } from './progression.ts';
import type { RunEarnings } from './rewards.ts';

export const PROTOCOL_VERSION = 47;
export const SOCKET_PATH = '/flight';
export const ROOM_CODE = /^[0-9A-F]{10}$/;
export interface AimCommand { yaw: number; pitch: number }
/** Steers the gunner's glide bomb `id`. */
export interface GlideSteering extends AimCommand { id: number }

/** Briefing chooses the plan, flying runs the mission, and debrief shows the result until the host retries or re-briefs. */
export type RoomPhase = 'briefing' | 'flying' | 'debrief';

export interface GameListing {
  channel: string;
  code: string;
  mode: RoomMode;
  phase: RoomPhase;
  plan: FlightPlan;
  players: number;
}

export interface FrameCost {
  samples: number;
  p50Ms: number;
  p95Ms: number;
  peakMs: number;
}

export interface FrameCount {
  p50: number;
  p95: number;
  peak: number;
}

/**
 * Why a report has GPU times or not: Quest Browser may not offer the timer extension (`unsupported`), may
 * discard every sample (`disjoint`), or may not have returned one yet (`pending`). ADR 74.
 */
export type GpuTimerStatus = 'ok' | 'unsupported' | 'disjoint' | 'pending';

/** What the client drew in the window (ADR 74). */
export interface HeadsetScene {
  /** Draw calls per frame, summed over every render pass in the frame. */
  drawCalls: FrameCount;
  /** Triangles per frame, summed over every render pass in the frame. */
  triangles: FrameCount;
  /** Texture uploads and copies in the window. */
  textureUploads: number;
  /** Shader programs linked in the window; each one compiles shaders. */
  programLinks: number;
}

export interface HeadsetFrameWork {
  cpuUpdate: FrameCost;
  cpuRender: FrameCost;
  gpuRender: FrameCost | null;
  gpuTimer?: GpuTimerStatus;
  scene?: HeadsetScene;
}

export interface HeadsetFrameReport {
  windowMs: number;
  frames: number;
  p95Ms: number;
  peakMs: number;
  slowFrames: number;
  work?: HeadsetFrameWork;
}

export interface HeadsetReport extends HeadsetFrameReport {
  runtime: 'quest' | 'emulated' | 'webxr';
  refreshHz: number | null;
  renderScale: number;
  /** The fixed foveation mode requested by the client. */
  fixedFoveation?: boolean;
  /** How the client draws the sun's shadow in its cockpit (ADR 87). */
  cockpitShadows?: 'soft' | 'hard' | 'off';
  /** The headset model from the Quest Browser user agent, such as "Quest 2", where it names one (ADR 68). */
  model?: string;
  /** Set when the `?map=off` flag hides the moving map's cockpit screen, for an A/B test (ADR 68). */
  mapHidden?: boolean;
  rttMs: number | null;
}

export type ClientMessage = { v: typeof PROTOCOL_VERSION } & (
  /**
   * Opens a flight profile, which takes over its flight or room from the window that had it
   * ([ADR 103](../../docs/adr/103-rooms-are-for-two.md)). `create` starts a new one when no profile has this code.
   */
  { type: 'profile-open'; code: string; create?: true } |
  /** One player flies alone, without a room. `seat` is their place in a two-seater. */
  { type: 'fly'; mode: RoomMode; plan: FlightPlan; seat?: SeatRole } |
  /** Opens a room for two, with the plan the player made alone. During a flight alone, that flight becomes the room. */
  { type: 'create'; mode: RoomMode; listed?: true; plan?: FlightPlan; seat?: SeatRole } |
  /** The host closes the room, which sends the other player away. */
  { type: 'close' } |
  { type: 'purchase'; item: Item } |
  { type: 'plan'; plan: FlightPlan } |
  /** A guest proposes a mission for the host to accept; null withdraws it. */
  { type: 'suggest'; plan: FlightPlan | null } |
  /**
   * A player chooses the aircraft they fly. The host's choice leads the crew; a two-seater carries both players.
   * A guest chooses their own single-seater when the host flies one.
   */
  { type: 'aircraft'; archetype: Archetype } |
  { type: 'desk'; figure: DeskFigure } |
  { type: 'ready'; ready: boolean } |
  { type: 'launch' } |
  { type: 'briefing' } |
  { type: 'end-mission'; run: number } |
  { type: 'join'; code: string } |
  { type: 'join-game'; code: string } |
  { type: 'watch-games'; watching: boolean } |
  { type: 'claim'; seat: string } |
  { type: 'switch-seat'; from: string; seat: string; seq: number } |
  { type: 'request-seat-swap'; from: string; seat: string; peer: string; seq: number } |
  { type: 'accept-seat-swap'; request: number; seq: number } |
  { type: 'release' } |
  { type: 'leave' } |
  { type: 'ping'; sent: number } |
  { type: 'headset-timing'; report: HeadsetReport } |
  { type: 'idle'; seq: number } |
  /**
   * A VR player's `pose` is their tracked head and hands, for the crewmate's figure of them. `view` is the server tick,
   * possibly fractional, of the aircraft pose the client was showing, so guns fire along the line the player saw.
   * `laser` is the beam of the designator a gunner holds, and `seeker` the pointing ray of their Seeker
   * ([ADR 63](../../docs/adr/63-gunner-tools.md)). A gunner has one of them out at a time. `glide` steers their bomb while
   * `command` still aims the guns ([ADR 85](../../docs/adr/85-gunner-stations.md)).
   */
  { type: 'flight'; seq: number; generation: number; command: FlightCommand; weapons?: WeaponCommand; pose?: CrewPose; view?: number } |
  { type: 'aim'; seq: number; generation: number; command: AimCommand; fire?: boolean; glide?: GlideSteering; pose?: CrewPose;
    view?: number; laser?: LaserRay; seeker?: LaserRay } |
  { type: 'crew'; seq: number; generation: number; action: CrewAction } |
  { type: 'drop'; seq: number; generation: number } |
  { type: 'restart'; seq: number; run: number } |
  /** The host launches the mission after a completed one ([ADR 65](../../docs/adr/65-mission-pacing.md)). */
  { type: 'fly-next'; seq: number; run: number } |
  { type: 'reset' } |
  { type: 'assist' } |
  /** Move a serviced aircraft to the start of its runway ([ADR 61](../../docs/adr/61-line-up-after-service.md)). */
  { type: 'line-up'; generation: number }
);

export interface AircraftSnapshot extends FlightPose {
  id: string;
  archetype: Archetype;
  generation: number;
  aim: AimCommand;
  /** The pilot's upgrades fitted to this aircraft, as `fittedAircraft` takes them ([ADR 64](../../docs/adr/64-progression-and-economy.md)). */
  fit?: number;
  /** Theater damage applies to the whole aircraft. Zero means it is destroyed. */
  health?: number;
  /** `objective` means the mission was lost rather than the aircraft, and the crew goes back to its checkpoint. */
  lossCause?: 'crash' | 'damage' | 'objective';
  respawnAt?: number;
  /** While waiting to return to a checkpoint, where that is. */
  checkpoint?: string;
  boundary?: 'warning' | 'returning';
  aero?: FixedWingTelemetry;
  weapons?: WeaponReadout;
  crew?: CrewReadout;
  headingHold?: boolean;
  autopilot?: 'active' | 'take-controls';
  rotaryHold?: 'hover' | 'altitude';
  landed?: true;
  service?: { point: string; percent: number };
  /** A line-up is pending: the crew's views fade out before the aircraft moves to the runway's start. */
  liningUp?: true;
  route?: { leg: number; total: number };
  /** The tracked poses of a two-seat crew sharing a cabin, sent while both seats are occupied. */
  poses?: Partial<Record<SeatRole, CrewPose>>;
  /**
   * The gunner's designator while it is out: its beam, seat-local to the gunner's station, and the dot where the server
   * found it striking terrain or a target within the designator's range.
   */
  laser?: { ray: LaserRay; spot?: Vec3 };
  /**
   * The gunner's Seeker while it is out: its pointing ray, seat-local to the gunner's station, and the target it is
   * held on. `locked` is set once it has been held there long enough to launch, and `far` while the only targets it
   * points at are too far away to lock. A locked target may be well away from the ray.
   */
  seeker?: { ray: LaserRay; target?: string; locked?: true; far?: true };
}

export interface SeatSnapshot {
  id: string;
  aircraftId: string;
  role: SeatRole;
  /** In briefing, the player who has chosen this seat. */
  occupant: string | null;
  /** In briefing, the occupant is ready to launch. */
  ready?: true;
}

export interface SeatSwapRequest { id: number; by: string; to: string }

export interface Snapshot {
  type: 'snapshot';
  tick: number;
  code: string;
  mode: RoomMode;
  phase: RoomPhase;
  /** The player who chooses the plan and can launch, retry or end a mission. */
  host: string | null;
  plan: FlightPlan;
  /** In briefing, a guest's proposed plan for the host to accept. */
  suggestion?: { by: string; plan: FlightPlan };
  /** In briefing, why this crew cannot launch the plan, such as the player who unlocked it having left. */
  issue?: string;
  /** In an Arcade briefing, the players who must buy the weapon the mission teaches before the launch (ADR 90). */
  buyers?: string[];
  /** In an Arcade briefing, the aircraft someone in the crew has unlocked, so the host can choose a crewmate's two-seater. */
  crewAircraft?: Archetype[];
  /** In an Arcade briefing, the missions someone in the crew has opened by completing the one before. */
  crewMissions?: Activity[];
  /** After a completed mission, what **Fly next** launches ([ADR 65](../../docs/adr/65-mission-pacing.md)). */
  next?: Activity;
  listed?: true;
  channel?: string;
  starting?: true;
  desks?: Record<string, DeskFigure>;
  players: number;
  seats: SeatSnapshot[];
  seatSwap?: SeatSwapRequest;
  aircraft: AircraftSnapshot[];
  strike?: StrikeSnapshot;
}

export type ServerMessage =
  { type: 'run-summary'; room: string; summary: RunSummary } |
  /** `solo` is a flight alone: nobody else can join it. */
  { type: 'welcome'; v: typeof PROTOCOL_VERSION; playerId: string; code: string; solo?: true; headsetLogging?: true } |
  /**
   * The player is out of this room or flight: the host `closed` it, they were `away` too long, or a flight alone ended
   * with `plan` as the next one.
   */
  { type: 'left'; room: string; closed?: true; away?: true; plan?: FlightPlan } |
  /** The same player opened the game in another window, which has their flight or room now. */
  { type: 'replaced' } |
  { type: 'games'; games: GameListing[] } |
  { type: 'error'; message: string } |
  { type: 'pong'; sent: number } |
  { type: 'profile'; profile: Profile; code?: string } |
  { type: 'progress-error'; message: string } |
  /** No profile has this code. */
  { type: 'profile-missing'; code: string } |
  /** `challenges` lists those this run paid for (`Profile.challenges`). */
  { type: 'earnings'; room: string; run: number; earnings: RunEarnings; challenges: readonly string[] } |
  Snapshot;

const validSequence = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const bounded = (value: unknown, min: number, max: number): value is number =>
  finite(value) && value >= min && value <= max;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ?
    value as Record<string, unknown> : null;
}

function readFrameCost(value: unknown, frames: number, windowMs: number): FrameCost | null {
  const data = record(value);
  if (!data) return null;
  const { samples, p50Ms, p95Ms, peakMs } = data;
  if (!validSequence(samples) || samples < 1 || samples > frames ||
    !bounded(peakMs, 0, windowMs) || !bounded(p95Ms, 0, peakMs) || !bounded(p50Ms, 0, p95Ms)) return null;
  return { samples, p50Ms, p95Ms, peakMs };
}

function readFrameCount(value: unknown, max: number): FrameCount | null {
  const data = record(value);
  if (!data) return null;
  const { p50, p95, peak } = data;
  if (!bounded(peak, 0, max) || !bounded(p95, 0, peak) || !bounded(p50, 0, p95) ||
    !Number.isInteger(p50) || !Number.isInteger(p95) || !Number.isInteger(peak)) return null;
  return { p50, p95, peak };
}

function readHeadsetScene(value: unknown): HeadsetScene | null {
  const data = record(value);
  if (!data) return null;
  const drawCalls = readFrameCount(data.drawCalls, 100_000);
  const triangles = readFrameCount(data.triangles, 100_000_000);
  const { textureUploads, programLinks } = data;
  if (!drawCalls || !triangles || !validSequence(textureUploads) || textureUploads > 1_000_000 ||
    !validSequence(programLinks) || programLinks > 100_000) return null;
  return { drawCalls, triangles, textureUploads, programLinks };
}

function readHeadsetReport(value: unknown): HeadsetReport | null {
  const data = record(value);
  if (!data) return null;
  const { windowMs, frames, p95Ms, peakMs, slowFrames, runtime, refreshHz, renderScale, rttMs } = data;
  if (!bounded(windowMs, 10_000, 30_000) || !validSequence(frames) || frames < 1 || frames > 9000 ||
    !bounded(peakMs, 0.01, windowMs) || !bounded(p95Ms, 0.01, peakMs) ||
    !validSequence(slowFrames) || slowFrames > frames ||
    (runtime !== 'quest' && runtime !== 'emulated' && runtime !== 'webxr') ||
    (refreshHz !== null && !bounded(refreshHz, 20, 300)) || !bounded(renderScale, 0.25, 2) ||
    (rttMs !== null && !bounded(rttMs, 0, 5000))) return null;
  const report: HeadsetReport = { windowMs, frames, p95Ms, peakMs, slowFrames, runtime, refreshHz, renderScale, rttMs };
  if (data.fixedFoveation !== undefined) {
    if (typeof data.fixedFoveation !== 'boolean') return null;
    report.fixedFoveation = data.fixedFoveation;
  }
  if (data.cockpitShadows !== undefined) {
    if (data.cockpitShadows !== 'soft' && data.cockpitShadows !== 'hard' && data.cockpitShadows !== 'off') return null;
    report.cockpitShadows = data.cockpitShadows;
  }
  if (data.model !== undefined) {
    if (typeof data.model !== 'string' || !/^[A-Za-z0-9 ]{1,24}$/.test(data.model)) return null;
    report.model = data.model;
  }
  if (data.mapHidden !== undefined) {
    if (data.mapHidden !== true) return null;
    report.mapHidden = true;
  }
  if (data.work !== undefined) {
    const work = record(data.work);
    if (!work) return null;
    const cpuUpdate = readFrameCost(work.cpuUpdate, frames, windowMs);
    const cpuRender = readFrameCost(work.cpuRender, frames, windowMs);
    const gpuRender = readFrameCost(work.gpuRender, frames, windowMs);
    if (!cpuUpdate || !cpuRender || (work.gpuRender !== null && !gpuRender)) return null;
    report.work = { cpuUpdate, cpuRender, gpuRender };
    if (work.gpuTimer !== undefined) {
      if (work.gpuTimer !== 'ok' && work.gpuTimer !== 'unsupported' && work.gpuTimer !== 'disjoint' &&
        work.gpuTimer !== 'pending') return null;
      report.work.gpuTimer = work.gpuTimer;
    }
    if (work.scene !== undefined) {
      const scene = readHeadsetScene(work.scene);
      if (!scene) return null;
      report.work.scene = scene;
    }
  }
  return report;
}

function readGlideSteering(value: unknown): GlideSteering | null {
  const data = record(value);
  if (!data || !validSequence(data.id) || !finite(data.yaw) || !finite(data.pitch)) return null;
  return { id: data.id, yaw: clamp(data.yaw), pitch: clamp(data.pitch) };
}

export function readClientMessage(json: string): ClientMessage | null {
  let payload: unknown;
  try { payload = JSON.parse(json); } catch { return null; }
  const data = record(payload);
  if (!data || data.v !== PROTOCOL_VERSION) return null;
  const v = PROTOCOL_VERSION;
  switch (data.type) {
    case 'profile-open':
      return typeof data.code === 'string' && /^[0-9a-f]{64}$/.test(data.code) && (data.create === undefined || data.create === true) ?
        { v, type: data.type, code: data.code, ...(data.create ? { create: true as const } : {}) } : null;
    case 'purchase':
      return typeof data.item === 'string' && Object.hasOwn(items, data.item) ?
        { v, type: data.type, item: data.item as Item } : null;
    case 'plan': {
      const plan = readPlan(data.plan);
      return plan ? { v, type: data.type, plan } : null;
    }
    case 'suggest': {
      if (data.plan === null) return { v, type: data.type, plan: null };
      const plan = readPlan(data.plan);
      return plan ? { v, type: data.type, plan } : null;
    }
    case 'aircraft':
      return archetypes.some((archetype) => archetype === data.archetype) ?
        { v, type: data.type, archetype: data.archetype as Archetype } : null;
    case 'desk': {
      const figure = readDeskFigure(data.figure);
      return figure ? { v, type: data.type, figure } : null;
    }
    case 'ready':
      return typeof data.ready === 'boolean' ? { v, type: data.type, ready: data.ready } : null;
    case 'launch':
    case 'briefing':
    case 'close':
      return { v, type: data.type };
    case 'end-mission':
      return validSequence(data.run) ? { v, type: data.type, run: data.run } : null;
    case 'create':
    case 'fly': {
      const mode = roomModes.find((entry) => entry === data.mode);
      const plan = data.plan === undefined ? undefined : readPlan(data.plan);
      const { seat } = data;
      if (!mode || plan === null || (seat !== undefined && seat !== 'pilot' && seat !== 'observer')) return null;
      const place = seat ? { seat } as const : {};
      if (data.type === 'fly') return plan ? { v, type: data.type, mode, plan, ...place } : null;
      return data.listed === undefined || data.listed === true ?
        { v, type: data.type, mode, ...(data.listed ? { listed: true as const } : {}), ...(plan ? { plan } : {}), ...place } : null;
    }
    case 'join':
    case 'join-game':
      return typeof data.code === 'string' && ROOM_CODE.test(data.code) ?
        { v, type: data.type, code: data.code } : null;
    case 'watch-games':
      return typeof data.watching === 'boolean' ? { v, type: data.type, watching: data.watching } : null;
    case 'claim':
      return typeof data.seat === 'string' && data.seat.length <= 32 ?
        { v, type: data.type, seat: data.seat } : null;
    case 'switch-seat':
    case 'request-seat-swap': {
      const { from, seat, seq, peer } = data;
      if (typeof from !== 'string' || from.length > 32 || typeof seat !== 'string' || seat.length > 32 || !validSequence(seq)) return null;
      if (data.type === 'switch-seat') return { v, type: data.type, from, seat, seq };
      return typeof peer === 'string' && peer.length <= 64 ? { v, type: data.type, from, seat, peer, seq } : null;
    }
    case 'accept-seat-swap':
      return validSequence(data.request) && validSequence(data.seq) ?
        { v, type: data.type, request: data.request, seq: data.seq } : null;
    case 'ping':
      return finite(data.sent) ? { v, type: data.type, sent: data.sent } : null;
    case 'headset-timing': {
      const report = readHeadsetReport(data.report);
      return report ? { v, type: data.type, report } : null;
    }
    case 'crew':
      return validSequence(data.seq) && validSequence(data.generation) && crewActions.some((action) => action === data.action) ?
        { v, type: data.type, seq: data.seq, generation: data.generation, action: data.action as CrewAction } : null;
    case 'drop':
      return validSequence(data.seq) && validSequence(data.generation) ?
        { v, type: data.type, seq: data.seq, generation: data.generation } : null;
    case 'line-up':
      return validSequence(data.generation) ? { v, type: data.type, generation: data.generation } : null;
    case 'restart':
    case 'fly-next':
      return validSequence(data.seq) && validSequence(data.run) ?
        { v, type: data.type, seq: data.seq, run: data.run } : null;
    case 'idle':
      return validSequence(data.seq) ? { v, type: data.type, seq: data.seq } : null;
    case 'release':
    case 'leave':
    case 'reset':
    case 'assist':
      return { v, type: data.type };
    case 'flight':
    case 'aim': {
      const command = record(data.command);
      if (!command || !validSequence(data.seq) || !validSequence(data.generation) ||
        !finite(command.pitch) || !finite(command.yaw)) return null;
      const motion = { pitch: clamp(command.pitch), yaw: clamp(command.yaw) };
      const pose = data.pose === undefined ? undefined : readCrewPose(data.pose);
      if (pose === null) return null;
      if (data.view !== undefined && !(finite(data.view) && data.view >= 0)) return null;
      const header = { v, seq: data.seq, generation: data.generation, ...(pose ? { pose } : {}),
        ...(data.view !== undefined ? { view: data.view } : {}) } as const;
      if (data.type === 'aim') {
        if (data.fire !== undefined && typeof data.fire !== 'boolean') return null;
        const glide = data.glide === undefined ? undefined : readGlideSteering(data.glide);
        if (glide === null) return null;
        const laser = data.laser === undefined ? undefined : readLaserRay(data.laser);
        if (laser === null) return null;
        const seeker = data.seeker === undefined ? undefined : readLaserRay(data.seeker);
        if (seeker === null || laser && seeker) return null;
        return { ...header, type: data.type, command: motion, ...(data.fire === true ? { fire: true } : {}),
          ...(glide ? { glide } : {}),
          ...(laser ? { laser: [...laser] as LaserRay } : {}), ...(seeker ? { seeker: [...seeker] as LaserRay } : {}) };
      }
      if (!finite(command.roll) || !finite(command.throttle)) return null;
      const weapons = record(data.weapons);
      if (data.weapons !== undefined &&
        (!weapons || typeof weapons.gun !== 'boolean' || typeof weapons.assist !== 'boolean')) return null;
      return { ...header, type: data.type, command: {
        ...motion, roll: clamp(command.roll), throttle: clamp(command.throttle, 0, 1),
      }, ...(weapons ? { weapons: { gun: weapons.gun === true, assist: weapons.assist === true } } : {}) };
    }
    default: return null;
  }
}
