import { crewMounts, fortressMounts, type CrewMounts } from './crew.ts';
import { bomberApproach } from './defense.ts';
import { escortRoute, fortressApproach } from './escort.ts';
import { strikeMounts } from './strike.ts';
import { KNOTS_PER_MPS, radians, type Vec3 } from './flight-math.ts';

export type { Vec3 } from './flight-math.ts';
export type AircraftKind = 'fixed-wing' | 'rotary-wing' | 'fortress' | 'bomber';
export type SeatRole = 'pilot' | 'observer';

export interface Station {
  role: SeatRole;
  label: string;
  eye: Vec3;
  heading: number;
  desktopView: { yaw: number; pitch: number };
  input: 'flight' | 'aim';
}

interface Airframe {
  name: string;
  visual: AircraftKind;
  stations: readonly Station[];
  bounds: { floor: number; ceiling: number; radius: number };
  bankLimit: number;
  weaponMounts?: typeof strikeMounts;
  crewMounts?: CrewMounts;
  route?: readonly Vec3[];
  aimMount?: { position: Vec3; yawLimit: number; pitchLimit: number; heading?: number; muzzle?: number; muzzleOffset?: number };
  gunnerStation?: 'powered-nose';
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
const bounds = { floor: 14, ceiling: 650, radius: 2400 };
const trainer: FixedWingDefinition = {
  name: 'Trainer', model: 'fixed-wing', visual: 'fixed-wing', stations: [pilot],
  weaponMounts: strikeMounts,
  bounds: { ...bounds, floor: 0 }, bankLimit: radians(30),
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
    ...trainer, name: 'Tandem trainer', stations: [
      { ...pilot, eye: [0, 1.12, -0.73] },
      { ...observer, eye: [0, 0.80, -2.84] },
    ], crewMounts, gunnerStation: 'powered-nose',
    aimMount: { position: [0, 0.44, -3.20], yawLimit: 1.05, pitchLimit: 0.6, muzzle: 1.18, muzzleOffset: 0.51 },
  },
  fortress: {
    ...trainer, name: 'Portside Gunship', visual: 'fortress', weaponMounts: undefined, crewMounts: fortressMounts,
    stations: [{ ...pilot, eye: [0, 1.28, -2.65] },
      { ...observer, eye: [-0.92, 1.18, 0.45], heading: Math.PI / 2, desktopView: { yaw: 1.15, pitch: 0.75 } }],
    aimMount: { position: [-1.38, 0.35, 0.45], heading: Math.PI / 2, yawLimit: 1.10, pitchLimit: 0.6 },
    route: escortRoute, bankLimit: radians(25),
    aerodynamics: {
      ...trainer.aerodynamics, mass: 2500, wingArea: 49, chord: 2.45, span: 20,
      inertia: [3600, 8200, 6600], maxThrust: 6100, cruiseSpeed: 69 / KNOTS_PER_MPS,
      zeroAngleLift: 0.27, liftSlope: 5.1, criticalAngle: radians(17.8), gearHeight: 1.0,
    },
  },
  bomber: {
    ...trainer, name: 'Lantern Bomber', visual: 'bomber', weaponMounts: strikeMounts, crewMounts: fortressMounts,
    stations: [{ ...pilot, eye: [0, 1.32, -3.15] },
      { ...observer, eye: [0, 0.78, 3.8], heading: Math.PI, desktopView: { yaw: 1.15, pitch: 0.70 } }],
    aimMount: { position: [0, 0.37, 6.35], heading: Math.PI, yawLimit: 1.05, pitchLimit: 0.62 },
    bankLimit: radians(24),
    aerodynamics: {
      ...trainer.aerodynamics, mass: 3650, wingArea: 60, chord: 2.9, span: 24,
      inertia: [5700, 11900, 9100], maxThrust: 8800, cruiseSpeed: 80 / KNOTS_PER_MPS,
      zeroAngleLift: 0.23, criticalAngle: radians(18), gearHeight: 1.15,
    },
  },
  helicopter: {
    name: 'Kestrel helicopter', model: 'rotary-wing', visual: 'rotary-wing',
    weaponMounts: strikeMounts, crewMounts,
    stations: [{ ...pilot, eye: [-0.43, 1, -0.9] }, { ...observer, eye: [0.43, 1, -0.55] }],
    aimMount: { position: [0, 0.18, -2.47], yawLimit: 1.05, pitchLimit: 0.6 },
    bounds: { ...bounds, floor: 5 }, defaultThrottle: 0.5,
    bankLimit: radians(17), pitchLimit: radians(15),
    turnRate: 0.90, response: 3.5, speed: { max: 24, vertical: 13 },
  },
} satisfies Record<string, AircraftDefinition>;

export type Archetype = keyof typeof aircraftDefinitions;
export interface Spawn {
  id: string;
  archetype: Archetype;
  position: Vec3;
  heading: number;
}

export const layouts = {
  separate: {
    label: 'Separate planes',
    aircraft: [
      { id: 'blue', archetype: 'trainer', position: [-8, 282, 195], heading: 0 },
      { id: 'orange', archetype: 'trainer', position: [8, 286, 195], heading: 0 },
    ],
  },
  shared: {
    label: 'Shared plane',
    aircraft: [{ id: 'tandem', archetype: 'tandem', position: [0, 284, 195], heading: 0 }],
  },
  fortress: {
    label: 'Portside Gunship',
    aircraft: [{ id: 'fortress', archetype: 'fortress', position: fortressApproach, heading: 0 }],
  },
  bomber: {
    label: 'Lantern Bomber',
    aircraft: [{ id: 'lantern', archetype: 'bomber', position: bomberApproach, heading: 0 }],
  },
  rotary: {
    label: 'Helicopter',
    aircraft: [{ id: 'hover', archetype: 'helicopter', position: [0, 94, 120], heading: 0 }],
  },
} satisfies Record<string, { label: string; aircraft: Spawn[] }>;

export type Layout = keyof typeof layouts;
export const seatId = (aircraftId: string, role: SeatRole) => `${aircraftId}/${role}`;
