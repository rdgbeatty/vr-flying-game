import type { AircraftDefinition, Spawn } from '../../shared/aircraft.ts';
import { STEP } from '../../shared/flight.ts';
import { clamp, type Vec3 } from '../../shared/flight-math.ts';
import type { FlightState } from '../../shared/flight-state.ts';
import { flakGun, type aaTuning } from '../../shared/missions/theater/damage.ts';
import type { Unit } from '../../shared/missions/theater/types.ts';
import type { FlakFlight } from '../../shared/strike.ts';
import type { Terrain } from '../../shared/terrain/index.ts';
import type { Target } from '../objectives/objective.ts';

export interface AATarget {
  spawn: Spawn;
  state: FlightState;
  config: AircraftDefinition;
  health: number;
}

type FlakEvent = (tick: number, kind: 'aa-fire' | 'flak-burst' | 'aircraft-hit',
  aircraft: string, position: Vec3, end?: Vec3, damage?: number) => void;
type AATuning = typeof aaTuning[keyof typeof aaTuning];

const muzzleHeight = 4.4;

export class AntiAir {
  aircraft: readonly AATarget[] = [];
  readonly shells: (FlakFlight & { direction: Vec3; distance: number; speed: number; damage: number })[] = [];
  private readonly muzzle: Vec3 = [0, 0, 0];
  private readonly point: Vec3 = [0, 0, 0];
  private readonly terrain: Terrain;
  private readonly tuning: AATuning;
  private readonly event: FlakEvent;

  constructor(terrain: Terrain, tuning: AATuning, event: FlakEvent) {
    this.terrain = terrain;
    this.tuning = tuning;
    this.event = event;
  }

  /** Fires at the nearest aircraft in clear view, and returns whether it did. */
  fire(gun: Target, tick: number): boolean {
    const spec = flakGun(gun.definition as Partial<Unit>);
    if (!spec || tick < gun.nextShot) return false;
    const { range, speed } = spec;
    const from = this.muzzle;
    from[0] = gun.position[0]; from[1] = gun.position[1] + muzzleHeight; from[2] = gun.position[2];
    let target: AATarget | undefined;
    let nearest = range ** 2;
    for (const aircraft of this.aircraft) {
      if (!aircraft.health) continue;
      const [x, y, z] = aircraft.state.position;
      const distance = (x - from[0]) ** 2 + (y - from[1]) ** 2 + (z - from[2]) ** 2;
      if (distance > nearest || this.terrain.segmentBlocked(from, aircraft.state.position)) continue;
      nearest = distance;
      target = aircraft;
    }
    if (!target) return false;

    // Estimate the intercept twice, then underlead slightly so manoeuvring can break the solution.
    const [x, y, z] = target.state.position;
    const [vx, vy, vz] = target.state.velocity;
    const dx = x - from[0], dy = y - from[1], dz = z - from[2];
    const first = Math.sqrt(nearest) / speed;
    const lead = Math.min(3.5, 0.90 * Math.hypot(dx + vx * first, dy + vy * first, dz + vz * first) / speed);
    const ax = dx + vx * lead, ay = dy + vy * lead, az = dz + vz * lead;
    const length = Math.hypot(ax, ay, az);
    if (!length) return false;
    const direction: Vec3 = [ax / length, ay / length, az / length];
    let distance = Math.min(range, length + 12);
    const to: Vec3 = [from[0] + direction[0] * distance, from[1] + direction[1] * distance, from[2] + direction[2] * distance];
    if (this.terrain.segmentBlocked(from, to, to)) distance = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    if (!distance) return false;
    gun.nextShot = tick + this.tuning.interval * spec.interval;
    const origin: Vec3 = [...from];
    this.shells.push({ from: origin, to, start: tick, impact: tick + distance / (speed * STEP), direction, distance,
      speed, damage: Math.round(this.tuning.damage * spec.damage) });
    this.event(tick, 'aa-fire', target.spawn.id, origin);
    return true;
  }

  step(tick: number) {
    for (let i = 0; i < this.shells.length;) {
      const shell = this.shells[i];
      if (shell.start === tick) { i++; continue; }
      const travel = shell.speed * STEP;
      const start = (tick - shell.start - 1) * travel;
      const end = Math.min(shell.distance, start + travel);
      const [x, y, z] = shell.from;
      const [dx, dy, dz] = shell.direction;
      let hit: AATarget | undefined;
      let closest = Infinity;
      for (const aircraft of this.aircraft) {
        if (!aircraft.health) continue;
        const position = aircraft.state.position;
        const along = clamp((position[0] - x) * dx + (position[1] - y) * dy + (position[2] - z) * dz, start, end);
        const point = this.point;
        point[0] = x + dx * along; point[1] = y + dy * along; point[2] = z + dz * along;
        const span = aircraft.config.model === 'fixed-wing' ? aircraft.config.aerodynamics.span : 9.4;
        if (along >= closest || Math.hypot(position[0] - point[0], position[1] - point[1], position[2] - point[2]) > 7 + span / 4 ||
          this.terrain.segmentBlocked(point, position)) continue;
        hit = aircraft;
        closest = along;
      }
      if (hit) {
        const before = hit.health;
        hit.health = Math.max(0, hit.health - shell.damage);
        this.event(tick, 'aircraft-hit', hit.spawn.id,
          [x + dx * closest, y + dy * closest, z + dz * closest], shell.from, before - hit.health);
      } else if (end < shell.distance) {
        i++;
        continue;
      } else this.event(tick, 'flak-burst', '', shell.to);
      this.shells.splice(i, 1);
    }
  }
}
