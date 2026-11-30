import type { FlightPose } from '../../shared/flight-state.ts';
import type { GroundHeight, TheaterData, TheaterSnapshot } from '../../shared/missions/theater/types.ts';
import { unitMotion } from '../mission-runtime/behaviors.ts';
import type { MissionApi, MissionScript } from '../mission-runtime/script.ts';
import type { Objective, ObjectiveHost, ObjectiveStep, Target } from './objective.ts';

/** Kept per connection. A new run or a new connection starts at catalog health. */
export interface HealthCursor { run?: number; health: number[] }

export class ScriptedObjective implements Objective, MissionApi {
  readonly wave = 0;
  failed = false;
  tick = 0;
  private stageId = '';
  private readonly achieved = new Set<string>();
  private readonly groups = new Map<string, { members: number[]; spawned: number | null }>();
  private readonly data: TheaterData;
  private readonly host: ObjectiveHost;
  private readonly script: MissionScript;
  private readonly motions;
  private readonly progressByUnit: number[];
  private timeline: Generator<void, void>;
  private lead?: FlightPose;
  private wingman?: FlightPose;

  constructor(data: TheaterData, script: MissionScript, host: ObjectiveHost, heightAt: GroundHeight) {
    this.data = data;
    this.script = script;
    this.host = host;
    for (const id of Object.keys(data.groups)) this.groups.set(id, { members: [], spawned: null });
    this.motions = data.units.map((unit, index) => {
      this.groups.get(unit.group)!.members.push(index);
      return unitMotion(unit.behavior, unit, data, heightAt);
    });
    this.progressByUnit = data.units.map(() => 0);
    this.timeline = script(this);
  }

  restart() {
    this.failed = false;
    this.tick = 0;
    this.stageId = '';
    this.achieved.clear();
    this.lead = this.wingman = undefined;
    for (const group of this.groups.values()) group.spawned = null;
    this.progressByUnit.fill(0);
    this.timeline = this.script(this);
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

  stage(id: string) {
    if (!this.data.stages[id]) throw new Error('Unknown stage ' + id);
    this.stageId = id;
  }

  achieve(id: string) {
    if (!this.data.objectives[id]) throw new Error('Unknown objective ' + id);
    if (this.achieved.has(id)) return;
    this.achieved.add(id);
    this.host.achieve?.(id);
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
    for (const group of this.groups.values()) {
      if (group.spawned === null) continue;
      for (const i of group.members) {
        const target = this.host.targets[i];
        if (!target.health) continue;
        const { kind } = this.data.units[i].behavior;
        if (kind === 'aa') this.host.fireAA?.(target, step.tick);
        else if (kind !== 'hold') this.progressByUnit[i] = this.motions[i](this.tick - group.spawned, target.position);
      }
    }
    this.timeline.next();
    this.tick++;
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
    return { theater: { stage: this.stageId, waypoints: this.data.stages[this.stageId]?.waypoints ?? [],
      achieved: [...this.achieved], failed: this.failed, groups, health, positions } };
  }
}

function insideZone(pose: FlightPose | undefined, center: FlightPose['position'], radius: number) {
  if (!pose) return false;
  const [x, y, z] = pose.position;
  return Math.hypot(x - center[0], y - center[1], z - center[2]) <= radius;
}
