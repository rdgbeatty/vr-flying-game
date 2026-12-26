import { CapsuleGeometry, CylinderGeometry, Group, Mesh, Object3D } from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';

const painted = new PaintMaterial({ color: 0x51676f });
const metal = new PaintMaterial({ color: 0x293b40 });
const band = new PaintMaterial({ color: 0xe9ae64 });

export const crewTurret = new Group();
crewTurret.name = 'Crew nose turret';

const collar = new Mesh(new CylinderGeometry(0.20, 0.29, 0.16, 12), metal);
collar.name = 'Turret collar';
collar.position.y = -0.13;
crewTurret.add(collar);

const swivel = new Group();
swivel.name = 'Turret swivel';
const pod = new Mesh(new CapsuleGeometry(0.19, 0.22, 5, 12).rotateX(Math.PI / 2), painted);
pod.name = 'Turret housing';
swivel.add(pod);

const barrelGeometry = new CylinderGeometry(0.042, 0.055, 0.46, 8).rotateX(Math.PI / 2);
const tipGeometry = new CylinderGeometry(0.048, 0.048, 0.055, 8).rotateX(Math.PI / 2);
for (const x of [-0.085, 0.085]) {
  const barrel = new Mesh(barrelGeometry, metal);
  barrel.position.set(x, 0.015, -0.43);
  const tip = new Mesh(tipGeometry, band);
  tip.position.set(x, 0.015, -0.64);
  const muzzle = new Object3D();
  muzzle.name = 'Muzzle';
  muzzle.position.set(x, 0.015, -0.6675);
  swivel.add(barrel, tip, muzzle);
}
crewTurret.add(swivel);
