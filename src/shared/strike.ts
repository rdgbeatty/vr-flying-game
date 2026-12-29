import type { CrewReadout } from './weapons.ts';
import type { DefenseSnapshot } from './missions/defense.ts';
import type { Vec3 } from './flight-math.ts';
import type { Activity } from './missions/catalog.ts';

/** Offset above an airborne target for its sight cue. */
export const airMarkerHeight = 8;
// Mission and combat state shared by the server and client. Mission definitions are in missions/catalog.ts.

export type { Activity };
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
  kind: 'gun' | 'burst' | 'drop' | 'impact' | 'hit' | 'destroyed' | 'incoming' | 'hull' |
    'aa-fire' | 'flak-burst' | 'aircraft-hit' | 'asset-fire';
  position: Vec3;
  end?: Vec3;
  aircraftId: string;
  station?: 'observer';
  shot?: number;
  /**
   * For a gun round, the server tick (possibly fractional) of the aircraft pose it was fired from, which the
   * player saw. Clients time the tracer from it against the aircraft as they draw it.
   */
  fired?: number;
  /** Blast radius in metres, for an explosion sized by its weapon: rockets, Heavy bombs and Explosive rounds. */
  blast?: number;
  /** World-space speed in m/s, including the firing aircraft's motion. */
  speed?: number;
}

export interface GlidePose {
  id: number;
  aircraftId: string;
  position: Vec3;
  /** Positive yaw turns right, positive pitch raises the nose. */
  yaw: number;
  pitch: number;
  turnRate: number;
  /** Metres it can still fly before it is lost. */
  left: number;
}

/** A missile in flight: a laser missile steering for its designator's dot, a Seeker flying to its locked target, or a pilot's rocket. */
export interface MissileFlight {
  id: number;
  kind: 'laser' | 'seeker' | 'rocket';
  aircraftId: string;
  position: Vec3;
  /** Unit direction of flight. */
  heading: Vec3;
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
  /** `unmarked`: set by the client for hidden theater units not yet found, which stay off the map and sights. */
  targets: { id: string; health: number; position?: Vec3; active?: boolean; unmarked?: true }[];
  theater?: import('./missions/theater/types.ts').TheaterSnapshot;
  defense?: DefenseSnapshot;
  aircraftLosses?: number;
  flak?: FlakFlight[];
  drops: { id: number; from: Vec3; to: Vec3; start: number; impact: number; style?: 'enemy' | 'payload' }[];
  glides?: GlidePose[];
  missiles?: MissileFlight[];
  events: StrikeEvent[];
}
