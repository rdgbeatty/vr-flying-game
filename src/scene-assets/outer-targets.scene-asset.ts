import { CylinderGeometry, Group, Mesh } from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';
import { box } from './geometry.ts';

const slate = new PaintMaterial({ color: 0x3f505e });
const steel = new PaintMaterial({ color: 0x687986 });
// Lit up while the armour holds.
const shield = new PaintMaterial({ color: 0x72e2f8, emissive: 0x2f8ea6 });
const concrete = new PaintMaterial({ color: 0x696462 });
const shell = new PaintMaterial({ color: 0xa46643 });
const core = new PaintMaterial({ color: 0xffb765, emissive: 0x8a4a14 });

export const armoredTarget = new Group();
armoredTarget.name = 'Armored robot';
for (const x of [-4.3, 4.3]) box(armoredTarget, [2.6, 1.8, 8], slate, [x, 1.1, 0]);
const housing = new Mesh(new CylinderGeometry(3.2, 5.6, 4.5, 6), steel);
housing.position.y = 3.45;
armoredTarget.add(housing);
const shieldBand = new Mesh(new CylinderGeometry(3.6, 3.9, 0.52, 6), shield);
shieldBand.position.y = 5.05;
shieldBand.name = 'Armor indicator';
armoredTarget.add(shieldBand);

export const bunkerTarget = new Group();
bunkerTarget.name = 'Signal vault';
box(bunkerTarget, [24, 2.4, 18], concrete, [0, 1.2, 0]);
box(bunkerTarget, [19, 4.6, 14], concrete, [0, 3.7, 0]);
box(bunkerTarget, [8, 4.8, 8], core, [0, 5.6, 0], 'Vault core');
box(bunkerTarget, [21, 1.3, 15], shell, [0, 7.4, 0], 'Armor indicator');
