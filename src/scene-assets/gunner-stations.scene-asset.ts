import { Group, MeshBasicMaterial } from '@iwsdk/core';
import { box } from './geometry.ts';

const frame = new MeshBasicMaterial({ color: 0x394448 });
const trim = new MeshBasicMaterial({ color: 0x586567 });
const consolePaint = new MeshBasicMaterial({ color: 0x172426 });

// Eyepoint at the local origin, station forward along negative Z.
export const gunnerStations = new Group();
gunnerStations.name = 'Gunner station interiors';

function station(name: string) {
  const group = new Group();
  group.name = name;
  gunnerStations.add(group);
  box(group, [0.97, 0.085, 0.27], consolePaint, [-0.09, -0.53, -0.55], 'Low control console');
  return group;
}

const gunship = station('Port gunship station');
box(gunship, [2.15, 0.13, 0.32], frame, [0, 0.78, -0.80], 'Overhead window frame');
box(gunship, [2.15, 0.11, 0.28], frame, [0, -0.64, -0.80], 'Wide port window sill');
for (const x of [-1.04, 1.04]) {
  box(gunship, [0.09, 1.41, 0.13], trim, [x, 0.06, -0.86], 'Port window upright');
}
box(gunship, [0.43, 0.26, 0.056], consolePaint, [0.36, -0.26, -0.69], 'Scope housing');

const bulwark = station('Bulwark glazing');
const helicopter = station('Helicopter glazing');
for (const [group, width, depth] of [[bulwark, 1.47, 0.85], [helicopter, 1.78, 0.90]] as const) {
  box(group, [width, 0.08, 0.13], frame, [0, -0.58, -depth], 'Low window sill');
  for (const side of [-1, 1]) {
    const stanchion = box(group, [0.046, 1.11, 0.052], trim,
      [side * (width / 2 - 0.05), -0.005, -depth], 'Perimeter canopy strut');
    stanchion.rotation.z = side * 0.17;
  }
}
