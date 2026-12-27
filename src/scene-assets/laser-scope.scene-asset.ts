import {
  CapsuleGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, Object3D, SphereGeometry, TorusGeometry,
} from '@iwsdk/core';
import { box } from './geometry.ts';
import { missileLamp } from './missile-lamp.ts';
import { stencil } from './stencil.ts';
import { PaintMaterial } from '../look/paint-material.ts';

// The Bulwark nose gunner's laser scope ([ADR 85](../../docs/adr/85-gunner-stations.md)): a periscope head on a column from
// the roof, with two steering grips and a yellow handle to haul it down by. The origin is the hinge at the head's top
// edge, with +Z toward the gunner. Folded, the head swings up under the roof with its glass away from the gunner, so only
// its back shows; `client/laser-scope.ts` moves the parts. LASER is on the front of the plate for when the scope is
// down and on its lower edge for when it is folded, and beside each a lit missile stands for every one left.

const housing = new PaintMaterial({ color: 0x4a5040, shadowed: true });
const dark = new PaintMaterial({ color: 0x24261f, shadowed: true });
const steel = new PaintMaterial({ color: 0x8b9490, shadowed: true });
const brass = new PaintMaterial({ color: 0xa98a48, shadowed: true });
const yellow = new PaintMaterial({ color: 0xe0b83a, shadowed: true });
const rubber = new PaintMaterial({ color: 0x242725, shadowed: true });
const label = new PaintMaterial({ color: 0xd9694d, shadowed: true });
const ink = new PaintMaterial({ color: 0x24100c, shadowed: true });
const red = new MeshBasicMaterial({ color: 0xff3326 });

/** The glass, in metres, and its centre from the hinge while the head hangs straight down. */
export const scopeGlass = 0.098;
export const scopeCentre = [0, -0.13, 0.07] as const;

const quarter = Math.PI / 2;
function part(parent: Object3D, geometry: ConstructorParameters<typeof Mesh>[0], material: PaintMaterial | MeshBasicMaterial,
  position: readonly [number, number, number] = [0, 0, 0], name = '') {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

export const laserScope = new Group();
laserScope.name = 'Laser scope';

// Unit lengths along +Y, stretched as the scope comes down.
part(laserScope, new CylinderGeometry(0.024, 0.024, 1, 14).translate(0, 0.5, 0), steel, [0, 0, -0.02], 'Scope column');
part(laserScope, new CylinderGeometry(0.008, 0.008, 1, 8).translate(0, 0.5, 0), steel, [0, 0, -0.012], 'Scope rod');

const head = new Group();
head.name = 'Scope head';
laserScope.add(head);
const face = new Group();
face.position.set(...scopeCentre);
head.add(face);
part(face, new CylinderGeometry(0.119, 0.106, 0.060, 28).rotateX(quarter), housing, [0, 0, -0.032]);
part(face, new CylinderGeometry(0.094, 0.094, 0.006, 28).rotateX(quarter), dark, [0, 0, -0.064]);
part(face, new TorusGeometry(0.111, 0.0095, 8, 40), brass);
part(face, new TorusGeometry(0.100, 0.006, 8, 36), brass, [0, 0, -0.062]);
box(face, [0.07, 0.04, 0.05], dark, [0, 0.120, -0.050], 'Scope hinge');
const mount = new Object3D();
mount.name = 'Scope glass';
face.add(mount);

const plate = new Group();
plate.position.set(0, -0.146, -0.006);
face.add(plate);
box(plate, [0.192, 0.036, 0.034], dark, [0, 0, 0]);
box(plate, [0.066, 0.022, 0.0016], label, [-0.056, 0, 0.0174]);
box(plate, [0.066, 0.0016, 0.022], label, [-0.056, -0.0184, 0]);
for (const [turn, x, y, z] of [[quarter, -0.056, 0, 0.0176], [Math.PI, -0.056, -0.0186, 0]] as const) {
  const words = new Group();
  words.position.set(x, y, z);
  words.rotation.x = turn;
  plate.add(words);
  stencil(words, 'LASER', 0.0085, 0.013, 0.0025, 0.0065, 0, ink);
}
const lamp = missileLamp(0.045);
for (let i = 0; i < 2; i++) {
  const x = 0.008 + i * 0.053;
  box(plate, [0.050, 0.027, 0.0012], ink, [x, 0, 0.0172]);
  box(plate, [0.050, 0.0012, 0.027], ink, [x, -0.0182, 0]);
  part(plate, lamp, new MeshBasicMaterial({ color: 0x7dff8a }), [x, 0, 0.0184], `Scope lamp ${i + 1}`).userData.lamp = true;
  const folded = part(plate, lamp, new MeshBasicMaterial({ color: 0x7dff8a }), [x, -0.0194, 0], `Scope lamp ${i + 1} folded`);
  folded.rotation.x = quarter;
  folded.userData.lamp = true;
}

// Each grip swings on its bracket across the glass when the head folds.
for (const side of [-1, 1]) {
  const pivot = new Group();
  pivot.name = side < 0 ? 'Scope left arm' : 'Scope right arm';
  pivot.userData.moving = true;
  pivot.position.set(side * 0.126, -0.018, -0.012);
  face.add(pivot);
  part(pivot, new CylinderGeometry(0.010, 0.010, 0.05, 8).rotateZ(quarter), steel, [side * 0.026, 0, 0]);
  const grip = part(pivot, new CapsuleGeometry(0.019, 0.074, 4, 12), rubber, [side * 0.058, 0, 0.006], side < 0 ? 'Scope left grip' : 'Scope right grip');
  grip.rotation.set(0.20, 0, side * 0.10);
}

const handle = new Group();
handle.name = 'Scope handle';
laserScope.add(handle);
part(handle, new CapsuleGeometry(0.0105, 0.082, 4, 12).rotateZ(quarter), yellow, [0, 0, 0], 'Scope handle bar');
for (const side of [-1, 1]) part(handle, new CylinderGeometry(0.0065, 0.0065, 0.034, 8), steel, [side * 0.036, 0.017, 0]);
box(handle, [0.09, 0.010, 0.014], steel, [0, 0.036, 0]);
box(handle, [0.014, 0.010, 0.09], steel, [0, 0.036, -0.036]);

// A little brass telescope over the head shows where the beam is looking.
const pointer = new Group();
pointer.name = 'Scope pointer';
pointer.position.set(0, 0.060, 0.045);
laserScope.add(pointer);
part(pointer, new TorusGeometry(0.036, 0.003, 6, 28).rotateX(quarter), steel);
part(pointer, new CylinderGeometry(0.005, 0.005, 0.05, 8), steel, [0, -0.030, 0]);
const barrel = new Group();
barrel.name = 'Scope pointer barrel';
barrel.userData.moving = true;
pointer.add(barrel);
part(barrel, new CylinderGeometry(0.0075, 0.0105, 0.058, 12).rotateX(-quarter), brass, [0, 0, -0.010]);
part(barrel, new SphereGeometry(0.0062, 8, 6), red, [0, 0, -0.041]);
