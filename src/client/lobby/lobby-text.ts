import { aircraftDefinitions } from '../../shared/aircraft.ts';
import { maps } from '../../shared/maps.ts';
import { mission, type Activity } from '../../shared/missions/catalog.ts';
import { defenseIntensities, defenseIntensityHelp, type DefenseIntensity } from '../../shared/missions/defense.ts';
import { outerArmorHelp } from '../../shared/missions/outer-island.ts';
import { missionPlace, places, type Branch, type PlaceId } from '../../shared/missions/places.ts';
import { aaIntensityHelp } from '../../shared/missions/theater/damage.ts';
import { missionOpen, ownsAircraft, planUnlocks, sharedCrew, union, withMission, type FlightPlan } from '../../shared/missions/plan.ts';
import { clearedMissions, unlocks, type Profile, type Unlock } from '../../shared/progression.ts';
import { emptyEarnings, formatTime, rewardKinds, rewardNames } from '../../shared/rewards.ts';
import type { GameListing, RoomPhase, Snapshot } from '../../shared/protocol.ts';
import type { ClientSession, Earnings } from '../session.ts';
import { intensityLabels } from '../settings.ts';

/** A lobby button shared by the desktop page and the VR menu. */
export interface LobbyChoice<T extends string> {
  readonly id: T;
  readonly label: string;
  readonly enabled: boolean;
}

export const planTitle = ({ mission: id }: FlightPlan) => mission(id).label;

export const aircraftSummary = ({ aircraft }: FlightPlan) =>
  aircraft.map((archetype) => aircraftDefinitions[archetype].name).join(' + ');

/** The plan in one line, for players who are not choosing it. */
export function planSummary(plan: FlightPlan) {
  const definition = mission(plan.mission);
  return [planTitle(plan), maps[definition.map].label, aircraftSummary(plan), plan.intensity && intensityLabels[plan.intensity],
  ].filter(Boolean).join(' · ');
}

export function difficultyChoices(plan: FlightPlan): LobbyChoice<DefenseIntensity>[] {
  const intensity = mission(plan.mission).intensity;
  if (!intensity) return [];
  const help = intensity === 'aa' ? aaIntensityHelp : intensity === 'armor' ? outerArmorHelp : defenseIntensityHelp;
  return defenseIntensities.map((id) => ({ id, label: `${intensityLabels[id]} · ${help[id]}`, enabled: true }));
}

const hollowCoastService = [
  'Rearm at Gull Field or Ridge Strip.',
  'Helicopters can also rearm at Pad Seven or Watch Hill.',
] as const;

export function missionBrief(plan: FlightPlan): readonly string[] {
  const notes = missionNotes(plan.mission);
  const { map, theater } = mission(plan.mission);
  if (map !== 'hollow-coast') return notes;
  const targets = Object.entries(theater?.siteObjectives ?? {})
    .filter(([, objective]) => objective.noun && !objective.secondary)
    .map(([id, { noun }]) => `${theater!.sites[id].label} · ${noun}`);
  return [...notes, ...targets, ...hollowCoastService];
}

function missionNotes(id: Activity): readonly string[] {
  switch (id) {
    case 'outer-strike': return ['Clear the scout, shield robot and vault.', 'Armor absorbs gunfire until it breaks. Bombs bypass vault armor.'];
    case 'theater-strike': return ['Clear the Gorge depot and the Table bunkers. The Millbridge yards and the guns are optional.'];
    case 'north-field-raid': return ['Clear the aircraft and fuel on the North Field apron. The Needles battery and the guns are optional.',
      'North Field is enemy ground: rearm at Gull Field or Ridge Strip.'];
    case 'valley-run': return ['Stay below the canyon rim. Above it for 3 seconds, the relay sees you and drives off.', 'Land at Ridge Strip to finish.'];
    case 'close-support': return ['Enemy groups appear at the last bend of each road and fire on the fort from 150 m.', 'The fort falls when its health runs out.'];
    case 'search': return ['Real vehicles are marked once you are within 600 m with a clear view.', 'Only marked kills score. Decoys look the same and are never marked.'];
    case 'interdiction': return ['Stop the lead three or any eight vehicles in each column.', 'Stop both columns before they reach North Field.'];
    case 'coast-escort': return ['Get the convoy to Camp Ferris and destroy the vehicles from each ambush.'];
    case 'intercept': return ['Intercept four waves of bombers. The escort drones are optional. Keep Gull Field standing.'];
    case 'supply-run': return ['Deliver supplies to five landing zones before the 18-minute deadline.',
      'Hold each landing for five seconds. The batteries are optional.'];
    default: return [];
  }
}

const goals: Record<Activity, string> = {
  'runtime-practice': 'Enter the range, destroy the relay and follow the convoy',
  flight: 'Free flight, no targets',
  range: 'Unlimited practice on the range',
  'coast-flight': 'Free flight over Hollow Coast, guns and bombs unlimited',
  starter: 'Destroy two marked ground targets',
  strike: 'Destroy all four range targets',
  crew: 'Clear the range\'s tougher targets',
  escort: 'Protect the convoy along its route',
  defense: 'Bomb the target while drones attack from behind',
  endless: 'Hold off drone waves for score',
  'rotor-strike': 'Hover and strike the valley targets',
  'outer-strike': 'Clear the scout, shield robot and vault',
  'theater-strike': 'Strike the Gorge depot and the Table bunkers',
  'north-field-raid': 'Destroy the aircraft and fuel at North Field',
  'valley-run': 'Run the Slot below the rim and catch the relay',
  'close-support': 'Hold Fort Lowen against four waves',
  search: 'Find the real vehicles among decoys',
  'coast-escort': 'Escort the convoy from Gull Field to Camp Ferris',
  interdiction: 'Stop both columns before they reach North Field',
  intercept: 'Intercept the bomber waves before they reach Gull Field',
  'supply-run': 'Land at five sites to deliver supplies',
};

/** The mission's goal in one short line, for its tile. */
export const missionGoal = (id: Activity) => goals[id];

export const phaseNames: Record<RoomPhase, string> = { briefing: 'Briefing', flying: 'In flight', debrief: 'Debrief' };

export const gameName = (code: string) => `Game ${code.slice(-4)}`;
export const gameFull = (game: GameListing) => game.players >= 2;

export const gameLabel = (game: GameListing) =>
  `${planTitle(game.plan)} · ${gameName(game.code)} · ${game.players}/2` +
  (game.phase === 'briefing' ? '' : ` · ${phaseNames[game.phase]}`) + (gameFull(game) ? ' · Full' : '');

export function roomTitle({ plan, players, listed, code }: Snapshot) {
  return `${planTitle(plan)} · ${listed ? gameName(code) : code} · ${players}/2 players`;
}

export const walletText = (profile?: Profile) => profile ? `Balance · ${profile.balance} credits` :
  'Start with a trainer and a fixed gun. Earn credits to choose your next unlock.';

export function gameDirectoryStatus({ online, requestPending, games }: ClientSession) {
  if (!online) return 'Connecting to server…';
  if (requestPending) return 'Joining game…';
  if (!games) return 'Looking for games…';
  if (!games.length) return 'No listed games yet. Ask the host to create one.';
  if (games.every(gameFull)) return 'All listed games are full.';
  return 'Choose a listed game.';
}

/** The notice, or a pending progression message, for the VR menu's detail line. */
export const statusText = ({ notice, progressMessage }: ClientSession) => notice || progressMessage || '';

/**
 * Whether the host can launch: the crew can fly the plan, every player has a seat, and every player other than the
 * host is ready. Launching is the host's own ready.
 */
export function crewReady({ seats, players, issue, host }: Snapshot, playerId = host) {
  const seated = seats.filter((seat) => seat.occupant);
  return !issue && players > 0 && seated.length === players && seated.every((seat) => seat.ready || seat.occupant === playerId);
}

const ownedUnlocks = ({ profile }: ClientSession): Unlock[] => profile?.owned ?? [];
const ownCleared = ({ profile }: ClientSession) => clearedMissions(profile);

/** Whether this player opened the mission themselves, rather than through a crewmate. */
export const ownsMission = (session: ClientSession, id: Activity) =>
  session.snapshot?.mode !== 'arcade' || missionOpen(id, ownCleared(session));
const sharedSuffix = ' · Shared by your crewmate';

/**
 * The unlocks this player can see the crew holding: their own, plus whatever the plan and any suggestion already
 * use, since the server only accepts those when someone in the room has unlocked them.
 */
export function crewUnlocksSeen(session: ClientSession): Unlock[] {
  const { snapshot } = session;
  return union([ownedUnlocks(session), snapshot ? planUnlocks(snapshot.plan) : [],
    snapshot?.suggestion ? planUnlocks(snapshot.suggestion.plan) : []]);
}

/** The local player's own suggestion, if one is waiting for the host. */
const ownSuggestion = ({ snapshot, playerId }: ClientSession) =>
  snapshot?.suggestion && snapshot.suggestion.by === playerId ? snapshot.suggestion.plan : undefined;

/** The mission choice that is selected: the plan for the host, or the guest's own pending suggestion. */
export function selectedMission(session: ClientSession): Activity | undefined {
  const plan = session.hosting ? session.snapshot?.plan : ownSuggestion(session) ?? session.snapshot?.plan;
  return plan?.mission;
}

/**
 * The plan to send when this player picks a mission. The host changes the plan; a guest suggests one built from
 * their own unlocks, or withdraws their suggestion by picking the current mission. Undefined means withdraw.
 */
export function missionRequest(session: ClientSession, choice: Activity): FlightPlan | undefined {
  const { plan, mode } = session.snapshot!;
  if (session.hosting) return withMission(plan, choice, mode, crewUnlocksSeen(session));
  if (plan.mission === choice) return undefined;
  return withMission(plan, choice, mode, ownedUnlocks(session));
}

/** What the crew is flying through a crewmate's unlocks, for the briefing. */
export function sharedSummary(session: ClientSession): string | undefined {
  const { snapshot } = session;
  if (snapshot?.mode !== 'arcade') return undefined;
  const owned = ownedUnlocks(session);
  const { plan } = snapshot;
  // The aircraft this player flies: the shared two-seater, the host's lead, or a guest's own single-seater.
  const flown = sharedCrew(plan) || session.hosting ? plan.aircraft.slice(0, 1) : plan.aircraft.slice(1);
  const shared = [
    ownsMission(session, plan.mission) ? undefined : mission(plan.mission).label,
    ...[...new Set(flown)].filter((archetype) => !ownsAircraft(archetype, owned))
      .map((archetype) => aircraftDefinitions[archetype].name),
  ].filter(Boolean);
  return shared.length ? `Shared by your crewmate · ${shared.join(' · ')}` : undefined;
}

/** A guest's suggestion as the host sees it, or as the guest who made it sees it. */
export function suggestionText(session: ClientSession): string | undefined {
  const suggestion = session.snapshot?.suggestion;
  if (!suggestion || session.snapshot?.phase !== 'briefing') return undefined;
  if (suggestion.by === session.playerId) return `Suggested to the host · ${planTitle(suggestion.plan)}`;
  if (!session.hosting) return undefined;
  const shared = ownsMission(session, suggestion.plan.mission) ? '' : sharedSuffix;
  return `Your crewmate suggests ${planSummary(suggestion.plan)}${shared}`;
}

export function unlockChoices({ profile, online }: ClientSession): LobbyChoice<Unlock>[] {
  return (Object.keys(unlocks) as Unlock[]).map((id) => {
    const unlock = unlocks[id];
    const owned = Boolean(profile?.owned.includes(id));
    return {
      id,
      label: `${unlock.branch} · ${unlock.name} · ${owned ? 'Owned' : unlock.cost}`,
      enabled: online && Boolean(profile) && !owned && profile!.balance >= unlock.cost,
    };
  });
}

/** The personal debrief for an arcade run, or undefined outside one. */
export function earningsSummary(snapshot: Snapshot | undefined, earnings: Earnings | undefined) {
  if (snapshot?.mode !== 'arcade' || !snapshot.strike) return undefined;
  const { rewards } = mission(snapshot.plan.mission);
  if (!rewards.length) return 'Unscored practice';
  const earned = earnings?.room === snapshot.code && earnings.run === snapshot.strike.run ? earnings.earnings : emptyEarnings();
  const { activity, theater, defense, complete } = snapshot.strike;
  const outcome = complete ? 'Mission complete' : theater?.failed ? (activity === 'escort' ? 'Convoy lost' : 'Mission failed') : defense?.stage === 'lost' ? 'Bomber lost' :
    snapshot.phase === 'debrief' ? 'Mission ended' : 'Saved rewards';
  const lines = rewardKinds.filter((kind) => rewards.some((bucket) => bucket.kind === kind))
    .map((kind) => `${rewardNames[kind]} +${earned[kind]}`);
  return [outcome, ...lines].join(' · ');
}

/**
 * A mission's progress for its tile: the best time once completed, New when open, or what opens it. Missions
 * without scoring show nothing.
 */
export function missionProgress(profile: Profile | undefined, id: Activity): string | undefined {
  const definition = mission(id);
  const best = profile?.cleared[id];
  if (best !== undefined) return definition.rewards.some((bucket) => bucket.kind === 'time') ? `Completed · best ${formatTime(best)}` : 'Completed';
  if (!definition.rewards.length) return undefined;
  return missionOpen(id, clearedMissions(profile)) ? 'New' : `Complete ${mission(definition.after!).label} to open`;
}

/** A row heading on a place's page (ADR 66). */
export function branchHeading(branch: Branch) {
  switch (branch.kind) {
    case 'practice': return 'Practice';
    case 'start': return 'Start here';
    case 'after': return `After ${mission(branch.parent).label}`;
    case 'branch': return `${mission(branch.head).label} branch`;
  }
}

/**
 * A place card: its maps, unless the place is named after its one map, and how far the player has got, e.g.
 * "Starter Island and Outer Island · 2 of 8 completed".
 */
export function placeDetail(profile: Profile | undefined, place: PlaceId, ids: readonly Activity[], arcade: boolean) {
  const labels = places[place].maps.map((id) => maps[id].label);
  const where = labels.length > 1 || labels[0] !== places[place].label ? `${labels.join(' and ')} · ` : '';
  if (!arcade) return `${where}${ids.length} missions`;
  const done = ids.filter((id) => profile?.cleared[id] !== undefined).length;
  return `${where}${done} of ${ids.length} completed`;
}

/** What opens a locked place: the first of its missions that opens from another place. */
export function placeLocked(profile: Profile | undefined, ids: readonly Activity[]) {
  const entry = ids.find((id) => {
    const after = mission(id).after;
    return after && missionPlace(after) !== missionPlace(id);
  }) ?? ids[0];
  return missionProgress(profile, entry) ?? 'Locked';
}

/** The host may end a mission that is still flying. */
export const canEndMission = ({ snapshot, hosting }: ClientSession) => Boolean(hosting && snapshot?.strike && snapshot.phase === 'flying');

export const isHost = ({ hosting }: ClientSession) => hosting;
