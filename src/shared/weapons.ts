import type { Terrain } from './terrain/index.ts';
import { radians, type Vec3 } from './flight-math.ts';

// Weapon systems. Aircraft mount them at stations; missions decide how much ammunition each mount starts with.

export type WeaponKind = 'gun' | 'bomb' | 'turret' | 'burst' | 'guided';

export interface WeaponDefinition {
  label: string;
  kind: WeaponKind;
  /** Ticks between shots. */
  cooldown: number;
  /** Rounds in a full load. */
  ammo: number;
  damage: number;
  /** Ticks from launch to impact for guided weapons. */
  travelTicks?: number;
}

export const weapons = {
  'fixed-gun': { label: 'Gun', kind: 'gun', cooldown: 4, ammo: 80, damage: 12 },
  'arc-repeater': { label: 'Arc repeater', kind: 'gun', cooldown: 6, ammo: 72, damage: 20 },
  'arcade-bomb': { label: 'Bomb', kind: 'bomb', cooldown: 38, ammo: 4, damage: 100 },
  'nose-turret': { label: 'Turret', kind: 'turret', cooldown: 5, ammo: 90, damage: 18 },
  'side-turret': { label: 'Turret', kind: 'turret', cooldown: 4, ammo: 100, damage: 15 },
  'burst-cannon': { label: 'Burst cannon', kind: 'burst', cooldown: 28, ammo: 7, damage: 84 },
  pulse: { label: 'Pulse', kind: 'guided', cooldown: 40, ammo: 3, damage: 96, travelTicks: 30 },
  'glide-bomb': { label: 'Glide bomb', kind: 'guided', cooldown: 55, ammo: 3, damage: 120 },
} satisfies Record<string, WeaponDefinition>;

export type WeaponId = keyof typeof weapons;

/** Gun rounds travel this many world units per second. */
export const tracerSpeed = 720;
/** How far gun rounds fly before they expire, for a pilot's fixed gun and a gunner's turret. */
export const gunRange = { pilot: 360, observer: 480 } as const;
/** Tracers light this far downrange, or sooner on a shorter shot, so they never start on the barrel. */
export const tracerStart = 50;
export const bombTravel = 82;
export const bombRadius = 29;
export const glideFlight = {
  speed: 60, turnRate: radians(25), minPitch: radians(-65), seconds: 20, radius: bombRadius,
};

export function bombPoint(from: Vec3, heading: Vec3): Vec3 {
  const length = Math.hypot(heading[0], heading[2]);
  return length < 0.01 ? [from[0], 0, from[2]] :
    [from[0] + heading[0] / length * bombTravel, 0, from[2] + heading[2] / length * bombTravel];
}

// Pilot stations fire a fixed gun and drop bombs.

export type Weapon = 'gun' | 'bomb';
export interface PilotMount { id: WeaponId; position: Vec3; cooldown: number; ammo: number; damage: number }
export type PilotMounts = Record<Weapon, PilotMount>;

/** Mounts a fixed gun and a bomb at aircraft-local positions. */
export function pilotMounts(gun: [WeaponId, Vec3], bomb: [WeaponId, Vec3]): PilotMounts {
  const mount = ([id, position]: [WeaponId, Vec3]) => {
    const { cooldown, ammo, damage } = weapons[id];
    return { id, position, cooldown, ammo, damage };
  };
  return { gun: mount(gun), bomb: mount(bomb) };
}

// Gunner stations carry up to four weapon slots and cycle through them in mount order.

export const crewWeapons = ['turret', 'pulse', 'glide', 'burst'] as const;
export type CrewWeapon = typeof crewWeapons[number];
export const crewWeaponLabels: Record<CrewWeapon, string> = {
  turret: 'Turret', pulse: 'Pulse', glide: 'Glide bomb', burst: 'Burst cannon',
};

interface CrewSlot { kind: WeaponKind; cooldown: number; ammo: number; damage: number }
export interface CrewMounts {
  order: readonly CrewWeapon[];
  turret: CrewSlot;
  burst?: CrewSlot;
  pulse?: CrewSlot & { travelTicks: number };
  glide?: CrewSlot;
}

/** Fills a gunner station's slots from the weapon catalog. The turret slot is required. */
export function crewMounts(slots: { turret: WeaponId } & Partial<Record<Exclude<CrewWeapon, 'turret'>, WeaponId>>): CrewMounts {
  const order = (Object.keys(slots) as CrewWeapon[]).filter((slot) => crewWeapons.includes(slot));
  const mounts: Record<string, unknown> = { order };
  for (const slot of order) {
    const { kind, cooldown, ammo, damage, travelTicks } = weapons[slots[slot]!] as WeaponDefinition;
    mounts[slot] = { kind, cooldown, ammo, damage, ...(travelTicks ? { travelTicks } : {}) };
  }
  return mounts as unknown as CrewMounts;
}

export const crewActions = ['cycle', 'launch', 'hold'] as const;
export type CrewAction = typeof crewActions[number];

export interface CrewReadout {
  designation: string | null;
  weapon: CrewWeapon;
  ammo: Record<CrewWeapon, number>;
  readyAt: Record<CrewWeapon, number>;
}

/** First contact on the arcade bomb's 35-tick parabola. Used for both the sight and the authoritative drop. */
export function bombLanding(from: Vec3, heading: Vec3, terrain: Terrain) {
  const to = bombPoint(from, heading);
  to[1] = terrain.heightAt(to[0], to[2]);
  const previous: Vec3 = [...from], next: Vec3 = [0, 0, 0];
  const ticks = 35;
  for (let tick = 1; tick <= ticks; tick++) {
    const t = tick/ticks;
    next[0] = from[0] + (to[0]-from[0])*t;
    next[1] = from[1] + (to[1]-from[1])*t*t;
    next[2] = from[2] + (to[2]-from[2])*t;
    if (terrain.segmentBlocked(previous, next, next)) return { to: next, ticks: tick };
    previous[0] = next[0]; previous[1] = next[1]; previous[2] = next[2];
  }
  return { to, ticks };
}
