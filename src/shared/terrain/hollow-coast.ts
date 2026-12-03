import { smoothstep } from './shapes.ts';
import type { Point } from './shapes.ts';
import type { TerrainDefinition } from './index.ts';

// Hollow Coast, the Phase 9 theater (docs/phase-9-theater.md). This rebuilds the approved prototype height function
// (docs/theater/layout.py) in the 9.1 format. x is east and z is south, so north is -z. Heights are metres above the
// sea. The noise lattice differs from the prototype's, so peaks fall in different places; the authored features
// (the coast, the range, Kite Pass, the Gorge, the Slot, the Table, Hook Gully, Millbridge's basin, the airfields
// and pads) keep the layout's shapes and numbers.

/** The authored terrain area: 14 × 10 km. */
export const hollowCoastArea = { west: -7000, east: 7000, north: -5000, south: 5000 } as const;
export const hollowCoastCeiling = 1500;
/** The terrain mesh extends past the authored area to cover the coastal slopes. */
export const hollowCoastMargin = 1200;
/** The ground has reached the sea floor by this distance outside the authored area. */
export const hollowCoastSeaFloorOffset = 1100;
export const seaFloor = -18;

/** A smooth path through the control points, as the prototype's Catmull-Rom spline. */
export function catmull(points: readonly Point[], samples = 24): Point[] {
  const p = [points[0], ...points, points[points.length - 1]];
  const out: Point[] = [];
  for (let i = 1; i < p.length - 2; i++) {
    const [p0, p1, p2, p3] = [p[i - 1], p[i], p[i + 1], p[i + 2]];
    for (let s = 0; s < samples; s++) {
      const t = s / samples;
      const axis = (k: 0 | 1) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t +
        (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t ** 3);
      out.push([axis(0), axis(1)]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

export const longValleyPoints: readonly Point[] = [[-1250, 4150], [-900, 3000], [-350, 2100], [0, 1400], [250, 500],
  [-150, -500], [350, -1500], [300, -2400], [-100, -3300], [-350, -4300], [-300, -5100]];
export const slotPoints: readonly Point[] = [[3050, 2150], [3200, 1200], [3000, 300], [3250, -600], [3550, -1500],
  [3350, -2400], [3600, -3100], [3800, -3600]];
export const hookGullyPoints: readonly Point[] = [[1900, -700], [1400, 0], [800, 700], [300, 1250]];

/** z where the Gorge starts and ends, south to north. */
export const gorgeSpan = [700, -2700] as const;
export const gorgeDepth = 300;
const gorgeShoulder = 520, gorgeHalfWidth = 80, gorgeWall = 70;
export const table = { x: 1500, z: -3000, radius: 720, height: 360 } as const;
export const millbridge = { x: 0, z: 1400, radius: 480 } as const;
export const needles = { x: -4300, z: -2950, radius: 950 } as const;
export const kitePass = { x: -3500, z: -1250 } as const;

/**
 * Runways run north-south, as the runway contact check requires. Heights are the level ground under each. The apron
 * beside each runway is levelled too, for its hangars and helipad.
 */
export const hollowCoastRunways = {
  'Gull Field': { x: -4200, z: 3000, width: 45, length: 900, height: 14, friendly: true,
    apron: { x: -4115, z: 3000, width: 130, length: 520 } },
  'Ridge Strip': { x: 1700, z: 2650, width: 36, length: 620, height: 48, friendly: true,
    apron: { x: 1640, z: 2650, width: 110, length: 400 } },
  'North Field': { x: -1900, z: -4150, width: 40, length: 700, height: 128, friendly: false,
    apron: { x: -1900, z: -4150, width: 230, length: 520 } },
} as const;
/** Forward helipads: the level radius around each. The heights are this terrain's ground at each, levelled. */
export const hollowCoastPads = {
  'Pad Seven': { x: -750, z: 950, radius: 45, height: 203, friendly: true },
  'Watch Hill': { x: -2350, z: -850, radius: 40, height: 375, friendly: true },
} as const;

// A natural shelf above the Gorge road, wide enough to settle onto in the Kestrel.
export const gorgeLandingBench = { x: 200, z: -1000, radius: 46, height: 177 };

// --- Noise --------------------------------------------------------------------------------------------------------

// An integer hash lattice, so every JavaScript engine computes the same heights.
function lattice(i: number, j: number, seed: number) {
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ Math.imul(seed + 7, 0x3c6ef35f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 2147483647.5 - 1;
}

/** Smooth lattice noise in -1..1. */
export function valueNoise(x: number, z: number, cell: number, seed = 0) {
  const fx = x / cell, fz = z / cell;
  const ix = Math.floor(fx), iz = Math.floor(fz);
  let tx = fx - ix, tz = fz - iz;
  tx = tx * tx * (3 - 2 * tx);
  tz = tz * tz * (3 - 2 * tz);
  const a = lattice(ix, iz, seed), b = lattice(ix + 1, iz, seed);
  const c = lattice(ix, iz + 1, seed), d = lattice(ix + 1, iz + 1, seed);
  const top = a + (b - a) * tx;
  return top + (c + (d - c) * tx - top) * tz;
}

export function fbm(x: number, z: number, cell: number, octaves = 3, seed = 0) {
  let total = 0, weight = 1, norm = 0;
  for (let k = 0; k < octaves; k++) {
    total += weight * valueNoise(x, z, cell / 2 ** k, seed + k);
    norm += weight;
    weight *= 0.5;
  }
  return total / norm;
}

function ridged(x: number, z: number, cell: number, octaves: number, seed: number) {
  let total = 0, weight = 1, norm = 0;
  for (let k = 0; k < octaves; k++) {
    total += weight * (1 - Math.abs(valueNoise(x, z, cell / 2 ** k, seed + k)));
    norm += weight;
    weight *= 0.5;
  }
  return total / norm;
}

// --- Paths --------------------------------------------------------------------------------------------------------

/** Distance to a polyline, capped. A coarse grid lists the segments that can be nearer than the cap in each cell. */
export class PathDistance {
  readonly points: readonly Point[];
  private readonly segments: Float64Array;
  private readonly minX: number;
  private readonly minZ: number;
  private readonly columns: number;
  private readonly rows: number;
  private readonly starts: Int32Array;
  private readonly items: Int32Array;
  private readonly bounds: Float32Array;
  private static readonly cell = 160;
  readonly cap: number;

  constructor(points: readonly Point[], cap: number) {
    this.points = points;
    this.cap = cap;
    const count = points.length - 1;
    this.segments = new Float64Array(count * 5);
    for (let i = 0; i < count; i++) {
      const [ax, az] = points[i], dx = points[i + 1][0] - ax, dz = points[i + 1][1] - az;
      this.segments.set([ax, az, dx, dz, 1 / (dx * dx + dz * dz || 1)], i * 5);
    }
    const xs = points.map(([x]) => x), zs = points.map(([, z]) => z);
    const cell = PathDistance.cell;
    this.minX = Math.min(...xs) - cap;
    this.minZ = Math.min(...zs) - cap;
    this.columns = Math.ceil((Math.max(...xs) + cap - this.minX) / cell);
    this.rows = Math.ceil((Math.max(...zs) + cap - this.minZ) / cell);
    const lists: { index: number; bound: number }[][] = Array.from({ length: this.columns * this.rows }, () => []);
    const half = cell * Math.SQRT1_2, reach = cap + half;
    for (let i = 0; i < count; i++) {
      const [ax, az] = points[i], [bx, bz] = points[i + 1];
      const col0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - this.minX) / cell));
      const col1 = Math.min(this.columns - 1, Math.floor((Math.max(ax, bx) + reach - this.minX) / cell));
      const row0 = Math.max(0, Math.floor((Math.min(az, bz) - reach - this.minZ) / cell));
      const row1 = Math.min(this.rows - 1, Math.floor((Math.max(az, bz) + reach - this.minZ) / cell));
      for (let row = row0; row <= row1; row++) for (let col = col0; col <= col1; col++) {
        const d = this.segment(i, this.minX + (col + 0.5) * cell, this.minZ + (row + 0.5) * cell);
        if (d <= reach) lists[row * this.columns + col].push({ index: i, bound: Math.max(0, d - half) });
      }
    }
    for (const list of lists) list.sort((a, b) => a.bound - b.bound);
    this.starts = new Int32Array(lists.length + 1);
    lists.forEach((list, i) => { this.starts[i + 1] = this.starts[i] + list.length; });
    this.items = new Int32Array(this.starts[lists.length]);
    this.bounds = new Float32Array(this.starts[lists.length]);
    lists.forEach((list, i) => list.forEach(({ index, bound }, k) => {
      this.items[this.starts[i] + k] = index;
      this.bounds[this.starts[i] + k] = bound;
    }));
  }

  private segment(i: number, x: number, z: number) {
    const s = this.segments, o = i * 5;
    const t = Math.max(0, Math.min(1, ((x - s[o]) * s[o + 2] + (z - s[o + 1]) * s[o + 3]) * s[o + 4]));
    return Math.hypot(x - s[o] - t * s[o + 2], z - s[o + 1] - t * s[o + 3]);
  }

  /** The distance to the path, or the cap when it is at least that far. */
  distance(x: number, z: number) {
    const col = Math.floor((x - this.minX) / PathDistance.cell), row = Math.floor((z - this.minZ) / PathDistance.cell);
    if (col < 0 || row < 0 || col >= this.columns || row >= this.rows) return this.cap;
    const cell = row * this.columns + col;
    let best = this.cap;
    for (let k = this.starts[cell]; k < this.starts[cell + 1]; k++) {
      if (this.bounds[k] >= best) break;
      best = Math.min(best, this.segment(this.items[k], x, z));
    }
    return best;
  }
}

export const longValley = new PathDistance(catmull(longValleyPoints), 1400);
export const slot = new PathDistance(catmull(slotPoints), 1400);
export const hookGully = new PathDistance(catmull(hookGullyPoints), 400);

// --- Height function ----------------------------------------------------------------------------------------------

function interpolate(value: number, xs: readonly number[], ys: readonly number[]) {
  if (value <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) {
    if (value <= xs[i]) return ys[i - 1] + (ys[i] - ys[i - 1]) * (value - xs[i - 1]) / (xs[i] - xs[i - 1]);
  }
  return ys[ys.length - 1];
}

/** The river's height along the Long Valley, by z. */
export const valleyFloor = (z: number) => interpolate(-z, [-4200, -1400, 1500, 3000, 5200], [12, 55, 95, 115, 125]);
const slotFloor = (z: number) => interpolate(-z, [-2150, 3600], [70, 105]);
export const coastZ = (x: number) => 3950 + 260 * Math.sin(x / 1300) + 110 * Math.sin(x / 430 + 1);

function carve(h: number, d: number, floor: number, halfWidth: number, wall: number) {
  if (h <= floor) return h;
  return Math.min(h, floor + (h - floor) * smoothstep(halfWidth, halfWidth + wall, d));
}

function flatten(h: number, x: number, z: number, cx: number, cz: number, halfX: number, halfZ: number,
  height: number, margin: number) {
  const outside = Math.hypot(Math.max(Math.abs(x - cx) - halfX, 0), Math.max(Math.abs(z - cz) - halfZ, 0));
  if (outside >= margin) return h;
  const blend = 1 - smoothstep(0, margin, outside);
  return h * (1 - blend) + height * blend;
}

/** How far outside the authored terrain area a point lies, in metres. */
export function outsideArea(x: number, z: number) {
  const { west, east, north, south } = hollowCoastArea;
  return Math.hypot(Math.max(west - x, x - east, 0), Math.max(north - z, z - south, 0));
}

/** The ground and sea bed in metres, before the water surface. Negative under the sea. */
export function hollowCoastGround(x: number, z: number): number {
  const inland = coastZ(x) - z;
  const fall = smoothstep(150, hollowCoastSeaFloorOffset, outsideArea(x, z));
  if (inland < -160 || fall >= 1) return seaFloor;

  const plain = 6 + 55 * smoothstep(0, 2600, inland) + (18 + 22 * fbm(x, z, 900, 3, 11)) * smoothstep(0, 700, inland) +
    60 * Math.max(0, fbm(x, z, 1300, 3, 12) - 0.25) * smoothstep(0, 900, inland);
  const north = smoothstep(600, -2600, z);
  const base = north > 0 ? plain * (1 - north) + (125 + 45 * fbm(x, z, 1100, 3, 13)) * north : plain;

  let h = base;
  const ridgeZ = -1250 + 320 * Math.sin(x / 2100 + 0.5) + 380 * fbm(x, z, 2200, 3, 14);
  const across = (z - ridgeZ) / (1250 + 350 * fbm(x, z, 1700, 2, 15));
  if (Math.abs(across) < 1) {
    const bump = (1 - across * across) ** 1.6;
    const peaks = Math.min(1, Math.max(0.15, ridged(x, z, 1400, 4, 16) * 1.5 - 0.35));
    const amplitude = 860 * peaks * (1 - 0.7 * Math.exp(-(((x - kitePass.x) / 520) ** 2)));
    h += amplitude * bump + 70 * fbm(x, z, 260, 3, 17) * bump;
  }

  // The Slot mesa, then the Table.
  const dSlot = slot.distance(x, z);
  if (dSlot < slot.cap) {
    const edge = dSlot + 260 * fbm(x, z, 600, 3, 18);
    const rim = smoothstep(1100, 1020, edge);
    if (rim > 0) {
      const mesa = (330 + 14 * fbm(x, z, 400, 3, 19)) * rim * smoothstep(2350, 2100, z + 150 * fbm(x, z, 500, 2, 20));
      h = Math.max(h, mesa);
    }
  }
  const toTable = Math.hypot(x - table.x, z - table.z);
  if (toTable < table.radius + 200) {
    const dTable = toTable + 110 * fbm(x, z, 350, 3, 21);
    h = Math.max(h, (table.height + 6 * fbm(x, z, 200, 3, 22)) * smoothstep(table.radius + 60, table.radius, dTable));
  }

  const dGully = hookGully.distance(x, z);
  if (dGully < hookGully.cap) h = carve(h, dGully, 150, 110, 260);

  // Through the range the Long Valley is a wide shoulder at gorgeDepth above the river, raised where the range is low,
  // with the narrow inner gorge cut into it. Elsewhere it is a shallow valley that opens into Millbridge's basin.
  const dValley = longValley.distance(x, z);
  const floor = valleyFloor(z);
  let span = 0;
  if (dValley < longValley.cap && z < gorgeSpan[0] + 1100 && z > gorgeSpan[1] - 1100) {
    const zz = z + 350 * fbm(x, z, 700, 3, 24);
    span = smoothstep(gorgeSpan[0] + 700, gorgeSpan[0], zz) * smoothstep(gorgeSpan[1] - 700, gorgeSpan[1], zz);
  }
  if (span > 0) {
    const shoulder = floor + gorgeDepth + 14 * fbm(x, z, 260, 3, 23);
    const raised = Math.max(h, shoulder * smoothstep(1150, 750, dValley + 220 * fbm(x, z, 500, 3, 25)));
    h = h * (1 - span) + raised * span;
    const benched = shoulder + (h - shoulder) * smoothstep(gorgeShoulder, gorgeShoulder + 450, dValley);
    h = h * (1 - span) + Math.min(h, benched) * span;
  }
  if (dValley < 1100) {
    const basin = 150 + 420 * Math.exp(-((x - millbridge.x) ** 2 + (z - millbridge.z) ** 2) / 520 ** 2);
    h = carve(h, dValley, floor, basin * (1 - span) + gorgeHalfWidth * span, 230 * (1 - span) + gorgeWall * span);
    // The river channel, a few metres below the valley floor.
    h = carve(h, dValley, floor - 3, 7, 16);
  }
  if (dSlot < 160) h = carve(h, dSlot, slotFloor(z), 100, 55);

  for (const runway of Object.values(hollowCoastRunways)) {
    h = flatten(h, x, z, runway.x, runway.z, runway.width / 2 + 40, runway.length / 2 + 60, runway.height, 220);
    const { apron } = runway;
    h = flatten(h, x, z, apron.x, apron.z, apron.width / 2, apron.length / 2, runway.height, 120);
  }
  for (const pad of Object.values(hollowCoastPads)) {
    h = flatten(h, x, z, pad.x, pad.z, pad.radius, pad.radius, pad.height, 60);
  }

  const bench = gorgeLandingBench;
  h = flatten(h, x, z, bench.x, bench.z, bench.radius, bench.radius, bench.height, 32);

  const sea = smoothstep(-60, 160, -inland);
  h = h * (1 - sea) + seaFloor * sea;
  return h * (1 - fall) + seaFloor * fall;
}

/** The solid surface the simulation flies over: the ground, or the sea's surface at 0 m. */
export const hollowCoastTerrain: TerrainDefinition = {
  extent: hollowCoastArea.east + hollowCoastMargin, seaLevel: 0,
  elevation: (x, z) => Math.max(0, hollowCoastGround(x, z)),
};
