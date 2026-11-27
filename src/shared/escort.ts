import type { Vec3 } from './flight-math.ts';

export const fortressApproach: Vec3 = [-75, 62, 145];
export const escortDuration = 780;
export const convoyStart: Vec3 = [-235, 0, 105];
export const convoyEnd: Vec3 = [-230, 0, -306];

export const escortRoute: readonly Vec3[] = [
  [-75, 62, -395], [-215, 62, -560], [-530, 62, -395],
  [-560, 62, 180], [-410, 62, 375], [-105, 62, 340],
];

export const escortEnemies: readonly { id: string; position: Vec3; destination: Vec3; health: number; points: number }[] = [
  { id: 'scout-1', position: [-316, 0, 105], destination: [-251, 0, -201], health: 54, points: 100 },
  { id: 'scout-2', position: [-289, 0, -22], destination: [-261, 0, -287], health: 72, points: 150 },
  { id: 'scout-3', position: [-312, 0, -111], destination: [-248, 0, -307], health: 84, points: 200 },
];

export interface ConvoySnapshot {
  position: Vec3;
  progress: number;
  health: number;
  failed: boolean;
}
