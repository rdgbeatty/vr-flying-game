import {
  BoxGeometry, CapsuleGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, Object3D, SphereGeometry, type Material,
} from '@iwsdk/core';
import { plate } from './control-panel.scene-asset.ts';
import { box } from './geometry.ts';
import { bombLamp } from './missile-lamp.ts';
import { stencil } from './stencil.ts';
import { trigger, triggerBlock } from './trigger.ts';
import { PaintMaterial } from '../look/paint-material.ts';

// The Bulwark nose gunner's glide bomb console ([ADR 85](../../docs/adr/85-gunner-stations.md)): a screen under a strip with
// a lit bomb for each one left, over a shelf with the RIDE and SCREEN switch, a stick, and a big red lever that arms the
// bomb. Each part is a child of the group, built where it is easiest to draw. `client/glide-console.ts` puts them in the
// seat, either way round, and moves and lights them.

const housing = new PaintMaterial({ color: 0x4a5040, shadowed: true });
const dark = new PaintMaterial({ color: 0x24261f, shadowed: true });
const steel = new PaintMaterial({ color: 0x8b9490, shadowed: true });
const rubber = new PaintMaterial({ color: 0x1d211f, shadowed: true });
const red = new PaintMaterial({ color: 0xc23a26, gloss: 0.5, shadowed: true });
const cream = new PaintMaterial({ color: 0xe8e2cc, gloss: 0.5, shadowed: true });
/** The label on the strip is lit, so it reads in the shade of the frame. */
const amber = new MeshBasicMaterial({ color: 0xd9963c });
const ink = new PaintMaterial({ color: 0x14191a, shadowed: true });

const quarter = Math.PI / 2;
/** The screen's square face, in metres. */
export const glideScreenSize = 0.235;
/** The strip above the screen: how far its middle is above the screen's, and its height. */
export const glideStrip = { up: glideScreenSize / 2 + 0.041, high: 0.044 } as const;
/** Half the width of the screen's frame. */
export const glideFrame = glideScreenSize / 2 + 0.015;
/** The shelf's width and depth. */
export const glideShelf = [0.33, 0.156] as const;
/** The switch and the lever from the stick, along the shelf. The switch is on the free hand's side. */
export const glideSpread = { ride: -0.112, arm: 0.110 } as const;
/** The lever's handle from its pivot, and how far it leans from the middle to either stop, in radians. */
export const armLength = 0.105;
export const armLean = 0.62;
/** The middle of the stick's grip above its pivot, on the shelf. */
export const stickHeight = 0.125;

const part = (parent: Object3D, name: string) => {
  const group = new Group();
  group.name = name;
  parent.add(group);
  return group;
};
const add = (parent: Object3D, geometry: BoxGeometry | CylinderGeometry | CapsuleGeometry | SphereGeometry, material: Material,
  x: number, y: number, z: number, name = '') => {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
};
/** A part with a material of its own that the client lights. */
const lamp = (mesh: Mesh, name: string, color: number) => {
  mesh.material = new MeshBasicMaterial({ color });
  mesh.name = name;
  mesh.userData.lamp = true;
  return mesh;
};
/** A lit name plate on the shelf's top, with its word cut in it. */
function sign(parent: Object3D, name: string, word: string, wide: number, z: number) {
  const holder = part(parent, `${word} sign`);
  lamp(box(holder, [wide, 0.0016, 0.019], ink, [0, 0.0066, z]), name, 0x2b2e27);
  const letter = (wide - 0.012) / (word.length * 1.32);
  stencil(holder, word, letter, 0.0115, letter * 0.32, z + 0.0058, 0.0070, ink);
}

export const glideConsole = new Group();
glideConsole.name = 'Glide console';

// The screen, facing +Z, with the origin at the middle of its face.
const screen = part(glideConsole, 'Glide screen unit');
const frame = new Mesh(plate(glideFrame * 2, glideFrame * 2, 0.026, 0.016), dark);
screen.add(frame);
const strip = part(screen, 'Glide strip');
strip.position.set(0, glideStrip.up, 0.002);
strip.add(new Mesh(plate(glideFrame * 2, glideStrip.high, 0.030, 0.010), housing));
const title = part(strip, 'Glide title');
title.position.set(-0.080, 0, 0);
title.rotation.x = quarter;
box(title, [0.078, 0.0016, 0.023], amber, [0, 0.0010, 0]);
stencil(title, 'GLIDE', 0.0095, 0.0135, 0.0032, 0.0068, 0.0014, ink);
const bomb = bombLamp(0.036);
for (let i = 0; i < 3; i++) {
  const x = 0.012 + i * 0.045;
  box(strip, [0.041, 0.024, 0.0016], ink, [x, 0, 0.0008]);
  const light = lamp(new Mesh(bomb), `Glide lamp ${i + 1}`, 0x7dff8a);
  light.position.set(x, 0, 0.0022);
  strip.add(light);
}
box(screen, [0.090, 0.17, 0.034], housing, [0, -0.135, -0.036], 'Glide bracket');
const face = new Object3D();
face.name = 'Glide screen';
face.position.z = 0.002;
face.userData.moving = true;
screen.add(face);

// The shelf's top is the plane y = 0, with +Z toward the gunner and the stick's pivot at the origin.
const shelf = part(glideConsole, 'Glide shelf');
box(shelf, [glideShelf[0], 0.032, glideShelf[1]], housing, [0, -0.016, 0]);
box(shelf, [glideShelf[0] + 0.008, 0.010, 0.012], dark, [0, -0.004, glideShelf[1] / 2 + 0.002]);
add(shelf, new CylinderGeometry(0.036, 0.046, 0.020, 20), rubber, 0, 0.010, 0);

const ride = part(shelf, 'Glide ride switch');
box(ride, [0.074, 0.012, 0.144], dark, [0, 0, 0]);
sign(ride, 'Glide ride sign', 'RIDE', 0.050, -0.054);
sign(ride, 'Glide screen sign', 'SCREEN', 0.062, 0.054);
add(ride, new CylinderGeometry(0.014, 0.016, 0.008, 16), steel, 0, 0.009, 0);
const flip = part(ride, 'Glide ride lever');
flip.position.y = 0.008;
flip.userData.moving = true;
add(flip, new CylinderGeometry(0.0085, 0.0060, 0.038, 10), steel, 0, 0.020, 0);
add(flip, new SphereGeometry(0.0125, 14, 10), cream, 0, 0.043, 0, 'Glide ride knob');

const arm = part(shelf, 'Glide arm');
box(arm, [0.080, 0.012, 0.150], dark, [0, 0, 0]);
box(arm, [0.016, 0.0016, 0.082], ink, [0, 0.0066, 0]);
sign(arm, 'Glide safe sign', 'SAFE', 0.052, -0.060);
sign(arm, 'Glide arm sign', 'ARM', 0.046, 0.060);
const lever = part(arm, 'Glide arm lever');
lever.userData.moving = true;
add(lever, new CylinderGeometry(0.0085, 0.0100, armLength, 10), steel, 0, armLength / 2, 0);
add(lever, new CapsuleGeometry(0.0145, 0.066, 5, 14).rotateZ(quarter), red, 0, armLength, 0, 'Glide arm handle');

const stick = part(shelf, 'Glide stick');
stick.userData.moving = true;
add(stick, new CylinderGeometry(0.0100, 0.0130, 0.080, 10), steel, 0, 0.040, 0);
add(stick, new CapsuleGeometry(0.0235, 0.078, 5, 14), rubber, 0, stickHeight, 0, 'Glide grip');
// The button that sets the bomb off glows while one flies: B or Y on the controller, under the same thumb.
lamp(add(stick, new CylinderGeometry(0.0105, 0.0105, 0.012, 14), red, 0, stickHeight + 0.066, 0), 'Glide button', 0x7c2a1f);
// One trigger for each hand, on the inner side of the grip, where the hand does not hide it. The client shows one.
for (const side of [1, -1] as const) {
  const finger = part(stick, side > 0 ? 'Glide trigger right' : 'Glide trigger left');
  finger.userData.moving = true;
  const pin = new Mesh(triggerBlock, steel);
  pin.position.set(-0.038 * side, stickHeight + 0.054, 0.002);
  finger.add(pin);
  const pull = trigger('Glide trigger', side);
  pull.position.set(-0.038 * side, stickHeight + 0.048, 0.008);
  finger.add(pull);
}

// The post down to the turret's floor, upright in the seat, from its top at the origin.
const post = part(glideConsole, 'Glide post');
add(post, new CylinderGeometry(0.019, 0.023, 0.20, 12), steel, 0, -0.10, 0);
add(post, new CylinderGeometry(0.055, 0.064, 0.016, 18), housing, 0, -0.196, 0);
