import { maps, type MapId } from '../../../shared/maps.ts';
import { mission, type Activity } from '../../../shared/missions/catalog.ts';
import { hollowCoastTerrain } from '../../../shared/terrain/hollow-coast.ts';
import { outerTerrain, starterTerrain } from '../../../shared/terrain/islands.ts';
import type { TerrainDefinition } from '../../../shared/terrain/index.ts';

// The desk's relief map, from the ground the game flies over. This file is the arithmetic, so the Node tests can check
// that every target lands on the map; `relief.ts` draws it.

/** The round map's half width and half depth, in metres on the desk. */
export const plate = { x: .402, z: .305 };

interface Frame {
  terrain: TerrainDefinition;
  /** The world position that sits at `middle`, and desk metres for each world metre. */
  x: number; z: number; scale: number;
  /** Desk height of the tallest ground shown. */
  peak: number;
  /** World height of the tallest ground, and of the water. */
  top: number; sea: number;
}
/** The nearest strip of the map lies under the mission plate, so the land sits a little further back. */
const middle = -.05;
const frames: Record<MapId, Frame> = {
  island: { terrain: starterTerrain, x: 0, z: -130, scale: .00033, peak: .044, top: 35, sea: -1.9 },
  'outer-island': { terrain: outerTerrain, x: 135, z: -330, scale: .000172, peak: .05, top: 97, sea: -4.5 },
  'hollow-coast': { terrain: hollowCoastTerrain, x: -700, z: -725, scale: .000051, peak: .072, top: 1000, sea: 1 },
};

/** Carved land stands this far above the water, and rises in steps. */
const shore = .012, step = .0125;

/** World metres to the desk. */
export const toDesk = (map: MapId, x: number, z: number): [number, number] => {
  const frame = frames[map];
  return [(x - frame.x) * frame.scale, (z - frame.z) * frame.scale + middle];
};

const smooth = (t: number) => t * t * (3 - 2 * t);

/** The map's surface at a place on the desk. Water is 0. */
export function deskHeight(map: MapId, x: number, z: number) {
  const { terrain, x: east, z: south, scale, peak, top, sea } = frames[map];
  const height = terrain.elevation(east + x / scale, south + (z - middle) / scale);
  if (height <= sea) return 0;
  const rise = Math.min(1, Math.max(0, height) / top) * peak / step, whole = Math.floor(rise);
  // Flat steps with short slopes between them, as if cut from sheets of wood.
  return shore + step * (whole + smooth(Math.min(1, Math.max(0, (rise - whole - .3) / .4))));
}

/** Where a mission's targets stand on its map, close ones as a single peg. */
export function pegs(id: Activity, limit = 14): [number, number][] {
  const { map, targets } = mission(id);
  const found: { x: number; z: number; count: number }[] = [];
  for (const { position } of targets) {
    let [x, z] = toDesk(map, position[0], position[2]);
    // Something that starts beyond the edge is marked at the rim.
    const reach = Math.hypot(x / plate.x, z / plate.z) / .94;
    if (reach > 1) { x /= reach; z /= reach; }
    const near = found.find((peg) => Math.hypot(peg.x - x, peg.z - z) < .022);
    if (!near) { found.push({ x, z, count: 1 }); continue; }
    near.x += (x - near.x) / ++near.count;
    near.z += (z - near.z) / near.count;
  }
  return found.sort((a, b) => b.count - a.count).slice(0, limit).map(({ x, z }) => [x, z]);
}

/** The home runway's place on the desk. */
export const runwayOn = (map: MapId) => toDesk(map, maps[map].runway.x, maps[map].runway.z);
