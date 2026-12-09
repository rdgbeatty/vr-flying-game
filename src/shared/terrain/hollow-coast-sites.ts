import { airstrip } from '../runway.ts';
import type { ServicePoint } from '../maps.ts';
import type { Point } from './shapes.ts';
import { gridSpacing, type Obstacle } from './index.ts';
import {
  catmull, coastZ, PathDistance, hollowCoastGround, hollowCoastPads, hollowCoastRunways, hollowCoastTerrain, hookGullyPoints, longValley, longValleyPoints,
  millbridge, needles, northBypass, northRoad, passRoad, valleyFloor,
} from './hollow-coast.ts';

// What stands on Hollow Coast: airfields, helipads, roads, the town, the Needles and the landmarks. Each solid is a
// 9.1 obstacle volume. The scenery draws exactly these volumes (tests/scenery.test.ts).

const samples = new Map<string, number>();
/** The bilinear ground under a point, as the simulation's 16 m grid samples it. */
function ground(x: number, z: number) {
  const left = Math.floor(x / gridSpacing) * gridSpacing, top = Math.floor(z / gridSpacing) * gridSpacing;
  const u = (x - left) / gridSpacing, v = (z - top) / gridSpacing;
  const h = (east: number, south: number) => {
    const key = `${east},${south}`;
    let y = samples.get(key);
    if (y === undefined) samples.set(key, y = Math.fround(hollowCoastTerrain.elevation(east, south)));
    return y;
  };
  const a = h(left, top), b = h(left + gridSpacing, top), c = h(left, top + gridSpacing);
  const d = h(left + gridSpacing, top + gridSpacing);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}

/** Lowest and highest ground under a rectangle, sampled every few metres. */
function footprint(x: number, z: number, width: number, length: number) {
  let low = Infinity, high = -Infinity;
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
    const y = ground(x + width * (i / 4 - 0.5), z + length * (j / 4 - 0.5));
    low = Math.min(low, y);
    high = Math.max(high, y);
  }
  return { low, high };
}

/** A deterministic value in 0..1 for an integer pair. */
function seeded(i: number, j: number) {
  let h = Math.imul(i + 0x51ed, 0x2c1b3c6d) ^ Math.imul(j + 0x2f17, 0x297a2d39);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

const round = (value: number) => Math.round(value * 100) / 100;

/** A box standing on the ground, sunk a little so it never floats over a slope. */
function building(id: string, x: number, z: number, width: number, length: number, height: number): Obstacle {
  const { low, high } = footprint(x, z, width, length);
  return { id, kind: 'box', x, z, width, length, bottom: round(low - 1.5), top: round(high + height) };
}

function column(id: string, x: number, z: number, radius: number, height: number): Obstacle {
  const { low, high } = footprint(x, z, radius * 2, radius * 2);
  return { id, kind: 'cylinder', x, z, radius, bottom: round(low - 2), top: round(high + height) };
}

// --- Airfields and helipads ---------------------------------------------------------------------------------------

/** Runway surfaces stand this far above the levelled ground, as on the islands. */
export const runwaySurface = airstrip.surface;
/** A helipad's deck stands this far above the levelled ground. */
export const padDeck = 0.3;

const runwayPoints = Object.entries(hollowCoastRunways).map(
  ([label, { x, z, width, length, height, friendly }]) => ({
    kind: 'runway', label, friendly, runway: { ...airstrip, x, z, width, length, surface: height + runwaySurface },
  } as const satisfies ServicePoint));

export const gullFieldRunway = runwayPoints[0].runway;
export const hollowCoastServicePoints: readonly ServicePoint[] = [
  ...runwayPoints,
  { kind: 'helipad', label: 'Gull Field helipad', x: -4110, z: 3160, size: 28, friendly: true },
  { kind: 'helipad', label: 'Ridge Strip helipad', x: 1625, z: 2790, size: 26, friendly: true },
  ...Object.entries(hollowCoastPads).map(([label, { x, z, friendly }]) =>
    ({ kind: 'helipad', label, x, z, size: 32, friendly } as const satisfies ServicePoint)),
];

// --- Roads and the river ------------------------------------------------------------------------------------------

export interface Road {
  name: string;
  /** Paved width in metres. */
  width: number;
  points: readonly Point[];
}

const valleyCourse = catmull(longValleyPoints);
const offset = (points: readonly Point[], dx: number): Point[] => points.map(([x, z]) => [x + dx, z]);
const valleyRoad = offset(valleyCourse, 40);
const gullyTrack = [...catmull(hookGullyPoints, 10), valleyRoad[77]];
const coastRoad = catmull([[-6500, 3300], [-4200, 3500], [-2300, 3600], [-1150, 3550], [300, 3300], [1700, 3050],
  [3000, 2500]], 10);

/** Millbridge's streets: a grid, broken where it meets the river except along the main street to the bridge. */
function streets(): Road[] {
  const out: Road[] = [];
  const reach = millbridge.radius - 30;
  const lines: { name: string; from: Point; to: Point; bridge: boolean }[] = [];
  for (let k = -7; k <= 7; k++) {
    const offsetX = k * 64, offsetZ = k * 64;
    const half = Math.sqrt(Math.max(0, reach * reach - offsetX * offsetX));
    if (k !== 0 && half > 60) {
      lines.push({ name: `Street ${k}`, from: [millbridge.x + offsetX, millbridge.z - half], to: [millbridge.x + offsetX, millbridge.z + half], bridge: false });
    }
    if (half > 60) {
      lines.push({ name: `Avenue ${k}`, from: [millbridge.x - half, millbridge.z + offsetZ], to: [millbridge.x + half, millbridge.z + offsetZ], bridge: k === 0 });
    }
  }
  for (const { name, from, to, bridge } of lines) {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    let run: Point[] = [];
    for (let s = 0; s <= length; s += 8) {
      const p: Point = [from[0] + (to[0] - from[0]) * s / length, from[1] + (to[1] - from[1]) * s / length];
      // Streets stay on the basin floor, off the river and the valley walls.
      const level = Math.abs(hollowCoastGround(p[0], p[1]) - valleyFloor(p[1])) < 9;
      if (level && (bridge || longValley.distance(p[0], p[1]) > 24)) run.push(p);
      else if (run.length) {
        if (run.length > 1) out.push({ name, width: 8, points: run });
        run = [];
      }
    }
    if (run.length > 1) out.push({ name, width: 8, points: run });
  }
  return out;
}

export const hollowCoastRoads: readonly Road[] = [
  { name: 'Coast Road', width: 9, points: coastRoad },
  { name: 'Valley Road', width: 8, points: valleyRoad },
  { name: 'Pass Road', width: 8, points: passRoad },
  { name: 'Pass Road link', width: 8, points: [passRoad[0], coastRoad[10]] },
  { name: 'North Road', width: 8, points: northRoad },
  { name: 'North Road bypass', width: 8, points: northBypass },
  { name: 'Gully Track', width: 5, points: gullyTrack },
  ...streets(),
];

/** The river runs down the Long Valley to the sea. */
export const hollowCoastRiver: { width: number; points: readonly Point[] } = { width: 16, points: valleyCourse };

function riverBank(side: number): Point[] {
  const { points, width } = hollowCoastRiver;
  return points.map(([x, z], index) => {
    const before = points[Math.max(0, index - 1)];
    const after = points[Math.min(points.length - 1, index + 1)];
    const dx = after[0] - before[0], dz = after[1] - before[1];
    const offset = side * width / (2 * Math.hypot(dx, dz));
    return [x - dz * offset, z + dx * offset];
  });
}

export const hollowCoastChart = {
  roads: hollowCoastRoads.map(road => road.points),
  water: [[...riverBank(1), ...riverBank(-1).reverse()]],
  towns: [{ label: 'Millbridge', x: millbridge.x, z: millbridge.z, outline: Array.from({ length: 48 }, (_, index): Point => {
    const angle = index * Math.PI / 24;
    return [millbridge.x + Math.cos(angle) * millbridge.radius, millbridge.z + Math.sin(angle) * millbridge.radius];
  }) }],
};

/** Paved areas beside the runways: aprons and the taxiway to them. */
export const hollowCoastAprons: readonly { x: number; z: number; width: number; length: number }[] = [
  { x: -4152, z: 2875, width: 66, length: 210 }, { x: -4147, z: 3110, width: 52, length: 120 },
  { x: 1652, z: 2650, width: 54, length: 250 },
  { x: -1945, z: -4180, width: 52, length: 300 }, { x: -1852, z: -4150, width: 50, length: 300 },
];

/** Where a road crosses the river, the point on the road nearest the river's course. */
function crossing(points: readonly Point[]) {
  let best = points[0], distance = Infinity;
  for (const p of points) {
    const d = longValley.distance(p[0], p[1]);
    if (d < distance) [best, distance] = [p, d];
  }
  return best;
}

// --- Solids -------------------------------------------------------------------------------------------------------

function town(): Obstacle[] {
  const out: Obstacle[] = [];
  const block = 64;
  const throughRoad = new PathDistance(valleyRoad, 40);
  const gully = new PathDistance(gullyTrack, 40);
  for (let i = -8; i < 8; i++) for (let j = -8; j < 8; j++) {
    // Blocks sit between the streets, which run every 64 m through the town centre.
    const cx = millbridge.x + (i + 0.5) * block, cz = millbridge.z + (j + 0.5) * block;
    const r = Math.hypot(cx - millbridge.x, cz - millbridge.z);
    if (r > millbridge.radius - 20 || seeded(i, j) < 0.15 + 0.55 * (r / millbridge.radius) ** 2) continue;
    const width = 14 + Math.round(26 * seeded(i + 40, j)), length = 14 + Math.round(26 * seeded(i, j + 40));
    const x = cx + (block - 14 - width) * (seeded(i + 80, j) - 0.5), z = cz + (block - 14 - length) * (seeded(i, j + 80) - 0.5);
    const halfDiagonal = Math.hypot(width, length) / 2;
    if (longValley.distance(x, z) < halfDiagonal + 22 || throughRoad.distance(x, z) < halfDiagonal + 5 ||
      gully.distance(x, z) < halfDiagonal + 5) continue;
    if (Math.hypot(x - waterTower.x, z - waterTower.z) < 30 + Math.max(width, length) / 2) continue;
    const { low, high } = footprint(x, z, width, length);
    if (high - low > 7) continue;
    const height = 10 + Math.round(30 * (1 - r / millbridge.radius) * (0.35 + 0.65 * seeded(i + 120, j + 120)));
    out.push(building(`millbridge-${i}-${j}`, round(x), round(z), width, length, height));
  }
  return out;
}

function pillars(): Obstacle[] {
  const out: Obstacle[] = [];
  const pass = passRoad;
  const nearRoad = (x: number, z: number) => Math.min(...pass.map(([px, pz]) => Math.hypot(x - px, z - pz)));
  for (let attempt = 0; attempt < 600 && out.length < 34; attempt++) {
    const angle = seeded(attempt, 1) * Math.PI * 2, distance = Math.sqrt(seeded(attempt, 2)) * needles.radius * 0.8;
    const x = Math.round(needles.x + Math.cos(angle) * distance), z = Math.round(needles.z + Math.sin(angle) * distance * 0.85);
    const radius = Math.round(9 + 15 * seeded(attempt, 3));
    if (Math.hypot(x - needles.x, z - needles.z) < 70 + radius) continue;
    if (nearRoad(x, z) < radius + 22) continue;
    if (out.some((o) => o.kind === 'cylinder' && Math.hypot(o.x - x, o.z - z) < o.radius + radius + 55)) continue;
    out.push(column(`needle-${out.length}`, x, z, radius, Math.round(60 + 100 * seeded(attempt, 4))));
  }
  return out;
}

/**
 * The friendly fields' beacon masts and windsocks, on each apron clear of the hangars, tower and helipad (ADR 67). North
 * Field, the enemy's, has neither. A windsock is scenery, not an obstacle: a pole and cloth that a wing would brush.
 */
export const airfieldBeacons = {
  'Gull Field': { x: -4078, z: 3010 },
  'Ridge Strip': { x: 1606, z: 2680 },
} as const;
export const airfieldWindsocks = {
  'Gull Field': { x: -4150, z: 3235 },
  'Ridge Strip': { x: 1664, z: 2835 },
} as const;

/** A row of flat-roofed hangars along z, their doors facing the runway. */
function hangars(prefix: string, x: number, zs: readonly number[], depth: number, width: number, height: number) {
  return zs.map((z, i) => building(`${prefix}-hangar-${i}`, x, z, depth, width, height));
}

function airfields(): Obstacle[] {
  const revetments = [-4280, -4200, -4120, -4040].flatMap((z, i) => [
    building(`north-field-revetment-${i}-back`, -1834, z, 4, 34, 5),
    building(`north-field-revetment-${i}-south`, -1850, z + 15, 30, 4, 4),
    building(`north-field-revetment-${i}-north`, -1850, z - 15, 30, 4, 4),
  ]);
  return [
    ...hangars('gull-field', -4134, [2800, 2850, 2900], 32, 40, 13),
    building('gull-field-tower', -4140, 3030, 9, 9, 19),
    column('gull-field-beacon', airfieldBeacons['Gull Field'].x, airfieldBeacons['Gull Field'].z, 1, 24),
    ...hangars('ridge-strip', 1646, [2560, 2606], 28, 38, 11),
    building('ridge-strip-hut', 1652, 2720, 10, 14, 5),
    column('ridge-strip-beacon', airfieldBeacons['Ridge Strip'].x, airfieldBeacons['Ridge Strip'].z, 1, 24),
    ...hangars('north-field', -1952, [-4300, -4250, -4200, -4150], 28, 40, 12),
    building('north-field-tower', -1950, -3990, 9, 9, 18),
    ...revetments,
    building('pad-seven-hut', -750 + 32, 950 - 24, 7, 9, 4),
    building('watch-hill-hut', -2350 - 28, -850 + 22, 7, 9, 4),
  ];
}

export const waterTower = { x: 236, z: 1206 } as const;
/** Radio masts on the passes: Kite Pass, the Gorge's west shoulder and the head of Hook Gully. */
export const radioMasts: readonly { name: string; x: number; z: number }[] = [
  { name: 'Kite Pass', x: -3420, z: -1700 },
  { name: 'Gorge', x: -480, z: -1150 },
  { name: 'Hook Gully', x: 2000, z: -1000 },
];
/** The lighthouse stands on the headland of Hollow Sound where the coast reaches furthest south. */
export const lighthouse = (() => {
  let x = 1500;
  for (let east = 1500; east <= 6000; east += 10) if (coastZ(east) > coastZ(x)) x = east;
  return { x, z: Math.round(coastZ(x) - 75) };
})();

function landmarks(): Obstacle[] {
  const out: Obstacle[] = [];
  for (const mast of radioMasts) {
    const id = `mast-${mast.name.toLowerCase().replace(/ /g, '-')}`;
    const hut = building(`${id}-hut`, mast.x, mast.z, 8, 8, 4);
    out.push(hut, { id, kind: 'cylinder', x: mast.x, z: mast.z, radius: 1.4, bottom: hut.top, top: round(hut.top + 64) });
  }
  const tower = column('lighthouse', lighthouse.x, lighthouse.z, 6, 34);
  out.push(tower,
    { id: 'lighthouse-gallery', kind: 'cylinder', x: lighthouse.x, z: lighthouse.z, radius: 7.2, bottom: tower.top, top: round(tower.top + 1.6) },
    { id: 'lighthouse-lantern', kind: 'cylinder', x: lighthouse.x, z: lighthouse.z, radius: 4.4, bottom: round(tower.top + 1.6), top: round(tower.top + 8) });
  const stand = column('water-tower-stand', waterTower.x, waterTower.z, 1.8, 24);
  out.push(stand,
    { id: 'water-tower-tank', kind: 'cylinder', x: waterTower.x, z: waterTower.z, radius: 8, bottom: stand.top, top: round(stand.top + 11) });
  return out;
}

/** Covered bridges where the main street and the North Road cross the river, and the Coast Road's open bridge. */
export const hollowCoastBridges = (() => {
  const main = crossing(Array.from({ length: 31 }, (_, i): Point => [millbridge.x - 60 + i * 4, millbridge.z]));
  const north = crossing(northRoad);
  const coast = crossing(coastRoad);
  return [
    { name: 'Millbridge', x: main[0], z: main[1], width: 46, length: 10, covered: true },
    { name: 'North Road', x: north[0], z: north[1], width: 46, length: 18, covered: true },
    { name: 'Coast Road', x: coast[0], z: coast[1], width: 40, length: 11, covered: false },
  ].map((bridge) => ({ ...bridge, x: Math.round(bridge.x), z: Math.round(bridge.z) }));
})();

function bridges(): Obstacle[] {
  return hollowCoastBridges.flatMap(({ name, x, z, width, length, covered }): Obstacle[] => {
    const { low, high } = footprint(x, z, width, length);
    const id = `bridge-${name.toLowerCase().replace(/ /g, '-')}`;
    const structure = { id, kind: 'box' as const, x, z, width, length, bottom: round(low - 1), top: round(high + 1.2) };
    if (!covered) return [structure];
    // Roof and side walls leave the roadway open at truck height, including at either mouth.
    const roof = { ...structure, bottom: round(high + 6), top: round(high + 8) };
    const walls = [-1, 1].map(side => ({ ...structure, id: `${id}-wall-${side}`, z: z + side * (length / 2 - 0.35),
      length: 0.7, top: roof.bottom }));
    return [roof, ...walls];
  });
}

function outposts(): Obstacle[] {
  return [
    building('fort-lowen-0', -640, 2420, 12, 22, 6), building('fort-lowen-1', -570, 2470, 18, 10, 5),
    building('fort-lowen-2', -600, 2500, 8, 8, 9),
    building('camp-ferris-0', -150, -690, 10, 16, 5), building('camp-ferris-1', -65, -615, 14, 9, 5),
  ];
}

export const hollowCoastObstacles: readonly Obstacle[] = [
  ...town(), ...pillars(), ...airfields(), ...landmarks(), ...bridges(), ...outposts(),
];
