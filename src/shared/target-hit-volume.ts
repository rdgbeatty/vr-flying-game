import type { Vec3 } from './flight-math.ts';
import type { MissionTarget } from './missions/catalog.ts';

type HitBox = readonly [low: Vec3, high: Vec3];
export type TargetHitVolume = readonly HitBox[];

// Hit boxes around a target's position: ground robots have a hull and turret; drones have one box.
const hullLow: Vec3 = [-3.84, 0, -2.95];
const hullHigh: Vec3 = [3.84, 3.65, 2.95];
const turretLow: Vec3 = [-1.85, 3.3, -1.65];
const turretHigh: Vec3 = [1.85, 5, 1.65];
const droneLow: Vec3 = [-6.65, -0.97, -3.5];
const droneHigh: Vec3 = [6.65, 1.16, 3.5];
const bomberBodyLow: Vec3 = [-1.8, -2.4, -7.8];
const bomberBodyHigh: Vec3 = [1.8, 2.6, 7.8];
const bomberWingLow: Vec3 = [-12, -1, -2];
const bomberWingHigh: Vec3 = [12, 0.6, 2];
const armorLow: Vec3 = [-5.6, 0, -4];
const armorHigh: Vec3 = [5.6, 6.2, 4];
// A truck is as wide as it is long here, because it can face any way and the box can't turn.
const truckLow: Vec3 = [-3.9, 0, -3.9];
const truckHigh: Vec3 = [3.9, 4.1, 3.9];
const bunkerLow: Vec3 = [-12, 0, -9];
const bunkerHigh: Vec3 = [12, 8, 9];

const ground: TargetHitVolume = [[hullLow, hullHigh], [turretLow, turretHigh]];
const drone: TargetHitVolume = [[droneLow, droneHigh]];
const bomber: TargetHitVolume = [[bomberBodyLow, bomberBodyHigh], [bomberWingLow, bomberWingHigh]];
const armor: TargetHitVolume = [[armorLow, armorHigh]];
const truck: TargetHitVolume = [[truckLow, truckHigh]];
const bunker: TargetHitVolume = [[bunkerLow, bunkerHigh]];

export function targetHitVolume(target: Pick<MissionTarget, 'kind' | 'model'>, airTargets: boolean): TargetHitVolume {
  if (target.model === 'bomber') return bomber;
  if (airTargets || target.kind === 'air') return drone;
  if (target.kind === 'armored') return armor;
  if (target.kind === 'vehicle') return truck;
  if (target.kind === 'bunker') return bunker;
  return ground;
}

/** First distance along the shot that enters the volume, or Infinity for a miss. */
export function targetHitDistance(volume: TargetHitVolume, center: Vec3, from: Vec3, direction: Vec3,
  start: number, end: number) {
  let nearest = Infinity;
  for (let i = 0; i < volume.length; i++) {
    const box = volume[i];
    nearest = Math.min(nearest, collisionDistance(from, direction, center, box[0], box[1], start, Math.min(end, nearest)));
  }
  return nearest;
}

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

/** The distance from `point` to the nearest part of a target's hit boxes; zero inside one. A burst reaches the target within it. */
export function targetBlastDistance(volume: TargetHitVolume, position: Readonly<Vec3>, point: Readonly<Vec3>) {
  let nearest = Infinity;
  for (const [low, high] of volume) {
    let square = 0;
    for (let axis = 0; axis < 3; axis++) {
      const at = point[axis] - position[axis];
      const gap = Math.max(low[axis] - at, at - high[axis], 0);
      square += gap * gap;
    }
    nearest = Math.min(nearest, square);
  }
  return Math.sqrt(nearest);
}
