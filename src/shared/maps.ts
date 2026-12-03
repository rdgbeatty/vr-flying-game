import { Terrain, type Obstacle } from './terrain/index.ts';
import { outerObstacles, outerRunway, outerTerrain, starterObstacles, starterTerrain } from './terrain/islands.ts';
import { hollowCoastArea, hollowCoastCeiling, hollowCoastSeaFloorOffset, hollowCoastTerrain } from './terrain/hollow-coast.ts';
import {
  gullFieldRunway, hollowCoastObstacles, hollowCoastServicePoints,
} from './terrain/hollow-coast-sites.ts';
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

const offshoreBuffer = 1000;
const flightAreaOffset = hollowCoastSeaFloorOffset + offshoreBuffer;
const hollowCoastFlightArea = {
  west: hollowCoastArea.west - flightAreaOffset, east: hollowCoastArea.east + flightAreaOffset,
  north: hollowCoastArea.north - flightAreaOffset, south: hollowCoastArea.south + flightAreaOffset,
};

/** A rectangular play area in world metres: x from west to east, z from north to south. */
export interface PlayArea { west: number; east: number; north: number; south: number }

export interface MapDefinition {
  label: string;
  /**
   * Aircraft that leave this space reset: a ceiling in metres and a horizontal radius from the origin. A map with a
   * rectangular `area` also gives the radius that encloses it.
   */
  bounds: { ceiling: number; radius: number; area?: PlayArea; maxEdgeTurnLead?: number };
  runway: Runway;
  servicePoints: readonly ServicePoint[];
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
  'hollow-coast': {
    label: 'Hollow Coast',
    bounds: { ceiling: hollowCoastCeiling, radius: Math.ceil(Math.hypot(hollowCoastFlightArea.east, hollowCoastFlightArea.south)),
      area: hollowCoastFlightArea, maxEdgeTurnLead: offshoreBuffer },
    runway: gullFieldRunway,
    terrain: new Terrain(hollowCoastTerrain, hollowCoastObstacles), obstacles: hollowCoastObstacles,
    servicePoints: hollowCoastServicePoints,
  },
} satisfies Record<string, MapDefinition>;

export type MapId = keyof typeof maps;

/** Horizontal distance to the play-area edge, negative outside. */
export function boundaryClearance({ area, radius }: MapDefinition['bounds'], x: number, z: number): number {
  return area ? Math.min(x - area.west, area.east - x, z - area.north, area.south - z) : radius - Math.hypot(x, z);
}

export function runwayNear(map: MapDefinition, x: number, z: number): Runway {
  for (const point of map.servicePoints) {
    // Check a short distance ahead of the pavement so a contact on the next tick uses this runway.
    if (point.kind === 'runway' && point.runway !== map.runway && insideRunway(x, z, point.runway, -4)) return point.runway;
  }
  return map.runway;
}
