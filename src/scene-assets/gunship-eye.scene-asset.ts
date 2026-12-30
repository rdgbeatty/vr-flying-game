import { Group, MeshBasicMaterial, SphereGeometry } from '@iwsdk/core';
import { tube } from './cabin.ts';
import { plate } from './control-panel.scene-asset.ts';
import { add, box, handle, part, red, rod, role } from './fittings.ts';
import { missileLamp } from './missile-lamp.ts';
import { placard } from './placards.ts';
import { trigger, triggerBlock } from './trigger.ts';
import { PaintMaterial } from '../look/paint-material.ts';

// The Portside gunner's laser scope, the gunship's eye ([ADR 85](../../docs/adr/85-gunner-stations.md)): a screen that lies face
// down in a box beside the right leg, like the lid of a case. Hauled up by its yellow handle it stands on two posts, with the
// same grips, triggers and zoom keys as the round scope, while a camera ball swings down outside the window and looks along
// the beam. Everything is in the seat's frame, eye at the origin; `client/gunship-eye.ts` moves it.

const quarter = Math.PI / 2;
/** The picture, in metres, and how square its corners are. */
export const eyeScreen = { width: 0.310, height: 0.205, power: 10 } as const;
/** The box's foot in the seat, and how far it is turned to the gunner, in radians. */
export const eyeFoot = { position: [0.520, -0.560, -0.350], turn: -1.20 } as const;
/** The lid's hinge in the box, away and up on its posts. */
export const eyeHinge = { away: 0.032, up: 0.197, z: -0.118 } as const;
/** The middle of the screen and the handle, over the hinge. */
const middle = 0.140;
const { width, height } = eyeScreen;
export const eyeHandle = middle + height / 2 + 0.052;
/** Where the camera ball's arm hangs, over the window outside, and how far below it the ball is. */
export const eyeSwing = { position: [0.930, 0.520, -0.800], turn: -0.80, drop: 0.300 } as const;

const key = new PaintMaterial({ color: 0xd8cfae, shadowed: true }), ink = new PaintMaterial({ color: 0x24100c, shadowed: true });
const rubber = new PaintMaterial({ color: 0x242725, shadowed: true });
const lens = new PaintMaterial({ color: 0x1a3c52, gloss: 0.9, shadowed: true });

export const gunshipEye = new Group();
gunshipEye.name = 'Gunship eye';
const foot = part(gunshipEye, 'Eye foot', true);
add(foot, plate(0.390, 0.350, 0.050, 0.024), role.dash, [0, -0.028, 0.040], [-quarter, 0, 0]);
add(foot, plate(0.362, 0.322, 0.004, 0.016), role.dark, [0, -0.001, 0.040], [-quarter, 0, 0]);
// It stands on the deck, and its near lip says what it is and what is left.
add(foot, rod(0.030, 0.500, 0.026), role.metal, [0, -0.300, 0.030]);
add(foot, rod(0.090, 0.022, 0.060), role.pad, [0, -0.548, 0.030]);
const lip = part(foot, 'Eye lip', false, [0, -0.028, 0.2215], [-0.30, 0, 0]);
placard(lip, 'laser', 0.092, [-0.080, 0, 0.0020]);
const lamp = missileLamp(0.048);
for (let i = 0; i < 2; i++) {
  const x = 0.020 + i * 0.060;
  add(lip, box(0.053, 0.030, 0.0016), role.dark, [x, 0, 0.0016]);
  const light = add(lip, lamp, new MeshBasicMaterial({ color: 0x7dff8a, toneMapped: false }), [x, 0, 0.0030]);
  light.name = `Scope lamp ${i + 1}`;
  light.userData.lamp = true;
}
for (const side of ['left', 'right']) add(part(foot, `Eye ${side} post`, true), rod(0.011, 1).translate(0, 0.5, 0), role.metal);

const lid = part(foot, 'Eye lid', true);
add(lid, plate(width + 0.046, height + 0.046, 0.034, 0.028), role.brass, [0, middle, -0.020]);
add(lid, plate(width - 0.03, height - 0.03, 0.006, 0.020), role.wall, [0, middle, -0.039]);
placard(lid, 'laser', 0.130, [0, middle, -0.0455]).rotation.x = Math.PI;
add(lid, plate(width + 0.020, height + 0.020, 0.006, 0.018), role.dark, [0, middle, -0.002]);
add(lid, rod(0.009, 0.250), role.metal, [0, 0.004, -0.014], [0, 0, quarter]);
for (const side of [-1, 1]) add(lid, box(0.018, 0.030, 0.016), role.metal, [side * 0.080, 0.012, -0.018]);
part(lid, 'Scope glass', true, [0, middle, 0.0022]);
const grab = part(lid, 'Scope handle', true, [0, eyeHandle, -0.004]);
handle(grab, 'Scope handle bar', [[-0.075, 0, 0], [-0.025, 0, 0], [0.025, 0, 0], [0.075, 0, 0]], 0.0130);
for (const side of [-1, 1]) add(grab, box(0.014, 0.040, 0.016), role.metal, [side * 0.058, -0.022, -0.004]);
for (const side of [-1, 1] as const) {
  const name = side < 0 ? 'left' : 'right';
  const arm = part(lid, `Scope ${name} arm`, true, [side * (width / 2 + 0.020), middle - 0.010, -0.022]);
  add(arm, rod(0.008, 0.050), role.metal, [side * 0.024, 0, 0], [0, 0, quarter]);
  const grip = add(arm, tube([[side * 0.056, -0.055, 0.004], [side * 0.056, -0.020, 0.004], [side * 0.056, 0.015, 0.004], [side * 0.056, 0.045, 0.004]], 0.0165, 16, 14), rubber);
  grip.name = `Scope ${name} grip`;
  grip.userData.lamp = true;
  for (const end of [-0.060, 0.050]) add(arm, rod(0.0175, 0.012), role.dark, [side * 0.056, end, 0.004]);
  add(arm, triggerBlock, role.metal, [side * 0.034, 0.032, 0.010]);
  const pull = trigger(`Scope ${name} trigger`, side);
  pull.position.set(side * 0.034, 0.026, 0.016);
  arm.add(pull);
  // The zoom keys are on the top corners, out on the left and in on the right.
  const x = side * (width / 2 - 0.016), y = middle + height / 2 + 0.040;
  add(lid, plate(0.052, 0.044, 0.016, 0.008), role.dark, [x, y, -0.010]);
  add(lid, box(0.030, 0.024, 0.014), role.metal, [x, y - 0.028, -0.018]);
  const cap = part(lid, side < 0 ? 'Scope zoom out' : 'Scope zoom in', true, [x, y, -0.002]);
  const face = add(cap, box(0.042, 0.034, 0.016), key);
  face.name = `${cap.name} key`;
  face.userData.lamp = true;
  add(cap, box(0.024, 0.0055, 0.0012), ink, [0, 0, 0.0084]);
  if (side > 0) add(cap, box(0.0055, 0.024, 0.0012), ink, [0, 0, 0.0084]);
}

const swing = part(gunshipEye, 'Eye swing', true);
add(swing, rod(0.026, 0.12), role.metal, [0, 0, 0], [0, 0, quarter]);
const drop = part(swing, 'Eye arm', true);
add(drop, tube([[0, 0, 0], [0, -0.06, -0.030], [0, -0.17, -0.035], [0, -0.215, -0.030]], 0.014, 30, 10), role.metal);
add(drop, tube([[-0.086, -0.300, -0.030], [-0.066, -0.232, -0.030], [0, -0.212, -0.030], [0.066, -0.232, -0.030], [0.086, -0.300, -0.030]], 0.009, 24, 8), role.metal);
const ball = part(drop, 'Eye ball', true, [0, -eyeSwing.drop, -0.030]);
add(ball, new SphereGeometry(0.078, 24, 16), role.frame);
add(ball, plate(0.088, 0.064, 0.030, 0.016), role.dark, [0, -0.004, -0.052], [0, Math.PI, 0]);
add(ball, plate(0.030, 0.030, 0.006, 0.010), red, [-0.020, -0.004, -0.083], [0, Math.PI, 0]);
add(ball, plate(0.030, 0.030, 0.006, 0.010), lens, [0.020, -0.004, -0.083], [0, Math.PI, 0]);
