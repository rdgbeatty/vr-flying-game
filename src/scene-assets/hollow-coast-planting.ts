import { gridSpacing } from '../shared/terrain/index.ts';
import { terrainSeed, type Point } from '../shared/terrain/shapes.ts';
import {
  coastRoad, fbm, gorgeLandingBench, hollowCoastArea, hollowCoastGround, longValley, millbridge,
  passRoad, PathDistance, riverHalfWidth, slot, valleyRoad,
} from '../shared/terrain/hollow-coast.ts';
import {
  hollowCoastAprons, hollowCoastObstacles, hollowCoastRoads, hollowCoastServicePoints, hollowCoastSiteHeight,
} from '../shared/terrain/hollow-coast-sites.ts';

interface Tree { x: number; y: number; z: number; height: number; width: number }

/** Broken windbreaks on the plain and clumps of shorter trees along the river. */
function plant() {
  const roads = hollowCoastRoads.map(({ points, width }) => ({ path: new PathDistance(points, 24), width }));
  const spots: Tree[] = [];
  const margin = 10;
  const inside = (x: number, z: number, box: { x: number; z: number; width: number; length: number }) =>
    Math.abs(x - box.x) <= box.width / 2 + margin && Math.abs(z - box.z) <= box.length / 2 + margin;

  function place(x: number, z: number, small: boolean) {
    if (longValley.distance(x, z) < riverHalfWidth(z) + 7 || slot.distance(x, z) < 140 ||
        Math.hypot(x - millbridge.x, z - millbridge.z) < millbridge.radius + 40 ||
        Math.hypot(x - gorgeLandingBench.x, z - gorgeLandingBench.z) < gorgeLandingBench.radius + margin) return;
    if (hollowCoastServicePoints.some(p => p.kind === 'runway' ?
        Math.abs(x - p.runway.x) < 160 && Math.abs(z - p.runway.z) < p.runway.length / 2 + 260 :
        Math.hypot(x - p.x, z - p.z) <= p.size / 2 + 4 + margin) ||
        hollowCoastAprons.some(apron => inside(x, z, apron)) ||
        roads.some(({ path, width }) => path.distance(x, z) <= width / 2 + margin) ||
        hollowCoastObstacles.some(o => o.kind === 'box' ? inside(x, z, o) : Math.hypot(x - o.x, z - o.z) <= o.radius + margin)) return;

    // Reject steep faces where a crown would float over the low side or disappear into the high side.
    const y = hollowCoastGround(x, z);
    if (y < 6 || y > 520 || Math.abs(hollowCoastGround(x + 6, z) - y) > 2 ||
        Math.abs(hollowCoastGround(x, z - 6) - y) > 2) return;
    const height = (small ? 6 : 10) + terrainSeed(x, z) * (small ? 6 : 8);
    const width = height * ((small ? 0.31 : 0.21) + 0.07 * terrainSeed(z, x));
    spots.push({ x, y: hollowCoastSiteHeight(x, z), z, height, width });
  }

  for (let i = 0; spots.length < 950 && i < 60000; i++) {
    const x = hollowCoastArea.west + terrainSeed(i, 61) * (hollowCoastArea.east - hollowCoastArea.west);
    const z = hollowCoastArea.north + terrainSeed(i, 62) * (hollowCoastArea.south - hollowCoastArea.north);
    if (fbm(x, z, 520, 3, 32) > 0.12) place(x, z, false);
  }

  // Use segment tangents to keep the rows parallel to bends, with gaps between stands.
  function row(points: readonly Point[], seed: number, river = false) {
    for (let i = 1; i < points.length; i++) {
      if (terrainSeed(i, seed) > (river ? 0.45 : 0.32)) continue;
      const [x, z] = points[i - 1], dx = points[i][0] - x, dz = points[i][1] - z;
      const length = Math.hypot(dx, dz);
      const side = terrainSeed(i, seed + 1) > 0.5 ? 1 : -1;
      const distance = river ? riverHalfWidth(z) + 15 : 24;
      for (let s = 5; s < length; s += 6 + 12 * terrainSeed(s, seed)) {
        if (terrainSeed(i + seed, s) < 0.12) continue;
        const offset = side * (distance + (terrainSeed(i, s + seed) - 0.5) * (river ? 22 : 10));
        place(x + (s * dx - dz * offset) / length, z + (s * dz + dx * offset) / length, true);
      }
    }
  }
  row(longValley.points, 81, true);
  row(valleyRoad, 83);
  row(coastRoad, 85);
  row(passRoad, 87);
  return spots;
}

export const coastTrees = plant();

// Bake soft contact shade at the same world vertices for all tile levels, including the edges of adjacent tiles.
// The sparse grid avoids a shadow texture and a shadow pass. All coordinates are in metres.
const shade = new Map<number, number>();
const key = (x: number, z: number) => z * 32768 + x;
function shadow(x: number, z: number, halfX: number, halfZ: number, strength: number) {
  const step = gridSpacing;
  const x0 = Math.floor((x - halfX) / step) * step, z0 = Math.floor((z - halfZ) / step) * step;
  for (let u = x0; u <= x + halfX + step; u += step) for (let v = z0; v <= z + halfZ + step; v += step) {
    const dx = Math.max(0, Math.abs(x - u) - halfX), dz = Math.max(0, Math.abs(z - v) - halfZ);
    const weight = Math.max(0, 1 - (dx * dx + dz * dz) / (step * step));
    const at = key(u, v);
    if (weight > 0) shade.set(at, Math.max(shade.get(at) ?? 0, strength * weight));
  }
}

for (const tree of coastTrees) shadow(tree.x + 3, tree.z - 2, 1, 1, 0.36);
for (const o of hollowCoastObstacles) {
  if (o.kind !== 'box' || o.id.startsWith('bridge')) continue;
  shadow(o.x + 5, o.z - 4, o.width / 2, o.length / 2, 0.42);
}

export function contactShade(x: number, z: number) {
  return shade.get(key(x, z)) ?? 0;
}
