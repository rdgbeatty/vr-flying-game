import { maps, type MapId } from '../../../shared/maps.ts';
import { hollowCoastTerrain } from '../../../shared/terrain/hollow-coast.ts';
import { outerTerrain, starterTerrain } from '../../../shared/terrain/islands.ts';
import type { TerrainDefinition } from '../../../shared/terrain/index.ts';

// The desk's relief map, from the ground the game flies over. This file is the arithmetic, and `relief.ts` draws it.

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
/** The land sits a little towards the back of the map. */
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

/** The home runway's place on the desk. */
export const runwayOn = (map: MapId) => toDesk(map, maps[map].runway.x, maps[map].runway.z);
