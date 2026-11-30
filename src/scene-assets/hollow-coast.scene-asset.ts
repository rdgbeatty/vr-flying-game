import {
  BoxGeometry, BufferGeometry, CircleGeometry, Color, ConeGeometry, CylinderGeometry, DataTexture, Float32BufferAttribute,
  Group, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  PlaneGeometry, Quaternion, RGBAFormat, SRGBColorSpace, Vector3,
} from '@iwsdk/core';
import type { ServicePoint } from '../shared/maps.ts';
import type { Obstacle } from '../shared/terrain/index.ts';
import {
  fbm, hollowCoastArea, hollowCoastGround, longValley, millbridge, PathDistance, slot,
} from '../shared/terrain/hollow-coast.ts';
import {
  hollowCoastAprons, hollowCoastObstacles, hollowCoastRoads, hollowCoastServicePoints, padDeck,
} from '../shared/terrain/hollow-coast-sites.ts';
import { terrainNoise, terrainSeed } from '../shared/terrain/shapes.ts';

// Hollow Coast's scenery. Every solid is drawn from its 9.1 obstacle volume: a unit box or cylinder scaled to the
// volume in an instanced mesh whose `userData.obstacles` lists the obstacle id of each instance. tests/scenery.test.ts
// checks that each drawn solid matches its volume exactly. Runways and helipads are flat decals over ground the terrain
// material already paints as paving, so where depth precision runs out at range the two look the same.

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

const boxGeometry = unitSolid(new BoxGeometry(1, 1, 1));
const builtColumn = unitSolid(new CylinderGeometry(1, 1, 1, 16));
// Rock pillars: strata bands and uneven faces in the vertex colours.
const rockColumn = unitSolid(new CylinderGeometry(1, 1, 1, 12, 8), (y, angle) => {
  const shade = 0.78 + 0.16 * Math.sin(y * 31 + Math.sin(angle * 3) * 0.8) + 0.08 * Math.cos(angle * 5);
  return [shade, shade, shade];
});
// Masts: red and white bands, five of each.
const mastColumn = unitSolid(new CylinderGeometry(1, 1, 1, 8, 10),
  (y) => Math.floor(y * 10 - 1e-6) % 2 ? [0.95, 0.94, 0.9] : [0.75, 0.12, 0.08]);

const townPalette = [0xd9cfb8, 0xc8b9a0, 0xb8a58a, 0xa86a50, 0x9a9a92, 0xd2c09a, 0xbfa98a, 0x8f7f6f];
function solidColor(o: Obstacle, i: number) {
  const id = o.id;
  if (id.startsWith('millbridge')) return townPalette[Math.floor(terrainSeed(i, 3) * townPalette.length)];
  if (id.includes('hangar')) return 0x7f8a84;
  if (id.includes('tower') && !id.startsWith('water')) return 0xd8d2c0;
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

function runwayDecal({ label, runway: { x, z, surface, width, length } }: Extract<ServicePoint, { kind: 'runway' }>) {
  const map = texture(64, 1024, (u, v, col, row) => {
    const x = Math.abs(u - 0.5) * width, z = Math.abs(v - 0.5) * length, end = length / 2 - z;
    const centerline = x < 0.5 && end > 60 && (z + 9) % 48 < 24;
    const edge = x > width / 2 - 1.8 && x < width / 2 - 0.9 && end > 4;
    const threshold = end > 8 && end < 26 && x > 2 && x < width / 2 - 4 && (x - 2) % 3.2 < 1.8;
    const aiming = end > 120 && end < 150 && x > 5 && x < 9;
    return centerline || edge || threshold || aiming ? 0xd6d2c2 : asphalt(col, row, 104);
  });
  const material = new MeshBasicMaterial({ map, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const mesh = new Mesh(new PlaneGeometry(width, length).rotateX(-Math.PI / 2), material);
  mesh.name = `${label} runway`;
  mesh.position.set(x, surface, z);
  return mesh;
}

function helipads() {
  const map = texture(128, 128, (u, v, col, row) => {
    const x = (u - 0.5) * 2, z = (v - 0.5) * 2, r = Math.hypot(x, z);
    const ring = r > 0.78 && r < 0.86;
    const h = (Math.abs(x) > 0.22 && Math.abs(x) < 0.32 && Math.abs(z) < 0.42) || (Math.abs(x) < 0.32 && Math.abs(z) < 0.05);
    return ring || h ? 0xe8e2d0 : asphalt(col, row, 118);
  });
  const material = new MeshBasicMaterial({ map, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const group = new Group();
  group.name = 'Helipads';
  for (const { x, z, size, label } of pads) {
    const disc = new Mesh(new CircleGeometry(size / 2, 32).rotateX(-Math.PI / 2), material);
    disc.name = label;
    disc.position.set(x, hollowCoastGround(x, z) + padDeck, z);
    group.add(disc);
  }
  return group;
}

// --- Trees ----------------------------------------------------------------------------------------------------------

/** Woods on the lower slopes and windbreaks on the plain, for a sense of height and speed when flying low. */
function makeTrees() {
  const roads = hollowCoastRoads.map(({ points, width }) => ({ path: new PathDistance(points, 24), width }));
  // The largest crown is about 5 m across from its centre. Leave room for it and a gap beyond it.
  const margin = 10;
  const inside = (x: number, z: number, box: { x: number; z: number; width: number; length: number }) =>
    Math.abs(x - box.x) <= box.width / 2 + margin && Math.abs(z - box.z) <= box.length / 2 + margin;
  const spots: [number, number, number][] = [];
  for (let i = 0; spots.length < 1500 && i < 60000; i++) {
    const x = hollowCoastArea.west + terrainSeed(i, 61) * (hollowCoastArea.east - hollowCoastArea.west);
    const z = hollowCoastArea.north + terrainSeed(i, 62) * (hollowCoastArea.south - hollowCoastArea.north);
    const ground = hollowCoastGround(x, z);
    if (ground < 8 || ground > 520) continue;
    if (fbm(x, z, 520, 3, 32) < 0.12 && terrainSeed(i, 63) > 0.08) continue;
    if (longValley.distance(x, z) < 40 || slot.distance(x, z) < 140) continue;
    if (Math.hypot(x - millbridge.x, z - millbridge.z) < millbridge.radius + 40) continue;
    if (runways.some(({ runway }) => Math.abs(x - runway.x) < 160 && Math.abs(z - runway.z) < runway.length / 2 + 260) ||
        hollowCoastAprons.some(apron => inside(x, z, apron)) ||
        pads.some(pad => Math.hypot(x - pad.x, z - pad.z) <= pad.size / 2 + 4 + margin) ||
        roads.some(({ path, width }) => path.distance(x, z) <= width / 2 + margin) ||
        hollowCoastObstacles.some(o => o.kind === 'box' ? inside(x, z, o) : Math.hypot(x - o.x, z - o.z) <= o.radius + margin)) continue;
    spots.push([x, ground, z]);
  }
  // Trees are grouped in 2 km cells, so the client can draw only the cells near the eye (`woodsCell`). Unlit, with
  // a darker shade on one side, because the many small faces of lit cones cost more than they show.
  const cone = new ConeGeometry(1, 1, 6, 1, true).translate(0, 0.5, 0);
  const sides = cone.getAttribute('position');
  cone.setAttribute('color', new Float32BufferAttribute(Array.from({ length: sides.count }, (_, i) => {
    const shade = 0.72 + 0.28 * Math.max(0, -0.55 * sides.getX(i) + 0.44 * sides.getZ(i)) + 0.12 * sides.getY(i);
    return [shade, shade, shade];
  }).flat(), 3));
  const material = new MeshBasicMaterial({ vertexColors: true });
  const cells = new Map<string, [number, number, number][]>();
  for (const spot of spots) {
    const key = `${Math.floor(spot[0] / woodsCell)},${Math.floor(spot[2] / woodsCell)}`;
    const cell = cells.get(key) ?? [];
    cell.push(spot);
    cells.set(key, cell);
  }
  const woods = new Group();
  woods.name = 'Woods';
  const pine = new Color(0x2f5443), moss = new Color(0x4e673f);
  let i = 0;
  for (const [key, cell] of cells) {
    const trees = new InstancedMesh(cone, material, cell.length);
    trees.name = `Woods ${key}`;
    cell.forEach(([x, y, z], k) => {
      const height = 9 + terrainSeed(i, 64) * 9, width = height * (0.2 + 0.08 * terrainSeed(i, 65));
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
hollowCoast.add(makeSolids(), ...runways.map(runwayDecal), helipads(), makeTrees());
