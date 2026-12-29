import { crewMounts, pilotMounts, type CrewMounts, type PilotMounts } from './weapons.ts';
import { clamp, KNOTS_PER_MPS, orientationFromEuler, radians, rotateVector, type Orientation, type Vec3 } from './flight-math.ts';

// Aircraft: airframe, flight model, seats and weapon mounts. Missions and maps live elsewhere,
// so any aircraft can fly any mission whose requirements it meets.

export type { Vec3 } from './flight-math.ts';
export type SeatRole = 'pilot' | 'observer';

export interface Station {
  role: SeatRole;
  label: string;
  eye: Vec3;
  heading: number;
  desktopView: { yaw: number; pitch: number };
  input: 'flight' | 'aim';
}

/** Bearings, relative to the aircraft nose and positive to the left, where the airframe stops the guns firing. */
export interface FireBlock {
  from: number;
  to: number;
  /** Firing is interrupted above this elevation in radians. */
  above: number;
}

/**
 * A gunner's turret. Aim commands are normalized: yaw `n` is `n * yawLimit` radians right of `heading`,
 * and pitch `n` is `pitchCenter + n * pitchLimit` radians, so travel can be asymmetric.
 */
export interface AimMount {
  position: Vec3;
  yawLimit: number;
  pitchLimit: number;
  pitchCenter?: number;
  heading?: number;
  /** The turret turns all the way round, so yaw wraps from 1 to -1. */
  continuous?: boolean;
  blocked?: readonly FireBlock[];
  muzzle?: number;
  muzzleOffset?: number;
}

export const aimYaw = (mount: AimMount, command: number) => command * mount.yawLimit;
export const aimPitch = (mount: AimMount, command: number) => (mount.pitchCenter ?? 0) + command * mount.pitchLimit;
/** The normalized yaw command for a yaw angle in radians. */
export function yawCommand(mount: AimMount, yaw: number) {
  if (mount.continuous) yaw = wrapAngle(yaw);
  return clamp(yaw / mount.yawLimit);
}
export const pitchCommand = (mount: AimMount, pitch: number) => clamp((pitch - (mount.pitchCenter ?? 0)) / mount.pitchLimit);
export const wrapAngle = (angle: number) => angle - Math.PI * 2 * Math.round(angle / (Math.PI * 2));

/**
 * Where a shot leaves the barrels, in aircraft-local metres: `muzzle` along the aim from the pivot, and
 * `muzzleOffset` to the left (`side` -1) or right (1) of it. The turret models put their barrel tips here.
 */
export function muzzlePoint(mount: AimMount, yaw: number, pitch: number, side: number,
  out?: Vec3, rotation?: Orientation): Vec3 {
  const tip = rotateVector(orientationFromEuler(pitch, (mount.heading ?? 0) - yaw, 0, rotation),
    (mount.muzzleOffset ?? 0.085) * side, 0, -(mount.muzzle ?? 0.67), out);
  for (let axis = 0; axis < 3; axis++) tip[axis] += mount.position[axis];
  return tip;
}

/** Whether the airframe is in the line of fire at this aim, in radians. */
export function fireBlocked(mount: AimMount, yaw: number, pitch: number) {
  const blocked = mount.blocked;
  if (!blocked) return false;
  const bearing = wrapAngle((mount.heading ?? 0) - yaw);
  for (let i = 0; i < blocked.length; i++) {
    const block = blocked[i];
    if (pitch > block.above && bearing >= block.from && bearing <= block.to) return true;
  }
  return false;
}

/** The gunner's cockpit interior. Each maps to a model in `client/cockpit.ts`. */
export type GunnerStation = 'ball-turret' | 'port-window' | 'helicopter-glazing' | 'powered-nose';
/** Stations where the gunner rides a powered turret and slews it with a two-handed yoke. */
export const poweredStation = (station: GunnerStation | undefined) => station === 'ball-turret' || station === 'powered-nose';

interface Airframe {
  name: string;
  /** Maximum aircraft health in theater missions. */
  health: number;
  /** Exterior model asset ids. A second aircraft of the same type uses the next livery. */
  liveries: readonly string[];
  stations: readonly Station[];
  bankLimit: number;
  weaponMounts?: PilotMounts;
  crewMounts?: CrewMounts;
  /**
   * The gunner's Seeker is an eye built into the station, which turns by itself: a lock holds until the gunner drops it
   * ([ADR 85](../../docs/adr/85-gunner-stations.md)). A handheld one loses its target when it is pointed away.
   */
  seekerEye?: true;
  /** Laser missile launcher in aircraft-local metres, with bearing left of the nose in radians. */
  laserLaunch?: { position: Vec3; heading?: number };
  aimMount?: AimMount;
  gunner?: {
    station: GunnerStation;
    /** Exterior turret model asset id. */
    turret: 'crewTurret' | 'poweredNose' | 'bellyTurret' | 'portGun';
    /** The direction the gunner faces, for pilot hints. */
    faces: 'forward' | 'port' | 'rear';
    /** A zoomable sensor scope at the gunner station. */
    scope?: boolean;
  };
}

export interface FixedWingDefinition extends Airframe {
  model: 'fixed-wing';
  aerodynamics: {
    mass: number;
    wingArea: number;
    chord: number;
    span: number;
    /** Pitch, yaw and roll moments of inertia. */
    inertia: Vec3;
    /** Full-aileron roll rate in radians per second, reached at cruise speed and held above it. */
    maxRollRate: number;
    maxThrust: number;
    cruiseSpeed: number;
    zeroAngleLift: number;
    liftSlope: number;
    criticalAngle: number;
    parasiteDrag: number;
    inducedDrag: number;
    gearHeight: number;
  };
}

export interface RotaryWingDefinition extends Airframe {
  model: 'rotary-wing';
  defaultThrottle: number;
  pitchLimit: number;
  turnRate: number;
  response: number;
  speed: { max: number; vertical: number };
}

export type AircraftDefinition = FixedWingDefinition | RotaryWingDefinition;

const pilot: Station = {
  role: 'pilot', label: 'Pilot', eye: [0, 0.92, -0.75], heading: 0,
  desktopView: { yaw: 1.8, pitch: 0.85 }, input: 'flight',
};
const observer: Station = {
  role: 'observer', label: 'Observer', eye: [0, 0.98, 0.9], heading: 0,
  desktopView: { yaw: 1.8, pitch: 0.85 }, input: 'aim',
};
/** The Lantern Bomber's ball turret pivot, which is also the gunner's eye. */
const bellyBall: Vec3 = [0, -1.62, 2.4];
/**
 * Each pilot gun is one barrel on the centreline at the nose or chin, so it needs no convergence. `gun` is its
 * muzzle; the exterior models draw the barrel tip there and the server fires from it along the nose.
 */
const pilotGuns = (gun: Vec3, weapon: 'fixed-gun' | 'repeater' = 'fixed-gun') =>
  pilotMounts([weapon, gun], ['arcade-bomb', [0, -0.24, -0.8]]);
const trainer: FixedWingDefinition = {
  name: 'Trainer', health: 100, model: 'fixed-wing', liveries: ['bluePlane', 'orangePlane'], stations: [pilot],
  weaponMounts: pilotGuns([0, 0, -3.78]), bankLimit: radians(30),
  aerodynamics: {
    mass: 850, wingArea: 17.5, chord: 1.55, span: 10,
    inertia: [1250, 1900, 1350], maxRollRate: radians(100), maxThrust: 2300, cruiseSpeed: 85 / KNOTS_PER_MPS,
    zeroAngleLift: 0.16, liftSlope: 4.9, criticalAngle: radians(15.2),
    parasiteDrag: 0.038, inducedDrag: 0.08, gearHeight: 1.20,
  },
};

export const aircraftDefinitions = {
  trainer,
  bulwark: {
    ...trainer, name: 'Bulwark', health: 120, liveries: ['bulwarkPlane'], stations: [
      // The pilot sits over the footwell window, looking down past the panel to the gunner's glazed ball (ADR 87).
      { ...pilot, eye: [0, 1.20, -1.55] },
      { ...observer, eye: [0, 0.30, -2.90] },
    ], crewMounts: crewMounts({ turret: 'nose-turret', glide: 'glide-bomb', laser: 'laser-missile', seeker: 'seeker' }),
    seekerEye: true, laserLaunch: { position: [0, -1.05, -1.2] },
    // The nose ball fills the nose, so the pilot's gun sits in the lip of the hull below it.
    weaponMounts: pilotGuns([0, -0.88, -3.86]),
    // The Trainer's wing with a heavier, slower roll. Longer legs keep the propellers and the lip's gun off the runway.
    aerodynamics: { ...trainer.aerodynamics, inertia: [1250, 3500, 2100], maxRollRate: radians(85), gearHeight: 1.32 },
    gunner: { station: 'powered-nose', turret: 'poweredNose', faces: 'forward' },
    // A glazed nose ball, turning about its own centre: ±80° in azimuth, 30° up to 55° down. Everything aft of it is outside its travel.
    aimMount: {
      position: [0, 0.06, -3.32], yawLimit: radians(80), pitchCenter: radians(-12.5), pitchLimit: radians(42.5),
      muzzle: 1.18, muzzleOffset: 0.51,
    },
  },
  fortress: {
    ...trainer, name: 'Portside Gunship', health: 150, liveries: ['fortress'], weaponMounts: undefined,
    crewMounts: crewMounts({ turret: 'side-turret', burst: 'burst-cannon', laser: 'laser-missile' }),
    laserLaunch: { position: [-1.42, -0.67, 2.3], heading: Math.PI / 2 },
    // The pilot sits high behind the nose. The gunner sits well aft of the gull wing, facing a wide port window,
    // with the twin gun on a pintle at the sill just below eye level. The cabin between them is open.
    stations: [{ ...pilot, eye: [0, 1.0, -3.6] },
      { ...observer, eye: [-0.72, 0.55, 2.65], heading: Math.PI / 2, desktopView: { yaw: 1.15, pitch: 0.75 } }],
    gunner: { station: 'port-window', turret: 'portGun', faces: 'port', scope: true },
    // The window gun model is built from these numbers, so its barrel tips are where the server fires from.
    aimMount: {
      position: [-1.38, 0.31, 2.65], heading: Math.PI / 2, yawLimit: 1.10, pitchLimit: 0.6,
      muzzle: 0.9, muzzleOffset: 0.07,
    },
    bankLimit: radians(25),
    aerodynamics: {
      ...trainer.aerodynamics, mass: 2500, wingArea: 49, chord: 2.45, span: 20,
      inertia: [3600, 30700, 25600], maxRollRate: radians(45), maxThrust: 6100, cruiseSpeed: 69 / KNOTS_PER_MPS,
      zeroAngleLift: 0.27, liftSlope: 5.1, criticalAngle: radians(17.8), gearHeight: 1.75,
    },
  },
  bomber: {
    ...trainer, name: 'Lantern Bomber', health: 180, liveries: ['bomber'],
    crewMounts: crewMounts({ turret: 'side-turret', burst: 'burst-cannon' }),
    // The pilot's gun fires from low in the nose.
    weaponMounts: pilotGuns([0, -0.25, -8.05]),
    stations: [{ ...pilot, eye: [0, 1.52, -3.15] },
      { ...observer, eye: [...bellyBall], heading: Math.PI, desktopView: { yaw: 3.1, pitch: 1.5 } }],
    gunner: { station: 'ball-turret', turret: 'bellyTurret', faces: 'rear' },
    // A belly ball aft of the wing. It turns all the way round and from 10° up to straight down.
    // Ahead of the wing's trailing edge the belly, nacelles and propellers interrupt fire near level.
    aimMount: {
      position: [...bellyBall], heading: Math.PI, yawLimit: Math.PI, continuous: true,
      pitchCenter: radians(-40), pitchLimit: radians(50), muzzle: 1.25, muzzleOffset: 0.3,
      blocked: [{ from: radians(-80), to: radians(80), above: radians(-3) }],
    },
    bankLimit: radians(24),
    aerodynamics: {
      ...trainer.aerodynamics, mass: 3650, wingArea: 60, chord: 2.9, span: 24,
      inertia: [5700, 79200, 69700], maxRollRate: radians(40), maxThrust: 8800, cruiseSpeed: 80 / KNOTS_PER_MPS,
      // Tall fixed gear keeps the belly ball (bottom 2.1 m below the origin) about 35 cm off the runway.
      zeroAngleLift: 0.23, criticalAngle: radians(18), gearHeight: 2.45,
    },
  },
  helicopter: {
    name: 'Kestrel helicopter', health: 110, model: 'rotary-wing', liveries: ['helicopter'],
    // The pilot's gun sits under the chin, below the gunner's nose turret.
    // Rockets hang from its stub wings in place of bombs (ADR 64).
    weaponMounts: pilotMounts(['fixed-gun', [0, -0.58, -2.95]], ['rocket', [0, -0.42, -1.45]]),
    crewMounts: crewMounts({ turret: 'nose-turret', laser: 'laser-missile', seeker: 'seeker' }),
    laserLaunch: { position: [0, -0.96, -1.45] },
    stations: [{ ...pilot, eye: [-0.43, 0.8, -1.05] }, { ...observer, eye: [0.43, 0.8, -0.8] }],
    gunner: { station: 'helicopter-glazing', turret: 'crewTurret', faces: 'forward' },
    aimMount: { position: [0, 0.18, -2.47], yawLimit: 1.05, pitchLimit: 0.6 },
    defaultThrottle: 0.5,
    bankLimit: radians(17), pitchLimit: radians(15),
    turnRate: 0.90, response: 3.5, speed: { max: 35, vertical: 13 },
  },
  swift: {
    ...trainer, name: 'Swift', liveries: ['swiftPlane'], bankLimit: radians(36), stations: [{ ...pilot, eye: [0, 0.95, -0.75] }],
    // Under the lower lip of the nose intake.
    weaponMounts: pilotGuns([0, -0.405, -4.13], 'repeater'),
    aerodynamics: {
      ...trainer.aerodynamics, mass: 1050, wingArea: 14, chord: 1.65, span: 8.5,
      inertia: [1320, 2050, 1500], maxRollRate: radians(150), maxThrust: 4700, cruiseSpeed: 130 / KNOTS_PER_MPS,
      parasiteDrag: 0.032, gearHeight: 1.12,
    },
  },
} satisfies Record<string, AircraftDefinition>;

export type Archetype = keyof typeof aircraftDefinitions;
export const archetypes = Object.keys(aircraftDefinitions) as Archetype[];
export const aircraftDefinition = (archetype: Archetype): AircraftDefinition => aircraftDefinitions[archetype];

export interface Spawn {
  id: string;
  archetype: Archetype;
  position: Vec3;
  heading: number;
}

export const seatId = (aircraftId: string, role: SeatRole) => `${aircraftId}/${role}`;

/** Whether the aircraft can carry each kind of mission requirement. */
export function aircraftCapabilities(definition: AircraftDefinition) {
  return {
    pilotGuns: Boolean(definition.weaponMounts),
    bombs: definition.weaponMounts?.bomb.id === 'arcade-bomb',
    gunner: Boolean(definition.crewMounts && definition.aimMount),
  };
}
