import { aircraftDefinitions, type Archetype } from '../../shared/aircraft.ts';
import { maps } from '../../shared/maps.ts';
import { mission, missionsBefore, standardMission, type Activity } from '../../shared/missions/catalog.ts';
import { missionPlace, places, type Branch, type PlaceId } from '../../shared/missions/places.ts';
import { aircraftItems, missionOpen, ownsAircraft, sharedCrew, union, withMission, type FlightPlan } from '../../shared/missions/plan.ts';
import { clearedMissions, items, type Item, type ItemKind, type ItemSeat, type Profile } from '../../shared/progression.ts';
import { challengeKey, challenges, emptyEarnings, formatTime, rewardKinds, rewardNames, type ChallengeBucket } from '../../shared/rewards.ts';
import type { GameListing, RoomPhase, Snapshot } from '../../shared/protocol.ts';
import type { Briefing, ClientSession, Earnings } from '../session.ts';

export const planTitle = ({ mission: id }: FlightPlan) => mission(id).label;

export const aircraftSummary = ({ aircraft }: FlightPlan) =>
  aircraft.map((archetype) => aircraftDefinitions[archetype].name).join(' + ');

/** The plan in one line, for players who are not choosing it. */
export function planSummary(plan: FlightPlan) {
  const definition = mission(plan.mission);
  return [planTitle(plan), maps[definition.map].label, aircraftSummary(plan)].join(' · ');
}

const hollowCoastService = 'Rearm at Gull Field or Ridge Strip. Helicopters can also use Pad Seven or Watch Hill.';

/** What saves a checkpoint besides a full rearm (ADR 96). */
const saves: Partial<Record<Activity, string>> = {
  'theater-strike': 'each cleared site', 'north-field-raid': 'each cleared site', search: 'each cleared area',
  'supply-run': 'each delivery', intercept: 'the end of each wave', interdiction: 'the first column stopped',
  'close-support': 'each beaten wave', 'coast-escort': 'each beaten ambush',
  'valley-run': 'the Slot flown unseen, the relay destroyed',
};
/** One line, because the headset's briefing has little room. A crew that shares an aircraft goes back together. */
const checkpointNote = (plan: FlightPlan) => `Checkpoints: ${saves[standardMission(plan.mission)]}, and each full rearm. ` +
  `A loss returns ${plan.aircraft.length > 1 ? 'only the pilot who went down.' : 'you to the last one, with no limit.'}`;

export function missionBrief(plan: FlightPlan): readonly string[] {
  const notes = missionNotes(plan.mission);
  const { map, theater, checkpoints } = mission(plan.mission);
  if (map !== 'hollow-coast') return notes;
  const targets = Object.entries(theater?.siteObjectives ?? {})
    .filter(([, objective]) => objective.noun && !objective.secondary)
    .map(([id, { noun }]) => `${theater!.sites[id].label} · ${noun}`);
  return [...notes, ...targets, hollowCoastService, ...(checkpoints ? [checkpointNote(plan)] : [])];
}

function missionNotes(id: Activity): readonly string[] {
  switch (id) {
    case 'first-strike': return ['One hit stops each truck. Put the nose on the first one, fire, and ease up to walk along the line.'];
    case 'line-up': return ['Turn toward the trucks early and level the wings before you shoot.',
      `Then move the nose from truck to truck with the rudder: ${rudderControls}.`];
    case 'time-on-target': return ['The grey trucks are armored and take six hits. Hold the guns on one of them for the whole pass.',
      'One hit still stops the others.'];
    case 'first-bombs': return ['One bomb takes a whole group, and one is spare. Dive at a group, put the ring on the middle and drop.',
      `To drop: ${bombControls}.`];
    case 'first-flak': return ['One flak gun guards two groups of trucks, and the map shows its reach. The gun is optional.',
      'Flak aims where you are heading, so keep turning. You get a new aircraft each time you are shot down.'];
    case 'bomb-or-rearm': return ['Seven groups, and a bomb each for the first four. Gun down the rest, or rearm.',
      'To rearm, land on the runway and stop. A full load takes ten seconds.'];
    case 'escort': return ['Gun trucks attack in three waves. A waypoint marks each wave as it sets out.',
      'The convoy circles north of the runway to the hangars. It is lost when its health runs out.'];
    case 'outer-strike': return ['Clear the scout, shield robot and vault.', 'Armor absorbs gunfire until it breaks. Bombs bypass vault armor.'];
    case 'theater-strike': return ['Clear the Gorge depot and the Table bunkers. The Millbridge yards and the guns are optional.'];
    case 'north-field-raid': return ['Clear the aircraft and fuel on the North Field apron. The Needles battery and the guns are optional.',
      'North Field is enemy ground: rearm at Gull Field or Ridge Strip.'];
    case 'valley-run': return ['Stay below the canyon rim. Above it for 3 seconds, the relay sees you and drives off.', 'Land at Ridge Strip to finish.'];
    case 'close-support': return ['Stop each wave on the road. Trucks fire on the fort from 150 m.',
      'The fort is repaired after each wave, and the next one waits until you fly over the fort. Rearm first if you need to.'];
    case 'search': return ['Real vehicles are marked once you are within 600 m with a clear view.', 'Only marked kills score. Decoys look the same and are never marked.'];
    case 'interdiction': return ['Stop the lead three or any eight vehicles in each column.', 'Stop both columns before they reach North Field.'];
    case 'coast-escort': return ['Get the convoy to Camp Ferris and destroy the vehicles from each ambush.',
      'The convoy is repaired after each ambush you beat.'];
    case 'intercept': return ['Intercept four waves of bombers. The escort drones are optional. Keep Gull Field standing.'];
    case 'supply-run': return ['Deliver supplies to five landing zones, in order.',
      'Hold each landing for five seconds. The batteries are optional.'];
    case 'veteran-theater-strike': return ['Clear the armored trucks in the Gorge and the Table bunkers. The Millbridge yards and the guns are optional.',
      'Heavy flak on the Table reaches 1,100 m.', bunkerNote, ...veteranNotes];
    case 'veteran-north-field-raid': return ['Clear the North Field apron. The Needles battery and the guns are optional.',
      'Heavy flak north of the runway reaches 1,100 m.', bunkerNote, ...veteranNotes];
    case 'veteran-valley-run': return ['Stay below the canyon rim. Above it for 3 seconds, the relay drives off, and heavy flak on the mesa can reach you.',
      'Land at Ridge Strip to finish.', bunkerNote, ...veteranNotes];
    case 'veteran-close-support': return ['Armored trucks lead each group and fire on the fort from 150 m. Heavy flak behind Hook Gully reaches 1,100 m.',
      'The fort is repaired after each wave, and the next one waits until you fly over the fort. Rearm first if you need to.', ...veteranNotes];
    case 'veteran-search': return ['One vehicle in five is real. Each is marked once you are within 600 m with a clear view.',
      'Heavy flak north of the Needles reaches 1,100 m.', ...veteranNotes];
    case 'veteran-coast-escort': return ['Get the convoy to Camp Ferris. It is repaired after each ambush you beat.',
      'Heavy flak over the plain reaches 1,100 m.', ...veteranNotes];
    case 'veteran-interdiction': return ['Stop the lead three or any eight vehicles in each column. The lead three are armored.',
      'Heavy flak by the covered bridge reaches 1,100 m.', ...veteranNotes];
    case 'veteran-intercept': return ['Intercept four waves of four bombers. One whole wave loses Gull Field.',
      'Heavy flak beside Kite Pass reaches 1,100 m.', ...veteranNotes];
    case 'veteran-supply-run': return ['Deliver supplies to five landing zones, in order.',
      'Heavy flak above the Gorge reaches the bench: deal with it before you land.', ...veteranNotes];
    default: return [];
  }
}

/** Every way to do it, because a briefing is read before the crew puts on a headset. */
const rudderControls = 'the thumbstick on your throttle hand, or Q and E';
const bombControls = 'the trigger on your throttle hand, or B';

/** What is different about every Veteran mission (ADR 64). */
const veteranNotes = ['Some guns move, and some stay off the map until they fire.'];
const bunkerNote = 'A hardened bunker takes two bombs or missiles.';

const goals: Record<Activity, string> = {
  'runtime-practice': 'Enter the range, destroy the relay and follow the convoy',
  flight: 'Free flight, no targets',
  range: 'Unlimited practice on the range',
  'coast-flight': 'Free flight over Hollow Coast, guns and bombs unlimited',
  'first-strike': 'Shoot a line of trucks, one hit each',
  'line-up': 'Line up on a cluster and use the rudder',
  'time-on-target': 'Hold your fire on armored trucks',
  'first-bombs': 'Drop one bomb on each tight group',
  'first-flak': 'Hit two groups of trucks under a flak gun',
  'bomb-or-rearm': 'Seven groups, four bombs, one runway',
  strike: 'Destroy all four range targets',
  crew: 'Clear the range\'s tougher targets',
  escort: 'Protect the convoy from three waves of gun trucks',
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
  'veteran-theater-strike': 'Strike the Gorge trucks and the Table under heavy flak',
  'veteran-north-field-raid': 'Raid North Field under heavy flak',
  'veteran-valley-run': 'Run the Slot with heavy flak above the rim',
  'veteran-close-support': 'Hold Fort Lowen against armored columns',
  'veteran-search': 'Find the one real vehicle in five',
  'veteran-coast-escort': 'Escort the convoy past roadside guns',
  'veteran-interdiction': 'Stop two armored columns under heavy flak',
  'veteran-intercept': 'Stop bigger bomber waves over enemy guns',
  'veteran-supply-run': 'Clear the guns, then land at five sites',
};

/** The mission's goal in one short line, for its tile. */
export const missionGoal = (id: Activity) => goals[id];

export const phaseNames: Record<RoomPhase, string> = { briefing: 'Briefing', flying: 'In flight', debrief: 'Debrief' };

export const gameName = (code: string) => `Game ${code.slice(-4)}`;
export const gameFull = (game: GameListing) => game.players >= 2;

export const gameLabel = (game: GameListing) =>
  `${planTitle(game.plan)} · ${gameName(game.code)} · ${game.players}/2` +
  (game.phase === 'briefing' ? '' : ` · ${phaseNames[game.phase]}`) + (gameFull(game) ? ' · Full' : '');

export function roomTitle({ plan, players, listed, code }: Snapshot, solo: boolean) {
  if (solo) return planTitle(plan);
  return `${planTitle(plan)} · ${listed ? gameName(code) : code} · ${players}/2 players`;
}

export const walletText = (profile?: Profile) => profile ? `Balance · ${profile.balance} credits` :
  'Start with a Trainer and its gun. Missions pay credits, and the Hangar shop is where you spend them.';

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
export function crewReady({ seats, players, issue, buyers, host }: Briefing, playerId = host) {
  const seated = seats.filter((seat) => seat.occupant);
  return !issue && !buyers && players > 0 && seated.length === players && seated.every((seat) => seat.ready || seat.occupant === playerId);
}

const ownItems = ({ profile }: ClientSession): Item[] => profile?.owned ?? [];
const ownCleared = ({ profile }: ClientSession) => clearedMissions(profile);

/** Whether this player opened the mission themselves, rather than through a crewmate. */
export const ownsMission = (session: ClientSession, id: Activity) =>
  (session.snapshot?.mode ?? session.mode) !== 'arcade' || missionOpen(id, ownCleared(session));
const sharedSuffix = ' · Shared by your crewmate';

/**
 * The items this player can see the crew holding: their own, plus the crew's aircraft. An Arcade briefing lists
 * those; the plan's own aircraft may belong to someone who has left, so it counts only without that list.
 */
export function crewItemsSeen(session: ClientSession): Item[] {
  const { snapshot } = session;
  return union([ownItems(session), aircraftItems(snapshot?.crewAircraft ?? snapshot?.plan.aircraft ?? [])]);
}

/** The local player's own suggestion, if one is waiting for the host. */
const ownSuggestion = ({ snapshot, playerId }: ClientSession) =>
  snapshot?.suggestion && snapshot.suggestion.by === playerId ? snapshot.suggestion.plan : undefined;

/** The mission choice that is selected: the plan for the host, or the guest's own pending suggestion. */
export function selectedMission(session: ClientSession): Activity | undefined {
  const plan = session.hosting ? session.briefing?.plan : ownSuggestion(session) ?? session.briefing?.plan;
  return plan?.mission;
}

/**
 * The plan to send when this player picks a mission, which keeps the crew's aircraft when it can. The host changes
 * the plan; a guest suggests one, or withdraws their suggestion by picking the current mission. Undefined means withdraw.
 */
export function missionRequest(session: ClientSession, choice: Activity): FlightPlan | undefined {
  const { plan, mode } = session.snapshot ?? session.briefing!;
  if (!session.hosting && plan.mission === choice) return undefined;
  return withMission(plan, choice, mode, ownItems(session), crewItemsSeen(session));
}

/** What a pilot must buy before the launch (ADR 90). */
export function purchaseText({ briefing, self }: ClientSession): string | undefined {
  if (!briefing?.buyers) return undefined;
  const { teaches } = mission(briefing.plan.mission);
  if (!teaches) return undefined;
  const { name, cost } = items[teaches];
  return briefing.buyers.includes(self!) ? `Buy ${name} in the Hangar shop first · ${cost} credits` :
    `Your crewmate needs to buy ${name} in the Hangar shop first`;
}

/** What the crew is flying through a crewmate's unlocks, for the briefing. */
export function sharedSummary(session: ClientSession): string | undefined {
  const { snapshot } = session;
  // Alone, everything is the player's own.
  if (snapshot?.mode !== 'arcade') return undefined;
  const owned = ownItems(session);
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
  // What accepting would fly: the host may have changed aircraft since the suggestion.
  return `Your crewmate suggests ${planSummary(missionRequest(session, suggestion.plan.mission)!)}${shared}`;
}

/** The Hangar shop's pages: who owns each kind of item, and when it applies (ADR 64). */
export const shopPages = [
  { id: 'aircraft', label: 'Aircraft', detail: 'Either player can bring one', groups: [
    { heading: 'Aircraft · either player can bring one', seat: 'crew', kinds: ['aircraft'] },
  ] },
  { id: 'pilot', label: 'Pilot', detail: 'Yours when you fly', groups: [
    { heading: 'Weapons · for the aircraft you fly', seat: 'pilot', kinds: ['weapon'] },
    { heading: 'Upgrades · each for one aircraft, whenever you fly it', seat: 'pilot', kinds: ['upgrade'] },
  ] },
  { id: 'gunner', label: 'Gunner', detail: 'Yours when you take the gun', groups: [
    { heading: 'Weapons · at every station built for them', seat: 'gunner', kinds: ['tool'] },
    { heading: 'Upgrades · at every station', seat: 'gunner', kinds: ['upgrade'] },
  ] },
] as const satisfies readonly { id: string; label: string; detail: string;
  groups: readonly { heading: string; seat: ItemSeat; kinds: readonly ItemKind[] }[] }[];
export type ShopPage = typeof shopPages[number]['id'];

/** An aircraft's name in one word: Kestrel, Portside, Lantern. */
const shortName = (archetype: Archetype) => aircraftDefinitions[archetype].name.split(' ')[0];

export interface ShopItem {
  readonly id: Item;
  readonly name: string;
  readonly line: string;
  /** The price, or Owned. */
  readonly tag: string;
  readonly owned: boolean;
  /** The player can buy it now. */
  readonly affordable: boolean;
}

/** A seat's items of these kinds, in Hangar order, as this player's shop shows them. */
export function shopItems({ profile, online }: ClientSession, seat: ItemSeat, kinds: readonly ItemKind[]): ShopItem[] {
  return (Object.keys(items) as Item[]).filter((id) => items[id].seat === seat && kinds.includes(items[id].kind)).map((id) => {
    const item = items[id];
    const { name, cost } = item;
    // A pilot upgrade names the aircraft it is for, by the first word players know it by.
    const line = 'aircraft' in item ? `${shortName(item.aircraft)} · ${item.line}` : item.line;
    const owned = Boolean(profile?.owned.includes(id));
    return { id, name, line, owned, tag: owned ? 'Owned' : `${cost} credits`,
      affordable: online && Boolean(profile) && !owned && profile!.balance >= cost };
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

const challengeDone = (profile: Profile | undefined, id: Activity, { id: name }: ChallengeBucket) =>
  Boolean(profile?.challenges?.includes(challengeKey(id, name)));

/** The mission's challenges for the briefing, with a tick on those this player has done. */
export function challengeBrief(profile: Profile | undefined, id: Activity) {
  const list = challenges(mission(id).rewards);
  if (!list.length) return undefined;
  return `Challenges, ${list[0].credits} credits each · ${list.map((entry) =>
    `${challengeDone(profile, id, entry) ? '✓ ' : ''}${entry.label}`).join(' · ')}`;
}

/** The debrief's challenges, one line each, with what this run paid. Empty outside a scored arcade run. */
export function challengeLines(snapshot: Snapshot | undefined, profile: Profile | undefined, earnings: Earnings | undefined): string[] {
  if (snapshot?.mode !== 'arcade' || !snapshot.strike) return [];
  const { mission: id } = snapshot.plan;
  const paid = earnings?.room === snapshot.code && earnings.run === snapshot.strike.run ? earnings.challenges : [];
  return challenges(mission(id).rewards).map((entry) => {
    if (paid.includes(challengeKey(id, entry.id))) return `✓ ${entry.label} · +${entry.credits} credits`;
    return challengeDone(profile, id, entry) ? `✓ ${entry.label} · done in an earlier run` : `○ ${entry.label} · worth ${entry.credits} credits`;
  });
}

const missionNames = (ids: readonly Activity[]) => ids.map((id) => mission(id).label).join(' and ');

/**
 * A mission's progress for its tile: the best time once completed, New when open, or what opens it, with the challenges
 * done out of the total. Missions
 * without scoring show nothing.
 */
export function missionProgress(profile: Profile | undefined, id: Activity): string | undefined {
  const definition = mission(id);
  const best = profile?.cleared[id];
  const list = challenges(definition.rewards);
  const done = list.filter((entry) => challengeDone(profile, id, entry)).length;
  const count = list.length ? ` · ${done}/${list.length} challenges` : '';
  if (best !== undefined) return `${list.some(({ rule }) => rule.kind === 'time') ? formatTime(best) : 'Done'}${count}`;
  if (!definition.rewards.length) return undefined;
  return missionOpen(id, clearedMissions(profile)) ? `New${count}` : `Complete ${missionNames(missionsBefore(id))} to open`;
}

/** A row heading on a place's page (ADR 66). */
export function branchHeading(branch: Branch) {
  switch (branch.kind) {
    case 'practice': return 'Practice';
    case 'lessons': return 'Training · fly these in order';
    case 'more': return 'More on the Islands';
    case 'start': return 'Start here';
    case 'after': return `After ${missionNames(branch.parents)}`;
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
  const entry = ids.find((id) => missionsBefore(id).some((before) => missionPlace(before) !== missionPlace(id))) ?? ids[0];
  return missionProgress(profile, entry) ?? 'Locked';
}

/** The host may end a mission that is still flying. */
export const canEndMission = ({ snapshot, hosting }: ClientSession) => Boolean(hosting && snapshot?.strike && snapshot.phase === 'flying');

export const isHost = ({ hosting }: ClientSession) => hosting;
