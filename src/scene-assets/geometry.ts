import { BoxGeometry, CylinderGeometry, Mesh, type Material, Object3D, SphereGeometry } from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';

export function box<T extends Material>(parent: Object3D, size: [number, number, number], material: T,
  position: [number, number, number], name = '') {
  const mesh = new Mesh(new BoxGeometry(...size), material);
  mesh.position.set(...position);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

const gunMetal = new PaintMaterial({ color: 0x2f3533 });
const pilotBarrel = new CylinderGeometry(0.032, 0.042, 1, 8).rotateX(Math.PI / 2);
const gunFairing = new SphereGeometry(1, 14, 8);

/**
 * The pilot's single fixed gun along the nose, ending at `muzzle` (the aircraft's `weaponMounts.gun.position`).
 * An optional fairing of the given size, centred on the barrel's rear, carries a gun mounted outside the skin.
 */
export function pilotGun(parent: Object3D, muzzle: [number, number, number], length: number,
  fairing?: { scale: [number, number, number]; material: Material }) {
  const [x, y, z] = muzzle;
  const barrel = new Mesh(pilotBarrel, gunMetal);
  barrel.name = 'Pilot gun barrel';
  barrel.scale.z = length;
  barrel.position.set(x, y, z + length / 2);
  parent.add(barrel);
  if (fairing) {
    const housing = new Mesh(gunFairing, fairing.material);
    housing.name = 'Pilot gun fairing';
    housing.scale.set(...fairing.scale);
    housing.position.set(x, y + fairing.scale[1] * 0.35, z + length);
    parent.add(housing);
  }
  const tip = new Object3D();
  tip.name = 'Pilot gun muzzle';
  tip.position.set(x, y, z);
  parent.add(tip);
}
