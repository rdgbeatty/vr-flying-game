import { aircraftDefinitions } from '../../shared/aircraft.ts';
import { maps } from '../../shared/maps.ts';
import { mission, sortieCatalog } from '../../shared/missions/catalog.ts';
import { defenseIntensities, defenseIntensityHelp, type DefenseIntensity } from '../../shared/missions/defense.ts';
import { outerArmorHelp } from '../../shared/missions/outer-island.ts';
import {
  crewUnlocks, ownedSorties, ownsAircraft, ownsSortie, planUnlocks, sharedCrew, withMission, type FlightPlan,
} from '../../shared/missions/plan.ts';
import { emptyEarnings, sorties, unlocks, type Profile, type Sortie, type Unlock } from '../../shared/progression.ts';
import type { GameListing, RoomPhase, Snapshot } from '../../shared/protocol.ts';
import { activities, type Activity } from '../../shared/strike.ts';
import type { ClientSession, Earnings } from '../session.ts';
import { intensityLabels } from '../settings.ts';

/** A lobby button shared by the desktop page and the VR menu. */
export interface LobbyChoice<T extends string> {
  readonly id: T;
  readonly label: string;
  readonly enabled: boolean;
}

export const sortieNames = Object.fromEntries(sorties.map((id) => [id, sortieCatalog[id].label])) as Record<Sortie, string>;

/** The sortie name in arcade, or the mission name in sandbox. */
export const planTitle = ({ mission: id, sortie }: FlightPlan) => sortie ? sortieNames[sortie] : mission(id).label;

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
  const help = intensity === 'armor' ? outerArmorHelp : defenseIntensityHelp;
  return defenseIntensities.map((id) => ({ id, label: `${intensityLabels[id]} · ${help[id]}`, enabled: true }));
}

export function missionBrief(plan: FlightPlan): readonly string[] {
  switch (plan.mission) {
    case 'outer-strike': return ['Clear the scout, shield robot and vault.', 'Arc rounds bypass shields. Bombs bypass vault armor.'];
    case 'arc-practice': return ['Fire the Arc repeater at the shield robots.', 'The robots respawn in three seconds.'];
    default: return [];
  }
}

const goals: Record<Activity, string> = {
  flight: 'Free flight, no targets',
  strike: 'Destroy the marked ground targets',
  range: 'Unlimited practice on the range',
  crew: 'Pilot and gunner clear the range together',
  escort: 'Protect the convoy along its route',
  defense: 'Bomb the target while the gunner holds off drones',
  endless: 'Hold off drone waves for score',
  'rotor-strike': 'Hover and strike the valley targets',
  'outer-strike': 'Clear the scout, shield robot and vault',
  'arc-practice': 'Arc repeater against respawning robots',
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
const sharedSuffix = ' · Shared by your crewmate';

/**
 * The unlocks this player can see the crew holding: their own, plus whatever the plan and any suggestion already
 * use, since the server only accepts those when someone in the room has unlocked them.
 */
export function crewUnlocksSeen(session: ClientSession): Unlock[] {
  const { snapshot } = session;
  return crewUnlocks([ownedUnlocks(session), snapshot ? planUnlocks(snapshot.plan) : [],
    snapshot?.suggestion ? planUnlocks(snapshot.suggestion.plan) : []]);
}

/** The local player's own suggestion, if one is waiting for the host. */
const ownSuggestion = ({ snapshot, playerId }: ClientSession) =>
  snapshot?.suggestion && snapshot.suggestion.by === playerId ? snapshot.suggestion.plan : undefined;

/** The mission choice that is selected: the plan for the host, or the guest's own pending suggestion. */
export function selectedMission(session: ClientSession): Activity | Sortie | undefined {
  const plan = session.hosting ? session.snapshot?.plan : ownSuggestion(session) ?? session.snapshot?.plan;
  return plan && (plan.sortie ?? plan.mission);
}

/**
 * The plan to send when this player picks a mission. The host changes the plan; a guest suggests one built from
 * their own unlocks, or withdraws their suggestion by picking the current mission. Undefined means withdraw.
 */
export function missionRequest(session: ClientSession, choice: Activity | Sortie): FlightPlan | undefined {
  const { plan, mode } = session.snapshot!;
  if (session.hosting) return withMission(plan, choice, mode, crewUnlocksSeen(session));
  if ((plan.sortie ?? plan.mission) === choice) return undefined;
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
    plan.sortie && !ownsSortie(plan.sortie, owned) ? sortieNames[plan.sortie] : undefined,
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
  const owned = ownedUnlocks(session);
  const shared = suggestion.plan.sortie && !ownsSortie(suggestion.plan.sortie, owned) ? sharedSuffix : '';
  return `Your crewmate suggests ${planSummary(suggestion.plan)}${shared}`;
}

/** Arcade sorties the profile owns, for the home page. */
export function sortieChoices({ profile, online, requestPending }: ClientSession): LobbyChoice<Sortie>[] {
  return ownedSorties(profile?.owned ?? []).map((id) => ({ id, label: sortieNames[id], enabled: online && !requestPending }));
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
  if (mission(snapshot.plan.mission).objective === 'range') return 'Unscored practice';
  const earned = earnings?.room === snapshot.code && earnings.run === snapshot.strike.run ? earnings.earnings : emptyEarnings();
  const { convoy, defense, complete } = snapshot.strike;
  const outcome = complete ? 'Mission complete' : convoy?.failed ? 'Convoy lost' : defense?.stage === 'lost' ? 'Bomber lost' :
    snapshot.phase === 'debrief' ? 'Sortie ended' : 'Saved rewards';
  return `${outcome} · Targets +${earned.targets} · Objectives +${earned.objectives} · Completion +${earned.completion}`;
}

/** The host may end a mission that is still flying. */
export const canEndSortie = ({ snapshot, hosting }: ClientSession) => Boolean(hosting && snapshot?.strike && snapshot.phase === 'flying');

export const isHost = ({ hosting }: ClientSession) => hosting;
