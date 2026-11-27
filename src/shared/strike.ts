import type { GuidedWeapon } from './crew.ts';
import type { DefenseSnapshot } from './defense.ts';
import type { ConvoySnapshot } from './escort.ts';
import type { Vec3 } from './flight-math.ts';

export const activities = ['flight', 'strike', 'range', 'crew', 'escort', 'defense', 'endless', 'rotor-strike'] as const;
export type Activity = typeof activities[number];
export type StrikeActivity = Exclude<Activity, 'flight'>;
export function supportsActivity(layout: string, activity: Activity) {
  if (layout === 'fortress') return activity === 'escort';
  if (layout === 'bomber') return activity === 'defense' || activity === 'endless';
  if (activity === 'rotor-strike') return layout === 'rotary';
  return activity === 'flight' || (activity === 'crew' ? layout === 'shared' :
    activity !== 'escort' && activity !== 'defense' && activity !== 'endless' && layout === 'separate');
}

export type Weapon = 'gun' | 'bomb';

export const tracerSpeed = 720; // World units per second.

export const strikeMounts = {
  gun: { position: [0, 0.12, -2.9], cooldown: 4, ammo: 80, damage: 12 },
  bomb: { position: [0, -0.24, -0.8], cooldown: 38, ammo: 4, damage: 100 },
} satisfies Record<Weapon, { position: Vec3; cooldown: number; ammo: number; damage: number }>;

// The range occupies a strip of grass west of the runway.
interface TargetDefinition {
  id: string;
  position: Vec3;
  health: number;
  crewHealth?: number;
  points: number;
}

export const strikeTargets: readonly TargetDefinition[] = [
  { id: 'west-1', position: [-81, 0, -245], health: 48, points: 100 },
  { id: 'east-1', position: [-45, 0, -245], health: 48, points: 100 },
  { id: 'west-2', position: [-84, 0, -356], health: 72, crewHealth: 120, points: 150 },
  { id: 'east-2', position: [-42, 0, -356], health: 72, crewHealth: 120, points: 150 },
];

export function targetHealth(activity: StrikeActivity, target: TargetDefinition) {
  return activity === 'crew' ? target.crewHealth ?? target.health : target.health;
}

export const targetMarkerHeight = 47;
export const escortMarkerHeight = 61;

export interface WeaponCommand { gun: boolean; assist: boolean }

export interface WeaponReadout {
  gun: number | null;
  bomb: number | null;
  gunReadyAt: number;
  bombReadyAt: number;
}

export interface StrikeEvent {
  id: number;
  tick: number;
  kind: 'gun' | 'burst' | 'drop' | 'impact' | 'hit' | 'destroyed' | 'incoming' | 'hull';
  position: Vec3;
  end?: Vec3;
  aircraftId: string;
  station?: 'observer';
  shot?: number;
}

export interface StrikeSnapshot {
  activity: StrikeActivity;
  run: number;
  score: number;
  complete: boolean;
  owner: string | null;
  targets: { id: string; health: number; position?: Vec3; active?: boolean }[];
  convoy?: ConvoySnapshot;
  defense?: DefenseSnapshot;
  drops: { id: number; from: Vec3; to: Vec3; start: number; impact: number; style?: GuidedWeapon | 'enemy' | 'payload' }[];
  events: StrikeEvent[];
}

export const bombTravel = 82;
export const bombRadius = 29;

export function bombPoint(from: Vec3, heading: Vec3): Vec3 {
  const length = Math.hypot(heading[0], heading[2]);
  return length < 0.01 ? [from[0], 0, from[2]] :
    [from[0] + heading[0] / length * bombTravel, 0, from[2] + heading[2] / length * bombTravel];
}
