import type { TheaterData, UnitKind } from './theater/types.ts';
import { practiceTheater } from './theater/practice.ts';
import { closeSupport } from './theater/close-support.ts';
import { searchTheater } from './theater/search.ts';
import { northFieldRaid, theaterStrike } from './theater/theater-strike.ts';
import { valleyRun } from './theater/valley-run.ts';
import { aircraftCapabilities, aircraftDefinitions, type Archetype } from '../aircraft.ts';
import type { Vec3 } from '../flight-math.ts';
import type { MapId } from '../maps.ts';
import type { RewardBucket } from '../rewards.ts';
import { weapons, type WeaponId } from '../weapons.ts';
import { defenseApproach, defenseDrones } from './defense.ts';
import { escortApproach, escortRoute, islandEscortTheater } from './escort.ts';
import { coastEscortTheater } from './theater/coast-escort.ts';
import { interdictionTheater } from './theater/interdiction.ts';
import { interceptTheater } from './theater/intercept.ts';
import { supplyRunTheater } from './theater/supply-run.ts';
import { outerTargets } from './outer-island.ts';
import { crewApproach, rangeApproach, rangeMarkerHeight, rangeTargets } from './range.ts';
import { rotorApproach, rotorMarkerHeight, rotorTargets } from './rotor-strike.ts';

// Missions: where they are flown, what the crew must do, what an aircraft needs to take part, how they open and what
// they pay. Requirements name capabilities rather than aircraft, so new aircraft join every mission they can fly.
// Arcade missions open by completing the mission named in `after`; `practice` missions are for test rooms only.

/** How the server runs the mission. Each kind has an objective in `server/objectives/`. */
export type ObjectiveKind = 'flight' | 'targets' | 'range' | 'defense' | 'scripted';

export interface MissionTarget {
  id: string;
  position: Vec3;
  health: number;
  points: number;
  kind?: UnitKind;
  /** Drawn as this model instead of the kind's. Only the bomber changes the hit volume. */
  model?: 'bomber' | 'parked';
}

/** Starting rounds for a pilot weapon: a full mount, none, unlimited, or an exact count. */
export type Loadout = 'full' | 'none' | 'unlimited' | number;

export interface MissionDefinition<Id extends string = Activity> {
  label: string;
  /** Only in unscored practice rooms, which tests reach with `?practice`. */
  practice?: true;
  /** Arcade opens this mission once the crew has completed `after`. Without it the mission is open from the start. */
  after?: Id;
  /** Aircraft that suit the mission, best first. The first is suggested and preselected; any compatible one can fly. */
  suited: readonly [Archetype, ...Archetype[]];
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
  /** The mission's rule: AA marks a theater mission, with lives and AA fire; `drones` and `armor` name the rest. */
  intensity?: 'drones' | 'armor' | 'aa';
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
const searchKills: RewardBucket = { kind: 'kills',
  perTarget: Object.fromEntries(searchTheater.units.filter(unit => unit.group.endsWith('-real')).map(unit => [unit.id, 25])) };
const theater = (data: TheaterData) => ({ map: 'hollow-coast' as const, objective: 'scripted' as const, theater: data,
  targets: data.units, markerHeight: 5, loadout: { gun: 'full' as const, bomb: 'full' as const }, maxAircraft: 2,
  needs: { weapon: true as const }, intensity: 'aa' as const });
/** Completion times that pay a bonus. Playtest values. */
const time = (...seconds: number[]): RewardBucket => ({ kind: 'time', thresholds: seconds.map((limit) => ({ seconds: limit, credits: 20 })) });

// Declaration order is the mission picker's order.
export const missions = {
  flight: {
    label: 'Flight practice', practice: true, suited: ['trainer'], rewards: [],
    map: 'island', objective: 'flight', targets: [], loadout: { gun: 'none', bomb: 'none' },
    spawn: { position: [0, 284, 195], heading: 0, spacing: [16, 4, 0], rotaryPosition: [0, 94, 120] },
    maxAircraft: 2, needs: {},
  },
  range: {
    label: 'Free play range', practice: true, suited: ['trainer'], rewards: [],
    map: 'island', objective: 'range', targets: rangeTargets, markerHeight: rangeMarkerHeight,
    loadout: { gun: 'unlimited', bomb: 'unlimited' }, spawn: rangeSpawn, maxAircraft: 2, needs: { weapon: true },
  },
  // Hollow Coast before its missions (task 9.8): fly the theater from Gull Field. Unlimited rounds show terrain impacts.
  'coast-flight': {
    label: 'Hollow Coast free flight', practice: true, suited: ['trainer', 'swift', 'bulwark', 'helicopter'], rewards: [],
    map: 'hollow-coast', objective: 'range', targets: [], loadout: { gun: 'unlimited', bomb: 'unlimited' },
    spawn: { position: [-4200, 160, 4300], heading: 0, spacing: [40, 0, 0], rotaryPosition: [-4110, 60, 3500] },
    maxAircraft: 2, needs: {},
  },
  starter: {
    label: 'Training strike', suited: ['trainer', 'swift'], rewards: [kills(), time(90, 45), clear(40)],
    map: 'island', objective: 'targets', targets: rangeTargets.slice(0, 2), markerHeight: rangeMarkerHeight,
    loadout: { gun: 'full', bomb: 'full' }, spawn: rangeSpawn, maxAircraft: 2, needs: { weapon: true },
  },
  strike: {
    label: 'Island strike', after: 'starter', suited: ['trainer', 'swift', 'bulwark'],
    rewards: [kills(), time(150, 90), clear(60)],
    map: 'island', objective: 'targets', targets: rangeTargets, markerHeight: rangeMarkerHeight,
    loadout: { gun: 'full', bomb: 'full' }, spawn: rangeSpawn, maxAircraft: 2, needs: { weapon: true },
  },
  'rotor-strike': {
    label: 'Low-level strike', after: 'strike', suited: ['helicopter', 'bulwark'], rewards: [kills(), time(180, 110), clear(80)],
    map: 'island', objective: 'targets', targets: rotorTargets, markerHeight: rotorMarkerHeight,
    loadout: { gun: 'full', bomb: 'none' }, spawn: { position: rotorApproach, heading: 0, spacing: [24, 0, 0] },
    maxAircraft: 2, needs: { weapon: true },
  },
  'outer-strike': {
    label: 'Outer Island strike', after: 'strike', suited: ['swift'], rewards: [kills(), time(180, 120), clear(100)],
    map: 'outer-island', objective: 'targets', targets: outerTargets, markerHeight: 54,
    loadout: { gun: 'full', bomb: 'full' }, spawn: outerSpawn, maxAircraft: 2, needs: { weapon: true }, intensity: 'armor',
  },
  crew: {
    label: 'Crew training', after: 'starter', suited: ['bulwark', 'helicopter'], rewards: [kills(), time(150, 90), clear(60)],
    map: 'island', objective: 'targets', markerHeight: rangeMarkerHeight,
    targets: rangeTargets.map(({ crewHealth, ...target }) => ({ ...target, health: crewHealth ?? target.health })),
    loadout: { gun: 'full', bomb: 'none' }, spawn: { position: crewApproach, heading: 0, spacing: [30, 4, 0] },
    maxAircraft: 2, needs: { weapon: true },
  },
  // The convoy sets the pace, so there is no time bucket.
  escort: {
    label: 'Convoy escort', after: 'crew', suited: ['fortress', 'helicopter'], rewards: [kills(), clear(80)],
    map: 'island', objective: 'scripted', theater: islandEscortTheater, targets: islandEscortTheater.units, markerHeight: 61,
    loadout: { gun: 'full', bomb: 'full' }, spawn: { position: escortApproach, heading: 0, spacing: [30, 6, 0] },
    route: escortRoute, maxAircraft: 2, needs: { weapon: true }, needsPilot: true,
  },
  // Drones hold station behind the lead. A gunner covers them, or a wingman flying behind the lead.
  defense: {
    label: 'Bombing sortie', after: 'crew', suited: ['bomber'], rewards: [kills(), time(60, 40), clear(80)],
    map: 'island', objective: 'defense', targets: defenseDrones,
    loadout: { gun: 'full', bomb: 1 }, spawn: { position: defenseApproach, heading: 0, spacing: [0, 0, 40] },
    maxAircraft: 2, needs: { bomb: true }, needsPilot: true, followsLead: true, intensity: 'drones',
  },
  endless: {
    label: 'Endless defense', after: 'defense', suited: ['bomber', 'fortress'], rewards: [kills(5, 24)],
    map: 'island', objective: 'defense', targets: defenseDrones,
    loadout: { gun: 'full', bomb: 'none' }, spawn: { position: defenseApproach, heading: 0, spacing: [0, 0, 40] },
    maxAircraft: 2, needs: { weapon: true }, needsPilot: true, followsLead: true, intensity: 'drones', endless: true,
  },
  // Task 9.8 theater missions: Hollow Coast, 10 to 20 minutes at Standard.
  // Theater strike and North Field raid split the 9.8 Theater strike so each fits 10–15 minutes (ADR 65).
  'theater-strike': {
    label: 'Theater strike', after: 'strike', suited: ['bulwark', 'bomber', 'trainer'],
    rewards: [kills(4), time(900, 720), objective({ depot: 60, table: 60, yards: 30 }), clear(60)],
    ...theater(theaterStrike),
    spawn: { position: [-900, 520, 1900], heading: 0, spacing: [40, 0, 0], rotaryPosition: [-750, 240, 950] },
  },
  'north-field-raid': {
    label: 'North Field raid', after: 'theater-strike', suited: ['bulwark', 'bomber', 'trainer'],
    rewards: [kills(4), time(900, 720), objective({ airfield: 80, needles: 30 }), clear(60)],
    ...theater(northFieldRaid),
    // South of Kite Pass, the low route into the basin west of the Greyspine Range.
    spawn: { position: [-3500, 450, -600], heading: 0, spacing: [40, 0, 0], rotaryPosition: [-3500, 300, -500] },
  },
  'valley-run': {
    label: 'Valley run', after: 'theater-strike', suited: ['swift', 'trainer', 'helicopter'],
    rewards: [kills(5), time(840, 660), objective({ unseen: 80, posts: 40, relay: 80, home: 40 }), clear(80)],
    ...theater(valleyRun),
    // Gull Field: the opening leg follows the coast east to the Slot mouth.
    spawn: { position: [-4200, 160, 4300], heading: 0, spacing: [40, 0, 0], rotaryPosition: [-4110, 60, 3500] },
  },
  'close-support': {
    label: 'Close air support', after: 'theater-strike', suited: ['fortress', 'helicopter', 'bulwark'],
    rewards: [kills(3), objective({ waves: 100, fort: 60, guns: 30 }), clear(80)],
    ...theater(closeSupport),
    spawn: { position: [-600, 320, 3500], heading: 0, spacing: [40, 0, 0], rotaryPosition: [-600, 130, 2950] },
  },
  search: {
    label: 'Search', after: 'theater-strike', suited: ['helicopter', 'fortress', 'bulwark'],
    rewards: [searchKills, time(960, 780), objective({ town: 50, needles: 50, run: 50 }), clear(80)],
    ...theater(searchTheater),
    spawn: { position: [-300, 300, 2800], heading: 0, spacing: [40, 0, 0], rotaryPosition: [-250, 150, 2300] },
  },
  // Task 9.9 theater missions
  'coast-escort': {
    label: 'Hollow Coast convoy escort', after: 'theater-strike',
    suited: ['fortress', 'helicopter', 'bulwark'],
    rewards: [kills(14), time(960, 840), clear(85), objective({ rescued: 55 })],
    map: 'hollow-coast', objective: 'scripted', theater: coastEscortTheater, targets: coastEscortTheater.units, markerHeight: 5,
    loadout: { gun: 'full', bomb: 'full' },
    spawn: { position: [-4175, 180, 3820], rotaryPosition: [-4110, 65, 3310], heading: 0, spacing: [45, 0, 0] },
    maxAircraft: 2, needs: {}, needsPilot: true, intensity: 'aa',
  },
  interdiction: {
    label: 'Convoy interdiction', after: 'theater-strike',
    suited: ['swift', 'bulwark', 'fortress'],
    rewards: [kills(15, 15), time(930, 750), clear(85), objective({ stopped: 55 })],
    map: 'hollow-coast', objective: 'scripted', theater: interdictionTheater, targets: interdictionTheater.units, markerHeight: 5,
    loadout: { gun: 'full', bomb: 'full' },
    spawn: { position: [1750, 230, 2450], heading: 0, spacing: [45, 0, 0] },
    maxAircraft: 2, needs: {}, needsPilot: true, intensity: 'aa',
  },
  intercept: {
    label: 'Intercept', after: 'theater-strike',
    suited: ['swift', 'trainer', 'bulwark'],
    rewards: [kills(11), time(800, 730), clear(50),
      objective({ 'wave-1': 20, 'wave-2': 20, 'wave-3': 20, 'wave-4': 20 })],
    map: 'hollow-coast', objective: 'scripted', theater: interceptTheater, targets: interceptTheater.units,
    loadout: { gun: 'full', bomb: 'none' },
    spawn: { position: [-4200, 95, 3300], heading: 0, spacing: [45, 0, 0] },
    maxAircraft: 2, needs: {}, needsPilot: true, intensity: 'aa',
  },
  'supply-run': {
    label: 'Supply run', after: 'rotor-strike', suited: ['helicopter'],
    rewards: [kills(20), time(1020, 840), clear(115), objective({ gorge: 55, millbridge: 55, watch: 55 })],
    map: 'hollow-coast', objective: 'scripted', theater: supplyRunTheater, targets: supplyRunTheater.units, markerHeight: 5,
    loadout: { gun: 'full', bomb: 'none' },
    spawn: { position: [-750, 214, 950], heading: 0, spacing: [40, 0, 0] },
    maxAircraft: 2, needs: { rotary: true }, needsPilot: true, intensity: 'aa',
  },
  'runtime-practice': {
    label: 'Theater runtime practice', practice: true, suited: ['trainer'], rewards: [],
    map: 'island', objective: 'scripted', theater: practiceTheater, targets: practiceTheater.units, markerHeight: 5,
    loadout: { gun: 'unlimited', bomb: 'unlimited' }, spawn: rangeSpawn, maxAircraft: 2, needs: { weapon: true }, intensity: 'aa',
  },
} as const satisfies Record<string, MissionDefinition<string>>;

export type Activity = keyof typeof missions;
export const activities: readonly Activity[] = Object.keys(missions) as Activity[];

export const mission = (id: Activity): MissionDefinition => missions[id];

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

/** Whether the mission gives pilots any guns or bombs. */
export const armsPilots = (id: Activity) => {
  const { gun, bomb } = mission(id).loadout;
  return gun !== 'none' || bomb !== 'none';
};
