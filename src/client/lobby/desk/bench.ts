import { Mesh, TorusGeometry, type Group } from '@iwsdk/core';
import { arc, ball, body, box, brass, deg, drum, matte, pi, screw, slab, station, teal, walnut } from '../dispatch/parts.ts';
import { group } from '../dispatch/parts.ts';
import { yellow } from './toys.ts';

// The still woodwork of a desk (ADR 98): a full ring round the player. Both desks are built from it.

/** The desk's top, in metres above the floor. */
export const top = 0.8;
/** The rail round the player, which turns the desk, and the brass round the outside. */
export const rim = { inner: 0.25, outer: 0.76 };

/** Where things stand round the ring: degrees to the right of the map, and metres from the middle. */
export const at = {
  shelf: { from: 39, to: 112 },
  shop: { from: 157, to: 224 },
  till: [128, 0.53],
  radio: [-99, 0.535],
  drawers: [
    [47, 0.268],
    [106, 0.268],
  ],
} as const;

let wood: ReturnType<typeof walnut> | undefined;
/** One picture of the grain serves all the woodwork. */
export const timber = () => wood ??= walnut();

export function ring(root: Group) {
  arc(root, 0.3, 0.72, -180, 180, top - 0.238, 0.335, teal);
  arc(root, 0.28, 0.745, -180, 180, top - 0.1, 0.06, 0x522a1a);
  arc(root, 0.262, 0.76, -180, 180, top - 0.024, 0.048, timber());
  arc(root, 0.756, 0.765, -180, 180, top - 0.02, 0.04, brass);
  const from = 30,
    to = 330;
  const rail = body(root, new TorusGeometry(rim.inner, 0.009, 8, 80, (to - from) * deg), yellow, 0, top + 0.012);
  rail.rotation.set(-pi / 2, 0, pi / 2 - to * deg);
  for (let a = from; a <= to; a += 30) box(station(root, a, rim.inner + 0.009, top), 0.012, 0.016, 0.022, brass, 0, 0.003, 0);
  arc(root, 0.74, 0.743, -180, 180, top + 0.0005, 0.0015, brass);
  for (let a = -180; a < 180; a += 15) screw(station(root, a, 0.728, top), 0, 0.001, 0, 0.005);
}

/** One of the two steps of a shelf. The back one is higher. */
export function tier(root: Group, { from, to }: { from: number; to: number }, back: boolean, wood: number | ReturnType<typeof walnut>) {
  if (back) {
    arc(root, 0.56, 0.735, from, to, top + 0.066, 0.132, wood);
    arc(root, 0.556, 0.562, from, to, top + 0.127, 0.012, brass);
  } else {
    arc(root, 0.39, 0.56, from, to, top + 0.012, 0.024, wood);
    arc(root, 0.386, 0.392, from, to, top + 0.02, 0.012, brass);
  }
}

const shopWood = 0x7a2f22,
  awning = [0xc53a24, 0xf6ead0];
/** The shop's shelf, under a striped awning. */
export function shop(root: Group) {
  tier(root, at.shop, false, shopWood);
  tier(root, at.shop, true, shopWood);
  const { from, to } = at.shop,
    stripes = 14;
  for (const a of [from + 1, to - 1]) drum(station(root, a, 0.692, top), 0.007, 0.5, brass, 0, 0.25, 0);
  for (let i = 0; i < stripes; i++) {
    const g = station(root, from + ((to - from) * (i + 0.5)) / stripes, 0.63, top + 0.485),
      color = awning[i % 2];
    box(g, 0.0565, 0.005, 0.165, color).rotation.x = 0.42;
    drum(g, 0.029, 0.004, color, 0, -0.04, 0.077, 0.028, 14).rotation.x = pi / 2;
  }
}

/** The till's body. Its wheels, flags, tray and crank belong to whoever works it. */
export function till(p: Group) {
  const green = 0x1d5a4a,
    trim = 0xd9a02f;
  slab(p, 0.27, 0.022, 0.25, 0.014, 0x4a2618, 0, 0.011, 0.01);
  slab(p, 0.25, 0.055, 0.22, 0.012, green, 0, 0.046, 0.01);
  slab(p, 0.256, 0.006, 0.226, 0.012, trim, 0, 0.075, 0.01);
  box(p, 0.19, 0.032, 0.006, trim, 0, 0.046, 0.122);
  box(p, 0.18, 0.024, 0.007, green, 0, 0.046, 0.1225);
  ball(p, 0.009, 0.009, 0.009, brass, 0, 0.046, 0.13);
  const hood = group(p, 0, 0.076, -0.052);
  slab(hood, 0.23, 0.085, 0.085, 0.014, green, 0, 0.043, 0);
  slab(hood, 0.236, 0.007, 0.091, 0.014, trim, 0, 0.087, 0);
  drum(hood, 0.0425, 0.23, green, 0, 0.088, 0, 0.0425, 28).rotation.z = pi / 2;
  for (const x of [-0.11, 0.11]) drum(hood, 0.045, 0.008, trim, x, 0.088, 0, 0.045, 28).rotation.z = pi / 2;
  drum(p, 0.074, 0.006, trim, 0, 0.08, 0.072, 0.074, 40);
  drum(p, 0.068, 0.003, matte(0x7a2f22), 0, 0.084, 0.072, 0.068, 40);
  return hood;
}

/** The round tray the map lies in, and the foot it stands on. Returns the tray, which leans towards the player. */
export function mapTray(root: Group, half: { x: number; z: number }) {
  const tray = group(root, 0, 0.884, -0.408);
  tray.rotation.x = 22 * deg;
  const disc = (r: number, y: number, h: number, color: number) => {
    drum(tray, r, h, color, 0, y, 0, r, 72).scale.z = half.z / half.x;
  };
  disc(half.x + 0.012, -0.05, 0.085, 0x58311f);
  disc(half.x + 0.018, -0.008, 0.012, 0xd9a02f);
  const edge = new Mesh(new TorusGeometry(half.x + 0.008, 0.0045, 6, 72), brass);
  edge.rotation.x = -pi / 2;
  edge.position.y = 0.004;
  edge.scale.y = half.z / half.x;
  tray.add(edge);
  drum(root, 0.17, 0.05, 0x3e2114, 0, top + 0.02, -0.42, 0.15, 40).scale.z = 0.7;
  return tray;
}
