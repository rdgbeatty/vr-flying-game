import type { Vec3 } from '../flight-math.ts';

export const rotorApproach: Vec3 = [-231, 34, 145];
export const rotorMarkerHeight = 32;

export const rotorTargets: readonly { id: string; position: Vec3; health: number; points: number }[] = [
  { id: 'ridge-1', position: [-254, 0, 35], health: 48, points: 100 },
  { id: 'ridge-2', position: [-203, 0, 24], health: 60, points: 100 },
  { id: 'ridge-3', position: [-275, 0, -48], health: 84, points: 150 },
  { id: 'ridge-4', position: [-191, 0, -73], health: 105, points: 150 },
];
