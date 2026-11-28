import { Group, Mesh, MeshBasicMaterial, Shape, ShapeGeometry } from '@iwsdk/core';
import { maps } from '../shared/maps.ts';
import { outerTargets } from '../shared/missions/outer-island.ts';
import { box } from './geometry.ts';
import { makeOcean } from './island.scene-asset.ts';

const material = (color: number) => new MeshBasicMaterial({ color });
const sand = material(0xbfb491);
const grass = material(0x72846c);
const meadow = material(0x879171);
const pavement = material(0x4a555a);
const paint = material(0xf4e4b8);
const terracotta = material(0xa9654a);
const rock = material(0x566d63);

export const outerIsland = new Group();
outerIsland.name = 'Outer Island';
outerIsland.add(makeOcean(6800, -320));

function land(x: number, z: number, width: number, length: number, phase: number) {
  const shape = new Shape();
  for (let point = 0; point < 48; point++) {
    const angle = point * Math.PI / 24;
    const edge = 1 + 0.08 * Math.cos(3 * angle + phase) + 0.04 * Math.sin(5 * angle);
    const east = Math.cos(angle) * width * edge;
    const north = Math.sin(angle) * length * edge;
    if (point === 0) shape.moveTo(east, north);
    else shape.lineTo(east, north);
  }
  shape.closePath();
  const coast = new Mesh(new ShapeGeometry(shape).rotateX(-Math.PI / 2), sand);
  coast.position.set(x, -1.65, z);
  coast.renderOrder = 1;
  const field = new Mesh(coast.geometry, grass);
  field.position.set(x, 0, z);
  field.scale.set(0.95, 1, 0.97);
  outerIsland.add(coast, field);
}

land(0, -285, 880, 1240, 0.6);
land(1420, -990, 340, 590, 2.1);
land(-1220, -620, 270, 365, 4.1);

const { runway } = maps['outer-island'];
box(outerIsland, [runway.width, runway.thickness, runway.length], pavement,
  [runway.x, runway.surface - runway.thickness / 2, runway.z], 'Outer Island runway');
for (let z = runway.z - 250; z <= runway.z + 250; z += 50) {
  box(outerIsland, [1.5, 0.04, 19], paint, [runway.x, runway.surface, z]);
}
for (const [x, z] of [[400, 90], [400, 126], [400, 162]]) {
  box(outerIsland, [26, 9, 24], rock, [x, 4.5, z], 'Airfield hangar');
  box(outerIsland, [29, 2, 26], terracotta, [x, 9, z]);
}

for (const { position: [x, , z] } of outerTargets) {
  box(outerIsland, [104, 0.06, 100], meadow, [x, 0.025, z], 'Target clearing');
  box(outerIsland, [5, 23, 5], paint, [x + 68, 11.5, z], 'Range beacon');
  box(outerIsland, [8, 5, 8], terracotta, [x + 68, 24, z]);
}

for (const [x, z, width, height] of [[-440, 405, 160, 32], [-455, -100, 226, 41], [460, -670, 190, 37],
  [-365, -950, 163, 43], [1400, -1070, 95, 73], [-1200, -620, 85, 47]]) {
  box(outerIsland, [width, height, width * 0.8], rock, [x, height / 2, z], 'Coastal bluff').rotation.y = 0.37;
  box(outerIsland, [width * 0.68, 7, width * 0.51], grass, [x, height, z]).rotation.y = 0.37;
}

box(outerIsland, [13, 54, 13], paint, [1390, 27, -850], 'Lighthouse');
box(outerIsland, [18, 11, 18], terracotta, [1390, 56, -850]);
