import type { Archetype } from '../shared/aircraft.ts';

// Each aircraft's cockpit has its own trim (ADR 87). The models only say what a part is, its role; a trim says what that
// role is made of in one aircraft and how worn it is.

/** What a part is made of. The numbers are read by `interior-material.ts`. */
export const stuff = { paint: 0, metal: 1, leather: 2, crackle: 3, walnut: 4, plastic: 5 } as const;
export type Stuff = keyof typeof stuff;

export type Role = 'wall' | 'lining' | 'frame' | 'floor' | 'seat' | 'stitch' | 'metal' | 'pad' | 'dash' | 'plate' | 'bezel' |
  'dark' | 'guard' | 'brass';

export interface Trim {
  readonly parts: Readonly<Record<Role, readonly [color: number, Stuff]>>;
  /** The stick's grip, which is never red, so that only its trigger is (ADR 106), and the throttle's. */
  readonly grip: number;
  readonly lever: number;
  /** From 0, new, to 1, years of work. */
  readonly wear: number;
  /** Dials are black with cream marks, or cream with dark ones. */
  readonly dials: 'black' | 'cream';
  /** The maker's plate: brass, or black enamel. */
  readonly plate: 'brass' | 'enamel';
}

const shared = { dark: [0x161c1e, 'plastic'], guard: [0xb8301f, 'plastic'] } as const;

export const trims: Readonly<Record<Archetype, Trim>> = {
  // Blue-grey paint, walnut and brass, and cream dials: an old and much loved trainer.
  trainer: {
    parts: {
      ...shared, wall: [0x2f6076, 'paint'], lining: [0x28505f, 'paint'], frame: [0xb98f56, 'metal'], floor: [0x4a3c3c, 'crackle'],
      seat: [0xb4613f, 'leather'], stitch: [0xf2dcb0, 'leather'], metal: [0xc9a264, 'metal'], pad: [0x43282c, 'leather'],
      dash: [0x7a4f34, 'walnut'], plate: [0x7a4f34, 'walnut'], bezel: [0xc9a264, 'metal'], brass: [0xc9a264, 'metal'],
    },
    grip: 0xe6d2ae, lever: 0xc9452e, wear: 0.95, dials: 'cream', plate: 'brass',
  },
  // Teal paint, cream frames and walnut.
  bulwark: {
    parts: {
      ...shared, wall: [0x3d7480, 'paint'], lining: [0x35636d, 'paint'], frame: [0xe8dfca, 'paint'], floor: [0x46504f, 'crackle'],
      seat: [0xb4683c, 'leather'], stitch: [0xf2dcb0, 'leather'], metal: [0xc2b490, 'metal'], pad: [0x262a2c, 'leather'],
      dash: [0x7a4f34, 'walnut'], plate: [0x7a4f34, 'walnut'], bezel: [0xc9a264, 'metal'], brass: [0xc9a264, 'metal'],
    },
    grip: 0x2a2f2e, lever: 0xd4472a, wear: 0.32, dials: 'black', plate: 'brass',
  },
  // Pale green-grey paint and black crackle panels, nearly new.
  swift: {
    parts: {
      ...shared, wall: [0x9db0a8, 'paint'], lining: [0x77908a, 'paint'], frame: [0xe2dfd2, 'paint'], floor: [0x4c5654, 'crackle'],
      seat: [0xb0693c, 'leather'], stitch: [0xe9dcc0, 'leather'], metal: [0xb4b9b6, 'metal'], pad: [0x23292c, 'leather'],
      dash: [0x2a3235, 'crackle'], plate: [0x39454a, 'crackle'], bezel: [0x77908a, 'paint'], brass: [0x25292a, 'plastic'],
    },
    grip: 0x2a2f2e, lever: 0xd4472a, wear: 0.06, dials: 'black', plate: 'enamel',
  },
  // A working cargo hold: sage paint, canvas and black panels.
  fortress: {
    parts: {
      ...shared, wall: [0x6f8a72, 'paint'], lining: [0x587060, 'paint'], frame: [0xe6d9b8, 'paint'], floor: [0x4d4a40, 'crackle'],
      seat: [0x9c6a3e, 'leather'], stitch: [0xf0dfb8, 'leather'], metal: [0xb7b09c, 'metal'], pad: [0x2a2a26, 'leather'],
      dash: [0x2c3230, 'crackle'], plate: [0x3d4540, 'crackle'], bezel: [0xc9a264, 'metal'], brass: [0xc9a264, 'metal'],
    },
    grip: 0xe0a52e, lever: 0xe0a52e, wear: 0.5, dials: 'black', plate: 'brass',
  },
  // Warm grey paint and burgundy leather, with a walnut panel.
  bomber: {
    parts: {
      ...shared, wall: [0x8f8672, 'paint'], lining: [0x776f60, 'paint'], frame: [0x74333a, 'paint'], floor: [0x453c3a, 'crackle'],
      seat: [0x7d3a36, 'leather'], stitch: [0xf0dfb8, 'leather'], metal: [0xc2b490, 'metal'], pad: [0x2c2526, 'leather'],
      dash: [0x6b442e, 'walnut'], plate: [0x6b442e, 'walnut'], bezel: [0xc9a264, 'metal'], brass: [0xc9a264, 'metal'],
    },
    grip: 0xe0a52e, lever: 0xe0a52e, wear: 0.45, dials: 'black', plate: 'brass',
  },
  // Pale teal paint, black panels and orange leather.
  helicopter: {
    parts: {
      ...shared, wall: [0x7fa09f, 'paint'], lining: [0x5f8386, 'paint'], frame: [0xe8dfca, 'paint'], floor: [0x464e4e, 'crackle'],
      seat: [0xb4602f, 'leather'], stitch: [0xf2dcb0, 'leather'], metal: [0xb4b9b6, 'metal'], pad: [0x24292b, 'leather'],
      dash: [0x2a3235, 'crackle'], plate: [0x39454a, 'crackle'], bezel: [0xb4b9b6, 'metal'], brass: [0x25292a, 'plastic'],
    },
    grip: 0x2a2f2e, lever: 0xcf5a2c, wear: 0.4, dials: 'black', plate: 'enamel',
  },
};
