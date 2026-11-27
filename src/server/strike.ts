import type { AircraftDefinition } from '../shared/aircraft.ts';
import type { FlightPose } from '../shared/flight-state.ts';
import { dot, orientationFromEuler, rotateVector, type Vec3 } from '../shared/flight-math.ts';
import { STEP } from '../shared/flight.ts';
import { bombPoint, bombRadius, escortMarkerHeight, strikeTargets, targetHealth, targetMarkerHeight, tracerSpeed } from '../shared/strike.ts';
import type { StrikeActivity, StrikeEvent, StrikeSnapshot, Weapon, WeaponReadout } from '../shared/strike.ts';

import type { AimCommand } from '../shared/protocol.ts';
import { rotorMarkerHeight, rotorTargets } from '../shared/rotor-strike.ts';
import { defenseDrones, defenseObjective, type DefenseIntensity } from '../shared/defense.ts';
import { DefenseSortie, type DefenseDroneState } from './defense.ts';
import type { CrewMounts, CrewReadout } from '../shared/crew.ts';
import { convoyEnd, convoyStart, escortDuration, escortEnemies, type ConvoySnapshot } from '../shared/escort.ts';

type AimMount = NonNullable<AircraftDefinition['aimMount']>;
type Mounts = NonNullable<AircraftDefinition['weaponMounts']>;
type Drop = StrikeSnapshot['drops'][number] & { aircraftId: string; damage: number; target?: string };
type Target = DefenseDroneState & {
  definition: typeof strikeTargets[number];
  destination?: Vec3;
  renewAt: number;
};
type Projectile = {
  id: number; from: Vec3; direction: Vec3; distance: number; traveled: number;
  aircraftId: string; damage: number; station?: 'observer';
};
const hullLow: Vec3 = [-3.84, 0, -2.95];
const hullHigh: Vec3 = [3.84, 3.65, 2.95];
const turretLow: Vec3 = [-1.85, 3.3, -1.65];
const turretHigh: Vec3 = [1.85, 5, 1.65];
const droneLow: Vec3 = [-6.65, -0.97, -3.5];
const droneHigh: Vec3 = [6.65, 1.16, 3.5];

function collisionDistance(from: Vec3, direction: Vec3, center: Vec3, low: Vec3, high: Vec3, start: number, end: number) {
  for (let axis = 0; axis < 3; axis++) {
    const origin = from[axis] - center[axis];
    const component = direction[axis];
    if (Math.abs(component) < 1e-8) {
      if (origin < low[axis] || origin > high[axis]) return Infinity;
      continue;
    }
    const a = (low[axis] - origin) / component;
    const b = (high[axis] - origin) / component;
    start = Math.max(start, Math.min(a, b));
    end = Math.min(end, Math.max(a, b));
    if (start > end) return Infinity;
  }
  return start;
}

const alongShot = (from: Vec3, direction: Vec3, distance: number): Vec3 =>
  [from[0] + direction[0] * distance, from[1] + direction[1] * distance, from[2] + direction[2] * distance];
const freshConvoy = (): ConvoySnapshot => ({ position: [...convoyStart], progress: 0, health: 100, failed: false });

export function loadWeapons(mounts: Mounts, activity: StrikeActivity): WeaponReadout {
  return {
    gun: activity === 'range' ? null : (activity === 'defense' || activity === 'endless') ? 0 : mounts.gun.ammo,
    bomb: activity === 'range' ? null : (activity === 'crew' || activity === 'endless' || activity === 'rotor-strike') ? 0 : activity === 'defense' ? 1 : mounts.bomb.ammo,
    gunReadyAt: 0, bombReadyAt: 0,
  };
}

export function loadCrew(mounts: CrewMounts): CrewReadout {
  return {
    designation: null, weapon: 'turret',
    ammo: { turret: mounts.turret.ammo, pulse: mounts.pulse?.ammo ?? 0, glide: mounts.glide?.ammo ?? 0, burst: mounts.burst?.ammo ?? 0 },
    readyAt: { turret: 0, pulse: 0, glide: 0, burst: 0 },
  };
}

function mountPosition(pose: FlightPose, position: Vec3): Vec3 {
  const offset = rotateVector(pose.orientation, ...position);
  return [pose.position[0] + offset[0], pose.position[1] + offset[1], pose.position[2] + offset[2]];
}

export class StrikeRange {
  private readonly targets: Target[];
  private readonly drops: Drop[] = [];
  private readonly projectiles: Projectile[] = [];
  private readonly events: StrikeEvent[] = [];
  private nextId = 0;
  private score = 0;
  private complete = false;
  aborted = false;
  private readonly creditTarget?: (id: string, completed: boolean) => void;
  private convoy?: ConvoySnapshot;
  private escortTicks = 0;
  private defense?: DefenseSortie;
  readonly activity: StrikeActivity;
  run = 0;

  constructor(activity: StrikeActivity, intensity: DefenseIntensity = 'standard',
    creditTarget?: (id: string, completed: boolean) => void, introductory = false) {
    this.activity = activity;
    this.creditTarget = creditTarget;
    const airDefense = activity === 'defense' || activity === 'endless';
    const makeTarget = (definition: Target['definition'], destination?: Vec3): Target =>
      ({ definition, position: [...definition.position], destination, health: targetHealth(activity, definition),
        renewAt: 0, nextShot: 0, ...(airDefense ? { active: false } : {}) });
    this.targets = activity === 'escort' ? escortEnemies.map((definition) => makeTarget(definition, definition.destination)) :
      (airDefense ? defenseDrones : activity === 'rotor-strike' ? rotorTargets : introductory ? strikeTargets.slice(0, 2) : strikeTargets)
        .map((definition) => makeTarget(definition));
    if (activity === 'escort') this.convoy = freshConvoy();
    if (airDefense) this.defense = new DefenseSortie(intensity, activity === 'endless');
  }

  restart() {
    this.run++;
    this.score = 0;
    this.complete = false;
    this.aborted = false;
    if (this.convoy) {
      this.convoy = freshConvoy();
      this.escortTicks = 0;
    }
    if (this.defense) this.defense = new DefenseSortie(this.defense.state.intensity, this.defense.endless);
    this.drops.length = this.events.length = 0;
    this.projectiles.length = 0;
    for (const target of this.targets) {
      target.health = targetHealth(this.activity, target.definition);
      target.renewAt = target.nextShot = 0;
      if (this.defense) {
        target.active = false;
        target.wave = undefined;
      }
      target.position = [...target.definition.position];
    }
  }

  private get finished() { return this.aborted || this.complete || this.convoy?.failed || this.defense?.failed; }

  get ended() { return this.aborted || this.complete; }

  abort() {
    if (this.ended) return;
    this.aborted = true;
    this.drops.length = 0;
    this.projectiles.length = 0;
  }

  get defenseWave() { return this.defense?.state.wave ?? 0; }
  get defenseFailed() { return this.defense?.failed === true; }
  failDefense() {
    if (!this.defense || this.complete) return;
    this.defense.fail();
    this.drops.length = 0;
  }

  fire(kind: Weapon, aircraftId: string, pose: FlightPose, mounts: Mounts, weapons: WeaponReadout,
    tick: number) {
    const ready = kind === 'gun' ? 'gunReadyAt' : 'bombReadyAt';
    if (this.finished || weapons[kind] === 0 || weapons[ready] > tick) return;
    if (this.defense && (kind !== 'bomb' || !this.defense.release(pose.position))) return;
    const mount = mounts[kind];
    if (weapons[kind] !== null) weapons[kind]--;
    weapons[ready] = tick + mount.cooldown;

    const from = mountPosition(pose, mount.position);
    const heading = rotateVector(pose.orientation, 0, 0, -1);
    if (kind === 'gun') {
      this.fireGun(aircraftId, from, heading, mount.damage, tick);
    } else {
      const id = this.event(tick, 'drop', aircraftId, from);
      this.drops.push({
        id, from, to: this.defense ? defenseObjective : bombPoint(from, heading), start: tick,
        impact: tick + 35, aircraftId, damage: mount.damage, ...(this.defense ? { style: 'payload' as const } : {}),
      });
    }
  }

  private aimRay(pose: FlightPose, mount: AimMount, aim: AimCommand) {
    const local = rotateVector(orientationFromEuler(aim.pitch, (mount.heading ?? 0) - aim.yaw, 0), 0, 0, -1);
    return { from: mountPosition(pose, mount.position), heading: rotateVector(pose.orientation, ...local) };
  }

  mark(pose: FlightPose, mount: AimMount, aim: AimCommand, crew: CrewReadout) {
    const { from, heading } = this.aimRay(pose, mount, aim);
    crew.designation = this.markTarget(from, heading)?.definition.id ?? null;
  }

  cycle(crew: CrewReadout, { order }: CrewMounts) {
    crew.weapon = order[(order.indexOf(crew.weapon) + 1) % order.length];
  }

  clearDestroyedMark(crew: CrewReadout) {
    if (crew.designation && !this.targets.some(({ definition, health }) => definition.id === crew.designation && health)) {
      crew.designation = null;
    }
  }

  cancelCrewShots(aircraftId: string) {
    for (let i = this.drops.length - 1; i >= 0; i--) {
      if (this.drops[i].aircraftId === aircraftId && this.drops[i].target) this.drops.splice(i, 1);
    }
  }

  fireCrew(aircraftId: string, pose: FlightPose, mount: AimMount, aim: AimCommand, mounts: CrewMounts,
    crew: CrewReadout, tick: number, held: boolean) {
    const weapon = crew.weapon;
    if (this.finished || held !== (weapon === 'turret') || crew.ammo[weapon] === 0 || crew.readyAt[weapon] > tick) return;
    const config = mounts[weapon];
    if (!config) return;
    if (weapon === 'turret' || weapon === 'burst') {
      const { from, heading } = this.aimRay(pose, mount, aim);
      const muzzle = alongShot(from, heading, mount.muzzle ?? 0.67);
      const side = crew.ammo[weapon] % 2 ? -1 : 1;
      const width = (mount.muzzleOffset ?? 0.085) * side;
      const local = rotateVector(orientationFromEuler(aim.pitch, (mount.heading ?? 0) - aim.yaw, 0), width, 0, 0);
      const barrel = rotateVector(pose.orientation, ...local);
      for (let axis = 0; axis < 3; axis++) muzzle[axis] += barrel[axis];
      this.fireGun(aircraftId, muzzle, heading, config.damage, tick, weapon === 'burst' ? 'burst' : 'gun', 'observer');
    } else {
      const target = this.targets.find(({ definition, health }) => definition.id === crew.designation && health > 0);
      if (!target) return;
      const from = mountPosition(pose, mount.position);
      const id = this.event(tick, 'drop', aircraftId, from, undefined, 'observer');
      this.drops.push({ id, from, to: this.aimPoint(target), start: tick, impact: tick + mounts[weapon]!.travelTicks,
        aircraftId, damage: config.damage, target: target.definition.id, style: weapon });
    }
    crew.ammo[weapon]--;
    crew.readyAt[weapon] = tick + config.cooldown;
  }

  private fireGun(aircraftId: string, from: Vec3, heading: Vec3, damage: number, tick: number,
    effect: 'gun' | 'burst' = 'gun', station?: 'observer') {
    const range = station ? 480 : 360;
    const distance = heading[1] < 0 ? Math.max(0, Math.min(range, -from[1] / heading[1])) : range;
    if (!distance) return;
    const id = this.event(tick, effect, aircraftId, from, alongShot(from, heading, distance), station);
    this.projectiles.push({ id, aircraftId, damage, station, from, direction: heading, distance, traveled: 0 });
  }

  private stepProjectiles(tick: number) {
    for (let i = 0; i < this.projectiles.length;) {
      const shot = this.projectiles[i];
      const end = Math.min(shot.distance, shot.traveled + tracerSpeed * STEP);
      let distance = Infinity;
      let hit: Target | undefined;
      for (const target of this.targets) {
        if (!target.health || target.active === false) continue;
        const { from, direction, traveled } = shot;
        const bound = Math.min(end, distance);
        const near = this.defense ? collisionDistance(from, direction, target.position, droneLow, droneHigh, traveled, bound) :
          Math.min(collisionDistance(from, direction, target.position, hullLow, hullHigh, traveled, bound),
            collisionDistance(from, direction, target.position, turretLow, turretHigh, traveled, bound));
        if (near < distance) {
          hit = target;
          distance = near;
        }
      }
      if (hit) {
        this.damage(hit, shot.damage, shot.aircraftId, tick, shot.station, alongShot(shot.from, shot.direction, distance), shot.id);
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
    return [x, y + 2, z];
  }

  private markTarget(from: Vec3, direction: Vec3) {
    let best: Target | undefined;
    let bestError = Infinity;
    for (const target of this.targets) {
      if (!target.health || target.active === false) continue;
      const point = this.aimPoint(target);
      if (!this.defense) {
        point[1] = this.convoy ? escortMarkerHeight : this.activity === 'rotor-strike' ? rotorMarkerHeight : targetMarkerHeight;
      }
      const delta: Vec3 = [point[0] - from[0], point[1] - from[1], point[2] - from[2]];
      const along = dot(delta, direction);
      if (along < 10 || along > 480) continue;
      const offset = Math.sqrt(Math.max(0, dot(delta, delta) - along * along));
      const tolerance = 9 + along * (this.defense ? 0.10 : 0.065);
      const error = offset + along * 0.035;
      if (offset <= tolerance && error < bestError) {
        best = target;
        bestError = error;
      }
    }
    return best;
  }

  private event(tick: number, kind: StrikeEvent['kind'], aircraftId: string, position: Vec3, end?: Vec3, station?: 'observer', shot?: number) {
    const id = ++this.nextId;
    this.events.push({ id, tick, kind, aircraftId, position, ...(station ? { station } : {}), ...(end ? { end } : {}), ...(shot ? { shot } : {}) });
    return id;
  }

  private damage(target: Target, amount: number, aircraftId: string, tick: number, station?: 'observer',
    point = this.aimPoint(target), shot?: number) {
    if (!target.health || this.finished) return;
    target.health = Math.max(0, target.health - amount);
    if (target.health) {
      this.event(tick, 'hit', aircraftId, point, undefined, station, shot);
      return;
    }
    this.score += target.definition.points;
    this.event(tick, 'destroyed', aircraftId, point, undefined, station, shot);
    if (this.activity === 'range') target.renewAt = tick + 90;
    else if (!this.convoy && !this.defense) this.complete = this.targets.every((entry) => !entry.health);
    this.creditTarget?.(target.definition.id, this.complete);
  }

  private stepConvoy(convoy: ConvoySnapshot) {
    this.escortTicks++;
    const progress = convoy.progress = Math.min(1, this.escortTicks / escortDuration);
    convoy.position[0] = convoyStart[0] + (convoyEnd[0] - convoyStart[0]) * progress;
    convoy.position[2] = convoyStart[2] + (convoyEnd[2] - convoyStart[2]) * progress;
    let threats = 0;
    for (const [index, target] of this.targets.entries()) {
      if (!target.health || !target.destination) continue;
      const [x, , z] = target.definition.position;
      target.position[0] = x + (target.destination[0] - x) * progress + 8 * Math.sin(progress * (index + 2) * Math.PI);
      target.position[2] = z + (target.destination[2] - z) * progress;
      if (Math.hypot(target.position[0] - convoy.position[0], target.position[2] - convoy.position[2]) < 125) threats++;
    }
    if (this.escortTicks % 15 === 0) convoy.health = Math.max(0, convoy.health - threats * 2);
    convoy.failed = convoy.health === 0;
    if (progress === 1 && !convoy.failed) {
      this.complete = true;
      this.score += 150;
    }
  }

  step(tick: number, pilotPresent = true, bomber?: FlightPose, aircraftId = 'lantern') {
    const defense = this.defense;
    if (defense && bomber && pilotPresent && !this.finished) {
      defense.step(bomber, this.targets, (position, damage) => {
        const from: Vec3 = [...position];
        const id = this.event(tick, 'incoming', aircraftId, from);
        this.drops.push({ id, from, to: [...bomber.position], start: tick, impact: tick + 20, aircraftId, damage, style: 'enemy' });
      });
      if (defense.state.stage === 'secured') {
        this.complete = true;
        this.score += 200;
        this.drops.length = 0;
      }
    }
    if (defense && !pilotPresent) {
      for (const shot of this.drops) {
        shot.start++;
        shot.impact++;
      }
    }
    if (this.convoy && pilotPresent && !this.finished) this.stepConvoy(this.convoy);
    if (!this.finished) this.stepProjectiles(tick);
    for (const target of this.targets) {
      if (target.renewAt && target.renewAt <= tick) {
        target.health = targetHealth(this.activity, target.definition);
        target.renewAt = 0;
      }
    }
    // The two guided styles have different flight times, so later launches can arrive first.
    for (let i = 0; i < this.drops.length;) {
      const drop = this.drops[i];
      if (drop.style === 'enemy' && bomber) drop.to = [...bomber.position];
      if (drop.impact > tick) { i++; continue; }
      this.drops.splice(i, 1);
      if (drop.style === 'enemy' && defense) {
        defense.damage(drop.damage);
        this.event(tick, 'hull', drop.aircraftId, drop.to);
        if (defense.failed) this.drops.length = 0;
        continue;
      }
      if (drop.style === 'payload' && defense) {
        defense.delivered();
        this.score += 150;
        this.event(tick, 'impact', drop.aircraftId, drop.to);
        continue;
      }
      const station = drop.target ? 'observer' : undefined;
      this.event(tick, 'impact', drop.aircraftId, drop.to, undefined, station);
      if (drop.target) {
        const target = this.targets.find(({ definition }) => definition.id === drop.target);
        if (target) this.damage(target, drop.damage, drop.aircraftId, tick, station);
        continue;
      }
      for (const target of this.targets) {
        const [x, , z] = target.position;
        if (Math.hypot(x - drop.to[0], z - drop.to[2]) <= bombRadius) {
          this.damage(target, drop.damage, drop.aircraftId, tick);
        }
      }
    }
    while (this.events.length > 0 && this.events[0].tick < tick - 30) this.events.shift();
  }

  snapshot(owner: string | null): StrikeSnapshot {
    return {
      activity: this.activity, run: this.run, score: this.score, complete: this.complete, owner,
      targets: this.targets.map(({ definition, health, position, active }) =>
        ({ id: definition.id, health, ...(this.convoy || this.defense ? { position: [...position] as Vec3 } : {}),
          ...(active !== undefined ? { active } : {}) })),
      ...(this.defense ? { defense: { ...this.defense.state } } : {}),
      ...(this.convoy ? { convoy: { ...this.convoy, position: [...this.convoy.position] } } : {}),
      drops: this.drops.map(({ aircraftId, damage, target, ...drop }) => drop), events: this.events.slice(),
    };
  }
}
