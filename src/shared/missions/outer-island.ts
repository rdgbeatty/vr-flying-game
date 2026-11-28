import type { DefenseIntensity } from './defense.ts';
import type { MissionTarget } from './catalog.ts';

export const outerTargets = [
  { id: 'scout', position: [-20, 0, 235], health: 40, points: 100 },
  { id: 'shield', position: [76, 0, -260], health: 76, points: 150, kind: 'armored' },
  { id: 'vault', position: [-80, 0, -805], health: 120, points: 200, kind: 'bunker' },
] satisfies readonly MissionTarget[];

export const arcPracticeTargets = [
  { ...outerTargets[1], id: 'west-shield', position: [-20, 0, 245] },
  { ...outerTargets[1], id: 'east-shield', position: [20, 0, 245] },
] satisfies readonly MissionTarget[];

/** The indicator goes dark and incoming fire reaches the core once half the health is gone. */
export const armorUp = (health: number, maxHealth: number) => health > maxHealth / 2;

export const outerArmor: Record<DefenseIntensity, number> = { relaxed: 0.75, standard: 0.5, hard: 0.33 };

export const outerArmorHelp: Record<DefenseIntensity, string> = {
  relaxed: 'Armor absorbs 25% of gunfire',
  standard: 'Armor absorbs 50% of gunfire',
  hard: 'Armor absorbs 67% of gunfire',
};
