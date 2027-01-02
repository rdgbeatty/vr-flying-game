import { Mesh, TorusGeometry, type Group, type Object3D, type Vector3 } from '@iwsdk/core';
import { arc, ball, body, box, brass, dark, deg, drum, matte, pi, screw, slab, station, teal, walnut } from '../dispatch/parts.ts';
import { group } from '../dispatch/parts.ts';
import { panel, plinth, word } from './fittings.ts';
import { yellow } from './toys.ts';

// The still woodwork of a desk (ADR 98): a horseshoe round the player, open behind them. Both desks are built from it.

/** The desk's top, in metres above the floor. */
export const top = 0.8;
/** The rail round the player, which turns the desk, the brass round the outside, and the two ends, in degrees to the right of the map. */
export const rim = { inner: 0.42, outer: 0.8, from: -114, to: 151 };

/** Where things stand round the desk: degrees to the right of the map, and metres from the middle. */
export const at = {
  /** Rolled maps stand in a bin beside the one on the table. */
  bin: [34.8, 0.678],
  /** The last flight's card stands in a clip. */
  clip: [-26.5, 0.735],
  /** Two chests of four drawers make one cabinet, and every aircraft stands along its top. */
  chests: [60.5, 97.5],
  /** At the end of the counter, where its crank turns in free air. */
  till: [133.5, 0.562],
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
/** The cabinet's top, in degrees to the right of the map, and how far out the aircraft and their names stand. */
export const deck = { high: top + chest.foot + chest.rows * chest.high + 0.012, from: 41.8, to: 116.2, stand: 0.681, name: 0.556 };
/** Where aircraft `i` of six stands, in degrees to the right of the map. */
export const berth = (i: number) => (deck.from + deck.to) / 2 + (i - 2.5) * 12.3;

/** Where row `i` of a chest's drawers is, counted from the top: the middle of its front. */
export function row(chestAt: Object3D, i: number) {
  const below = chest.rows - 1 - i;
  return group(chestAt, 0, chest.foot + (below + 0.5) * chest.high, -below * chest.back);
}

/** The chest at `angle`, without its drawers or its top. Returns its front edge on the desk. */
export function cabinet(root: Group, angle: number) {
  const g = station(root, angle, chest.r, top),
    grain = timber(),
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
  return g;
}

/** One top over both chests, for every aircraft there is, and the post between the two. */
export function counter(root: Group) {
  const { high, from, to } = deck,
    lip = chest.r - 0.004 + chest.back * (chest.rows - 1);
  arc(root, lip, 0.773, from, to, high - 0.006, 0.012, timber());
  arc(root, lip - 0.003, lip + 0.003, from, to, high - 0.006, 0.014, brass);
  arc(root, 0.771, 0.777, from, to, high - 0.002, 0.016, brass);
  const post = station(root, (at.chests[0] + at.chests[1]) / 2, 0.506, top);
  box(post, 0.022, high - top - 0.012, 0.03, 0x3e2114, 0, (high - top - 0.012) / 2, -0.008);
}

/** The stand for aircraft `i`, and the plate in front of it for its name. */
export function podium(root: Group, i: number) {
  const slot = station(root, berth(i), deck.stand, deck.high);
  plinth(slot, 0.058);
  const plate = group(slot, 0, 0.012, deck.stand - deck.name);
  plate.rotation.x = 0.66;
  slab(plate, 0.122, 0.006, 0.03, 0.006, brass);
  slab(plate, 0.115, 0.005, 0.0235, 0.005, 0x12343a, 0, 0.003);
  return { slot, plate };
}

/** The hangar's floor ends at the doors, over the apron. Its sides, its back and its roof are as far as anything gets. */
export const shed = { x: 2.88, front: -2.34, back: 4.7, roof: 4.3, sill: 0.46 };
const apron = -0.94;
/** Whether `p`, in the room, is in the hangar's walls, its floor or the ground outside. */
export function walls({ x, y, z }: Vector3) {
  if (y < apron) return true;
  if (z < shed.front - 0.1) return false;
  return y < 0 || y > shed.roof || z > shed.back || Math.abs(x) > shed.x || (z < shed.front + 0.14 && y < shed.sill);
}
/** Whether `p` is inside the desk, the cabinet, the map or the walls. `turn` is the desk's, in radians to the left. */
export function solid(p: Vector3, turn: number) {
  if (walls(p)) return true;
  const { x, y, z } = p, r = Math.hypot(x, z);
  if (r > rim.outer + 0.05 || y > 1.2 || y < top - 0.16) return false;
  let angle = (Math.atan2(x, -z) + turn) / deg;
  angle -= 360 * Math.round((angle - (rim.from + rim.to) / 2) / 360);
  if (y < top && r > rim.inner && r < rim.outer && angle > rim.from && angle < rim.to) return true;
  if (y > top && y < deck.high && r > chest.r && angle > deck.from && angle < deck.to) return true;
  // The map's tray, as it leans.
  const c = Math.cos(turn), s = Math.sin(turn), across = x * c - z * s, up = y - trayAt.y, back = x * s + z * c - trayAt.z;
  const lean = trayAt.lean * deg, high = up * Math.cos(lean) + back * Math.sin(lean), deep = back * Math.cos(lean) - up * Math.sin(lean);
  return high > -0.045 && high < 0.012 && Math.hypot(across / 0.327, deep / 0.22) < 1;
}

const stripe = [0xc53a24, 0xf6ead0];

/** The till's body, with its sign and a little striped awning. Its wheels, flags, tray and crank belong to whoever works it. */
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
  // The sign stands above the price flags, so they come up inside its frame.
  for (const x of [-0.107, 0.107]) drum(hood, 0.005, 0.15, brass, x, 0.165, -0.026, 0.005, 12);
  const sign = panel(hood, 0, 0.268, -0.026, 0.14);
  slab(sign, 0.236, 0.014, 0.082, 0.014, trim);
  slab(sign, 0.222, 0.014, 0.068, 0.01, 0xb0301c, 0, 0.003);
  for (let i = 0; i < 9; i++) {
    const wide = 0.232 / 9, x = (i - 4) * wide, color = stripe[i % 2];
    box(sign, wide, 0.01, 0.016, color, x, 0.003, 0.049);
    drum(sign, wide / 2, 0.01, color, x, 0.003, 0.057, wide / 2, 12);
  }
  word(sign, 'BUY', 0.15, 0.058, '#ffd35c', 0, 0.0105, 0.001);
  drum(p, 0.074, 0.006, trim, 0, 0.08, 0.072, 0.074, 40);
  drum(p, 0.068, 0.003, matte(0x7a2f22), 0, 0.084, 0.072, 0.068, 40);
  return hood;
}

/** The middle of the map's tray, straight ahead, and how far it leans towards the player in degrees. */
export const trayAt = { y: 0.912, z: -0.5, lean: 31 };
/** The round tray the map lies in, and the foot it stands on. Returns the tray, which leans towards the player. */
export function mapTray(root: Group, half: { x: number; z: number }) {
  const tray = group(root, 0, trayAt.y, trayAt.z);
  tray.rotation.x = trayAt.lean * deg;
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
