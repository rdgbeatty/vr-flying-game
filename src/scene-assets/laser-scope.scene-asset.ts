import {
  CapsuleGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, Object3D, SphereGeometry, TorusGeometry,
} from '@iwsdk/core';
import { box } from './geometry.ts';
import { missileLamp } from './missile-lamp.ts';
import { stencil } from './stencil.ts';
import { trigger, triggerBlock } from './trigger.ts';
import { PaintMaterial } from '../look/paint-material.ts';

// The laser scope's head, and the Bulwark nose's scope that carries it on a column from the roof
// ([ADR 85](../../docs/adr/85-gunner-stations.md)). The head has two steering grips, and its origin is its top edge, with +Z
// toward the gunner. LASER is on the front of the plate for when the scope is out and on its lower edge for when it is
// folded, and beside each a lit missile stands for every one left. Two keys on the head's shoulders zoom out and in, and a
// pointer between them slides along a scale on the rim. `client/laser-scope.ts` moves the parts.

const housing = new PaintMaterial({ color: 0x4a5040, shadowed: true });
const dark = new PaintMaterial({ color: 0x24261f, shadowed: true });
const steel = new PaintMaterial({ color: 0x8b9490, shadowed: true });
const brass = new PaintMaterial({ color: 0xa98a48, shadowed: true });
const yellow = new PaintMaterial({ color: 0xe0b83a, shadowed: true });
const rubber = new PaintMaterial({ color: 0x242725, shadowed: true });
const label = new PaintMaterial({ color: 0xd9694d, shadowed: true });
const ink = new PaintMaterial({ color: 0x24100c, shadowed: true });
const red = new MeshBasicMaterial({ color: 0xff3326 });
const key = new PaintMaterial({ color: 0xd8cfae, shadowed: true });

/** The glass, in metres, and its centre from the hinge while the head hangs straight down. */
export const scopeGlass = 0.098;
export const scopeCentre = [0, -0.13, 0.07] as const;
/** Where the zoom pointer stands for the first and last stop, in radians round the rim from the right. */
export const zoomScale = [2.14, 1.0] as const;
/** How many stops the scale is marked with. */
export const zoomMarks = 4;

const quarter = Math.PI / 2;
function part(parent: Object3D, geometry: ConstructorParameters<typeof Mesh>[0], material: PaintMaterial | MeshBasicMaterial,
  position: readonly [number, number, number] = [0, 0, 0], name = '') {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

/** The head of a laser scope. Each scope has its own. */
export function scopeHead() {
  const head = new Group();
  head.name = 'Scope head';
  head.userData.moving = true;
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
  mount.userData.moving = true;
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
    part(pivot, new CylinderGeometry(0.010, 0.010, 0.064, 8).rotateZ(quarter), steel, [side * 0.032, 0, 0]);
    const grip = part(pivot, new CapsuleGeometry(0.019, 0.074, 4, 12), rubber, [side * 0.070, 0, 0.006], side < 0 ? 'Scope left grip' : 'Scope right grip');
    grip.rotation.set(0.20, 0, side * 0.10);
    grip.userData.lamp = true;
    part(pivot, triggerBlock, steel, [side * 0.017, 0.050, 0.012]);
    const pull = trigger(side < 0 ? 'Scope left trigger' : 'Scope right trigger', side as 1 | -1);
    pull.position.set(side * 0.017, 0.044, 0.018);
    pivot.add(pull);
  }

  // The zoom keys, out on the left and in on the right, far enough from the grips and each other to press without looking.
  for (const side of [-1, 1]) {
    const arm = box(face, [0.05, 0.030, 0.022], dark, [side * 0.092, 0.092, -0.022]);
    arm.rotation.z = side * Math.PI / 4;
    const cap = new Group();
    cap.name = side < 0 ? 'Scope zoom out' : 'Scope zoom in';
    cap.userData.moving = true;
    cap.position.set(side * 0.108, 0.108, -0.004);
    face.add(cap);
    box(face, [0.046, 0.046, 0.016], dark, [side * 0.108, 0.108, -0.018]);
    box(cap, [0.038, 0.038, 0.016], key, [0, 0, 0], `${cap.name} key`).userData.lamp = true;
    box(cap, [0.024, 0.0055, 0.0012], ink, [0, 0, 0.0084]);
    if (side > 0) box(cap, [0.0055, 0.024, 0.0012], ink, [0, 0, 0.0084]);
  }
  for (let i = 0; i < zoomMarks; i++) {
    const angle = zoomScale[0] + (zoomScale[1] - zoomScale[0]) * i / (zoomMarks - 1);
    // The second stop is the usual view, so its mark is the one to find again.
    const usual = i === 1;
    const mark = box(face, [usual ? 0.006 : 0.004, 0.009 + i * 0.002, 0.002], usual ? key : ink, [Math.cos(angle) * 0.111, Math.sin(angle) * 0.111, 0.0098]);
    mark.rotation.z = angle - quarter;
  }
  const zoomPointer = new Group();
  zoomPointer.name = 'Scope zoom pointer';
  zoomPointer.userData.moving = true;
  face.add(zoomPointer);
  part(zoomPointer, new CylinderGeometry(0.0115, 0.0115, 0.006, 3).rotateX(quarter).rotateZ(-quarter), new MeshBasicMaterial({ color: 0xffd76a }), [0.128, 0, 0.006]);
  return head;
}

/**
 * The Bulwark nose's scope. The origin is the hinge at the head's top edge. Folded, the head swings up under the roof with
 * its glass away from the gunner, so only its back shows.
 */
export const laserScope = new Group();
laserScope.name = 'Laser scope';

// Unit lengths along +Y, stretched as the scope comes down.
part(laserScope, new CylinderGeometry(0.024, 0.024, 1, 14).translate(0, 0.5, 0), steel, [0, 0, -0.02], 'Scope column').userData.lamp = true;
part(laserScope, new CylinderGeometry(0.008, 0.008, 1, 8).translate(0, 0.5, 0), steel, [0, 0, -0.012], 'Scope rod').userData.lamp = true;
laserScope.add(scopeHead());

const handle = new Group();
handle.name = 'Scope handle';
handle.userData.moving = true;
laserScope.add(handle);
part(handle, new CapsuleGeometry(0.0105, 0.082, 4, 12).rotateZ(quarter), yellow, [0, 0, 0], 'Scope handle bar').userData.lamp = true;
for (const side of [-1, 1]) part(handle, new CylinderGeometry(0.0065, 0.0065, 0.034, 8), steel, [side * 0.036, 0.017, 0]);
box(handle, [0.09, 0.010, 0.014], steel, [0, 0.036, 0]);
box(handle, [0.014, 0.010, 0.09], steel, [0, 0.036, -0.036]);

// A little brass telescope over the head shows where the beam is looking.
const pointer = new Group();
pointer.name = 'Scope pointer';
pointer.userData.moving = true;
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
