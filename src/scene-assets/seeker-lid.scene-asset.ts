import { CapsuleGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, Object3D } from '@iwsdk/core';
import { box } from './geometry.ts';
import { missileLamp } from './missile-lamp.ts';
import { yokeGripHeight } from './powered-nose.scene-asset.ts';
import { stencil } from './stencil.ts';
import { PaintMaterial } from '../look/paint-material.ts';

// The Bulwark nose gunner's Seeker ([ADR 85](../../docs/adr/85-gunner-stations.md)): a lid on top of the turret's yoke,
// between the hands. Shut, it shows its name and a lit missile for each one left. Lifted by the yellow handle on its near
// edge it opens away like a laptop, with three missile windows and the lock bar on its inside. The origin is the hinge on
// the yoke's far side, with +Z toward the gunner; `client/seeker-lid.ts` turns the lid and lights the lamps.

const housing = new PaintMaterial({ color: 0x4a5040, shadowed: true });
const dark = new PaintMaterial({ color: 0x24261f, shadowed: true });
const steel = new PaintMaterial({ color: 0x8b9490, shadowed: true });
const yellow = new PaintMaterial({ color: 0xe0b83a, shadowed: true });
const label = new PaintMaterial({ color: 0x8fc3dc, shadowed: true });
const ink = new PaintMaterial({ color: 0x14191a, shadowed: true });

const quarter = Math.PI / 2;
/** The lid's width and depth, in metres. It fits between two gloved hands on the grips. */
const wide = 0.176, deep = 0.116;
/** Where the hinge sits on the yoke, clear above its control head. */
export const lidHinge = [0, yokeGripHeight + 0.060, -0.050] as const;
/** The handle's bar from the hinge while the lid is shut. */
export const lidHandle = [0, 0.012, deep + 0.022] as const;
/** The screen's working area, where the client puts the lock bar's lettering: its width and height, in metres. */
export const lidScreen = [0.164, 0.104] as const;

export const seekerLid = new Group();
seekerLid.name = 'Seeker lid';
box(seekerLid, [wide - 0.006, 0.010, deep - 0.004], dark, [0, -0.010, deep / 2], 'Lid tray');
for (const side of [-1, 1]) box(seekerLid, [0.026, 0.020, 0.018], steel, [side * 0.055, -0.006, -0.006]);
const pin = new Mesh(new CylinderGeometry(0.0055, 0.0055, wide - 0.02, 8).rotateZ(quarter), steel);
seekerLid.add(pin);

const lid = new Group();
lid.name = 'Seeker lid panel';
lid.userData.moving = true;
seekerLid.add(lid);
box(lid, [wide, 0.018, deep], housing, [0, 0.009, deep / 2]);
for (const side of [-1, 1]) {
  const post = new Mesh(new CylinderGeometry(0.006, 0.006, 0.026, 8).rotateX(quarter), steel);
  post.position.set(side * 0.044, lidHandle[1], deep + 0.010);
  lid.add(post);
}
const bar = new Mesh(new CapsuleGeometry(0.0105, 0.104, 4, 12).rotateZ(quarter), yellow);
bar.name = 'Seeker lid handle';
bar.position.set(...lidHandle);
lid.add(bar);

const missile = missileLamp(0.044);
function lamp(parent: Object3D, name: string, x: number, y: number, z: number) {
  const mesh = new Mesh(missile, new MeshBasicMaterial({ color: 0x7dff8a }));
  mesh.name = name;
  mesh.userData.lamp = true;
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

// Outside, read from above while the lid is shut.
box(lid, [0.084, 0.0016, 0.022], label, [0, 0.0184, 0.088]);
stencil(lid, 'SEEKER', 0.0085, 0.013, 0.0028, 0.0945, 0.0186, ink);
// Inside, facing the gunner once the lid stands up: the far edge of the screen is its lower edge.
const screen = new Group();
screen.name = 'Seeker lid screen';
screen.position.set(0, -0.0006, deep / 2);
screen.rotation.x = quarter;
lid.add(screen);
box(screen, [lidScreen[0], lidScreen[1], 0.0016], ink, [0, 0, 0]);
for (let i = 0; i < 3; i++) {
  const x = (i - 1) * 0.0535;
  box(lid, [0.050, 0.0014, 0.032], ink, [x, 0.0184, 0.040]);
  lamp(lid, `Seeker lid lamp ${i + 1} shut`, x, 0.0196, 0.040).rotation.x = -quarter;
  // A square frame round each window.
  for (const side of [-1, 1]) {
    box(screen, [0.052, 0.0016, 0.0016], steel, [x, 0.021 + side * 0.0215, 0.0026]);
    box(screen, [0.0016, 0.043, 0.0016], steel, [x + side * 0.0252, 0.021, 0.0026]);
  }
  lamp(screen, `Seeker lid lamp ${i + 1}`, x, 0.021, 0.0040);
}
