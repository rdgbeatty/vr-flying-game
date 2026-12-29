import type { Unit } from './types.ts';

export const criticalHealth = 0.30;
export const aaRangeMetres = 700;

/**
 * The guns AA units fire (ADR 64). `interval` and `damage` scale the mission's `aaTuning`. A heavy flak site reaches past
 * a turret and a standard laser missile, so only the gunner's range upgrades or a run masked by terrain beat it. Its shells
 * fly faster to get there, and it fires half as often.
 */
export const flakGuns = {
  light: { range: aaRangeMetres, speed: 165, interval: 1, damage: 1 },
  heavy: { range: 1100, speed: 300, interval: 2, damage: 1.5 },
} as const;
export type FlakGun = keyof typeof flakGuns;

/** The gun an AA unit fires, or undefined for any other unit. */
export function flakGun({ behavior }: Partial<Pick<Unit, 'behavior'>>) {
  return behavior?.kind === 'aa' || behavior?.kind === 'mobile' ? flakGuns[behavior.gun ?? 'light'] : undefined;
}

/**
 * AA fire and the crew's lives, which a mission with checkpoints does not use (ADR 96). Standard missions fly `standard`, and Veteran missions fly `veteran`, the former Hard
 * fire, with the same three lives (ADR 64). `training` is First flak on Starter Island, where no loss ends the mission
 * (ADR 90).
 */
export const aaTuning = {
  training: { interval: 90, damage: 8, lossLimit: Infinity },
  standard: { interval: 44, damage: 24, lossLimit: 3 },
  veteran: { interval: 30, damage: 34, lossLimit: 3 },
} satisfies Record<string, { interval: number; damage: number; lossLimit: number }>;
