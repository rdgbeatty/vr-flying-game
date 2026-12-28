import { BoxGeometry, CapsuleGeometry, CylinderGeometry, Group, Object3D } from '@iwsdk/core';
import { plate } from './control-panel.scene-asset.ts';
import { add, glideFire, glidePaint, glideStick, lamp, namePlate, part } from './glide-parts.ts';
import { bombLamp } from './missile-lamp.ts';

// The Bulwark nose gunner's glide bomb console ([ADR 85](../../docs/adr/85-gunner-stations.md)): a screen, with a lit bomb
// for each one left above it and the key and the FIRE button below, a stick on a ledge in front, and the optical link's
// goggles in a cradle on top. Each part is a child of the group, built where it is easiest to draw.
// `client/glide-console.ts` puts them in the seat, either way round, and moves and lights them.

const { housing, dark, steel, red, yellow, rubber, ink } = glidePaint;
const quarter = Math.PI / 2;
/** The screen's square face, in metres. */
export const glideScreenSize = 0.25;
/** Half the width of the screen's frame. */
export const glideFrame = glideScreenSize / 2 + 0.015;
/** The strip above the screen: how far its middle is above the screen's, and its height. */
export const glideStrip = { up: glideFrame + 0.025, high: 0.044 } as const;
/** The panel below the screen with the key and the button, the same way, and how far each is from its middle. */
export const glideApron = { down: glideFrame + 0.052, high: 0.098, key: 0.086, fire: 0.074 } as const;
/** The cradle's lit label, and the middle of the goggles in it, above the screen's middle. */
export const glideLink = { sign: glideStrip.up + 0.034, goggles: glideStrip.up + 0.106, forward: 0.024 } as const;
/** The key's bow stands this far out of the panel, and turns this far, in radians. */
export const keyReach = 0.040;
export const keyTurn = Math.PI / 2;
/** The ledge the stick stands on: its width and depth. */
export const glideLedge = [0.120, 0.126] as const;

export const glideConsole = new Group();
glideConsole.name = 'Glide console';

// The screen, facing +Z, with the origin at the middle of its face.
const screen = part(glideConsole, 'Glide screen unit');
add(screen, plate(glideFrame * 2, glideFrame * 2, 0.026, 0.016), dark);
const face = new Object3D();
face.name = 'Glide screen';
face.position.z = 0.002;
face.userData.moving = true;
screen.add(face);
add(screen, new BoxGeometry(0.100, 0.30, 0.034), housing, 0, -0.10, -0.040, 'Glide back');

const strip = part(screen, 'Glide strip');
strip.position.set(0, glideStrip.up, 0.002);
add(strip, plate(glideFrame * 2, glideStrip.high, 0.030, 0.010), housing);
namePlate(strip, 'Glide title', 'GLIDE', 0.082, 0.024, -0.084, 0, 0).position.z = 0.001;
const bomb = bombLamp(0.036);
for (let i = 0; i < 3; i++) {
  const x = 0.012 + i * 0.046;
  add(strip, new BoxGeometry(0.041, 0.024, 0.0016), ink, x, 0, 0.0008);
  lamp(add(strip, bomb, ink, x, 0, 0.0022), `Glide lamp ${i + 1}`, 0x7dff8a);
}

// The key stands on the nose's side of the panel and the button on the other, so `client/glide-console.ts` swaps them for
// Stick on left.
const apron = part(screen, 'Glide apron');
apron.position.set(0, -glideApron.down, 0.002);
add(apron, plate(glideFrame * 2, glideApron.high, 0.030, 0.012), housing);
const lock = part(apron, 'Glide key switch');
add(lock, plate(0.090, 0.082, 0.006, 0.010), dark, 0, 0, 0.004);
namePlate(lock, 'Glide off sign', 'OFF', 0.036, 0.018, -0.022, 0.029, 0.005);
namePlate(lock, 'Glide arm sign', 'ARM', 0.036, 0.018, 0.022, 0.029, 0.005);
add(lock, new CylinderGeometry(0.0225, 0.0250, 0.010, 24).rotateX(quarter), steel, 0, -0.012, 0.008);
const key = part(lock, 'Glide key', true);
key.position.set(0, -0.012, 0.013);
add(key, new BoxGeometry(0.006, 0.012, keyReach - 0.010), steel, 0, 0, (keyReach - 0.010) / 2);
// The bow is a broad red paddle with a hole, upright while the key is at OFF.
add(key, plate(0.030, 0.050, 0.010, 0.0125, [0.010, 0.012]), red, 0, 0, keyReach + 0.005, 'Glide key bow');
glideFire(apron).position.set(0, 0, 0.004);

const cradle = part(screen, 'Glide link cradle');
namePlate(cradle, 'Glide link sign', 'OPTICAL LINK', 0.156, 0.022, 0, glideLink.sign, glideLink.forward + 0.016);
add(cradle, new BoxGeometry(0.172, 0.026, 0.012), housing, 0, glideLink.sign, glideLink.forward + 0.008);
add(cradle, new BoxGeometry(0.150, 0.014, 0.080), housing, 0, glideLink.goggles - 0.054, glideLink.forward - 0.022);
add(cradle, new BoxGeometry(0.060, 0.090, 0.014), housing, 0, glideLink.goggles - 0.030, glideLink.forward - 0.062);

// The goggles, with the origin between the eyepieces, which look along +Z at the gunner who takes them.
const goggles = part(glideConsole, 'Glide goggles', true);
add(goggles, plate(0.166, 0.086, 0.056, 0.024), housing, 0, 0, -0.006);
add(goggles, plate(0.158, 0.078, 0.020, 0.022, [0.126, 0.050]), rubber, 0, 0, 0.014);
add(goggles, new BoxGeometry(0.126, 0.050, 0.002), ink, 0, 0, -0.004);
const lens = new CylinderGeometry(0.0225, 0.0225, 0.006, 24).rotateX(quarter);
for (const side of [-1, 1]) {
  add(goggles, new CylinderGeometry(0.0265, 0.0265, 0.008, 24).rotateX(quarter), steel, side * 0.032, 0, 0);
  lamp(add(goggles, lens, ink, side * 0.032, 0, 0.003), side < 0 ? 'Glide left lens' : 'Glide right lens', 0x20302f);
  add(goggles, new CapsuleGeometry(0.0115, 0.044, 4, 12), yellow, side * 0.090, 0, -0.030, side < 0 ? 'Glide goggles left grip' : 'Glide goggles right grip');
}

// The ledge's top is the plane y = 0, with +Z toward the gunner and the stick's pivot at the origin.
const shelf = part(glideConsole, 'Glide shelf');
add(shelf, new BoxGeometry(glideLedge[0], 0.030, glideLedge[1]), housing, 0, -0.015, 0);
add(shelf, new BoxGeometry(glideLedge[0] + 0.008, 0.010, 0.012), dark, 0, -0.004, glideLedge[1] / 2 + 0.002);
add(shelf, new BoxGeometry(0.080, 0.030, 0.100), housing, 0, -0.018, -0.100);
add(shelf, new CylinderGeometry(0.036, 0.046, 0.020, 20), rubber, 0, 0.010, 0);
glideStick(shelf);

// The post down to the turret's floor, upright in the seat, from its top at the origin.
const post = part(glideConsole, 'Glide post');
add(post, new CylinderGeometry(0.019, 0.023, 0.24, 12), steel, 0, -0.12);
add(post, new CylinderGeometry(0.055, 0.064, 0.016, 18), housing, 0, -0.236);
