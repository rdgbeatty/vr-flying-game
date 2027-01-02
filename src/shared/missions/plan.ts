import { aircraftDefinitions, archetypes, type Archetype } from '../aircraft.ts';
import { items, type Item } from '../progression.ts';
import { activities, mission, missionAccepts, missionBlocker, missionsBefore, type Activity } from './catalog.ts';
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
}

/** What a crew may fly in Arcade: aircraft and weapons bought, and missions completed, by anyone aboard. */
export interface CrewAccess {
  owned: readonly Item[];
  cleared: readonly Activity[];
}

/** Internal ids of the aircraft in a plan, in order. Players never see them. */
export const aircraftSlots = ['blue', 'orange'] as const;

/** The unlock an aircraft needs in Arcade (null when free). */
export const arcadeAircraft: Record<Archetype, Item | null> = {
  trainer: null, bulwark: 'bulwark', swift: 'swift', helicopter: 'kestrel', fortress: 'gunship', bomber: 'bomber',
};

/** Aircraft as the Hangar lists them, after the free ones. */
const hangarOrder: readonly Archetype[] = [
  ...archetypes.filter((archetype) => arcadeAircraft[archetype] === null),
  ...(Object.keys(items) as Item[]).flatMap((item) => archetypes.filter((archetype) => arcadeAircraft[archetype] === item)),
];

/** Missions players can choose in Arcade, in the order of the mission tree. */
export const arcadeMissions = activities.filter((id) => !mission(id).practice);

/** Whether Arcade offers the mission to a crew that has completed `cleared`. A completed or opened mission stays open. */
export function missionOpen(id: Activity, cleared: readonly Activity[]) {
  const { practice, formerly } = mission(id);
  const done = (before: Activity) => cleared.includes(before);
  return !practice && (done(id) || missionsBefore(id).every(done) || Boolean(formerly?.every(done)));
}

/**
 * What **Fly next** offers after completing `id` ([ADR 65](../../../docs/adr/65-mission-pacing.md)): the first mission it
 * opens that the crew has not completed, or else the first open, uncompleted mission at the same place, in tree order.
 * Veteran missions wait until no Standard one is left to offer there. With nothing left on the Islands that the crew's
 * aircraft can fly, it moves on to Hollow Coast (ADR 90).
 */
export function nextMission(id: Activity, cleared: readonly Activity[], owned: readonly Item[] = []): Activity | undefined {
  const done = [...cleared, id];
  const place = missionPlace(id);
  const open = arcadeMissions.filter((other) => !done.includes(other) && missionOpen(other, done));
  const offer = (list: readonly Activity[]) =>
    list.find((other) => missionsBefore(other).includes(id)) ?? list.find((other) => missionPlace(other) === place);
  const standard = open.filter((other) => !mission(other).veteran);
  const flyable = standard.filter((other) => aircraftOptions({ mission: other, aircraft: [] }, 'arcade', owned).length > 0);
  const onward = place === 'islands' ? flyable.find((other) => missionPlace(other) !== place) : undefined;
  return offer(flyable) ?? onward ?? offer(standard) ?? offer(open);
}

/** An aircraft with a pilot seat and a gunner seat. */
export const crewedAircraft = (archetype: Archetype) => aircraftDefinitions[archetype].stations.length > 1;
/** The crew shares one two-seater rather than flying single-seaters side by side. */
export const sharedCrew = (plan: FlightPlan) => plan.aircraft.length > 0 && crewedAircraft(plan.aircraft[0]);

export function defaultPlan(mode: RoomMode): FlightPlan {
  return mode === 'arcade' ? fromMission('first-strike') : { mission: 'flight', aircraft: ['trainer'] };
}

/** A mission in the first aircraft that can fly it, whoever owns it. */
export function fromMission(id: Activity): FlightPlan {
  return { mission: id, aircraft: hangarOrder.filter((archetype) => !missionBlocker(id, archetype)).slice(0, 1) };
}

const owns = (unlock: Item | null, owned: readonly Item[]) => unlock === null || owned.includes(unlock);

/** Whether this unlock list includes the aircraft. */
export const ownsAircraft = (archetype: Archetype, owned: readonly Item[]) => owns(arcadeAircraft[archetype], owned);

/** A crew can fly anything one of its players has unlocked or opened. Each player's own progress stays their own. */
export function union<T>(lists: Iterable<readonly T[]>): T[] {
  const crew = new Set<T>();
  for (const list of lists) for (const entry of list) crew.add(entry);
  return [...crew];
}

/** The unlocks these aircraft need. */
export const aircraftItems = (aircraft: readonly Archetype[]): Item[] =>
  union([aircraft.flatMap((archetype) => arcadeAircraft[archetype] ?? [])]);

/** Aircraft that can fly this plan's mission and, in Arcade, that these unlocks include, in Hangar order. */
export function aircraftOptions(plan: FlightPlan, mode: RoomMode, owned: readonly Item[]): Archetype[] {
  return hangarOrder.filter((archetype) => !missionBlocker(plan.mission, archetype) &&
    (mode === 'sandbox' || owns(arcadeAircraft[archetype], owned)));
}

/**
 * A new mission keeps the lead aircraft when the crew can fly it there. Otherwise the lead takes the first aircraft
 * this player owns that can, in Hangar order, then the first a crewmate owns. With none, the aircraft stays and
 * `planProblem` says what the mission needs. The room chooses each wingman's aircraft.
 */
export function withMission(
  plan: FlightPlan, choice: Activity, mode: RoomMode, owned: readonly Item[], crewOwned: readonly Item[] = owned,
): FlightPlan {
  const current = plan.aircraft[0];
  const base = { mission: choice, aircraft: [current] };
  const options = aircraftOptions(base, mode, crewOwned);
  return { ...base, aircraft: [options.includes(current) ? current : aircraftOptions(base, mode, owned)[0] ?? options[0] ?? current] };
}

/** Drops options the mission or aircraft cannot use. A two-seater flies alone. */
export function normalize(plan: FlightPlan, mode: RoomMode, owned: readonly Item[]): FlightPlan {
  const definition = mission(plan.mission);
  const options = aircraftOptions(plan, mode, owned);
  let aircraft = plan.aircraft.filter((archetype) => options.includes(archetype)).slice(0, definition.maxAircraft);
  if (!aircraft.length && options.length) aircraft.push(options[0]);
  if (aircraft.length && crewedAircraft(aircraft[0])) aircraft = [aircraft[0]];
  else aircraft = aircraft.filter((archetype) => !crewedAircraft(archetype));
  return { mission: plan.mission, aircraft };
}

/**
 * Why the room cannot fly this plan, or undefined. In Arcade, `access` is the crew's: a mission or aircraft is
 * available when any player in the room has opened or unlocked it.
 */
export function planProblem(plan: FlightPlan, mode: RoomMode, access?: CrewAccess): string | undefined {
  if (mode === 'arcade') {
    if (mission(plan.mission).practice) return 'Choose an Arcade mission.';
    if (access && !missionOpen(plan.mission, access.cleared)) {
      const missing = missionsBefore(plan.mission).filter((id) => !access.cleared.includes(id));
      return `No one in this crew has completed ${missing.map((id) => mission(id).label).join(' or ')}. Choose another mission.`;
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
  return undefined;
}

/**
 * The weapon this mission teaches, when a pilot can afford it and has yet to buy it (ADR 90). It holds the launch. A pilot
 * who can't afford it borrows a load, and a replay keeps whatever the first attempt flew with.
 */
export function lessonToBuy({ mission: id }: FlightPlan, { owned, balance }: { owned: readonly Item[]; balance: number }): Item | undefined {
  const { teaches } = mission(id);
  return teaches && !owned.includes(teaches) && balance >= items[teaches].cost ? teaches : undefined;
}

/** Validates the shape of an untrusted plan. Rules about what a room can fly are in `planProblem`. */
export function readPlan(value: unknown): FlightPlan | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  if (!activities.some((entry) => entry === data.mission)) return null;
  if (!Array.isArray(data.aircraft) || data.aircraft.length < 1 || data.aircraft.length > aircraftSlots.length ||
    !data.aircraft.every((entry) => archetypes.some((archetype) => archetype === entry))) return null;
  return { mission: data.mission as Activity, aircraft: [...data.aircraft] as Archetype[] };
}

export const samePlan = (a: FlightPlan, b: FlightPlan) =>
  a.mission === b.mission &&
  a.aircraft.length === b.aircraft.length && a.aircraft.every((archetype, index) => archetype === b.aircraft[index]);
