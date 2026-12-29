import type { AircraftDefinition, Spawn } from '../shared/aircraft.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import { boundaryClearance, type MapDefinition, type ServicePoint } from '../shared/maps.ts';
import type { Waypoint } from '../shared/missions/theater/types.ts';

// Checkpoints ([ADR 96](../../docs/adr/96-checkpoints.md)): where an aircraft that goes down returns to. The pose it had
// when the checkpoint was saved is never used, because crews finish objectives metres off the ground in a dive. The
// restart is built from the place instead: level, clear of the ground, out of every live gun's reach, facing what is left.

/** Where a checkpoint returns an aircraft: its spawn, a site it finished or defends, or the field it rearmed at. */
export type CheckpointPlace = { kind: 'start' } | { kind: 'site'; site: Waypoint; toward?: Waypoint } | { kind: 'field'; point: ServicePoint };

/** An enemy gun and how far it reaches. */
export interface Gun { position: Readonly<Vec3>; range: number }

export const placeLabel = (place: CheckpointPlace) =>
  place.kind === 'start' ? 'the start' : place.kind === 'site' ? place.site.label : place.point.label;

/** A restart flies level for at least this long before the ground comes within `clearance` metres. */
export const clearSeconds = 20;
const clearance = 80;
/** Lines to keep clear, in metres beside the nose. They are closer together than any wing is wide, because rock spires are narrow. */
const lanes = [-40, -30, -20, -10, 0, 10, 20, 30, 40];
/** A gun must be this much farther away than it reaches, now and after `quietSeconds` of level flight. */
const gunMargin = 60, quietSeconds = 5;
/** Height above a pad or runway for a helicopter, which starts in a hover. */
const hover = 16;
/** Past the end of the runway, and above it. */
const departure = { out: 150, up: 60 };
const muzzle = 4.4;
const radius = { step: 100, max: 3000 };
/** A waypoint this close to the place says nothing about which way to face. */
const here = 100;
/** Bearings to try around the site, from directly behind it as seen from the next target. */
const bearings = [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180].map((degrees) => degrees * Math.PI / 180);

const ahead = (heading: number, metres: number): [number, number] => [-Math.sin(heading) * metres, -Math.cos(heading) * metres];
const headingTo = (x: number, z: number, to: Readonly<Vec3>) => Math.atan2(x - to[0], z - to[2]);

/** The height, `least` or above, that keeps a level path along `heading` clear of the ground and anything standing on it. */
function levelHeight({ terrain, bounds }: MapDefinition, x: number, z: number, heading: number, distance: number, least = -Infinity) {
  const [dx, dz] = ahead(heading, distance);
  const starts = lanes.map((side) => [x + Math.cos(heading) * side, z - Math.sin(heading) * side]);
  let ground = -Infinity;
  for (const [sx, sz] of starts) {
    for (let along = 0; along <= distance; along += 25) {
      ground = Math.max(ground, terrain.heightAt(sx + dx * along / distance, sz + dz * along / distance));
    }
  }
  for (let y = Math.max(least, ground + clearance); y < bounds.ceiling - 100; y += 40) {
    if (starts.every(([sx, sz]) => !terrain.segmentBlocked([sx, y, sz], [sx + dx, y, sz + dz]))) return y;
  }
  return undefined;
}

function underFire({ terrain }: MapDefinition, guns: readonly Gun[], x: number, y: number, z: number) {
  return guns.some(({ position, range }) => {
    const from: Vec3 = [position[0], position[1] + muzzle, position[2]];
    return Math.hypot(from[0] - x, from[1] - y, from[2] - z) < range + gunMargin && !terrain.segmentBlocked(from, [x, y, z]);
  });
}

/** Where an aircraft starts again from `place`, facing the nearest of `targets` unless the place says which way. */
export function checkpointSpawn(spawn: Spawn, place: CheckpointPlace, targets: readonly Waypoint[], config: AircraftDefinition,
  map: MapDefinition, guns: readonly Gun[]): Spawn {
  if (place.kind === 'start') return spawn;
  const speed = config.model === 'fixed-wing' ? config.aerodynamics.cruiseSpeed : config.speed.max;
  const [px, pz] = place.kind === 'site' ? [place.site.position[0], place.site.position[2]] :
    place.point.kind === 'runway' ? [place.point.runway.x, place.point.runway.z] : [place.point.x, place.point.z];
  let next: Readonly<Vec3> | undefined, nearest = Infinity;
  for (const { position } of place.kind === 'site' && place.toward ? [place.toward] : targets) {
    const distance = Math.hypot(position[0] - px, position[2] - pz);
    if (distance >= here && distance < nearest) { nearest = distance; next = position; }
  }
  const facing = next ? headingTo(px, pz, next) : spawn.heading;

  if (place.kind === 'field') {
    const { point } = place;
    const surface = point.kind === 'runway' ? point.runway.surface : map.terrain.heightAt(px, pz);
    if (config.model === 'rotary-wing') return { ...spawn, position: [px, surface + hover, pz], heading: facing };
    if (point.kind === 'runway') {
      // Runways run north and south. Leave by the end nearer what is left.
      const heading = !next || next[2] <= pz ? 0 : Math.PI;
      const z = pz + ahead(heading, point.runway.length / 2 + departure.out)[1];
      const y = levelHeight(map, px, z, heading, speed * clearSeconds);
      return { ...spawn, position: [px, Math.max(surface + departure.up, y ?? map.bounds.ceiling / 2), z], heading };
    }
  }

  const least = place.kind === 'site' ? place.site.position[1] : undefined;
  for (let out = 0; out <= radius.max; out += radius.step) {
    for (const bearing of out ? bearings : [0]) {
      // `facing` points at the next target, so stepping back along it never brings the crew nearer to it.
      const [dx, dz] = ahead(facing + Math.PI + bearing, out);
      const x = px + dx, z = pz + dz;
      if (next && Math.hypot(next[0] - x, next[2] - z) < nearest - 1 || boundaryClearance(map.bounds, x, z) < 500) continue;
      const heading = next ? headingTo(x, z, next) : facing;
      const y = levelHeight(map, x, z, heading, speed * clearSeconds, least);
      if (y === undefined || underFire(map, guns, x, y, z)) continue;
      const [fx, fz] = ahead(heading, speed * quietSeconds);
      if (underFire(map, guns, x + fx, y, z + fz)) continue;
      return { ...spawn, position: [x, y, z], heading };
    }
  }
  return spawn;
}
