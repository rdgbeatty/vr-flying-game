import { Mesh, TorusGeometry, type Group, type Object3D } from '@iwsdk/core';
import { arc, ball, body, box, brass, dark, deg, drum, matte, pi, screw, slab, station, teal, walnut } from '../dispatch/parts.ts';
import { group } from '../dispatch/parts.ts';
import { yellow } from './toys.ts';

// The still woodwork of a desk (ADR 98): a horseshoe round the player, open behind them. Both desks are built from it.

/** The desk's top, in metres above the floor. */
export const top = 0.8;
/** The rail round the player, which turns the desk, the brass round the outside, and the two ends, in degrees to the right of the map. */
export const rim = { inner: 0.42, outer: 0.8, from: -114, to: 149 };

/** Where things stand round the desk: degrees to the right of the map, and metres from the middle. */
export const at = {
  /** Each chest has four drawers, and aircraft on its top: the player's own on the first, and the shop's on the second. */
  chests: [60, 129],
  till: [93.5, 0.562],
  radio: [-89, 0.61],
} as const;

let wood: ReturnType<typeof walnut> | undefined;
/** One picture of the grain serves all the woodwork. */
export const timber = () => wood ??= walnut();

export function ring(root: Group) {
  const { inner, outer, from, to } = rim;
  arc(root, inner + 0.04, outer - 0.04, from + 2, to - 2, top - 0.125, 0.11, teal);
  arc(root, inner + 0.022, outer - 0.015, from + 1, to - 1, top - 0.06, 0.034, 0x522a1a);
  arc(root, inner + 0.008, outer, from, to, top - 0.022, 0.044, timber());
  arc(root, outer - 0.004, outer + 0.005, from, to, top - 0.02, 0.036, brass);
  arc(root, outer - 0.022, outer - 0.019, from + 1, to - 1, top + 0.0005, 0.0015, brass);
  for (let a = Math.ceil(from / 15) * 15; a < to; a += 15) screw(station(root, a, outer - 0.034, top), 0, 0.001, 0, 0.005);
  // The rail follows the edge and turns in at both ends.
  const rail = body(root, new TorusGeometry(inner - 0.006, 0.0095, 8, 72, (to - from - 4) * deg), yellow, 0, top + 0.012);
  rail.rotation.set(-pi / 2, 0, pi / 2 - (to - 2) * deg);
  for (let i = 0; i <= 9; i++) {
    const post = station(root, from + 2 + ((to - from - 4) * i) / 9, inner + 0.006, top);
    box(post, 0.012, 0.016, 0.026, brass, 0, 0.003, 0);
    if (i % 9 === 0) ball(post, 0.014, 0.014, 0.014, yellow, 0, 0.012, -0.012);
  }
  // It stands on legs, so the floor shows underneath, and rolls round a rail in the floor.
  for (const a of [from + 7, -38, 38, to - 7]) {
    const leg = station(root, a, 0.66, 0);
    drum(leg, 0.019, top - 0.2, 0x522a1a, 0, top / 2 - 0.06, 0, 0.03, 14);
    drum(leg, 0.027, 0.016, brass, 0, 0.1, 0, 0.027, 16);
    drum(leg, 0.03, 0.02, dark, 0, 0.034, 0, 0.03, 18).rotation.x = pi / 2;
  }
  const track = body(root, new TorusGeometry(0.66, 0.008, 6, 80), brass, 0, 0.004);
  track.rotation.x = -pi / 2;
}

/** A chest of four drawers. Each one is set back a little from the one under it, so a player looking down sees every front. */
export const chest = { wide: 0.3, rows: 4, high: 0.047, back: 0.014, foot: 0.014, r: 0.475 };
/** The top of a chest, where aircraft stand on two steps. */
export const deck = { high: top + chest.foot + chest.rows * chest.high + 0.012, front: 0.574, rear: 0.711, riser: 0.653, step: 0.062, spread: 21 };
const shopWood = 0x7a2f22;

/** Where row `i` of a chest's drawers is, counted from the top: the middle of its front. */
export function row(chestAt: Object3D, i: number) {
  const below = chest.rows - 1 - i;
  return group(chestAt, 0, chest.foot + (below + 0.5) * chest.high, -below * chest.back);
}

/** The chest at `angle`, without its drawers. Returns its front edge on the desk. */
export function cabinet(root: Group, angle: number, shop: boolean) {
  const g = station(root, angle, chest.r, top),
    grain = shop ? shopWood : timber(),
    deep = 0.27;
  slab(g, chest.wide + 0.014, chest.foot, deep + 0.012, 0.006, 0x33251c, 0, chest.foot / 2, -deep / 2);
  for (let i = 0; i < chest.rows; i++) {
    const face = row(g, i),
      back = -face.position.z;
    // Dark behind the drawers, with a cheek at each side.
    box(face, chest.wide - 0.02, chest.high, deep - back - 0.012, 0x1d100a, 0, 0, -(deep - back) / 2 - 0.006);
    for (const x of [-1, 1]) box(face, 0.011, chest.high, deep - back, grain, (x * (chest.wide - 0.011)) / 2, 0, -(deep - back) / 2);
  }
  // The friend sees the back.
  box(g, chest.wide - 0.004, chest.rows * chest.high, 0.008, grain, 0, chest.foot + (chest.rows * chest.high) / 2, -deep + 0.002);
  const { spread, riser } = deck,
    lip = chest.r - 0.004 + chest.back * (chest.rows - 1);
  arc(root, lip, riser + 0.005, angle - spread, angle + spread, deck.high - 0.006, 0.012, grain);
  arc(root, lip - 0.003, lip + 0.003, angle - spread, angle + spread, deck.high - 0.006, 0.014, brass);
  arc(root, riser, 0.773, angle - spread, angle + spread, deck.high + deck.step / 2 - 0.006, deck.step + 0.012, grain);
  arc(root, riser - 0.003, riser + 0.003, angle - spread, angle + spread, deck.high + deck.step - 0.005, 0.012, brass);
  return g;
}

const stripe = [0xc53a24, 0xf6ead0];
/** The striped valance along the shop's aircraft. It hangs under them, where it hides nothing outside the window. */
export function stall(root: Group) {
  const middle = at.chests[1],
    { spread } = deck,
    stripes = 13,
    r = deck.riser - 0.0055,
    wide = (2 * spread * deg * r) / stripes;
  for (let i = 0; i < stripes; i++) {
    const g = station(root, middle - spread + (2 * spread * (i + 0.5)) / stripes, r, deck.high + deck.step - 0.012),
      color = stripe[i % 2];
    box(g, wide, 0.026, 0.004, color, 0, -0.013, 0);
    drum(g, wide * 0.5, 0.004, color, 0, -0.026, 0, wide * 0.5, 16).rotation.x = pi / 2;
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
  const tray = group(root, 0, 0.912, -0.5);
  tray.rotation.x = 31 * deg;
  const disc = (r: number, y: number, h: number, color: number) => {
    drum(tray, r, h, color, 0, y, 0, r, 72).scale.z = half.z / half.x;
  };
  disc(half.x + 0.012, -0.029, 0.043, 0x58311f);
  disc(half.x + 0.018, -0.008, 0.012, 0xd9a02f);
  const edge = new Mesh(new TorusGeometry(half.x + 0.008, 0.0045, 6, 72), brass);
  edge.rotation.x = -pi / 2;
  edge.position.y = 0.004;
  edge.scale.y = half.z / half.x;
  tray.add(edge);
  // It leans on a cradle with a knuckle at each side.
  drum(root, 0.15, 0.02, 0x3e2114, 0, top + 0.009, -0.53, 0.14, 40).scale.z = 0.62;
  for (const x of [-0.11, 0.11]) {
    box(root, 0.022, 0.12, 0.07, 0x3e2114, x, top + 0.05, -0.525);
    drum(root, 0.026, 0.03, brass, x, top + 0.08, -0.515, 0.026, 20).rotation.z = pi / 2;
  }
  return tray;
}
