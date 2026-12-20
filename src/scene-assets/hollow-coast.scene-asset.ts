import {
  AdditiveBlending, BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DataTexture,
  Float32BufferAttribute, Group, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, Quaternion, RGBAFormat, SRGBColorSpace, Sprite, SpriteMaterial, Vector3,
} from '@iwsdk/core';
import type { ServicePoint } from '../shared/maps.ts';
import type { Obstacle } from '../shared/terrain/index.ts';
import { hollowCoastGround } from '../shared/terrain/hollow-coast.ts';
import { coastTrees } from './hollow-coast-planting.ts';
import {
  airfieldWindsocks, hollowCoastObstacles, hollowCoastServicePoints, padDeck, runwaySurface,
} from '../shared/terrain/hollow-coast-sites.ts';
import { terrainNoise, terrainSeed } from '../shared/terrain/shapes.ts';

// Hollow Coast's scenery. Every solid is drawn from its 9.1 obstacle volume: a unit box or cylinder scaled to the
// volume in an instanced mesh whose `userData.obstacles` lists the obstacle id of each instance. tests/scenery.test.ts
// checks that each drawn solid matches its volume exactly. The runway and pad edges taper into the paved ground.

const matrix = new Matrix4();
const position = new Vector3();
const scale = new Vector3();
const identity = new Quaternion();
const tint = new Color();

/** A unit solid standing on y = 0, with darker roof vertices and optional bands on its sides. */
function unitSolid(geometry: BufferGeometry, bands?: (y: number, angle: number) => readonly number[]) {
  geometry.translate(0, 0.5, 0);
  const positions = geometry.getAttribute('position');
  const normals = geometry.getAttribute('normal');
  const colors: number[] = [];
  for (let i = 0; i < positions.count; i++) {
    const y = positions.getY(i);
    if (normals.getY(i) > 0.5) colors.push(0.72, 0.72, 0.72);
    else colors.push(...bands?.(y, Math.atan2(positions.getX(i), positions.getZ(i))) ?? [1, 1, 1]);
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geometry;
}

function solids(name: string, geometry: BufferGeometry, material: MeshLambertMaterial, obstacles: readonly Obstacle[],
  color: (o: Obstacle, i: number) => number) {
  const mesh = new InstancedMesh(geometry, material, obstacles.length);
  mesh.name = name;
  obstacles.forEach((o, i) => {
    position.set(o.x, o.bottom, o.z);
    if (o.kind === 'box') scale.set(o.width, o.top - o.bottom, o.length);
    else scale.set(o.radius, o.top - o.bottom, o.radius);
    mesh.setMatrixAt(i, matrix.compose(position, identity, scale));
    mesh.setColorAt(i, tint.setHex(color(o, i)));
  });
  mesh.userData.obstacles = obstacles.map(({ id }) => id);
  mesh.computeBoundingSphere();
  return mesh;
}

const solidMaterial = new MeshLambertMaterial({ vertexColors: true });
solidMaterial.name = 'Hollow Coast solids';
const rockMaterial = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
rockMaterial.name = 'Hollow Coast rock';

// Darken the foot of each structure where its wall meets the ground.
const boxGeometry = unitSolid(new BoxGeometry(1, 1, 1), y => {
  const shade = 0.52 + 0.48 * y;
  return [shade, shade, shade];
});
const builtColumn = unitSolid(new CylinderGeometry(1, 1, 1, 16));
// Rock pillars: strata bands and uneven faces in the vertex colours.
const rockColumn = unitSolid(new CylinderGeometry(1, 1, 1, 12, 8), (y, angle) => {
  const shade = 0.78 + 0.16 * Math.sin(y * 31 + Math.sin(angle * 3) * 0.8) + 0.08 * Math.cos(angle * 5);
  return [shade, shade, shade];
});
// Masts: red and white bands, five of each.
const mastColumn = unitSolid(new CylinderGeometry(1, 1, 1, 8, 10),
  (y) => Math.floor(y * 10 - 1e-6) % 2 ? [0.95, 0.94, 0.9] : [0.75, 0.12, 0.08]);

/** North Field's hangars and tower wear the enemy's colours, as its parked aircraft do (ADR 67). */
const enemyHangar = 0x8a3328;
const enemyTower = 0x4d4643;

const townPalette = [0xd9cfb8, 0xc8b9a0, 0xb8a58a, 0xa86a50, 0x9a9a92, 0xd2c09a, 0xbfa98a, 0x8f7f6f];
function solidColor(o: Obstacle, i: number) {
  const id = o.id;
  if (id.startsWith('millbridge')) return townPalette[Math.floor(terrainSeed(i, 3) * townPalette.length)];
  if (id.startsWith('north-field-hangar')) return enemyHangar;
  if (id === 'north-field-tower') return enemyTower;
  if (id.includes('hangar')) return 0x7f8a84;
  if (id.includes('tower') && !id.startsWith('water')) return 0xd8d2c0;
  if (id.endsWith('-beacon')) return 0xe4ded0;
  if (id.includes('revetment')) return 0x8c7a58;
  if (id.startsWith('bridge-coast')) return 0x9a968c;
  if (id.startsWith('bridge')) return 0x8e3b2e;
  if (id.startsWith('water-tower')) return id.endsWith('tank') ? 0x9fb4b8 : 0x6f7774;
  if (id === 'lighthouse') return 0xeee8dc;
  if (id === 'lighthouse-gallery') return 0x3c4448;
  if (id === 'lighthouse-lantern') return 0xffd27a;
  if (id.includes('hut')) return 0xa48a68;
  return 0xb4a58a;
}

function makeSolids() {
  const group = new Group();
  group.name = 'Hollow Coast solids';
  const columns = hollowCoastObstacles.filter((o) => o.kind === 'cylinder');
  const needles = columns.filter(({ id }) => id.startsWith('needle'));
  const masts = columns.filter(({ id }) => id.startsWith('mast'));
  const built = columns.filter((o) => !needles.includes(o) && !masts.includes(o));
  group.add(
    solids('Buildings, hangars and bridges', boxGeometry, solidMaterial, hollowCoastObstacles.filter((o) => o.kind === 'box'),
      solidColor),
    solids('The Needles', rockColumn, rockMaterial, needles, (_, i) => terrainSeed(i, 7) > 0.5 ? 0x9b6c4c : 0x8f8070),
    solids('Radio masts', mastColumn, solidMaterial, masts, () => 0xffffff),
    solids('Lighthouse and water tower', builtColumn, solidMaterial, built, solidColor),
  );
  return group;
}

// --- Runways and helipads -----------------------------------------------------------------------------------------

function texture(width: number, height: number, paint: (u: number, v: number, col: number, row: number) => number) {
  const pixels = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
    const value = paint((col + 0.5) / width, (row + 0.5) / height, col, row);
    const offset = (row * width + col) * 4;
    pixels[offset] = value >> 16;
    pixels[offset + 1] = (value >> 8) & 255;
    pixels[offset + 2] = value & 255;
    pixels[offset + 3] = 255;
  }
  const map = new DataTexture(pixels, width, height, RGBAFormat);
  map.colorSpace = SRGBColorSpace;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

/** Asphalt that matches the terrain's painted paving, so the decal and the ground underneath read alike at range. */
function asphalt(col: number, row: number, base: number) {
  const tone = Math.round(base + terrainSeed(col, row) * 10 + terrainNoise(col / 18, row / 24) * 12 - 11);
  return (tone << 16) | (tone << 8) | Math.round(tone * 0.93);
}

const runways = hollowCoastServicePoints.filter(point => point.kind === 'runway');
const pads = hollowCoastServicePoints.filter(point => point.kind === 'helipad');

/** Paint on a runway. */
const marking = 0xd6d2c2;
/** A friendly runway's green threshold bars, the colour of the map's REARM marks. */
const friendlyGreen = 0x3fb563;

/**
 * Whether a runway point lies on one of a closed runway's white crosses: one 70 m from each end and one in the middle,
 * each as wide as the runway's paving inside its edge lines, with 3.5 m arms. They match the white X on the map (ADR 58).
 */
function onCross(x: number, z: number, width: number, length: number) {
  const halfWidth = width / 2 - 4, halfLength = 24, arm = 1.75;
  for (const centre of [-length / 2 + 70, 0, length / 2 - 70]) {
    const dz = z - centre;
    if (Math.abs(dz) > halfLength || Math.abs(x) > halfWidth) continue;
    if (Math.abs(Math.abs(x) * halfLength - Math.abs(dz) * halfWidth) / Math.hypot(halfWidth, halfLength) < arm) return true;
  }
  return false;
}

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

function runwayDecal({ label, friendly, runway: { x, z, surface, width, length } }: Extract<ServicePoint, { kind: 'runway' }>) {
  const map = texture(64, 1024, (u, v, col, row) => {
    const x = Math.abs(u - 0.5) * width, z = Math.abs(v - 0.5) * length, end = length / 2 - z;
    if (!friendly && onCross((u - 0.5) * width, (v - 0.5) * length, width, length)) return 0xf2efe6;
    const centerline = x < 0.5 && end > 60 && (z + 9) % 48 < 24;
    const edge = x > width / 2 - 1.8 && x < width / 2 - 0.9 && end > 4;
    const threshold = end > 8 && end < 26 && x > 2 && x < width / 2 - 4 && (x - 2) % 3.2 < 1.8;
    const aiming = end > 120 && end < 150 && x > 5 && x < 9;
    if (friendly && end > 2 && end < 6 && x < width / 2 - 1.8) return friendlyGreen;
    if (centerline || edge || threshold || aiming) return marking;
    // Broken bands of tyre rubber either side of the centreline near the touchdown zones.
    const rubber = Math.max(0, 1 - Math.abs(x - 2.4) / 2) * Math.max(0, 1 - Math.abs(end - 160) / 115);
    return asphalt(col, row, 104 - rubber * (12 + 26 * terrainNoise(col, row / 45)));
  });
  const material = new MeshBasicMaterial({ map, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const mesh = new Mesh(pavement(width, length, runwaySurface, false), material);
  mesh.name = `${label} runway`;
  mesh.position.set(x, surface, z);
  return mesh;
}

/** Put a door and a parking lead-in on the runway side of each hangar. All three fields share one draw. */
function apronDetails() {
  const vertices: number[] = [], colors: number[] = [];
  const paint = new Color(0xe0b858), door = new Color(0x495455), rail = new Color(0x929c91);
  for (const o of hollowCoastObstacles) {
    if (o.kind !== 'box' || !o.id.includes('-hangar-')) continue;
    const field = runways.find(({ runway }) => Math.abs(runway.x - o.x) < 150 && Math.abs(runway.z - o.z) < runway.length / 2)!;
    const { x, surface, width } = field.runway;
    const side = Math.sign(x - o.x);
    const front = o.x + side * (o.width / 2 + 0.03);
    const ground = surface - runwaySurface;
    const end = Math.abs(x - front) - width / 2 - 2;
    // Local coordinates run out of the door towards the strip. A vertical rectangle has constant
    // distance from the door, a painted rectangle has constant height above the apron.
    const panel = (d0: number, y0: number, d1: number, y1: number, span: number, color: Color) => {
      const dz = span * (d0 === d1 ? side : -side);
      for (const k of [0, 1, 2, 2, 1, 3]) {
        vertices.push(front + side * (k & 1 ? d1 : d0), ground + (k & 1 ? y1 : y0), o.z + (k < 2 ? -dz : dz));
        colors.push(color.r, color.g, color.b);
      }
    };
    const top = o.top - ground - 1.6;
    panel(0, 0, 0, top, o.length * 0.38, door);
    for (let y = 2; y < top; y += 2) panel(0.03, y, 0.03, y + 0.14, o.length * 0.38, rail);
    panel(0.04, 0, 0.04, top, 0.24, rail);
    panel(4, 0.04, end, 0.04, 0.28, paint);
    panel(4, 0.04, 4.55, 0.04, 4, paint);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  const mesh = new Mesh(geometry, new MeshBasicMaterial({
    vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  }));
  mesh.name = 'Hangar doors and apron markings';
  return mesh;
}

function helipads() {
  const map = texture(128, 128, (u, v, col, row) => {
    const x = (u - 0.5) * 2, z = (v - 0.5) * 2, r = Math.hypot(x, z);
    // Every Hollow Coast pad is friendly: a green service ring around the white H.
    const ring = r > 0.74 && r < 0.88;
    const h = (Math.abs(x) > 0.22 && Math.abs(x) < 0.32 && Math.abs(z) < 0.42) || (Math.abs(x) < 0.32 && Math.abs(z) < 0.05);
    return ring ? friendlyGreen : h ? 0xe8e2d0 : asphalt(col, row, 118);
  });
  const material = new MeshBasicMaterial({ map, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const group = new Group();
  group.name = 'Helipads';
  for (const { x, z, size, label } of pads) {
    const disc = new Mesh(pavement(size, size, padDeck, true), material);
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
  const mesh = new InstancedMesh(joined([pole, sock]), new MeshLambertMaterial({ vertexColors: true }),
    Object.keys(airfieldWindsocks).length);
  mesh.name = 'Windsocks';
  Object.values(airfieldWindsocks).forEach(({ x, z }, i) =>
    mesh.setMatrixAt(i, matrix.compose(position.set(x, hollowCoastGround(x, z) - 0.2, z), identity, scale.set(1, 1, 1))));
  mesh.computeBoundingSphere();
  return mesh;
}

// --- Trees ----------------------------------------------------------------------------------------------------------

/** Woods on the lower slopes and windbreaks on the plain, for a sense of height and speed when flying low. */
function makeTrees() {
  // Trees are grouped in 2 km cells, so the client can draw only the cells near the eye (`woodsCell`). Unlit, with
  // a darker shade on one side, because the many small faces of lit cones cost more than they show.
  const cone = new ConeGeometry(1, 1, 5, 2, true).translate(0, 0.5, 0);
  const sides = cone.getAttribute('position');
  cone.setAttribute('color', new Float32BufferAttribute(Array.from({ length: sides.count }, (_, i) => {
    // A wider, sunlit crown above a darker, narrower base.
    const y = sides.getY(i), radius = y === 0 ? 0.58 : 2;
    sides.setXYZ(i, radius * sides.getX(i), y === 0.5 ? 0.38 : y, radius * sides.getZ(i));
    const shade = 0.31 + 1.05 * y + 0.73 * Math.max(0, -0.55 * sides.getX(i) + 0.44 * sides.getZ(i));
    return [shade, shade, shade];
  }).flat(), 3));
  const material = new MeshBasicMaterial({ vertexColors: true });
  const cells = new Map<string, typeof coastTrees>();
  for (const spot of coastTrees) {
    const key = `${Math.floor(spot.x / woodsCell)},${Math.floor(spot.z / woodsCell)}`;
    const cell = cells.get(key) ?? [];
    cell.push(spot);
    cells.set(key, cell);
  }
  const woods = new Group();
  woods.name = 'Woods';
  const pine = new Color(0x30553c), moss = new Color(0x627737);
  let i = 0;
  for (const [key, cell] of cells) {
    const trees = new InstancedMesh(cone, material, cell.length);
    trees.name = `Woods ${key}`;
    cell.forEach(({ x, y, z, height, width }, k) => {
      position.set(x, y - 1, z);
      scale.set(width, height, width);
      trees.setMatrixAt(k, matrix.compose(position, identity, scale));
      trees.setColorAt(k, tint.lerpColors(pine, moss, terrainSeed(i++, 66)));
    });
    trees.computeBoundingSphere();
    woods.add(trees);
  }
  return woods;
}

/** The side of a cell of trees, in metres. */
export const woodsCell = 2000;

export const hollowCoast = new Group();
hollowCoast.name = 'Hollow Coast';
hollowCoast.add(makeSolids(), ...runways.map(runwayDecal), apronDetails(), helipads(), makeBeacons(), makeWindsocks(), makeTrees());
