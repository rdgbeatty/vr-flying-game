import type { CrewReadout } from './weapons.ts';
import type { DefenseSnapshot } from './missions/defense.ts';
import type { ConvoySnapshot } from './missions/escort.ts';
import type { Vec3 } from './flight-math.ts';

/** Offset above an airborne target for its sight cue. */
export const airMarkerHeight = 8;
// Mission and combat state shared by the server and client. Mission definitions are in missions/catalog.ts.

export const activities = ['flight', 'range', 'coast-flight', 'starter', 'strike', 'rotor-strike', 'outer-strike', 'crew', 'escort', 'defense', 'endless', 'arc-practice', 'runtime-practice'] as const;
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
  kind: 'gun' | 'arc' | 'burst' | 'drop' | 'impact' | 'hit' | 'destroyed' | 'incoming' | 'hull' |
    'aa-fire' | 'flak-burst' | 'aircraft-hit';
  position: Vec3;
  end?: Vec3;
  aircraftId: string;
  station?: 'observer';
  shot?: number;
}

export interface GlidePose {
  id: number;
  aircraftId: string;
  position: Vec3;
  /** Positive yaw turns right, positive pitch raises the nose. */
  yaw: number;
  pitch: number;
  turnRate: number;
}

export interface FlakFlight {
  from: Vec3;
  to: Vec3;
  start: number;
  impact: number;
}

export interface StrikeSnapshot {
  activity: StrikeActivity;
  run: number;
  score: number;
  complete: boolean;
  owner: string | null;
  targets: { id: string; health: number; position?: Vec3; active?: boolean }[];
  theater?: import('./missions/theater/types.ts').TheaterSnapshot;
  convoy?: ConvoySnapshot;
  defense?: DefenseSnapshot;
  aircraftLosses?: number;
  flak?: FlakFlight[];
  drops: { id: number; from: Vec3; to: Vec3; start: number; impact: number; style?: 'pulse' | 'enemy' | 'payload' }[];
  glides?: GlidePose[];
  events: StrikeEvent[];
}
