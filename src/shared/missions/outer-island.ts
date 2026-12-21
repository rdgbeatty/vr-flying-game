import type { MissionTarget } from './catalog.ts';

export const outerTargets = [
  { id: 'scout', position: [-20, 0, 235], health: 40, points: 100 },
  { id: 'shield', position: [76, 0, -260], health: 76, points: 150, kind: 'armored' },
  { id: 'vault', position: [-80, 0, -805], health: 120, points: 200, kind: 'bunker' },
] satisfies readonly MissionTarget[];

/** The indicator goes dark and incoming fire reaches the core once half the health is gone. */
export const armorUp = (health: number, maxHealth: number) => health > maxHealth / 2;

/** The share of each hit that gets through an armored target or bunker while its armor is up. */
export const outerArmor = 0.5;
