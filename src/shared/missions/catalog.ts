import type { aaTuning } from './theater/damage.ts';
import type { TheaterData, UnitKind } from './theater/types.ts';
import { practiceTheater } from './theater/practice.ts';
import { closeSupport, veteranCloseSupport } from './theater/close-support.ts';
import { searchTheater, veteranSearch } from './theater/search.ts';
import { northFieldRaid, theaterStrike, veteranNorthFieldRaid, veteranTheaterStrike } from './theater/theater-strike.ts';
import { valleyRun, veteranValleyRun } from './theater/valley-run.ts';
import { aircraftCapabilities, aircraftDefinitions, type Archetype } from '../aircraft.ts';
import type { Vec3 } from '../flight-math.ts';
import type { MapId } from '../maps.ts';
import type { Item } from '../progression.ts';
import { formatTime, type ChallengeRule, type RewardBucket } from '../rewards.ts';
import { weapons, type WeaponId } from '../weapons.ts';
import { defenseApproach, defenseDrones } from './defense.ts';
import { escortApproach, escortRoute, islandEscortTheater } from './escort.ts';
import { coastEscortTheater, veteranCoastEscort } from './theater/coast-escort.ts';
import { interdictionTheater, veteranInterdiction } from './theater/interdiction.ts';
import { interceptTheater, veteranIntercept } from './theater/intercept.ts';
import { supplyRunTheater, veteranSupplyRun } from './theater/supply-run.ts';
import { bombOrRearm, firstBombs, firstFlak, firstStrike, lineUp, timeOnTarget } from './lessons.ts';
import { outerTargets } from './outer-island.ts';
import { crewApproach, rangeApproach, rangeMarkerHeight, rangeTargets } from './range.ts';
import { rotorApproach, rotorMarkerHeight, rotorTargets } from './rotor-strike.ts';

// Missions: where they are flown, what the crew must do, what an aircraft needs to take part, how they open and what
// they pay. Requirements name capabilities rather than aircraft, so new aircraft join every mission they can fly.
// Arcade missions open by completing the missions named in `after`; `practice` missions are for test rooms only.

/** How the server runs the mission. Each kind has an objective in `server/objectives/`. */
export type ObjectiveKind = 'flight' | 'targets' | 'range' | 'defense' | 'scripted';

export interface MissionTarget {
  id: string;
  position: Vec3;
  health: number;
  points: number;
  kind?: UnitKind;
  /** Drawn as this model instead of the kind's. Only the bomber changes the hit volume. */
  model?: 'bomber' | 'parked' | 'heavy-flak' | 'mobile-flak' | 'armored-truck' | 'hardened-bunker' | 'gun-truck';
}

/** Starting rounds for a pilot weapon: a full mount, none, unlimited, or an exact count. */
export type Loadout = 'full' | 'none' | 'unlimited' | number;

export interface MissionDefinition<Id extends string = Activity> {
  label: string;
  /** Only in unscored practice rooms, which tests reach with `?practice`. */
  practice?: true;
  /** Arcade opens this mission once the crew has completed `after`, or all of a list. Without it, it is open from the start. */
  after?: Id | readonly [Id, ...Id[]];
  /** What opened this mission before ADR 90. A crew that had completed all of these keeps it open. */
  formerly?: readonly [Id, ...Id[]];
  /** One of the Islands' training missions, flown in catalog order (ADR 90). They share a row on the place page. */
  lesson?: true;
  /**
   * The weapon this mission teaches. A pilot who can afford it buys it before the launch, and one who can't flies with
   * a borrowed load (ADR 90).
   */
  teaches?: Item;
  /** Arcade reward buckets. Without any, the mission is unscored. */
  rewards: readonly RewardBucket[];
  map: MapId;
  objective: ObjectiveKind;
  targets: readonly MissionTarget[];
  /** Ground targets are marked this high above the ground. Air targets are marked where they fly. */
  markerHeight?: number;
  theater?: TheaterData;
  loadout: { gun: Loadout; bomb: Loadout };
  /** The first aircraft spawns at `position`; each further aircraft is offset by `spacing`. */
  spawn: { position: Vec3; heading: number; spacing: Vec3; rotaryPosition?: Vec3 };
  /** A circuit for Route Assist. */
  route?: readonly Vec3[];
  maxAircraft: number;
  /** What every aircraft on the mission must carry. Only what the mission cannot work without. */
  needs: { weapon?: true; bomb?: true; rotary?: true };
  /** The mission and its shots pause while the lead aircraft has no pilot. */
  needsPilot?: true;
  /** Resetting the lead aircraft restarts the mission, because the objective follows it. */
  followsLead?: true;
  /**
   * Losing an aircraft returns to the last checkpoint instead of using up a life ([ADR 96](../../../docs/adr/96-checkpoints.md)).
   * The mission's script must `remember` where it was.
   */
  checkpoints?: true;
  /** The mission's rule: AA marks a theater mission, with AA fire and aircraft losses; `drones` and `armor` name the rest. */
  intensity?: 'drones' | 'armor' | 'aa';
  /** The mission's AA fire. Standard by default. */
  aa?: keyof typeof aaTuning;
  /** The harder version of this Standard mission, which `after` names. It sits beside it on the place page (ADR 64). */
  veteran?: Id;
  /** Repeats waves for score and never completes. */
  endless?: true;
}

const rangeSpawn: MissionDefinition<string>['spawn'] = { position: rangeApproach, heading: 0, spacing: [36, 0, 0] };
const outerSpawn: MissionDefinition<string>['spawn'] = {
  position: [0, 65, 505], heading: 0, spacing: [40, 0, 0], rotaryPosition: [0, 48, 420],
};

const kills = (credits = 10, max?: number): RewardBucket => ({ kind: 'kills', credits, ...(max ? { max } : {}) });
const clear = (credits: number): RewardBucket => ({ kind: 'clear', credits });
const objective = (amounts: Record<string, number>): RewardBucket => ({ kind: 'objective', amounts });
/** Interim theater rewards (task 9.10 reviews them): a full Theater strike pays about three times the Outer Island strike. */
/** Search pays for real vehicles only; decoys are hidden too but pay nothing. */
const realVehicles = (data: TheaterData, credits: number): RewardBucket => ({ kind: 'kills',
  perTarget: Object.fromEntries(data.units.filter(unit => unit.group.endsWith('-real')).map(unit => [unit.id, credits])) });
const theater = (data: TheaterData) => ({ map: 'hollow-coast' as const, objective: 'scripted' as const, theater: data,
  targets: data.units, markerHeight: 5, loadout: { gun: 'full' as const, bomb: 'full' as const }, maxAircraft: 2,
  needs: { weapon: true as const }, intensity: 'aa' as const, checkpoints: true as const });
const challenge = (id: string, label: string, rule: ChallengeRule): RewardBucket => ({ kind: 'challenge', id, label, rule, credits: 20 });
/** Finish within each time. Playtest values. */
const under = (...seconds: number[]) => seconds.map((limit) =>
  challenge(`time-${limit}`, `Under ${formatTime(limit)}`, { kind: 'time', seconds: limit }));
/** The Islands have no lives, so a crash or a reset only costs time there. */
const noCrash = challenge('no-crash', 'No crash or reset', { kind: 'losses' });
const noLosses = challenge('no-losses', 'No aircraft lost', { kind: 'losses' });
const destroyAll = (id: string, label: string, ...groups: string[]) =>
  challenge(id, label, { kind: 'targets', ...(groups.length ? { groups } : {}) });
const bonus = (id: string, label: string, ...ids: string[]) => challenge(id, label, { kind: 'objectives', ids });
const keep = (id: string, label: string, share: number) => challenge(id, label, { kind: 'protected', share });

/** A training mission on Starter Island (ADR 90). */
const lesson = (data: TheaterData, position: Vec3) => ({ map: 'island' as const, objective: 'scripted' as const, lesson: true as const,
  theater: data, targets: data.units, markerHeight: 5, loadout: { gun: 'full' as const, bomb: 'full' as const },
  spawn: { position, heading: 0, spacing: [36, 0, 0] as Vec3 }, maxAircraft: 2, needs: { weapon: true as const } });

/** The first lessons are about aim, so the gun never runs dry. Rearming comes with the last one. */
const endlessGun = { loadout: { gun: 'unlimited' as const, bomb: 'full' as const } };

// Declaration order is the mission picker's order.
export const missions = {
  flight: {
    label: 'Flight practice', practice: true, rewards: [],
    map: 'island', objective: 'flight', targets: [], loadout: { gun: 'none', bomb: 'none' },
    spawn: { position: [0, 284, 195], heading: 0, spacing: [16, 4, 0], rotaryPosition: [0, 94, 120] },
    maxAircraft: 2, needs: {},
  },
  range: {
    label: 'Free play range', practice: true, rewards: [],
    map: 'island', objective: 'range', targets: rangeTargets, markerHeight: rangeMarkerHeight,
    loadout: { gun: 'unlimited', bomb: 'unlimited' }, spawn: rangeSpawn, maxAircraft: 2, needs: { weapon: true },
  },
  // Hollow Coast before its missions (task 9.8): fly the theater from Gull Field. Unlimited rounds show terrain impacts.
  'coast-flight': {
    label: 'Hollow Coast free flight', practice: true, rewards: [],
    map: 'hollow-coast', objective: 'range', targets: [], loadout: { gun: 'unlimited', bomb: 'unlimited' },
    spawn: { position: [-4200, 160, 4300], heading: 0, spacing: [40, 0, 0], rotaryPosition: [-4110, 60, 3500] },
    maxAircraft: 2, needs: {},
  },
  // The Islands' training, in order (ADR 90). Each one opens the next, and the last opens Hollow Coast.
  'first-strike': {
    label: 'First strike', rewards: [kills(5), clear(30), ...under(90), noCrash],
    // The lead's place in the formation is dead in line with the trucks, five seconds out of gun range.
    ...lesson(firstStrike, [-45, 70, 380]), ...endlessGun,
  },
  'line-up': {
    label: 'Line up and kick', after: 'first-strike', rewards: [kills(5), clear(30), ...under(120), noCrash],
    ...lesson(lineUp, [-63, 70, 330]), ...endlessGun,
  },
  'time-on-target': {
    label: 'Time on target', after: 'line-up', rewards: [kills(5), clear(30), ...under(150), noCrash],
    ...lesson(timeOnTarget, [110, 70, 380]), ...endlessGun,
  },
  'first-bombs': {
    label: 'First bombs', after: 'time-on-target', teaches: 'bombs',
    rewards: [kills(2), clear(40), challenge('no-service', 'No stop to rearm', { kind: 'service' }), noCrash],
    ...lesson(firstBombs, [-63, 110, 450]), needs: { bomb: true },
  },
  'first-flak': {
    label: 'First flak', after: 'first-bombs', rewards: [kills(5, 6), clear(40), destroyAll('gun', 'The flak gun too', 'guns'), noLosses],
    ...lesson(firstFlak, [-63, 110, 450]), intensity: 'aa', aa: 'training',
  },
  'bomb-or-rearm': {
    label: 'Bomb, gun or rearm', after: 'first-flak', teaches: 'bombs', rewards: [kills(1), clear(45), ...under(300), noCrash],
    ...lesson(bombOrRearm, [-63, 110, 450]), needs: { bomb: true },
  },
  // The convoy sets the pace, so no challenge is about time.
  escort: {
    label: 'Convoy escort', after: 'bomb-or-rearm', formerly: ['crew'],
    rewards: [kills(5), clear(115), destroyAll('scouts', 'Every scout'), keep('convoy', 'Convoy above 75%', 0.75), noCrash],
    map: 'island', objective: 'scripted', theater: islandEscortTheater, targets: islandEscortTheater.units, markerHeight: 61,
    loadout: { gun: 'full', bomb: 'full' }, spawn: { position: escortApproach, heading: 0, spacing: [30, 6, 0] },
    route: escortRoute, maxAircraft: 2, needs: { weapon: true }, needsPilot: true,
  },
  'outer-strike': {
    label: 'Outer Island strike', after: 'time-on-target', formerly: ['strike'],
    rewards: [kills(), clear(110), ...under(180, 120), noCrash],
    map: 'outer-island', objective: 'targets', targets: outerTargets, markerHeight: 54,
    loadout: { gun: 'full', bomb: 'full' }, spawn: outerSpawn, maxAircraft: 2, needs: { weapon: true }, intensity: 'armor',
  },
  'rotor-strike': {
    label: 'Low-level strike', after: 'time-on-target', formerly: ['strike'],
    rewards: [kills(), clear(90), ...under(180, 110), noCrash],
    map: 'island', objective: 'targets', targets: rotorTargets, markerHeight: rotorMarkerHeight,
    loadout: { gun: 'full', bomb: 'full' }, spawn: { position: rotorApproach, heading: 0, spacing: [24, 0, 0] },
    maxAircraft: 2, needs: { rotary: true },
  },
  // Task 9.8 theater missions: Hollow Coast, 10 to 20 minutes at Standard.
  // Theater strike and North Field raid split the 9.8 Theater strike so each fits 10–15 minutes (ADR 65).
  'theater-strike': {
    label: 'Theater strike', after: 'bomb-or-rearm', formerly: ['strike', 'crew'],
    rewards: [kills(4), objective({ depot: 60, table: 60, yards: 30 }), clear(60),
      bonus('yards', 'Millbridge yards too', 'yards'), noLosses, ...under(720)],
    ...theater(theaterStrike),
    spawn: { position: [-900, 520, 1900], heading: 0, spacing: [40, 0, 0], rotaryPosition: [-750, 240, 950] },
  },
  'north-field-raid': {
    label: 'North Field raid', after: 'theater-strike',
    rewards: [kills(4), objective({ airfield: 80, needles: 30 }), clear(60), destroyAll('all', 'Every target and gun'), noLosses,
      ...under(720)],
    ...theater(northFieldRaid),
    // South of Kite Pass, the low route into the basin west of the Greyspine Range.
    spawn: { position: [-3500, 450, -600], heading: 0, spacing: [40, 0, 0], rotaryPosition: [-3500, 300, -500] },
  },
  'valley-run': {
    label: 'Valley run', after: 'theater-strike',
    rewards: [kills(5), objective({ unseen: 80, posts: 40, relay: 80, home: 40 }), clear(80),
      bonus('ghost', 'Unseen, with every post', 'unseen', 'posts'), challenge('no-service', 'No stop to rearm', { kind: 'service' }), ...under(660)],
    ...theater(valleyRun),
    // Gull Field: the opening leg follows the coast east to the Slot mouth.
    spawn: { position: [-4200, 160, 4300], heading: 0, spacing: [40, 0, 0], rotaryPosition: [-4110, 60, 3500] },
  },
  'close-support': {
    label: 'Close air support', after: 'theater-strike',
    rewards: [kills(3), objective({ waves: 100, fort: 60, guns: 30 }), clear(80),
      keep('fort', 'Fort never below 80%', 0.8), destroyAll('guns', 'Both AA guns', 'ridge-gun', 'west-gun'), noLosses],
    ...theater(closeSupport),
    spawn: { position: [-600, 320, 3500], heading: 0, spacing: [40, 0, 0], rotaryPosition: [-600, 130, 2950] },
  },
  search: {
    label: 'Search', after: 'theater-strike',
    rewards: [realVehicles(searchTheater, 25), objective({ town: 50, needles: 50, run: 50 }), clear(80),
      destroyAll('aa', 'Every AA gun', 'town-aa', 'needles-aa', 'run-aa'), noLosses, ...under(780)],
    ...theater(searchTheater),
    spawn: { position: [-300, 300, 2800], heading: 0, spacing: [40, 0, 0], rotaryPosition: [-250, 150, 2300] },
  },
  // Task 9.9 theater missions
  'coast-escort': {
    label: 'Hollow Coast convoy escort', after: 'theater-strike',
    rewards: [kills(14), clear(85), objective({ rescued: 55 }), keep('convoy', 'Convoy never below 75%', 0.75), noLosses, ...under(840)],
    map: 'hollow-coast', objective: 'scripted', theater: coastEscortTheater, targets: coastEscortTheater.units, markerHeight: 5,
    loadout: { gun: 'full', bomb: 'full' },
    spawn: { position: [-4175, 180, 3820], rotaryPosition: [-4110, 65, 3310], heading: 0, spacing: [45, 0, 0] },
    maxAircraft: 2, needs: {}, needsPilot: true, intensity: 'aa', checkpoints: true,
  },
  interdiction: {
    label: 'Convoy interdiction', after: 'theater-strike',
    rewards: [kills(15, 15), clear(85), objective({ stopped: 55 }), destroyAll('aa', 'Every AA gun', 'aa'), noLosses, ...under(750)],
    map: 'hollow-coast', objective: 'scripted', theater: interdictionTheater, targets: interdictionTheater.units, markerHeight: 5,
    loadout: { gun: 'full', bomb: 'full' },
    spawn: { position: [1750, 230, 2450], heading: 0, spacing: [45, 0, 0] },
    maxAircraft: 2, needs: {}, needsPilot: true, intensity: 'aa', checkpoints: true,
  },
  intercept: {
    label: 'Intercept', after: 'theater-strike',
    rewards: [kills(11), clear(50), keep('field', 'Gull Field untouched', 1),
      destroyAll('drones', 'Every escort drone', 'wave-1', 'wave-2', 'wave-3', 'wave-4'), ...under(730),
      objective({ 'wave-1': 20, 'wave-2': 20, 'wave-3': 20, 'wave-4': 20 })],
    map: 'hollow-coast', objective: 'scripted', theater: interceptTheater, targets: interceptTheater.units,
    loadout: { gun: 'full', bomb: 'none' },
    spawn: { position: [-4200, 95, 3300], heading: 0, spacing: [45, 0, 0] },
    maxAircraft: 2, needs: {}, needsPilot: true, intensity: 'aa', checkpoints: true,
  },
  // The last lesson as well, so nothing on Hollow Coast opens before it.
  'supply-run': {
    label: 'Supply run', after: ['rotor-strike', 'bomb-or-rearm'], formerly: ['rotor-strike', 'crew'],
    rewards: [kills(20), clear(115), objective({ gorge: 55, millbridge: 55, watch: 55 }), destroyAll('aa', 'Every AA gun'), noLosses,
      ...under(840)],
    map: 'hollow-coast', objective: 'scripted', theater: supplyRunTheater, targets: supplyRunTheater.units, markerHeight: 5,
    loadout: { gun: 'full', bomb: 'full' },
    spawn: { position: [-750, 214, 950], heading: 0, spacing: [40, 0, 0] },
    maxAircraft: 2, needs: { rotary: true }, needsPilot: true, intensity: 'aa', checkpoints: true,
  },
  // Veteran missions (ADR 64): Hollow Coast again, once its Standard mission is complete, with the enemies of
  // `theater/places.ts`. Their pay is set so that 85–90% of all the credits in the game buys everything in the shop.
  'veteran-theater-strike': {
    label: 'Veteran Theater strike', after: 'theater-strike', veteran: 'theater-strike', aa: 'veteran',
    rewards: [kills(2, 10), objective({ depot: 35, table: 40, yards: 15 }), clear(20),
      bonus('yards', 'Millbridge yards too', 'yards'), noLosses, ...under(780)],
    ...theater(veteranTheaterStrike),
    spawn: { position: [-900, 520, 1900], heading: 0, spacing: [40, 0, 0], rotaryPosition: [-750, 240, 950] },
  },
  'veteran-north-field-raid': {
    label: 'Veteran North Field raid', after: 'north-field-raid', veteran: 'north-field-raid', aa: 'veteran',
    rewards: [kills(2, 10), objective({ airfield: 60, needles: 20 }), clear(25),
      destroyAll('all', 'Every target and gun'), noLosses, ...under(780)],
    ...theater(veteranNorthFieldRaid),
    spawn: { position: [-3500, 450, -600], heading: 0, spacing: [40, 0, 0], rotaryPosition: [-3500, 300, -500] },
  },
  'veteran-valley-run': {
    label: 'Veteran Valley run', after: 'valley-run', veteran: 'valley-run', aa: 'veteran',
    rewards: [kills(2, 10), objective({ unseen: 30, posts: 20, relay: 35, home: 10 }), clear(20),
      bonus('ghost', 'Unseen, with every post', 'unseen', 'posts'), challenge('no-service', 'No stop to rearm', { kind: 'service' }), noLosses],
    ...theater(veteranValleyRun),
    spawn: { position: [-4200, 160, 4300], heading: 0, spacing: [40, 0, 0], rotaryPosition: [-4110, 60, 3500] },
  },
  'veteran-close-support': {
    label: 'Veteran Close air support', after: 'close-support', veteran: 'close-support', aa: 'veteran',
    rewards: [kills(2, 10), objective({ waves: 50, fort: 25, guns: 20 }), clear(20),
      keep('fort', 'Fort never below 80%', 0.8), destroyAll('guns', 'Every AA gun', 'ridge-gun', 'road-gun', 'west-gun'), noLosses],
    ...theater(veteranCloseSupport),
    spawn: { position: [-600, 320, 3500], heading: 0, spacing: [40, 0, 0], rotaryPosition: [-600, 130, 2950] },
  },
  'veteran-search': {
    label: 'Veteran Search', after: 'search', veteran: 'search', aa: 'veteran',
    rewards: [realVehicles(veteranSearch, 2), objective({ town: 25, needles: 30, run: 30 }), clear(25),
      destroyAll('aa', 'Every AA gun', 'town-aa', 'needles-aa', 'run-aa'), noLosses, ...under(840)],
    ...theater(veteranSearch),
    spawn: { position: [-300, 300, 2800], heading: 0, spacing: [40, 0, 0], rotaryPosition: [-250, 150, 2300] },
  },
  'veteran-coast-escort': {
    label: 'Veteran Coast escort', after: 'coast-escort', veteran: 'coast-escort', aa: 'veteran',
    rewards: [kills(2, 10), objective({ rescued: 75 }), clear(30),
      keep('convoy', 'Convoy never below 75%', 0.75), destroyAll('guns', 'Every AA gun', 'guns'), noLosses],
    ...theater(veteranCoastEscort), needs: {}, needsPilot: true,
    spawn: { position: [-4175, 180, 3820], rotaryPosition: [-4110, 65, 3310], heading: 0, spacing: [45, 0, 0] },
  },
  'veteran-interdiction': {
    label: 'Veteran Convoy interdiction', after: 'interdiction', veteran: 'interdiction', aa: 'veteran',
    rewards: [kills(2, 10), objective({ stopped: 75 }), clear(30),
      destroyAll('aa', 'Every AA gun', 'aa'), noLosses, ...under(750)],
    ...theater(veteranInterdiction), needs: {}, needsPilot: true,
    spawn: { position: [1750, 230, 2450], heading: 0, spacing: [45, 0, 0] },
  },
  'veteran-intercept': {
    label: 'Veteran Intercept', after: 'intercept', veteran: 'intercept', aa: 'veteran',
    rewards: [kills(2, 10), objective({ 'wave-1': 20, 'wave-2': 20, 'wave-3': 20, 'wave-4': 20 }), clear(25),
      keep('field', 'Gull Field untouched', 1), destroyAll('guns', 'Every AA gun', 'guns'), noLosses],
    ...theater(veteranIntercept), needs: {}, needsPilot: true, loadout: { gun: 'full', bomb: 'none' },
    spawn: { position: [-4200, 95, 3300], heading: 0, spacing: [45, 0, 0] },
  },
  'veteran-supply-run': {
    label: 'Veteran Supply run', after: 'supply-run', veteran: 'supply-run', aa: 'veteran',
    rewards: [kills(2, 10), objective({ ridge: 10, gorge: 25, watch: 25, gull: 10, millbridge: 25 }), clear(25),
      destroyAll('aa', 'Every AA gun'), noLosses, ...under(840)],
    ...theater(veteranSupplyRun), needs: { rotary: true }, needsPilot: true,
    spawn: { position: [-750, 214, 950], heading: 0, spacing: [40, 0, 0] },
  },
  // Archived by ADR 90: out of Arcade, and kept as practice missions for the combat tests.
  strike: {
    label: 'Island strike', practice: true, rewards: [],
    map: 'island', objective: 'targets', targets: rangeTargets, markerHeight: rangeMarkerHeight,
    loadout: { gun: 'full', bomb: 'full' }, spawn: rangeSpawn, maxAircraft: 2, needs: { weapon: true },
  },
  crew: {
    label: 'Crew training', practice: true, rewards: [],
    map: 'island', objective: 'targets', markerHeight: rangeMarkerHeight,
    targets: rangeTargets.map(({ crewHealth, ...target }) => ({ ...target, health: crewHealth ?? target.health })),
    loadout: { gun: 'full', bomb: 'none' }, spawn: { position: crewApproach, heading: 0, spacing: [30, 4, 0] },
    maxAircraft: 2, needs: { weapon: true },
  },
  // Drones hold station behind the lead. A gunner covers them, or a wingman flying behind the lead.
  defense: {
    label: 'Bombing sortie', practice: true, rewards: [],
    map: 'island', objective: 'defense', targets: defenseDrones,
    loadout: { gun: 'full', bomb: 1 }, spawn: { position: defenseApproach, heading: 0, spacing: [0, 0, 40] },
    maxAircraft: 2, needs: { bomb: true }, needsPilot: true, followsLead: true, intensity: 'drones',
  },
  endless: {
    label: 'Endless defense', practice: true, rewards: [],
    map: 'island', objective: 'defense', targets: defenseDrones,
    loadout: { gun: 'full', bomb: 'none' }, spawn: { position: defenseApproach, heading: 0, spacing: [0, 0, 40] },
    maxAircraft: 2, needs: { weapon: true }, needsPilot: true, followsLead: true, intensity: 'drones', endless: true,
  },
  'runtime-practice': {
    label: 'Theater runtime practice', practice: true, rewards: [],
    map: 'island', objective: 'scripted', theater: practiceTheater, targets: practiceTheater.units, markerHeight: 5,
    loadout: { gun: 'unlimited', bomb: 'unlimited' }, spawn: rangeSpawn, maxAircraft: 2, needs: { weapon: true }, intensity: 'aa',
  },
} as const satisfies Record<string, MissionDefinition<string>>;

export type Activity = keyof typeof missions;
export const activities: readonly Activity[] = Object.keys(missions) as Activity[];

export const mission = (id: Activity): MissionDefinition => missions[id];

/** The Standard mission this one is or is a Veteran version of, for rules they share such as the valley run's rim. */
export const standardMission = (id: Activity): Activity => mission(id).veteran ?? id;

/** Every mission that must be completed to open this one. */
export function missionsBefore(id: Activity): readonly Activity[] {
  const { after } = mission(id);
  return after === undefined ? [] : typeof after === 'string' ? [after] : after;
}

/** Why an aircraft cannot fly a mission, or undefined when it can. */
export function missionBlocker(id: Activity, archetype: Archetype): string | undefined {
  const { needs } = mission(id);
  const aircraft = aircraftDefinitions[archetype];
  if (needs.rotary && aircraft.model !== 'rotary-wing') return 'needs a helicopter';
  const can = aircraftCapabilities(aircraft);
  if (needs.bomb && !can.bombs) return 'needs a bomb mount';
  if (needs.weapon && !can.pilotGuns && !can.gunner) return 'needs a weapon';
  return undefined;
}

/** Whether these aircraft can fly the mission together. */
export function missionAccepts(id: Activity, aircraft: readonly Archetype[]) {
  return aircraft.length > 0 && aircraft.length <= mission(id).maxAircraft &&
    aircraft.every((archetype) => !missionBlocker(id, archetype));
}

/**
 * Spawn points in aircraft order. Single-seaters keep their formation slots, so a lead flying alone starts where it
 * would beside a wingman, and a wingman who drops in later appears alongside. A two-seater flies alone and centred.
 */
export function spawnPoints(id: Activity, aircraft: readonly Archetype[]): Vec3[] {
  const { position, spacing, rotaryPosition } = mission(id).spawn;
  const shared = aircraft.length > 0 && aircraftDefinitions[aircraft[0]].stations.length > 1;
  const middle = ((shared ? aircraft.length : Math.max(aircraft.length, mission(id).maxAircraft)) - 1) / 2;
  return aircraft.map((archetype, index) => {
    const base = aircraftDefinitions[archetype].model === 'rotary-wing' && rotaryPosition ? rotaryPosition : position;
    const offset = index - middle;
    return [base[0] + spacing[0] * offset, base[1] + spacing[1] * offset, base[2] + spacing[2] * offset];
  });
}

/** Rounds a pilot mount starts with; null is unlimited. */
export function startingRounds(loadout: Loadout, full: number): number | null {
  return loadout === 'unlimited' ? null : loadout === 'none' ? 0 : loadout === 'full' ? full : loadout;
}

/** Whether every pilot has bombs on this mission, bought or not. */
export const suppliesPayload = ({ objective, teaches }: MissionDefinition) => objective === 'defense' || teaches !== undefined;

/** Whether the mission gives pilots any guns or bombs. */
export const armsPilots = (id: Activity) => {
  const { gun, bomb } = mission(id).loadout;
  return gun !== 'none' || bomb !== 'none';
};
