import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, Shape } from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';

const chassis = new PaintMaterial({ color: 0x343b3b });
const shell = new PaintMaterial({ color: 0x9c5543 });
const armor = new PaintMaterial({ color: 0xe19259 });
const signal = new PaintMaterial({ color: 0xf5c66e, emissive: 0x9d451d });

export const rangeTarget = new Group();
rangeTarget.name = 'Range robot';
const bodyProfile = new Shape();
bodyProfile.moveTo(-3.6, 1.15);
bodyProfile.lineTo(-3.2, 2.75);
bodyProfile.lineTo(-2.45, 3.4);
bodyProfile.lineTo(2.45, 3.4);
bodyProfile.lineTo(3.2, 2.75);
bodyProfile.lineTo(3.6, 1.15);
bodyProfile.closePath();
const hull = new Mesh(new ExtrudeGeometry(bodyProfile, {
  depth: 4.5, bevelSize: 0.24, bevelThickness: 0.24, bevelSegments: 1,
}), shell);
hull.position.z = -2.25;
hull.name = 'Faceted hull';
rangeTarget.add(hull);

const roller = new CylinderGeometry(1.18, 1.18, 1.3, 8).rotateZ(Math.PI / 2);
const track = new BoxGeometry(1.15, 2.34, 3.45);
for (const x of [-3.15, 3.15]) {
  const band = new Mesh(track, chassis);
  band.position.set(x, 1.18, 0);
  band.name = 'Track';
  rangeTarget.add(band);
  for (const z of [-1.72, 1.72]) {
    const wheel = new Mesh(roller, chassis);
    wheel.position.set(x, 1.18, z);
    rangeTarget.add(wheel);
  }
}
const collar = new Mesh(new CylinderGeometry(1.55, 1.85, 0.55, 8), chassis);
collar.position.y = 3.59;
const head = new Mesh(new CylinderGeometry(1.65, 1.25, 1.15, 6), armor);
head.name = 'Sensor head';
head.position.y = 4.42;
const visor = new Mesh(new BoxGeometry(2.12, 0.34, 0.19), signal);
visor.name = 'Range beacon';
visor.position.set(0, 4.55, 1.32);
rangeTarget.add(collar, head, visor);
