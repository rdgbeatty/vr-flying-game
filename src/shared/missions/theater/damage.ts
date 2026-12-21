export const criticalHealth = 0.30;
export const aaRangeMetres = 700;

/**
 * AA fire and the crew's lives. Every mission flies `standard` (ADR 64). `veteran` is the former Hard fire, kept as
 * the starting point for Veteran missions (10.9.8), which keep three lives.
 */
export const aaTuning = {
  standard: { interval: 44, damage: 24, lossLimit: 3 },
  veteran: { interval: 30, damage: 34, lossLimit: 2 },
} satisfies Record<string, { interval: number; damage: number; lossLimit: number }>;
