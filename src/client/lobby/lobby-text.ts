import { aircraftDefinitions, type Archetype } from '../../shared/aircraft.ts';
import { maps } from '../../shared/maps.ts';
import { mission, sortieCatalog } from '../../shared/missions/catalog.ts';
import { defenseIntensities, defenseIntensityHelp, type DefenseIntensity } from '../../shared/missions/defense.ts';
import { outerArmorHelp } from '../../shared/missions/outer-island.ts';
import {
  aircraftOptions, aircraftSlots, crewUnlocks, ownedSorties, ownsAircraft, ownsSortie, planUnlocks, slotNames, withMission,
  type FlightPlan,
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
    plan.assistedCrew && 'Assisted Crew'].filter(Boolean).join(' · ');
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

/** Seats with their crew position, who holds them and, in the briefing, who is ready. */
export function seatChoices(snapshot: Snapshot, profile: Profile | undefined, playerId: string | undefined): LobbyChoice<string>[] {
  const { plan, seats, mode, phase } = snapshot;
  return seats.map((seat) => {
    const slot = aircraftSlots.indexOf(seat.aircraftId as typeof aircraftSlots[number]);
    const definition = aircraftDefinitions[plan.aircraft[slot] ?? plan.aircraft[0]];
    const station = definition.stations.find((entry) => entry.role === seat.role)!;
    const prefix = plan.aircraft.length > 1 ? `${slotNames[aircraftSlots[slot]]} · ` : '';
    const name = definition.gunner && station.role === 'observer' && plan.mission !== 'flight' ? 'Gunner' : station.label;
    const holder = seat.occupant === playerId ? ' · Your seat' : seat.occupant ? ' · Occupied' : '';
    const ready = phase === 'briefing' && seat.ready ? ' · Ready' : '';
    return {
      id: seat.id,
      label: prefix + name + holder + ready,
      enabled: !seat.occupant && !(mode === 'arcade' && !profile),
    };
  });
}

/** Whether every player has a seat and is ready, and the crew can fly the plan, so the host can launch. */
export function crewReady({ seats, players, issue }: Snapshot) {
  return !issue && players > 0 && seats.filter((seat) => seat.occupant && seat.ready).length === players;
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
 * Missions this player can choose or suggest: owned sorties in arcade, every mission in sandbox. A sortie the crew is
 * flying through a crewmate's unlock stays listed so both players see it.
 */
export function missionChoices(session: ClientSession): LobbyChoice<Activity | Sortie>[] {
  const mode = session.snapshot?.mode ?? 'sandbox';
  if (mode === 'arcade') {
    const owned = ownedUnlocks(session);
    const choices: LobbyChoice<Activity | Sortie>[] = ownedSorties(owned).map((id) => ({ id, label: sortieNames[id], enabled: true }));
    for (const plan of [session.snapshot?.plan, session.snapshot?.suggestion?.plan]) {
      const sortie = plan?.sortie;
      if (sortie && !ownsSortie(sortie, owned) && !choices.some(({ id }) => id === sortie)) {
        choices.push({ id: sortie, label: sortieNames[sortie] + sharedSuffix, enabled: true });
      }
    }
    return choices;
  }
  return activities.map((id) => ({ id, label: mission(id).label, enabled: true }));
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

/** Whether this player may change a crew position's aircraft: the host always, a guest where the host has no seat. */
export function aircraftEditable(session: ClientSession, slot: number) {
  const { snapshot, playerId } = session;
  if (!snapshot || snapshot.phase !== 'briefing') return false;
  if (session.hosting) return true;
  return !snapshot.seats.some((seat) => seat.aircraftId === aircraftSlots[slot] && seat.occupant && seat.occupant !== playerId);
}

/**
 * Aircraft for one crew position: this player's own compatible aircraft, plus the current one if a crewmate offered
 * it. The second position can be left empty when the mission allows two aircraft.
 */
export function aircraftChoices(session: ClientSession, slot: number): LobbyChoice<Archetype | 'none'>[] {
  const snapshot = session.snapshot;
  if (!snapshot) return [];
  const { plan, mode } = snapshot;
  if (slot >= mission(plan.mission).maxAircraft) return [];
  const owned = ownedUnlocks(session);
  const options: LobbyChoice<Archetype | 'none'>[] = aircraftOptions(plan, mode, owned)
    .map((id) => ({ id, label: aircraftDefinitions[id].name, enabled: true }));
  const current = plan.aircraft[slot];
  if (current && !options.some(({ id }) => id === current)) {
    options.push({ id: current, label: aircraftDefinitions[current].name + sharedSuffix, enabled: true });
  }
  return slot === 0 ? options : [{ id: 'none' as const, label: 'None', enabled: true }, ...options];
}

/** What the crew is flying through a crewmate's unlocks, for the briefing. */
export function sharedSummary(session: ClientSession): string | undefined {
  const { snapshot } = session;
  if (snapshot?.mode !== 'arcade') return undefined;
  const owned = ownedUnlocks(session);
  const { plan } = snapshot;
  const shared = [
    plan.sortie && !ownsSortie(plan.sortie, owned) ? sortieNames[plan.sortie] : undefined,
    ...[...new Set(plan.aircraft)].filter((archetype) => !ownsAircraft(archetype, owned))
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
