import type { Vec3 } from '../flight-math.ts';

export const defenseApproach: Vec3 = [-65, 118, 330];
export const defenseCheckpoint: Vec3 = [-65, 118, 155];
export const defenseObjective: Vec3 = [-65, 0, -110];
export const defenseExit: Vec3 = [-65, 118, -490];

export const defenseIntensities = ['relaxed', 'standard', 'hard'] as const;
export type DefenseIntensity = typeof defenseIntensities[number];
export const defenseTuning = {
  relaxed: { interval: 75, damage: 4 },
  standard: { interval: 50, damage: 8 },
  hard: { interval: 37, damage: 12 },
} satisfies Record<DefenseIntensity, { interval: number; damage: number }>;

export const defenseIntensityHelp: Record<DefenseIntensity, string> = {
  relaxed: 'Drones fire less often and do less damage',
  standard: 'Drones fire at the standard rate and damage',
  hard: 'Drones fire more often and do more damage',
};

export const defenseDrones = [
  { id: 'kite-1', position: defenseApproach, offset: [-34, 12, 118], health: 48, points: 100, spawnTick: 38, wave: 1 },
  { id: 'kite-2', position: defenseApproach, offset: [33, 9, 131], health: 54, points: 100, spawnTick: 78, wave: 1 },
  { id: 'kite-3', position: defenseApproach, offset: [-41, -9, 105], health: 65, points: 150, spawnTick: 255, wave: 2 },
  { id: 'kite-4', position: defenseApproach, offset: [39, 17, 125], health: 72, points: 150, spawnTick: 307, wave: 2 },
] satisfies readonly { id: string; position: Vec3; offset: Vec3; health: number; points: number; spawnTick: number; wave: number }[];

export type DefenseStage = 'survive' | 'checkpoint' | 'payload' | 'delivery' | 'exit' | 'secured' | 'lost';
export interface DefenseSnapshot {
  intensity: DefenseIntensity;
  hull: number;
  stage: DefenseStage;
  wave: number;
}

export function payloadReady(position: Vec3) {
  return Math.hypot(position[0] - defenseObjective[0], position[2] - defenseObjective[2]) <= 105 &&
    position[1] >= 45 && position[1] <= 205;
}
