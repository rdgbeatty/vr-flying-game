import type { RunArchive } from './run-archive.ts';
import type { RunStats } from './run-stats.ts';
import type { RunOutcome, RunSummary } from '../shared/run-stats.ts';
import { PoseHistory } from './pose-history.ts';
import type { HealthCursor } from './objectives/scripted.ts';
import { aimPitch, aimYaw, aircraftDefinitions, archetypes, seatId } from '../shared/aircraft.ts';
import type { AircraftDefinition, Archetype, Spawn } from '../shared/aircraft.ts';
import { boundaryClearance, maps, runwayNear, type MapDefinition, type ServicePoint } from '../shared/maps.ts';
import { lineUpOffer, lineUpSpot, serviceRunway } from '../shared/line-up.ts';
import { mission, missionBlocker, spawnPoints, suppliesPayload, type MissionDefinition } from '../shared/missions/catalog.ts';
import {
  aircraftOptions, aircraftSlots, arcadeMissions, crewedAircraft, defaultPlan, lessonToBuy, missionOpen, nextMission, normalize,
  ownsAircraft, planProblem, samePlan, sharedCrew, union, withMission, type CrewAccess, type FlightPlan, type RoomMode,
} from '../shared/missions/plan.ts';
import { INPUT_TIMEOUT_MS, neutralFlight, SIM_HZ, spawnFlight, stepFlight, STEP } from '../shared/flight.ts';
import { isGrounded } from '../shared/flight-state.ts';
import type { FlightCommand, FlightState } from '../shared/flight-state.ts';
import type { AimCommand, AircraftSnapshot, ClientMessage, RoomPhase, SeatSnapshot, SeatSwapRequest, Snapshot } from '../shared/protocol.ts';

import type { Activity, WeaponCommand, WeaponReadout } from '../shared/strike.ts';
import { cycleRotaryHold } from '../shared/rotary-wing.ts';
import { aircraftFit, fittedAircraft, payloadItem } from '../shared/upgrades.ts';
import { gunnerReach, standardReach, type CrewReadout, type CrewWeapon } from '../shared/weapons.ts';
import { clamp, orientationFromEuler, type Vec3 } from '../shared/flight-math.ts';
import type { LaserRay } from '../shared/laser.ts';
import { copyCrewPose, POSE_TIMEOUT_MS, showsCrewmate, type CrewPose, type DeskFigure } from '../shared/crew-pose.ts';
import { loadCrew, loadWeapons, StrikeRange } from './strike.ts';
import { createService, refitService, serviceReadout, stepService } from './service.ts';
import { approachSpawn, updateBoundary, type BoundaryRecovery } from './aircraft-recovery.ts';
import { checkpointSpawn, placeLabel, type CheckpointPlace } from './checkpoint.ts';
import { captureStraightLevel, headingOf, straightLevelCommand, type StraightLevel } from './straight-level.ts';
import { clearedMissions, items, toolItems, type Item, type Profile } from '../shared/progression.ts';
import { completionPayouts, emptyEarnings, killPayout, objectivePayout, type Payout, type RunEarnings } from '../shared/rewards.ts';
import type { Award } from './profiles.ts';

const noService: readonly ServicePoint[] = [];

interface Player {
  profileId?: string;
  /**
   * The profile's items. In Arcade the crew may fly any aircraft one of its players owns, but a player's bombs and
   * gunner tools serve only the seat they are in ([ADR 64](../../docs/adr/64-progression-and-economy.md)).
   */
  owned: readonly Item[];
  balance: number;
  /** Missions the profile has completed. In arcade the crew may fly any mission one of its players has opened. */
  cleared: readonly Activity[];
  /** The chosen seat. In briefing it is a reservation; while flying the player is aboard. */
  seat: SeatSnapshot | null;
  /** The single-seater this player chose to bring when the host flies one. A mission that cannot use it gets a substitute. */
  wingman: Archetype;
  ready: boolean;
  lastSequence: number;
  turretUntil: number;
  turretArmed: boolean;
  /** Ticks between the server and the aircraft pose this player's client showed, from their latest input. */
  viewLag: number;
  flight: { command: FlightCommand; expires: number; weapons?: WeaponCommand } | null;
  /** The latest figure of a VR player at their dispatch desk, relayed to the other desk ([ADR 98](../../docs/adr/98-two-desks.md)). */
  desk?: { value: DeskFigure; expires: number };
  /** The latest tracked head and hands from a VR player, relayed to a crewmate in the same cabin. */
  pose?: { value: CrewPose; expires: number };
  /** A gunner's held designator beam, from their latest aim ([ADR 63](../../docs/adr/63-gunner-tools.md)). */
  laser?: { ray: LaserRay; expires: number };
  /** A gunner's held Seeker, pointing along its ray, from their latest aim. */
  seeker?: { ray: LaserRay; expires: number };
}

export interface Aircraft extends BoundaryRecovery {
  spawn: Spawn;
  /** The aircraft as this pilot's upgrades fit it, and which those are (upgrades.ts). */
  config: AircraftDefinition;
  fit: number;
  state: FlightState;
  aim: AimCommand;
  generation: number;
  health: number;
  lossCause?: AircraftSnapshot['lossCause'];
  respawnAt?: number;
  pilot: SeatSnapshot;
  weapons?: WeaponReadout;
  crew?: CrewReadout;
  service: ReturnType<typeof createService>;
  gunner?: SeatSnapshot;
  hold: number | null;
  routeLeg: number;
  autopilot?: StraightLevel;
  /** Recent poses, so guns fire from the pose each player saw. */
  history: PoseHistory;
  /** The tick at which a requested line-up moves the aircraft, once the crew's views have faded out. */
  lineUpAt?: number;
}

/** An aircraft's health and rounds, with the capacities they were counted against. */
interface Load {
  /** 0 to 1, so it carries over to a pilot with other upgrades. */
  health: number;
  weapons?: Pick<WeaponReadout, 'gun' | 'bomb'>;
  capacity?: Pick<WeaponReadout, 'gun' | 'bomb'>;
  crew?: CrewReadout['ammo'];
}

/**
 * What the crew goes back to after a loss ([ADR 96](../../docs/adr/96-checkpoints.md)): the mission as it was, and each
 * aircraft's load and the place it starts again from.
 */
interface Checkpoint {
  restore(): void;
  aircraft: Map<string, { place: CheckpointPlace; load: Load }>;
}

/** Rounds after a change of capacity. An aircraft that had fired nothing gets the new full load. */
const carriedRounds = (rounds: number | null, last: number | null | undefined, capacity: number | null) =>
  rounds === null || capacity === null ? capacity : rounds === last ? capacity : Math.min(rounds, capacity);

export interface RoomOptions {
  mode?: RoomMode;
  channel?: string;
  awardsPending?: () => boolean;
  plan?: FlightPlan;
  /** Saves arcade rewards. Sandbox rooms never award. */
  award?: (run: number, award: Award) => void;
  archive?: RunArchive;
}

type RoomMessage = Exclude<ClientMessage, { type: 'create' | 'fly' | 'close' | 'join' | 'leave' | 'ping' | 'headset-timing' |
  'profile-open' | 'purchase' | 'watch-games' | 'join-game' }>;
type BriefingPlanMessage = Extract<RoomMessage, { type: 'plan' | 'suggest' | 'aircraft' }>;
/**
 * The next step fires the first shot from the pose the client was showing when it sent `view`. A message without
 * one keeps the player's last lag: firing from the current pose instead puts the shot metres ahead of the gun.
 */
const viewLag = (tick: number, view: number | undefined, previous: number) => view === undefined ? previous : tick + 1 - view;
/** A landing counts as a service stop after a second of repairs. A mission that ends on a runway finishes before then. */
const serviceCounts = SIM_HZ;
/** From losing the aircraft or the mission to flying again. */
const RESPAWN_TICKS = 5 * SIM_HZ;
/** Time for both crew views to fade out before a line-up moves the aircraft. */
/** How far a pilot moves the stick or pedals, out of 1, before it ends Heading Hold. The stick has no dead zone (ADR 100). */
const holdBreak = 0.17;
const LINE_UP_TICKS = Math.round(0.3 * SIM_HZ);

function aircraftSnapshot({ spawn, fit, state, generation, health, lossCause, respawnAt, boundary, aim, weapons, crew, hold, routeLeg, autopilot, service,
  lineUpAt }: Aircraft,
  definition: MissionDefinition): AircraftSnapshot {
  const [x, , z] = state.position;
  const [vx, , vz] = state.velocity;
  const route = definition.route;
  const needsTakeover = isGrounded(state) ||
    boundaryClearance(maps[definition.map].bounds, x + vx * 9, z + vz * 9) <= 0;
  return {
    id: spawn.id, archetype: spawn.archetype, ...(fit ? { fit } : {}), generation, aim: { ...aim },
    position: [...state.position], velocity: [...state.velocity], orientation: [...state.orientation],
    throttle: state.throttle, assist: state.assist,
    ...(definition.intensity === 'aa' ? { health, lossCause, respawnAt, boundary } : {}),
    ...(route ? { route: { leg: routeLeg + 1, total: route.length } } : {}),
    ...(autopilot ? { autopilot: needsTakeover ? 'take-controls' as const : 'active' as const } : {}),
    ...(weapons ? { weapons: { ...weapons } } : {}),
    ...(state.model === 'rotary-wing' && state.landed ? { landed: true as const } : {}),
    ...(service.point ? { service: serviceReadout(service) } : {}),
    ...(lineUpAt !== undefined ? { liningUp: true as const } : {}),
    ...(state.model === 'rotary-wing' && state.hold ? { rotaryHold: state.hold.anchor ? 'hover' as const : 'altitude' as const } : {}),
    ...(crew ? { crew: { ...crew, ammo: { ...crew.ammo }, readyAt: { ...crew.readyAt } }, headingHold: hold !== null } : {}),
    ...(state.model === 'fixed-wing' ? { aero: { ...state.aero } } : {}),
  };
}

/**
 * One invite's worth of play. The room moves through briefing (the host chooses a plan and players take seats),
 * flying (the server simulates aircraft and the mission) and debrief (the result is fixed until the host retries
 * or returns to the briefing). Connections and the tick carry across every run.
 */
export class Room {
  readonly players = new Map<string, Player>();
  readonly seats = new Map<string, SeatSnapshot>();
  private readonly aircraft = new Map<string, Aircraft>();
  private readonly liveTheaterAircraft: Aircraft[] = [];
  private readonly generations = new Map<string, number>();
  readonly code: string;
  readonly mode: RoomMode;
  channel?: string;
  get listed() { return this.channel !== undefined; }
  private readonly awardsPending?: () => boolean;
  private countdown = 0;
  phase: RoomPhase = 'briefing';
  plan: FlightPlan;
  /** A guest's proposed plan, waiting for the host. */
  private suggestion?: { by: string; plan: FlightPlan };
  private seatSwap?: SeatSwapRequest;
  private nextSeatSwap = 0;
  private definition: MissionDefinition;
  private strike?: StrikeRange;
  /** Each launch and retry is a new run, starting at 0. */
  private run = -1;
  /** What the current run has done so far, for its rewards: kills, and the facts its challenges check (rewards.ts). */
  private kills = 0;
  private runStart = 0;
  private losses = 0;
  private checkpoint?: Checkpoint;
  /** The last checkpoint that was not a rearm. A rearm can finish seconds before the fort falls, so losing the fort returns here. */
  private secured?: Checkpoint;
  /** The mission itself was lost, such as the convoy: everyone goes back to the checkpoint at this tick. */
  private rewindAt?: number;
  private serviced = false;
  private readonly achieved = new Set<string>();
  private readonly destroyed = new Set<string>();
  private readonly archive?: RunArchive;
  private stats?: RunStats;
  lastRun?: RunSummary;
  private readonly award?: (run: number, award: Award) => void;
  private readonly earnings = new Map<string, { earnings: RunEarnings; challenges: string[] }>();
  tick = 0;
  emptySince: number | null = null;
  /** One player's own flight, with no code to join it by ([ADR 103](../../docs/adr/103-rooms-are-for-two.md)). */
  solo = false;

  constructor(code: string, options: RoomOptions = {}) {
    this.code = code;
    this.archive = options.archive;
    this.mode = options.mode ?? 'sandbox';
    this.channel = options.channel;
    this.awardsPending = options.awardsPending;
    this.award = this.mode === 'arcade' ? options.award : undefined;
    this.plan = options.plan ?? defaultPlan(this.mode);
    this.definition = mission(this.plan.mission);
    this.buildSeats();
  }

  /** Seats follow the plan. Players keep a seat whose id survives the change. Readiness always clears. */
  private buildSeats() {
    this.countdown = 0;
    this.seats.clear();
    for (const [index, archetype] of this.plan.aircraft.entries()) {
      const aircraftId = aircraftSlots[index];
      for (const station of aircraftDefinitions[archetype].stations) {
        const id = seatId(aircraftId, station.role);
        this.seats.set(id, { id, aircraftId, role: station.role, occupant: null });
      }
    }
    for (const [id, player] of this.players) {
      const seat = player.seat && this.seats.get(player.seat.id);
      player.seat = seat && !seat.occupant ? seat : null;
      if (player.seat) player.seat.occupant = id;
      player.ready = false;
    }
  }

  /** Replaces the plan. Seats are rebuilt and readiness clears. A new mission settles any suggestion. */
  private setPlan(plan: FlightPlan) {
    if (samePlan(plan, this.plan)) return;
    if (!sameMission(plan, this.plan)) this.suggestion = undefined;
    this.plan = plan;
    this.definition = mission(plan.mission);
    this.buildSeats();
  }

  /** Players who can take a seat: everyone in sandbox, players with a flight profile in arcade. */
  private crew() {
    return [...this.players.entries()].filter(([, player]) => this.mode === 'sandbox' || player.profileId);
  }

  /**
   * Fits the briefing to the players in the room. A two-seater carries everyone and each player takes an open seat.
   * With a single-seater, the host flies it and each other player flies their own single-seater from their own pilot
   * seat. Runs after every plan, crew or profile change; it changes nothing when the crew already fits.
   */
  private arrange() {
    if (this.phase !== 'briefing' || !this.plan.aircraft.length) return;
    const crew = this.crew();
    const lead = this.plan.aircraft[0];
    const shared = crewedAircraft(lead);
    if (!shared) {
      const owned = this.crewOwned();
      const options = aircraftOptions(this.plan, this.mode, owned).filter((archetype) => !crewedAircraft(archetype));
      const aircraft = [lead];
      for (const [, player] of crew) {
        if (player === this.players.get(this.owner()!)) {
          player.wingman = lead;
          continue;
        }
        if (aircraft.length >= this.definition.maxAircraft) break;
        // Keep the player's own choice for later missions even when this one needs a substitute.
        const flown = options.includes(player.wingman) ? player.wingman :
          options.find((archetype) => this.mode === 'sandbox' || ownsAircraft(archetype, player.owned)) ?? options[0];
        if (flown) aircraft.push(flown);
      }
      if (aircraft.length !== this.plan.aircraft.length || aircraft.some((archetype, index) => archetype !== this.plan.aircraft[index])) {
        this.setPlan({ ...this.plan, aircraft });
      }
    } else if (this.plan.aircraft.length > 1) this.setPlan({ ...this.plan, aircraft: [lead] });
    // Seat everyone who can fly: wingmen in their own aircraft, a shared crew in any open seat, pilot first.
    if (!shared) {
      for (const [index, [, player]] of crew.entries()) {
        if (player.seat && player.seat.id !== seatId(aircraftSlots[index], 'pilot')) this.release(player);
      }
    }
    for (const [index, [id, player]] of crew.entries()) {
      const wanted = shared ? player.seat ?? [...this.seats.values()].find((seat) => !seat.occupant) :
        this.seats.get(seatId(aircraftSlots[index], 'pilot'));
      if (!wanted || wanted === player.seat || wanted.occupant) continue;
      this.release(player);
      this.occupy(id, player, wanted);
    }
  }

  /** Every unlock held by a player in the room. */
  private crewOwned() {
    return union([...this.players.values()].map((player) => player.owned));
  }

  /** Every unlock and completed mission held by a player in the room. */
  private crewAccess(): CrewAccess {
    const players = [...this.players.values()];
    return { owned: union(players.map((player) => player.owned)), cleared: union(players.map((player) => player.cleared)) };
  }

  /** Why this crew cannot fly the plan, such as the only player who unlocked it having left. */
  private accessProblem() {
    return this.mode === 'arcade' ? planProblem(this.plan, 'arcade', this.crewAccess()) : undefined;
  }

  /** The pilots who must buy the weapon this mission teaches before the launch. */
  private buyers(): string[] {
    if (this.mode !== 'arcade') return [];
    return [...this.players].filter(([, player]) => player.seat?.role === 'pilot' && lessonToBuy(this.plan, player)).map(([id]) => id);
  }

  private launchProblem() {
    const problem = this.accessProblem();
    if (problem) return problem;
    if (this.buyers().length) return `Buy ${items[mission(this.plan.mission).teaches!].name} in the Hangar shop first.`;
    if (this.awardsPending?.()) return 'Wait for your earnings to save before starting another flight.';
  }

  private updateCountdown() {
    if (this.phase !== 'briefing' || !this.players.size) return;
    for (const player of this.players.values()) {
      if (!player.seat || !player.ready) {
        this.countdown = 0;
        return;
      }
    }
    this.countdown = this.launchProblem() ? 0 : this.countdown || 2 * SIM_HZ;
  }

  /** Starts a run of the plan: spawns the aircraft and the mission, and boards every seated player. */
  begin(now = performance.now()) {
    const { plan } = this;
    this.countdown = 0;
    this.suggestion = undefined;
    this.definition = mission(plan.mission);
    this.aircraft.clear();
    this.run++;
    this.startRun(now);
    const scored = this.award && this.definition.rewards.length > 0;
    this.strike = plan.mission === 'flight' ? undefined : new StrikeRange(plan.mission, this.run,
      scored ? {
        kill: (target) => this.payKill(target),
        objective: (id) => {
          this.achieved.add(id);
          const payout = objectivePayout(plan.mission, this.definition.rewards, id);
          if (payout) this.pay([payout]);
        },
        complete: () => this.payCompletion(),
      } : undefined);
    if (this.strike) this.strike.stats = this.stats;
    const positions = spawnPoints(plan.mission, plan.aircraft);
    for (const [index, archetype] of plan.aircraft.entries()) this.spawnAircraft(index, archetype, positions[index]);
    for (const player of this.players.values()) {
      player.ready = false;
      player.desk = undefined;
      player.flight = null;
    }
    this.phase = 'flying';
    for (const aircraft of this.aircraft.values()) this.updateAutopilot(aircraft);
    this.saveCheckpoint();
  }

  private spawnAircraft(index: number, archetype: Archetype, position: Spawn['position']) {
    const id = aircraftSlots[index];
    const spawn: Spawn = { id, archetype, position, heading: this.definition.spawn.heading };
    const occupant = this.seats.get(seatId(id, 'pilot'))!.occupant;
    const fit = this.pilotFit(archetype, occupant ? this.players.get(occupant) : undefined);
    const config = fittedAircraft(archetype, fit);
    const weapons = this.strike && config.weaponMounts ? loadWeapons(config.weaponMounts, this.strike.activity) : undefined;
    const crew = this.strike && config.crewMounts ? loadCrew(config.crewMounts) : undefined;
    const aircraft: Aircraft = {
      spawn, config, fit, pilot: this.seats.get(seatId(id, 'pilot'))!, gunner: this.seats.get(seatId(id, 'observer')),
      health: config.health,
      state: spawnFlight(spawn, config), generation: this.nextGeneration(id), aim: { yaw: 0, pitch: 0 }, weapons, crew, hold: null, routeLeg: 0,
      service: createService(weapons, crew), history: new PoseHistory(),
    };
    this.aircraft.set(id, aircraft);
    this.stats?.newAircraft(aircraft);
    return aircraft;
  }

  /** The upgrades this pilot has for an aircraft. Practice flies every aircraft as sold. */
  private pilotFit(archetype: Archetype, player?: Player) {
    return this.mode === 'arcade' && player ? aircraftFit(archetype, player.owned) : 0;
  }

  /**
   * Fits a new pilot's upgrades in place of the last pilot's. Damage and spent ammunition carry over: health keeps its
   * share of the capacity, and rounds stay as they are within the new capacity.
   */
  private refit(aircraft: Aircraft, player: Player) {
    const { archetype } = aircraft.spawn;
    const fit = this.pilotFit(archetype, player);
    if (fit === aircraft.fit) return;
    const before = aircraft.config.health;
    aircraft.fit = fit;
    aircraft.config = fittedAircraft(archetype, fit);
    if (aircraft.health) aircraft.health = Math.max(1, Math.round(aircraft.health / before * aircraft.config.health));
    const { weapons, config: { weaponMounts } } = aircraft;
    if (!weapons || !weaponMounts || !this.strike) return;
    const full = loadWeapons(weaponMounts, this.strike.activity);
    const last = aircraft.service.pilotCapacity;
    for (const slot of ['gun', 'bomb'] as const) {
      if (weapons[slot] !== null && full[slot] !== null) weapons[slot] = carriedRounds(weapons[slot], last?.[slot], full[slot]);
    }
    refitService(aircraft.service, full);
  }

  /**
   * A player who joins wingmen in flight gets their own single-seater beside the crew's, so they can drop in without
   * waiting for the next briefing. A shared two-seater already has their seat.
   */
  private dropIn(player: Player) {
    if (this.phase === 'briefing' || sharedCrew(this.plan) || this.aircraft.size >= this.definition.maxAircraft) return;
    // Only a newcomer: profile updates for players already flying, such as earned credits, change nothing.
    if (player.seat || this.crew().length <= this.aircraft.size || (this.mode === 'arcade' && !player.profileId)) return;
    const options = aircraftOptions(this.plan, this.mode, this.crewOwned()).filter((archetype) => !crewedAircraft(archetype));
    const archetype = options.includes(player.wingman) ? player.wingman :
      options.find((entry) => this.mode === 'sandbox' || ownsAircraft(entry, player.owned)) ?? options[0];
    if (!archetype) return;
    const index = this.aircraft.size;
    const id = aircraftSlots[index];
    const seat: SeatSnapshot = { id: seatId(id, 'pilot'), aircraftId: id, role: 'pilot', occupant: null };
    this.seats.set(seat.id, seat);
    this.plan = { ...this.plan, aircraft: [...this.plan.aircraft.slice(0, index), archetype] };
    this.spawnAircraft(index, archetype, spawnPoints(this.plan.mission, this.plan.aircraft)[index]);
  }

  private startRun(now: number) {
    this.seatSwap = undefined;
    this.stats = this.archive?.create({ id: crypto.randomUUID(), run: this.run, mission: this.plan.mission,
      aircraft: [...this.plan.aircraft], players: this.players.size, startedAt: Date.now() },
    this.definition, now, this.tick);
    this.earnings.clear();
    this.kills = 0;
    this.runStart = this.tick;
    this.losses = 0;
    this.serviced = false;
    this.achieved.clear();
    this.destroyed.clear();
  }

  /** Pays every seated player. Payout ids are per mission, so prefixing the profile makes each one once-only. */
  private pay(payouts: readonly Payout[], cleared?: Award['cleared']) {
    for (const player of this.players.values()) {
      if (!player.profileId || !player.seat) continue;
      for (const { id, kind, credits, challenge } of payouts) {
        this.award?.(this.run, { id: `${player.profileId}/${id}`, profile: player.profileId, kind, credits,
          ...(cleared && kind === 'clear' ? { cleared } : {}), ...(challenge ? { challenge } : {}) });
      }
    }
  }

  /** A run's nth kill pays only when no earlier run of this profile reached n kills. */
  private payKill(target: string) {
    this.destroyed.add(target);
    const payout = killPayout(this.plan.mission, this.definition.rewards, ++this.kills, this.definition.targets.length, target);
    if (payout) this.pay([payout]);
  }

  private payCompletion() {
    const seconds = Math.round((this.tick - this.runStart) * STEP * 10) / 10;
    const { rewards, targets } = this.definition;
    const { losses, serviced, achieved: objectives, destroyed } = this;
    const run = { seconds, losses, serviced, objectives, destroyed, protectedShare: this.strike!.protectedShare };
    this.pay(completionPayouts(this.plan.mission, rewards, run, targets), { mission: this.plan.mission, seconds });
  }

  /** Whether this pilot may drop the aircraft's bombs or fire its rockets. Some missions supply them. */
  private payloadAvailable({ config: { weaponMounts } }: Aircraft, player?: Player) {
    return this.mode === 'sandbox' || suppliesPayload(this.definition) ||
      Boolean(player?.owned.includes(payloadItem(weaponMounts)));
  }

  /** Whether this gunner may use a weapon: the station's own guns, or a handheld tool they own. */
  private gunnerHolds(player: Player, weapon: CrewWeapon) {
    const item = toolItems[weapon];
    return this.mode === 'sandbox' || !item || player.owned.includes(item);
  }

  /** How far this gunner's guided weapons reach, with the upgrades they own. Practice flies without upgrades. */
  private reach({ owned }: Player) {
    return this.mode === 'arcade' ? gunnerReach(owned.includes('laser-range'), owned.includes('glide-range')) : standardReach;
  }

  private finishRun(outcome: RunOutcome) {
    if (!this.stats) return;
    this.lastRun = this.stats.finish(outcome);
    this.archive?.finished(this.lastRun);
    this.stats = undefined;
    if (this.strike) this.strike.stats = undefined;
  }

  close(now: number) {
    if (this.emptySince === null) this.stats?.clock(now, this.tick);
    this.finishRun('room-closed');
  }

  private terminalOutcome() {
    const strike = this.strike;
    if (!strike) return;
    if (strike.succeeded) return 'completed';
    if (strike.failed && !this.checkpoint) return strike.failedOnLosses ? 'failed-losses' : 'failed-objective';
    if (strike.aborted) return 'ended-by-host';
  }

  /**
   * After a completed mission, launches the next one with the same crew and seats ([ADR 65](../../docs/adr/65-mission-pacing.md)).
   * The crew keeps its aircraft when they can fly it (`withMission`). When no one owns an aircraft that can, or someone
   * lacks a seat, it waits in the briefing with the mission chosen.
   */
  private flyNext(now: number) {
    const access = this.crewAccess();
    const cleared = union([access.cleared, [this.plan.mission]]);
    const next = nextMission(this.plan.mission, cleared, access.owned);
    if (!next) return 'Every mission here is complete.';
    const arcade = this.mode === 'arcade' ? { ...access, cleared } : undefined;
    this.toBriefing();
    this.setPlan(withMission(this.plan, next, this.mode, this.players.get(this.owner()!)?.owned ?? [], access.owned));
    this.arrange();
    if ([...this.players.values()].every((player) => player.seat) && !planProblem(this.plan, this.mode, arcade) &&
      !this.buyers().length) this.begin(now);
  }

  /** Replays the current plan from the start. */
  private retry(now: number) {
    if (!this.strike) return;
    this.finishRun(this.terminalOutcome() ?? 'retried');
    this.strike.restart(++this.run);
    this.rewindAt = undefined;
    this.startRun(now);
    this.strike.stats = this.stats;
    this.phase = 'flying';
    for (const aircraft of this.aircraft.values()) {
      this.reset(aircraft);
      this.stats?.newAircraft(aircraft);
    }
    this.saveCheckpoint();
  }

  /** Lands everyone back in the briefing. Players keep their chosen seats. */
  private toBriefing() {
    this.finishRun(this.terminalOutcome() ?? 'back-to-briefing');
    this.strike = undefined;
    this.checkpoint = this.secured = this.rewindAt = undefined;
    this.aircraft.clear();
    this.seatSwap = undefined;
    this.phase = 'briefing';
    for (const player of this.players.values()) {
      player.ready = false;
      player.desk = undefined;
      player.flight = null;
      player.turretUntil = 0;
      player.turretArmed = false;
      player.laser = player.seeker = undefined;
    }
    this.arrange();
  }

  join(id: string, now = performance.now()): boolean {
    if (this.players.size >= 2 || this.players.has(id)) return false;
    this.countdown = 0;
    this.players.set(id, {
      owned: [], balance: 0, cleared: [], seat: null, wingman: 'trainer', ready: false, lastSequence: -1, flight: null, turretUntil: 0, turretArmed: false, viewLag: 0,
    });
    this.emptySince = null;
    this.stats?.clock(now, this.tick);
    this.stats?.event('crew-count', { count: this.players.size });
    this.arrange();
    if (this.mode === 'sandbox') this.dropIn(this.players.get(id)!);
    return true;
  }

  setProfile(id: string, profileId: string, profile: Profile) {
    const player = this.players.get(id);
    if (!player) return;
    player.profileId = profileId;
    player.owned = [...profile.owned];
    player.balance = profile.balance;
    player.cleared = clearedMissions(profile);
    this.arrange();
    this.dropIn(player);
    this.updateCountdown();
  }

  /** A player's window is gone. Their place waits for them, but not at the controls. */
  away(id: string, now: number) {
    const player = this.players.get(id);
    if (!player) return;
    this.stats?.clock(now, this.tick);
    if (this.phase !== 'briefing') this.release(player);
    player.ready = false;
    player.desk = player.pose = undefined;
    this.countdown = 0;
  }

  /** A saved award that paid. The debrief adds it to the player's earnings for this run. */
  recordAward(run: number, { profile, kind, credits, challenge }: Award) {
    if (run !== this.strike?.run) return;
    const paid = this.earnings.get(profile) ?? { earnings: emptyEarnings(), challenges: [] as string[] };
    paid.earnings[kind] += credits;
    if (challenge) paid.challenges.push(challenge);
    this.earnings.set(profile, paid);
  }

  debrief(profile: string) {
    return { run: this.strike?.run ?? 0, ...(this.earnings.get(profile) ?? { earnings: emptyEarnings(), challenges: [] }) };
  }

  leave(id: string, now: number) {
    const player = this.players.get(id);
    if (!player) return;
    this.stats?.clock(now, this.tick);
    const hosted = id === this.owner();
    // The player left behind was ready to fly with a crewmate, not to launch alone.
    for (const member of this.players.values()) member.ready = false;
    this.release(player);
    this.players.delete(id);
    this.stats?.event('crew-count', { count: this.players.size });
    if (this.suggestion?.by === id) this.suggestion = undefined;
    if (!this.players.size) this.emptySince = now;
    // The next host leads with their own single-seater.
    const next = this.players.get(this.owner()!);
    if (hosted && next && this.phase === 'briefing' && !sharedCrew(this.plan)) this.setPlan({ ...this.plan, aircraft: [next.wingman] });
    this.arrange();
  }

  private release(player: Player, switching = false) {
    if (!player.seat) return;
    if (this.seatSwap && (this.seatSwap.by === player.seat.occupant || this.seatSwap.to === player.seat.occupant)) {
      this.seatSwap = undefined;
    }
    this.countdown = 0;
    player.ready = false;
    const aircraft = this.aircraft.get(player.seat.aircraftId);
    if (!aircraft) {
      player.seat.occupant = null;
      player.seat = null;
      return;
    }
    this.stats?.event('seat', { aircraft: aircraft.spawn.id, role: player.seat.role, count: 0 });
    this.strike?.cancelGlide(aircraft.spawn.id);
    if (player.seat.role === 'pilot') {
      const { state } = aircraft;
      aircraft.hold = null;
      if (switching || aircraft.gunner?.occupant) {
        this.stopGunnerFire(aircraft);
        if (state.model === 'rotary-wing') state.hold = undefined;
      } else {
        this.stopGunnerFire(aircraft);
        if (aircraft.crew) this.strike?.cancelCrewShots(aircraft.spawn.id);
        if (state.model === 'fixed-wing') state.angularVelocity = [0, 0, 0];
        else {
          state.velocity = [0, 0, 0];
          state.pitch = state.bank = state.yawRate = 0;
          state.throttle = 0.5;
          state.hold = undefined;
          state.orientation = orientationFromEuler(0, state.heading, 0);
        }
      }
    }
    if (!switching && player.seat.role === 'observer') this.stopGunnerFire(aircraft);
    player.seat.occupant = null;
    player.seat = null;
    player.flight = null;
    player.pose = undefined;
    player.laser = player.seeker = undefined;
    player.turretUntil = 0;
    player.turretArmed = false;
    if (!switching) {
      this.updateAutopilot(aircraft);
      if (!this.hasPilot(aircraft)) this.stats?.trackGap(aircraft);
    }
  }

  private stopGunnerFire(aircraft: Aircraft) {
    const gunner = aircraft.gunner?.occupant && this.players.get(aircraft.gunner.occupant);
    if (gunner) {
      gunner.turretUntil = 0;
      gunner.turretArmed = false;
      gunner.laser = gunner.seeker = undefined;
    }
  }

  private updateAutopilot(aircraft: Aircraft) {
    // An autopilot always flies a crewed aircraft while its gunner is aboard without a pilot.
    if (!aircraft.pilot.occupant && aircraft.gunner?.occupant) {
      aircraft.autopilot ??= captureStraightLevel(aircraft.state);
    } else if (aircraft.autopilot) {
      this.stopGunnerFire(aircraft);
      aircraft.autopilot = undefined;
    }
  }

  private occupy(id: string, player: Player, seat: SeatSnapshot) {
    player.seat = seat;
    seat.occupant = id;
    const aircraft = this.aircraft.get(seat.aircraftId);
    if (aircraft) {
      // The last gunner may have left a tool selected that this one does not own.
      const { crew, config: { crewMounts } } = aircraft;
      if (seat.role === 'observer' && crew && crewMounts && !this.gunnerHolds(player, crew.weapon)) {
        crew.weapon = 'turret';
      }
      if (seat.role === 'pilot') this.refit(aircraft, player);
      this.updateAutopilot(aircraft);
      this.stats?.event('seat', { aircraft: aircraft.spawn.id, role: seat.role, count: 1 });
    }
  }

  private hasPilot(aircraft: Aircraft) {
    const { state } = aircraft;
    return Boolean(aircraft.pilot.occupant || aircraft.autopilot && !isGrounded(state));
  }

  handle(id: string, message: RoomMessage, now: number): string | undefined {
    const player = this.players.get(id);
    if (!player) return 'Join a room first.';
    this.stats?.clock(now, this.tick);
    const host = id === this.owner();
    if (message.type === 'claim') {
      if (this.mode === 'arcade' && !player.profileId) return 'Open a flight profile before taking a seat.';
      const seat = this.seats.get(message.seat);
      if (!seat) return 'That seat does not exist.';
      if (seat.occupant === id) return;
      const briefing = this.phase === 'briefing';
      if (briefing && !sharedCrew(this.plan)) return 'Each pilot flies their own aircraft.';
      if (seat.occupant) {
        // Crewmates aboard a two-seater trade seats in the briefing.
        const otherId = seat.occupant;
        const other = this.players.get(otherId);
        const mine = player.seat;
        if (!briefing || !other || !mine) return 'That seat is occupied.';
        this.release(player);
        this.release(other);
        this.occupy(id, player, seat);
        this.occupy(otherId, other, mine);
        return;
      }
      if (player.seat && !briefing) return 'Return to the lobby before choosing another seat.';
      this.release(player);
      this.occupy(id, player, seat);
      return;
    }
    if (message.type === 'plan' || message.type === 'suggest' || message.type === 'aircraft') {
      return this.handleBriefingPlan(id, player, host, message);
    }
    if (message.type === 'desk') {
      if (this.phase === 'briefing') player.desk = { value: message.figure, expires: now + POSE_TIMEOUT_MS };
      return;
    }
    if (message.type === 'ready') {
      if (this.phase !== 'briefing') return;
      if (!player.seat) return 'Choose a seat first.';
      player.ready = message.ready;
      this.updateCountdown();
      return;
    }
    if (message.type === 'launch') {
      if (!host) return 'Only the host can launch.';
      if (this.phase !== 'briefing') return;
      // Launching is the host's ready; every other player readies themselves.
      if ([...this.players.entries()].some(([other, { seat, ready }]) => !seat || (other !== id && !ready))) {
        return 'Every player needs a seat and to be ready.';
      }
      const problem = this.launchProblem();
      if (problem) return problem;
      this.begin(now);
      return;
    }
    if (message.type === 'briefing') {
      if (!host) return 'Only the host can return the crew to the briefing.';
      if (this.phase !== 'briefing') this.toBriefing();
      return;
    }
    if (message.type === 'release') {
      this.release(player);
      return;
    }
    if ('seq' in message) {
      if (message.seq <= player.lastSequence) return;
      player.lastSequence = message.seq;
    }
    if (message.type === 'switch-seat' || message.type === 'request-seat-swap') {
      const from = player.seat;
      const to = this.seats.get(message.seat);
      if (this.phase === 'briefing' || !from || from.id !== message.from || !to ||
        to.aircraftId !== from.aircraftId || to === from) return 'That seat change is unavailable.';
      if (message.type === 'request-seat-swap') {
        if (to.occupant !== message.peer || !this.aircraft.get(from.aircraftId)?.health) return 'That seat swap is unavailable.';
        this.seatSwap ??= { id: this.nextSeatSwap++, by: id, to: message.peer };
        return;
      }
      if (to.occupant) return 'That seat is occupied.';
      this.release(player, true);
      this.occupy(id, player, to);
      return;
    }
    if (message.type === 'accept-seat-swap') {
      const request = this.seatSwap;
      if (!request || request.id !== message.request || request.to !== id) return 'That seat swap is no longer available.';
      const other = this.players.get(request.by);
      const mine = player.seat;
      const theirs = other?.seat;
      if (!mine || !other || !theirs || mine.aircraftId !== theirs.aircraftId ||
        !this.aircraft.get(mine.aircraftId)?.health) return 'That seat swap is no longer available.';
      this.release(player, true);
      this.release(other, true);
      // Board the new pilot first so the autopilot never takes over during the exchange.
      if (theirs.role === 'pilot') {
        this.occupy(id, player, theirs);
        this.occupy(request.by, other, mine);
      } else {
        this.occupy(request.by, other, mine);
        this.occupy(id, player, theirs);
      }
      return;
    }
    if (message.type === 'restart') {
      if (!this.strike || message.run !== this.strike.run) return;
      if (!host) return 'Only the room host can restart the range.';
      // A launched mission keeps its aircraft if a crewmate leaves, but a new attempt needs the crew's own unlocks.
      const problem = this.accessProblem();
      if (problem) return problem;
      this.retry(now);
      return;
    }
    if (message.type === 'fly-next') {
      if (!this.strike?.succeeded || message.run !== this.strike.run) return;
      if (!host) return 'Only the room host can choose the next mission.';
      return this.flyNext(now);
    }
    if (message.type === 'end-mission') {
      if (message.run !== this.strike?.run) return;
      if (!host) return 'Only the room host can end the mission.';
      this.strike.abort();
      this.finishRun(this.terminalOutcome() ?? 'ended-by-host');
      for (const craft of this.aircraft.values()) this.stopGunnerFire(craft);
      return;
    }
    if (message.type === 'idle') {
      player.flight = null;
      player.pose = undefined;
      player.laser = player.seeker = undefined;
      player.turretUntil = 0;
      player.turretArmed = false;
      if (player.seat?.role === 'observer') this.strike?.idleGlide(player.seat.aircraftId);
      return;
    }
    if (!player.seat) return;
    const aircraft = this.aircraft.get(player.seat.aircraftId);
    if (!aircraft || this.definition.intensity === 'aa' && (!aircraft.health || !this.flightRuns)) return;
    const station = aircraft.config.stations.find((station) => station.role === player.seat!.role)!;
    if (message.type === 'aim' || message.type === 'flight') {
      if (message.type !== station.input || message.generation !== aircraft.generation) return;
      if (message.pose) player.pose = { value: message.pose, expires: now + POSE_TIMEOUT_MS };
    }
    if (message.type === 'crew') {
      if (message.generation !== aircraft.generation) return;
      if (message.action === 'hold') {
        if (station.role !== 'pilot') return;
        const { state } = aircraft;
        if (state.model === 'rotary-wing') cycleRotaryHold(state);
        else if (aircraft.crew) aircraft.hold = aircraft.hold === null ? headingOf(state.orientation) : null;
        if (player.flight && (aircraft.hold !== null || state.model === 'rotary-wing' && state.hold)) {
          player.flight.command = neutralFlight(state.throttle);
        }
        return;
      }
      if (!aircraft.crew || !this.strike) return;
      const { aimMount, crewMounts, laserLaunch } = aircraft.config;
      if (station.role !== 'observer' || !aimMount || !crewMounts) return;
      if (message.action === 'cycle') this.strike.cycle(aircraft.crew, crewMounts, (weapon) => this.gunnerHolds(player, weapon));
      if (message.action === 'guns' || message.action === 'cannon') {
        this.strike.load(aircraft.crew, crewMounts, message.action === 'cannon' ? 'burst' : 'turret');
      }
      if (message.action === 'drop-lock') this.strike.dropLock(aircraft.spawn.id, this.tick);
      if (!this.hasPilot(aircraft)) return;
      if (message.action === 'laser' || message.action === 'seeker') {
        if (!this.gunnerHolds(player, message.action)) return;
        const pose = aircraft.history.at(this.tick, player.viewLag - 1, aircraft.state);
        if (message.action === 'laser' && laserLaunch) {
          this.strike.fireLaser(aircraft.spawn.id, pose, crewMounts, aircraft.crew, this.tick, laserLaunch,
            this.reach(player));
        } else if (message.action === 'seeker') {
          this.strike.fireSeeker(aircraft.spawn.id, pose, crewMounts, aircraft.crew, this.tick);
        }
        return;
      }
      if (message.action === 'launch' || message.action === 'glide' && this.gunnerHolds(player, 'glide')) {
        // A launch fires at once, from the pose shown when the gunner's latest aim was sent, one tick sooner than
        // a held gun's next step.
        this.strike.fireCrew(aircraft.spawn.id, aircraft.history.at(this.tick, player.viewLag - 1, aircraft.state), aimMount,
          aircraft.aim, crewMounts, aircraft.crew, this.tick, false, this.reach(player), message.action === 'glide' ? 'glide' : undefined);
      }
      return;
    }
    if (message.type === 'aim') {
      const mount = aircraft.config.aimMount;
      if (mount) {
        // The client never offers a tool its player does not own, so a message that carries one is refused whole.
        if (message.laser && !this.gunnerHolds(player, 'laser') || message.seeker && !this.gunnerHolds(player, 'seeker')) return;
        if (message.glide) this.strike?.steerGlide(aircraft.spawn.id, message.glide, this.tick);
        player.viewLag = viewLag(this.tick, message.view, player.viewLag);
        aircraft.aim = { yaw: aimYaw(mount, message.command.yaw), pitch: aimPitch(mount, message.command.pitch) };
        player.laser = message.laser && aircraft.config.crewMounts?.laser ? { ray: message.laser, expires: now + INPUT_TIMEOUT_MS } : undefined;
        player.seeker = message.seeker && aircraft.config.crewMounts?.seeker ? { ray: message.seeker, expires: now + INPUT_TIMEOUT_MS } : undefined;
        if (aircraft.crew && this.hasPilot(aircraft)) {
          if (!message.fire) player.turretArmed = true;
          player.turretUntil = message.fire && player.turretArmed ? now + INPUT_TIMEOUT_MS : 0;
        }
      }
      return;
    }
    if (station.input !== 'flight') return;
    switch (message.type) {
      case 'drop':
        if (!this.payloadAvailable(aircraft, player)) return;
        if (message.generation === aircraft.generation && aircraft.weapons && aircraft.config.weaponMounts) {
          this.strike?.fire('bomb', aircraft.spawn.id, aircraft.state, aircraft.config.weaponMounts,
            aircraft.weapons, this.tick);
        }
        break;
      case 'flight':
        // Throttle is persistent even if transient axes expire before the next tick.
        aircraft.state.throttle = message.command.throttle;
        player.viewLag = viewLag(this.tick, message.view, player.viewLag);
        player.flight = { command: message.command, expires: now + INPUT_TIMEOUT_MS, weapons: message.weapons };
        break;
      case 'reset':
        if (this.definition.intensity === 'aa') break;
        if (this.definition.followsLead && aircraft === this.lead && this.strike) {
          this.retry(now);
          break;
        }
        this.losses++;
        this.reset(aircraft);
        break;
      case 'line-up':
        if (message.generation !== aircraft.generation || aircraft.lineUpAt !== undefined) return;
        if (!this.lineUpRunway(aircraft)) return 'Line up once service is complete, stopped on a friendly runway.';
        aircraft.lineUpAt = this.tick + LINE_UP_TICKS;
        return;
      case 'assist':
        aircraft.hold = null;
        if (aircraft.state.model === 'rotary-wing') aircraft.state.hold = undefined;
        aircraft.state.assist = !aircraft.state.assist;
        break;
    }
  }

  private handleBriefingPlan(id: string, player: Player, host: boolean, message: BriefingPlanMessage): string | undefined {
    if (this.phase !== 'briefing') return 'Return to the briefing to change the mission.';
    const arcade = this.mode === 'arcade';
    if (arcade && !player.profileId) return 'Open a flight profile first.';
    if (message.type === 'plan') {
      if (!host) return 'Only the host chooses the mission. Suggest one instead.';
      const problem = planProblem(message.plan, this.mode, arcade ? this.crewAccess() : undefined);
      if (problem) return problem;
      this.setPlan(message.plan);
      this.arrange();
      return;
    }
    if (message.type === 'suggest') {
      if (host) return 'The host chooses the mission directly.';
      if (!message.plan) {
        if (this.suggestion?.by === id) this.suggestion = undefined;
        return;
      }
      const problem = planProblem(message.plan, this.mode, arcade ? this.crewAccess() : undefined);
      if (problem) return problem;
      if (sameMission(message.plan, this.plan)) return 'That mission is already chosen.';
      this.suggestion = { by: id, plan: message.plan };
      return;
    }
    return this.chooseAircraft(player, host, message.archetype);
  }

  /**
   * A player chooses the aircraft they fly. The host's choice leads: a two-seater carries the whole crew, and a
   * single-seater lets each other player bring their own. In Arcade, anyone in the crew may supply the unlock.
   */
  private chooseAircraft(player: Player, host: boolean, archetype: Archetype): string | undefined {
    const { name } = aircraftDefinitions[archetype];
    if (this.mode === 'arcade' && !ownsAircraft(archetype, this.crewOwned())) {
      return `No one in this crew has unlocked the ${name}. Choose another aircraft.`;
    }
    const blocker = missionBlocker(this.plan.mission, archetype);
    if (blocker) return `${name} ${blocker} for ${this.definition.label}.`;
    if (host) {
      const plan = normalize({ ...this.plan, aircraft: [archetype] }, this.mode, this.mode === 'arcade' ? this.crewOwned() : []);
      if (!crewedAircraft(archetype)) player.wingman = archetype;
      this.setPlan(plan);
    } else {
      if (sharedCrew(this.plan)) return 'The host chose a two-seater. Take a seat aboard it.';
      if (crewedAircraft(archetype)) return 'Only the host chooses a two-seater. Suggest it to the host instead.';
      player.wingman = archetype;
    }
    this.arrange();
  }

  private reset(aircraft: Aircraft, spawn = aircraft.spawn) {
    this.stats?.endService(aircraft.spawn.id, false);
    this.stats?.trackGap(aircraft);
    if (aircraft.pilot.occupant) this.players.get(aircraft.pilot.occupant)!.flight = null;
    // The pilot's Assist choice survives the reset.
    const { assist } = aircraft.state;
    aircraft.state = spawnFlight(spawn, aircraft.config);
    aircraft.state.assist = assist;
    aircraft.history.clear();
    aircraft.health = aircraft.config.health;
    aircraft.respawnAt = undefined;
    aircraft.lossCause = undefined;
    aircraft.boundary = undefined;
    aircraft.warningSince = undefined;
    aircraft.recovery = undefined;
    aircraft.service.point = undefined;
    aircraft.service.ticks = 0;
    aircraft.aim = { yaw: 0, pitch: 0 };
    aircraft.generation = this.nextGeneration(aircraft.spawn.id);
    aircraft.lineUpAt = undefined;
    aircraft.routeLeg = 0;
    aircraft.hold = null;
    aircraft.autopilot = undefined;
    this.updateAutopilot(aircraft);
    this.stopGunnerFire(aircraft);
    if (aircraft.crew && aircraft.config.crewMounts) {
      this.strike?.cancelGlide(aircraft.spawn.id);
      this.strike?.cancelCrewShots(aircraft.spawn.id);
      aircraft.crew = loadCrew(aircraft.config.crewMounts);
    }
    if (this.strike && aircraft.config.weaponMounts) {
      aircraft.weapons = loadWeapons(aircraft.config.weaponMounts, this.strike.activity);
    }
  }

  private loadOf({ health, config, weapons, crew, service }: Aircraft): Load {
    return { health: health / config.health, ...(weapons ? { weapons: { gun: weapons.gun, bomb: weapons.bomb } } : {}),
      ...(service.pilotCapacity ? { capacity: { ...service.pilotCapacity } } : {}), ...(crew ? { crew: { ...crew.ammo } } : {}) };
  }

  /**
   * Records the mission and every aircraft's load as they are now. The `returning` aircraft, or all of them, start again
   * from `place`; the others keep the place they had.
   */
  private saveCheckpoint(place: CheckpointPlace = { kind: 'start' }, returning?: Aircraft) {
    const { strike, checkpoint: last } = this;
    if (!strike || !this.definition.checkpoints || strike.failed) return;
    const rewind = strike.save();
    const { kills, serviced } = this;
    const achieved = [...this.achieved], destroyed = [...this.destroyed];
    const aircraft: Checkpoint['aircraft'] = new Map();
    for (const [id, craft] of this.aircraft) {
      const before = last?.aircraft.get(id);
      const load = this.loadOf(craft);
      // Bombs already falling can finish an objective after the aircraft that dropped them is gone.
      if (!craft.health) load.health = before?.load.health ?? 1;
      aircraft.set(id, { place: !returning || returning === craft ? place : before?.place ?? { kind: 'start' }, load });
    }
    this.checkpoint = { aircraft, restore: () => {
      rewind();
      this.kills = kills;
      this.serviced = serviced;
      this.achieved.clear();
      for (const id of achieved) this.achieved.add(id);
      this.destroyed.clear();
      for (const id of destroyed) this.destroyed.add(id);
    } };
    if (place.kind !== 'field') this.secured = this.checkpoint;
    if (place.kind !== 'start') this.stats?.event('checkpoint', { id: placeLabel(place), ...(returning ? { aircraft: returning.spawn.id } : {}) });
  }

  /** Whether somebody flies another aircraft beside this one. */
  private hasWingman(aircraft: Aircraft) {
    for (const other of this.aircraft.values()) if (other !== aircraft && this.hasPilot(other)) return true;
    return false;
  }

  /** Puts a lost aircraft back in the air. */
  private recover(aircraft: Aircraft, map: MapDefinition) {
    const { checkpoint, strike } = this;
    if (!checkpoint || strike!.succeeded) {
      this.reset(aircraft, approachSpawn(aircraft.spawn, aircraft.state.position, aircraft.config, map));
      return;
    }
    // A wingman's work stands, so only the lost aircraft goes back, with the rounds it had left. Kills and rounds go
    // together: bringing back one without the other would make a loss a free rearm.
    if (this.rewindAt === undefined && this.hasWingman(aircraft)) {
      this.returnToCheckpoint(aircraft, checkpoint, map, this.loadOf(aircraft));
      return;
    }
    checkpoint.restore();
    this.stats?.event('rewind', this.rewindAt === undefined ? { aircraft: aircraft.spawn.id } : { id: 'objective' });
    this.rewindAt = undefined;
    for (const craft of this.aircraft.values()) this.returnToCheckpoint(craft, checkpoint, map);
  }

  /** The fort, the convoy or the targets are gone, but not the aircraft. Everyone goes back, as after a loss. */
  private loseObjective() {
    this.rewindAt = this.tick + RESPAWN_TICKS;
    this.checkpoint = this.secured;
    for (const aircraft of this.aircraft.values()) {
      aircraft.respawnAt = this.rewindAt;
      if (!aircraft.health) continue;
      aircraft.lossCause = 'objective';
      this.standDown(aircraft);
    }
  }

  private returnToCheckpoint(aircraft: Aircraft, { aircraft: saved }: Checkpoint, map: MapDefinition, spent?: Load) {
    const { place, load } = saved.get(aircraft.spawn.id) ?? { place: { kind: 'start' as const }, load: undefined };
    const rounds = spent ?? load;
    this.reset(aircraft, checkpointSpawn(aircraft.spawn, place, this.strike!.waypoints, aircraft.config, map, this.strike!.liveGuns()));
    const { weapons, crew, config } = aircraft;
    if (load) aircraft.health = Math.max(1, Math.round(load.health * config.health));
    if (weapons && rounds?.weapons) {
      for (const slot of ['gun', 'bomb'] as const) weapons[slot] = carriedRounds(rounds.weapons[slot], rounds.capacity?.[slot], weapons[slot]);
    }
    if (crew && rounds?.crew) {
      for (const slot of Object.keys(crew.ammo) as CrewWeapon[]) crew.ammo[slot] = Math.min(crew.ammo[slot], rounds.crew[slot]);
    }
  }

  private nextGeneration(id: string) {
    const generation = (this.generations.get(id) ?? -1) + 1;
    this.generations.set(id, generation);
    return generation;
  }

  /** The first aircraft. Missions that follow an aircraft protect or track this one. */
  private get lead() { return this.aircraft.values().next().value; }

  private get flightRuns() { return this.phase === 'flying' || this.strike?.succeeded === true; }

  private loseAircraft(aircraft: Aircraft, cause: 'crash' | 'damage') {
    if (cause === 'crash') this.stats?.damage(aircraft.spawn.id, aircraft.health, 'crash', aircraft.state.position);
    this.stats?.loss(aircraft, cause === 'crash' ? 'crash' : undefined);
    this.losses++;
    aircraft.health = 0;
    aircraft.lossCause = cause;
    this.standDown(aircraft);
    if (!this.strike!.succeeded) this.strike!.aircraftLost();
    if (this.strike!.failed && !this.checkpoint) this.phase = 'debrief';
    else aircraft.respawnAt = this.rewindAt ?? this.tick + RESPAWN_TICKS;
  }

  /** The crew waits to go back: no controls, no guns and no guided weapons in flight. */
  private standDown(aircraft: Aircraft) {
    aircraft.boundary = undefined;
    aircraft.warningSince = undefined;
    aircraft.recovery = undefined;
    if (aircraft.pilot.occupant) this.players.get(aircraft.pilot.occupant)!.flight = null;
    this.stopGunnerFire(aircraft);
    this.strike!.cancelGlide(aircraft.spawn.id);
    this.strike!.cancelCrewShots(aircraft.spawn.id);
  }

  private stepService(aircraft: Aircraft, points: Parameters<typeof stepService>[1]) {
    const complete = stepService(aircraft, points, this.stats);
    if (aircraft.service.ticks > serviceCounts) this.serviced = true;
    if (complete && this.phase === 'flying') this.saveCheckpoint({ kind: 'field', point: aircraft.service.point! }, aircraft);
  }

  step(now: number) {
    this.tick++;
    if (this.emptySince === null) this.stats?.clock(now, this.tick);
    for (const player of this.players.values()) {
      if (player.pose && now >= player.pose.expires) player.pose = undefined;
      if (player.desk && now >= player.desk.expires) player.desk = undefined;
    }
    if (this.phase === 'briefing') {
      this.updateCountdown();
      if (this.countdown && --this.countdown === 0) this.begin(now);
      return;
    }
    const { definition } = this;
    const map = maps[definition.map];
    const { bounds, terrain, servicePoints } = map;
    const theater = definition.intensity === 'aa';
    // A script sees the crew on every mission, with or without AA fire.
    const scripted = theater || definition.objective === 'scripted';
    const live = this.liveTheaterAircraft;
    live.length = 0;
    if (scripted && this.flightRuns) {
      for (const aircraft of this.aircraft.values()) {
        if (aircraft.respawnAt !== undefined && this.tick >= aircraft.respawnAt) {
          this.recover(aircraft, map);
        }
        if (aircraft.health && this.hasPilot(aircraft)) live.push(aircraft);
      }
    }
    const lead = this.lead;
    const followed = definition.followsLead ? lead : undefined;
    const pilotPresent = !definition.needsPilot || (theater ? live.length > 0 : Boolean(lead && this.hasPilot(lead)));
    const wave = this.strike?.wave;
    const observed = scripted ? live[0] : followed;
    this.strike?.step(this.tick, pilotPresent, observed?.state, observed?.spawn.id,
      live[1]?.state, live);
    const reached = this.strike?.takeCheckpoint();
    if (reached && !this.strike!.succeeded) this.saveCheckpoint({ kind: 'site', site: reached.place, toward: reached.toward });
    if (this.checkpoint && this.strike?.failed && this.rewindAt === undefined) this.loseObjective();
    for (const aircraft of live) if (!aircraft.health) this.loseAircraft(aircraft, 'damage');
    // Endless defense restocks the gunner at each new wave.
    if (definition.endless && this.strike?.wave !== wave && followed?.crew && followed.config.crewMounts) {
      followed.crew.ammo = loadCrew(followed.config.crewMounts).ammo;
    }
    const outcome = this.terminalOutcome();
    if (outcome) {
      if (this.phase === 'flying') this.phase = 'debrief';
      this.finishRun(outcome);
    }
    const halted = Boolean(definition.followsLead && this.strike?.failed);
    const held = this.rewindAt !== undefined;
    const availableService = this.phase === 'flying' && !held ? servicePoints : noService;
    for (const aircraft of this.aircraft.values()) {
      if (aircraft.lineUpAt !== undefined && this.tick >= aircraft.lineUpAt) this.lineUp(aircraft, map);
      if (!this.hasPilot(aircraft) || halted || theater && (!aircraft.health || held || !this.flightRuns)) {
        this.stats?.trackGap(aircraft);
        this.stepService(aircraft, availableService);
        continue;
      }
      const pilot = aircraft.pilot.occupant ? this.players.get(aircraft.pilot.occupant) : undefined;
      if (pilot?.flight && now >= pilot.flight.expires) pilot.flight = null;
      const { state, config, autopilot } = aircraft;
      if (theater) updateBoundary(aircraft, state, config, bounds, this.tick);
      const recovery = aircraft.recovery;
      const leverSetting = state.throttle;
      const assistedCourse = recovery ?? autopilot;
      const safeCollective = !assistedCourse && !pilot?.flight && state.model === 'rotary-wing' && config.model === 'rotary-wing';
      let command = assistedCourse ? straightLevelCommand(assistedCourse, state, config, recovery ? 0.95 : undefined) :
        pilot?.flight?.command ?? neutralFlight(safeCollective ? state.hold?.collective ?? config.defaultThrottle : leverSetting);
      if (recovery) {
        aircraft.hold = null;
        if (state.model === 'rotary-wing') state.hold = undefined;
      } else if (aircraft.hold !== null) {
        // A hand that only rests on the stick does not end the hold.
        if (Math.max(Math.abs(command.pitch), Math.abs(command.roll), Math.abs(command.yaw)) > holdBreak) {
          aircraft.hold = null;
        } else {
          let desired = aircraft.hold;
          let pitch = 0, { throttle } = state;
          const route = definition.route;
          if (route) {
            let waypoint = route[aircraft.routeLeg];
            if (Math.hypot(state.position[0] - waypoint[0], state.position[2] - waypoint[2]) < 125) {
              aircraft.routeLeg = (aircraft.routeLeg + 1) % route.length;
              waypoint = route[aircraft.routeLeg];
            }
            desired = Math.atan2(state.position[0] - waypoint[0], state.position[2] - waypoint[2]);
            pitch = clamp((waypoint[1] - state.position[1]) * 0.008 - state.velocity[1] * 0.045, -0.16, 0.16);
            // Lap after lap of turning costs speed, so it adds power once it has sunk below the route.
            if (waypoint[1] - state.position[1] > 16) throttle = Math.max(throttle, 0.52);
          }
          const error = desired - headingOf(state.orientation);
          const maxRoll = route ? 0.95 : 0.5;
          const roll = clamp(-Math.atan2(Math.sin(error), Math.cos(error)) * (route ? 2 : 1.8), -maxRoll, maxRoll);
          command = { ...neutralFlight(throttle), roll, pitch };
        }
      }
      // Lost input and Heading Hold use the existing stabilized flight mode.
      // They leave out Assist's flight-path hold, because they command pitch themselves.
      const preferredAssist = state.assist;
      const forced = Boolean(recovery || !pilot?.flight || aircraft.hold !== null);
      if (forced) state.assist = true;
      if (state.model === 'fixed-wing') state.autopilot = forced || undefined;
      const runway = runwayNear(map, state.position[0], state.position[2]);
      const crashed = stepFlight(state, command, config, STEP, runway, terrain);
      state.assist = preferredAssist;
      if (safeCollective || recovery) state.throttle = leverSetting;
      const [x, y, z] = state.position;
      if (crashed && theater) {
        this.loseAircraft(aircraft, 'crash');
        continue;
      }
      if (crashed || !theater && (y > bounds.ceiling || boundaryClearance(bounds, x, z) < 0)) {
        const cause = crashed ? 'crash' : 'boundary';
        this.stats?.damage(aircraft.spawn.id, aircraft.health, cause, state.position);
        this.stats?.loss(aircraft, cause);
        this.losses++;
        if (aircraft === followed) this.strike?.leadLost();
        this.reset(aircraft);
        continue;
      }
      this.stepService(aircraft, availableService);
      aircraft.history.record(this.tick, state);
      // Guns fire along the line each player saw: their client draws the aircraft a little in the past.
      if (pilot?.flight?.weapons?.gun && aircraft.weapons && config.weaponMounts) {
        this.strike?.fire('gun', aircraft.spawn.id, aircraft.history.at(this.tick, pilot.viewLag, state), config.weaponMounts,
          aircraft.weapons, this.tick);
      }
      if (aircraft.crew && this.strike && config.aimMount && config.crewMounts) {
        const gunner = aircraft.gunner?.occupant && this.players.get(aircraft.gunner.occupant);
        if (gunner && gunner.turretUntil > now) {
          this.strike.fireCrew(aircraft.spawn.id, aircraft.history.at(this.tick, gunner.viewLag, state), config.aimMount,
            aircraft.aim, config.crewMounts, aircraft.crew, this.tick, true);
        }
        // The designator's beam and the Seeker's ray are cast from the pose the gunner saw, like their guns.
        if (gunner && gunner.laser && gunner.laser.expires <= now) gunner.laser = undefined;
        if (gunner && gunner.seeker && gunner.seeker.expires <= now) gunner.seeker = undefined;
        const laser = gunner ? gunner.laser?.ray : undefined;
        const seeker = gunner ? gunner.seeker?.ray : undefined;
        const gunnerStation = (laser || seeker) && config.stations.find((entry) => entry.role === 'observer');
        const seen = gunner && gunnerStation ? aircraft.history.at(this.tick, gunner.viewLag, state) : state;
        this.strike.designate(aircraft.spawn.id, seen, gunnerStation || config.stations[0], gunnerStation ? laser : undefined);
        this.strike.seek(aircraft.spawn.id, seen, gunnerStation || config.stations[0], gunnerStation ? seeker : undefined, this.tick);
      }
      this.stats?.observe(aircraft, recovery ? 'recovery' : autopilot ? 'autopilot' :
        aircraft.hold !== null || state.model === 'rotary-wing' && state.hold ? 'hold' : pilot?.flight ? 'pilot' : 'idle');
    }
    if (this.stats && this.strike?.failed && !this.checkpoint) this.finishRun(this.terminalOutcome()!);
  }

  owner() { return this.players.keys().next().value ?? null; }

  /** The runway a serviced aircraft may line up on now, if any ([ADR 61](../../docs/adr/61-line-up-after-service.md)). */
  private lineUpRunway(aircraft: Aircraft, map: MapDefinition = maps[this.definition.map]) {
    const { state, service, health } = aircraft;
    if (this.phase !== 'flying' || state.model !== 'fixed-wing' || !service.point) return undefined;
    const readout = serviceReadout(service);
    return lineUpOffer(map, { ...state, service: readout, health }) ? serviceRunway(map, readout) : undefined;
  }

  /**
   * Moves a serviced aircraft to its runway's start, facing the way it already points, at idle with the brakes on.
   * It keeps its health, ammunition and completed service. A new generation tells clients the pose jumped.
   */
  private lineUp(aircraft: Aircraft, map: MapDefinition) {
    aircraft.lineUpAt = undefined;
    const runway = this.lineUpRunway(aircraft, map);
    const { state, config } = aircraft;
    if (!runway || state.model !== 'fixed-wing' || config.model !== 'fixed-wing') return;
    const { x, z, heading } = lineUpSpot(runway, state.orientation);
    state.position[0] = x;
    state.position[1] = runway.surface + config.aerodynamics.gearHeight;
    state.position[2] = z;
    state.velocity[0] = state.velocity[1] = state.velocity[2] = 0;
    state.angularVelocity[0] = state.angularVelocity[1] = state.angularVelocity[2] = 0;
    orientationFromEuler(0, heading, 0, state.orientation);
    state.throttle = state.power = 0;
    state.takeoff = undefined;
    state.aero = { angleOfAttack: 0, sideslip: 0, loadFactor: 1, stall: 'normal', onRunway: true };
    aircraft.hold = null;
    aircraft.history.clear();
    aircraft.generation = this.nextGeneration(aircraft.spawn.id);
    if (aircraft.pilot.occupant) this.players.get(aircraft.pilot.occupant)!.flight = null;
    this.stats?.event('line-up', { aircraft: aircraft.spawn.id, site: aircraft.service.point!.label, position: state.position });
  }

  /**
   * The crew's tracked poses, for each other's figures. Only a two-seater whose crew share a cabin carries them,
   * and only while both seats are taken, because nobody else is placed to see them.
   */
  private crewPoses({ spawn, pilot, gunner }: Aircraft): AircraftSnapshot['poses'] {
    if (!gunner?.occupant || !pilot.occupant || !showsCrewmate(spawn.archetype)) return undefined;
    let poses: AircraftSnapshot['poses'];
    for (const seat of [pilot, gunner]) {
      const pose = this.players.get(seat.occupant!)?.pose;
      if (pose) (poses ??= {})[seat.role] = copyCrewPose(pose.value);
    }
    return poses;
  }

  /** The gunner's held designator, for both crew to see its beam and dot. */
  private designatorReadout({ spawn, gunner }: Aircraft): AircraftSnapshot['laser'] {
    const laser = gunner?.occupant ? this.players.get(gunner.occupant)?.laser : undefined;
    if (!laser || !this.strike) return undefined;
    const spot = this.strike.designatorSpot(spawn.id);
    return { ray: [...laser.ray] as LaserRay, ...(spot ? { spot: [...spot] as Vec3 } : {}) };
  }

  /** The gunner's held Seeker: its ray, for the crewmate's figure to hold, and the target it is on or locked. */
  private seekerReadout({ spawn, gunner }: Aircraft): AircraftSnapshot['seeker'] {
    const seeker = gunner?.occupant ? this.players.get(gunner.occupant)?.seeker : undefined;
    if (!seeker || !this.strike) return undefined;
    const lock = this.strike.seekerLock(spawn.id);
    return { ray: [...seeker.ray] as LaserRay, ...(lock?.target ? { target: lock.target } : {}),
      ...(lock?.locked ? { locked: true as const } : {}), ...(lock?.far ? { far: true as const } : {}) };
  }

  get activity(): Activity { return this.plan.mission; }

  snapshot(cursor?: HealthCursor): Snapshot {
    const briefing = this.phase === 'briefing';
    const issue = this.phase !== 'flying' ? this.accessProblem() : undefined;
    let desks: Snapshot['desks'];
    if (briefing && this.players.size === 2) {
      for (const [id, { desk }] of this.players) {
        if (desk) (desks ??= {})[id] = { ...desk.value, pose: copyCrewPose(desk.value.pose) };
      }
    }
    const buyers = briefing ? this.buyers() : [];
    const { suggestion, seatSwap } = this;
    const access = this.strike?.succeeded ? this.crewAccess() : undefined;
    const next = access && nextMission(this.plan.mission, access.cleared, access.owned);
    return {
      type: 'snapshot', code: this.code, tick: this.tick, mode: this.mode, phase: this.phase, host: this.owner(),
      ...(next ? { next } : {}),
      plan: { ...this.plan, aircraft: [...this.plan.aircraft] }, players: this.players.size,
      ...(briefing && suggestion ? { suggestion: { by: suggestion.by, plan: { ...suggestion.plan, aircraft: [...suggestion.plan.aircraft] } } } : {}),
      ...(issue ? { issue } : {}),
      ...(buyers.length ? { buyers } : {}),
      ...(briefing && this.mode === 'arcade' ?
        { crewAircraft: archetypes.filter((archetype) => ownsAircraft(archetype, this.crewOwned())),
          crewMissions: arcadeMissions.filter((id) => missionOpen(id, this.crewAccess().cleared)) } : {}),
      ...(this.listed ? { listed: true as const, channel: this.channel } : {}),
      ...(this.countdown ? { starting: true as const } : {}),
      ...(desks ? { desks } : {}),
      ...(seatSwap ? { seatSwap: { ...seatSwap } } : {}),
      seats: [...this.seats.values()].map((seat) => ({
        ...seat, ...(briefing && seat.occupant && this.players.get(seat.occupant)?.ready ? { ready: true as const } : {}),
      })),
      aircraft: [...this.aircraft.values()].map((craft) => {
        const snapshot = aircraftSnapshot(craft, this.definition);
        if (!this.flightRuns) delete snapshot.respawnAt;
        const place = this.strike && !this.strike.succeeded && snapshot.respawnAt !== undefined &&
          this.checkpoint?.aircraft.get(craft.spawn.id)?.place;
        if (place) snapshot.checkpoint = placeLabel(place);
        const occupant = craft.pilot.occupant;
        if (snapshot.weapons && !this.payloadAvailable(craft, occupant ? this.players.get(occupant) : undefined)) snapshot.weapons.bomb = 0;
        const poses = this.crewPoses(craft);
        if (poses) snapshot.poses = poses;
        const laser = this.designatorReadout(craft);
        if (laser) snapshot.laser = laser;
        const seeker = this.seekerReadout(craft);
        if (seeker) snapshot.seeker = seeker;
        return snapshot;
      }),
      ...(this.strike ? { strike: this.strike.snapshot(this.owner(), cursor) } : {}),
    };
  }
}

/** Whether two plans fly the same mission. */
const sameMission = (a: FlightPlan, b: FlightPlan) => a.mission === b.mission;
