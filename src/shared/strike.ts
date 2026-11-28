import type { CrewReadout, GuidedWeapon } from './weapons.ts';
import type { DefenseSnapshot } from './missions/defense.ts';
import type { ConvoySnapshot } from './missions/escort.ts';
import type { Vec3 } from './flight-math.ts';

/** Offset above an airborne target for its sight cue. */
export const airMarkerHeight = 8;
// Mission and combat state shared by the server and client. Mission definitions are in missions/catalog.ts.

export const activities = ['flight', 'strike', 'range', 'crew', 'escort', 'defense', 'endless', 'rotor-strike', 'outer-strike', 'arc-practice'] as const;
export type Activity = typeof activities[number];
export type StrikeActivity = Exclude<Activity, 'flight'>;

export type { CrewReadout };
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
  kind: 'gun' | 'arc' | 'burst' | 'drop' | 'impact' | 'hit' | 'destroyed' | 'incoming' | 'hull';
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
