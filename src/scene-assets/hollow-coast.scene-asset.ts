import {
  AdditiveBlending, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DataTexture, Float32BufferAttribute, Group,
  InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Quaternion, RGBAFormat, Sprite, SpriteMaterial, Vector3,
} from '@iwsdk/core';
import type { ServicePoint } from '../shared/maps.ts';
import { hollowCoastGround } from '../shared/terrain/hollow-coast.ts';
import {
  airfieldWindsocks, hollowCoastObstacles, hollowCoastServicePoints, padDeck, runwaySurface,
} from '../shared/terrain/hollow-coast-sites.ts';
import { PaintMaterial } from '../look/paint-material.ts';
import { pavingMaterial } from '../look/paving-material.ts';
import { makeStructures } from './hollow-coast-structures.ts';

// Hollow Coast's scenery: buildings and rocks, runways and pads, beacons and windsocks. The client adds the woods
// (`coast-woods.ts`) and the ground. The runway and pad edges taper into the paved ground.

const matrix = new Matrix4();
const position = new Vector3();
const scale = new Vector3();
const identity = new Quaternion();
const tint = new Color();

// --- Runways and helipads -----------------------------------------------------------------------------------------

const runways = hollowCoastServicePoints.filter(point => point.kind === 'runway');
const pads = hollowCoastServicePoints.filter(point => point.kind === 'helipad');

/** Keep the marked surface level. Extend the outermost asphalt down into the ground in the same draw. */
function pavement(width: number, length: number, rise: number, round: boolean) {
  const count = round ? 32 : 4;
  const positions = [0, 0, 0], uv = [0.5, 0.5], indices: number[] = [];
  for (let i = 0; i < count; i++) {
    const angle = i * 2 * Math.PI / count;
    const x = round ? Math.cos(angle) : i === 0 || i === 3 ? 1 : -1;
    const z = round ? -Math.sin(angle) : i < 2 ? -1 : 1;
    positions.push(x * width / 2, 0, z * length / 2,
      x * (width / 2 + 1.5), -rise - 0.05, z * (length / 2 + 1.5));
    const u = (1 + x) / 2, v = (1 - z) / 2;
    uv.push(u, v, u, v);
    const a = 1 + 2 * i, b = 1 + 2 * ((i + 1) % count);
    indices.push(0, a, b, a, a + 1, b, b, a + 1, b + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  return geometry;
}

function runwayPaving({ label, friendly, runway: { x, z, surface, width, length } }: Extract<ServicePoint, { kind: 'runway' }>) {
  const mesh = new Mesh(pavement(width, length, runwaySurface, false), pavingMaterial({ width, length, friendly }));
  mesh.name = `${label} runway`;
  mesh.position.set(x, surface, z);
  return mesh;
}

/** A parking lead-in on the runway side of each hangar. All three fields share one draw. */
function apronDetails() {
  const vertices: number[] = [];
  for (const o of hollowCoastObstacles) {
    if (o.kind !== 'box' || !o.id.includes('-hangar-')) continue;
    const field = runways.find(({ runway }) => Math.abs(runway.x - o.x) < 150 && Math.abs(runway.z - o.z) < runway.length / 2)!;
    const { x, surface, width } = field.runway;
    const side = Math.sign(x - o.x);
    const front = o.x + side * (o.width / 2 + 0.03);
    const ground = surface - runwaySurface;
    const end = Math.abs(x - front) - width / 2 - 2;
    // Local coordinates run out of the door towards the strip, at a constant height above the apron.
    const stripe = (d0: number, d1: number, span: number) => {
      const dz = span * -side;
      for (const k of [0, 1, 2, 2, 1, 3]) vertices.push(front + side * (k & 1 ? d1 : d0), ground + 0.04, o.z + (k < 2 ? -dz : dz));
    };
    stripe(4, end, 0.28);
    stripe(4, 4.55, 4);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(vertices.map((_, i) => i % 3 === 1 ? 1 : 0), 3));
  const mesh = new Mesh(geometry, new PaintMaterial({
    color: 0xe0b858, gloss: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  }));
  mesh.name = 'Apron markings';
  return mesh;
}

function helipads() {
  const group = new Group();
  group.name = 'Helipads';
  for (const { x, z, size, label } of pads) {
    const disc = new Mesh(pavement(size, size, padDeck, true),
      pavingMaterial({ width: size, length: size, friendly: true, pad: true }));
    disc.name = label;
    disc.position.set(x, hollowCoastGround(x, z) + padDeck, z);
    group.add(disc);
  }
  return group;
}

// --- Beacons and windsocks ------------------------------------------------------------------------------------------

/** A non-indexed geometry whose triangles take the colour `paint` gives for their centre. */
function painted(geometry: BufferGeometry, paint: (centre: Vector3) => number) {
  const flat = geometry.toNonIndexed();
  const positions = flat.getAttribute('position');
  const colors: number[] = [];
  const centre = new Vector3(), corner = new Vector3();
  for (let i = 0; i < positions.count; i += 3) {
    centre.set(0, 0, 0);
    for (let k = 0; k < 3; k++) centre.add(corner.fromBufferAttribute(positions, i + k));
    tint.setHex(paint(centre.divideScalar(3)));
    for (let k = 0; k < 3; k++) colors.push(tint.r, tint.g, tint.b);
  }
  flat.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return flat;
}

/** Joins non-indexed, vertex-coloured geometries into one. */
function joined(parts: BufferGeometry[]) {
  const positions: number[] = [], colors: number[] = [];
  for (const part of parts) {
    positions.push(...part.getAttribute('position').array);
    colors.push(...part.getAttribute('color').array);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geometry;
}

/** A soft round glow: white at the centre, fading to nothing at the edge. */
function glowTexture() {
  const size = 32;
  const pixels = new Uint8Array(size * size * 4);
  for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) {
    const r = Math.hypot(col + 0.5 - size / 2, row + 0.5 - size / 2) / (size / 2);
    const offset = (row * size + col) * 4;
    pixels.fill(255, offset, offset + 3);
    pixels[offset + 3] = Math.round(255 * Math.max(0, 1 - r) ** 2);
  }
  const map = new DataTexture(pixels, size, size, RGBAFormat);
  map.needsUpdate = true;
  return map;
}

/**
 * The friendly fields' lit beacons: a green-over-white lamp on each 24 m beacon mast, unlit by the sun, with a green
 * glow around it so it reads as a light from 1–2 km out. North Field has none (ADR 67).
 */
function makeBeacons() {
  const group = new Group();
  group.name = 'Airfield beacons';
  const masts = hollowCoastObstacles.filter(({ id }) => id.endsWith('-beacon'));
  const lamp = painted(new CylinderGeometry(1.6, 1.6, 3.4, 12).translate(0, 1.7, 0), ({ y }) => y > 1.7 ? 0x63ff8f : 0xfff3d2);
  const lamps = new InstancedMesh(lamp, new MeshBasicMaterial({ vertexColors: true, toneMapped: false }), masts.length);
  lamps.name = 'Beacon lamps';
  const glow = new SpriteMaterial({ map: glowTexture(), color: 0x7dffa4, blending: AdditiveBlending, depthWrite: false,
    transparent: true, toneMapped: false });
  masts.forEach(({ x, z, top, id }, i) => {
    lamps.setMatrixAt(i, matrix.compose(position.set(x, top, z), identity, scale.set(1, 1, 1)));
    const halo = new Sprite(glow);
    halo.name = `${id} glow`;
    halo.position.set(x, top + 2.4, z);
    halo.scale.setScalar(16);
    group.add(halo);
  });
  lamps.computeBoundingSphere();
  group.add(lamps);
  return group;
}

/** A 10 m pole and an 8 m orange-and-white sock streaming east, at each friendly field. North Field has none. */
function makeWindsocks() {
  const pole = painted(new CylinderGeometry(0.16, 0.22, 10, 6).translate(0, 5, 0), () => 0x9d9d95);
  const sockLength = 8;
  // The cone's point lies along +x after the turn; its open mouth rides on the pole.
  const sock = painted(new ConeGeometry(1.3, sockLength, 12, 5, true).rotateZ(-Math.PI / 2).translate(sockLength / 2, 9.4, 0),
    ({ x }) => Math.floor(x / (sockLength / 5)) % 2 ? 0xf4f0e6 : 0xff6a14);
  const mesh = new InstancedMesh(joined([pole, sock]), new PaintMaterial({ vertexColors: true }),
    Object.keys(airfieldWindsocks).length);
  mesh.name = 'Windsocks';
  Object.values(airfieldWindsocks).forEach(({ x, z }, i) =>
    mesh.setMatrixAt(i, matrix.compose(position.set(x, hollowCoastGround(x, z) - 0.2, z), identity, scale.set(1, 1, 1))));
  mesh.computeBoundingSphere();
  return mesh;
}

export const hollowCoast = new Group();
hollowCoast.name = 'Hollow Coast';
hollowCoast.add(makeStructures(), ...runways.map(runwayPaving), apronDetails(), helipads(), makeBeacons(), makeWindsocks());
