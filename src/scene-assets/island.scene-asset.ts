import {
  CircleGeometry, DataTexture, Group, LinearFilter, LinearMipmapLinearFilter,
  Mesh, MeshBasicMaterial, Path, RepeatWrapping, RGBAFormat, Shape, ShapeGeometry, SRGBColorSpace, Vector2,
} from '@iwsdk/core';
import { airstrip } from '../shared/runway.ts';
import { maps, starterHelipad } from '../shared/maps.ts';
import { box } from './geometry.ts';
import { makeHelipad } from './helipad.ts';
import { beachRadius, beachHeight, islandCenterZ, islandStretch, seaLevel } from '../shared/terrain/islands.ts';
import { makeGrass } from './island-ground.ts';
import { makeAirfieldVegetation, makeRunwayDetails } from './island-landmarks.ts';

const material = (color: number) => new MeshBasicMaterial({ color });
function makeSea() {
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  const turn = Math.PI * 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = turn * x / size;
    const v = turn * y / size;
    const swell = Math.sin(2 * v + u + 0.66 * Math.sin(2 * u - v));
    const ripples = Math.sin(11 * v + 4 * u + 2 * Math.sin(3 * u - v));
    const glints = Math.max(0, ripples) ** 5 * (0.55 + 0.45 * Math.sin(5 * u + 3 * v));
    const tint = 10 * swell + 3 * ripples + 19 * glints;
    const offset = (y * size + x) * 4;
    pixels[offset] = 62 + tint;
    pixels[offset + 1] = 132 + tint;
    pixels[offset + 2] = 157 + tint;
    pixels[offset + 3] = 255;
  }
  const map = new DataTexture(pixels, size, size, RGBAFormat);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.repeat.setScalar(80);
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return new MeshBasicMaterial({ map });
}
const sand = material(0xc6b58b);
// Bias the pavement and its paint to keep both visible at the camera's far distances.
const road = new MeshBasicMaterial({
  color: 0x4a5b63, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
});
const pavementPaint = new MeshBasicMaterial({
  color: 0xe8dfc7, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
});
const white = material(0xe8dfc7);
const rust = material(0xb75d45);
const stone = material(0x49665c);
const seaMaterial = makeSea();

export function makeOcean(radius: number, z: number, shorelines: Vector2[][] = []) {
  let geometry;
  if (shorelines.length) {
    const outline = Array.from({ length: 36 }, (_, step) => {
      const angle = step * Math.PI / 18;
      return new Vector2(Math.cos(angle) * radius, Math.sin(angle) * radius);
    });
    const shape = new Shape(outline);
    shape.holes = shorelines.map((shoreline) => new Path(shoreline));
    geometry = new ShapeGeometry(shape);
    const uv = geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) / (2 * radius) + 0.5, uv.getY(i) / (2 * radius) + 0.5);
    }
  } else {
    geometry = new CircleGeometry(radius, 36);
  }
  const sea = new Mesh(geometry, seaMaterial);
  sea.name = 'Open water with swell and surface ripples';
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(0, seaLevel, z);
  sea.renderOrder = 2;
  return sea;
}

export const island = new Group();
island.name = 'Island airfield';
function disk(radius: number, y: number, color: MeshBasicMaterial, stretch = 1) {
  const mesh = new Mesh(new CircleGeometry(radius, 36), color);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, y, islandCenterZ);
  mesh.scale.y = stretch;
  island.add(mesh);
  return mesh;
}
// Render the beach and sea after the opaque ground so covered pixels can fail the depth test.
island.add(makeOcean(5300, islandCenterZ));
disk(beachRadius, beachHeight, sand, islandStretch).renderOrder = 1;
island.add(makeGrass());
island.add(makeHelipad(starterHelipad, maps.island.terrain));
island.add(makeAirfieldVegetation(), makeRunwayDetails(pavementPaint, white));
box(island, [airstrip.width, airstrip.thickness, airstrip.length], road,
  [airstrip.x, airstrip.surface - airstrip.thickness / 2, airstrip.z], 'Airstrip');
box(island, [224, 0.12, 9], road, [96, 0.10, 81], 'Service road');
for (const z of [54, 22, -10]) {
  box(island, [24, 11, 20], stone, [85, 5.5, z], 'Hangar');
  box(island, [27, 2, 23], rust, [85, 11, z]);
  box(island, [0.1, 7, 13], road, [72.96, 3.6, z]);
}
for (const [x, z] of [[-120, -188], [280, 122], [95, -452]]) {
  box(island, [8, 28, 8], white, [x, 14, z], 'Beacon');
  box(island, [10, 7, 10], rust, [x, 29, z]);
}
