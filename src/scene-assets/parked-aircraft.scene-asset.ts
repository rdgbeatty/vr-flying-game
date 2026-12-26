import { BoxGeometry, ConeGeometry, CylinderGeometry, Group, Mesh, SphereGeometry } from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';

// An enemy light aircraft parked on North Field's apron (ADR 67). It stands in for the apron's unarmored targets, so it
// fits inside the ground target's hit volume (`target-hit-volume.ts`): 7.6 m across, 5.8 m long and 2.6 m tall, nose
// to −z. TheaterView bakes the parts into one vertex-coloured draw, so the colours come from each part's material.
// Charcoal paint with red wingtips, a red fin and red-and-black roundels: the enemy colours of the map's ENEMY marks.

const paint = new PaintMaterial({ color: 0x3f3b39 });
const red = new PaintMaterial({ color: 0xb3291f });
const black = new PaintMaterial({ color: 0x151313 });
const glass = new PaintMaterial({ color: 0x5f7f86 });
const tyre = new PaintMaterial({ color: 0x1d1d1d });

export const parkedAircraft = new Group();
parkedAircraft.name = 'Parked enemy aircraft';

function part(name: string, geometry: BoxGeometry | ConeGeometry | CylinderGeometry | SphereGeometry,
  material: PaintMaterial, position: [number, number, number], scale?: [number, number, number]) {
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.position.set(...position);
  if (scale) mesh.scale.set(...scale);
  parkedAircraft.add(mesh);
  return mesh;
}

const sphere = new SphereGeometry(1, 12, 8);
part('Fuselage', sphere, paint, [0, 1.25, 0.1], [0.55, 0.55, 2.8]);
part('Canopy', sphere, glass, [0, 1.68, -0.75], [0.36, 0.34, 0.85]);
part('Spinner', new ConeGeometry(0.3, 0.5, 10).rotateX(-Math.PI / 2), black, [0, 1.2, -2.65]);
part('Propeller', new BoxGeometry(2.1, 0.12, 0.06), black, [0, 1.2, -2.5]);
part('Wing', new BoxGeometry(6, 0.14, 1.5), paint, [0, 1.0, -0.2]);
for (const side of [-1, 1]) {
  part('Red wingtip', new BoxGeometry(0.8, 0.14, 1.3), red, [side * 3.4, 1.0, -0.2]);
  part('Roundel', new CylinderGeometry(0.62, 0.62, 0.03, 20), red, [side * 2.05, 1.09, -0.2]);
  part('Roundel centre', new CylinderGeometry(0.28, 0.28, 0.03, 16), black, [side * 2.05, 1.11, -0.2]);
  part('Main wheel', new CylinderGeometry(0.32, 0.32, 0.18, 12).rotateZ(Math.PI / 2), tyre, [side * 1.1, 0.32, -0.45]);
}
part('Tail wheel', new CylinderGeometry(0.16, 0.16, 0.1, 10).rotateZ(Math.PI / 2), tyre, [0, 0.16, 2.5]);
part('Tailplane', new BoxGeometry(2.6, 0.1, 0.7), paint, [0, 1.35, 2.45]);
part('Red fin', new BoxGeometry(0.12, 1.2, 0.95), red, [0, 1.95, 2.45]);
