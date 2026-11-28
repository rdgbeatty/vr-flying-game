import { crewMounts, pilotMounts, type CrewMounts, type PilotMounts } from './weapons.ts';
import { KNOTS_PER_MPS, radians, type Vec3 } from './flight-math.ts';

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

export interface AimMount {
  position: Vec3;
  yawLimit: number;
  pitchLimit: number;
  heading?: number;
  muzzle?: number;
  muzzleOffset?: number;
}

/** The gunner's cockpit interior. Each maps to a model in `client/cockpit.ts`. */
export type GunnerStation = 'ball-turret' | 'port-window' | 'helicopter-glazing' | 'powered-nose';

interface Airframe {
  name: string;
  /** Exterior model asset ids. A second aircraft of the same type uses the next livery. */
  liveries: readonly string[];
  stations: readonly Station[];
  /** Below this altitude in metres the aircraft resets. */
  floor: number;
  bankLimit: number;
  weaponMounts?: PilotMounts;
  crewMounts?: CrewMounts;
  aimMount?: AimMount;
  gunner?: {
    station: GunnerStation;
    /** Exterior turret model asset id. */
    turret: 'crewTurret' | 'poweredNose';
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
    inertia: Vec3;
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
const fixedGuns = pilotMounts(['fixed-gun', [0, 0.12, -2.9]], ['arcade-bomb', [0, -0.24, -0.8]]);
const noseGunner = crewMounts({ turret: 'nose-turret', pulse: 'pulse', glide: 'glide-bomb' });
const sideGunner = crewMounts({ turret: 'side-turret', burst: 'burst-cannon' });

const trainer: FixedWingDefinition = {
  name: 'Trainer', model: 'fixed-wing', liveries: ['bluePlane', 'orangePlane'], stations: [pilot],
  weaponMounts: fixedGuns, floor: 0, bankLimit: radians(30),
  aerodynamics: {
    mass: 850, wingArea: 17.5, chord: 1.55, span: 10,
    inertia: [1250, 1900, 1350], maxThrust: 2300, cruiseSpeed: 85 / KNOTS_PER_MPS,
    zeroAngleLift: 0.16, liftSlope: 4.9, criticalAngle: radians(15.2),
    parasiteDrag: 0.038, inducedDrag: 0.08, gearHeight: 0.69,
  },
};

export const aircraftDefinitions = {
  trainer,
  tandem: {
    ...trainer, name: 'Tandem trainer', liveries: ['tandemPlane'], stations: [
      { ...pilot, eye: [0, 1.12, -0.73] },
      { ...observer, eye: [0, 0.80, -2.84] },
    ], crewMounts: noseGunner,
    gunner: { station: 'powered-nose', turret: 'poweredNose', faces: 'forward' },
    aimMount: { position: [0, 0.44, -3.20], yawLimit: 1.05, pitchLimit: 0.6, muzzle: 1.18, muzzleOffset: 0.51 },
  },
  fortress: {
    ...trainer, name: 'Portside Gunship', liveries: ['fortress'], weaponMounts: undefined, crewMounts: sideGunner,
    stations: [{ ...pilot, eye: [0, 1.28, -2.65] },
      { ...observer, eye: [-0.92, 1.18, 0.45], heading: Math.PI / 2, desktopView: { yaw: 1.15, pitch: 0.75 } }],
    gunner: { station: 'port-window', turret: 'crewTurret', faces: 'port', scope: true },
    aimMount: { position: [-1.38, 0.35, 0.45], heading: Math.PI / 2, yawLimit: 1.10, pitchLimit: 0.6 },
    bankLimit: radians(25),
    aerodynamics: {
      ...trainer.aerodynamics, mass: 2500, wingArea: 49, chord: 2.45, span: 20,
      inertia: [3600, 8200, 6600], maxThrust: 6100, cruiseSpeed: 69 / KNOTS_PER_MPS,
      zeroAngleLift: 0.27, liftSlope: 5.1, criticalAngle: radians(17.8), gearHeight: 1.0,
    },
  },
  bomber: {
    ...trainer, name: 'Lantern Bomber', liveries: ['bomber'], weaponMounts: fixedGuns, crewMounts: sideGunner,
    stations: [{ ...pilot, eye: [0, 1.32, -3.15] },
      { ...observer, eye: [0, 0.78, 3.8], heading: Math.PI, desktopView: { yaw: 1.15, pitch: 0.70 } }],
    gunner: { station: 'ball-turret', turret: 'crewTurret', faces: 'rear' },
    aimMount: { position: [0, 0.37, 6.35], heading: Math.PI, yawLimit: 1.05, pitchLimit: 0.62 },
    bankLimit: radians(24),
    aerodynamics: {
      ...trainer.aerodynamics, mass: 3650, wingArea: 60, chord: 2.9, span: 24,
      inertia: [5700, 11900, 9100], maxThrust: 8800, cruiseSpeed: 80 / KNOTS_PER_MPS,
      zeroAngleLift: 0.23, criticalAngle: radians(18), gearHeight: 1.15,
    },
  },
  helicopter: {
    name: 'Kestrel helicopter', model: 'rotary-wing', liveries: ['helicopter'],
    weaponMounts: fixedGuns, crewMounts: noseGunner,
    stations: [{ ...pilot, eye: [-0.43, 1, -0.9] }, { ...observer, eye: [0.43, 1, -0.55] }],
    gunner: { station: 'helicopter-glazing', turret: 'crewTurret', faces: 'forward' },
    aimMount: { position: [0, 0.18, -2.47], yawLimit: 1.05, pitchLimit: 0.6 },
    floor: 5, defaultThrottle: 0.5,
    bankLimit: radians(17), pitchLimit: radians(15),
    turnRate: 0.90, response: 3.5, speed: { max: 24, vertical: 13 },
  },
  swift: {
    ...trainer, name: 'Swift', liveries: ['swiftPlane'], bankLimit: radians(36),
    weaponMounts: pilotMounts(['arc-repeater', [0, 0.12, -3.6]], ['arcade-bomb', [0, -0.24, -0.8]]),
    aerodynamics: {
      ...trainer.aerodynamics, mass: 1050, wingArea: 14, chord: 1.65, span: 8.5,
      inertia: [1320, 2050, 1500], maxThrust: 4700, cruiseSpeed: 130 / KNOTS_PER_MPS,
      parasiteDrag: 0.032,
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
    bombs: Boolean(definition.weaponMounts?.bomb),
    gunner: Boolean(definition.crewMounts && definition.aimMount),
  };
}
