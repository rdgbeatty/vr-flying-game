import type { Vec3 } from '../flight-math.ts';

export const defenseApproach: Vec3 = [-65, 118, 330];
export const defenseCheckpoint: Vec3 = [-65, 118, 155];
export const defenseObjective: Vec3 = [-65, 0, -110];
export const defenseExit: Vec3 = [-65, 118, -490];

/** How often a drone fires, in ticks, and the damage a hit does. Every mission flies one difficulty (ADR 64). */
export const defenseTuning = { interval: 50, damage: 8 };

export const defenseDrones = [
  { id: 'kite-1', position: defenseApproach, offset: [-34, 12, 118], health: 48, points: 100, spawnTick: 38, wave: 1 },
  { id: 'kite-2', position: defenseApproach, offset: [33, 9, 131], health: 54, points: 100, spawnTick: 78, wave: 1 },
  { id: 'kite-3', position: defenseApproach, offset: [-41, -9, 105], health: 65, points: 150, spawnTick: 255, wave: 2 },
  { id: 'kite-4', position: defenseApproach, offset: [39, 17, 125], health: 72, points: 150, spawnTick: 307, wave: 2 },
] satisfies readonly { id: string; position: Vec3; offset: Vec3; health: number; points: number; spawnTick: number; wave: number }[];

export type DefenseStage = 'survive' | 'checkpoint' | 'payload' | 'delivery' | 'exit' | 'secured' | 'lost';
export interface DefenseSnapshot {
  hull: number;
  stage: DefenseStage;
  wave: number;
}

export function payloadReady(position: Vec3) {
  return Math.hypot(position[0] - defenseObjective[0], position[2] - defenseObjective[2]) <= 105 &&
    position[1] >= 45 && position[1] <= 205;
}
