import assert from 'node:assert/strict';
import { neutralFlight, STEP } from '../src/shared/flight.ts';
import type { Vec3 } from '../src/shared/flight-math.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';
import { Terrain, gridSpacing, type Obstacle, type TerrainDefinition } from '../src/shared/terrain/index.ts';
import { hill, pad, ridge, terrainNoise } from '../src/shared/terrain/shapes.ts';
import { flyingRoom } from './rooms.ts';

// Use production terrain primitives on a synthetic map so timings are repeatable before the theater exists.
const extent = 8192;
const hills = [hill(-2500, 4200, 2200, 280), hill(3000, -1500, 3500, 420)];
const valley = ridge([[-540, -480], [-370, -160], [-370, 160], [-540, 480]], 120, -36);
const runway = pad(0, 0, 96, 700, 0, 32);
const ground: TerrainDefinition = {
  extent, seaLevel: -5,
  elevation(x, z) {
    let y = 30 * terrainNoise(x / 600, z / 600);
    for (const stamp of hills) y = stamp(x, z, y);
    if (Math.abs(x + 450) < 250 && Math.abs(z) < 640) y = valley(x, z, y);
    return runway(x, z, y);
  },
};
const obstacles: Obstacle[] = Array.from({ length: 128 }, (_, i) => ({
  id: `tower-${i}`, kind: 'cylinder', x: (i % 16 - 8) * 512 + 48, z: (Math.floor(i / 16) - 4) * 512 + 48,
  bottom: -5, top: 100, radius: 5,
}));

const tileSize = gridSpacing * 16;
const percentile = (sorted: number[], p: number) => sorted[Math.floor((sorted.length - 1) * p)];
const summarize = (values: number[], digits: number) => {
  values.sort((a, b) => a - b);
  return `p50 ${percentile(values, 0.50).toFixed(digits)}, p95 ${percentile(values, 0.95).toFixed(digits)}`;
};

function measureReads(read: (i: number) => number, operations: number) {
  const samples: number[] = [];
  let checksum = 0;
  for (let batch = -20; batch < 60; batch++) {
    const start = performance.now();
    for (let i = 0; i < operations; i++) checksum += read(i);
    if (batch >= 0) samples.push((performance.now() - start) * 1000 / operations);
  }
  assert.ok(Number.isFinite(checksum) && checksum !== 0);
  return summarize(samples, 3);
}

let terrain = new Terrain(ground, obstacles);
const builds: number[] = [];
const firstTiles: number[] = [];
for (let trial = 0; trial < 9; trial++) {
  const start = performance.now();
  terrain = new Terrain(ground, obstacles);
  terrain.heightAt(-420, 3);
  const firstTile = performance.now() - start;
  for (let z = -extent; z < extent; z += tileSize) {
    for (let x = -extent; x < extent; x += tileSize) terrain.heightAt(x, z);
  }
  if (trial > 0) {
    firstTiles.push(firstTile);
    builds.push(performance.now() - start);
  }
}
console.log(`16.384 km map, 16 m grid. First tile + obstacle index ${summarize(firstTiles, 3)} ms`);
console.log(`All 4,096 tiles + obstacle index ${summarize(builds, 2)} ms, ${terrain.gridBytes.toLocaleString('en-US')} bytes of samples`);

const points = Array.from({ length: 1024 }, (_, i) =>
  [((i * 541) % (2 * extent)) - extent + 0.5, ((i * 1571) % (2 * extent)) - extent + 0.5] as const);
const rays = points.map(([x, z], i): [Vec3, Vec3] => {
  const start = terrain.heightAt(x, z) + 20;
  const end = i % 2 ? start + 25 : terrain.heightAt(x + 384, z + 288) - 1;
  return [[x, start, z], [x + 384, end, z + 288]];
});
const blocked = rays.filter(([a, b]) => terrain.segmentBlocked(a, b)).length;
console.log(`heightAt (warm) ${measureReads(i => terrain.heightAt(...points[i % points.length]), 16384)} µs/query`);
console.log(`segmentBlocked (warm, 480 m horizontal, ${blocked}/${rays.length} blocked) ${measureReads(i => {
  const [a, b] = rays[i % rays.length];
  return Number(terrain.segmentBlocked(a, b));
}, 4096)} µs/query`);

const room = flyingRoom('0123456789', 'separate', 'range');
for (const id of ['blue', 'orange']) {
  room.join(id);
  room.handle(id, { v, type: 'claim', seat: `${id}/pilot` }, 0);
}
const strike = room['strike']!;
const targets = strike['targets'];
const example = targets[0];
// Place 80 intact, staggered ground units beside the shot paths. Misses exercise the full target scan.
targets.length = 0;
for (let i = 0; i < 80; i++) {
  const position: Vec3 = [90 + i % 20, 0, -150 - Math.floor(i / 20) * 7];
  targets.push({ ...example, position, definition: { ...example.definition, id: `target-${i}`, position } });
}
const command = neutralFlight(0.456);
const samples: number[] = [];
const impactSamples: number[] = [];
let maxBytes = 0;

for (let frame = 0; frame < 2600; frame++) {
  const now = frame * STEP * 1000;
  const snapshot = room.snapshot();
  for (const { id, generation } of snapshot.aircraft) {
    room.handle(id, { v, type: 'flight', seq: frame, generation, command }, now);
  }
  const impacts = frame % 2 === 0;
  const shots = strike['projectiles'];
  strike['events'].length = shots.length = 0;
  const still = { position: [0, 0, 0] as Vec3, velocity: [0, 0, 0] as Vec3, orientation: [0, 0, 0, 1] as [number, number, number, number] };
  for (let round = 0; round < 200; round++) {
    const id = round % 2 ? 'blue' : 'orange';
    // The launch ray runs the real terrain query. In alternating batches all 200 rounds hit this tick.
    const from: Vec3 = [91 + (round % 5) * 0.1, impacts ? 2 : 6, -70 - Math.floor(round / 5) / 2];
    const heading: Vec3 = impacts ? [0, -1, 0] : [0, 0, -1];
    strike['fireGun'](id, from, heading, still, 1, snapshot.tick, 'gun');
  }
  assert.equal(shots.length, 200);
  const start = performance.now();
  room.step(now);
  const elapsed = performance.now() - start;
  assert.equal(shots.length, impacts ? 0 : 200);
  if (frame >= 600) {
    (impacts ? impactSamples : samples).push(elapsed);
    maxBytes = Math.max(maxBytes, Buffer.byteLength(JSON.stringify(room.snapshot())));
  }
}
console.log('Room step, two piloted aircraft, 80 targets, 200 rounds at tick start');
console.log(`Rounds continue ${summarize(samples, 3)} ms · simultaneous terrain impacts ${summarize(impactSamples, 3)} ms`);
console.log(`Largest JSON snapshot ${maxBytes.toLocaleString('en-US')} bytes (includes 200 launches and 200 impacts)`);
