import type { Activity } from './strike.ts';

// Credits buy aircraft and weapons. Missions open by completing earlier ones (missions/catalog.ts `after`).

export const unlocks = {
  payload: { name: 'Arcade payload', branch: 'Weapons', cost: 40 },
  bulwark: { name: 'Bulwark', branch: 'Aircraft', cost: 40 },
  swift: { name: 'Swift', branch: 'Aircraft', cost: 80 },
  kestrel: { name: 'Kestrel helicopter', branch: 'Aircraft', cost: 80 },
  gunship: { name: 'Portside Gunship', branch: 'Aircraft', cost: 100 },
  bomber: { name: 'Lantern Bomber', branch: 'Aircraft', cost: 100 },
} as const;

export type Unlock = keyof typeof unlocks;

export interface Profile {
  balance: number;
  owned: Unlock[];
  /** Missions this profile has completed, with its best time in seconds. */
  cleared: Partial<Record<Activity, number>>;
}

/** The missions a profile has completed. */
export const clearedMissions = (profile: Profile | undefined): Activity[] =>
  profile ? Object.keys(profile.cleared) as Activity[] : [];
