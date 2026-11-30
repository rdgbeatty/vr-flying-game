import { Terrain, type Obstacle } from './terrain/index.ts';
import { outerObstacles, outerRunway, outerTerrain, starterObstacles, starterTerrain } from './terrain/islands.ts';
import { airstrip, type Runway } from './runway.ts';

// Maps that missions take place on.

const lighthouseBase = new Terrain(outerTerrain).heightAt(1433, -937);
const outerSolids = outerObstacles(lighthouseBase);

export interface MapDefinition {
  label: string;
  /** Aircraft that leave this space reset: a ceiling in metres and a horizontal radius from the origin. */
  bounds: { ceiling: number; radius: number };
  runway: Runway;
  terrain: Terrain;
  obstacles: readonly Obstacle[];
}

export const maps = {
  island: { label: 'Starter Island', bounds: { ceiling: 650, radius: 2400 }, runway: airstrip,
    terrain: new Terrain(starterTerrain, starterObstacles), obstacles: starterObstacles },
  'outer-island': {
    label: 'Outer Island', bounds: { ceiling: 850, radius: 3500 },
    runway: outerRunway, terrain: new Terrain(outerTerrain, outerSolids), obstacles: outerSolids,
  },
} satisfies Record<string, MapDefinition>;

export type MapId = keyof typeof maps;
