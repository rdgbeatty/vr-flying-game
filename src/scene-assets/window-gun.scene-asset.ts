import { Group } from '@iwsdk/core';
import type { Vec3 } from '../shared/flight-math.ts';
import { PaintMaterial } from '../look/paint-material.ts';
import { tube } from './cabin.ts';
import { plate } from './control-panel.scene-asset.ts';
import { add, box, handle, lampRow, part, rod, role } from './fittings.ts';
import { shellLamp } from './missile-lamp.ts';
import { placard } from './placards.ts';
import { trigger, triggerBlock } from './trigger.ts';

// What the Portside gunner's hands and eyes use on the window gun ([ADR 85](../../docs/adr/85-gunner-stations.md)): the grips
// with a red trigger each, the yellow handle that loads the cannon, and the plate that says what the triggers fire. The
// origin is the gun's pivot, with the barrels along -Z. The gun and the cannon themselves are the `portGun` model, which both
// crew see. `client/window-gun.ts` moves these with it.

/** Where a hand holds each grip, the right one's x and the left's with its sign turned, and the length of the pad. */
export const gunGrip: Vec3 = [0.135, -0.050, 0.272];
export const gunCrossbar: Vec3[] = [[-0.128, 0.006, 0.262], [-0.090, -0.010, 0.205], [0, -0.016, 0.190], [0.090, -0.010, 0.205], [0.128, 0.006, 0.262]];
export const gunPad: Vec3[] = [[0, -0.050, 0], [0, -0.017, 0], [0, 0.017, 0], [0, 0.050, 0]];
/** The cannon beside the guns: where it is, and where its handle runs, forward for the guns and back with a round in. */
export const cannonPlace = { x: 0.205, y: -0.004 } as const;
export const cockingHandle = { x: 0.223, y: 0.078, guns: 0.060, loaded: 0.210 } as const;
export const shells = 7;

export const windowGun = new Group();
windowGun.name = 'Window gun controls';
const rubber = new PaintMaterial({ color: 0x242725, shadowed: true });
for (const side of [-1, 1] as const) {
  const name = side < 0 ? 'left' : 'right';
  const hold = part(windowGun, `Gun ${name} hold`, false, [side * gunGrip[0], gunGrip[1], gunGrip[2]], [0.10, 0, side * 0.04]);
  const grip = add(hold, tube(gunPad, 0.0185, 16, 14), rubber);
  grip.name = `Gun ${name} grip`;
  grip.userData.lamp = true;
  add(hold, rod(0.0215, 0.012), role.dark, [0, -0.054, 0]);
  add(hold, rod(0.0230, 0.012), role.metal, [0, 0.054, 0]);
  add(windowGun, triggerBlock, role.metal, [side * 0.108, -0.004, 0.268]);
  const pull = trigger(`Gun ${name} trigger`, side);
  pull.position.set(side * 0.108, -0.010, 0.274);
  pull.scale.setScalar(1.15);
  windowGun.add(pull);
}

// A slot along the top of the cannon, and the handle that runs in it.
add(windowGun, box(0.020, 0.0035, 0.190), role.dark, [cannonPlace.x, cannonPlace.y + 0.0500, 0.127]);
const cocking = part(windowGun, 'Cocking handle', true, [cockingHandle.x, cockingHandle.y, cockingHandle.guns]);
add(cocking, box(0.016, 0.030, 0.026), role.metal, [cannonPlace.x - cockingHandle.x, -0.018, 0]);
handle(cocking, 'Cocking handle bar', [[-0.060, 0, 0], [-0.020, 0, 0], [0.020, 0, 0], [0.060, 0, 0]], 0.0125);

// Low over the bar and square to the eye, so that it hides nothing the guns themselves do not.
const show = part(windowGun, 'Gun plate', false, [0, 0.028, 0.226], [-0.46, 0, 0]);
add(show, plate(0.226, 0.082, 0.014, 0.010), role.dark, [0, 0, -0.001]);
for (const side of [-1, 1]) add(show, box(0.020, 0.030, 0.024), role.metal, [side * 0.050, -0.022, -0.022]);
for (const [sign, x, width] of [['guns', -0.0585, 0.098], ['cannon', 0.0510, 0.112]] as const) for (const lit of [true, false]) {
  placard(show, lit ? sign : `${sign}-off`, width, [x, 0.0235, 0.0014], { high: 0.025, name: `${sign} ${lit ? 'on' : 'off'}` });
}
part(show, 'Gun rounds', true, [-0.0585, -0.0130, 0.0012]);
lampRow(show, 'Cannon lamps', shellLamp(0.030), 0.0105, [0.0510 - 3 * 0.0158, -0.0130, 0.0008], 0.0158, shells, 0.034);
