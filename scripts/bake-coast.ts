// Paints Hollow Coast's ground for the look in ADR 87 and writes what the game ships in `public/coast/`:
//
//   ground.ktx2  the ground's colour at 4 m, with the height near sea level in its alpha
//   light.ktx2   at 8 m: the surface normal's x and z, how much sun reaches the spot, and how open it is to the sky
//   cover.ktx2   at 8 m: woodland (red) and planted rows (green)
//   trees.bin    every tree, 8 bytes each (see `src/look/coast-trees.ts`)
//
// Run `npm run bake:coast` after changing Hollow Coast's terrain, roads, sites, obstacles, this palette or the sun.
// It takes well under a minute on a desktop computer. Heights and paths come from the functions the simulation uses.
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { smoothstep } from '../src/shared/terrain/shapes.ts';
import {
  coastZ, fbm, gorgeLandingBench, hollowCoastGround, hollowCoastPads, hollowCoastRunways, longValley, millbridge, outsideArea, PathDistance,
  riverHalfWidth, slot, table, valleyFloor, valueNoise,
} from '../src/shared/terrain/hollow-coast.ts';
import {
  hollowCoastAprons, hollowCoastObstacles, hollowCoastRoads, hollowCoastServicePoints,
} from '../src/shared/terrain/hollow-coast-sites.ts';
import { maps } from '../src/shared/maps.ts';
import { missions, type MissionDefinition } from '../src/shared/missions/catalog.ts';
import { coastRegion, seaRange } from '../src/look/coast-region.ts';
import { packTrees, type CoastTree } from '../src/look/coast-trees.ts';

const { west, north, width, length } = coastRegion;
/** The light and height grids: 8 m. */
const HS = 8, HW = width / HS, HH = length / HS;
/** The colour grid: 4 m. */
const CS = 4, CW = width / CS, CH = length / CS;
/** Trees stand on a jittered 11 m grid. */
const treeStep = 11;

type RGB = [number, number, number];
const c = (hex: number): RGB => [hex >> 16, (hex >> 8) & 255, hex & 255];
const palette = {
  grass: c(0x6f8455), meadow: c(0x8d9a64), pasture: c(0x7b915e), wheat: c(0xd9b45c), barley: c(0xd8cb7e),
  plough: c(0x90705c), crop: c(0x5f7d50), forest: c(0x38522f), scrub: c(0xa19a5c), rock: c(0x9b8b78),
  paleRock: c(0xcdbfa8), cliff: c(0x9a7d63), canyon: c(0xc9a270), sand: c(0xf0dcaa), wetSand: c(0xc9b27e),
  reeds: c(0x5f7f4c), town: c(0xa99f86), turf: c(0x7f9259), shallow: c(0x7fdcc8), sea: c(0x2aa3b0), deep: c(0x14618c),
  weed: c(0x1f7f86),
};
const treeShade = 0.55;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (a: RGB, b: RGB, t: number): RGB => t <= 0 ? a : [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const byte = (v: number) => v < 0 ? 0 : v > 255 ? 255 : v;
function hash(i: number, j: number, seed = 0) {
  let h = Math.imul(i | 0, 0x27d4eb2d) ^ Math.imul(j | 0, 0x165667b1) ^ Math.imul(seed + 11, 0x3c6ef35f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

// --- What covers the ground -----------------------------------------------------------------------------------------

/** Farmland: districts with their own bearing, each split into irregular fields. */
const field = { edge: 0, crop: 0, seed: 0, u: 0, v: 0 };
function fieldAt(x: number, z: number) {
  const district = 780;
  const ci = Math.floor(x / district), cj = Math.floor(z / district);
  let nearest = 1e9, second = 1e9, bi = 0, bj = 0, px = 0, pz = 0, qx = 0, qz = 0;
  for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
    const sx = (i + 0.15 + 0.7 * hash(i, j, 1)) * district, sz = (j + 0.15 + 0.7 * hash(i, j, 2)) * district;
    const d = (sx - x) ** 2 + (sz - z) ** 2;
    if (d < nearest) {
      second = nearest; qx = px; qz = pz;
      nearest = d; bi = i; bj = j; px = sx; pz = sz;
    } else if (d < second) { second = d; qx = sx; qz = sz; }
  }
  const border = (second - nearest) / (2 * Math.hypot(qx - px, qz - pz));
  const angle = (hash(bi, bj, 3) - 0.5) * 1.5, cos = Math.cos(angle), sin = Math.sin(angle);
  const u = (x - px) * cos + (z - pz) * sin, v = -(x - px) * sin + (z - pz) * cos;
  const across = 620, along = 500;
  const gi = Math.floor(u / across), gj = Math.floor(v / along);
  let u0 = gi * across, u1 = u0 + across, v0 = gj * along, v1 = v0 + along, id = 1;
  const seed = Math.floor(hash(bi * 31 + gi, bj * 17 + gj, 4) * 1e6);
  for (let k = 0; k < 4; k++) {
    const w = u1 - u0, l = v1 - v0;
    if (k > 0 && hash(id, seed, 5) < 0.4) break;
    const cut = 0.33 + 0.34 * hash(id, seed, 6);
    if (w > l) {
      const m = u0 + w * cut;
      if (u < m) { u1 = m; id *= 2; } else { u0 = m; id = id * 2 + 1; }
    } else {
      const m = v0 + l * cut;
      if (v < m) { v1 = m; id *= 2; } else { v0 = m; id = id * 2 + 1; }
    }
  }
  field.edge = Math.min(border, u - u0, u1 - u, v - v0, v1 - v);
  field.seed = hash(id, seed, 7);
  field.crop = hash(id, seed, 8);
  field.u = u;
  field.v = v;
  return field;
}

const roads = hollowCoastRoads.map((r) => ({ path: new PathDistance(r.points, 40), half: r.width / 2 }));
/** Metres to the nearest road or paving, negative on it. The game paints the same paving in `hollow-coast-ground.ts`. */
function roadDistance(x: number, z: number) {
  let d = 40;
  for (const { path, half } of roads) d = Math.min(d, path.distance(x, z) - half);
  const rect = (cx: number, cz: number, w: number, l: number) => {
    const qx = Math.abs(x - cx) - w / 2, qz = Math.abs(z - cz) - l / 2;
    d = Math.min(d, Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0));
  };
  for (const a of hollowCoastAprons) if (Math.abs(x - a.x) < 400 && Math.abs(z - a.z) < 400) rect(a.x, a.z, a.width, a.length);
  rect(-4177, 3064, 30, 18);
  rect(-4177, 3156, 30, 18);
  rect(-4140, 3015, 13, 82);
  for (const p of hollowCoastServicePoints) {
    if (p.kind === 'runway') {
      if (Math.abs(x - p.runway.x) < 200) rect(p.runway.x, p.runway.z, p.runway.width + 6, p.runway.length + 6);
    } else d = Math.min(d, Math.hypot(x - p.x, z - p.z) - p.size / 2 - 4);
  }
  return d;
}

const airfields = Object.values(hollowCoastRunways), pads = Object.values(hollowCoastPads);
/** Mown grass round each strip, apron and pad. */
function clearing(x: number, z: number) {
  for (const f of airfields) {
    const dx = Math.abs(x - f.x), dz = Math.abs(z - f.z);
    if (dx > 320 || dz > f.length / 2 + 220) continue;
    const a = f.apron;
    const strip = Math.max(dx - f.width / 2 - 46, dz - f.length / 2 - 75);
    const apron = Math.max(Math.abs(x - a.x) - a.width / 2 - 15, Math.abs(z - a.z) - a.length / 2 - 15);
    return 1 - smoothstep(10, 34, Math.min(strip, apron) + 10 * valueNoise(x, z, 92, 73));
  }
  for (const p of pads) if (Math.abs(x - p.x) < 110 && Math.abs(z - p.z) < 110) {
    return 1 - smoothstep(p.radius, p.radius + 24, Math.hypot(x - p.x, z - p.z));
  }
  return 0;
}

/** Open ground round everything the missions place on land, so no tree hides a target, a convoy or a landing zone. */
const open = { spots: [] as { x: number; z: number; radius: number }[], paths: [] as PathDistance[] };
for (const { theater } of Object.values(missions) as readonly MissionDefinition[]) {
  if (!theater) continue;
  const routes = new Set<string>();
  for (const { kind, behavior, position: [x, , z] } of theater.units) {
    if (kind === 'air') continue;
    if (behavior.kind === 'route' || behavior.kind === 'mobile') routes.add(behavior.route);
    else open.spots.push({ x, z, radius: 28 });
  }
  for (const { position: [x, , z], route } of Object.values(theater.assets ?? {})) {
    if (route) routes.add(route.route);
    else open.spots.push({ x, z, radius: 45 });
  }
  for (const { center: [x, y, z], radius } of Object.values(theater.zones)) {
    if (y < hollowCoastGround(x, z) + 60) open.spots.push({ x, z, radius: Math.min(60, radius) });
  }
  for (const name of routes) open.paths.push(new PathDistance(theater.routes[name].map(([x, , z]) => [x, z] as const), 20));
}
open.spots.push({ x: gorgeLandingBench.x, z: gorgeLandingBench.z, radius: gorgeLandingBench.radius + 12 });
const keptOpen = (x: number, z: number) => open.spots.some((spot) => Math.hypot(x - spot.x, z - spot.z) < spot.radius) ||
  open.paths.some((path) => path.distance(x, z) < 12);

const site = { inland: 0, farm: 0, forest: 0, river: 0, road: 0, mown: 0, town: 0, hedge: 0, low: 0 };
type Site = typeof site;
function survey(x: number, z: number, ground: number, slope: number) {
  const inland = site.inland = coastZ(x) - z;
  const toRiver = longValley.distance(x, z);
  site.river = toRiver < 400 ? toRiver - riverHalfWidth(z) : 400;
  site.road = roadDistance(x, z);
  site.mown = clearing(x, z);
  const toTown = Math.hypot(x - millbridge.x, z - millbridge.z);
  site.town = 1 - smoothstep(millbridge.radius - 90, millbridge.radius - 20, toTown + 40 * valueNoise(x, z, 70, 12));
  site.low = toRiver < 260 ? 1 - smoothstep(valleyFloor(z) + 8, valleyFloor(z) + 30, ground) : 0;
  const rough = fbm(x, z, 700, 2, 77);
  const plain = smoothstep(150, 230, inland) * (1 - smoothstep(2300, 2900, inland + 500 * rough));
  const upland = smoothstep(-2700, -3100, z + 260 * rough) * (rough > -0.35 ? 1 : 0) * (slot.distance(x, z) > 900 ? 1 : 0);
  const farm = Math.max(plain, upland) * (1 - smoothstep(0.10, 0.16, slope)) * (1 - smoothstep(170, 200, ground)) *
    (1 - site.town) * (toRiver < 260 ? smoothstep(34, 60, site.river + 14 * rough) : 1);
  site.farm = farm > 0.5 ? 1 : 0;
  const f = fieldAt(x, z);
  let forest = fbm(x, z, 520, 3, 32) + 0.32 * fbm(x, z, 120, 2, 91) - 0.03;
  forest = Math.min(forest, (ground - 62 - 30 * rough) / 60, (505 + 90 * rough - ground) / 90);
  if (site.farm) forest = f.crop > 0.94 ? Math.min(f.edge / 20, 0.5) : -1;
  // Trees along the river, thick on the bends.
  const bank = site.river > 5 && site.river < 34 && z < 3500 ? 0.35 * valueNoise(x, z, 95, 64) + 0.16 : -1;
  forest = Math.max(forest, bank);
  if (site.mown > 0.02 || site.road < 11 || site.town > 0.1 || site.river < 5 || slope > 0.85 || ground < 7 || inland < 130) forest = -1;
  if (slot.distance(x, z) < 130) forest = Math.min(forest, valueNoise(x, z, 60, 5) - 0.45);
  if (Math.hypot(x - table.x, z - table.z) < table.radius && ground > table.height - 20) forest = -1;
  if (forest > 0 && keptOpen(x, z)) forest = -1;
  site.forest = smoothstep(0.02, 0.09, forest);
  // Hedgerows stand on most field boundaries.
  site.hedge = site.farm && f.edge < 5 && hash(Math.floor(f.u / 60), Math.floor(f.v / 60), 21) > 0.25 && site.road > 6
    ? 1 - smoothstep(2, 5, f.edge) : 0;
  return site;
}

function colour(x: number, z: number, ground: number, slope: number, s: Site): RGB {
  const p = palette;
  const patch = fbm(x, z, 220, 3, 31), fine = fbm(x, z, 38, 2, 33);
  if (ground <= 0.02) {
    // Sand bars and weed show through the shallows, then the shelf drops away.
    const out = -s.inland, wide = 1 + 0.75 * fbm(x, z, 900, 2, 61);
    const bars = fbm(x, z * 1.8, 150, 3, 62);
    const water = mix(mix(p.shallow, p.sea, smoothstep(20, 330 * wide, out + 90 * bars)), p.deep, smoothstep(300 * wide, 1250 * wide, out));
    return mix(water, p.weed, smoothstep(0.12, 0.42, fbm(x, z, 120, 3, 63)) * smoothstep(60, 140, out) * (1 - smoothstep(380, 620, out)) * 0.5);
  }
  let at = mix(p.grass, p.meadow, smoothstep(-0.35, 0.45, patch + 0.35 * fine));
  if (s.farm) {
    const f = fieldAt(x, z), crop = f.crop;
    let base = crop < 0.17 ? p.wheat : crop < 0.29 ? p.barley : crop < 0.37 ? p.plough : crop < 0.6 ? p.crop : crop < 0.94 ? p.pasture : p.forest;
    base = mix(base, crop < 0.37 ? p.barley : p.meadow, 0.45 * f.seed);
    if (crop < 0.6) base = mix(base, p.plough, Math.abs(((f.v / 22) % 1 + 1) % 1 - 0.5) > 0.42 ? 0.14 : 0);
    base = mix(base, p.grass, 0.55 * (1 - smoothstep(5, 9, f.edge)));
    at = mix(mix(base, p.grass, 0.12 * smoothstep(0, 0.6, fine)), p.forest, s.hedge * 0.75);
  }
  const high = ground + 60 * patch;
  at = mix(at, p.scrub, smoothstep(230, 420, high) * 0.85 * (1 - s.farm));
  at = mix(at, p.rock, smoothstep(540, 700, high + 60 * fine));
  at = mix(at, p.paleRock, smoothstep(760, 930, high + 80 * fine));
  at = mix(at, p.forest, s.forest * 0.9);
  at = mix(at, mix(p.cliff, p.rock, 0.5 + 0.5 * fine), smoothstep(0.5, 0.82, slope + 0.16 * fine + 0.1 * patch));
  const toSlot = slot.distance(x, z);
  if (toSlot < 140) at = mix(at, p.canyon, (1 - smoothstep(80, 140, toSlot)) * (1 - smoothstep(0.3, 0.6, slope)) * 0.9);
  if (Math.hypot(x - table.x, z - table.z) < table.radius && ground > table.height - 20) at = mix(at, p.scrub, 0.6);
  if (s.river < 260) {
    at = mix(at, p.meadow, (1 - smoothstep(15, 130, s.river)) * s.low * (1 - s.farm) * 0.8 * (1 - s.forest));
    at = mix(at, p.reeds, (1 - smoothstep(2, 16 + 8 * patch, s.river)) * s.low);
  }
  at = mix(at, p.town, s.town * 0.85 * (0.75 + 0.25 * fine));
  if (s.town > 0.3) at = mix(at, p.grass, smoothstep(0.05, 0.3, fbm(x, z, 60, 2, 55)) * 0.8);
  at = mix(at, p.turf, s.mown);
  if (s.mown > 0.5) at = mix(at, p.meadow, Math.sin(x * Math.PI / 14) > 0 ? 0.35 : 0);
  at = mix(at, p.sand, (1 - smoothstep(2.2, 6.5, ground + 1.2 * fine)) * (1 - smoothstep(170, 260, s.inland)) * (1 - smoothstep(0.25, 0.5, slope)));
  return mix(at, p.wetSand, s.inland < 260 ? 1 - smoothstep(0.2, 1.3, ground) : 0);
}

/** The tree standing in one cell of the planting grid, if any. */
function treeIn(col: number, row: number, height: (x: number, z: number) => number, steepness: (x: number, z: number) => number): CoastTree | undefined {
  const x = west + (col + 0.1 + 0.8 * hash(col, row, 31)) * treeStep, z = north + (row + 0.1 + 0.8 * hash(col, row, 32)) * treeStep;
  const ground = height(x, z);
  if (ground < 6 || outsideArea(x, z) > 900) return;
  const slope = steepness(x, z), s = survey(x, z, ground, slope), pick = hash(col, row, 33), size = hash(col, row, 34);
  let round = true, tall = 0;
  if (s.forest > 0.5 && pick < 0.93) {
    round = Boolean(s.farm) || s.river < 40 || (ground < 120 && fbm(x, z, 300, 2, 71) > 0);
    tall = 9 + 9 * size;
  } else if (s.hedge > 0.05 && pick < 0.6) tall = pick < 0.2 ? 9 + 4 * size : 3.5 + 2 * size;
  else if (!s.farm && s.mown < 0.01 && s.road > 9 && s.river > 8 && slope < 0.55 && ground < 560 && s.inland > 150 && s.town < 0.2 &&
      pick < 0.02 + 0.10 * smoothstep(-0.1, 0.05, fbm(x, z, 520, 3, 32))) {
    round = ground <= 130;
    tall = 6 + 7 * size;
  } else if (s.town > 0.3 && s.road > 5 && s.river > 8 && pick < 0.2) tall = 6 + 4 * size;
  if (!tall || keptOpen(x, z)) return;
  for (const o of hollowCoastObstacles) {
    if (o.kind === 'box' ? Math.abs(x - o.x) < o.width / 2 + 5 && Math.abs(z - o.z) < o.length / 2 + 5 :
      Math.hypot(x - o.x, z - o.z) < o.radius + 5) return;
  }
  const spread = hash(col, row, 35);
  // The mesh the game draws and collides with, rather than the coarser height map.
  return { x, y: maps['hollow-coast'].terrain.heightAt(x, z), z, height: tall, width: tall * (round ? 0.42 + 0.14 * spread : 0.22 + 0.07 * spread), round };
}

// --- The work, shared between threads -------------------------------------------------------------------------------

interface Grids { height: SharedArrayBuffer; light: SharedArrayBuffer; ground: SharedArrayBuffer; cover: SharedArrayBuffer }
interface Job { job: 'height' | 'light' | 'ground' | 'cover' | 'trees'; from: number; to: number }

function work({ grids, sun }: { grids: Grids; sun: [number, number, number] }) {
  const H = new Float32Array(grids.height), light = new Uint8Array(grids.light);
  const ground = new Uint8Array(grids.ground), cover = new Uint8Array(grids.cover);
  const at = (i: number, j: number) => H[Math.max(0, Math.min(HH - 1, j)) * HW + Math.max(0, Math.min(HW - 1, i))];
  const height = (x: number, z: number) => {
    const fx = (x - west) / HS - 0.5, fz = (z - north) / HS - 0.5, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
  const steepness = (x: number, z: number) =>
    Math.hypot(height(x + 6, z) - height(x - 6, z), height(x, z + 6) - height(x, z - 6)) / 12;
  const surface = (x: number, z: number) => Math.max(0, height(x, z));

  function shine(i: number, j: number) {
    const [sx, sy, sz] = sun, flat = Math.hypot(sx, sz), dx = sx / flat, dz = sz / flat, rise = sy / flat;
    const x = west + (i + 0.5) * HS, z = north + (j + 0.5) * HS, h = Math.max(0, at(i, j));
    const gx = (Math.max(0, at(i + 1, j)) - Math.max(0, at(i - 1, j))) / (2 * HS);
    const gz = (Math.max(0, at(i, j + 1)) - Math.max(0, at(i, j - 1))) / (2 * HS);
    const n = 1 / Math.hypot(gx, 1, gz);
    // Walk towards the sun until the ground blocks it, softening with distance.
    let lit = 1;
    for (let d = 14; d < 4200 && h + 1.5 + d * rise < 1100 && lit > 0; d *= 1.045) {
      lit = Math.min(lit, 0.5 + (h + 1.5 + d * rise - surface(x + dx * d, z + dz * d)) / (d * 0.035 + 2));
    }
    let open = 0;
    for (let a = 0; a < 12; a++) {
      const cos = Math.cos(a * Math.PI / 6 + 0.2), sin = Math.sin(a * Math.PI / 6 + 0.2);
      let horizon = 0;
      for (const d of [12, 26, 55, 110, 220, 420]) horizon = Math.max(horizon, (surface(x + cos * d, z + sin * d) - h) / d);
      open += 1 - horizon / Math.sqrt(1 + horizon * horizon);
    }
    const o = (j * HW + i) * 4;
    light[o] = byte(127.5 - 127.5 * gx * n);
    light[o + 1] = byte(127.5 - 127.5 * gz * n);
    light[o + 2] = byte(255 * smoothstep(0, 1, lit));
    light[o + 3] = byte(255 * open / 12);
  }

  parentPort!.on('message', ({ job, from, to }: Job) => {
    const trees: CoastTree[] = [];
    for (let j = from; j < to; j++) {
      if (job === 'height') for (let i = 0; i < HW; i++) H[j * HW + i] = hollowCoastGround(west + (i + 0.5) * HS, north + (j + 0.5) * HS);
      else if (job === 'light') for (let i = 0; i < HW; i++) shine(i, j);
      else if (job === 'ground') for (let i = 0; i < CW; i++) {
        const x = west + (i + 0.5) * CS, z = north + (j + 0.5) * CS, g = height(x, z), slope = steepness(x, z);
        const o = (j * CW + i) * 4;
        ground.set(colour(x, z, g, slope, survey(x, z, g, slope)), o);
        ground[o + 3] = byte(255 * (g - seaRange.low) / (seaRange.high - seaRange.low));
      } else if (job === 'cover') for (let i = 0; i < HW; i++) {
        const x = west + (i + 0.5) * HS, z = north + (j + 0.5) * HS;
        const s = survey(x, z, at(i, j), steepness(x, z)), o = (j * HW + i) * 4;
        cover[o] = byte(255 * s.forest);
        cover[o + 1] = byte(255 * (s.farm && field.crop < 0.6 ? smoothstep(5, 8, field.edge) : 0));
        cover[o + 3] = 255;
      } else for (let i = 0; i < Math.floor(width / treeStep); i++) {
        const tree = treeIn(i, j, height, steepness);
        if (tree) trees.push(tree);
      }
    }
    parentPort!.postMessage(trees);
  });
}

/** Lays each tree's shadow along the sun's bearing in the ground colour. */
function shadeTrees(ground: Uint8Array, trees: readonly CoastTree[], [sx, sy, sz]: [number, number, number]) {
  const flat = Math.hypot(sx, sz), shade = new Float32Array(CW * CH);
  for (const tree of trees) {
    const reach = Math.min(30, tree.height * flat / sy);
    for (let d = 0; d <= reach; d += 3) {
      const fx = (tree.x - sx / flat * d - west) / CS - 0.5, fz = (tree.z - sz / flat * d - north) / CS - 0.5;
      const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, w = Math.min(1, tree.width / 4) * (1 - 0.6 * d / (reach + 1));
      for (const [a, b, k] of [[0, 0, (1 - u) * (1 - v)], [1, 0, u * (1 - v)], [0, 1, (1 - u) * v], [1, 1, u * v]]) {
        const q = (j + b) * CW + i + a;
        shade[q] = Math.min(1, shade[q] + k * w);
      }
    }
  }
  for (let q = 0; q < shade.length; q++) if (shade[q]) {
    const k = 1 - treeShade * shade[q], o = q * 4;
    ground[o] *= k;
    ground[o + 1] *= k;
    ground[o + 2] = Math.min(255, ground[o + 2] * (k + 0.05 * shade[q]));
  }
}

async function compress({ data, w, h, options }: { data: SharedArrayBuffer; w: number; h: number; options: object }) {
  const { encodeToKTX2 } = await import('ktx2-encoder');
  const pixels = new Uint8Array(new Uint8Array(data));
  parentPort!.postMessage(await encodeToKTX2(pixels, {
    generateMipmap: true, enableDebug: false, isKTX2File: true, imageDecoder: async () => ({ data: pixels, width: w, height: h }), ...options,
  }));
}

async function main() {
  const { sunDirection } = await import('../src/look/light.ts');
  const sun = sunDirection.toArray() as [number, number, number];
  const grids: Grids = {
    height: new SharedArrayBuffer(HW * HH * 4), light: new SharedArrayBuffer(HW * HH * 4),
    ground: new SharedArrayBuffer(CW * CH * 4), cover: new SharedArrayBuffer(HW * HH * 4),
  };
  const threads = Math.max(1, availableParallelism() - 4);
  const workers = Array.from({ length: threads }, () => new Worker(new URL(import.meta.url), { workerData: { grids, sun } }));
  const run = (job: Job['job'], rows: number) => new Promise<CoastTree[]>((resolve, reject) => {
    const parts: { from: number; trees: CoastTree[] }[] = [];
    let next = 0, busy = 0;
    const feed = (worker: Worker) => {
      if (next >= rows) {
        if (!busy) {
          for (const w of workers) w.removeAllListeners('message').removeAllListeners('error');
          resolve(parts.sort((a, b) => a.from - b.from).flatMap(({ trees }) => trees));
        }
        return;
      }
      const from = next;
      next = Math.min(rows, next + 16);
      busy++;
      worker.once('message', (trees: CoastTree[]) => {
        busy--;
        parts.push({ from, trees });
        feed(worker);
      });
      worker.postMessage({ job, from, to: next } satisfies Job);
    };
    for (const worker of workers) {
      worker.once('error', reject);
      feed(worker);
    }
  });
  await run('height', HH);
  await run('light', HH);
  await run('ground', CH);
  await run('cover', HH);
  const trees = await run('trees', Math.floor(length / treeStep));
  await Promise.all(workers.map((worker) => worker.terminate()));

  shadeTrees(new Uint8Array(grids.ground), trees, sun);
  const folder = new URL('../public/coast/', import.meta.url);
  mkdirSync(folder, { recursive: true });
  const save = (name: string, data: Uint8Array) => {
    writeFileSync(new URL(name, folder), data);
    console.log(`${name}: ${(data.length / 1e6).toFixed(2)} MB`);
  };
  // Each picture is compressed on its own thread.
  const encode = (data: SharedArrayBuffer, w: number, h: number, options: object) => new Promise<Uint8Array>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { encode: { data, w, h, options } }, stdout: true });
    worker.once('message', resolve).once('error', reject);
  });
  const linear = { isPerceptual: false, isSetKTX2SRGBTransferFunc: false };
  const [groundFile, lightFile, coverFile] = await Promise.all([
    encode(grids.ground, CW, CH, {
      isUASTC: false, qualityLevel: 230, compressionLevel: 2, isPerceptual: true, isSetKTX2SRGBTransferFunc: true,
    }),
    // Four unrelated channels need the finer format.
    encode(grids.light, HW, HH, {
      isUASTC: true, needSupercompression: true, enableRDO: true, rdoQualityLevel: 0.75, uastcLDRQualityLevel: 1, ...linear,
    }),
    encode(grids.cover, HW, HH, { isUASTC: false, qualityLevel: 160, compressionLevel: 2, ...linear }),
  ]);
  save('ground.ktx2', groundFile);
  save('light.ktx2', lightFile);
  save('cover.ktx2', coverFile);
  save('trees.bin', packTrees(trees));
  console.log(`${trees.length} trees`);
}

if (isMainThread) await main();
else if (workerData.encode) await compress(workerData.encode);
else work(workerData);
