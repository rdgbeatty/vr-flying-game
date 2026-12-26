import {
  BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, Object3D,
} from '@iwsdk/core';
import { airstrip } from '../shared/runway.ts';
import { terrainSeed } from '../shared/terrain/shapes.ts';
import { islandElevation } from './island-ground.ts';
import { makeTrees } from './island-scenery.ts';
import { PaintMaterial } from '../look/paint-material.ts';

export function makeRunwayLights() {
  const details = new Group();
  details.name = 'Runway edge lights';
  const mounts = new InstancedMesh(new CylinderGeometry(0.06, 0.09, 0.23, 5), new PaintMaterial({ color: 0x535950 }), 30);
  const bulbs = new InstancedMesh(new CylinderGeometry(0.105, 0.105, 0.11, 6), new PaintMaterial({ color: 0xfff0c8, emissive: 0xd8b878 }), 30);
  const placement = new Object3D();
  let index = 0;
  for (const side of [-1, 1]) for (let light = 0; light < 15; light++) {
    const x = airstrip.x + side * (airstrip.width / 2 + 0.85);
    const z = airstrip.z + (light - 7) * 33;
    placement.position.set(x, 0.115, z);
    placement.updateMatrix();
    mounts.setMatrixAt(index, placement.matrix);
    placement.position.y = 0.285;
    placement.updateMatrix();
    bulbs.setMatrixAt(index++, placement.matrix);
  }

  details.add(mounts, bulbs);
  return details;
}

export function makeAirfieldVegetation() {
  const vegetation = new Group();
  vegetation.name = 'Grass tufts and tree groves';

  // Low tufts near both sides of the runway give the texture a three-dimensional scale.
  const tuftGeometry = new BufferGeometry();
  tuftGeometry.setAttribute('position', new Float32BufferAttribute([
    -0.28, 0, 0, 0.04, 0.68, 0.08, -0.16, 0, 0.07,
    -0.08, 0, -0.10, -0.22, 1, 0.15, 0.10, 0, -0.09,
    0.08, 0, 0.02, 0.45, 0.77, 0.22, 0.21, 0, 0.13,
    -0.06, 0, 0.18, 0.19, 0.63, -0.16, 0.04, 0, 0.26,
  ], 3));
  // Lit as the ground under them is.
  tuftGeometry.setAttribute('normal', new Float32BufferAttribute(Array.from({ length: 12 }, () => [0, 1, 0]).flat(), 3));
  const tufts = new InstancedMesh(tuftGeometry, new PaintMaterial({ side: DoubleSide, gloss: 0 }), 320);
  const placement = new Object3D();
  const color = new Color();
  const coolGrass = new Color(0x5a7f40);
  const warmGrass = new Color(0xa5ad5c);
  for (let i = 0; i < tufts.count; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const x = airstrip.x + side * (airstrip.width / 2 + 5 + terrainSeed(i, 3) ** 2 * 44);
    const z = airstrip.z + (terrainSeed(i, 5) - 0.5) * (airstrip.length + 76);
    // The service road crosses the eastern verge north of the hangars.
    const clearZ = side > 0 && z > 76 && z < 86 ? z + 10 : z;
    const scale = 0.40 + terrainSeed(i, 11) * 0.58;
    placement.position.set(x, islandElevation(x, clearZ) - 0.015, clearZ);
    placement.rotation.y = terrainSeed(i, 13) * Math.PI * 2;
    placement.scale.set(scale, scale * 0.48, scale);
    placement.updateMatrix();
    tufts.setMatrixAt(i, placement.matrix);
    tufts.setColorAt(i, color.lerpColors(coolGrass, warmGrass, terrainSeed(i, 23)));
  }

  const groves = [
    [-107, 185], [-163, -58], [-228, -293], [-283, -363],
    [144, -188], [189, -318], [334, -257], [264, 136],
  ] as const;
  const darkLeaves = new Color(0x3f6b34);
  const paleLeaves = new Color(0x8ba448);
  const trees = groves.flatMap(([centerX, centerZ], grove) => Array.from({ length: 9 }, (_, tree) => {
    const i = grove * 9 + tree;
    const angle = terrainSeed(i, 29) * Math.PI * 2;
    const radius = terrainSeed(i, 31) ** 0.6 * 30;
    const x = centerX + Math.cos(angle) * radius;
    const z = centerZ + Math.sin(angle) * radius;
    const height = 3.1 + terrainSeed(i, 37) * 3.5;
    return {
      x, y: islandElevation(x, z) - 0.25, z, height, width: height * (0.62 + terrainSeed(i, 41) * 0.3), turn: angle,
      color: new Color().lerpColors(darkLeaves, paleLeaves, terrainSeed(i, 43)),
    };
  }));

  vegetation.add(tufts, makeTrees('Tree groves', trees, true));
  return vegetation;
}
