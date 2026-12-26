import { CapsuleGeometry, CylinderGeometry, Group, Object3D, TorusGeometry } from '@iwsdk/core';
import { airframeMaterial, skin } from '../look/airframe-material.ts';
import { Skins } from './airframe.ts';

/** The Kestrel gunner's twin nose guns, in the helicopter's paint. Origin at the aim pivot. */
export const crewTurret = new Group();
crewTurret.name = 'Crew nose turret';
const swivel = new Group();
swivel.name = 'Turret swivel';
{
  const paint = airframeMaterial('kestrel'), fixed = new Skins(), turning = new Skins();
  fixed.add(new CylinderGeometry(0.20, 0.29, 0.16, 24), skin.nacelle, [0, -0.13, 0]);
  fixed.add(new TorusGeometry(0.205, 0.018, 8, 28).rotateX(Math.PI / 2), skin.frame, [0, -0.05, 0]);
  crewTurret.add(fixed.mesh('Turret collar', paint));
  turning.add(new CapsuleGeometry(0.19, 0.22, 8, 20).rotateX(Math.PI / 2), skin.shell);
  const rod = (front: number, back: number, length: number) => new CylinderGeometry(front, back, length, 12).rotateX(Math.PI / 2);
  for (const x of [-0.085, 0.085]) {
    turning.add(rod(0.050, 0.062, 0.12), skin.dark, [x, 0.015, -0.30]).add(rod(0.030, 0.034, 0.30), skin.steel, [x, 0.015, -0.46]);
    for (let i = 0; i < 4; i++) turning.add(rod(0.037, 0.037, 0.012), skin.dark, [x, 0.015, -0.40 - i * 0.05]);
    turning.add(rod(0.032, 0.028, 0.06), skin.dark, [x, 0.015, -0.6375]);
    const muzzle = new Object3D();
    muzzle.name = 'Muzzle';
    muzzle.position.set(x, 0.015, -0.6675);
    swivel.add(muzzle);
  }
  swivel.add(turning.mesh('Turret housing and guns', paint));
}
crewTurret.add(swivel);
