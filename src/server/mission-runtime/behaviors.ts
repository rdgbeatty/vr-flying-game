import { STEP } from '../../shared/flight.ts';
import type { Vec3 } from '../../shared/flight-math.ts';
import type { BehaviorOptions, GroundHeight, TheaterData, Unit } from '../../shared/missions/theater/types.ts';

/** Bind geometry once per unit. A behavior positions the unit at its age in ticks and returns route progress. */
export type Motion = (age: number, position: Vec3) => number;
type Factory<K extends keyof BehaviorOptions> = (options: BehaviorOptions[K], unit: Unit, data: TheaterData) => Motion;
type Registry = { [K in keyof BehaviorOptions]: Factory<K> };

/** Moves along a polyline at `speed` m/s from `offset` metres. Ground paths measure only horizontal distance. */
export function path(points: readonly Vec3[], speed: number, offset: number, air: boolean): Motion {
  const ends = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const length = Math.hypot(b[0] - a[0], air ? b[1] - a[1] : 0, b[2] - a[2]);
    if (!length) throw new Error('Route has a zero-length leg');
    ends.push(ends[i - 1] + length);
  }
  if (points.length < 2) throw new Error('Route needs two points');
  const length = ends[ends.length - 1];
  return (age, out) => {
    // Negative distances extend the first leg so a column keeps its spacing at spawn.
    const distance = Math.min(length, age * STEP * speed + offset);
    let leg = 1;
    while (leg < ends.length - 1 && distance > ends[leg]) leg++;
    const t = (distance - ends[leg - 1]) / (ends[leg] - ends[leg - 1]);
    for (let axis = 0; axis < 3; axis++) {
      out[axis] = points[leg - 1][axis] + (points[leg][axis] - points[leg - 1][axis]) * t;
    }
    return Math.max(0, distance / length);
  };
}

/** Shuttles between stops along a ground route, waiting `hold` seconds at each. Starts parked at the first. */
function shuttle(points: readonly Vec3[], speed: number, stops: readonly number[], hold: number): Motion {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i][0] - points[i - 1][0], points[i][2] - points[i - 1][2]);
  // One metre along the route per unit of age.
  const along = path(points, 1 / STEP, 0, false);
  const places = [...stops, ...stops.slice(1, -1).reverse()].map(stop => stop * length);
  const legs = places.map((from, i) => {
    const to = places[(i + 1) % places.length];
    return { from, to, seconds: hold + Math.abs(to - from) / speed };
  });
  const cycle = legs.reduce((sum, leg) => sum + leg.seconds, 0);
  return (age, out) => {
    let seconds = age * STEP % cycle;
    let leg = 0;
    while (leg < legs.length - 1 && seconds >= legs[leg].seconds) seconds -= legs[leg++].seconds;
    const { from, to } = legs[leg];
    return along(from + Math.sign(to - from) * Math.min(Math.abs(to - from), Math.max(0, seconds - hold) * speed), out);
  };
}

export const behaviors: Registry = {
  hold: () => () => 0,
  aa: () => () => 0,
  mobile: ({ route, speed, stops, hold }, _unit, data) => shuttle(data.routes[route], speed, stops, hold),
  route: ({ route, speed, offset }, unit, data) => path(data.routes[route], speed, offset, unit.kind === 'air'),
  approach: ({ destination, speed }, unit) => path([unit.position, destination], speed, 0, unit.kind === 'air'),
  orbit: ({ center, radius, speed, phase }) => (age, out) => {
    const angle = phase + age * STEP * speed / radius;
    out[0] = center[0] + radius * Math.cos(angle);
    out[1] = center[1];
    out[2] = center[2] + radius * Math.sin(angle);
    return 0;
  },
};

export function unitMotion<K extends keyof BehaviorOptions>(
  options: BehaviorOptions[K] & { kind: K }, unit: Unit, data: TheaterData, heightAt: GroundHeight,
): Motion {
  const move = behaviors[options.kind](options, unit, data);
  return unit.kind === 'air' ? move : onGround(move, heightAt);
}

export function onGround(move: Motion, heightAt: GroundHeight): Motion {
  return (age, position) => {
    const progress = move(age, position);
    position[1] = heightAt(position[0], position[2]);
    return progress;
  };
}
