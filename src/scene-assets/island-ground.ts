import {
  BufferGeometry, Color, DataTexture, Float32BufferAttribute, LinearFilter, LinearMipmapLinearFilter,
  Mesh, MeshBasicMaterial, RepeatWrapping, RGBAFormat, SRGBColorSpace,
} from '@iwsdk/core';
import { airstrip } from '../shared/runway.ts';

import { maps } from '../shared/maps.ts';
import { islandCenterZ, grassRadius, islandStretch } from '../shared/terrain/islands.ts';
import { smoothstep, terrainNoise } from '../shared/terrain/shapes.ts';

export const islandElevation = (x: number, z: number) => maps.island.terrain.heightAt(x, z);

function grassDetail() {
  // Tile only the close detail. The underlying field colours vary over the whole island.
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
    const clumps = terrainNoise(x / size * 12, z / size * 12, 12);
    const grain = terrainNoise(x / size * 64, z / size * 64, 64);
    const tone = Math.round(210 + clumps * 26 + grain * 16);
    const offset = (z * size + x) * 4;
    pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = tone;
    pixels[offset + 3] = 255;
  }
  const map = new DataTexture(pixels, size, size, RGBAFormat);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export const terrainDetail = grassDetail();

export function makeGrass() {
  const positions: number[] = [];
  const colors: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  const dampGrass = new Color(0x406941);
  const dryGrass = new Color(0x9ca064);
  const dryCoast = new Color(0xafa06c);
  const greensward = new Color(0x728c53);
  const color = new Color();
  const segments = 96;
  const rings = 36;

  function vertex(x: number, z: number, distance: number) {
    const y = islandElevation(x, z);
    const variation = 0.70 * terrainNoise(x / 80, z / 80) + 0.30 * terrainNoise(x / 20, z / 20);
    const dx = x - airstrip.x;
    const dz = z - airstrip.z;
    const verge = (1 - smoothstep(65, 163, Math.abs(dx))) *
      (1 - smoothstep(airstrip.length / 2 + 30, airstrip.length / 2 + 130, Math.abs(dz)));
    color.lerpColors(dampGrass, dryGrass, variation);
    color.lerp(greensward, verge * 0.56);
    color.lerp(dryCoast, smoothstep(0.92, 1, distance) * 0.73);
    const grade = islandElevation(x + 3, z + 4) - y;
    color.multiplyScalar(1 + verge * Math.cos(dx * Math.PI / 24) * 0.12 + grade * 0.085);
    positions.push(x, y, z);
    colors.push(color.r, color.g, color.b);
    uv.push(x / 12, z / 12);
  }

  vertex(0, islandCenterZ, 0);
  for (let ring = 1; ring <= rings; ring++) for (let step = 0; step < segments; step++) {
    const angle = step * (Math.PI * 2) / segments;
    const radius = grassRadius * ring / rings;
    vertex(Math.cos(angle) * radius, islandCenterZ + Math.sin(angle) * radius * islandStretch, ring / rings);
    const current = 1 + (ring - 1) * segments + step;
    const next = 1 + (ring - 1) * segments + (step + 1) % segments;
    if (ring === 1) indices.push(0, next, current);
    else {
      const inner = current - segments;
      indices.push(inner, next, current, inner, next - segments, next);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  const grass = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, map: terrainDetail }));
  grass.name = 'Grass with mown airfield verges';
  return grass;
}
