import { Group, InstancedMesh, Matrix4, MeshBasicMaterial, Object3D, Color } from '@iwsdk/core';
import type { Vec3 } from '../shared/flight-math.ts';
import { tube } from './cabin.ts';
import { plate } from './control-panel.scene-asset.ts';
import { add, fireButton, handle, lampRow, part, rod, role, turned } from './fittings.ts';
import { missileLamp } from './missile-lamp.ts';
import { placard } from './placards.ts';

// The Bulwark nose gunner's Seeker ([ADR 85](../../docs/adr/85-gunner-stations.md)), between the hands on the turret's
// yoke. A block carries FIRE, DROP LOCK and a lit missile for each one left. The Seeker's eye is the block's lid: shut, it
// lies face down over FIRE, and lifted by its yellow handle it stands up behind the block with its picture toward the
// gunner. The origin is the yoke's foot; `client/seeker-eye.ts` moves and lights it.

const quarter = Math.PI / 2;
/** How far the block's face leans back toward the gunner's eye, in radians. */
export const blockTilt = 0.72;
const wide = 0.150, high = 0.146;
/** How far round its hinge the eye lies when it is shut, and when it stands up. */
export const eyeTurn = { shut: Math.PI + 0.06, open: blockTilt } as const;
/** The picture's radius, and the lamps round it that count up a lock. */
export const eyeGlass = 0.060;
export const eyeLamps = 24;

export const seekerEye = new Group();
seekerEye.name = 'Seeker';
const block = part(seekerEye, 'Seeker block', false, [0, 0.268, 0.066], [-blockTilt, 0, 0]);
add(block, plate(wide, high, 0.050, 0.014), role.dash);
add(block, plate(wide - 0.014, high - 0.014, 0.003, 0.010), role.dark, [0, 0, 0.0012]);
fireButton(block, 0.092, 0.054, [0, 0.022, 0.001]);
const drop = part(block, 'Seeker drop lock', false, [0, -0.050, 0]);
add(drop, plate(0.122, 0.030, 0.006, 0.006), role.dark, [0, 0, 0.003]);
const key = part(drop, 'Seeker drop key', true, [0, 0, 0.010]);
add(key, plate(0.116, 0.024, 0.012, 0.006), role.frame);
placard(key, 'drop-lock', 0.110, [0, 0, 0.0008], { name: 'Drop lock sign' });
// The near edge is in sight whether the eye is open or shut.
const lip = part(block, 'Seeker lip', false, [0, -high / 2 - 0.013, -0.006], [0.42, 0, 0]);
add(lip, plate(wide, 0.032, 0.022, 0.008), role.dash);
placard(lip, 'seeker', 0.052, [-0.043, 0, 0.0010]);
lampRow(lip, 'Seeker lamps', missileLamp(0.026), 0.026, [0, 0, 0.0010], 0.031);

const hinge = part(block, 'Seeker hinge', false, [0, high / 2 + 0.004, 0.002]);
add(hinge, rod(0.0065, 0.110), role.brass, [0, 0, 0], [0, 0, quarter]);
const arm = part(hinge, 'Seeker arm', true);
const r = eyeGlass, up = r + 0.024, back = -0.052, half = r + 0.024;
for (const x of [-1, 1]) {
  add(arm, tube([[x * 0.034, 0, 0], [x * (half - 0.012), 0.012, back * 0.5], [x * half, up * 0.62, back], [x * half, up, back]], 0.0062, 24, 8), role.brass);
  add(arm, rod(0.0105, 0.010), role.metal, [x * half, up, back], [0, 0, quarter]);
}
add(arm, tube(Array.from({ length: 15 }, (_, i): Vec3 => {
  const angle = i / 14 * Math.PI;
  return [Math.cos(angle) * half, up + Math.sin(angle) * (half + 0.004), back];
}), 0.0052, 40, 8), role.brass);
const bar = part(arm, 'Seeker handle mount', false, [0, up + half + 0.004, back]);
handle(bar, 'Seeker handle', [[-0.036, 0, 0], [-0.018, 0, 0], [0.018, 0, 0], [0.036, 0, 0]], 0.0112);

// The eye looks along -Z, with its picture on its back.
const drum = part(arm, 'Seeker drum', true, [0, up, back]), k = r / 0.054;
add(drum, rod(r + 0.010, 0.050, r + 0.004, 40), role.wall, [0, 0, 0.006], [quarter, 0, 0]);
add(drum, rod(r + 0.004, 0.036 * k, 0.040 * k, 40), role.wall, [0, 0, -0.019 - 0.018 * k], [-quarter, 0, 0]);
add(drum, rod(0.041 * k, 0.016, 0.041 * k, 32), role.frame, [0, 0, -0.027 - 0.036 * k], [-quarter, 0, 0]);
add(drum, turned([[r + 0.013, 0], [r + 0.013, 0.008], [r + 0.010, 0.013], [r + 0.003, 0.013], [r, 0.010], [r, 0]], 48), role.frame, [0, 0, 0.026], [quarter, 0, 0]);
add(drum, turned([[r + 0.0108, 0], [r + 0.0108, 0.0008], [r + 0.0022, 0.0008], [r + 0.0022, 0]], 48), role.dark, [0, 0, 0.0386], [quarter, 0, 0]);
// The lens is under a cap with the weapon's name on it, which faces the gunner while the eye is shut.
const cap = part(drum, 'Seeker cap', false, [0, 0, -0.0355 - 0.036 * k]);
cap.rotation.set(0, Math.PI, Math.PI);
placard(cap, 'seeker-cap', 0.072, [0, 0, 0.0004]);
const screen = new Object3D();
screen.name = 'Seeker screen';
screen.position.z = 0.0325;
screen.userData.moving = true;
drum.add(screen);
const lamps = new InstancedMesh(rod(0.0036, 0.004, 0.0036, 8).rotateX(quarter), new MeshBasicMaterial({ toneMapped: false }), eyeLamps);
lamps.name = 'Seeker lock lamps';
lamps.userData.lamp = true;
const unlit = new Color(0x3a3226), place = new Matrix4();
for (let i = 0; i < eyeLamps; i++) {
  // Clockwise from the top, as a clock fills.
  const angle = quarter - i / eyeLamps * Math.PI * 2;
  lamps.setMatrixAt(i, place.makeTranslation(Math.cos(angle) * (r + 0.0064), Math.sin(angle) * (r + 0.0064), 0.0406));
  lamps.setColorAt(i, unlit);
}
drum.add(lamps);
