import { aircraftCapabilities, aircraftDefinitions, type Archetype } from '../aircraft.ts';
import type { Vec3 } from '../flight-math.ts';
import type { MapId } from '../maps.ts';
import type { Sortie } from '../progression.ts';
import type { Activity } from '../strike.ts';
import { weapons, type WeaponId } from '../weapons.ts';
import { defenseApproach, defenseDrones } from './defense.ts';
import { escortApproach, escortEnemies, escortRoute } from './escort.ts';
import { arcPracticeTargets, outerTargets } from './outer-island.ts';
import { crewApproach, rangeApproach, rangeMarkerHeight, rangeTargets } from './range.ts';
import { rotorApproach, rotorMarkerHeight, rotorTargets } from './rotor-strike.ts';

// Missions: where they are flown, what the crew must do, and what an aircraft needs to take part.
// Requirements name capabilities rather than aircraft, so new aircraft join every mission they can fly.

/** How the server runs the mission. Each kind has an objective in `server/objectives/`. */
export type ObjectiveKind = 'flight' | 'targets' | 'range' | 'escort' | 'defense';

export interface MissionTarget {
  id: string;
  position: Vec3;
  health: number;
  points: number;
  kind?: 'armored' | 'bunker';
}

/** Starting rounds for a pilot weapon: a full mount, none, unlimited, or an exact count. */
export type Loadout = 'full' | 'none' | 'unlimited' | number;

export interface MissionDefinition {
  label: string;
  map: MapId;
  objective: ObjectiveKind;
  targets: readonly MissionTarget[];
  /** Ground targets are marked this high above the ground. Air targets are marked where they fly. */
  markerHeight?: number;
  loadout: { gun: Loadout; bomb: Loadout };
  /** The first aircraft spawns at `position`; each further aircraft is offset by `spacing`. */
  spawn: { position: Vec3; heading: number; spacing: Vec3; rotaryPosition?: Vec3 };
  /** A circuit for Route Assist. */
  route?: readonly Vec3[];
  maxAircraft: number;
  /** What every aircraft on the mission must carry. */
  needs: { weapon?: true; gunner?: true; bomb?: true; pilotWeapon?: WeaponId };
  /** The mission and its shots pause while the lead aircraft has no pilot. */
  needsPilot?: true;
  /** Resetting the lead aircraft restarts the mission, because the objective follows it. */
  followsLead?: true;
  /** The mission rule adjusted by Relaxed, Standard and Hard. */
  intensity?: 'drones' | 'armor';
  /** Repeats waves for score and never completes. */
  endless?: true;
}

const rangeSpawn: MissionDefinition['spawn'] = { position: rangeApproach, heading: 0, spacing: [36, 0, 0] };
const outerSpawn: MissionDefinition['spawn'] = {
  position: [0, 65, 505], heading: 0, spacing: [40, 0, 0], rotaryPosition: [0, 48, 420],
};

export const missions = {
  flight: {
    label: 'Flight practice', map: 'island', objective: 'flight', targets: [], loadout: { gun: 'none', bomb: 'none' },
    spawn: { position: [0, 284, 195], heading: 0, spacing: [16, 4, 0], rotaryPosition: [0, 94, 120] },
    maxAircraft: 2, needs: {},
  },
  strike: {
    label: 'Strike mission', map: 'island', objective: 'targets', targets: rangeTargets, markerHeight: rangeMarkerHeight,
    loadout: { gun: 'full', bomb: 'full' }, spawn: rangeSpawn, maxAircraft: 2, needs: { weapon: true },
  },
  range: {
    label: 'Free play range', map: 'island', objective: 'range', targets: rangeTargets, markerHeight: rangeMarkerHeight,
    loadout: { gun: 'unlimited', bomb: 'unlimited' }, spawn: rangeSpawn, maxAircraft: 2, needs: { weapon: true },
  },
  crew: {
    label: 'Crew training', map: 'island', objective: 'targets', markerHeight: rangeMarkerHeight,
    targets: rangeTargets.map(({ crewHealth, ...target }) => ({ ...target, health: crewHealth ?? target.health })),
    loadout: { gun: 'full', bomb: 'none' }, spawn: { position: crewApproach, heading: 0, spacing: [30, 4, 0] },
    maxAircraft: 2, needs: { gunner: true },
  },
  escort: {
    label: 'Convoy escort', map: 'island', objective: 'escort', targets: escortEnemies, markerHeight: 61,
    loadout: { gun: 'full', bomb: 'full' }, spawn: { position: escortApproach, heading: 0, spacing: [30, 6, 0] },
    route: escortRoute, maxAircraft: 2, needs: { weapon: true }, needsPilot: true,
  },
  defense: {
    label: 'Bombing sortie', map: 'island', objective: 'defense', targets: defenseDrones,
    loadout: { gun: 'none', bomb: 1 }, spawn: { position: defenseApproach, heading: 0, spacing: [0, 0, 0] },
    maxAircraft: 1, needs: { gunner: true, bomb: true }, needsPilot: true, followsLead: true, intensity: 'drones',
  },
  endless: {
    label: 'Endless defense', map: 'island', objective: 'defense', targets: defenseDrones,
    loadout: { gun: 'none', bomb: 'none' }, spawn: { position: defenseApproach, heading: 0, spacing: [0, 0, 0] },
    maxAircraft: 1, needs: { gunner: true }, needsPilot: true, followsLead: true, intensity: 'drones', endless: true,
  },
  'rotor-strike': {
    label: 'Helicopter strike', map: 'island', objective: 'targets', targets: rotorTargets, markerHeight: rotorMarkerHeight,
    loadout: { gun: 'full', bomb: 'none' }, spawn: { position: rotorApproach, heading: 0, spacing: [24, 0, 0] },
    maxAircraft: 2, needs: { weapon: true },
  },
  'outer-strike': {
    label: 'Outer Island strike', map: 'outer-island', objective: 'targets', targets: outerTargets, markerHeight: 54,
    loadout: { gun: 'full', bomb: 'full' }, spawn: outerSpawn, maxAircraft: 2, needs: { weapon: true }, intensity: 'armor',
  },
  'arc-practice': {
    label: 'Arc repeater practice', map: 'outer-island', objective: 'range', targets: arcPracticeTargets, markerHeight: 54,
    loadout: { gun: 'unlimited', bomb: 'none' }, spawn: { ...outerSpawn, position: [0, 44, 650] },
    maxAircraft: 2, needs: { pilotWeapon: 'arc-repeater' },
  },
} satisfies Record<Activity, MissionDefinition>;

export const mission = (id: Activity): MissionDefinition => missions[id];

/** Why an aircraft cannot fly a mission, or undefined when it can. */
export function missionBlocker(id: Activity, archetype: Archetype): string | undefined {
  const { needs } = mission(id);
  const aircraft = aircraftDefinitions[archetype];
  const can = aircraftCapabilities(aircraft);
  if (needs.gunner && !can.gunner) return 'needs a gunner station';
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

// Arcade sorties are scored missions unlocked through progression.

export interface SortieDefinition {
  label: string;
  mission: Activity;
  /** The aircraft the briefing suggests and starts with. Any compatible aircraft can fly the sortie. */
  suggested: Archetype;
  /** Fly only the first targets of the mission. */
  targetCount?: number;
}

export const sortieCatalog = {
  starter: { label: 'Training strike', mission: 'strike', suggested: 'trainer', targetCount: 2 },
  'second-shift': { label: 'Second Shift', mission: 'strike', suggested: 'trainer' },
  bulwark: { label: 'Bulwark crew sortie', mission: 'crew', suggested: 'bulwark' },
  kestrel: { label: 'Kestrel crew sortie', mission: 'rotor-strike', suggested: 'helicopter' },
  convoy: { label: 'Convoy escort', mission: 'escort', suggested: 'fortress' },
  bomber: { label: 'Lantern bombing sortie', mission: 'defense', suggested: 'bomber' },
  endless: { label: 'Endless defense', mission: 'endless', suggested: 'bomber' },
  'outer-strike': { label: 'Outer Island strike', mission: 'outer-strike', suggested: 'swift' },
  'arc-practice': { label: 'Arc repeater practice · Unscored', mission: 'arc-practice', suggested: 'swift' },
} satisfies Record<Sortie, SortieDefinition>;

export const sortieDefinition = (id: Sortie): SortieDefinition => sortieCatalog[id];

/** The mission's targets, limited for sorties that fly only some of them. */
export function missionTargets(id: Activity, targetCount?: number) {
  const { targets } = mission(id);
  return targetCount ? targets.slice(0, targetCount) : targets;
}
