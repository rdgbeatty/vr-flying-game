import {
  BufferGeometry, CapsuleGeometry, Color, Float32BufferAttribute, Matrix4, Object3D, SphereGeometry, Vector3,
} from '@iwsdk/core';
import type { Vec3 } from '../shared/flight-math.ts';
import { pipe } from './airframe.ts';
import { joinGeometry } from './cabin.ts';

// The player's own leather gloves: a closed fist with its cuff and sleeve running back along +Z. Origin at the grip.

const leather = 0x4a3122, cuff = 0xa66a3c, sleeve = 0x8a5a34;

/** The end of a pointing glove's finger, from the grip. */
export const gloveTip: Vec3 = [0, 0.016, -0.105];

/**
 * What a glove does: closes round an upright grip or over a level bar, holds its first finger out straight, or has it on the
 * trigger in front of a grip, standing or pulled flat ([ADR 106](../../docs/adr/106-triggers-stand-up.md)).
 */
export type GlovePose = 'fist' | 'bar' | 'point' | 'trigger' | 'pull';
/** `side` is 1 for the right hand. */
export function gloveGeometry(side: 1 | -1, pose: GlovePose) {
  const bar = pose === 'bar', point = pose === 'point', fires = pose === 'trigger' || pose === 'pull';
  const parts: BufferGeometry[] = [], holder = new Object3D(), color = new Color();
  const add = (geometry: BufferGeometry, hex: number, at: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1], turn: Vec3 = [0, 0, 0]) => {
    holder.position.set(...at);
    holder.scale.set(...scale);
    holder.rotation.set(...turn);
    holder.updateMatrix();
    const part = geometry.toNonIndexed().applyMatrix4(holder.matrix), count = part.getAttribute('position').count;
    part.deleteAttribute('uv');
    color.setHex(hex);
    part.setAttribute('color', new Float32BufferAttribute(Array.from({ length: count }, () => [color.r, color.g, color.b]).flat(), 3));
    parts.push(part);
  };
  const palm = new SphereGeometry(1, 14, 10);
  if (bar) {
    add(palm, leather, [0, 0.012, 0.022], [0.046, 0.027, 0.046], [0.35, 0, 0]);
    for (let i = 0; i < 4; i++) {
      const x = -0.034 + i * 0.0225;
      add(new CapsuleGeometry(0.0125, 0.030, 4, 8), leather, [x, 0.012, -0.024], [1, 1, 1], [1.1, 0, 0]);
      add(new CapsuleGeometry(0.0118, 0.022, 4, 8), leather, [x, -0.012, -0.030], [1, 1, 1], [0.1, 0, 0]);
    }
    add(pipe([[side * -0.040, 0, 0.024], [side * -0.054, -0.008, 0], [side * -0.040, -0.016, -0.020]], 0.0128, 8, 8), leather);
  } else {
    add(palm, leather, [side * 0.020, 0, 0.018], [0.030, 0.046, 0.042], [0, 0, side * -0.13]);
    if (point) add(pipe([[side * 0.016, 0.030, -0.012], [side * 0.008, 0.024, -0.058], [gloveTip[0], gloveTip[1], gloveTip[2] + 0.010]], 0.0112, 8, 8), leather);
    if (fires) {
      // Out from the knuckle and across the lever, with the thumb round the back, clear of the top.
      const z = pose === 'pull' ? -0.048 : -0.060, tip = z + (pose === 'pull' ? 0.004 : 0);
      add(pipe([[side * 0.030, 0.026, 0.002], [side * 0.029, 0.031, -0.026], [side * 0.014, 0.031, z - 0.002], [side * -0.010, 0.029, tip]], 0.0112, 12, 8), leather);
      add(new SphereGeometry(0.0112, 8, 6), leather, [side * -0.010, 0.029, tip]);
      add(pipe([[side * 0.016, 0.026, 0.034], [side * -0.008, 0.036, 0.034], [side * -0.027, 0.036, 0.008]], 0.0126, 8, 8), leather);
      add(new SphereGeometry(0.0126, 8, 6), leather, [side * -0.027, 0.036, 0.008]);
    }
    for (let i = point || fires ? 1 : 0; i < 4; i++) {
      const y = 0.030 - i * 0.0215;
      add(new CapsuleGeometry(0.0122, 0.028, 4, 8), leather, [side * 0.010, y, -0.030], [1, 1, 1], [0, 0, Math.PI / 2]);
      add(new CapsuleGeometry(0.0112, 0.020, 4, 8), leather, [side * -0.022, y - 0.002, -0.014], [1, 1, 1], [Math.PI / 2, 0, 0]);
    }
    if (!fires) add(pipe([[side * 0.018, 0.030, 0.028], [side * 0.002, 0.050, 0.012], [side * -0.016, 0.052, -0.006]], 0.0132, 8, 8), leather);
  }
  const from = bar ? 0 : side * 0.020;
  add(pipe([[from, 0, 0.045], [from * 0.8, -0.004, 0.11], [0, -0.006, 0.19]], 0.034, 8, 12), cuff);
  add(pipe([[0, -0.004, 0.175], [0, -0.004, 0.28], [0, 0, 0.40]], 0.047, 8, 12), sleeve);
  return joinGeometry(parts);
}

const aim = new Matrix4();
const up = new Vector3(0, 1, 0);
const elbow = new Vector3();
/**
 * Turns a glove so its sleeve runs back to where the player's elbow is likely to be. One that is `square` to its grip turns
 * less, so its finger lies across the trigger.
 */
export function pointGlove(glove: Object3D, side: 1 | -1, square = false) {
  elbow.set(side * 0.30, -0.52, 0.02).sub(glove.position);
  if (elbow.z < 0.12) elbow.z = 0.12;
  // A matrix that looks from the elbow to the hand has its +Z along the sleeve.
  aim.lookAt(elbow.normalize(), up.set(0, 0, 0), new Vector3(0, 1, 0));
  glove.quaternion.setFromRotationMatrix(aim);
  if (!square) return;
  const { x, y } = glove.rotation.reorder('YXZ');
  glove.rotation.set(x * 0.35, y * 0.55, 0);
}
