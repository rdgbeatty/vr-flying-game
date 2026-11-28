import { aircraftDefinitions, archetypes, type Archetype } from '../aircraft.ts';
import { sorties, type Sortie, type Unlock } from '../progression.ts';
import { activities, type Activity } from '../strike.ts';
import { defenseIntensities, type DefenseIntensity } from './defense.ts';
import { mission, missionAccepts, missionBlocker, sortieCatalog, sortieDefinition } from './catalog.ts';

// A flight plan is what the host chooses in the briefing: the mission and the aircraft for each crew position.

/** Arcade rooms fly scored sorties from the player's unlocks. Sandbox rooms fly anything, unscored. */
export type RoomMode = 'arcade' | 'sandbox';
export const roomModes = ['arcade', 'sandbox'] as const;

export interface FlightPlan {
  mission: Activity;
  /** The scored sortie. Arcade plans always have one; sandbox plans never do. */
  sortie?: Sortie;
  /** One aircraft per crew position, in order. */
  aircraft: Archetype[];
  intensity?: DefenseIntensity;
  /** An autopilot flies when a crewed aircraft's pilot seat is empty. */
  assistedCrew?: true;
}

/** Ids of the crew positions. The first aircraft leads missions that follow an aircraft. */
export const aircraftSlots = ['blue', 'orange'] as const;
export const slotNames: Record<typeof aircraftSlots[number], string> = { blue: 'Blue', orange: 'Orange' };

/** The unlock an aircraft or sortie needs in Arcade (null when free). */
export const arcadeAircraft: Record<Archetype, Unlock | null> = {
  trainer: null, tandem: 'tandem', swift: 'swift', helicopter: 'kestrel', fortress: 'gunship', bomber: 'bomber',
};
export const sortieUnlocks: Record<Sortie, Unlock | null> = {
  starter: null, 'second-shift': 'second-shift', tandem: 'tandem', kestrel: 'kestrel', convoy: 'gunship',
  bomber: 'bomber', endless: 'bomber', 'outer-strike': 'swift', 'arc-practice': 'swift',
};

export const crewedAircraft = (archetype: Archetype) => aircraftDefinitions[archetype].stations.length > 1;

export function defaultPlan(mode: RoomMode): FlightPlan {
  return mode === 'arcade' ? fromSortie('starter') : { mission: 'flight', aircraft: ['trainer', 'trainer'] };
}

export function fromSortie(sortie: Sortie): FlightPlan {
  const definition = sortieDefinition(sortie);
  return {
    mission: definition.mission, sortie, aircraft: [...definition.aircraft],
    ...(mission(definition.mission).intensity ? { intensity: 'standard' as const } : {}),
    ...(definition.assistedCrew ? { assistedCrew: true as const } : {}),
  };
}

const owns = (unlock: Unlock | null | undefined, owned: readonly Unlock[]) => unlock === null || Boolean(unlock && owned.includes(unlock));

/** Whether this unlock list includes the aircraft. */
export const ownsAircraft = (archetype: Archetype, owned: readonly Unlock[]) => owns(arcadeAircraft[archetype], owned);
/** Whether this unlock list includes the sortie. */
export const ownsSortie = (sortie: Sortie, owned: readonly Unlock[]) => owns(sortieUnlocks[sortie], owned);

/** A crew can fly anything one of its players has unlocked. Each player's permanent unlocks stay their own. */
export function crewUnlocks(lists: Iterable<readonly Unlock[]>): Unlock[] {
  const crew = new Set<Unlock>();
  for (const owned of lists) for (const unlock of owned) crew.add(unlock);
  return [...crew];
}

/** The unlocks a plan relies on: its sortie and each aircraft. */
export function planUnlocks(plan: FlightPlan): Unlock[] {
  const needed = [plan.sortie && sortieUnlocks[plan.sortie], ...plan.aircraft.map((archetype) => arcadeAircraft[archetype])];
  return crewUnlocks([needed.filter((unlock): unlock is Unlock => Boolean(unlock))]);
}

/** Sorties a profile can fly in arcade. */
export const ownedSorties = (owned: readonly Unlock[]) => sorties.filter((sortie) => owns(sortieUnlocks[sortie], owned));

/** Aircraft a position can take for this plan's mission, given the mode and the host's unlocks. */
export function aircraftOptions(plan: FlightPlan, mode: RoomMode, owned: readonly Unlock[]): Archetype[] {
  return archetypes.filter((archetype) => !missionBlocker(plan.mission, archetype) &&
    (mode === 'sandbox' || owns(arcadeAircraft[archetype], owned)));
}

/** A new Arcade mission starts with the aircraft included in its unlock. Sandbox keeps compatible aircraft. */
export function withMission(plan: FlightPlan, choice: Activity | Sortie, mode: RoomMode, owned: readonly Unlock[]): FlightPlan {
  const base: FlightPlan = mode === 'arcade' ? fromSortie(choice as Sortie) : { mission: choice as Activity, aircraft: [] };
  const options = aircraftOptions(base, mode, owned);
  const keep = plan.aircraft.filter((archetype) => options.includes(archetype));
  const sameMission = base.mission === plan.mission;
  const aircraft = mode === 'arcade' && !sameMission ? base.aircraft : keep;
  const sameIntensity = mission(base.mission).intensity === mission(plan.mission).intensity;
  return normalize({ ...base, aircraft, intensity: sameIntensity ? plan.intensity : base.intensity,
    assistedCrew: plan.assistedCrew ?? base.assistedCrew }, mode, owned);
}

/** Sets one crew position's aircraft, or removes the second position with null. */
export function withAircraft(plan: FlightPlan, slot: number, archetype: Archetype | null, mode: RoomMode,
  owned: readonly Unlock[]): FlightPlan {
  const aircraft = [...plan.aircraft];
  if (archetype) aircraft[slot] = archetype;
  else if (slot > 0) aircraft.length = slot;
  return normalize({ ...plan, aircraft }, mode, owned);
}

/** Drops options the mission or aircraft cannot use. */
export function normalize(plan: FlightPlan, mode: RoomMode, owned: readonly Unlock[]): FlightPlan {
  const definition = mission(plan.mission);
  const options = aircraftOptions(plan, mode, owned);
  const aircraft = plan.aircraft.filter((archetype) => options.includes(archetype)).slice(0, definition.maxAircraft);
  if (!aircraft.length && options.length) aircraft.push(options[0]);
  return {
    mission: plan.mission, aircraft,
    ...(plan.sortie ? { sortie: plan.sortie } : {}),
    ...(definition.intensity ? { intensity: plan.intensity ?? 'standard' } : {}),
    ...(plan.assistedCrew && aircraft.some(crewedAircraft) ? { assistedCrew: true as const } : {}),
  };
}

/**
 * Why the room cannot fly this plan, or undefined. In arcade, `owned` is the crew's unlocks: a sortie or aircraft
 * is available when any player in the room has unlocked it.
 */
export function planProblem(plan: FlightPlan, mode: RoomMode, owned?: readonly Unlock[]): string | undefined {
  if (mode === 'arcade') {
    if (!plan.sortie) return 'Choose an arcade sortie.';
    if (plan.mission !== sortieCatalog[plan.sortie].mission) return 'That mission does not match the sortie.';
    if (owned && !owns(sortieUnlocks[plan.sortie], owned)) {
      return `No one in this crew has unlocked ${sortieCatalog[plan.sortie].label}. Choose another mission.`;
    }
    const locked = owned && plan.aircraft.find((archetype) => !owns(arcadeAircraft[archetype], owned));
    if (locked) {
      return `No one in this crew has unlocked the ${aircraftDefinitions[locked].name}. Choose another aircraft.`;
    }
  } else if (plan.sortie) return 'Sandbox games are unscored.';
  const definition = mission(plan.mission);
  if (plan.aircraft.length > definition.maxAircraft) return `${definition.label} takes one aircraft.`;
  for (const archetype of plan.aircraft) {
    const blocker = missionBlocker(plan.mission, archetype);
    if (blocker) return `${aircraftDefinitions[archetype].name} ${blocker} for ${definition.label}.`;
  }
  if (!missionAccepts(plan.mission, plan.aircraft)) return 'Choose an aircraft.';
  if (plan.intensity && !definition.intensity) return 'That mission has no difficulty setting.';
  if (plan.assistedCrew && !plan.aircraft.some(crewedAircraft)) return 'Assisted Crew needs an aircraft with two seats.';
  return undefined;
}

/** Validates the shape of an untrusted plan. Rules about what a room can fly are in `planProblem`. */
export function readPlan(value: unknown): FlightPlan | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  if (!activities.some((entry) => entry === data.mission)) return null;
  if (data.sortie !== undefined && !sorties.some((entry) => entry === data.sortie)) return null;
  if (!Array.isArray(data.aircraft) || data.aircraft.length < 1 || data.aircraft.length > aircraftSlots.length ||
    !data.aircraft.every((entry) => archetypes.some((archetype) => archetype === entry))) return null;
  if (data.intensity !== undefined && !defenseIntensities.some((entry) => entry === data.intensity)) return null;
  if (data.assistedCrew !== undefined && data.assistedCrew !== true) return null;
  return {
    mission: data.mission as Activity, aircraft: [...data.aircraft] as Archetype[],
    ...(data.sortie ? { sortie: data.sortie as Sortie } : {}),
    ...(data.intensity ? { intensity: data.intensity as DefenseIntensity } : {}),
    ...(data.assistedCrew ? { assistedCrew: true as const } : {}),
  };
}

export const samePlan = (a: FlightPlan, b: FlightPlan) =>
  a.mission === b.mission && a.sortie === b.sortie && a.intensity === b.intensity && a.assistedCrew === b.assistedCrew &&
  a.aircraft.length === b.aircraft.length && a.aircraft.every((archetype, index) => archetype === b.aircraft[index]);
