import { fireDefenseDrone } from './defense.ts';
import type { Vec3 } from '../../shared/flight-math.ts';
import { isGrounded, type FlightPose } from '../../shared/flight-state.ts';
import type { Asset, TheaterData, TheaterSnapshot, Waypoint } from '../../shared/missions/theater/types.ts';
import { onGround, path, unitMotion, type Motion } from '../mission-runtime/behaviors.ts';
import type { MissionApi, MissionScript, ScriptTerrain } from '../mission-runtime/script.ts';
import type { CrewAircraft, Objective, ObjectiveHost, ObjectiveStep, Target } from './objective.ts';

/** Kept per connection. A new run or a new connection starts at catalog health. */
export interface HealthCursor { run?: number; health: number[] }

/** Shots and sight lines run between points this far above the ground under a unit or asset. */
const sightHeight = 2.5;
/** Faster than this, a grounded aircraft is still rolling and has not landed. */
const landedSpeed = 3;
/** Ticks a mobile AA vehicle needs to set up after it stops, before it can fire. */
const setUpTicks = 45;

interface AssetState {
  readonly definition: Asset;
  readonly position: Vec3;
  readonly motion?: Motion;
  health: number;
  /** The lowest its health has been, which a repair does not raise. */
  lowest: number;
  progress: number;
  /** Script tick at which the asset started moving. */
  moving: number | null;
}

export class ScriptedObjective implements Objective, MissionApi {
  readonly wave = 0;
  failed = false;
  tick = 0;
  aircraft: readonly CrewAircraft[] = [];
  readonly terrain: ScriptTerrain;
  private roomTick = 0;
  private stageId = '';
  private readonly achieved = new Set<string>();
  private readonly found = new Set<number>();
  private readonly groups = new Map<string, { members: number[]; spawned: number | null }>();
  private readonly assets = new Map<string, AssetState>();
  private readonly data: TheaterData;
  private readonly host: ObjectiveHost;
  private readonly script: MissionScript;
  private readonly motions;
  private readonly progressByUnit: number[];
  private readonly from: Vec3 = [0, 0, 0];
  private readonly to: Vec3 = [0, 0, 0];
  private timeline: Generator<void, void>;
  /** What the script remembers, saved with a checkpoint. */
  private memory?: object;
  /** The last checkpoint the script saved, for the crew's banner. */
  private reached?: TheaterSnapshot['checkpoint'];
  private lead?: FlightPose;
  private wingman?: FlightPose;

  constructor(data: TheaterData, script: MissionScript, host: ObjectiveHost, terrain: ScriptTerrain) {
    this.data = data;
    this.script = script;
    this.host = host;
    this.terrain = terrain;
    const heightAt = (x: number, z: number) => terrain.heightAt(x, z);
    for (const id of Object.keys(data.groups)) this.groups.set(id, { members: [], spawned: null });
    this.motions = data.units.map((unit, index) => {
      this.groups.get(unit.group)!.members.push(index);
      if (unit.attack && !data.assets?.[unit.attack.asset]) throw new Error('Unknown asset ' + unit.attack.asset);
      return unitMotion(unit.behavior, unit, data, heightAt);
    });
    for (const [id, definition] of Object.entries(data.assets ?? {})) {
      const route = definition.route;
      const motion = route && onGround(path(data.routes[route.route], route.speed, 0, false), heightAt);
      this.assets.set(id, { definition, position: [0, 0, 0], motion, health: 0, lowest: 0, progress: 0, moving: null });
    }
    this.progressByUnit = data.units.map(() => 0);
    this.resetAssets();
    this.timeline = script(this);
  }

  restart() {
    this.failed = false;
    this.tick = 0;
    this.stageId = '';
    this.memory = this.reached = undefined;
    this.achieved.clear();
    this.found.clear();
    this.lead = this.wingman = undefined;
    this.aircraft = [];
    for (const group of this.groups.values()) group.spawned = null;
    this.progressByUnit.fill(0);
    this.resetAssets();
    this.timeline = this.script(this);
  }

  /** A script is a running generator and cannot be copied, so going back starts it again with what it had remembered. */
  save() {
    const { tick, stageId, reached } = this;
    const memory = structuredClone(this.memory);
    const achieved = [...this.achieved], found = [...this.found], progress = [...this.progressByUnit];
    const groups = [...this.groups.values()].map(({ spawned }) => spawned);
    const assets = [...this.assets.values()].map(({ health, lowest, moving, progress, position: [x, y, z] }) =>
      ({ health, lowest, moving, progress, x, y, z }));
    return () => {
      this.failed = false;
      this.tick = tick;
      this.stageId = stageId;
      this.reached = reached;
      this.memory = structuredClone(memory);
      this.achieved.clear();
      for (const id of achieved) this.achieved.add(id);
      this.found.clear();
      for (const unit of found) this.found.add(unit);
      progress.forEach((value, i) => { this.progressByUnit[i] = value; });
      let i = 0;
      for (const group of this.groups.values()) group.spawned = groups[i++];
      i = 0;
      for (const asset of this.assets.values()) {
        const { health, lowest, moving, progress, x, y, z } = assets[i++];
        asset.health = health;
        asset.lowest = lowest;
        asset.moving = moving;
        asset.progress = progress;
        asset.position[0] = x; asset.position[1] = y; asset.position[2] = z;
      }
      this.timeline = this.script(this);
    };
  }

  private resetAssets() {
    for (const asset of this.assets.values()) {
      asset.health = asset.lowest = asset.definition.health;
      asset.moving = null;
      asset.progress = 0;
      if (asset.motion) asset.motion(0, asset.position);
      else {
        const [x, y, z] = asset.definition.position;
        asset.position[0] = x; asset.position[2] = z;
        asset.position[1] = Math.max(y, this.terrain.heightAt(x, z));
      }
    }
  }

  prepare(target: Target) { target.active = false; }

  spawn(id: string) {
    const group = this.groups.get(id)!;
    if (group.spawned !== null) return;
    group.spawned = this.tick;
    for (const i of group.members) {
      const target = this.host.targets[i];
      target.active = true;
      target.health = target.definition.health;
      target.nextShot = 0;
      this.progressByUnit[i] = this.motions[i](0, target.position);
    }
  }

  despawn(id: string) {
    const group = this.groups.get(id)!;
    group.spawned = null;
    for (const i of group.members) this.host.targets[i].active = false;
  }

  inZone(id: string) {
    const { center, radius } = this.data.zones[id];
    return insideZone(this.lead, center, radius) || insideZone(this.wingman, center, radius);
  }

  landedIn(id: string) {
    const { center, radius } = this.data.zones[id];
    for (const { state, health } of this.aircraft) {
      const [x, , z] = state.position;
      if (health > 0 && isGrounded(state) && Math.hypot(state.velocity[0], state.velocity[1], state.velocity[2]) < landedSpeed &&
        Math.hypot(x - center[0], z - center[2]) <= radius) return true;
    }
    return false;
  }

  destroyed() {}
  groupDestroyed(id: string) {
    const group = this.groups.get(id)!;
    return group.spawned !== null && group.members.every(i => this.host.targets[i].health === 0);
  }

  progress(id: string) {
    let lead = 0;
    const group = this.groups.get(id)!;
    if (group.spawned !== null) for (const i of group.members) {
      if (this.host.targets[i].health > 0) lead = Math.max(lead, this.progressByUnit[i]);
    }
    return lead;
  }

  members(id: string): readonly number[] { return this.groups.get(id)!.members; }

  unitAlive(index: number) {
    const target = this.host.targets[index];
    return target.active === true && target.health > 0;
  }

  unitPosition(index: number): Readonly<Vec3> { return this.host.targets[index].position; }

  inSight(index: number, range: number) {
    if (!this.unitAlive(index)) return false;
    const [x, y, z] = this.host.targets[index].position;
    const eye = this.to;
    eye[0] = x; eye[1] = y + sightHeight; eye[2] = z;
    for (const { state, health } of this.aircraft) {
      const position = state.position;
      if (health > 0 && Math.hypot(position[0] - x, position[1] - eye[1], position[2] - z) <= range &&
        !this.terrain.segmentBlocked(position, eye)) return true;
    }
    return false;
  }

  private asset(id: string) {
    const asset = this.assets.get(id);
    if (!asset) throw new Error('Unknown asset ' + id);
    return asset;
  }

  get protectedShare() {
    let share = 1;
    for (const { lowest, definition } of this.assets.values()) share = Math.min(share, lowest / definition.health);
    return share;
  }

  assetHealth(id: string) { return this.asset(id).health; }
  assetProgress(id: string) { return this.asset(id).progress; }
  assetPosition(id: string): Readonly<Vec3> { return this.asset(id).position; }

  moveAsset(id: string) {
    const asset = this.asset(id);
    if (asset.moving === null && asset.motion) asset.moving = this.tick;
  }

  damageAsset(id: string, amount: number) {
    this.hurt(id, this.asset(id), amount);
  }

  repairAsset(id: string) {
    const asset = this.asset(id);
    asset.health = asset.definition.health;
  }

  private hurt(id: string, asset: AssetState, amount: number) {
    const before = asset.health;
    asset.health = Math.max(0, before - amount);
    asset.lowest = Math.min(asset.lowest, asset.health);
    this.host.assetDamage?.(id, before - asset.health, asset.position);
  }

  reveal(index: number) { this.found.add(index); }
  revealed(index: number) { return this.found.has(index); }

  stage(id: string) {
    if (!this.data.stages[id]) throw new Error('Unknown stage ' + id);
    this.stageId = id;
    this.host.stage?.(id);
  }

  remember<T extends object>(start: T) { return (this.memory ??= start) as T; }

  checkpoint(place: Waypoint, toward?: Waypoint) {
    if (!this.host.checkpoint) return;
    this.reached = [this.tick, place.label];
    this.host.checkpoint(place, toward);
  }

  achieve(id: string) {
    if (!this.data.objectives[id]) throw new Error('Unknown objective ' + id);
    if (this.achieved.has(id)) return;
    this.achieved.add(id);
    this.host.achieve?.(id);
    if (this.data.sites[id]) this.checkpoint(this.data.sites[id]);
    if (this.data.objectives[id] === 'primary') this.complete();
  }

  complete() {
    if (!this.failed && Object.entries(this.data.objectives).every(([id, role]) => role !== 'primary' || this.achieved.has(id))) {
      this.host.complete();
    }
  }

  fail() { this.failed = true; }
  score(points: number) { this.host.addScore(points); }

  step(_host: ObjectiveHost, step: ObjectiveStep) {
    if (step.finished || !step.pilotPresent) return;
    this.lead = step.lead;
    this.wingman = step.wingman;
    this.aircraft = step.aircraft ?? [];
    this.roomTick = step.tick;
    for (const asset of this.assets.values()) {
      if (asset.moving !== null && asset.health > 0) asset.progress = asset.motion!(this.tick - asset.moving, asset.position);
    }
    for (const group of this.groups.values()) {
      if (group.spawned === null) continue;
      for (const i of group.members) {
        const target = this.host.targets[i];
        if (!target.health) continue;
        const unit = this.data.units[i];
        const { kind } = unit.behavior;
        const [x, , z] = target.position;
        if (kind !== 'aa' && kind !== 'hold') this.progressByUnit[i] = this.motions[i](this.tick - group.spawned, target.position);
        if (kind === 'mobile' && (target.position[0] !== x || target.position[2] !== z)) target.nextShot = step.tick + setUpTicks;
        // The muzzle flash gives a hidden gun away.
        if ((kind === 'aa' || kind === 'mobile') && this.host.fireAA?.(target, step.tick) && unit.hidden) this.reveal(i);
        if (unit.attack) this.attack(target, unit.attack);
        if (unit.droneFire && this.lead && step.tick >= target.nextShot) {
          const [x, y, z] = this.lead.position;
          const [a, b, c] = target.position;
          if (Math.hypot(x - a, y - b, z - c) <= 220 && !this.terrain.segmentBlocked(target.position, this.lead.position)) {
            fireDefenseDrone(target, step.tick, this.host.fireAtLead);
          }
        }
      }
    }
    this.timeline.next();
    this.tick++;
  }

  private attack(target: Target, { asset: id, range, damage, interval }: NonNullable<TheaterData['units'][number]['attack']>) {
    const asset = this.assets.get(id)!;
    if (this.roomTick < target.nextShot || !asset.health) return;
    const [x, y, z] = target.position;
    const from = this.from, to = this.to;
    from[0] = x; from[1] = y + sightHeight; from[2] = z;
    to[0] = asset.position[0]; to[1] = asset.position[1] + sightHeight; to[2] = asset.position[2];
    if (Math.hypot(to[0] - x, to[1] - from[1], to[2] - z) > range || this.terrain.segmentBlocked(from, to)) return;
    target.nextShot = this.roomTick + interval;
    this.hurt(id, asset, damage);
    this.host.assetFire?.([...from], [...to]);
  }

  snapshot(cursor?: HealthCursor, run = 0) {
    const health: TheaterSnapshot['health'] = [];
    const positions: TheaterSnapshot['positions'] = [];
    const groups: string[] = [];
    if (cursor && cursor.run !== run) {
      cursor.run = run;
      cursor.health.length = 0;
    }
    for (const [id, group] of this.groups) {
      if (group.spawned === null) continue;
      groups.push(id);
      for (const i of group.members) {
        const target = this.host.targets[i];
        if (target.health !== (cursor?.health[i] ?? target.definition.health)) health.push([i, target.health]);
        if (cursor) cursor.health[i] = target.health;
        const { kind } = this.data.units[i].behavior;
        if (kind !== 'hold' && kind !== 'aa') {
          const [x, y, z] = target.position;
          positions.push([i, x, y, z]);
        }
      }
    }
    const theater: TheaterSnapshot = { stage: this.stageId, waypoints: this.data.stages[this.stageId]?.waypoints ?? [],
      achieved: [...this.achieved], failed: this.failed, groups, health, positions };
    if (this.assets.size) {
      theater.assets = [];
      for (const { health: left, position: [x, y, z] } of this.assets.values()) theater.assets.push([left, x, y, z]);
    }
    if (this.found.size) theater.revealed = [...this.found];
    if (this.reached) theater.checkpoint = this.reached;
    return { theater };
  }
}

function insideZone(pose: FlightPose | undefined, center: FlightPose['position'], radius: number) {
  if (!pose) return false;
  const [x, y, z] = pose.position;
  return Math.hypot(x - center[0], y - center[1], z - center[2]) <= radius;
}
