import type { RunShot, RunStats } from './run-stats.ts';
import type { WeaponId } from '../shared/weapons.ts';
import { fireBlocked, muzzlePoint, wrapAngle, type AircraftDefinition, type AimMount, type Station } from '../shared/aircraft.ts';
import type { FlightPose } from '../shared/flight-state.ts';
import type { Gun } from './checkpoint.ts';
import type { ShotPose } from './pose-history.ts';
import { clamp, radians, rotateVector, type Vec3 } from '../shared/flight-math.ts';
import { SIM_HZ, STEP } from '../shared/flight.ts';
import { maps } from '../shared/maps.ts';
import { mission, startingRounds, type MissionDefinition } from '../shared/missions/catalog.ts';
import { armorUp, outerArmor } from '../shared/missions/outer-island.ts';
import { aaTuning, flakGun } from '../shared/missions/theater/damage.ts';
import type { Unit, Waypoint } from '../shared/missions/theater/types.ts';
import type { AimCommand, GlideSteering } from '../shared/protocol.ts';
import { laserTerrainDistance, laserWorld, type LaserRay } from '../shared/laser.ts';
import {
  airMarkerHeight, type GlidePose, type MissileFlight, type StrikeActivity, type StrikeEvent, type StrikeSnapshot, type WeaponReadout,
} from '../shared/strike.ts';
import { targetBlastDistance, targetHitDistance, targetHitVolume } from '../shared/target-hit-volume.ts';
import type { Terrain } from '../shared/terrain/index.ts';
import {
  blastRadius, bombLanding, bombRadius, glideFlight, gunRange, laserFlight, rocketFlight, seekerFlight, shotFlight, standardReach, type CrewMounts,
  type CrewReadout, type CrewWeapon, type GunnerReach, type PilotMounts,
  type Weapon,
} from '../shared/weapons.ts';
import { practiceScript, type MissionScript } from './mission-runtime/script.ts';
import { closeSupportScript, veteranCloseSupportScript } from './mission-runtime/scripts/close-support.ts';
import { searchScript } from './mission-runtime/scripts/search.ts';
import { northFieldRaidScript, theaterStrikeScript, veteranNorthFieldRaidScript, veteranTheaterStrikeScript } from './mission-runtime/scripts/theater-strike.ts';
import { valleyRunScript } from './mission-runtime/scripts/valley-run.ts';
import { AntiAir, type AATarget } from './mission-runtime/anti-air.ts';
import { DefenseObjective } from './objectives/defense.ts';
import { islandEscortScript } from './mission-runtime/scripts/escort.ts';
import { lessonScripts } from './mission-runtime/scripts/lessons.ts';
import { coastEscortScript, veteranCoastEscortScript } from './mission-runtime/scripts/coast-escort.ts';
import { interdictionScript } from './mission-runtime/scripts/interdiction.ts';
import { interceptScript, veteranInterceptScript } from './mission-runtime/scripts/intercept.ts';
import { supplyRunScript, veteranSupplyRunScript } from './mission-runtime/scripts/supply-run.ts';
import type { Objective, ObjectiveHost, Target } from './objectives/objective.ts';
import { ScriptedObjective, type HealthCursor } from './objectives/scripted.ts';
import { RangeObjective, TargetsObjective } from './objectives/targets.ts';

const acquireLock = Math.cos(radians(8));
const releaseLock = Math.cos(radians(12));

type Drop = StrikeSnapshot['drops'][number] & { aircraftId: string; damage: number; radius: number; stats?: RunShot };
type Projectile = {
  id: number; from: Vec3; direction: Vec3; speed: number; distance: number; traveled: number; blocked: boolean;
  aircraftId: string; damage: number; effect: 'gun' | 'burst'; station?: 'observer'; stats?: RunShot;
  /** Explosive rounds burst this wide. */
  radius: number;
};
type Glide = {
  pose: GlidePose; ray: { from: Vec3; heading: Vec3 }; damage: number; expires: number; steersUntil: number; steering: AimCommand; stats?: RunShot;
};
const glideSteeringTicks = 8;
/** A held designator's beam in the world, and where it strikes within the designator's range. */
type Designator = { from: Vec3; direction: Vec3; spot: Vec3; distance: number; struck: boolean };
/**
 * A held Seeker's ray in the world and the target it is held on, from `since`. It locks once held there for
 * `seekerFlight.lockTicks`. `far` says the only targets it points at are too far to lock. An eye that `holds` its lock last
 * saw the target at `seen`, and passes over the one the gunner `dropped` until `passUntil`.
 */
type Seeker = { from: Vec3; heading: Vec3; target?: Target; far: boolean; since: number; locked: boolean;
  holds: boolean; seen: number; dropped?: Target; passUntil: number };
/** A missile in flight. A Seeker flies to `target` while it lives. */
type Missile = MissileFlight & { damage: number; expires: number; target?: Target; stats?: RunShot };

const alongShot = (from: Vec3, direction: Vec3, distance: number): Vec3 =>
  [from[0] + direction[0] * distance, from[1] + direction[1] * distance, from[2] + direction[2] * distance];

/** Fresh pilot ammunition for a mission. */
export function loadWeapons(mounts: PilotMounts, activity: StrikeActivity): WeaponReadout {
  const { loadout } = mission(activity);
  return {
    gun: startingRounds(loadout.gun, mounts.gun.ammo), bomb: startingRounds(loadout.bomb, mounts.bomb.ammo),
    gunReadyAt: 0, bombReadyAt: 0,
  };
}

export function loadCrew(mounts: CrewMounts): CrewReadout {
  return {
    weapon: 'turret',
    ammo: { turret: mounts.turret.ammo, glide: mounts.glide?.ammo ?? 0, burst: mounts.burst?.ammo ?? 0,
      laser: mounts.laser?.ammo ?? 0, seeker: mounts.seeker?.ammo ?? 0 },
    readyAt: { turret: 0, glide: 0, burst: 0, laser: 0, seeker: 0 },
  };
}

function mountPosition(pose: ShotPose, position: Vec3, out?: Vec3): Vec3 {
  const offset = rotateVector(pose.orientation, ...position, out);
  for (let axis = 0; axis < 3; axis++) offset[axis] += pose.position[axis];
  return offset;
}

const missionScripts: Partial<Record<StrikeActivity, MissionScript>> = {
  'runtime-practice': practiceScript,
  ...lessonScripts,
  // Task 9.8
  'theater-strike': theaterStrikeScript, 'north-field-raid': northFieldRaidScript, 'valley-run': valleyRunScript, 'close-support': closeSupportScript, search: searchScript,
  escort: islandEscortScript,
  'coast-escort': coastEscortScript,
  interdiction: interdictionScript,
  intercept: interceptScript,
  'supply-run': supplyRunScript,
  // Veteran missions (ADR 64). Valley run, Search and interdiction keep their Standard rules over their own data.
  'veteran-theater-strike': veteranTheaterStrikeScript, 'veteran-north-field-raid': veteranNorthFieldRaidScript,
  'veteran-valley-run': valleyRunScript, 'veteran-close-support': veteranCloseSupportScript, 'veteran-search': searchScript,
  'veteran-coast-escort': veteranCoastEscortScript, 'veteran-interdiction': interdictionScript,
  'veteran-intercept': veteranInterceptScript, 'veteran-supply-run': veteranSupplyRunScript,
};

function createObjective(activity: StrikeActivity, definition: MissionDefinition, host: ObjectiveHost,
  terrain: Terrain): Objective {
  switch (definition.objective) {
    case 'scripted': return new ScriptedObjective(definition.theater!, missionScripts[activity]!, host, terrain);
    case 'range': return new RangeObjective();
    case 'defense': return new DefenseObjective(Boolean(definition.endless));
    default: return new TargetsObjective();
  }
}

/** Reports what Arcade pays for: each target destroyed, and completing the mission. */
export interface StrikeRewards {
  kill(target: string): void;
  objective?(id: string): void;
  complete(): void;
}

/**
 * Combat for one mission run: weapons, projectiles, drops, damage, events and score.
 * The mission's objective decides how targets move and when the run completes or fails.
 */
export class StrikeRange {
  private readonly ray = { from: [0, 0, 0] as Vec3, heading: [0, 0, 0] as Vec3 };
  private readonly terrain: Terrain;
  private readonly end: Vec3 = [0, 0, 0];
  readonly activity: StrikeActivity;
  private readonly definition: MissionDefinition;
  private readonly objective: Objective;
  private readonly antiAir?: AntiAir;
  private readonly lossLimit: number;
  private aircraftLosses = 0;
  /** The checkpoint the mission has asked for since `takeCheckpoint`. */
  private reached?: { place: Waypoint; toward?: Waypoint };
  private readonly targets: Target[];
  private readonly drops: Drop[] = [];
  private readonly glides = new Map<string, Glide>();
  private readonly designators = new Map<string, Designator>();
  private readonly seekers = new Map<string, Seeker>();
  /** Missiles in flight, by shot id. */
  private readonly missiles = new Map<number, Missile>();
  private readonly projectiles: Projectile[] = [];
  private readonly events: StrikeEvent[] = [];
  private readonly host: ObjectiveHost;
  private readonly rewards?: StrikeRewards;
  /** Air targets are hit with drone boxes and marked where they fly. */
  private readonly airTargets: boolean;
  private nextId = 0;
  private score = 0;
  private complete = false;
  private lead?: { id: string; pose: FlightPose };
  private tick = 0;
  stats?: RunStats;
  aborted = false;
  run = 0;

  constructor(activity: StrikeActivity, run = 0, rewards?: StrikeRewards,
    terrain = maps[mission(activity).map].terrain) {
    this.terrain = terrain;
    this.activity = activity;
    this.run = run;
    this.definition = mission(activity);
    const tuning = aaTuning[this.definition.aa ?? 'standard'];
    this.lossLimit = this.definition.checkpoints ? Infinity : tuning.lossLimit;
    if (this.definition.intensity === 'aa') this.antiAir = new AntiAir(terrain, tuning,
      (tick, kind, aircraft, position, end, damage) => {
        this.event(tick, kind, aircraft, position, end);
        if (kind === 'aa-fire') this.stats?.event('threat', { aircraft, source: 'flak', targetPosition: position });
        if (damage !== undefined) this.stats?.damage(aircraft, damage, 'flak', position);
      });
    this.rewards = rewards;
    this.airTargets = this.definition.markerHeight === undefined;
    this.targets = this.definition.targets.map((definition) => ({
      definition, position: [...definition.position], health: definition.health, renewAt: 0, nextShot: 0,
    }));
    this.host = {
      targets: this.targets,
      achieve: (id) => {
        this.stats?.milestone('objective', id);
        if (this.definition.theater) this.rewards?.objective?.(id);
      },
      stage: (id) => this.stats?.milestone('stage', id),
      ...(this.definition.checkpoints ? { checkpoint: (place, toward) => { this.reached = { place, toward }; } } : {}),
      assetDamage: (id, amount, position) => this.stats?.event('asset-damage', { id, amount, targetPosition: position }),
      addScore: (points) => { this.score += points; },
      complete: () => { this.complete = true; },
      fireAtLead: (from, damage) => this.fireAtLead(from, damage),
      fireAA: (gun, tick) => this.antiAir?.fire(gun, tick),
      assetFire: (from, to) => { this.event(this.tick, 'asset-fire', '', from, to); },
      clearDrops: () => { this.drops.length = 0; },
      holdDrops: () => {
        for (const drop of this.drops) {
          drop.start++;
          drop.impact++;
        }
      },
    };
    this.objective = createObjective(activity, this.definition, this.host, terrain);
    for (const target of this.targets) this.prepare(target);
  }

  /** Starts the next run; `run` numbers it when the room keeps its own count. */
  restart(run = this.run + 1) {
    this.run = run;
    this.score = 0;
    this.complete = false;
    this.aborted = false;
    this.aircraftLosses = 0;
    this.reached = undefined;
    this.events.length = 0;
    this.clearShots();
    this.objective.restart();
    for (const target of this.targets) {
      target.health = target.definition.health;
      target.renewAt = target.nextShot = 0;
      target.position = [...target.definition.position];
      this.prepare(target);
    }
  }

  private prepare(target: Target) {
    if (!this.airTargets && !this.definition.theater) {
      target.position[1] = this.terrain.heightAt(target.position[0], target.position[2]);
    }
    this.objective.prepare?.(target);
  }

  private get finished() { return this.ended || this.failed; }

  /** Completed or ended by the host. */
  get ended() { return this.aborted || this.complete; }
  get succeeded() { return this.complete; }
  get failed() { return !this.complete && (this.objective.failed || this.aircraftLosses >= this.lossLimit); }
  get failedOnLosses() { return this.aircraftLosses >= this.lossLimit; }
  get wave() { return this.objective.wave; }
  /** Health left of what the crew defends, 0 to 1. */
  get protectedShare() { return this.objective.protectedShare ?? 1; }

  aircraftLost() {
    this.aircraftLosses++;
    if (this.failed && this.antiAir) this.antiAir.shells.length = 0;
  }

  abort() {
    if (this.ended) return;
    this.aborted = true;
    this.clearShots();
  }

  /** Everything in flight, and the tools being held. */
  private clearShots() {
    this.drops.length = this.projectiles.length = 0;
    this.glides.clear();
    this.designators.clear();
    this.seekers.clear();
    this.missiles.clear();
    if (this.antiAir) this.antiAir.shells.length = 0;
  }

  /** The checkpoint the mission has asked for since the last call, if any. */
  takeCheckpoint() {
    const { reached } = this;
    this.reached = undefined;
    return reached;
  }

  /**
   * Records the mission as it is now. Calling the result brings back the targets destroyed since, and takes away
   * whatever is in flight ([ADR 96](../../docs/adr/96-checkpoints.md)). The count of aircraft lost stays.
   */
  save() {
    const { score } = this;
    const targets = this.targets.map(({ health, active, nextShot, position: [x, y, z] }) => ({ health, active, wait: nextShot - this.tick, x, y, z }));
    const objective = this.objective.save?.();
    return () => {
      this.score = score;
      this.complete = false;
      this.reached = undefined;
      this.clearShots();
      this.targets.forEach((target, i) => {
        const { health, active, wait, x, y, z } = targets[i];
        target.health = health;
        target.active = active;
        target.position = [x, y, z];
        target.nextShot = this.tick + wait;
      });
      objective?.();
    };
  }

  /** Where the mission sends the crew now. */
  get waypoints() { return this.objective.snapshot().theater?.waypoints ?? []; }

  /** Every enemy gun still standing. */
  liveGuns(): Gun[] {
    return this.targets.flatMap(({ definition, health, active, position }) => {
      const gun = health && active !== false ? flakGun(definition as Partial<Unit>) : undefined;
      return gun ? [{ position, range: gun.range }] : [];
    });
  }

  /** The lead aircraft crashed or left the play area. Missions that follow it fail. */
  leadLost() {
    if (!this.objective.leadLost || this.complete) return;
    this.objective.leadLost();
    this.drops.length = 0;
  }

  fire(kind: Weapon, aircraftId: string, pose: ShotPose, mounts: PilotMounts, weapons: WeaponReadout, tick: number) {
    const ready = kind === 'gun' ? 'gunReadyAt' : 'bombReadyAt';
    if (this.finished || weapons[kind] === 0 || weapons[ready] > tick) return;
    const payload = Boolean(this.objective.release);
    if (payload && (kind !== 'bomb' || !this.objective.release!(pose.position))) return;
    const mount = mounts[kind];
    weapons[ready] = tick + mount.cooldown;
    if (mount.id === 'rocket') {
      const pair = Math.min(rocketFlight.pair, weapons[kind] ?? rocketFlight.pair);
      if (weapons[kind] !== null) weapons[kind] -= pair;
      this.fireRockets(aircraftId, pose, mount, pair, tick);
      return;
    }
    if (weapons[kind] !== null) weapons[kind]--;

    const from = mountPosition(pose, mount.position);
    const heading = rotateVector(pose.orientation, 0, 0, -1);
    if (kind === 'gun') {
      this.fireGun(aircraftId, from, heading, pose, mount.damage, tick, 'gun', undefined, mount.id, blastRadius(mount));
    } else {
      const id = this.event(tick, 'drop', aircraftId, from);
      const landing = payload ? { to: [...this.objective.payloadTarget!] as Vec3, ticks: 35 } :
        bombLanding(from, pose.velocity, this.terrain);
      this.drops.push({
        id, from, to: landing.to, start: tick, impact: tick + landing.ticks, aircraftId, damage: mount.damage,
        radius: blastRadius(mount), stats: this.stats?.fire(aircraftId, 'pilot', mount.id, id, from, false), ...(payload ? { style: 'payload' as const } : {}),
      });
    }
  }

  /** A pair of rockets leaves the pods together, each along the nose. */
  private fireRockets(aircraftId: string, pose: ShotPose, { id: weapon, position, damage }: PilotMounts['bomb'], count: number, tick: number) {
    for (let i = 0; i < count; i++) {
      const from = mountPosition(pose, [position[0] + (i ? -1 : 1) * rocketFlight.spread, position[1], position[2]]);
      const id = this.event(tick, 'drop', aircraftId, [...from]);
      this.missiles.set(id, {
        id, kind: 'rocket', aircraftId, position: from, heading: rotateVector(pose.orientation, 0, 0, -1), damage,
        expires: tick + rocketFlight.reach / rocketFlight.speed * SIM_HZ,
        stats: this.stats?.fire(aircraftId, 'pilot', weapon, id, [...from], false),
      });
    }
  }

  private fireAtLead(position: Vec3, damage: number) {
    const lead = this.lead;
    if (!lead) return;
    const from: Vec3 = [...position];
    const id = this.event(this.tick, 'incoming', lead.id, from);
    this.stats?.event('threat', { aircraft: lead.id, source: 'enemy-fire', targetPosition: from });
    this.drops.push({ id, from, to: [...lead.pose.position], start: this.tick, impact: this.tick + 20, aircraftId: lead.id,
      damage, radius: 0, style: 'enemy' });
  }

  private aimRay(pose: ShotPose, mount: AimMount, aim: AimCommand) {
    const yaw = (mount.heading ?? 0) - aim.yaw;
    const horizontal = Math.cos(aim.pitch);
    const { from, heading } = this.ray;
    mountPosition(pose, mount.position, from);
    rotateVector(pose.orientation, -Math.sin(yaw) * horizontal, Math.sin(aim.pitch), -Math.cos(yaw) * horizontal, heading);
    return this.ray;
  }

  /** Moves to the next cycled weapon that the gunner `holds`. They always have the turret. */
  cycle(crew: CrewReadout, mounts: CrewMounts, holds: (weapon: CrewWeapon) => boolean = () => true) {
    const { order } = mounts;
    let next = order.indexOf(crew.weapon);
    do next = (next + 1) % order.length; while (!holds(order[next]) && order[next] !== 'turret');
    crew.weapon = order[next];
  }

  /** Cancels the gunner's guided missiles in flight, as an aircraft reset or a gunner leaving does. Rockets fly on. */
  cancelCrewShots(aircraftId: string) {
    for (const [id, missile] of this.missiles) {
      if (missile.aircraftId === aircraftId && missile.kind !== 'rocket') this.missiles.delete(id);
    }
  }

  cancelGlide(aircraftId: string) { this.glides.delete(aircraftId); }

  /**
   * The gunner's held designator, cast from the aircraft pose they saw, or `undefined` when nobody holds it. The
   * beam stops at the first terrain, solid or live target within the designator's range ([ADR 63](../../docs/adr/63-gunner-tools.md)).
   */
  designate(aircraftId: string, pose: ShotPose, station: Station, ray: LaserRay | undefined) {
    if (!ray || this.finished) {
      this.designators.delete(aircraftId);
      return;
    }
    let laser = this.designators.get(aircraftId);
    if (!laser) {
      laser = { from: [0, 0, 0], direction: [0, 0, 0], spot: [0, 0, 0], distance: 0, struck: false };
      this.designators.set(aircraftId, laser);
    }
    const { from, direction, spot } = laser;
    laserWorld(pose.position, pose.orientation, station, ray, from, direction);
    const range = laserFlight.designatorRange;
    let distance = laserTerrainDistance(this.terrain, from, direction, range, spot);
    for (const target of this.targets) {
      if (!target.health || target.active === false) continue;
      distance = Math.min(distance, this.targetCollision(target, from, direction, 0, distance));
    }
    laser.distance = distance;
    laser.struck = distance < range;
    for (let axis = 0; axis < 3; axis++) spot[axis] = from[axis] + direction[axis] * distance;
  }

  /** The held designator's dot, where its beam strikes within range. */
  designatorSpot(aircraftId: string): Vec3 | undefined {
    const laser = this.designators.get(aircraftId);
    return laser?.struck ? laser.spot : undefined;
  }

  /**
   * Launches a laser missile at the held designator's dot, if the dot is within the missile's reach and no other
   * of this aircraft's missiles is in flight. It leaves along the launcher bearing and turns for the dot.
   */
  fireLaser(aircraftId: string, pose: ShotPose, mounts: CrewMounts, crew: CrewReadout, tick: number,
    launch: NonNullable<AircraftDefinition['laserLaunch']>, reach: GunnerReach = standardReach) {
    const config = mounts.laser;
    const laser = this.designators.get(aircraftId);
    if (!config || this.finished || !laser?.struck || laser.distance > reach.laser || this.hasMissile(aircraftId) ||
      crew.ammo.laser === 0 || crew.readyAt.laser > tick) return false;
    const position = mountPosition(pose, launch.position);
    const bearing = launch.heading ?? 0;
    const id = this.event(tick, 'drop', aircraftId, [...position], undefined, 'observer');
    this.missiles.set(id, {
      id, kind: 'laser', aircraftId, position, heading: rotateVector(pose.orientation, -Math.sin(bearing), 0, -Math.cos(bearing)),
      damage: config.damage,
      expires: tick + (reach.laser / laserFlight.speed + laserFlight.margin) * SIM_HZ, stats: this.stats?.fire(aircraftId, 'observer', config.id, id, [...position], false),
    });
    crew.ammo.laser--;
    crew.readyAt.laser = tick + config.cooldown;
    return true;
  }

  /** Whether one of this aircraft's missiles of `kind` is in flight. */
  hasMissile(aircraftId: string, kind: Missile['kind'] = 'laser') {
    for (const missile of this.missiles.values()) if (missile.aircraftId === aircraftId && missile.kind === kind) return true;
    return false;
  }

  /**
   * The gunner's held Seeker, cast from the aircraft pose they saw, or `undefined` when nobody holds it. It holds on
   * the target `lockTarget` finds along its ray, and locks once held there for `seekerFlight.lockTicks`. Moving to another
   * target starts again ([ADR 63](../../docs/adr/63-gunner-tools.md)). One that `holds` stays on a locked target wherever
   * the ray goes ([ADR 85](../../docs/adr/85-gunner-stations.md)).
   */
  seek(aircraftId: string, pose: ShotPose, station: Station, ray: LaserRay | undefined, tick: number, holds = false) {
    if (!ray || this.finished) {
      this.seekers.delete(aircraftId);
      return;
    }
    let seeker = this.seekers.get(aircraftId);
    if (!seeker) {
      seeker = { from: [0, 0, 0], heading: [0, 0, 0], far: false, since: tick, locked: false, holds, seen: tick, passUntil: 0 };
      this.seekers.set(aircraftId, seeker);
    }
    laserWorld(pose.position, pose.orientation, station, ray, seeker.from, seeker.heading);
    if (seeker.holds && seeker.locked && this.keepsLock(seeker, pose, tick)) return;
    if (tick >= seeker.passUntil) seeker.dropped = undefined;
    const target = this.lockTarget(seeker);
    if (target !== seeker.target) {
      seeker.target = target;
      seeker.since = tick;
    }
    seeker.locked = Boolean(target) && tick - seeker.since >= seekerFlight.lockTicks;
    seeker.seen = tick;
  }

  /** Lets a locked target go. The Seeker then passes over it for a moment, so the gunner can point at the next one. */
  dropLock(aircraftId: string, tick: number) {
    const seeker = this.seekers.get(aircraftId);
    if (!seeker?.locked) return;
    seeker.dropped = seeker.target;
    seeker.passUntil = tick + seekerFlight.passTicks;
    seeker.target = undefined;
    seeker.locked = false;
  }

  /**
   * Whether an eye still has its locked target. It loses one that has gone at once, and one that is too far, behind the wings
   * or behind a hill after a second, so a ridge in passing does not break the lock.
   */
  private keepsLock(seeker: Seeker, pose: ShotPose, tick: number) {
    const target = seeker.target!;
    if (!target.health || target.active === false) return false;
    const { from } = seeker, end = this.aimPoint(target);
    const dx = end[0] - from[0], dy = end[1] - from[1], dz = end[2] - from[2], distance = Math.hypot(dx, dy, dz);
    const [nx, ny, nz] = rotateVector(pose.orientation, 0, 0, -1);
    if (distance <= seekerFlight.keep && dx * nx + dy * ny + dz * nz >= Math.cos(seekerFlight.turns) * distance &&
      !this.terrain.segmentBlocked(from, end)) {
      seeker.seen = tick;
      seeker.far = false;
    }
    return tick - seeker.seen < seekerFlight.lockTicks;
  }

  /** The target the held Seeker is on, and whether it has locked, or that what it points at is too far. */
  seekerLock(aircraftId: string): { target?: string; locked: boolean; far?: true } | undefined {
    const seeker = this.seekers.get(aircraftId);
    if (!seeker) return undefined;
    return { ...(seeker.target ? { target: seeker.target.definition.id } : {}), locked: seeker.locked,
      ...(seeker.far ? { far: true as const } : {}) };
  }

  /**
   * Launches a Seeker at its locked target. It leaves from under the fuselage along the tube's ray and flies to the
   * target on its own, so the gunner can put the tube down or lock the next one. From an eye it leaves toward the target,
   * and the eye lets the target go.
   */
  fireSeeker(aircraftId: string, pose: ShotPose, mounts: CrewMounts, crew: CrewReadout, tick: number) {
    const config = mounts.seeker;
    const seeker = this.seekers.get(aircraftId);
    const target = seeker?.locked ? seeker.target : undefined;
    if (!config || this.finished || !target?.health || target.active === false || crew.ammo.seeker === 0 ||
      crew.readyAt.seeker > tick) return false;
    const position = mountPosition(pose, seekerFlight.launch);
    const heading: Vec3 = [...seeker!.heading];
    if (seeker!.holds) {
      const to = this.aimPoint(target), distance = Math.hypot(to[0] - position[0], to[1] - position[1], to[2] - position[2]);
      for (let axis = 0; axis < 3; axis++) heading[axis] = (to[axis] - position[axis]) / distance;
    }
    const id = this.event(tick, 'drop', aircraftId, [...position], undefined, 'observer');
    this.missiles.set(id, {
      id, kind: 'seeker', aircraftId, position, heading, damage: config.damage, target,
      expires: tick + seekerFlight.seconds * SIM_HZ, stats: this.stats?.fire(aircraftId, 'observer', config.id, id, [...position], false),
    });
    crew.ammo.seeker--;
    crew.readyAt.seeker = tick + config.cooldown;
    if (seeker!.holds) this.dropLock(aircraftId, tick);
    return true;
  }

  hasGlide(aircraftId: string) { return this.glides.has(aircraftId); }

  /** Steers the bomb in flight. A command for one that has gone is ignored. */
  steerGlide(aircraftId: string, { id, yaw, pitch }: GlideSteering, tick: number) {
    const glide = this.glides.get(aircraftId);
    if (!glide || glide.pose.id !== id) return;
    glide.steering = { yaw, pitch };
    glide.steersUntil = tick + glideSteeringTicks;
  }

  idleGlide(aircraftId: string) {
    const glide = this.glides.get(aircraftId);
    if (glide) glide.steersUntil = 0;
  }

  /**
   * Fires the selected weapon, or `weapon`: the turret while its trigger is `held`, and the others once a pull. One glide
   * bomb flies at a time, and the guns work meanwhile.
   */
  fireCrew(aircraftId: string, pose: ShotPose, mount: AimMount, aim: AimCommand, mounts: CrewMounts,
    crew: CrewReadout, tick: number, held: boolean, reach: GunnerReach = standardReach, weapon = crew.weapon) {
    const config = mounts[weapon];
    if (!config || this.finished || held !== (weapon === 'turret') || crew.ammo[weapon] === 0 || crew.readyAt[weapon] > tick ||
      weapon === 'glide' && this.hasGlide(aircraftId)) return;
    if (weapon === 'turret' || weapon === 'burst') {
      // The guns stay quiet while the airframe is in the way, like a fire interrupter.
      if (fireBlocked(mount, aim.yaw, aim.pitch)) return;
      const { heading } = this.aimRay(pose, mount, aim);
      const muzzle = mountPosition(pose, muzzlePoint(mount, aim.yaw, aim.pitch, crew.ammo[weapon] % 2 ? -1 : 1));
      this.fireGun(aircraftId, muzzle, heading, pose, config.damage, tick, weapon === 'burst' ? 'burst' : 'gun', 'observer', config.id);
    } else {
      const from = mountPosition(pose, glideFlight.launch);
      const id = this.event(tick, 'drop', aircraftId, from, undefined, 'observer');
      const stats = this.stats?.fire(aircraftId, 'observer', config.id, id, from, false);
      // Straight ahead, wherever the guns point.
      const [x, y, z] = rotateVector(pose.orientation, 0, 0, -1);
      const yaw = Math.atan2(x, -z);
      const pitch = clamp(Math.atan2(y, Math.hypot(x, z)), glideFlight.minPitch, 0);
      const position: Vec3 = [...from];
      const glide: Glide = {
        pose: { id, aircraftId, position, yaw, pitch, turnRate: 0, left: reach.glide },
        ray: { from: position, heading: [0, 0, 0] }, damage: config.damage, expires: tick + reach.glide / glideFlight.speed * SIM_HZ,
        steering: { yaw: 0, pitch: 0 }, steersUntil: 0, stats,
      };
      this.glideHeading(glide);
      this.glides.set(aircraftId, glide);
    }
    crew.ammo[weapon]--;
    crew.readyAt[weapon] = tick + config.cooldown;
  }

  /** Fires a round aimed along `aim` from the aircraft `pose`, whose velocity it carries. */
  private fireGun(aircraftId: string, from: Vec3, aim: Vec3, pose: ShotPose, damage: number, tick: number,
    effect: Projectile['effect'], station?: 'observer', weapon: WeaponId = 'fixed-gun', radius = 0) {
    const range = gunRange[station ?? 'pilot'];
    const direction: Vec3 = [0, 0, 0];
    const speed = shotFlight(aim[0], aim[1], aim[2], pose.velocity, direction);
    const end = alongShot(from, direction, range);
    const blocked = this.terrain.segmentBlocked(from, end, end);
    const distance = blocked ? Math.hypot(end[0]-from[0], end[1]-from[1], end[2]-from[2]) : range;
    const id = this.event(tick, effect, aircraftId, from, end, station, undefined, pose.tick ?? tick, speed);
    this.projectiles.push({ id, aircraftId, damage, effect, station, from, direction, speed, distance, traveled: 0, blocked, radius,
      stats: this.stats?.fire(aircraftId, station ?? 'pilot', weapon, id, from, true) });
  }

  private targetCollision(target: Target, from: Vec3, direction: Vec3, traveled: number, end: number) {
    return targetHitDistance(targetHitVolume(target.definition, this.airTargets), target.position, from, direction, traveled, end);
  }

  private projectileDamage(target: Target, shot: Projectile) {
    const { kind, health } = target.definition;
    const shielded = kind === 'bunker' || kind === 'armored';
    return shielded && armorUp(target.health, health) ? Math.max(1, Math.round(shot.damage * outerArmor)) : shot.damage;
  }

  /** Whether a burst at `point` reaches a target's hull. */
  private inBlast(target: Target, point: Vec3, radius: number) {
    return targetBlastDistance(targetHitVolume(target.definition, this.airTargets), target.position, point) <= radius;
  }

  /** An explosive round hurts what stands within its burst, besides the target it struck. */
  private burstRound(shot: Projectile, point: Vec3, struck: Target | undefined, tick: number) {
    for (const target of this.targets) {
      if (target === struck || !target.health || target.active === false || !this.inBlast(target, point, shot.radius)) continue;
      this.damage(target, this.projectileDamage(target, shot), shot.aircraftId, tick, shot.station, undefined, shot.id, shot.stats);
    }
  }

  private stepProjectiles(tick: number) {
    for (let i = 0; i < this.projectiles.length;) {
      const shot = this.projectiles[i];
      const end = Math.min(shot.distance, shot.traveled + shot.speed * STEP);
      let distance = Infinity;
      let hit: Target | undefined;
      for (const target of this.targets) {
        if (!target.health || target.active === false) continue;
        const near = this.targetCollision(target, shot.from, shot.direction, shot.traveled, Math.min(end, distance));
        if (near < distance && (!shot.blocked || near < shot.distance)) {
          hit = target;
          distance = near;
        }
      }
      if (hit) {
        const point = alongShot(shot.from, shot.direction, distance);
        this.damage(hit, this.projectileDamage(hit, shot), shot.aircraftId, tick, shot.station, point, shot.id, shot.stats, shot.radius);
        if (shot.radius) this.burstRound(shot, point, hit, tick);
      }
      if (!hit && shot.blocked && end >= shot.distance) {
        const point = alongShot(shot.from, shot.direction, end);
        this.event(tick, 'impact', shot.aircraftId, point, undefined, shot.station, shot.id, undefined, undefined, shot.radius);
        if (shot.radius) this.burstRound(shot, point, undefined, tick);
      }
      if (hit || end >= shot.distance) this.projectiles.splice(i, 1);
      else {
        shot.traveled = end;
        i++;
      }
    }
  }

  private aimPoint(target: Target): Vec3 {
    const [x, y, z] = target.position;
    return [x, target.definition.kind === 'air' ? y : y + 2, z];
  }

  private glideHeading({ pose: { yaw, pitch }, ray: { heading } }: Glide) {
    const horizontal = Math.cos(pitch);
    heading[0] = Math.sin(yaw) * horizontal;
    heading[1] = Math.sin(pitch);
    heading[2] = -Math.cos(yaw) * horizontal;
  }

  private impactGlide(glide: Glide, point: Vec3, tick: number) {
    const { aircraftId, id } = glide.pose;
    this.glides.delete(aircraftId);
    this.event(tick, 'impact', aircraftId, point, undefined, 'observer', id);
    for (const target of this.targets) {
      if (!target.health || target.active === false) continue;
      const [x, y, z] = target.position;
      const air = this.airTargets || target.definition.kind === 'air';
      if (Math.hypot(x - point[0], y + (air ? 0 : 2) - point[1], z - point[2]) <= glideFlight.radius) {
        this.damage(target, glide.damage, aircraftId, tick, 'observer', undefined, id, glide.stats);
      }
    }
    if (glide.stats) this.stats?.impact(glide.stats, point);
  }

  private stepGlides(tick: number) {
    for (const [aircraftId, glide] of this.glides) {
      if (tick > glide.expires) {
        this.glides.delete(aircraftId);
        continue;
      }
      const { pose, ray: { heading }, steering } = glide;
      const scale = tick <= glide.steersUntil ? glideFlight.turnRate / Math.max(1, Math.hypot(steering.yaw, steering.pitch)) : 0;
      const yawStep = steering.yaw * scale * STEP;
      const pitch = clamp(pose.pitch + steering.pitch * scale * STEP, glideFlight.minPitch, 0);
      pose.turnRate = Math.hypot(yawStep, pitch - pose.pitch) / STEP;
      pose.yaw = wrapAngle(pose.yaw + yawStep);
      pose.pitch = pitch;
      this.glideHeading(glide);
      const distance = glideFlight.speed * STEP;
      for (let axis = 0; axis < 3; axis++) this.end[axis] = pose.position[axis] + heading[axis]*distance;
      let hit = this.terrain.segmentBlocked(pose.position, this.end, this.end)
        ? Math.min(distance, Math.hypot(this.end[0]-pose.position[0], this.end[1]-pose.position[1], this.end[2]-pose.position[2]))
        : Infinity;
      for (const target of this.targets) {
        if (!target.health || target.active === false) continue;
        hit = Math.min(hit, this.targetCollision(target, pose.position, heading, 0, Math.min(distance, hit)));
      }
      if (hit <= distance) this.impactGlide(glide, alongShot(pose.position, heading, hit), tick);
      else if (tick === glide.expires) this.glides.delete(aircraftId);
      else {
        for (let axis = 0; axis < 3; axis++) pose.position[axis] += heading[axis] * distance;
        pose.left = Math.round((glide.expires - tick) * distance);
      }
    }
  }

  /**
   * Laser missiles turn toward their designator's dot, if it is still held, and fly on straight if not. Seekers
   * turn toward their target while it lives. Rockets fly straight.
   */
  private stepMissiles(tick: number) {
    for (const [id, missile] of this.missiles) {
      if (tick > missile.expires) {
        this.missiles.delete(id);
        continue;
      }
      const { position, heading, target } = missile;
      const { turnRate, speed } = missile.kind === 'rocket' ? unguided : missile.kind === 'seeker' ? seekerFlight : laserFlight;
      const turn = turnRate * STEP;
      const distance = speed * STEP;
      const goal = missile.kind === 'rocket' ? undefined : missile.kind === 'laser' ? this.designatorSpot(missile.aircraftId) :
        target?.health && target.active !== false ? this.aimPoint(target) : undefined;
      if (goal) steerToward(heading, goal[0] - position[0], goal[1] - position[1], goal[2] - position[2], turn);
      for (let axis = 0; axis < 3; axis++) this.end[axis] = position[axis] + heading[axis] * distance;
      let hit = this.terrain.segmentBlocked(position, this.end, this.end)
        ? Math.min(distance, Math.hypot(this.end[0] - position[0], this.end[1] - position[1], this.end[2] - position[2]))
        : Infinity;
      let struck: Target | undefined;
      for (const target of this.targets) {
        if (!target.health || target.active === false) continue;
        const near = this.targetCollision(target, position, heading, 0, Math.min(distance, hit));
        if (near < hit) {
          hit = near;
          struck = target;
        }
      }
      if (hit <= distance) this.impactMissile(missile, alongShot(position, heading, hit), struck, tick);
      else for (let axis = 0; axis < 3; axis++) position[axis] += heading[axis] * distance;
    }
  }

  /** The missile bursts: the target it struck and any other live target within the blast take its damage. */
  private impactMissile(missile: Missile, point: Vec3, struck: Target | undefined, tick: number) {
    const { aircraftId, id } = missile;
    this.missiles.delete(id);
    const rocket = missile.kind === 'rocket';
    const station = rocket ? undefined : 'observer';
    const radius = rocket ? rocketFlight.radius : missile.kind === 'seeker' ? seekerFlight.radius : laserFlight.radius;
    this.event(tick, 'impact', aircraftId, point, undefined, station, id, undefined, undefined, rocket ? radius : 0);
    for (const target of this.targets) {
      if (!target.health || target.active === false) continue;
      const [x, y, z] = target.position;
      const air = this.airTargets || target.definition.kind === 'air';
      if (target === struck || (rocket ? this.inBlast(target, point, radius) :
        Math.hypot(x - point[0], y + (air ? 0 : 2) - point[1], z - point[2]) <= radius)) {
        this.damage(target, missileDamage(missile, target), aircraftId, tick, station, undefined, id, missile.stats);
      }
    }
    if (missile.stats) this.stats?.impact(missile.stats, point);
  }

  /**
   * The live target a Seeker's ray is nearest, within its cone, its reach and a clear line. The one it is already on keeps
   * it until it leaves a wider cone. The gunner may point at a target or at the marker over it, which on the Islands stands
   * so high that from close by the two are farther apart than the cone. Says in `far` when only the distance is wrong.
   */
  private lockTarget(seeker: Seeker) {
    const { from, heading, target: held } = seeker;
    const { markerHeight } = this.definition;
    let best: Target | undefined;
    let bestAlignment = acquireLock;
    seeker.far = false;
    for (const target of this.targets) {
      if (!target.health || target.active === false || target === seeker.dropped) continue;
      const [x, y, z] = target.position;
      const air = this.airTargets || target.definition.kind === 'air';
      const { end } = this;
      end[0] = x;
      end[1] = y + (air ? 0 : 2);
      end[2] = z;
      const distance = Math.hypot(x - from[0], end[1] - from[1], z - from[2]);
      if (distance < 10 || distance > seekerFlight.sees) continue;
      const alignment = Math.max(this.alignment(from, heading, end[1], x, z),
        this.alignment(from, heading, y + (air ? airMarkerHeight : markerHeight!), x, z));
      if (alignment < (target === held ? releaseLock : acquireLock) || this.terrain.segmentBlocked(from, end)) continue;
      if (distance > seekerFlight.lock) {
        seeker.far = true;
        continue;
      }
      if (target === held) {
        best = target;
        break;
      }
      if (!best || alignment > bestAlignment) {
        best = target;
        bestAlignment = alignment;
      }
    }
    if (best) seeker.far = false;
    return best;
  }

  /** The cosine of the angle between `heading` and the way from `from` to a point at `x`, `height` and `z`. */
  private alignment(from: Vec3, heading: Vec3, height: number, x: number, z: number) {
    const dx = x - from[0], dy = height - from[1], dz = z - from[2];
    return (dx * heading[0] + dy * heading[1] + dz * heading[2]) / Math.hypot(dx, dy, dz);
  }

  private event(tick: number, kind: StrikeEvent['kind'], aircraftId: string, position: Vec3, end?: Vec3, station?: 'observer', shot?: number,
    fired?: number, speed?: number, blast = 0) {
    const id = ++this.nextId;
    this.events.push({ id, tick, kind, aircraftId, position, ...(station ? { station } : {}), ...(end ? { end } : {}), ...(shot ? { shot } : {}),
      ...(fired !== undefined ? { fired, speed } : {}), ...(blast ? { blast } : {}) });
    return id;
  }

  private damage(target: Target, amount: number, aircraftId: string, tick: number, station?: 'observer',
    point = this.aimPoint(target), shot?: number, stats?: RunShot, blast = 0) {
    if (!target.health || target.active === false || this.finished) return;
    // A hardened bunker loses at most half its health to one hit, so any bomb or missile needs a second (ADR 64).
    if (target.definition.model === 'hardened-bunker') amount = Math.min(amount, target.definition.health / 2);
    target.health = Math.max(0, target.health - amount);
    if (stats) this.stats?.hit(stats, point);
    if (target.health) {
      this.event(tick, 'hit', aircraftId, point, undefined, station, shot, undefined, undefined, blast);
      return;
    }
    if (stats && this.stats) {
      const definition = target.definition;
      const group = (definition as Partial<Unit>).group;
      this.stats.kill(stats, definition.id, definition.kind ?? 'target', group,
        group ? this.definition.theater?.groups[group]?.site : undefined, point);
    }
    this.score += target.definition.points;
    this.event(tick, 'destroyed', aircraftId, point, undefined, station, shot);
    const complete = this.complete;
    this.objective.destroyed(this.host, target, tick);
    this.rewards?.kill(target.definition.id);
    if (!complete && this.complete) this.rewards?.complete();
  }

  /** Advances one tick. `lead` is the first aircraft, which defense missions protect. */
  step(tick: number, pilotPresent = true, lead?: FlightPose, leadId = '', wingman?: FlightPose,
    aircraft?: readonly AATarget[]) {
    this.tick = tick;
    this.lead = lead ? { id: leadId, pose: lead } : undefined;
    const complete = this.complete;
    if (this.antiAir && aircraft) this.antiAir.aircraft = aircraft;
    this.objective.step(this.host, { tick, lead, wingman, aircraft, pilotPresent, finished: this.finished });
    if (this.antiAir) {
      if (this.finished) this.antiAir.shells.length = 0;
      else this.antiAir.step(tick);
    }
    if (!complete && this.complete) this.rewards?.complete();
    if (!this.finished) this.stepProjectiles(tick);
    if (!this.finished) this.stepGlides(tick);
    if (!this.finished) this.stepMissiles(tick);
    for (let i = 0; i < this.drops.length;) {
      const drop = this.drops[i];
      const victim = drop.style === 'enemy' ? this.antiAir?.aircraft.find(craft => craft.spawn.id === drop.aircraftId) : undefined;
      if (drop.style === 'enemy') {
        const position = victim?.state.position ?? (!this.antiAir ? lead?.position : undefined);
        if (position) drop.to = [...position];
      }
      if (drop.impact > tick) { i++; continue; }
      this.drops.splice(i, 1);
      if (drop.style === 'enemy') {
        if (this.antiAir) {
          if (!victim?.health || this.finished || this.terrain.segmentBlocked(drop.from, drop.to)) continue;
          const before = victim.health;
          victim.health = Math.max(0, victim.health - drop.damage);
          this.stats?.damage(drop.aircraftId, before - victim.health, 'enemy-fire', drop.to);
          this.event(tick, 'aircraft-hit', drop.aircraftId, drop.to, drop.from);
        } else {
          this.objective.enemyHit?.(this.host, drop.damage);
          this.event(tick, 'hull', drop.aircraftId, drop.to);
        }
        continue;
      }
      if (drop.style === 'payload') {
        const delivered = !this.finished;
        this.objective.payloadDelivered?.(this.host);
        if (drop.stats && delivered) this.stats?.hit(drop.stats, drop.to);
        if (drop.stats) this.stats?.impact(drop.stats, drop.to);
        this.event(tick, 'impact', drop.aircraftId, drop.to);
        continue;
      }
      this.event(tick, 'impact', drop.aircraftId, drop.to, undefined, undefined, undefined, undefined, undefined,
        drop.radius === bombRadius ? 0 : drop.radius);
      for (const target of this.targets) {
        if (target.definition.kind === 'air') continue;
        const [x, , z] = target.position;
        if (Math.hypot(x - drop.to[0], z - drop.to[2]) <= drop.radius) {
          this.damage(target, drop.damage, drop.aircraftId, tick, undefined, undefined, undefined, drop.stats);
        }
      }
      if (drop.stats) this.stats?.impact(drop.stats, drop.to);
    }
    if (this.finished) {
      this.glides.clear();
      this.missiles.clear();
      this.designators.clear();
      this.seekers.clear();
    }
    while (this.events.length > 0 && this.events[0].tick < tick - 30) this.events.shift();
  }

  snapshot(owner: string | null, cursor?: HealthCursor): StrikeSnapshot {
    const moving = this.definition.objective === 'defense';
    const objective = this.objective.snapshot(cursor, this.run);
    // A mission with checkpoints is never over: the crew goes back (ADR 96).
    if (objective.theater) objective.theater.failed = this.failed && !this.definition.checkpoints;
    const flak = this.antiAir?.shells;
    return {
      activity: this.activity, run: this.run, score: this.score, complete: this.complete, owner,
      targets: this.definition.theater ? [] : this.targets.map(({ definition, health, position, active }) =>
        ({ id: definition.id, health, ...(moving ? { position: [...position] as Vec3 } : {}),
          ...(active !== undefined ? { active } : {}) })),
      ...objective,
      ...(this.antiAir ? { aircraftLosses: this.aircraftLosses } : {}),
      ...(flak?.length ? { flak: flak.map(({ from, to, start, impact }) => ({ from, to, start, impact })) } : {}),
      drops: this.drops.map(({ aircraftId, damage, radius, stats, ...drop }) => drop), events: this.events.slice(),
      ...(this.glides.size ? { glides: [...this.glides.values()].map(({ pose }) =>
        ({ ...pose, position: [...pose.position] as Vec3 })) } : {}),
      ...(this.missiles.size ? { missiles: [...this.missiles.values()].map(({ id, kind, aircraftId, position, heading }) =>
        ({ id, kind, aircraftId, position: [...position] as Vec3, heading: [...heading] as Vec3 })) } : {}),
    };
  }
}

/** A rocket's flight, in the terms of the guided missiles. */
const unguided = { turnRate: 0, speed: rocketFlight.speed };

/**
 * A Seeker is soft against armor and bunkers, so they stay the laser missile's and glide bomb's job (ADR 63). A
 * bunker's armor halves rockets as it does gun rounds, so it takes two pairs (ADR 64).
 */
function missileDamage(missile: Missile, target: Target) {
  const { kind, health } = target.definition;
  if (missile.kind === 'rocket') {
    return kind === 'bunker' && armorUp(target.health, health) ? Math.round(missile.damage * outerArmor) : missile.damage;
  }
  return missile.kind === 'seeker' && (kind === 'armored' || kind === 'bunker')
    ? Math.max(1, Math.round(missile.damage * seekerFlight.soft)) : missile.damage;
}

/**
 * Turns the unit vector `heading` toward the direction `(x, y, z)` by at most `limit` radians, along the great
 * circle between them.
 */
export function steerToward(heading: Vec3, x: number, y: number, z: number, limit: number) {
  const length = Math.hypot(x, y, z);
  if (length < 1e-6) return;
  x /= length; y /= length; z /= length;
  const cos = clamp(heading[0] * x + heading[1] * y + heading[2] * z, -1, 1);
  const angle = Math.acos(cos);
  if (angle <= limit) {
    heading[0] = x; heading[1] = y; heading[2] = z;
    return;
  }
  const sin = Math.sin(angle);
  // Directly away: no unique plane to turn in, so hold course this tick.
  if (sin < 1e-6) return;
  const a = Math.sin(angle - limit) / sin, b = Math.sin(limit) / sin;
  heading[0] = heading[0] * a + x * b;
  heading[1] = heading[1] * a + y * b;
  heading[2] = heading[2] * a + z * b;
  const norm = Math.hypot(heading[0], heading[1], heading[2]);
  heading[0] /= norm; heading[1] /= norm; heading[2] /= norm;
}
