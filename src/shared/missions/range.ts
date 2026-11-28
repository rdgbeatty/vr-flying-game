import type { Vec3 } from '../flight-math.ts';

// The training range: a strip of grass west of the runway with four robot targets.

export interface RangeTarget {
  id: string;
  position: Vec3;
  health: number;
  /** Tougher health for Crew training, where a gunner adds guided weapons. */
  crewHealth?: number;
  points: number;
}

export const rangeTargets: readonly RangeTarget[] = [
  { id: 'west-1', position: [-81, 0, -245], health: 48, points: 100 },
  { id: 'east-1', position: [-45, 0, -245], health: 48, points: 100 },
  { id: 'west-2', position: [-84, 0, -356], health: 72, crewHealth: 120, points: 150 },
  { id: 'east-2', position: [-42, 0, -356], health: 72, crewHealth: 120, points: 150 },
];

/** Raises the markers into the windscreen during the default approach. */
export const rangeMarkerHeight = 47;
/** Lines two aircraft up with the two target columns. */
export const rangeApproach: Vec3 = [-63, 43, 55];
export const crewApproach: Vec3 = [-64, 50, 85];
