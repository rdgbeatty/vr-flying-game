import { Terrain, type Obstacle, type TerrainDefinition } from '../src/shared/terrain/index.ts';
import { pad, ridge } from '../src/shared/terrain/shapes.ts';

// The training target at (-81, -245) lies in this valley. Approach from the south to see it.
const plateau = pad(-80, -208, 144, 480, 40, 32);
const valley = ridge([[-80, 80], [-80, -80], [-80, -240], [-80, -480]], 48, -40);
export const fixtureGround: TerrainDefinition = {
  extent: 512, seaLevel: 0,
  elevation: (x, z) => Math.max(0, valley(x, z, plateau(x, z, 0))),
};
export const fixtureSolids: Obstacle[] = [
  { id: 'pillar', kind: 'cylinder', x: 40, z: 64, bottom: 0, top: 64, radius: 5 },
  { id: 'building', kind: 'box', x: 64, z: 0, width: 24, length: 36, bottom: 0, top: 32 },
  { id: 'bridge', kind: 'box', x: 128, z: -64, width: 2, length: 40, bottom: 12, top: 14 },
];
export const fixtureTerrain = new Terrain(fixtureGround, fixtureSolids);
