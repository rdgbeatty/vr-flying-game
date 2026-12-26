import {
  BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, IcosahedronGeometry,
  InstancedMesh, MeshBasicMaterial, Object3D, PlaneGeometry,
} from '@iwsdk/core';
import { airstrip } from '../shared/runway.ts';
import { terrainSeed } from '../shared/terrain/shapes.ts';
import { islandElevation } from './island-ground.ts';
import { PaintMaterial } from '../look/paint-material.ts';

export function makeRunwayDetails(paint: MeshBasicMaterial, bulbMaterial: MeshBasicMaterial) {
  const details = new Group();
  details.name = 'Runway paint and edge lights';
  const stripes = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), paint, 24);
  const mountMaterial = new MeshBasicMaterial({ color: 0x535950 });
  const mounts = new InstancedMesh(new CylinderGeometry(0.06, 0.09, 0.23, 5), mountMaterial, 30);
  const bulbs = new InstancedMesh(new CylinderGeometry(0.105, 0.105, 0.11, 6), bulbMaterial, 30);
  const placement = new Object3D();

  placement.scale.set(1.8, 1, 10);
  let index = 0;
  for (const end of [-1, 1]) for (const side of [-1, 1]) for (let stripe = 0; stripe < 3; stripe++) {
    placement.position.set(
      airstrip.x + side * (3.1 + stripe * 3.2),
      airstrip.surface + 0.012,
      airstrip.z + end * (airstrip.length / 2 - 8),
    );
    placement.updateMatrix();
    stripes.setMatrixAt(index++, placement.matrix);
  }
  placement.scale.set(1.4, 1, 15);
  for (let dash = 0; dash < 12; dash++) {
    placement.position.set(airstrip.x, airstrip.surface + 0.012, airstrip.z + 210 - dash * 38);
    placement.updateMatrix();
    stripes.setMatrixAt(index++, placement.matrix);
  }

  placement.scale.set(1, 1, 1);
  index = 0;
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

  details.add(stripes, mounts, bulbs);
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
  const tufts = new InstancedMesh(tuftGeometry, new MeshBasicMaterial({ side: DoubleSide }), 320);
  const placement = new Object3D();
  const color = new Color();
  const coolGrass = new Color(0x486143);
  const warmGrass = new Color(0x999162);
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
  const perGrove = 9;
  const treeCount = groves.length * perGrove;
  const trunks = new InstancedMesh(
    new CylinderGeometry(0.15, 0.23, 1, 5),
    new PaintMaterial({ color: 0x685842 }),
    treeCount,
  );
  const crowns = new InstancedMesh(
    new IcosahedronGeometry(1), new PaintMaterial({ flatShading: true }), treeCount,
  );
  const darkLeaves = new Color(0x4f734b);
  const paleLeaves = new Color(0x86945a);
  groves.forEach(([centerX, centerZ], grove) => {
    for (let tree = 0; tree < perGrove; tree++) {
      const i = grove * perGrove + tree;
      const angle = terrainSeed(i, 29) * Math.PI * 2;
      const radius = terrainSeed(i, 31) ** 0.6 * 30;
      const x = centerX + Math.cos(angle) * radius;
      const z = centerZ + Math.sin(angle) * radius;
      const y = islandElevation(x, z) - 0.25;
      const height = 3.1 + terrainSeed(i, 37) * 3.5;
      const width = height * (0.28 + terrainSeed(i, 41) * 0.16);

      placement.rotation.y = angle;
      placement.position.set(x, y + height * 0.25, z);
      placement.scale.set(1, height * 0.5, 1);
      placement.updateMatrix();
      trunks.setMatrixAt(i, placement.matrix);
      placement.position.y = y + height * 0.66;
      placement.scale.set(width, height * 0.40, width * 0.92);
      placement.updateMatrix();
      crowns.setMatrixAt(i, placement.matrix);
      crowns.setColorAt(i, color.lerpColors(darkLeaves, paleLeaves, terrainSeed(i, 43)));
    }
  });

  vegetation.add(tufts, trunks, crowns);
  return vegetation;
}
