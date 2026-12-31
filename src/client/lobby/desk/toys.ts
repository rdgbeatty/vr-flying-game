import { Box3, Group, Mesh, MeshBasicMaterial, SphereGeometry, Vector3, type Object3D } from '@iwsdk/core';
import type { Archetype } from '../../../shared/aircraft.ts';
import { standardMission, type Activity } from '../../../shared/missions/catalog.ts';
import { items, type Item } from '../../../shared/progression.ts';
import { aircraft } from '../dispatch/hangar.ts';
import { ball, box, brass, dark, drum, flat, group, ivory, matte, metal, moving, pi, red, ring, slab, steel } from '../dispatch/parts.ts';

// The small things on the dispatch desk (ADR 98): a toy for each mission, a trinket for each item in the shop, and the
// little pilots that show who sits where.

/** This player is always yellow, and the other one orange. */
export const yellow = metal(0xf5b921, 0.2),
  orange = metal(0xe4702c, 0.2);
export const livery: Record<Archetype, number> = {
  trainer: 0xf0b92c,
  swift: 0x4a3590,
  bulwark: 0x1f4a7a,
  helicopter: 0xd5572b,
  fortress: 0x2c5a48,
  bomber: 0x8a2238,
};
export const planeWord: Record<Archetype, string> = {
  trainer: 'TRAINER',
  swift: 'SWIFT',
  bulwark: 'BULWARK',
  helicopter: 'KESTREL',
  fortress: 'PORTSIDE',
  bomber: 'LANTERN',
};

type Ink = (color: number) => Parameters<typeof box>[4];
const wood = [0xc99a63, 0xb98650, 0xa87545, 0xd8ad78].map(matte);
/** A locked mission is bare wood, as if nobody has painted it yet. */
const bare: Ink = (color) => wood[color % 4],
  painted: Ink = (color) => color;

function truck(p: Object3D, x: number, z: number, a: number, ink: Ink, armor = false, s = 1) {
  const g = group(p, x, 0, z);
  g.rotation.y = a;
  g.scale.setScalar(s);
  const hull = armor ? 0x7b8587 : 0xb6472b;
  box(g, 0.013, 0.008, 0.03, ink(hull), 0, 0.0085, 0);
  if (armor) {
    box(g, 0.012, 0.006, 0.016, ink(0x667073), 0, 0.015, 0.002);
    drum(g, 0.0045, 0.004, ink(0x59646a), 0, 0.02, 0.002);
    box(g, 0.002, 0.002, 0.014, ink(0x333d40), 0, 0.02, -0.008);
  } else {
    box(g, 0.012, 0.009, 0.009, ink(0xe5d3a5), 0, 0.0165, -0.009);
    box(g, 0.0125, 0.008, 0.016, ink(0x7a6a42), 0, 0.016, 0.006);
  }
  for (const u of [-1, 1]) for (const v of [-0.009, 0.009]) drum(g, 0.004, 0.003, ink(0x22292c), u * 0.007, 0.004, v).rotation.z = pi / 2;
}
function flak(p: Object3D, x: number, z: number, ink: Ink) {
  const g = group(p, x, 0, z);
  drum(g, 0.016, 0.005, ink(0x8c8061), 0, 0.003, 0);
  box(g, 0.014, 0.01, 0.012, ink(0x59646a), 0, 0.01, 0);
  for (const u of [-0.004, 0.004]) {
    const b = box(g, 0.0024, 0.034, 0.0024, ink(0x2b3437), u, 0.028, -0.01);
    b.rotation.x = -0.6;
  }
}
function jet(p: Object3D, x: number, z: number, a: number, ink: Ink, y = 0.006) {
  const g = group(p, x, y, z);
  g.rotation.y = a;
  box(g, 0.005, 0.005, 0.03, ink(0x7b2e28));
  box(g, 0.034, 0.0016, 0.008, ink(0x8e3a30), 0, 0.001, -0.003);
  box(g, 0.012, 0.0014, 0.005, ink(0x8e3a30), 0, 0.002, 0.013);
  box(g, 0.0014, 0.008, 0.006, ink(0x8e3a30), 0, 0.006, 0.013);
}

/** What each mission's toy looks like: the thing you go there to do. */
const toys: Partial<Record<Activity, (g: Group, k: Ink) => void>> = {
  'first-strike': (g, k) => {
    for (const i of [-1, 0, 1]) truck(g, i * 0.026, i * 0.006, pi / 2, k, false, 1.15);
  },
  'line-up': (g, k) => {
    truck(g, -0.018, 0, 0.5, k);
    truck(g, 0.012, -0.014, 0.2, k);
    truck(g, 0.014, 0.016, 0.8, k);
  },
  'time-on-target': (g, k) => {
    truck(g, -0.015, 0, 0.3, k, true, 1.3);
    truck(g, 0.019, 0.004, 0.5, k, true, 1.3);
  },
  'first-bombs': (g, k) => {
    ring(g, 0.03, 0.0025, k(0xf3ead0), 0, 0.004);
    ring(g, 0.017, 0.0025, k(0xca4224), 0, 0.004);
    truck(g, -0.004, 0, 0.7, k);
    truck(g, 0.008, -0.004, 0.5, k);
  },
  'first-flak': (g, k) => {
    flak(g, 0, -0.01, k);
    truck(g, -0.023, 0.012, 0.5, k);
    truck(g, 0.023, 0.012, -0.5, k);
  },
  'bomb-or-rearm': (g, k) => {
    for (const [x, z] of [
      [-0.014, 0],
      [0, -0.012],
      [0.013, 0.003],
    ]) {
      drum(g, 0.0065, 0.018, k(0xb6472b), x, 0.009, z);
      drum(g, 0.0068, 0.002, k(0xf3ead0), x, 0.012, z);
    }
    truck(g, 0.005, 0.02, 1.5, k);
  },
  escort: (g, k) => {
    for (const i of [-1, 0, 1]) {
      const t = group(g, i * 0.024, 0, 0);
      truck(t, 0, 0, pi / 2, (c) => k(c === 0xb6472b ? 0x2f7fa3 : c));
    }
  },
  'theater-strike': (g, k) => {
    for (const x of [-0.018, 0.018]) ball(g, 0.017, 0.015, 0.022, k(0x8a8f86), x, 0, 0);
    box(g, 0.012, 0.012, 0.012, k(0xb98a4a), 0, 0.006, 0.022);
    box(g, 0.01, 0.009, 0.01, k(0xa87a3e), 0.012, 0.005, 0.024);
  },
  'north-field-raid': (g, k) => {
    box(g, 0.068, 0.002, 0.026, k(0x6d5a58), 0, 0.001, 0);
    jet(g, -0.017, 0, 0.5, k);
    jet(g, 0.019, 0, 0.5, k);
  },
  'valley-run': (g, k) => {
    for (const [x, z] of [
      [-0.007, -0.007],
      [0.007, -0.007],
      [0.007, 0.007],
      [-0.007, 0.007],
    ]) {
      const m = box(g, 0.0022, 0.05, 0.0022, k(0xca4224), x * 0.6, 0.025, z * 0.6);
      m.rotation.set(-z * 9 * 0.1, 0, x * 9 * 0.1);
    }
    ball(g, 0.013, 0.013, 0.004, k(0xf3ead0), 0, 0.05, 0.005);
    truck(g, 0.026, 0.01, 0.4, k);
  },
  'close-support': (g, k) => {
    for (const a of [0, 1, 2, 3]) {
      const w = group(g);
      w.rotation.y = (a * pi) / 2;
      box(w, 0.044, 0.016, 0.005, k(0xcbb58a), 0, 0.008, -0.022);
      drum(w, 0.0075, 0.026, k(0xb9a176), 0.022, 0.013, -0.022, 0.007, 10);
    }
    drum(g, 0.001, 0.04, k(0xf3ead0), 0, 0.02, 0);
    box(g, 0.015, 0.009, 0.001, k(0x2f7fa3), 0.008, 0.035, 0);
  },
  search: (g, k) => {
    truck(g, 0, 0, 0.6, k);
    ball(g, 0.026, 0.02, 0.024, k(0x55743a), 0, 0.004, 0.003);
    for (const [x, z] of [
      [-0.024, 0.01],
      [0.022, 0.015],
      [0.006, -0.022],
    ]) {
      drum(g, 0.008, 0.03, k(0x2d6a37), x, 0.016, z, 0, 7);
    }
  },
  interdiction: (g, k) => {
    box(g, 0.076, 0.005, 0.016, k(0xb98a4a), 0, 0.02, 0);
    for (const x of [-0.026, 0, 0.026]) box(g, 0.005, 0.02, 0.016, k(0x8a8f86), x, 0.01, 0);
    const t = group(g, 0, 0.022, 0);
    truck(t, -0.016, 0, pi / 2, k);
    truck(t, 0.018, 0, pi / 2, k);
  },
  intercept: (g, k) => {
    for (const [x, z, h] of [
      [0, -0.01, 0.058],
      [-0.026, 0.012, 0.048],
      [0.026, 0.012, 0.048],
    ]) {
      drum(g, 0.0009, h, brass, x, h / 2, z);
      jet(g, x, z, 0.9, k, h);
    }
  },
  'supply-run': (g, k) => {
    box(g, 0.018, 0.016, 0.018, k(0xb98a4a), 0, 0.009, 0);
    box(g, 0.019, 0.003, 0.019, k(0xf3ead0), 0, 0.009, 0);
    const m = new Mesh(new SphereGeometry(0.027, 14, 6, 0, pi * 2, 0, pi * 0.45), matte(0xf3ead0));
    m.position.y = 0.032;
    g.add(m);
    for (const [x, z] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      const l = box(g, 0.0007, 0.034, 0.0007, k(0xf3ead0), x * 0.013, 0.032, z * 0.013);
      l.rotation.set(z * 0.28, 0, -x * 0.28);
    }
  },
  'coast-escort': (g, k) => {
    truck(g, 0.034, 0, pi / 2, k, true, 1.1);
    for (const i of [-1, 0]) truck(g, i * 0.026, 0, pi / 2, (c) => k(c === 0xb6472b ? 0x2f7fa3 : c));
  },
  'rotor-strike': (g, k) => {
    drum(g, 0.02, 0.003, k(0x5b6a6c), -0.012, 0.002, 0.006, 0.02, 24);
    ring(g, 0.014, 0.0014, k(0xf3ead0), -0.012, 0.0045, 0.006);
    box(g, 0.003, 0.0012, 0.014, k(0xf3ead0), -0.012, 0.0045, 0.006);
    truck(g, 0.022, 0.012, 0.3, k);
    truck(g, 0.02, -0.014, -0.5, k, true);
    for (const [x, z] of [
      [-0.03, -0.016],
      [0.002, -0.026],
    ])
      drum(g, 0.008, 0.028, k(0x2d6a37), x, 0.015, z, 0, 7);
  },
  'outer-strike': (g, k) => {
    ball(g, 0.012, 0.011, 0.012, k(0x8a8f86), -0.012, 0.002, 0.008);
    ball(g, 0.012, 0.011, 0.012, k(0x8a8f86), 0.012, 0.002, 0.012);
    flak(g, 0, -0.014, k);
    drum(g, 0.006, 0.026, k(0x8d8a72), 0.026, 0.013, -0.008, 0.002, 7);
  },
};

/** Where each toy stands, as the relief measures it. They are spread out, so a hand can tell them apart. */
export const places: Partial<Record<Activity, readonly [number, number]>> = {
  'first-strike': [0, -0.2],
  'line-up': [-0.17, -0.13],
  'time-on-target': [0.17, -0.14],
  'first-bombs': [-0.2, 0.055],
  'first-flak': [0.18, 0.05],
  'bomb-or-rearm': [-0.08, 0.15],
  escort: [0.09, 0.155],
  'outer-strike': [-0.315, -0.045],
  'rotor-strike': [0.305, -0.05],
  'theater-strike': [0.1, -0.075],
  'north-field-raid': [-0.13, -0.2],
  'valley-run': [0.265, -0.06],
  'close-support': [0.02, 0.075],
  search: [-0.14, -0.045],
  'coast-escort': [0.19, 0.1],
  interdiction: [0.075, -0.215],
  intercept: [-0.285, -0.05],
  'supply-run': [-0.02, -0.095],
};

export function missionToy(parent: Group, id: Activity, open: boolean) {
  toys[standardMission(id)]?.(parent, open ? painted : bare);
}

const steelish = 0x6b777b,
  olive = matte(0x4f6256),
  oliveDark = matte(0x3b4a41);
const fins = (g: Object3D, y: number, z: number, r: number, c: number | MeshBasicMaterial | typeof olive) => {
  box(g, r * 2.1, 0.0014, 0.008, c, 0, y, z);
  box(g, 0.0014, r * 2.1, 0.008, c, 0, y, z);
};
/** Each about three centimetres across. */
const charms: Record<string, (g: Group) => void> = {
  bombs: (g) => {
    for (const x of [-0.013, 0.013]) {
      ball(g, 0.009, 0.009, 0.026, olive, x, 0.01, 0);
      box(g, 0.018, 0.0016, 0.008, oliveDark, x, 0.01, 0.023);
      box(g, 0.0016, 0.018, 0.008, oliveDark, x, 0.01, 0.023);
      drum(g, 0.0092, 0.003, yellow, x, 0.01, -0.01).rotation.x = pi / 2;
    }
  },
  armor: (g) => {
    for (let i = 0; i < 3; i++) {
      const b = slab(g, 0.036, 0.003, 0.032, 0.004, steelish, 0, 0.003 + i * 0.0036, -i * 0.002);
      b.rotation.y = i * 0.12;
    }
    for (const x of [-0.012, 0.012]) for (const z of [-0.012, 0.008]) ball(g, 0.0018, 0.0012, 0.0018, brass, x, 0.0125, z);
  },
  laser: (g) => {
    drum(g, 0.009, 0.034, dark, 0, 0.012, 0, 0.009, 16).rotation.x = pi / 2;
    drum(g, 0.0115, 0.008, brass, 0, 0.012, -0.017, 0.0115, 16).rotation.x = pi / 2;
    drum(g, 0.009, 0.002, flat(0xff5a3c), 0, 0.012, -0.022, 0.009, 16).rotation.x = pi / 2;
    box(g, 0.02, 0.004, 0.014, steelish, 0, 0.002, 0);
  },
  seeker: (g) => {
    drum(g, 0.006, 0.036, ivory, 0, 0.009, 0.002, 0.006, 12).rotation.x = pi / 2;
    ball(g, 0.006, 0.006, 0.009, red, 0, 0.009, -0.017);
    for (const z of [-0.004, 0.018]) {
      box(g, 0.024, 0.0014, 0.007, steelish, 0, 0.009, z);
      box(g, 0.0014, 0.02, 0.007, steelish, 0, 0.009, z);
    }
  },
  glide: (g) => {
    ball(g, 0.008, 0.008, 0.024, olive, 0, 0.012, 0);
    box(g, 0.05, 0.0018, 0.01, yellow, 0, 0.015, 0.002);
    box(g, 0.018, 0.0016, 0.006, yellow, 0, 0.013, 0.021);
  },
  pipper: (g) => {
    box(g, 0.028, 0.005, 0.026, dark, 0, 0.003, 0);
    box(g, 0.024, 0.03, 0.0024, new MeshBasicMaterial({ color: 0x9fe8d8, transparent: true, opacity: 0.5 }), 0, 0.02, 0).rotation.x = -0.6;
    const r = ring(g, 0.007, 0.0014, flat(0xffb03b), 0, 0.021, 0.0025);
    r.rotation.x = -0.6;
  },
  stabiliser: (g) => {
    drum(g, 0.017, 0.006, steelish, 0, 0.003, 0);
    ring(g, 0.0145, 0.0022, brass, 0, 0.016).rotation.x = -1.1;
    ring(g, 0.0145, 0.0018, brass, 0, 0.016).rotation.y = 0.9;
    ball(g, 0.006, 0.006, 0.006, red, 0, 0.016, 0);
  },
  'laser-range': (g) => {
    drum(g, 0.006, 0.044, brass, 0, 0.01, 0, 0.009, 16).rotation.x = pi / 2;
    drum(g, 0.0092, 0.004, dark, 0, 0.01, -0.021, 0.0092, 16).rotation.x = pi / 2;
  },
  'glide-range': (g) => {
    for (const s of [-1, 1]) {
      const b = box(g, 0.024, 0.002, 0.012, yellow, s * 0.015, 0.005, 0);
      b.rotation.y = s * 0.3;
    }
    box(g, 0.008, 0.006, 0.022, steelish, 0, 0.005, 0);
  },
  rockets: (g: Group) => {
    for (const [x, y] of [
      [-0.011, 0.009],
      [0.011, 0.009],
      [0, 0.024],
    ]) {
      drum(g, 0.0085, 0.034, steelish, x, y, 0.004, 0.0085, 14).rotation.x = pi / 2;
      const n = drum(g, 0.0065, 0.014, red, x, y, -0.019, 0.001, 14);
      n.rotation.x = -pi / 2;
    }
  },
  drum: (g: Group) => {
    drum(g, 0.017, 0.02, olive, 0, 0.017, 0, 0.017, 22).rotation.x = pi / 2;
    drum(g, 0.012, 0.021, oliveDark, 0, 0.017, 0, 0.012, 18).rotation.x = pi / 2;
    for (let i = 0; i < 7; i++) {
      const b = drum(g, 0.0022, 0.014, brass, 0.016 + i * 0.0052, 0.03 - i * i * 0.0006, 0, 0.0022, 8);
      b.rotation.x = pi / 2;
    }
  },
  explosive: (g: Group) => {
    for (const x of [-0.014, 0, 0.014]) {
      drum(g, 0.005, 0.022, brass, x, 0.011, 0, 0.005, 12);
      drum(g, 0.005, 0.012, red, x, 0.028, 0, 0.0008, 12);
      ring(g, 0.0052, 0.001, yellow, x, 0.02);
    }
  },
  engines: (g: Group) => {
    drum(g, 0.015, 0.02, steelish, 0, 0.018, 0, 0.015, 20).rotation.x = pi / 2;
    for (let i = 0; i < 7; i++) {
      const a = (i * 2 * pi) / 7;
      box(g, 0.006, 0.006, 0.012, dark, Math.sin(a) * 0.0125, 0.018 + Math.cos(a) * 0.0125, -0.004).rotation.z = -a;
    }
    ball(g, 0.004, 0.004, 0.008, yellow, 0, 0.018, -0.014);
    for (let i = 0; i < 3; i++) {
      const p = group(g, 0, 0.018, -0.014);
      p.rotation.z = (i * 2 * pi) / 3;
      box(p, 0.004, 0.02, 0.0014, ivory, 0, 0.013, 0);
    }
  },
  rack: (g: Group) => {
    box(g, 0.044, 0.004, 0.012, steelish, 0, 0.026, 0);
    for (const x of [-0.0135, 0.0135]) {
      ball(g, 0.0075, 0.0075, 0.021, olive, x, 0.013, 0);
      fins(g, 0.013, 0.018, 0.007, oliveDark);
      box(g, 0.015, 0.0014, 0.007, oliveDark, x, 0.013, 0.018);
      drum(g, 0.0014, 0.008, steel, x, 0.022, 0);
    }
  },
  heavy: (g: Group) => {
    ball(g, 0.0165, 0.0165, 0.03, olive, 0, 0.0165, -0.002);
    for (const y of [0]) {
      box(g, 0.032, 0.0018, 0.01, oliveDark, 0, 0.0165 + y, 0.026);
      box(g, 0.0018, 0.032, 0.01, oliveDark, 0, 0.0165 + y, 0.026);
    }
    drum(g, 0.0155, 0.004, red, 0, 0.0165, -0.016, 0.0155, 20).rotation.x = pi / 2;
  },
};

// The numbers come from weapons.ts, aircraft.ts and upgrades.ts.
interface Back {
  big: string;
  text: string;
  fits: Archetype[];
  who?: 'PILOT' | 'GUNNER';
  part?: string;
  plane?: Archetype;
}
const turrets: Archetype[] = ['bulwark', 'helicopter', 'fortress', 'bomber'];
const backs: Record<Item, Back> = {
  bulwark: { big: 'TWO SEATS', text: 'You fly. Your friend works the guns in the nose.', fits: ['bulwark'], plane: 'bulwark' },
  swift: { big: 'FAST', text: 'One seat. Cruises at 130 knots, where the Trainer does 85.', fits: ['swift'], plane: 'swift' },
  kestrel: { big: 'HOVERS', text: 'A helicopter with two seats, side by side.', fits: ['helicopter'], plane: 'helicopter' },
  gunship: { big: 'SIDE GUNS', text: 'Two seats. Circle the target while your gunner fires from the left side.', fits: ['fortress'], plane: 'fortress' },
  bomber: { big: 'TOUGHEST', text: 'Two seats. Your gunner rides in a ball under the belly.', fits: ['bomber'], plane: 'bomber' },
  bombs: { big: '4 BOMBS', text: 'Each blast reaches 29 metres.', fits: ['trainer', 'swift', 'bulwark', 'bomber'], who: 'PILOT', part: 'bombs' },
  rockets: { big: '8 ROCKETS', text: 'They fire in pairs. One pair destroys an anti-aircraft gun.', fits: ['helicopter'], who: 'PILOT', part: 'rockets' },
  'trainer-armor': { big: '+25% HEALTH', text: '125 instead of 100.', fits: ['trainer'], who: 'PILOT', part: 'armor' },
  'bulwark-armor': { big: '+25% HEALTH', text: '150 instead of 120.', fits: ['bulwark'], who: 'PILOT', part: 'armor' },
  'swift-drum': { big: '+50% AMMO', text: 'Your nose gun carries 161 rounds instead of 107.', fits: ['swift'], who: 'PILOT', part: 'drum' },
  'swift-explosive': { big: 'ROUNDS BURST', text: 'Every hit hurts everything within 4 metres.', fits: ['swift'], who: 'PILOT', part: 'explosive' },
  'swift-armor': { big: '+25% HEALTH', text: '125 instead of 100.', fits: ['swift'], who: 'PILOT', part: 'armor' },
  'kestrel-drum': { big: '+50% AMMO', text: 'The pilot’s gun carries 120 rounds instead of 80.', fits: ['helicopter'], who: 'PILOT', part: 'drum' },
  'kestrel-armor': { big: '+25% HEALTH', text: '138 instead of 110.', fits: ['helicopter'], who: 'PILOT', part: 'armor' },
  'gunship-engines': { big: '+20% THRUST', text: 'Climbs faster and flies faster.', fits: ['fortress'], who: 'PILOT', part: 'engines' },
  'gunship-armor': { big: '+25% HEALTH', text: '188 instead of 150.', fits: ['fortress'], who: 'PILOT', part: 'armor' },
  'bomber-rack': { big: '+2 BOMBS', text: 'Carries six instead of four.', fits: ['bomber'], who: 'PILOT', part: 'rack' },
  'bomber-heavy': { big: 'BIGGER BLAST', text: 'Each bomb reaches 40 metres instead of 29.', fits: ['bomber'], who: 'PILOT', part: 'heavy' },
  'bomber-armor': { big: '+25% HEALTH', text: '225 instead of 180.', fits: ['bomber'], who: 'PILOT', part: 'armor' },
  designator: {
    big: 'LASER MISSILES',
    text: 'Hold the red dot on a target and the missile flies to it.',
    fits: ['bulwark', 'helicopter', 'fortress'],
    who: 'GUNNER',
    part: 'laser',
  },
  seeker: { big: 'IT CHASES', text: 'Lock a target, fire, and the missile follows it.', fits: ['bulwark', 'helicopter'], who: 'GUNNER', part: 'seeker' },
  glide: { big: 'YOU STEER IT', text: 'Fly the bomb down yourself, from up to 1,200 metres away.', fits: ['bulwark'], who: 'GUNNER', part: 'glide' },
  pipper: { big: 'AIM HERE', text: 'A mark shows where to shoot to hit a moving target.', fits: turrets, who: 'GUNNER', part: 'pipper' },
  stabiliser: { big: 'STEADY GUNS', text: 'Your guns stay on the target while the pilot turns.', fits: turrets, who: 'GUNNER', part: 'stabiliser' },
  'laser-range': {
    big: 'TWICE AS FAR',
    text: 'Laser missiles reach 1,200 metres. Needs the Laser scope.',
    fits: ['bulwark', 'helicopter', 'fortress'],
    who: 'GUNNER',
    part: 'laser-range',
  },
  'glide-range': { big: '50% FARTHER', text: 'Glide bombs reach 1,800 metres. Needs the Glide bomb.', fits: ['bulwark'], who: 'GUNNER', part: 'glide-range' },
};

export const itemBack = (id: Item) => backs[id];
export const itemName = (id: Item) => items[id].name.replace(' helicopter', '').toUpperCase();

/** The item itself, `size` metres across, standing on its middle. */
export function charm(id: Item, size: number) {
  const { plane, part } = backs[id];
  if (plane) return aircraft(plane, size * 1.5);
  const root = new Group(),
    model = group(root);
  charms[part!](model);
  const bounds = new Box3().setFromObject(model, true),
    wide = bounds.getSize(new Vector3()),
    middle = bounds.getCenter(new Vector3());
  const k = Math.min(size / Math.max(wide.x, wide.z), (size * 0.8) / wide.y);
  model.scale.setScalar(k);
  model.position.set(-middle.x * k, -bounds.min.y * k, -middle.z * k);
  return moving(root);
}

/** A little pilot. */
export function peg(p: Object3D, color: typeof yellow, x = 0, y = 0, z = 0, s = 1) {
  const g = group(p, x, y, z);
  g.scale.setScalar(s);
  drum(g, 0.0085, 0.018, color, 0, 0.009, 0, 0.0065, 16);
  ball(g, 0.0088, 0.0088, 0.0088, matte(0xe9bf93), 0, 0.0245, 0);
  ball(g, 0.0098, 0.0085, 0.0098, color, 0, 0.0275, 0.0012);
  box(g, 0.0125, 0.0042, 0.004, dark, 0, 0.0262, -0.0078);
  return g;
}
/** An empty seat: a glowing ring over a dark hole. */
export function socket(p: Object3D, x: number, y: number, z: number, s = 1) {
  const g = group(p, x, y, z);
  g.scale.setScalar(s);
  ring(g, 0.0115, 0.0026, flat(0xffb02e), 0, 0.012);
  drum(g, 0.0095, 0.002, dark, 0, 0.0115, 0);
  return g;
}
