import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshBasicMaterial, Vector2 } from '@iwsdk/core';
import { maps } from '../shared/maps.ts';
import { outerTargets } from '../shared/missions/outer-island.ts';
import { smoothstep, terrainDetail, terrainNoise } from './island-ground.ts';
import { seaLevel } from './island.scene-asset.ts';

const { runway } = maps['outer-island'];
const runwayWest = runway.x - runway.width / 2;
const runwayEast = runway.x + runway.width / 2;
const runwayNorth = runway.z - runway.length / 2;
const runwaySouth = runway.z + runway.length / 2;

export const outerLandmasses = [
  { name: 'Outer Island mainland', x: 0, z: -285, width: 880, length: 1240, phase: 0.6, airfield: true },
  { name: 'Lighthouse island', x: 1420, z: -990, width: 340, length: 590, phase: 2.1, airfield: false },
  { name: 'West skerry', x: -1220, z: -620, width: 270, length: 365, phase: 4.1, airfield: false },
] as const;
type Landmass = typeof outerLandmasses[number];

const hills = [
  [-435, 353, 205, 52], [-492, -125, 247, 79], [448, -692, 260, 89],
  [-378, -983, 218, 78], [36, -1126, 238, 64], [1430, -1090, 209, 97],
  [-1240, -652, 193, 63],
] as const;

export function outerUpland(x: number, z: number) {
  let height = 0;
  for (const [hillX, hillZ, radius, peak] of hills) {
    const distance = Math.hypot(x - hillX, z - hillZ) / radius;
    const ridge = Math.max(0, 1 - distance ** 2);
    height += ridge ** 2 * peak;
  }
  return height;
}

const base = new MeshBasicMaterial({ map: terrainDetail, vertexColors: true });
const heath = new Color(0x566d47);
const grass = new Color(0xa3a16a);
const mownGrass = new Color(0x7d8a56);
const gravel = new Color(0x9b9581);
const shale = new Color(0x6e756d);
const strata = new Color(0xa39d8d);
const drySand = new Color(0xdfca98);
const wetSand = new Color(0xae9677);
const surf = new Color(0xb9d7c8);

// Reserve the square core for world-aligned sites. The surrounding rows bend outward
// into an irregular coast. The perimeter is also used verbatim as a hole in the sea.
const core = 0.60;
function grid(steps: number, fixed: number[]) {
  const points = Array.from({ length: steps + 1 }, (_, i) => i * 2 / steps - 1);
  return [...new Set([...points, -core, core, -0.985, 0.985, ...fixed])].sort((a, b) => a - b);
}

export function makeOuterLand(site: Landmass) {
  const subdivisions = site.airfield ? 116 : 56;
  const columns = grid(subdivisions,
    site.airfield ? [(runwayWest - site.x) / site.width, (runwayEast - site.x) / site.width] : []);
  const rows = grid(subdivisions, site.airfield ? [(runwayNorth - site.z) / site.length, (runwaySouth - site.z) / site.length] : []);
  const positions: number[] = [];
  const colors: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  const color = new Color();

  for (const v of rows) for (const u of columns) {
    const radius = Math.max(Math.abs(u), Math.abs(v));
    const coast = Math.max(0, (radius - core) / (1 - core));
    let x = site.x + u * site.width;
    let z = site.z + v * site.length;
    if (coast > 0) {
      const angle = Math.atan2(v, u);
      const edge = 1 + 0.08 * Math.cos(3 * angle + site.phase) + 0.04 * Math.sin(5 * angle) +
        0.018 * Math.sin(9 * angle + site.phase);
      x = site.x + site.width * (u * core / radius * (1 - coast) + Math.cos(angle) * edge * coast);
      z = site.z + site.length * (v * core / radius * (1 - coast) + Math.sin(angle) * edge * coast);
    }
    const beach = smoothstep(0.62, 0.88, coast);
    const upland = outerUpland(x, z);
    const y = upland * (1 - beach) + seaLevel * smoothstep(0.72, 1, coast);
    positions.push(x, y, z);
    uv.push(x / 13, z / 13);

    const patch = 0.70 * terrainNoise(x / 125, z / 125) + 0.30 * terrainNoise(x / 37, z / 37);
    color.lerpColors(heath, grass, smoothstep(0.15, 0.85, patch));
    const slope = outerUpland(x + 5, z - 7) - upland;
    const rock = smoothstep(0.12, 0.53, Math.abs(slope) / Math.hypot(5, 7)) * smoothstep(6, 26, upland);
    color.lerp(shale, rock * 0.91);
    color.lerp(strata, rock * (0.12 + 0.28 * Math.sin(y * 0.46 + patch * 5) ** 2));

    if (site.airfield) {
      const verge = (1 - smoothstep(45, 107, Math.abs(x - runway.x))) *
        (1 - smoothstep(runway.length / 2, runway.length / 2 + 70, Math.abs(z - runway.z)));
      color.lerp(mownGrass, verge * (0.73 + 0.18 * Math.cos((x - runway.x) * 0.24)));
      const apron = (1 - smoothstep(59, 73, Math.abs(x - 420))) * (1 - smoothstep(62, 78, Math.abs(z - 129)));
      color.lerp(gravel, apron * 0.94);
      for (const { position: [targetX, , targetZ] } of outerTargets) {
        const clearing = 1 - smoothstep(0.72, 1, Math.hypot((x - targetX) / 74, (z - targetZ) / 58));
        color.lerp(mownGrass, clearing * 0.9);
        color.lerp(gravel, clearing * (0.34 + 0.2 * patch));
      }
    }
    color.multiplyScalar(1 + slope * 0.12);
    color.lerp(drySand, beach);
    color.lerp(wetSand, smoothstep(0.87, 0.97, coast) * 0.79);
    color.lerp(surf, smoothstep(0.973, 1, coast) * (0.62 + 0.3 * patch));
    colors.push(color.r, color.g, color.b);
  }

  const width = columns.length;
  const height = rows.length;
  const shoreline: Vector2[] = [];
  function markShore(column: number, row: number) {
    const i = 3 * (row * width + column);
    shoreline.push(new Vector2(positions[i], -positions[i + 2]));
  }
  for (let col = 0; col < width - 1; col++) markShore(col, 0);
  for (let row = 0; row < height - 1; row++) markShore(width - 1, row);
  for (let col = width - 1; col > 0; col--) markShore(col, height - 1);
  for (let row = height - 1; row > 0; row--) markShore(0, row);

  for (let row = 0; row < height - 1; row++) for (let col = 0; col < width - 1; col++) {
    const x = site.x + (columns[col] + columns[col + 1]) * site.width / 2;
    const z = site.z + (rows[row] + rows[row + 1]) * site.length / 2;
    if (site.airfield && x > runwayWest && x < runwayEast && z > runwayNorth && z < runwaySouth) continue;
    const i = row * width + col;
    // Keep the triangle diagonal along the radial bend at the corners of the square.
    if ((x - site.x) * (z - site.z) > 0) {
      indices.push(i, i + width, i + width + 1, i, i + width + 1, i + 1);
    } else {
      indices.push(i, i + width, i + 1, i + 1, i + width, i + width + 1);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  const mesh = new Mesh(geometry, base);
  mesh.name = site.name;
  return { mesh, shoreline };
}
