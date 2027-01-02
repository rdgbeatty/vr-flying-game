import {
  type BufferGeometry, CapsuleGeometry, CylinderGeometry, Group, MeshBasicMaterial, Object3D, TorusGeometry,
} from '@iwsdk/core';
import type { Vec3 } from '../shared/flight-math.ts';
import { plate } from './control-panel.scene-asset.ts';
import { add, part } from './fittings.ts';
import { box } from './geometry.ts';
import { missileLamp } from './missile-lamp.ts';
import { placard } from './placards.ts';
import { recenterBed, recenterKey } from './recenter-key.ts';
import { scopeHandles } from './scope-handles.ts';
import { PaintMaterial } from '../look/paint-material.ts';

// The laser scope's head, and the Bulwark nose's scope that carries it on a column from the roof
// ([ADR 85](../../docs/adr/85-gunner-stations.md)). The head has two steering grips, and its origin is its top edge, with +Z
// toward the gunner. LASER is on the front of the plate for when the scope is out and on its lower edge for when it is
// folded, and beside each a lit missile stands for every one left. The round RECENTER key is at the plate's end. Two keys on the
// head's shoulders zoom out and in, and a pointer between them slides along a scale on the rim. `client/laser-scope.ts` moves the
// parts.

const housing = new PaintMaterial({ color: 0x4a5040, shadowed: true });
const dark = new PaintMaterial({ color: 0x24261f, shadowed: true });
const steel = new PaintMaterial({ color: 0x8b9490, shadowed: true });
const brass = new PaintMaterial({ color: 0xa98a48, shadowed: true });
const yellow = new PaintMaterial({ color: 0xe0b83a, shadowed: true });
const ink = new PaintMaterial({ color: 0x24100c, shadowed: true });
const key = new PaintMaterial({ color: 0xd8cfae, shadowed: true });

/** The glass, in metres, and its centre from the hinge while the head hangs straight down. */
export const scopeGlass = 0.098;
export const scopeCentre = [0, -0.13, 0.07] as const;
/** Where the zoom pointer stands for the first and last stop, in radians round the rim from the right. */
export const zoomScale = [2.14, 1.0] as const;
/** The middle of the plate's height, and of the RECENTER key, from the middle of the glass. */
const plateY = -0.1465, keyAt = [-0.1050, -0.1343] as const;
/** How many stops the scale is marked with. */
export const zoomMarks = 4;

const quarter = Math.PI / 2;
function piece(parent: Object3D, geometry: BufferGeometry, material: PaintMaterial | MeshBasicMaterial, position: Vec3 = [0, 0, 0], name = '') {
  const mesh = add(parent, geometry, material, position);
  mesh.name = name;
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
  piece(face, new CylinderGeometry(0.119, 0.106, 0.060, 28).rotateX(quarter), housing, [0, 0, -0.032]);
  piece(face, new CylinderGeometry(0.094, 0.094, 0.006, 28).rotateX(quarter), dark, [0, 0, -0.064]);
  piece(face, new TorusGeometry(0.111, 0.0095, 8, 40), brass);
  piece(face, new TorusGeometry(0.100, 0.006, 8, 36), brass, [0, 0, -0.062]);
  box(face, [0.07, 0.04, 0.05], dark, [0, 0.120, -0.050], 'Scope hinge');
  const mount = new Object3D();
  mount.name = 'Scope glass';
  mount.userData.moving = true;
  face.add(mount);

  // The plate, with RECENTER at its left end. Nothing else on it is a key, so the rest is painted flat on dark.
  const bed = part(face, 'Scope plate', true);
  // Its rounded edges add 4 mm all round.
  add(bed, plate(0.162, 0.028, 0.025, 0.004), dark, [-0.003, plateY, -0.001]);
  recenterBed(bed, [keyAt[0], keyAt[1], 0], brass);
  recenterKey(face, [...keyAt, 0]);
  const name = part(face, 'Scope name', true, [-0.0290, plateY, 0]);
  placard(name, 'laser', 0.050, [0, 0, 0.0004]);
  placard(name, 'laser', 0.050, [0, -0.0184, -0.0135]).rotation.x = quarter;
  const lamp = missileLamp(0.036);
  for (let i = 0; i < 2; i++) for (const folded of [false, true]) {
    const x = 0.0190 + i * 0.0400;
    const light = add(face, lamp, new MeshBasicMaterial({ color: 0x7dff8a }), folded ? [x, plateY - 0.0186, -0.0135] : [x, plateY, 0.0010]);
    light.rotation.x = folded ? quarter : 0;
    light.name = `Scope lamp ${i + 1}${folded ? ' folded' : ''}`;
    light.userData.lamp = true;
  }

  scopeHandles(face, { hinge: [0.126, -0.018, -0.012], behind: 0.080, bar: housing, collar: brass, tone: 0x4a5040, hanger: 0.132 });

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
  piece(zoomPointer, new CylinderGeometry(0.0115, 0.0115, 0.006, 3).rotateX(quarter).rotateZ(-quarter), new MeshBasicMaterial({ color: 0xffd76a }), [0.128, 0, 0.006]);
  return head;
}

/**
 * The Bulwark nose's scope. The origin is the hinge at the head's top edge. Folded, the head swings up under the roof with
 * its glass away from the gunner, so only its back shows.
 */
export const laserScope = new Group();
laserScope.name = 'Laser scope';

// Unit lengths along +Y, stretched as the scope comes down.
piece(laserScope, new CylinderGeometry(0.024, 0.024, 1, 14).translate(0, 0.5, 0), steel, [0, 0, -0.02], 'Scope column').userData.lamp = true;
piece(laserScope, new CylinderGeometry(0.008, 0.008, 1, 8).translate(0, 0.5, 0), steel, [0, 0, -0.012], 'Scope rod').userData.lamp = true;
laserScope.add(scopeHead());

const handle = new Group();
handle.name = 'Scope handle';
handle.userData.moving = true;
laserScope.add(handle);
piece(handle, new CapsuleGeometry(0.0105, 0.082, 4, 12).rotateZ(quarter), yellow, [0, 0, 0], 'Scope handle bar').userData.lamp = true;
for (const side of [-1, 1]) piece(handle, new CylinderGeometry(0.0065, 0.0065, 0.034, 8), steel, [side * 0.036, 0.017, 0]);
box(handle, [0.09, 0.010, 0.014], steel, [0, 0.036, 0]);
box(handle, [0.014, 0.010, 0.09], steel, [0, 0.036, -0.036]);
