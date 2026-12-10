import { aircraftDefinitions, archetypes, type Archetype } from '../aircraft.ts';
import type { Unlock } from '../progression.ts';
import { defenseIntensities, type DefenseIntensity } from './defense.ts';
import { activities, mission, missionAccepts, missionBlocker, type Activity } from './catalog.ts';
import { missionPlace } from './places.ts';

// A flight plan is what the host chooses in the briefing: the mission and the aircraft the crew flies.
// A crew of two either shares one two-seater (pilot and gunner) or flies two single-seaters as wingmen.

/** Arcade rooms fly scored missions the crew has opened. Sandbox rooms fly anything, unscored, and exist for tests. */
export type RoomMode = 'arcade' | 'sandbox';
export const roomModes = ['arcade', 'sandbox'] as const;

export interface FlightPlan {
  mission: Activity;
  /**
   * The host's aircraft first. A two-seater carries the whole crew and flies alone; with a single-seater, each
   * further player brings their own single-seater. An autopilot flies a two-seater whose pilot seat is empty.
   */
  aircraft: Archetype[];
  intensity?: DefenseIntensity;
}

/** What a crew may fly in Arcade: aircraft and weapons bought, and missions completed, by anyone aboard. */
export interface CrewAccess {
  owned: readonly Unlock[];
  cleared: readonly Activity[];
}

/** Internal ids of the aircraft in a plan, in order. Players never see them. */
export const aircraftSlots = ['blue', 'orange'] as const;

/** The unlock an aircraft needs in Arcade (null when free). */
export const arcadeAircraft: Record<Archetype, Unlock | null> = {
  trainer: null, bulwark: 'bulwark', swift: 'swift', helicopter: 'kestrel', fortress: 'gunship', bomber: 'bomber',
};

/** Missions players can choose in Arcade, in the order of the mission tree. */
export const arcadeMissions = activities.filter((id) => !mission(id).practice);

/** Whether Arcade offers the mission to a crew that has completed `cleared`. */
export const missionOpen = (id: Activity, cleared: readonly Activity[]) => {
  const { practice, after } = mission(id);
  return !practice && (!after || cleared.includes(after));
};

/**
 * What **Fly next** offers after completing `id` ([ADR 65](../../../docs/adr/65-mission-pacing.md)): the first mission it
 * opens that the crew has not completed, or else the first open, uncompleted mission at the same place, in tree order.
 */
export function nextMission(id: Activity, cleared: readonly Activity[]): Activity | undefined {
  const done = [...cleared, id];
  const open = arcadeMissions.filter((other) => !done.includes(other) && missionOpen(other, done));
  return open.find((other) => mission(other).after === id) ?? open.find((other) => missionPlace(other) === missionPlace(id));
}

/** An aircraft with a pilot seat and a gunner seat. */
export const crewedAircraft = (archetype: Archetype) => aircraftDefinitions[archetype].stations.length > 1;
/** The crew shares one two-seater rather than flying single-seaters side by side. */
export const sharedCrew = (plan: FlightPlan) => plan.aircraft.length > 0 && crewedAircraft(plan.aircraft[0]);

export function defaultPlan(mode: RoomMode): FlightPlan {
  return mode === 'arcade' ? fromMission('starter') : { mission: 'flight', aircraft: ['trainer'] };
}

/** A mission with its suggested aircraft. */
export function fromMission(id: Activity): FlightPlan {
  return {
    mission: id, aircraft: [suggestedAircraft(id)],
    ...(mission(id).intensity ? { intensity: 'standard' as const } : {}),
  };
}

/** The aircraft a mission suggests and preselects. */
export const suggestedAircraft = (id: Activity): Archetype => mission(id).suited[0];

const owns = (unlock: Unlock | null, owned: readonly Unlock[]) => unlock === null || owned.includes(unlock);

/** Whether this unlock list includes the aircraft. */
export const ownsAircraft = (archetype: Archetype, owned: readonly Unlock[]) => owns(arcadeAircraft[archetype], owned);

/** A crew can fly anything one of its players has unlocked or opened. Each player's own progress stays their own. */
export function union<T>(lists: Iterable<readonly T[]>): T[] {
  const crew = new Set<T>();
  for (const list of lists) for (const entry of list) crew.add(entry);
  return [...crew];
}

/** The aircraft unlocks a plan relies on. */
export function planUnlocks(plan: FlightPlan): Unlock[] {
  return union([plan.aircraft.flatMap((archetype) => arcadeAircraft[archetype] ?? [])]);
}

/** Aircraft that can fly this plan's mission and, in Arcade, that these unlocks include. */
export function aircraftOptions(plan: FlightPlan, mode: RoomMode, owned: readonly Unlock[]): Archetype[] {
  return archetypes.filter((archetype) => !missionBlocker(plan.mission, archetype) &&
    (mode === 'sandbox' || owns(arcadeAircraft[archetype], owned)));
}

/**
 * A new mission preselects its suggested aircraft when the crew has it. Otherwise it keeps the current aircraft if
 * the mission accepts it, then another of the same kind (two-seater or single-seater), then anything compatible.
 */
export function withMission(plan: FlightPlan, choice: Activity, mode: RoomMode, owned: readonly Unlock[]): FlightPlan {
  const base = fromMission(choice);
  const options = aircraftOptions(base, mode, owned);
  const current = plan.aircraft[0];
  const suggested = suggestedAircraft(choice);
  const lead = options.includes(suggested) ? suggested : current && options.includes(current) ? current :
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
    ...(definition.intensity ? { intensity: plan.intensity ?? 'standard' } : {}),
  };
}

/**
 * Why the room cannot fly this plan, or undefined. In Arcade, `access` is the crew's: a mission or aircraft is
 * available when any player in the room has opened or unlocked it.
 */
export function planProblem(plan: FlightPlan, mode: RoomMode, access?: CrewAccess): string | undefined {
  if (mode === 'arcade') {
    const { practice, after } = mission(plan.mission);
    if (practice) return 'Choose an Arcade mission.';
    if (access && !missionOpen(plan.mission, access.cleared)) {
      return `No one in this crew has completed ${mission(after!).label}. Choose another mission.`;
    }
    const locked = access && plan.aircraft.find((archetype) => !ownsAircraft(archetype, access.owned));
    if (locked) {
      return `No one in this crew has unlocked the ${aircraftDefinitions[locked].name}. Choose another aircraft.`;
    }
  }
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
  if (!Array.isArray(data.aircraft) || data.aircraft.length < 1 || data.aircraft.length > aircraftSlots.length ||
    !data.aircraft.every((entry) => archetypes.some((archetype) => archetype === entry))) return null;
  if (data.intensity !== undefined && !defenseIntensities.some((entry) => entry === data.intensity)) return null;
  return {
    mission: data.mission as Activity, aircraft: [...data.aircraft] as Archetype[],
    ...(data.intensity ? { intensity: data.intensity as DefenseIntensity } : {}),
  };
}

export const samePlan = (a: FlightPlan, b: FlightPlan) =>
  a.mission === b.mission && a.intensity === b.intensity &&
  a.aircraft.length === b.aircraft.length && a.aircraft.every((archetype, index) => archetype === b.aircraft[index]);
