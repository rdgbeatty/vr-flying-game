import type { Terrain } from './terrain/index.ts';
import { radians, type Vec3 } from './flight-math.ts';

// Weapon systems. Aircraft mount them at stations; missions decide how much ammunition each mount starts with.

export type WeaponKind = 'gun' | 'bomb' | 'rocket' | 'turret' | 'burst' | 'guided' | 'laser' | 'seeker';

export interface WeaponDefinition {
  label: string;
  kind: WeaponKind;
  /** Ticks between shots. */
  cooldown: number;
  /** Rounds in a full load. */
  ammo: number;
  damage: number;
}

export const weapons = {
  'fixed-gun': { label: 'Gun', kind: 'gun', cooldown: 4, ammo: 80, damage: 12 },
  // The Swift's gun: 10 rounds a second for the standard gun's 10.7 s of fire (ADR 63).
  repeater: { label: 'Repeater', kind: 'gun', cooldown: 3, ammo: 107, damage: 12 },
  'arcade-bomb': { label: 'Bomb', kind: 'bomb', cooldown: 38, ammo: 4, damage: 100 },
  // Each rocket of a pair. A pair kills an AA gun or armored vehicle (48 health); a bunker (72) takes two (ADR 64).
  rocket: { label: 'Rockets', kind: 'rocket', cooldown: 24, ammo: 8, damage: 40 },
  'nose-turret': { label: 'Turret', kind: 'turret', cooldown: 5, ammo: 90, damage: 18 },
  'side-turret': { label: 'Turret', kind: 'turret', cooldown: 4, ammo: 100, damage: 15 },
  'burst-cannon': { label: 'Burst cannon', kind: 'burst', cooldown: 28, ammo: 7, damage: 84 },
  'glide-bomb': { label: 'Glide bomb', kind: 'guided', cooldown: 55, ammo: 3, damage: 120 },
  // One hit kills an AA gun or armored vehicle (48 health); a bunker (72) takes two (ADR 63).
  'laser-missile': { label: 'Laser missile', kind: 'laser', cooldown: 45, ammo: 2, damage: 60 },
  // One hit kills an aircraft or a soft vehicle; armor and bunkers take a quarter (ADR 63, `seekerFlight.soft`).
  seeker: { label: 'Seeker', kind: 'seeker', cooldown: 40, ammo: 3, damage: 96 },
} satisfies Record<string, WeaponDefinition>;

export type WeaponId = keyof typeof weapons;

/** Gun rounds travel this many world units per second. */
export const tracerSpeed = 720;
/**
 * A round leaves the muzzle at `tracerSpeed` along the aim `(x, y, z)`, plus the firing aircraft's velocity, as real
 * rounds do: a side gun's stream stays abeam of the gun instead of trailing aft. Writes the direction of flight to
 * `out` and returns the speed. The server flies rounds with it and the client's sight casts along it.
 */
export function shotFlight(x: number, y: number, z: number, velocity: readonly number[], out: Vec3) {
  out[0] = x * tracerSpeed + velocity[0];
  out[1] = y * tracerSpeed + velocity[1];
  out[2] = z * tracerSpeed + velocity[2];
  const speed = Math.hypot(out[0], out[1], out[2]);
  out[0] /= speed; out[1] /= speed; out[2] /= speed;
  return speed;
}
/**
 * The inverse of `shotFlight`: the unit aim that sends a round from an aircraft moving at `velocity` along the unit
 * direction `(x, y, z)`. Written to `out`.
 */
export function aimForFlight(x: number, y: number, z: number, velocity: readonly number[], out: Vec3) {
  const along = x * velocity[0] + y * velocity[1] + z * velocity[2];
  const square = velocity[0] ** 2 + velocity[1] ** 2 + velocity[2] ** 2;
  const speed = along + Math.sqrt(Math.max(0, along * along - square + tracerSpeed * tracerSpeed));
  for (let axis = 0; axis < 3; axis++) out[axis] = ((axis ? axis === 1 ? y : z : x) * speed - velocity[axis]) / tracerSpeed;
  return out;
}
/**
 * Where to aim at a target at `target` moving at `drift`, for a round fired from `from` aboard an aircraft moving at
 * `velocity`: the point where the round and the target meet. A gun sight laid on it hits. Writes `out` and returns
 * the round's distance to it, which may lie beyond the gun's range. The lead pipper marks it (ADR 64).
 */
export function leadPoint(from: Readonly<Vec3>, target: Readonly<Vec3>, drift: Readonly<Vec3>, velocity: Readonly<Vec3>, out: Vec3) {
  let distance = Math.hypot(target[0] - from[0], target[1] - from[1], target[2] - from[2]);
  let seconds = distance / tracerSpeed;
  for (let pass = 0; pass < 4; pass++) {
    for (let axis = 0; axis < 3; axis++) out[axis] = target[axis] + drift[axis] * seconds;
    const x = out[0] - from[0], y = out[1] - from[1], z = out[2] - from[2];
    distance = Math.hypot(x, y, z);
    if (distance < 1) return distance;
    // The round's speed along this line, as in `aimForFlight`.
    aimForFlight(x / distance, y / distance, z / distance, velocity, leadAim);
    seconds = distance / shotFlight(leadAim[0], leadAim[1], leadAim[2], velocity, leadAim);
  }
  return distance;
}
const leadAim: Vec3 = [0, 0, 0];
/** How far gun rounds fly before they expire, for a pilot's fixed gun and a gunner's turret. */
export const gunRange = { pilot: 360, observer: 480 } as const;
/** Tracers light this far downrange, or sooner on a shorter shot, so they never start on the barrel. */
export const tracerStart = 0.30;
export const bombRadius = 29;
export const glideFlight = {
  speed: 60, turnRate: radians(25), minPitch: radians(-65), radius: bombRadius,
};
const glideSlope = Math.tan(-glideFlight.minPitch);
/**
 * Whether a glide bomb launched `height` metres above a target and `distance` metres from it across the ground can
 * strike it. The bomb cannot climb, dives no steeper than `minPitch` and flies `reach` metres before it is lost.
 * Its blast reaches `radius`, so a dive that lands that far past the target, or a flight that ends that far short of it,
 * still counts. The gunner's glide cue shows this for the locked target (ADR 63).
 */
export function glideReach(height: number, distance: number, reach = standardReach.glide) {
  const { radius } = glideFlight;
  return height >= 0 && height <= (distance + radius) * glideSlope && Math.hypot(height, distance) <= reach + radius;
}
/**
 * The laser missile flies to the designator's dot ([ADR 63](../../docs/adr/63-gunner-tools.md)). The designator
 * measures range out to `designatorRange`, so the gunner reads distance beyond the missile's reach
 * (`GunnerReach.laser`). A missile is lost `margin` seconds after it should have arrived. The blast catches targets
 * within `radius` of the impact as well as the one it strikes.
 */
export const laserFlight = {
  designatorRange: 2000, speed: 150, turnRate: radians(80), radius: 8, margin: 2,
};

/**
 * How far a gunner's guided weapons reach, in metres. The Laser range and Long-range glide bomb upgrades extend it
 * past the AA guns' 700 m (`aaRangeMetres`), so their owner can attack from outside it ([ADR 64](../../docs/adr/64-progression-and-economy.md)).
 */
export interface GunnerReach {
  /** The farthest dot a laser missile launches at. */
  readonly laser: number;
  /** The farthest target the turret sight locks for a glide bomb. */
  readonly lock: number;
  /** How far a glide bomb flies before it is lost. */
  readonly glide: number;
}
export const standardReach: GunnerReach = { laser: 600, lock: 480, glide: 1200 };
export const extendedReach: GunnerReach = { laser: 1200, lock: 960, glide: 1800 };
const reaches: readonly GunnerReach[] = [standardReach, { ...standardReach, laser: extendedReach.laser },
  { ...extendedReach, laser: standardReach.laser }, extendedReach];
/** The reach of a gunner with either upgrade, both or neither. */
export const gunnerReach = (longLaser: boolean, longGlide: boolean) => reaches[Number(longLaser) + 2 * Number(longGlide)];

/**
 * The Kestrel's rockets ([ADR 64](../../docs/adr/64-progression-and-economy.md)). Each pull of the release trigger
 * fires a pair straight along the nose, one from each pod `spread` metres either side of the mount. They burst on the
 * first thing they strike and catch targets within `radius`, or are lost after `reach` metres.
 */
export const rocketFlight = { reach: 600, speed: 240, radius: 6, spread: 1.55, pair: 2 };

/**
 * The Seeker's fire-and-forget missile ([ADR 63](../../docs/adr/63-gunner-tools.md)). Held on a target within the
 * auto-lock's cone and reach for `lockTicks`, the tube locks; the missile then flies to the locked target on its
 * own, launching from below the fuselage, and is lost after `seconds`. Its blast catches targets
 * within `radius`. Armor and bunkers take `soft` of its damage, so they stay the laser missile's and glide bomb's job.
 */
export const seekerFlight = {
  speed: 170, turnRate: radians(120), seconds: 5, radius: 6, lockTicks: 30, soft: 0.25,
  launch: [0, -1.05, -1.2] as Vec3,
};

// Pilot stations fire a fixed gun and drop bombs.

/** The pilot's two weapons. The `bomb` slot holds what the release trigger drops or launches: bombs, or the Kestrel's rockets. */
export type Weapon = 'gun' | 'bomb';
export interface PilotMount {
  id: WeaponId; position: Vec3; cooldown: number; ammo: number; damage: number;
  /** Blast radius in metres, where it differs from the weapon's own: Heavy bombs and Explosive rounds set it. */
  radius?: number;
}
export const firesRockets = (mounts: PilotMounts | undefined) => mounts?.bomb.id === 'rocket';
/** The blast radius of what this mount drops or fires. A plain gun round has none. */
export const blastRadius = ({ id, radius }: PilotMount) =>
  radius ?? (id === 'rocket' ? rocketFlight.radius : id === 'arcade-bomb' ? bombRadius : 0);
export type PilotMounts = Record<Weapon, PilotMount>;

/** Mounts a fixed gun and a bomb at aircraft-local positions. */
export function pilotMounts(gun: [WeaponId, Vec3], bomb: [WeaponId, Vec3]): PilotMounts {
  const mount = ([id, position]: [WeaponId, Vec3]) => {
    const { cooldown, ammo, damage } = weapons[id];
    return { id, position, cooldown, ammo, damage };
  };
  return { gun: mount(gun), bomb: mount(bomb) };
}

// Gunner stations carry up to four weapon slots and cycle through them in mount order on desktop. Handheld tools are
// picked up rather than cycled (ADR 63): the laser designator and the Seeker are live while the gunner holds them, and
// in VR the glide bomb is selected while the gunner holds the glide stick.

export const crewWeapons = ['turret', 'glide', 'burst', 'laser', 'seeker'] as const;
export type CrewWeapon = typeof crewWeapons[number];
export const handheldTools = ['laser', 'seeker'] as const satisfies readonly CrewWeapon[];
export type HandheldTool = typeof handheldTools[number];
/** Everything a gunner takes from a clip: the pointed tools, and the glide stick, which selects the glide bomb. */
export const gunnerTools = [...handheldTools, 'glide'] as const;
export type GunnerTool = typeof gunnerTools[number];
export const crewWeaponLabels: Record<CrewWeapon, string> = {
  turret: 'Turret', glide: 'Glide bomb', burst: 'Burst cannon', laser: 'Laser missile', seeker: 'Seeker',
};

interface CrewSlot { id: WeaponId; kind: WeaponKind; cooldown: number; ammo: number; damage: number }
export interface CrewMounts {
  order: readonly CrewWeapon[];
  turret: CrewSlot;
  burst?: CrewSlot;
  glide?: CrewSlot;
  laser?: CrewSlot;
  seeker?: CrewSlot;
}

/** Fills a gunner station's slots from the weapon catalog. The turret slot is required. */
export function crewMounts(slots: { turret: WeaponId } & Partial<Record<Exclude<CrewWeapon, 'turret'>, WeaponId>>): CrewMounts {
  const order = (Object.keys(slots) as CrewWeapon[])
    .filter((slot) => crewWeapons.includes(slot) && !(handheldTools as readonly CrewWeapon[]).includes(slot));
  const mounts: Record<string, unknown> = { order };
  for (const slot of Object.keys(slots) as CrewWeapon[]) {
    const { kind, cooldown, ammo, damage } = weapons[slots[slot]!] as WeaponDefinition;
    mounts[slot] = { id: slots[slot], kind, cooldown, ammo, damage };
  }
  return mounts as unknown as CrewMounts;
}

/** `laser` launches a laser missile at the held designator's dot, and `seeker` a Seeker at its locked target. */
export const crewActions = ['cycle', 'launch', 'hold', 'laser', 'seeker'] as const;
export type CrewAction = typeof crewActions[number];

export interface CrewReadout {
  designation: string | null;
  weapon: CrewWeapon;
  ammo: Record<CrewWeapon, number>;
  readyAt: Record<CrewWeapon, number>;
}

/**
 * Pilot bombs keep the aircraft's velocity at release and fall under gravity (ADR 62), so in a dive the impact
 * point sits just below the flight path. Gravity is an arcade 4 m/s²: with real gravity a 30° dive put the ring
 * behind the Bulwark's glare shield, which leaves only about 3° clear below the line of sight. Now a 30–40° dive
 * from 60–100 m puts it 1.5–3.5° below the flight path. One step per simulation tick (`SIM_HZ`).
 */
export const bombFlight = { gravity: 4, step: 1 / 30, maxTicks: 600 } as const;

/**
 * First contact on a released bomb's fall. Used for both the sight and the authoritative drop.
 * Pass `out` from per-snapshot code to avoid allocating the landing point.
 */
export function bombLanding(from: Vec3, velocity: Vec3, terrain: Terrain, out: Vec3 = [0, 0, 0]) {
  const { gravity, step, maxTicks } = bombFlight;
  let px = from[0], py = from[1], pz = from[2];
  for (let tick = 1; tick <= maxTicks; tick++) {
    const t = tick * step;
    out[0] = from[0] + velocity[0] * t;
    out[1] = from[1] + velocity[1] * t - 0.5 * gravity * t * t;
    out[2] = from[2] + velocity[2] * t;
    bombSegmentStart[0] = px; bombSegmentStart[1] = py; bombSegmentStart[2] = pz;
    if (terrain.segmentBlocked(bombSegmentStart, out, out)) return { to: out, ticks: tick };
    px = out[0]; py = out[1]; pz = out[2];
  }
  out[1] = terrain.heightAt(out[0], out[2]);
  return { to: out, ticks: maxTicks };
}
const bombSegmentStart: Vec3 = [0, 0, 0];

/** Height of a pilot bomb `seconds` after release, rebuilt from the drop's ends and flight time. */
export function bombHeight(from: Vec3, to: Vec3, flightSeconds: number, seconds: number) {
  const { gravity } = bombFlight;
  const climb = flightSeconds > 0 ? (to[1] - from[1] + 0.5 * gravity * flightSeconds * flightSeconds) / flightSeconds : 0;
  return from[1] + climb * seconds - 0.5 * gravity * seconds * seconds;
}
