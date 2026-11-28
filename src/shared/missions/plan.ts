import { aircraftDefinitions, archetypes, type Archetype } from '../aircraft.ts';
import { sorties, type Sortie, type Unlock } from '../progression.ts';
import { activities, type Activity } from '../strike.ts';
import { defenseIntensities, type DefenseIntensity } from './defense.ts';
import { mission, missionAccepts, missionBlocker, sortieCatalog, sortieDefinition } from './catalog.ts';

// A flight plan is what the host chooses in the briefing: the mission and the aircraft the crew flies.
// A crew of two either shares one two-seater (pilot and gunner) or flies two single-seaters as wingmen.

/** Arcade rooms fly scored sorties from the crew's unlocks. Sandbox rooms fly anything, unscored, and exist for tests. */
export type RoomMode = 'arcade' | 'sandbox';
export const roomModes = ['arcade', 'sandbox'] as const;

export interface FlightPlan {
  mission: Activity;
  /** The scored sortie. Arcade plans always have one; sandbox plans never do. */
  sortie?: Sortie;
  /**
   * The host's aircraft first. A two-seater carries the whole crew and flies alone; with a single-seater, each
   * further player brings their own single-seater. An autopilot flies a two-seater whose pilot seat is empty.
   */
  aircraft: Archetype[];
  intensity?: DefenseIntensity;
}

/** Internal ids of the aircraft in a plan, in order. Players never see them. */
export const aircraftSlots = ['blue', 'orange'] as const;

/** The unlock an aircraft or sortie needs in Arcade (null when free). */
export const arcadeAircraft: Record<Archetype, Unlock | null> = {
  trainer: null, bulwark: 'bulwark', swift: 'swift', helicopter: 'kestrel', fortress: 'gunship', bomber: 'bomber',
};
export const sortieUnlocks: Record<Sortie, Unlock | null> = {
  starter: null, 'second-shift': 'second-shift', bulwark: 'bulwark', kestrel: 'kestrel', convoy: 'gunship',
  bomber: 'bomber', endless: 'bomber', 'outer-strike': 'swift', 'arc-practice': 'swift',
};

/** An aircraft with a pilot seat and a gunner seat. */
export const crewedAircraft = (archetype: Archetype) => aircraftDefinitions[archetype].stations.length > 1;
/** The crew shares one two-seater rather than flying single-seaters side by side. */
export const sharedCrew = (plan: FlightPlan) => plan.aircraft.length > 0 && crewedAircraft(plan.aircraft[0]);

export function defaultPlan(mode: RoomMode): FlightPlan {
  return mode === 'arcade' ? fromSortie('starter') : { mission: 'flight', aircraft: ['trainer'] };
}

export function fromSortie(sortie: Sortie): FlightPlan {
  const definition = sortieDefinition(sortie);
  return {
    mission: definition.mission, sortie, aircraft: [definition.suggested],
    ...(mission(definition.mission).intensity ? { intensity: 'standard' as const } : {}),
  };
}

/** The aircraft a mission choice suggests, if any. Sandbox missions suggest none. */
export const suggestedAircraft = (choice: Activity | Sortie): Archetype | undefined =>
  sorties.some((sortie) => sortie === choice) ? sortieDefinition(choice as Sortie).suggested : undefined;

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

/** Aircraft that can fly this plan's mission and, in Arcade, that these unlocks include. */
export function aircraftOptions(plan: FlightPlan, mode: RoomMode, owned: readonly Unlock[]): Archetype[] {
  return archetypes.filter((archetype) => !missionBlocker(plan.mission, archetype) &&
    (mode === 'sandbox' || owns(arcadeAircraft[archetype], owned)));
}

/**
 * A new mission preselects its suggested aircraft when the crew has it. Otherwise it keeps the current aircraft if
 * the mission accepts it, then another of the same kind (two-seater or single-seater), then anything compatible.
 */
export function withMission(plan: FlightPlan, choice: Activity | Sortie, mode: RoomMode, owned: readonly Unlock[]): FlightPlan {
  const base: FlightPlan = mode === 'arcade' ? fromSortie(choice as Sortie) : { mission: choice as Activity, aircraft: [] };
  const options = aircraftOptions(base, mode, owned);
  const current = plan.aircraft[0];
  const suggested = suggestedAircraft(choice);
  const lead = suggested && options.includes(suggested) ? suggested : current && options.includes(current) ? current :
    options.find((archetype) => current && crewedAircraft(archetype) === crewedAircraft(current)) ?? options[0];
  const sameIntensity = mission(base.mission).intensity === mission(plan.mission).intensity;
  return normalize({ ...base, aircraft: lead ? [lead] : [], intensity: sameIntensity ? plan.intensity : base.intensity },
    mode, owned);
}

/** Drops options the mission or aircraft cannot use. A two-seater flies alone. */
export function normalize(plan: FlightPlan, mode: RoomMode, owned: readonly Unlock[]): FlightPlan {
  const definition = mission(plan.mission);
  const options = aircraftOptions(plan, mode, owned);
  let aircraft = plan.aircraft.filter((archetype) => options.includes(archetype)).slice(0, definition.maxAircraft);
  if (!aircraft.length && options.length) aircraft.push(options[0]);
  if (aircraft.length && crewedAircraft(aircraft[0])) aircraft = [aircraft[0]];
  else aircraft = aircraft.filter((archetype) => !crewedAircraft(archetype));
  return {
    mission: plan.mission, aircraft,
    ...(plan.sortie ? { sortie: plan.sortie } : {}),
    ...(definition.intensity ? { intensity: plan.intensity ?? 'standard' } : {}),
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
  if (plan.aircraft.length > 1 && plan.aircraft.some(crewedAircraft)) return 'A two-seater carries the whole crew.';
  for (const archetype of plan.aircraft) {
    const blocker = missionBlocker(plan.mission, archetype);
    if (blocker) return `${aircraftDefinitions[archetype].name} ${blocker} for ${definition.label}.`;
  }
  if (!missionAccepts(plan.mission, plan.aircraft)) return 'Choose an aircraft.';
  if (plan.intensity && !definition.intensity) return 'That mission has no difficulty setting.';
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
  return {
    mission: data.mission as Activity, aircraft: [...data.aircraft] as Archetype[],
    ...(data.sortie ? { sortie: data.sortie as Sortie } : {}),
    ...(data.intensity ? { intensity: data.intensity as DefenseIntensity } : {}),
  };
}

export const samePlan = (a: FlightPlan, b: FlightPlan) =>
  a.mission === b.mission && a.sortie === b.sortie && a.intensity === b.intensity &&
  a.aircraft.length === b.aircraft.length && a.aircraft.every((archetype, index) => archetype === b.aircraft[index]);
