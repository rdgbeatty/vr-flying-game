import { BufferGeometry, Color, Float32BufferAttribute, Mesh } from '@iwsdk/core';
import { landMaterial } from '../look/island-materials.ts';
import { airstrip } from '../shared/runway.ts';

import { maps } from '../shared/maps.ts';
import { beachHeight, islandCenterZ, grassRadius, islandStretch } from '../shared/terrain/islands.ts';
import { smoothstep, terrainNoise } from '../shared/terrain/shapes.ts';

export const islandElevation = (x: number, z: number) => maps.island.terrain.heightAt(x, z);

/** One draw's worth of ground for both training islands. */
export const islandGround = landMaterial();

export function makeGrass() {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const dampGrass = new Color(0x4b723a);
  const dryGrass = new Color(0x8a9d50);
  const dryCoast = new Color(0xc4b27a);
  const greensward = new Color(0x6d9244);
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
    color.multiplyScalar(1 + verge * Math.cos(dx * Math.PI / 24) * 0.12);
    positions.push(x, y, z);
    colors.push(color.r, color.g, color.b);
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

  // A low bank down to the beach, which does not go on under the grass. It is lit as the flat ground is, or it would be painted as rock.
  const rim = positions.length / 3 - segments, bank = positions.length / 3;
  for (let step = 0; step < segments; step++) for (const foot of [false, true]) {
    const i = 3 * (rim + step);
    positions.push(positions[i], foot ? beachHeight - 0.1 : positions[i + 1], positions[i + 2]);
    colors.push(colors[i], colors[i + 1], colors[i + 2]);
  }
  for (let step = 0; step < segments; step++) {
    const a = bank + 2 * step, b = bank + 2 * ((step + 1) % segments);
    indices.push(a, b, a + 1, a + 1, b, b + 1);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  for (let i = bank; i < positions.length / 3; i++) geometry.getAttribute('normal').setXYZ(i, 0, 1, 0);
  const grass = new Mesh(geometry, islandGround);
  grass.name = 'Grass with mown airfield verges';
  return grass;
}
