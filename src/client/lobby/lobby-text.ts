import { aircraftDefinitions } from '../../shared/aircraft.ts';
import { layouts, type Layout } from '../../shared/layouts.ts';
import { sortieCatalog } from '../../shared/missions/catalog.ts';
import { emptyEarnings, sorties, unlocks, type Profile, type Sortie, type Unlock } from '../../shared/progression.ts';
import type { GameListing, Snapshot } from '../../shared/protocol.ts';
import type { Activity } from '../../shared/strike.ts';
import type { ClientSession, Earnings } from '../session.ts';
import { activityLabels } from '../settings.ts';

/** A lobby button shared by the desktop page and the VR menu. */
export interface LobbyChoice<T extends string> {
  readonly id: T;
  readonly label: string;
  readonly enabled: boolean;
}

export const sortieNames = Object.fromEntries(sorties.map((id) => [id, sortieCatalog[id].label])) as Record<Sortie, string>;

export const activityTitle = (layout: Layout, activity: Activity, sortie?: Sortie) =>
  sortie ? sortieNames[sortie] : activity === 'flight' ? layouts[layout].label : activityLabels[activity];

export const gameName = (code: string) => `Game ${code.slice(-4)}`;

export const gameLabel = (game: GameListing) =>
  `${activityTitle(game.layout, game.activity, game.sortie)} · ${gameName(game.code)} · ${game.players}/2` +
  (game.players >= 2 ? ' · Full' : '');

export const gameFull = (game: GameListing) => game.players >= 2;

export function roomTitle({ layout, players, strike, sortie, listed, code }: Snapshot) {
  return `${activityTitle(layout, strike?.activity ?? 'flight', sortie?.id)} · ${listed ? gameName(code) : code} · ${players}/2 players`;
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

export function seatChoices(snapshot: Snapshot, profile?: Profile): LobbyChoice<string>[] {
  return snapshot.seats.map((seat) => {
    const aircraft = snapshot.aircraft.find((entry) => entry.id === seat.aircraftId)!;
    const station = aircraftDefinitions[aircraft.archetype].stations.find((entry) => entry.role === seat.role)!;
    const color = snapshot.layout === 'separate' ? (aircraft.id === 'blue' ? 'Blue · ' : 'Orange · ') : '';
    const name = aircraft.crew && station.role === 'observer' ? 'Gunner' : station.label;
    return {
      id: seat.id,
      label: color + name + (seat.occupant ? ' · Occupied' : ''),
      enabled: !seat.occupant && !(snapshot.sortie && !profile),
    };
  });
}

/** Sorties this profile owns. The starter sortie is always available. */
export function sortieChoices({ profile, online, requestPending }: ClientSession): LobbyChoice<Sortie>[] {
  return sorties.filter((sortie) => sortie === 'starter' || profile?.owned.includes(sortie))
    .map((sortie) => ({ id: sortie, label: sortieNames[sortie], enabled: online && !requestPending }));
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

/** The personal debrief for a scored sortie, or undefined outside one. */
export function earningsSummary(snapshot: Snapshot | undefined, earnings: Earnings | undefined) {
  if (!snapshot?.sortie || !snapshot.strike) return undefined;
  const earned = earnings?.room === snapshot.code && earnings.run === snapshot.strike.run ? earnings.earnings : emptyEarnings();
  const outcome = snapshot.strike.complete ? 'Mission complete' : snapshot.sortie.ended ? 'Sortie ended' : 'Saved rewards';
  return `${outcome} · Targets +${earned.targets} · Objectives +${earned.objectives} · Completion +${earned.completion}`;
}

/** The room host may end a scored sortie that is still running. */
export const canEndSortie = ({ snapshot, playerId }: ClientSession) =>
  Boolean(snapshot?.sortie && snapshot.strike && snapshot.strike.owner === playerId && !snapshot.sortie.ended);

export const isHost = ({ snapshot, playerId }: ClientSession) => Boolean(snapshot?.strike && snapshot.strike.owner === playerId);
