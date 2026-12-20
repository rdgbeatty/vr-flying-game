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
const gorgeShoulder = 520;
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
export const gorgeLandingBench = { x: 244, z: -1000, radius: 46, height: 177 };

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
      const d = this.segment(this.items[k], x, z);
      if (d < best) {
        best = d;
        this.nearest = this.items[k];
      }
    }
    return best;
  }

  /** After `distance` returns less than the cap: the nearest segment's index, and how far along it the point lies. */
  nearest = 0;
  along(x: number, z: number) {
    const s = this.segments, o = this.nearest * 5;
    return Math.max(0, Math.min(1, ((x - s[o]) * s[o + 2] + (z - s[o + 1]) * s[o + 3]) * s[o + 4]));
  }
}

// Let the river wander across its floodplain. Keep the crossings, town and depot tied to the authored course.
const valleyAxis = catmull(longValleyPoints);
export const longValley = new PathDistance(valleyAxis.map(([x, z]): Point => {
  const room = smoothstep(40, 360, Math.min(Math.abs(z - 3540), Math.abs(z - 1400), Math.abs(z + 1800), Math.abs(z + 3950)));
  const swing = 18 + 30 * smoothstep(700, 1100, z);
  return [x + room * swing * fbm(x, z, 210, 3, 30), z];
}), 1400);
export const slot = new PathDistance(catmull(slotPoints), 1400);
export const hookGully = new PathDistance(catmull(hookGullyPoints), 400);

// The North Road runs from North Field east past the north side of the Table, then through a side canyon in the Slot
// mesa to the relay in the Slot's bowl. The Pass Road climbs from Gull Field through Kite Pass to North Field.
export const northRoad = catmull([[-1870, -4160], [-300, -3950], [900, -3780], [1600, -4120], [2350, -4020],
  [2900, -3820], [3350, -3740], [3800, -3600]], 10);
export const passRoad = catmull([[-4100, 2600], [-3700, 1500], [-3500, 300], [-3500, -1250], [-3700, -2300],
  [-4300, -2950], [-3300, -3700], [-1950, -4100]], 10);
// The North Road bypass reaches the west gate of North Field by the eastern edge of the Needles.
export const northBypass: readonly Point[] = [northRoad[4], [-1640, -3860], [-1850, -3680], [-2120, -3670], [-2460, -3750], [-3330, -3680],
  [-3690, -3460], ...passRoad.slice(58, 68), [-2140, -4100]];

export const coastRoad = catmull([[-6500, 3300], [-4200, 3500], [-2300, 3600], [-1150, 3550], [300, 3300], [1700, 3050],
  [3000, 2500]], 10);
// The Valley Road starts on the east bank at the Coast Road junction. It takes gentler bends than the water.
export const valleyRoad: Point[] = [coastRoad[31], ...valleyAxis.slice(15).map(([x, z], i): Point =>
  [Math.max(x + 42, longValley.points[i + 15][0] + 36), z])];
export const gullyTrack = [...catmull(hookGullyPoints, 10), valleyRoad[63]];
export const passLink = catmull([passRoad[0], [-4050, 2690], [-4010, 2900], [-4010, 3290], coastRoad[11]], 6);
export const gullLink: readonly Point[] = [passLink[15], [-4050, 3094], [-4122, 3094]];
export const ridgeLink = catmull([coastRoad[49], [1550, 2820], [1560, 2690], [1628, 2680]], 6);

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
/** Half-width in metres, shared by the channel, moving map and surface mask. */
export function riverHalfWidth(z: number) {
  return 10 + 4 * valueNoise(0, z, 170, 41) + 2 * valueNoise(0, z, 65, 42) +
    3 * smoothstep(750, 2000, z) + 16 * smoothstep(3540, 3650, z);
}
const slotFloor = (z: number) => interpolate(-z, [-2150, 3600], [70, 105]);
export const coastZ = (x: number) => 3950 + 260 * Math.sin(x / 1300) + 110 * Math.sin(x / 430 + 1);

function carve(h: number, d: number, floor: number, halfWidth: number, wall: number) {
  if (h <= floor) return h;
  return Math.min(h, floor + (h - floor) * smoothstep(halfWidth, halfWidth + wall, d));
}

// Loose rock spreads out at the foot, steeper exposed faces break at a ledge, and the rim rolls back
// into the upland. Sample the two banks independently so the spurs and recesses do not mirror one another.
function canyon(x: number, z: number, h: number, d: number, floor: number, width: number) {
  if (d > 380 || h <= floor) return h;
  const spur = fbm(x, z, 245, 3, 31);
  const toe = width + 30 * spur;
  // Hard rock at the depot narrows the Gorge, keeping its approaches sheltered from a cross-valley pass.
  const narrows = smoothstep(560, 40, Math.abs(z + 1800)) * smoothstep(1000, 600, Math.abs(x - 380));
  const run = (d - toe) * (1 + 0.95 * narrows);
  floor = Math.min(h, floor + 3 * smoothstep(30, toe, d) * (1 + spur));
  if (run <= 0) return floor;
  const face = run + smoothstep(0, 50, run) * (38 * fbm(x, z, 135, 3, 32) + 10 * valueNoise(x, z, 42, 33));
  const talus = smoothstep(0, 68, run);
  const lower = smoothstep(24, 82, face);
  const upper = smoothstep(72, 135, face + 32 * valueNoise(x, z, 185, 34));
  const rim = smoothstep(88, 195, face);
  return floor + (h - floor) * (0.13 * talus + 0.39 * lower + 0.3 * upper + 0.18 * rim);
}

const fields = Object.values(hollowCoastRunways);
const clearings = [...Object.values(hollowCoastPads), gorgeLandingBench];

/** Distance beyond the combined runway safety area and apron, including a grid cell under the apron edges. */
function fieldDistance(x: number, z: number, field: typeof fields[number]) {
  const { apron } = field;
  return Math.min(
    Math.hypot(Math.max(0, Math.abs(x - field.x) - field.width / 2 - 40), Math.max(0, Math.abs(z - field.z) - field.length / 2 - 60)),
    Math.hypot(Math.max(0, Math.abs(x - apron.x) - apron.width / 2), Math.max(0, Math.abs(z - apron.z) - apron.length / 2)) - 16,
  );
}

/** How far outside the authored terrain area a point lies, in metres. */
export function outsideArea(x: number, z: number) {
  const { west, east, north, south } = hollowCoastArea;
  return Math.hypot(Math.max(west - x, x - east, 0), Math.max(north - z, z - south, 0));
}

/** The ground and sea bed in metres, before the water surface. Negative under the sea. */
export function hollowCoastGround(x: number, z: number): number {
  return ground(x, z, roadBeds.length);
}

/** The ground before the roads are graded into it: the mesa's rim, for example, without the North Road's canyon. */
export function hollowCoastLandform(x: number, z: number): number {
  return ground(x, z, 0);
}

/** The ground with the first `graded` road beds cut into it. */
function ground(x: number, z: number, graded: number): number {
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
      const mesa = (330 + 52 * fbm(x, z, 400, 4, 19)) * rim * smoothstep(2350, 2100, z + 150 * fbm(x, z, 500, 2, 20));
      h = Math.max(h, mesa);
    }
  }
  const toTable = Math.hypot(x - table.x, z - table.z);
  if (toTable < table.radius + 200) {
    const dTable = toTable + 110 * fbm(x, z, 350, 3, 21);
    h = Math.max(h, (table.height + 6 * fbm(x, z, 200, 3, 22)) * smoothstep(table.radius + 60, table.radius, dTable));
  }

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
    const shoulder = floor + gorgeDepth + 72 * fbm(x, z, 320, 4, 23) + 26 * valueNoise(x, z, 80, 35);
    const raised = Math.max(h, shoulder * smoothstep(1150, 750, dValley + 220 * fbm(x, z, 500, 3, 25)));
    h = h * (1 - span) + raised * span;
    const benched = shoulder + (h - shoulder) * smoothstep(gorgeShoulder, gorgeShoulder + 450, dValley);
    h = h * (1 - span) + Math.min(h, benched) * span;
  }
  if (dValley < 1100) {
    const basin = 130 + 65 * fbm(x, z, 330, 3, 36) + 420 * Math.exp(-((x - millbridge.x) ** 2 + (z - millbridge.z) ** 2) / 520 ** 2);
    const valley = carve(h, dValley, floor, basin, 280);
    h = valley + span * (canyon(x, z, h, dValley, floor, 73) - valley);
    // Fill low spots in the headwaters so the river can drain south, then cut its bed and banks.
    if (z < -3000 && dValley < 160) h = Math.max(h, floor * smoothstep(160, 45, dValley));
    if (dValley < 70) h = carve(h, dValley, Math.min(floor, h) - 1.5, riverHalfWidth(z), 21 + 11 * valueNoise(x, z, 130, 37));
  }
  h = canyon(x, z, h, dSlot, slotFloor(z), 87);

  // Cut the tributary through the raised shoulder too, descending continuously into Millbridge.
  const dGully = hookGully.distance(x, z);
  if (dGully < hookGully.cap) {
    const bed = 57 + 93 * smoothstep(1250, -700, z);
    h = carve(h, dGully, bed, 65 + 36 * fbm(x, z, 200, 3, 38), 275);
  }

  let paved = 0;
  for (const field of fields) {
    if (Math.abs(x - field.x) > 600 || Math.abs(z - field.z) > 950) continue;
    const d = fieldDistance(x, z, field);
    // A common terrace for runways and hangars. Longer fills carry the grade into the hillside.
    const run = Math.min(400, 210 + 3 * Math.abs(h - field.height) + 55 * valueNoise(x, z, 240, 39));
    h = field.height + (h - field.height) * smoothstep(0, run, d);
    paved = 1 - smoothstep(0, 35, d);
  }
  for (const pad of clearings) {
    const d = Math.hypot(x - pad.x, z - pad.z) - pad.radius - 8;
    if (d < 160) {
      const run = 105 + 40 * fbm(x, z, 170, 2, 40);
      const bank = pad === gorgeLandingBench ? smoothstep(58, 90, dValley) : 1;
      h += (pad.height - h) * (1 - smoothstep(0, run, d)) * bank;
      paved = Math.max(paved, 1 - smoothstep(0, 28, d));
    }
  }

  if (graded) {
    for (let i = 0; i < graded; i++) h = roadBeds[i].grade(h, x, z, paved, dValley);
  }

  const sea = smoothstep(-60, 160, -inland);
  h = h * (1 - sea) + seaFloor * sea;
  return h * (1 - fall) + seaFloor * fall;
}

// --- Road beds ----------------------------------------------------------------------------------------------------

/**
 * A road graded into the ground. The bed follows the ground's long-wavelength shape but never climbs steeper than
 * `maxGrade`: rises are cut, so a road through high ground runs in a cutting or a side canyon, and short dips are filled.
 * Beside the bed the ground blends back over a distance that grows with the depth of the cut or fill. The river keeps
 * its channel where a road bridges it.
 */
class RoadBed {
  private readonly path: PathDistance;
  private readonly heights: Float64Array;
  private readonly halfWidth: number;

  /** `graded`: the road beds already cut, which this one meets at their level. */
  constructor(points: readonly Point[], halfWidth: number, maxGrade: number, graded: number, reach = 230) {
    this.halfWidth = halfWidth;
    const dense: Point[] = [points[0]];
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1], [bx, bz] = points[i];
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / roadStep));
      for (let k = 1; k <= steps; k++) dense.push([ax + (bx - ax) * k / steps, az + (bz - az) * k / steps]);
    }
    this.path = new PathDistance(dense, reach);
    const lengths = dense.map((p, i) => i ? Math.hypot(p[0] - dense[i - 1][0], p[1] - dense[i - 1][1]) : 0);
    const cut = (heights: number[]) => {
      for (let i = 1; i < heights.length; i++) heights[i] = Math.min(heights[i], heights[i - 1] + maxGrade * lengths[i]);
      for (let i = heights.length - 2; i >= 0; i--) heights[i] = Math.min(heights[i], heights[i + 1] + maxGrade * lengths[i + 1]);
      return heights;
    };
    // Cut through high ground, then average out bumps and dips shorter than a few hundred metres. The window narrows
    // towards each end, so the road meets an airfield or another road at its level.
    const raw = cut(dense.map(([x, z]) => Math.max(0, ground(x, z, graded))));
    const window = Math.round(200 / roadStep);
    const heights = cut(raw.map((_, i) => {
      const w = Math.min(window, i, raw.length - 1 - i);
      let sum = 0, count = 0;
      for (let k = i - w; k <= i + w; k++) { sum += raw[k]; count++; }
      return sum / count;
    }));
    // On an airfield the road keeps the levelled ground and leaves it on an embankment no steeper than the road.
    dense.forEach(([x, z], i) => {
      for (const field of fields) if (fieldDistance(x, z, field) <= 0) heights[i] = field.height;
    });
    for (let i = 1; i < heights.length; i++) heights[i] = Math.max(heights[i], heights[i - 1] - maxGrade * lengths[i]);
    for (let i = heights.length - 2; i >= 0; i--) heights[i] = Math.max(heights[i], heights[i + 1] - maxGrade * lengths[i + 1]);
    this.heights = Float64Array.from(heights);
  }

  grade(h: number, x: number, z: number, paved: number, river: number) {
    const d = this.path.distance(x, z);
    if (d >= this.path.cap) return h;
    const i = this.path.nearest, t = this.path.along(x, z);
    const bed = this.heights[i] + (this.heights[i + 1] - this.heights[i]) * t;
    const blend = smoothstep(this.halfWidth, Math.min(this.path.cap, this.halfWidth + 45 + 0.8 * Math.abs(h - bed)), d) +
      (1 - smoothstep(10, 27, river)) + paved;
    return blend >= 1 ? h : bed + (h - bed) * blend;
  }
}

const roadStep = 10;
const roadBeds: RoadBed[] = [];
for (const road of [northRoad, northBypass, passRoad, coastRoad, passLink, ridgeLink, gullyTrack]) {
  roadBeds.push(new RoadBed(road, 23, 0.06, roadBeds.length));
}

// Keep the narrow riverside shelf clear of the cliff above it.
roadBeds.push(new RoadBed(valleyRoad, 27, 0.06, roadBeds.length, 64));

/** The solid surface the simulation flies over: the ground, or the sea's surface at 0 m. */
export const hollowCoastTerrain: TerrainDefinition = {
  triangulated: true,
  extent: hollowCoastArea.east + hollowCoastMargin, seaLevel: 0,
  elevation: (x, z) => Math.max(0, hollowCoastGround(x, z)),
};
