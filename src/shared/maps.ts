import { Terrain, type Obstacle } from './terrain/index.ts';
import { outerObstacles, outerRunway, outerTerrain, starterObstacles, starterTerrain } from './terrain/islands.ts';
import { hollowCoastArea, hollowCoastCeiling, hollowCoastTerrain } from './terrain/hollow-coast.ts';
import {
  hollowCoastAirfields, hollowCoastHelipads, hollowCoastObstacles, type Airfield, type Helipad,
} from './terrain/hollow-coast-sites.ts';
import { airstrip, type Runway } from './runway.ts';

// Maps that missions take place on.

const lighthouseBase = new Terrain(outerTerrain).heightAt(1433, -937);
const outerSolids = outerObstacles(lighthouseBase);

/** A rectangular play area in world metres: x from west to east, z from north to south. */
export interface PlayArea { west: number; east: number; north: number; south: number }

export interface MapDefinition {
  label: string;
  /**
   * Aircraft that leave this space reset: a ceiling in metres and a horizontal radius from the origin. A map with a
   * rectangular `area` also gives the radius that encloses it.
   */
  bounds: { ceiling: number; radius: number; area?: PlayArea };
  runway: Runway;
  terrain: Terrain;
  obstacles: readonly Obstacle[];
  /** Every runway and helipad on the map, for landing and service points. `runway` is the first airfield. */
  airfields?: readonly Airfield[];
  helipads?: readonly Helipad[];
}

const gullField = hollowCoastAirfields[0];

export const maps = {
  island: { label: 'Starter Island', bounds: { ceiling: 650, radius: 2400 }, runway: airstrip,
    terrain: new Terrain(starterTerrain, starterObstacles), obstacles: starterObstacles },
  'outer-island': {
    label: 'Outer Island', bounds: { ceiling: 850, radius: 3500 },
    runway: outerRunway, terrain: new Terrain(outerTerrain, outerSolids), obstacles: outerSolids,
  },
  'hollow-coast': {
    label: 'Hollow Coast',
    bounds: { ceiling: hollowCoastCeiling, radius: Math.ceil(Math.hypot(hollowCoastArea.east, hollowCoastArea.south)),
      area: hollowCoastArea },
    runway: { ...airstrip, x: gullField.x, z: gullField.z, width: gullField.width, length: gullField.length,
      surface: gullField.surface },
    terrain: new Terrain(hollowCoastTerrain, hollowCoastObstacles), obstacles: hollowCoastObstacles,
    airfields: hollowCoastAirfields, helipads: hollowCoastHelipads,
  },
} satisfies Record<string, MapDefinition>;

export type MapId = keyof typeof maps;
