export const unlocks = {
  payload: { name: 'Arcade payload', branch: 'Weapons', cost: 40 },
  tandem: { name: 'Tandem trainer', branch: 'Aircraft', cost: 40 },
  'second-shift': { name: 'Second Shift', branch: 'Missions', cost: 40 },
  swift: { name: 'Swift and Outer Island', branch: 'Aircraft', cost: 80 },
  kestrel: { name: 'Kestrel helicopter', branch: 'Aircraft', cost: 80 },
  gunship: { name: 'Portside Gunship', branch: 'Aircraft', cost: 100 },
  bomber: { name: 'Lantern Bomber', branch: 'Aircraft', cost: 100 },
} as const;

export type Unlock = keyof typeof unlocks;
export const sorties = ['starter', 'second-shift', 'tandem', 'kestrel', 'convoy', 'bomber', 'endless', 'outer-strike', 'arc-practice'] as const;
export type Sortie = typeof sorties[number];

export interface Profile {
  balance: number;
  owned: Unlock[];
}

export interface SortieEarnings {
  targets: number;
  objectives: number;
  completion: number;
}

export const emptyEarnings = (): SortieEarnings => ({ targets: 0, objectives: 0, completion: 0 });
