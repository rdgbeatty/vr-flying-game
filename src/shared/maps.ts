import { Terrain, type Obstacle } from './terrain/index.ts';
import { outerObstacles, outerRunway, outerTerrain, starterObstacles, starterTerrain } from './terrain/islands.ts';
import type { Vec3 } from './flight-math.ts';
import { airstrip, insideRunway, type Runway } from './runway.ts';

// Maps that missions take place on.

export type ServicePoint = { label: string; friendly: boolean } & (
  { kind: 'runway'; runway: Runway } |
  { kind: 'helipad'; x: number; z: number; size: number }
);

export const starterHelipad = { kind: 'helipad', label: 'Starter Island helipad', friendly: true,
  x: -48, z: 48, size: 24 } as const satisfies ServicePoint;
export const outerHelipad = { kind: 'helipad', label: 'Outer Island helipad', friendly: true,
  x: 528, z: 128, size: 24 } as const satisfies ServicePoint;

const lighthouseBase = new Terrain(outerTerrain).heightAt(1433, -937);
const outerSolids = outerObstacles(lighthouseBase);

export interface MapDefinition {
  label: string;
  /** A ceiling in metres and a horizontal radius from the origin. */
  bounds: { ceiling: number; radius: number };
  runway: Runway;
  servicePoints: readonly ServicePoint[];
  helipad?: Vec3;
  terrain: Terrain;
  obstacles: readonly Obstacle[];
}

export const maps = {
  island: { label: 'Starter Island', bounds: { ceiling: 650, radius: 2400 }, runway: airstrip,
    servicePoints: [{ kind: 'runway', label: 'Starter Island runway', friendly: true, runway: airstrip }, starterHelipad],
    terrain: new Terrain(starterTerrain, starterObstacles), obstacles: starterObstacles },
  'outer-island': {
    label: 'Outer Island', bounds: { ceiling: 850, radius: 3500 },
    servicePoints: [{ kind: 'runway', label: 'Outer Island runway', friendly: true, runway: outerRunway }, outerHelipad],
    runway: outerRunway, terrain: new Terrain(outerTerrain, outerSolids), obstacles: outerSolids,
  },
} satisfies Record<string, MapDefinition>;

export type MapId = keyof typeof maps;

export function runwayNear(map: MapDefinition, x: number, z: number): Runway {
  for (const point of map.servicePoints) {
    // Check a short distance ahead of the pavement so a contact on the next tick uses this runway.
    if (point.kind === 'runway' && point.runway !== map.runway && insideRunway(x, z, point.runway, -4)) return point.runway;
  }
  return map.runway;
}
