import { BoxGeometry, CylinderGeometry, Group, Mesh } from '@iwsdk/core';
import { box } from './geometry.ts';
import { PaintMaterial } from '../look/paint-material.ts';

// The enemies' vehicles and the Veteran missions' targets (ADR 64, ADR 90). TheaterView bakes each into one unlit, vertex-coloured draw, so neighbouring
// parts take clearly different colours. Vehicles face −z. Each fits its kind's hit volume (`target-hit-volume.ts`)
// apart from raised barrels. Charcoal and red are the enemy colours, as on North Field.

const charcoal = new PaintMaterial({ color: 0x3f3b39 });
const plate = new PaintMaterial({ color: 0x6d6a5e });
const olive = new PaintMaterial({ color: 0x585c3c });
const sand = new PaintMaterial({ color: 0xa08d63 });
const red = new PaintMaterial({ color: 0xc23527 });
const black = new PaintMaterial({ color: 0x1b1b1b });
const steel = new PaintMaterial({ color: 0x8c9294 });
const concrete = new PaintMaterial({ color: 0x8b8880 });
const shadow = new PaintMaterial({ color: 0x55534e });

const wheel = new CylinderGeometry(0.95, 0.95, 0.7, 9).rotateZ(Math.PI / 2);
function wheels(parent: Group, half: number, rows: readonly number[]) {
  for (const x of [-half, half]) for (const z of rows) {
    const tyre = new Mesh(wheel, black);
    tyre.position.set(x, 0.95, z);
    parent.add(tyre);
  }
}

/** A barrel raised `angle` radians, from a breech at (x, y, z), with a red muzzle band. */
function barrel(parent: Group, [x, y, z]: [number, number, number], length: number, radius: number, angle: number) {
  const gun = new Group();
  gun.position.set(x, y, z);
  gun.rotation.x = angle;
  const tube = new Mesh(new CylinderGeometry(radius * 0.8, radius, length, 8).rotateX(-Math.PI / 2), steel);
  tube.position.z = -length / 2;
  const band = new Mesh(new CylinderGeometry(radius * 1.4, radius * 1.4, 0.6, 8).rotateX(-Math.PI / 2), red);
  band.position.z = -length;
  gun.add(tube, band);
  parent.add(gun);
}

/** Four long barrels on a sandbagged mount: tall enough to tell from an ordinary AA gun at a kilometre. */
export const heavyFlak = new Group();
heavyFlak.name = 'Heavy flak site';
const bags = new Mesh(new CylinderGeometry(5.4, 5.6, 1.3, 10), sand);
bags.position.y = 0.65;
const pit = new Mesh(new CylinderGeometry(4.6, 4.6, 0.1, 10), shadow);
pit.position.y = 1.33;
const mount = new Mesh(new CylinderGeometry(1.7, 2.5, 1.8, 8), charcoal);
mount.position.y = 2.2;
heavyFlak.add(bags, pit, mount);
box(heavyFlak, [4.6, 2.2, 0.5], olive, [0, 4.1, -0.9], 'Gun shield');
box(heavyFlak, [3.4, 1.4, 2.2], charcoal, [0, 3.8, 0.5], 'Breech');
for (const x of [-1.5, 1.5]) for (const y of [3.7, 4.7]) barrel(heavyFlak, [x, y, -0.8], 7.5, 0.24, 0.75);

/** A six-wheeled truck with twin guns behind the cab. */
export const mobileFlak = new Group();
mobileFlak.name = 'Mobile AA';
box(mobileFlak, [3.6, 0.9, 7.8], charcoal, [0, 1.6, 0], 'Chassis');
box(mobileFlak, [3.4, 1.9, 2.0], olive, [0, 2.9, -2.7], 'Cab');
box(mobileFlak, [2.8, 0.6, 0.1], black, [0, 3.3, -3.72], 'Windscreen');
box(mobileFlak, [3.7, 0.35, 5.2], olive, [0, 2.15, 1.2], 'Deck');
const ring = new Mesh(new CylinderGeometry(1.4, 1.6, 0.9, 8), plate);
ring.position.set(0, 2.8, 1.3);
mobileFlak.add(ring);
box(mobileFlak, [3.2, 1.3, 0.3], red, [0, 3.8, 0.6], 'Gun shield');
for (const x of [-0.8, 0.8]) barrel(mobileFlak, [x, 3.8, 1.0], 5.2, 0.2, 0.85);
wheels(mobileFlak, 1.75, [-2.6, 0.9, 2.9]);

/** The body every enemy truck shares: a charcoal chassis and an olive cab, never the friendly haulers' teal. */
function truck(name: string) {
  const root = new Group();
  root.name = name;
  box(root, [3.8, 0.9, 7.6], charcoal, [0, 1.5, 0], 'Chassis');
  box(root, [3.5, 1.9, 2.1], olive, [0, 2.9, -2.5], 'Cab');
  box(root, [2.9, 0.6, 0.1], black, [0, 3.3, -3.6], 'Windscreen');
  wheels(root, 1.85, [-2.5, 0.6, 2.6]);
  return root;
}

/** The plain enemy truck, one round from any gun on Starter Island: a sand canvas load with a red band. */
export const enemyTruck = truck('Enemy truck');
box(enemyTruck, [3.7, 1.9, 4.6], sand, [0, 2.9, 1.3], 'Canvas load');
box(enemyTruck, [3.76, 0.5, 4.66], red, [0, 2.6, 1.3], 'Band');

/** The enemy truck with a flatbed and two long guns over the cab, which fires on a convoy. */
export const gunTruck = truck('Gun truck');
box(gunTruck, [3.7, 0.4, 4.6], olive, [0, 2.1, 1.3], 'Flatbed');
box(gunTruck, [1.3, 1.5, 1.3], plate, [0, 3.0, 1.4], 'Pedestal');
box(gunTruck, [2.8, 1.3, 0.3], red, [0, 3.9, 0.5], 'Gun shield');
for (const x of [-0.6, 0.6]) barrel(gunTruck, [x, 4.2, 0.6], 4.6, 0.18, 0.12);

/** A slab-sided truck: grey plate over the cab and load, with a red stripe. */
export const armoredTruck = new Group();
armoredTruck.name = 'Armored truck';
box(armoredTruck, [4.4, 1.1, 7.8], charcoal, [0, 1.6, 0], 'Chassis');
const hull = new Mesh(new BoxGeometry(4.2, 2.5, 4.9), plate);
hull.position.set(0, 3.3, 1.3);
armoredTruck.add(hull);
box(armoredTruck, [4.25, 0.45, 4.95], red, [0, 3.5, 1.3], 'Stripe');
box(armoredTruck, [3.9, 2.0, 2.3], plate, [0, 3.0, -2.5], 'Armored cab');
box(armoredTruck, [2.9, 0.28, 0.1], black, [0, 3.45, -3.7], 'Vision slit');
box(armoredTruck, [4.3, 1.1, 0.4], charcoal, [0, 1.7, -3.8], 'Ram');
box(armoredTruck, [1.6, 0.6, 1.6], charcoal, [0, 4.8, 1.3], 'Hatch');
wheels(armoredTruck, 2.1, [-2.5, 0.7, 2.7]);

/** A stepped concrete bunker under a thick slab, wider and paler than the Signal vault. */
export const hardenedBunker = new Group();
hardenedBunker.name = 'Hardened bunker';
box(hardenedBunker, [24, 2.6, 18], shadow, [0, 1.3, 0]);
box(hardenedBunker, [21, 3.0, 15.5], concrete, [0, 4.0, 0]);
box(hardenedBunker, [23, 1.7, 17], shadow, [0, 6.2, 0], 'Roof slab');
box(hardenedBunker, [17, 0.9, 11], concrete, [0, 7.5, 0], 'Burster layer');
for (const z of [-7.8, 7.8]) box(hardenedBunker, [12, 0.8, 0.3], black, [0, 4.3, z], 'Firing slit');
for (const z of [-3, 3]) box(hardenedBunker, [17.2, 0.12, 1.2], red, [0, 8, z], 'Roof stripe');
