import { BufferGeometry, Color, Float32BufferAttribute, Group, Mesh, ShaderMaterial } from '@iwsdk/core';
import { lookGlsl, sunDirection } from '../look/light.ts';
import { structureMaterial, surface } from '../look/structure-material.ts';
import type { Obstacle } from '../shared/terrain/index.ts';
import {
  hollowCoastObstacles, hollowCoastServicePoints, hollowCoastSiteHeight,
} from '../shared/terrain/hollow-coast-sites.ts';
import { StructureMesh } from './structure-mesh.ts';

// Hollow Coast's buildings, bridges and rocks. Each is built inside its obstacle volume, touching it at the foot, the
// sides and the top, so what a pilot sees is what an aircraft hits. Roofs slope away inside the volume's upper edges,
// and thin fittings (chimneys, aerials, obstruction lights) may stand clear of it. tests/scenery.test.ts checks both.

type Box = Extract<Obstacle, { kind: 'box' }>;
type Column = Extract<Obstacle, { kind: 'cylinder' }>;
type Point = [number, number, number];

const paint = (hex: number) => new Color(hex);
const walls = [0xf2e6cc, 0xe9d3a8, 0xf4efe2, 0xe2b48f, 0xd9dfd8, 0xf0c9a4].map(paint);
const roofs = [0xc4553a, 0xb8482f, 0xd0694a, 0x8a5a48, 0x5f6f7a].map(paint);
const lead = paint(0xb9b2a0), steel = paint(0xb9c4c4), white = paint(0xffffff), dark = paint(0x33383c);
/** North Field's hangars and tower wear the enemy's colours, as its parked aircraft do (ADR 67). */
const enemy = { skin: paint(0xa63a2c), door: paint(0x2f2a2a), wall: paint(0x5b4b46), band: paint(0xa63a2c) };
const friendly = { skin: paint(0xdfe3dc), door: paint(0x2f7f8c), wall: walls[2], band: paint(0x2f7f8c) };

const chance = (seed: number) => {
  const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};
const unit = (v: Point): Point => {
  const length = Math.hypot(...v);
  return [v[0] / length, v[1] / length, v[2] / length];
};

/** An arched roof on low walls, with sliding doors facing the runway. */
function hangar(mesh: StructureMesh, o: Box) {
  const { skin, door } = o.id.startsWith('north') ? enemy : friendly;
  const doors = 0.12, x0 = o.x - o.width / 2 + doors, x1 = o.x + o.width / 2 - doors, height = o.top - o.bottom, eave = o.bottom + height * 0.42;
  const steps = 14;
  const arch = (k: number) => {
    const angle = Math.PI * k / steps;
    return {
      z: o.z - Math.cos(angle) * o.length / 2, y: eave + Math.sin(angle) * (o.top - eave),
      normal: unit([0, Math.sin(angle) * 1.6, -Math.cos(angle)]),
    };
  };
  for (let k = 0; k < steps; k++) {
    const a = arch(k), b = arch(k + 1);
    mesh.face([[x1, a.y, a.z], [x0, a.y, a.z], [x0, b.y, b.z], [x1, b.y, b.z]], o.width, 4, skin, surface.iron, [1, 1], [a.normal, a.normal, b.normal, b.normal]);
    mesh.face([[x1, eave, b.z], [x1, eave, a.z], [x1, a.y, a.z], [x1, b.y, b.z]], b.z - a.z, 2, skin, surface.iron, [0.8, 1]);
    mesh.face([[x0, eave, a.z], [x0, eave, b.z], [x0, b.y, b.z], [x0, a.y, a.z]], b.z - a.z, 2, skin, surface.iron, [0.8, 1]);
  }
  mesh.box([x0, x1], [o.bottom, eave], [o.z - o.length / 2, o.z + o.length / 2], skin, skin, surface.iron);
  const field = hollowCoastServicePoints.find((point) => point.kind === 'runway' && Math.hypot(point.runway.x - o.x, point.runway.z - o.z) < 500);
  const side = field?.kind === 'runway' ? Math.sign(field.runway.x - o.x) : 1;
  const x = side > 0 ? x1 + doors : x0 - doors, half = side * o.length * 0.37, top = Math.min(o.bottom + 9.9, o.top - 1);
  mesh.face([[x, o.bottom, o.z + half], [x, o.bottom, o.z - half], [x, top, o.z - half], [x, top, o.z + half]], o.length * 0.74, top - o.bottom, door, surface.doors, [0.55, 1]);
}

/** A control tower: a shaft, a painted band, a glazed cab and a flat roof. */
function tower(mesh: StructureMesh, o: Box) {
  const { wall, band } = o.id.startsWith('north') ? enemy : friendly, cab = o.top - 5.2;
  const inset = (d: number): [[number, number], [number, number]] =>
    [[o.x - o.width / 2 + d, o.x + o.width / 2 - d], [o.z - o.length / 2 + d, o.z + o.length / 2 - d]];
  const layer = (d: number, y0: number, y1: number, side: Color, top: Color, kind: Parameters<StructureMesh['box']>[5]) => {
    const [x, z] = inset(d);
    mesh.box(x, [y0, y1], z, side, top, kind);
  };
  layer(1, o.bottom, cab, wall, lead, surface.windows);
  layer(0.1, cab, cab + 0.9, band, lead, surface.plain);
  layer(0.7, cab + 0.9, o.top - 0.9, steel, steel, surface.glass);
  layer(0, o.top - 0.9, o.top, wall, lead, surface.plain);
}

/** A house with a pitched roof along its longer side, the ridge at the volume's top. */
function house(mesh: StructureMesh, o: Box, wall: Color, roof: Color) {
  const x0 = o.x - o.width / 2, x1 = o.x + o.width / 2, z0 = o.z - o.length / 2, z1 = o.z + o.length / 2, inset = 0.5;
  const eave = o.top - Math.min(6, Math.min(o.width, o.length) * 0.26), low = eave - 0.2, tip = o.top - 0.1;
  const X0 = x0 + inset, X1 = x1 - inset, Z0 = z0 + inset, Z1 = z1 - inset;
  mesh.box([X0, X1], [o.bottom, eave], [Z0, Z1], wall, roof, surface.windows);
  const gable = [[0, 0], [1, 0], [0.5, 1]] as const;
  if (o.width >= o.length) {
    const run = Math.hypot(o.length / 2, o.top - eave);
    mesh.face([[x0, low, z1], [x1, low, z1], [x1, o.top, o.z], [x0, o.top, o.z]], o.width, run, roof, surface.tiles);
    mesh.face([[x1, low, z0], [x0, low, z0], [x0, o.top, o.z], [x1, o.top, o.z]], o.width, run, roof, surface.tiles);
    mesh.triangle([[X1, eave, Z1], [X1, eave, Z0], [X1, tip, o.z]], gable, wall, surface.plain);
    mesh.triangle([[X0, eave, Z0], [X0, eave, Z1], [X0, tip, o.z]], gable, wall, surface.plain);
  } else {
    const run = Math.hypot(o.width / 2, o.top - eave);
    mesh.face([[x1, low, z1], [x1, low, z0], [o.x, o.top, z0], [o.x, o.top, z1]], o.length, run, roof, surface.tiles);
    mesh.face([[x0, low, z0], [x0, low, z1], [o.x, o.top, z1], [o.x, o.top, z0]], o.length, run, roof, surface.tiles);
    mesh.triangle([[X0, eave, Z1], [X1, eave, Z1], [o.x, tip, Z1]], gable, wall, surface.plain);
    mesh.triangle([[X1, eave, Z0], [X0, eave, Z0], [o.x, tip, Z0]], gable, wall, surface.plain);
  }
}

function boxSolid(mesh: StructureMesh, o: Box, i: number) {
  const height = o.top - o.bottom, first = chance(i + 1), second = chance(i + 77);
  const x: [number, number] = [o.x - o.width / 2, o.x + o.width / 2], z: [number, number] = [o.z - o.length / 2, o.z + o.length / 2];
  const wall = walls[Math.floor(first * walls.length)];
  if (o.id.includes('-hangar-')) hangar(mesh, o);
  else if (o.id.includes('tower')) tower(mesh, o);
  else if (o.id.startsWith('bridge')) {
    mesh.box(x, [o.bottom, o.top], z, paint(0xa84a35), roofs[0], o.id.includes('coast') ? surface.plain : surface.tiles, surface.tiles);
  } else if (o.id.includes('revetment')) mesh.box(x, [o.bottom, o.top], z, paint(0x857352), paint(0x7a9448), surface.rock);
  else if (height < 15.5 || (height < 24 && first > 0.4)) house(mesh, o, wall, roofs[Math.floor(second * roofs.length)]);
  else {
    const inside = (range: [number, number]): [number, number] => [range[0] + 0.2, range[1] - 0.2];
    mesh.box(inside(x), [o.bottom, o.top - 1], inside(z), wall, lead, surface.windows);
    mesh.box(x, [o.top - 1, o.top], z, wall, lead);
  }
}

/** A sea stack or canyon pillar, its sides wandering inside the volume. */
function needle(mesh: StructureMesh, { x, z, radius, bottom, top }: Column, i: number) {
  const layers = 9, sides = 16, height = top - bottom, phase = chance(i + 1) * 6, rock = paint(0xb98d6c);
  const at = (k: number, side: number): Point => {
    const angle = side / sides * Math.PI * 2, y = k / layers;
    const wander = 0.95 + 0.05 * Math.sin(angle * 3 + phase + y * 3) * Math.cos(y * 9 + phase);
    const r = radius * (k ? (1 - 0.1 * y ** 1.6) * wander * (k === layers ? 0.9 : 1) : 1);
    return [x + Math.cos(angle) * r, bottom + height * y, z + Math.sin(angle) * r];
  };
  for (let k = 0; k < layers; k++) for (let side = 0; side < sides; side++) {
    mesh.face([at(k, side + 1), at(k, side), at(k + 1, side), at(k + 1, side + 1)], radius * 0.4, height / layers, rock, surface.rock, [k ? 1 : 0.6, 1], undefined, side * radius * 0.4);
  }
  for (let side = 0; side < sides; side++) {
    mesh.triangle([[x, top, z], at(layers, side + 1), at(layers, side)], [[0, 0], [1, 0], [1, 1]], paint(0x7f9a4a), surface.plain);
  }
}

function columnSolid(mesh: StructureMesh, o: Column, i: number) {
  const { id, x, z, radius, bottom, top } = o;
  if (id.startsWith('needle')) needle(mesh, o, i);
  else if (id.startsWith('mast')) mesh.column(x, z, [bottom, top], [radius, radius * 0.5], 6, steel, surface.bands, steel);
  else if (id === 'lighthouse') mesh.column(x, z, [bottom, top], [radius, radius * 0.7], 24, white, surface.bands);
  else if (id === 'lighthouse-gallery') mesh.column(x, z, [bottom, top], [radius, radius], 24, dark, surface.plain, dark);
  else if (id === 'lighthouse-lantern') {
    mesh.column(x, z, [bottom, top - 2], [radius * 0.8, radius * 0.8], 16, paint(0xffe0a0), surface.glass);
    mesh.column(x, z, [top - 2, top], [radius, 0.4], 16, paint(0xa83a2a), surface.plain, paint(0xa83a2a));
  } else if (id === 'water-tower-tank') {
    mesh.column(x, z, [bottom, top - 3], [radius, radius], 24, steel, surface.iron);
    mesh.column(x, z, [top - 3, top], [radius, 0.5], 24, roofs[0], surface.plain, roofs[0]);
  } else mesh.column(x, z, [bottom, top], [radius, radius * 0.8], 12, steel, surface.plain, steel);
}

/** Chimneys, aerials, roof plant and red lights: thin things an aircraft may brush without harm. */
function fittings(mesh: StructureMesh, o: Obstacle, i: number) {
  const first = chance(i + 1), second = chance(i + 77), height = o.top - o.bottom;
  if (o.kind === 'cylinder') {
    if (o.id.startsWith('mast')) mesh.column(o.x, o.z, [o.top - 0.5, o.top + 0.8], [0.5, 0.5], 8, paint(0xff5038), surface.lamp, paint(0xff5038), surface.lamp);
    return;
  }
  if (o.id.includes('tower')) mesh.column(o.x + 1.5, o.z, [o.top, o.top + 6], [0.09, 0.05], 6, steel, surface.plain);
  else if (/-hangar-|^bridge|revetment/.test(o.id)) return;
  else if (height < 15.5 || (height < 24 && first > 0.4)) {
    if (height <= 8) return;
    const x = o.x + (first - 0.5) * 6, z = o.z + (second - 0.5) * 6;
    mesh.box([x - 0.7, x + 0.7], [o.top - 3, o.top + 0.9], [z - 0.7, z + 0.7], roofs[1], dark);
  } else mesh.box([o.x - 2.5, o.x + 2.5], [o.top, o.top + 2.2], [o.z - 2, o.z + 2], steel, steel, surface.iron);
}

/** Each building's shadow on the ground, as one still mesh for the one still sun. */
function shadows() {
  const positions: number[] = [], east = -sunDirection.x / sunDirection.y, south = -sunDirection.z / sunDirection.y;
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const chain = (points: number[][]) => {
    const line: number[][] = [];
    for (const p of points) {
      while (line.length > 1 && cross(line[line.length - 2], line[line.length - 1], p) <= 0) line.pop();
      line.push(p);
    }
    line.pop();
    return line;
  };
  for (const o of hollowCoastObstacles) {
    if (o.kind !== 'box' || o.id.startsWith('bridge')) continue;
    const reach = Math.min(o.top - o.bottom - 1.5, 45);
    const points = [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([u, v]) => {
      const x = o.x + u * o.width / 2, z = o.z + v * o.length / 2;
      return [[x, z], [x + east * reach, z + south * reach]];
    }).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const outline = [...chain(points), ...chain([...points].reverse())];
    const at = ([x, z]: number[]) => [x, Math.max(0, hollowCoastSiteHeight(x, z)) + 0.12, z];
    const middle = [0, 1].map((axis) => outline.reduce((sum, p) => sum + p[axis], 0) / outline.length);
    outline.forEach((p, k) => positions.push(...at(middle), ...at(outline[(k + 1) % outline.length]), ...at(p)));
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  const mesh = new Mesh(geometry, new ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, side: 2,
    vertexShader: lookGlsl + /* glsl */`
varying float vHaze;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vHaze = hazeTo(world.xyz, cameraPosition).a;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: 'varying float vHaze; void main() { gl_FragColor = vec4(0.045, 0.065, 0.085, 0.58 * (1.0 - vHaze)); }',
  }));
  mesh.name = 'Building shadows';
  mesh.renderOrder = 1;
  return mesh;
}

/** Everything solid, in square cells the headset can skip when out of view. */
const cell = 4096;

export function makeStructures() {
  const group = new Group();
  group.name = 'Hollow Coast solids';
  const material = structureMaterial();
  const cells = new Map<string, { mesh: StructureMesh; solids: { id: string; from: number; to: number }[] }>();
  hollowCoastObstacles.forEach((o, i) => {
    const key = `${Math.floor(o.x / cell)},${Math.floor(o.z / cell)}`;
    const entry = cells.get(key) ?? { mesh: new StructureMesh(), solids: [] };
    cells.set(key, entry);
    const from = entry.mesh.corners;
    if (o.kind === 'box') boxSolid(entry.mesh, o, i);
    else columnSolid(entry.mesh, o, i);
    entry.solids.push({ id: o.id, from, to: entry.mesh.corners });
    fittings(entry.mesh, o, i);
  });
  for (const [key, { mesh, solids }] of cells) {
    const drawn = new Mesh(mesh.build(), material);
    drawn.name = `Structures ${key}`;
    drawn.userData.solids = solids;
    group.add(drawn);
  }
  group.add(shadows());
  return group;
}
