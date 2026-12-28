import {
  BoxGeometry, CapsuleGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, type BufferGeometry, type Material, type Object3D,
} from '@iwsdk/core';
import { plate } from './control-panel.scene-asset.ts';
import { stencil } from './stencil.ts';
import { trigger, triggerBlock } from './trigger.ts';
import { PaintMaterial } from '../look/paint-material.ts';

// The parts the glide bomb's console and the bomb's own cockpit share ([ADR 85](../../docs/adr/85-gunner-stations.md)), so
// the stick and the button a gunner learns in one are the same in the other.

export const glidePaint = {
  housing: new PaintMaterial({ color: 0x4a5040, shadowed: true }),
  dark: new PaintMaterial({ color: 0x24261f, shadowed: true }),
  steel: new PaintMaterial({ color: 0x8b9490, shadowed: true }),
  rubber: new PaintMaterial({ color: 0x1d211f, shadowed: true }),
  red: new PaintMaterial({ color: 0xc23a26, gloss: 0.5, shadowed: true }),
  /** What a hand takes to move something, as on the scope and the Seeker's lid. */
  yellow: new PaintMaterial({ color: 0xe2a52b, gloss: 0.4, shadowed: true }),
  ink: new PaintMaterial({ color: 0x14191a, shadowed: true }),
} as const;
const quarter = Math.PI / 2;
/** The middle of the stick's grip above its pivot. */
export const stickHeight = 0.125;

export function part(parent: Object3D, name: string, moving = false) {
  const group = new Group();
  group.name = name;
  group.userData.moving = moving;
  parent.add(group);
  return group;
}

export function add(parent: Object3D, geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0, name = '') {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

/** Gives a part a lit material of its own, which the client recolours. */
export function lamp(mesh: Mesh, name: string, color: number) {
  mesh.material = new MeshBasicMaterial({ color });
  mesh.name = name;
  mesh.userData.lamp = true;
  return mesh;
}

/** Letters `high` tall cut in a face that looks along +Z, centred on the parent's origin. */
export function faceLetters(parent: Object3D, word: string, high: number, wide = high * 0.72, material: Material = glidePaint.ink) {
  const holder = part(parent, `${word} letters`);
  holder.rotation.x = quarter;
  stencil(holder, word, wide, high, wide * 0.34, high / 2, 0, material);
  return holder;
}

/** A lit name plate that looks along +Z. */
export function namePlate(parent: Object3D, name: string, word: string, wide: number, high: number, x: number, y: number, z: number) {
  const holder = part(parent, `${word} plate`);
  holder.position.set(x, y, z);
  lamp(add(holder, new BoxGeometry(wide, high, 0.002), glidePaint.ink), name, 0x73706a);
  const letter = (wide - 0.010) / (word.length * 1.34);
  faceLetters(holder, word, high * 0.60, Math.min(letter, high * 0.50)).position.z = 0.0010;
  return holder;
}

/** The stick, with its pivot at the origin and one trigger for each hand on the inner side of the grip. The client shows one. */
export function glideStick(parent: Object3D) {
  const { steel, rubber, red } = glidePaint;
  const stick = part(parent, 'Glide stick', true);
  add(stick, new CylinderGeometry(0.0100, 0.0130, 0.080, 10), steel, 0, 0.040);
  add(stick, new CapsuleGeometry(0.0235, 0.078, 5, 14), rubber, 0, stickHeight, 0, 'Glide grip');
  // B or Y on the controller, under the same thumb, sets the bomb off, so it glows while one flies.
  lamp(add(stick, new CylinderGeometry(0.0105, 0.0105, 0.012, 14), red, 0, stickHeight + 0.066), 'Glide thumb button', 0x7c2a1f);
  for (const side of [1, -1] as const) {
    const finger = part(stick, side > 0 ? 'Glide trigger right' : 'Glide trigger left', true);
    add(finger, triggerBlock, steel, -0.038 * side, stickHeight + 0.054, 0.002);
    const pull = trigger('Glide trigger', side);
    pull.position.set(-0.038 * side, stickHeight + 0.048, 0.008);
    finger.add(pull);
  }
  return stick;
}

export const fireButton = { wide: 0.082, high: 0.046, travel: 0.006 } as const;
/** The button that launches a bomb and then sets it off, facing +Z. The word on it says which. */
export function glideFire(parent: Object3D) {
  const { dark } = glidePaint, { wide, high } = fireButton;
  const holder = part(parent, 'Glide fire');
  add(holder, plate(wide + 0.020, high + 0.020, 0.014, 0.010, [wide + 0.003, high + 0.003]), dark, 0, 0, 0.004);
  const button = part(holder, 'Glide fire button', true);
  lamp(add(button, new BoxGeometry(wide, high, 0.016), dark), 'Glide fire face', 0x7c2a1f);
  for (const [name, word, letter] of [['Glide fire word', 'FIRE', 0.0125], ['Glide detonate word', 'DETONATE', 0.0066]] as const) {
    const label = faceLetters(button, word, 0.019, letter);
    label.name = name;
    label.position.z = 0.0080;
    label.userData.moving = true;
  }
  return holder;
}
