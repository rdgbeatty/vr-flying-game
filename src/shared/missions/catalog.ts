import type { TheaterData, UnitKind } from './theater/types.ts';
import { practiceTheater } from './theater/practice.ts';
import { aircraftCapabilities, aircraftDefinitions, type Archetype } from '../aircraft.ts';
import type { Vec3 } from '../flight-math.ts';
import type { MapId } from '../maps.ts';
import type { RewardBucket } from '../rewards.ts';
import { weapons, type WeaponId } from '../weapons.ts';
import { defenseApproach, defenseDrones } from './defense.ts';
import { escortApproach, escortEnemies, escortRoute } from './escort.ts';
import { arcPracticeTargets, outerTargets } from './outer-island.ts';
import { crewApproach, rangeApproach, rangeMarkerHeight, rangeTargets } from './range.ts';
import { rotorApproach, rotorMarkerHeight, rotorTargets } from './rotor-strike.ts';

// Missions: where they are flown, what the crew must do, what an aircraft needs to take part, how they open and what
// they pay. Requirements name capabilities rather than aircraft, so new aircraft join every mission they can fly.
// Arcade missions open by completing the mission named in `after`; `practice` missions are for test rooms only.

/** How the server runs the mission. Each kind has an objective in `server/objectives/`. */
export type ObjectiveKind = 'flight' | 'targets' | 'range' | 'escort' | 'defense' | 'scripted';

export interface MissionTarget {
  id: string;
  position: Vec3;
  health: number;
  points: number;
  kind?: UnitKind;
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
  needs: { weapon?: true; bomb?: true; pilotWeapon?: WeaponId };
  /** The mission and its shots pause while the lead aircraft has no pilot. */
  needsPilot?: true;
  /** Resetting the lead aircraft restarts the mission, because the objective follows it. */
  followsLead?: true;
  /** The mission rule adjusted by Relaxed, Standard and Hard. */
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
    map: 'island', objective: 'escort', targets: escortEnemies, markerHeight: 61,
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
  // The Swift's weapon lesson: open whenever the crew has a Swift, and unscored.
  'arc-practice': {
    label: 'Arc repeater practice', suited: ['swift'], rewards: [],
    map: 'outer-island', objective: 'range', targets: arcPracticeTargets, markerHeight: 54,
    loadout: { gun: 'unlimited', bomb: 'none' }, spawn: { ...outerSpawn, position: [0, 44, 650] },
    maxAircraft: 2, needs: { pilotWeapon: 'arc-repeater' },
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
  const can = aircraftCapabilities(aircraft);
  if (needs.bomb && !can.bombs) return 'needs a bomb mount';
  if (needs.weapon && !can.pilotGuns && !can.gunner) return 'needs a weapon';
  if (needs.pilotWeapon && needs.pilotWeapon !== aircraft.weaponMounts?.gun.id && needs.pilotWeapon !== aircraft.weaponMounts?.bomb.id) {
    return `needs the ${weapons[needs.pilotWeapon].label}`;
  }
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
