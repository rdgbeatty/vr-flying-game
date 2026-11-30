import type { DefenseIntensity } from '../defense.ts';

export const criticalHealth = 0.30;
export const aaRangeMetres = 700;

export const aaTuning = {
  relaxed: { interval: 68, damage: 14, lossLimit: Infinity },
  standard: { interval: 44, damage: 24, lossLimit: 3 },
  hard: { interval: 30, damage: 34, lossLimit: 2 },
} satisfies Record<DefenseIntensity, { interval: number; damage: number; lossLimit: number }>;

export const aaIntensityHelp: Record<DefenseIntensity, string> = {
  relaxed: 'Light AA fire, no loss limit',
  standard: 'Standard AA fire, three lives',
  hard: 'Heavy AA fire, two lives',
};
