import type { Activity } from './strike.ts';
import type { Archetype } from './aircraft.ts';
import type { Upgrade } from './upgrades.ts';
import type { CrewWeapon } from './weapons.ts';

// The shop (ADR 64). Credits buy aircraft, pilot weapons and gunner tools, and the seat owns what it uses: a pilot's
// purchases apply when that player flies (an upgrade, when they fly the aircraft it was bought for), and a gunner's when that player holds the tool. A crew still flies any
// aircraft either player owns (ADR 21). Missions open by completing earlier ones (missions/catalog.ts `after`).
// `tests/economy.test.ts` checks the prices against what the missions pay.

export type ItemKind = 'aircraft' | 'weapon' | 'tool' | 'upgrade';
/** Who an item serves. Either player can supply the crew's aircraft. */
export type ItemSeat = 'crew' | 'pilot' | 'gunner';

interface ItemDefinition {
  name: string;
  kind: ItemKind;
  seat: ItemSeat;
  cost: number;
  /** What it does, in one short line for its tile. */
  line: string;
  /** A pilot upgrade serves one aircraft: which, and what it fits there (upgrades.ts). */
  aircraft?: Archetype;
  fits?: Upgrade;
}

/** One pilot upgrade for one aircraft. */
const upgrade = <A extends Archetype, U extends Upgrade>(aircraft: A, fits: U, name: string, cost: number, line: string) =>
  ({ name, kind: 'upgrade', seat: 'pilot', cost, line, aircraft, fits }) as const;

// Declaration order is the Hangar's order, and the order a mission falls back through the aircraft a player owns.
export const items = {
  bulwark: { name: 'Bulwark', kind: 'aircraft', seat: 'crew', cost: 250, line: 'All-round two-seater with a powered nose turret' },
  swift: { name: 'Swift', kind: 'aircraft', seat: 'crew', cost: 400, line: 'Fast solo striker with a rapid-fire gun' },
  kestrel: { name: 'Kestrel helicopter', kind: 'aircraft', seat: 'crew', cost: 500, line: 'Low, slow two-seat helicopter that can carry rockets' },
  gunship: { name: 'Portside Gunship', kind: 'aircraft', seat: 'crew', cost: 600, line: 'Orbits a target while its gunner fires out of the left side' },
  bomber: { name: 'Lantern Bomber', kind: 'aircraft', seat: 'crew', cost: 650, line: 'The toughest: a heavy two-seat bomber with a ball turret' },
  bombs: { name: 'Bombs', kind: 'weapon', seat: 'pilot', cost: 100, line: 'Bombs for every aircraft you pilot except Kestrel, Portside' },
  rockets: { name: 'Rockets', kind: 'weapon', seat: 'pilot', cost: 150, line: 'Rocket pairs along the nose, in place of bombs · Kestrel' },
  'trainer-armor': upgrade('trainer', 'armor', 'Armor plate', 100, '25% more health'),
  'bulwark-armor': upgrade('bulwark', 'armor', 'Armor plate', 100, '25% more health'),
  'swift-drum': upgrade('swift', 'drum', 'Ammo drum', 150, '50% more gun rounds'),
  'swift-explosive': upgrade('swift', 'explosive', 'Explosive rounds', 250, 'Each round bursts and hurts everything within 4 m'),
  'swift-armor': upgrade('swift', 'armor', 'Armor plate', 150, '25% more health'),
  'kestrel-drum': upgrade('helicopter', 'drum', 'Ammo drum', 150, '50% more gun rounds'),
  'kestrel-armor': upgrade('helicopter', 'armor', 'Armor plate', 150, '25% more health'),
  'gunship-engines': upgrade('fortress', 'engines', 'Engines', 200, '20% more thrust'),
  'gunship-armor': upgrade('fortress', 'armor', 'Armor plate', 150, '25% more health'),
  'bomber-rack': upgrade('bomber', 'rack', 'Bomb rack', 150, 'Six bombs instead of four'),
  'bomber-heavy': upgrade('bomber', 'heavy', 'Heavy bombs', 200, 'Blast reaches 40 m instead of 29 m'),
  'bomber-armor': upgrade('bomber', 'armor', 'Armor plate', 200, '25% more health'),
  designator: { name: 'Laser designator', kind: 'tool', seat: 'gunner', cost: 150, line: 'Laser missiles fly to your dot · Bulwark, Kestrel, Portside' },
  seeker: { name: 'Seeker', kind: 'tool', seat: 'gunner', cost: 200, line: 'Missiles that chase a locked target · Bulwark, Kestrel' },
  glide: { name: 'Glide stick', kind: 'tool', seat: 'gunner', cost: 250, line: 'Glide bombs you steer to the target · Bulwark' },
  pipper: { name: 'Lead pipper', kind: 'upgrade', seat: 'gunner', cost: 100, line: 'A pip shows where to aim at a moving target · every turret' },
  stabiliser: { name: 'Turret stabiliser', kind: 'upgrade', seat: 'gunner', cost: 200, line: 'Guns stay on their point while the pilot turns · every turret' },
  'laser-range': { name: 'Laser range', kind: 'upgrade', seat: 'gunner', cost: 150, line: 'Laser missiles reach 1,200 m, past the AA · needs the designator' },
  'glide-range': { name: 'Long-range glide bomb', kind: 'upgrade', seat: 'gunner', cost: 200, line: 'Glide bombs fly 1,800 m instead of 1,200 m · needs the Glide stick' },
} as const satisfies Record<string, ItemDefinition>;

export type Item = keyof typeof items;

/** The gunner weapons that come from the gunner's own profile. The others are built into the station. */
export const toolItems: Readonly<Partial<Record<CrewWeapon, Item>>> = { laser: 'designator', seeker: 'seeker', glide: 'glide' };

export interface Profile {
  balance: number;
  owned: Item[];
  /** Missions this profile has completed, with its best time in seconds. */
  cleared: Partial<Record<Activity, number>>;
  /** Challenges this profile has completed, e.g. `starter/no-crash`. Left out when there are none. */
  challenges?: readonly string[];
}

/** The missions a profile has completed. */
export const clearedMissions = (profile: Profile | undefined): Activity[] =>
  profile ? Object.keys(profile.cleared) as Activity[] : [];
