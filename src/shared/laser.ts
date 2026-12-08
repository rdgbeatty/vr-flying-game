import type { Station } from './aircraft.ts';
import { POSITION_RANGE, POSITION_SCALE } from './crew-pose.ts';
import { rotateVector, type Orientation, type Vec3 } from './flight-math.ts';
import type { Terrain } from './terrain/index.ts';

// The laser designator ([ADR 63](../../docs/adr/63-gunner-tools.md)). While the gunner holds it, each aim message
// carries its beam, seat-local like the crew poses: relative to the station's eye with the seat facing -Z, and
// measured against the airframe, so riding the turret or levelling the horizon does not skew it. The server
// casts the beam from the aircraft pose the gunner saw and steers the laser missile to the dot.

/** `[x, y, z, dx, dy, dz]`: the lens in centimetres and the beam as a unit vector scaled by `DIRECTION_SCALE`. */
export type LaserRay = [number, number, number, number, number, number];
export const DIRECTION_SCALE = 1000;

const whole = (value: unknown, limit: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= -limit && value <= limit;

/** Writes a seat-local lens position in metres and a beam direction to `out`. */
export function quantizeLaser(x: number, y: number, z: number, dx: number, dy: number, dz: number,
  out: LaserRay = [0, 0, 0, 0, 0, -DIRECTION_SCALE]): LaserRay {
  const position = (metres: number) =>
    Math.max(-POSITION_RANGE, Math.min(POSITION_RANGE, Math.round(metres * POSITION_SCALE)));
  const length = Math.hypot(dx, dy, dz) || 1;
  out[0] = position(x);
  out[1] = position(y);
  out[2] = position(z);
  out[3] = Math.round(dx / length * DIRECTION_SCALE);
  out[4] = Math.round(dy / length * DIRECTION_SCALE);
  out[5] = Math.round(dz / length * DIRECTION_SCALE);
  return out;
}

export function readLaserRay(value: unknown): LaserRay | null {
  if (!Array.isArray(value) || value.length !== 6) return null;
  for (let i = 0; i < 3; i++) if (!whole(value[i], POSITION_RANGE)) return null;
  for (let i = 3; i < 6; i++) if (!whole(value[i], DIRECTION_SCALE)) return null;
  const length = Math.hypot(value[3], value[4], value[5]) / DIRECTION_SCALE;
  return length > 0.9 && length < 1.1 ? value as LaserRay : null;
}

/** The ray in the station's frame, metres from the eye: written to `from` and a unit `direction`. */
export function laserLocal(ray: LaserRay, from: Vec3, direction: Vec3) {
  from[0] = ray[0] / POSITION_SCALE;
  from[1] = ray[1] / POSITION_SCALE;
  from[2] = ray[2] / POSITION_SCALE;
  const length = Math.hypot(ray[3], ray[4], ray[5]);
  direction[0] = ray[3] / length;
  direction[1] = ray[4] / length;
  direction[2] = ray[5] / length;
}

const local: Vec3 = [0, 0, 0];
const beam: Vec3 = [0, 0, 0];

/** The ray in the world, from the aircraft's position and orientation, written to `from` and `direction`. */
export function laserWorld(position: Vec3, orientation: Orientation, station: Pick<Station, 'eye' | 'heading'>,
  ray: LaserRay, from: Vec3, direction: Vec3) {
  laserLocal(ray, local, beam);
  const cos = Math.cos(station.heading), sin = Math.sin(station.heading);
  // Turn by the station's heading about +Y, then offset from its eye, then into the world.
  rotateVector(orientation, station.eye[0] + cos * local[0] + sin * local[2], station.eye[1] + local[1],
    station.eye[2] - sin * local[0] + cos * local[2], from);
  for (let axis = 0; axis < 3; axis++) from[axis] += position[axis];
  rotateVector(orientation, cos * beam[0] + sin * beam[2], beam[1], -sin * beam[0] + cos * beam[2], direction);
}

/** Distance along the beam to the terrain or a solid, or `range` when it reaches neither. `end` is scratch. */
export function laserTerrainDistance(terrain: Terrain, from: Vec3, direction: Vec3, range: number, end: Vec3) {
  for (let axis = 0; axis < 3; axis++) end[axis] = from[axis] + direction[axis] * range;
  if (!terrain.segmentBlocked(from, end, end)) return range;
  return Math.hypot(end[0] - from[0], end[1] - from[1], end[2] - from[2]);
}
