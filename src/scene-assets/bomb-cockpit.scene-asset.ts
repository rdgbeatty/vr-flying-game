import {
  BackSide, BoxGeometry, CapsuleGeometry, CylinderGeometry, ExtrudeGeometry, Group, Path, Shape,
} from '@iwsdk/core';
import { add, glideFire, glidePaint, glideStick, lamp, namePlate, part } from './glide-parts.ts';
import { bombLamp } from './missile-lamp.ts';
import { PaintMaterial } from '../look/paint-material.ts';

// What the optical link shows: the inside of the glide bomb's nose ([ADR 85](../../docs/adr/85-gunner-stations.md)). It has
// the console's stick, the console's FIRE button, a lit bomb for each one left, and over the window the yellow handle of
// the goggles the gunner is looking through. The origin is the eye, looking along -Z, as a seat's is.

const { housing, dark, steel, yellow } = glidePaint;
const wall = new PaintMaterial({ color: 0x6d7355, side: BackSide, flatShading: true, emissive: 0x20231a });
const bare = new PaintMaterial({ color: 0x7b8069, flatShading: true });
const quarter = Math.PI / 2;

/** Where the window is, and its half width, top and bottom. */
export const bombWindow = { z: -0.52, wide: 0.45, top: 0.29, bottom: -0.225 } as const;
/** The stick's pivot for the right hand, the button, and the bar that takes the goggles off. */
export const bombStick = [0.205, -0.485, -0.36] as const;
export const bombFire = [0, -0.300, -0.415] as const;
export const visorHandle = [0, 0.200, -0.355] as const;

export const bombCockpit = new Group();
bombCockpit.name = 'Bomb cockpit';

/** An octagon with its corners cut by `cut`. */
function octagon<T extends Shape | Path>(shape: T, wide: number, bottom: number, top: number, cut: number) {
  shape.moveTo(-wide + cut, bottom);
  shape.lineTo(wide - cut, bottom);
  shape.lineTo(wide, bottom + cut);
  shape.lineTo(wide, top - cut);
  shape.lineTo(wide - cut, top);
  shape.lineTo(-wide + cut, top);
  shape.lineTo(-wide, top - cut);
  shape.lineTo(-wide, bottom + cut);
  shape.closePath();
  return shape;
}
const { z, wide, top, bottom } = bombWindow;
const shell = part(bombCockpit, 'Bomb shell');
const front = octagon(new Shape(), 0.70, -0.66, 0.58, 0.30);
front.holes.push(octagon(new Path(), wide, bottom, top, 0.13));
add(shell, new ExtrudeGeometry(front, { depth: 0.03, bevelEnabled: false }), bare, 0, 0, z - 0.03);
const rim = octagon(new Shape(), wide + 0.030, bottom - 0.030, top + 0.030, 0.142);
rim.holes.push(octagon(new Path(), wide, bottom, top, 0.13));
add(shell, new ExtrudeGeometry(rim, { depth: 0.018, bevelEnabled: false }), dark, 0, 0, z);
// The body, open at the front, with two ribs.
add(shell, new CylinderGeometry(0.72, 0.66, 1.02, 8, 1, true).rotateY(Math.PI / 8).rotateX(quarter), wall, 0, -0.04, z + 0.51);
for (const at of [0.17, 0.52]) {
  const rib = octagon(new Shape(), 0.66, -0.68, 0.60, 0.28);
  rib.holes.push(octagon(new Path(), 0.61, -0.63, 0.55, 0.262));
  add(shell, new ExtrudeGeometry(rib, { depth: 0.024, bevelEnabled: false }), bare, 0, 0, z + at);
}
// Bolts round the window.
const bolt = new CylinderGeometry(0.0075, 0.0075, 0.008, 6).rotateX(quarter);
for (const side of [-1, 1]) {
  for (const y of [-0.05, 0.10]) add(shell, bolt, steel, side * (wide + 0.055), y, z + 0.004);
  for (const x of [0.12, 0.27]) add(shell, bolt, steel, side * x, top + 0.055, z + 0.004);
}

// The board below the window, tilted up at the eye, with the button and the lamps.
const board = part(bombCockpit, 'Bomb board');
board.position.set(...bombFire);
board.rotation.x = -0.62;
add(board, new BoxGeometry(0.270, 0.120, 0.024), housing, 0, 0.012, -0.012);
glideFire(board).position.set(0, -0.004, 0.002);
const bomb = bombLamp(0.034);
for (let i = 0; i < 3; i++) lamp(add(board, bomb, dark, (i - 1) * 0.044, 0.050, 0.0012), `Bomb lamp ${i + 1}`, 0x7dff8a);

const stand = part(bombCockpit, 'Bomb stick stand');
stand.position.set(...bombStick);
add(stand, new BoxGeometry(0.120, 0.090, 0.150), housing, 0, -0.045, 0);
add(stand, new CylinderGeometry(0.036, 0.046, 0.020, 20), glidePaint.rubber, 0, 0.010, 0);
glideStick(stand);

const visor = part(bombCockpit, 'Visor', true);
visor.position.set(...visorHandle);
add(visor, new CapsuleGeometry(0.0125, 0.150, 5, 14).rotateZ(quarter), yellow, 0, 0, 0, 'Visor handle');
for (const side of [-1, 1]) add(visor, new BoxGeometry(0.012, 0.030, 0.170), steel, side * 0.068, 0.010, -0.082);
namePlate(visor, 'Visor sign', 'RETURN TO SEAT', 0.176, 0.026, 0, 0.034, 0.004).rotation.x = 0.42;
