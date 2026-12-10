import type { RunSummary } from '../../shared/run-stats.ts';
import { runSummaryLines } from '../run-summary-text.ts';
import { aircraftDefinitions, archetypes, type Archetype } from '../../shared/aircraft.ts';
import { maps } from '../../shared/maps.ts';
import { activities, mission, missionBlocker, type Activity } from '../../shared/missions/catalog.ts';
import {
  aircraftOptions, arcadeAircraft, arcadeMissions, crewedAircraft, ownsAircraft, sharedCrew, suggestedAircraft,
} from '../../shared/missions/plan.ts';
import { missionPlace, placeBranches, placeIds, places, type PlaceId } from '../../shared/missions/places.ts';
import { unlocks } from '../../shared/progression.ts';
import type { SeatSnapshot, Snapshot } from '../../shared/protocol.ts';
import type { ClientSession } from '../session.ts';
import { comfortDetail, comfortRows, comfortStep, type CockpitSettings, type LobbyOptions, type Store } from '../settings.ts';
import {
  branchHeading, canEndMission, crewReady, crewUnlocksSeen, difficultyChoices, earningsSummary, gameDirectoryStatus, gameFull,
  gameLabel, missionBrief, missionGoal, missionProgress, missionRequest, ownsMission, phaseNames, placeDetail, placeLocked,
  planTitle, roomTitle, selectedMission,
  sharedSummary, statusText, suggestionText, unlockChoices, walletText,
} from './lobby-text.ts';

// One menu model for both lobbies. The desktop page draws it as buttons and the VR lobby as a spatial panel, so
// every page, label and rule lives here and the two can never drift apart.

/**
 * How much room a tile takes: hero for the main choices, card for pictures, tile for options, quarter for four to a row
 * with a two-line detail, small for extras.
 */
export type TileSize = 'hero' | 'card' | 'tile' | 'quarter' | 'small' | 'wide';

export interface MenuTile {
  /** Stable within a page, so focus and the VR highlight survive a redraw. */
  readonly id: string;
  readonly label: string;
  readonly detail?: string;
  readonly badge?: string;
  /** An aircraft picture to show on the tile. */
  readonly image?: Archetype;
  readonly size: TileSize;
  readonly selected?: boolean;
  readonly primary?: boolean;
  /** Undefined when the tile only informs or is unavailable; `detail` says why. */
  readonly run?: () => void;
}

export interface MenuSection {
  readonly heading?: string;
  readonly tiles: readonly MenuTile[];
}

/** A typed code. The desktop page shows a text field; the VR page shows a keypad instead. */
export type CodeEntry = 'join' | 'restore' | 'recovery';

export interface MenuView {
  readonly title: string;
  readonly detail: string;
  /** Extra lines under the title, such as the mission brief or a problem with the plan. */
  readonly notes: readonly string[];
  /** Page tabs drawn in a fixed strip under the title, such as the crew screen's pages. */
  readonly tabs?: readonly MenuTile[];
  readonly sections: readonly MenuSection[];
  readonly back?: () => void;
  readonly entry?: CodeEntry;
}

export type LobbyPage = 'home' | 'join' | 'code' | 'restore' | 'hangar' | 'settings' | 'mission' | 'aircraft' | 'seat';

export interface LobbyMenuActions {
  copyInvite(): void;
  copyStats?(summary: RunSummary): void;
  /** Navigation or an option changed: redraw and update the game-directory subscription. */
  changed(): void;
  recenter?(): void;
  exitVR?(): void;
}

export interface LobbyMenuOptions {
  platform: 'desktop' | 'vr';
  /** Start unscored Sandbox games. Only the test URL `?practice` sets it; players always start Arcade. */
  practice: boolean;
}

const hexDigits = '0123456789ABCDEF';
const codeLength: Record<'join' | 'restore', number> = { join: 10, restore: 64 };

/** The aircraft a seat belongs to, by plan order. */
const seatAircraft = (snapshot: Snapshot, seat: SeatSnapshot): Archetype => {
  const ids = [...new Set(snapshot.seats.map((entry) => entry.aircraftId))];
  return snapshot.aircraft.find((craft) => craft.id === seat.aircraftId)?.archetype ??
    snapshot.plan.aircraft[ids.indexOf(seat.aircraftId)] ?? snapshot.plan.aircraft[0];
};

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** A seat's name: Pilot, Gunner, or the station's own label outside combat. */
const roleName = (snapshot: Snapshot, seat: SeatSnapshot) => {
  const definition = aircraftDefinitions[seatAircraft(snapshot, seat)];
  const station = definition.stations.find((entry) => entry.role === seat.role) ?? definition.stations[0];
  return definition.gunner && seat.role === 'observer' && snapshot.plan.mission !== 'flight' ? 'Gunner' : station.label;
};

/**
 * Lobby navigation and the menu for the current page. Each lobby keeps its own instance, so the desktop page and the
 * headset can sit on different pages.
 */
export class LobbyMenu {
  page: LobbyPage = 'home';
  /** The place open on the Mission page, or undefined for the list of places. */
  place: PlaceId | undefined;
  typedCode = '';

  private readonly session: ClientSession;
  private readonly lobby: Store<LobbyOptions>;
  private readonly settings: Store<CockpitSettings>;
  private readonly actions: LobbyMenuActions;
  private readonly options: LobbyMenuOptions;

  constructor(session: ClientSession, lobby: Store<LobbyOptions>, settings: Store<CockpitSettings>, actions: LobbyMenuActions,
    options: LobbyMenuOptions) {
    this.session = session;
    this.lobby = lobby;
    this.settings = settings;
    this.actions = actions;
    this.options = options;
  }

  /** Showing the listed-game directory, which keeps a subscription open. */
  get browsing() { return !this.session.code && this.page === 'join'; }

  open(page: LobbyPage) {
    this.page = page;
    if (page === 'mission') this.place = undefined;
    if (page === 'code' || page === 'restore') this.typedCode = '';
    this.session.setNotice('');
    this.actions.changed();
  }

  /** Show one place's missions on the Mission page, or the list of places. */
  openPlace(place: PlaceId | undefined) {
    this.place = place;
    this.session.setNotice('');
    this.actions.changed();
  }

  /** After joining or leaving a room, start on its main page; keep browsing listed games after leaving one. */
  reset(keepBrowsing = false) {
    this.page = keepBrowsing && this.page === 'join' ? 'join' : 'home';
  }

  private get connected() { return this.session.online && !this.session.requestPending; }

  view(): MenuView {
    const { session } = this;
    const status = statusText(session);
    const inRoom = Boolean(session.code && session.snapshot);
    const roomPage = this.page === 'mission' || this.page === 'aircraft' || this.page === 'seat';
    if (roomPage && (!inRoom || session.snapshot!.phase !== 'briefing')) this.page = 'home';
    switch (this.page) {
      case 'join': return this.joinView(status);
      case 'code':
      case 'restore': return this.codeView(this.page === 'code' ? 'join' : 'restore', status);
      case 'hangar': return this.hangarView(status);
      case 'settings': return this.settingsView(status);
      case 'mission': return this.missionView(status);
      case 'aircraft': return this.aircraftView(status);
      case 'seat': return this.seatView(status);
      default: return inRoom ? this.roomView(status) : this.homeView(status);
    }
  }

  private homeView(status: string): MenuView {
    const { session } = this;
    const { practice, platform } = this.options;
    const extras: MenuTile[] = [
      { id: 'hangar', label: 'Hangar', detail: session.profile ? `${session.profile.balance} credits` : 'Unlock aircraft',
        size: 'small', run: () => this.open('hangar') },
      { id: 'settings', label: 'Settings', detail: platform === 'vr' ? 'Comfort and controls' : 'Profile and listing',
        size: 'small', run: () => this.open('settings') },
    ];
    if (platform === 'vr' && this.actions.exitVR) extras.push({ id: 'exit-vr', label: 'Exit VR', size: 'small', run: this.actions.exitVR });
    return {
      title: 'Flight Sandbox', detail: status || (session.online ? walletText(session.profile) : 'Connecting to server…'), notes: [],
      sections: [{ tiles: [
        { id: 'start', label: practice ? 'Start practice game' : 'Start game', primary: true, size: 'hero',
          detail: practice ? 'Unscored · every aircraft and mission' : 'Choose a mission, an aircraft and a seat',
          run: this.connected ? () => session.create(practice ? 'sandbox' : 'arcade', this.lobby.value.listed) : undefined },
        { id: 'join', label: 'Join game', size: 'hero', detail: 'Listed games or an invite code',
          run: session.online ? () => this.open('join') : undefined },
      ] }, { tiles: extras }],
    };
  }

  private joinView(status: string): MenuView {
    const { session } = this;
    const games: MenuTile[] = (session.games ?? []).map((game) => ({
      id: `game-${game.code}`, label: gameLabel(game), size: 'wide',
      run: this.connected && !gameFull(game) ? () => session.join(game.code, true) : undefined,
    }));
    return {
      title: 'Join game', detail: status || gameDirectoryStatus(session), notes: [], back: () => this.open('home'),
      sections: [{ tiles: games }, { tiles: [
        { id: 'invite-code', label: 'Use an invite code', size: 'small', run: () => this.open('code') },
      ] }],
    };
  }

  private codeView(kind: 'join' | 'restore', status: string): MenuView {
    const { session } = this;
    const restore = kind === 'restore';
    const length = codeLength[kind];
    const title = restore ? 'Restore flight profile' : 'Join with an invite code';
    const back = () => this.open(restore ? 'settings' : 'join');
    if (this.options.platform === 'desktop') return { title, detail: status, notes: [], sections: [], back, entry: kind };
    const type = (code: string) => {
      this.typedCode = code;
      session.setNotice('');
      this.actions.changed();
    };
    const complete = this.typedCode.length === length;
    const keys: MenuTile[] = complete ? [] :
      [...hexDigits].map((digit) => ({ id: `key-${digit}`, label: digit, size: 'small', run: () => type(this.typedCode + digit) }));
    const controls: MenuTile[] = [
      { id: 'delete', label: 'Delete', size: 'small', run: this.typedCode ? () => type(this.typedCode.slice(0, -1)) : undefined },
      { id: 'submit', label: restore ? 'Restore profile' : 'Join game', size: 'tile', primary: true,
        run: complete && this.connected ? () => {
          if (!restore) return session.join(this.typedCode);
          session.openProfile(this.typedCode.toLowerCase());
          this.open('settings');
        } : undefined },
    ];
    const shown = this.typedCode.length > 16 ? `…${this.typedCode.slice(-16)}` : this.typedCode;
    return {
      title, detail: status || `${shown || 'Type the code'} · ${this.typedCode.length}/${length}`, notes: [], back,
      sections: [{ tiles: keys }, { tiles: controls }],
    };
  }

  private hangarView(status: string): MenuView {
    const { session } = this;
    const tiles: MenuTile[] = session.profile ? unlockChoices(session).map((choice) => {
      const unlock = unlocks[choice.id];
      const owned = Boolean(session.profile?.owned.includes(choice.id));
      return {
        id: choice.id, label: unlock.name, size: 'tile', selected: owned,
        detail: `${unlock.branch} · ${owned ? 'Owned' : `${unlock.cost} credits`}`,
        run: choice.enabled ? () => session.purchase(choice.id) : undefined,
      };
    }) : [{ id: 'create-profile', label: 'Create flight profile', size: 'tile', primary: true,
      detail: 'Saves your credits and unlocks', run: session.online ? () => session.openProfile() : undefined }];
    return {
      title: 'Hangar', detail: status || walletText(session.profile), notes: [], back: () => this.open('home'),
      sections: [{ tiles }],
    };
  }

  private settingsView(status: string): MenuView {
    const { session, lobby, settings } = this;
    const { listed } = lobby.value;
    const vr = this.options.platform === 'vr';
    const general: MenuTile[] = [
      { id: 'listing', label: 'New games', detail: listed ? 'Listed under Join game' : 'Invite only', size: 'tile',
        run: () => lobby.update({ listed: !listed }) },
      { id: 'restore', label: 'Restore flight profile', detail: 'From another browser', size: 'tile',
        run: session.code ? undefined : () => this.open('restore') },
    ];
    const sections: MenuSection[] = [{ heading: 'Game', tiles: general }];
    const notes: string[] = [];
    if (vr) {
      const value = settings.value;
      const comfort: MenuTile[] = [
        { id: 'recenter', label: 'Recenter view', size: 'tile', run: this.actions.recenter },
        ...comfortRows.map((row): MenuTile => ({ id: row.id, label: row.label, detail: comfortDetail(row, value), size: 'tile',
          run: () => settings.update(comfortStep(row, settings.value)) })),
      ];
      sections.push({ heading: 'Comfort', tiles: comfort });
      notes.push('Pilot · grip the stick, squeeze trigger to fire', 'Gunner · aim with the amber grips, squeeze trigger to fire',
        'In flight · the crew screen low beside your free hand has Return to lobby');
    }
    return {
      title: 'Settings', detail: status, notes, back: () => this.open('home'), sections,
      ...(!vr && session.recoveryCode ? { entry: 'recovery' as const } : {}),
    };
  }

  /** The briefing hub, or the room page during a flight for a player who stepped out of their seat. */
  private roomView(status: string): MenuView {
    const { session } = this;
    const snapshot = session.snapshot!;
    const extras: MenuTile[] = [
      ...(snapshot.mode === 'arcade' && snapshot.phase === 'briefing' ?
        [{ id: 'hangar', label: 'Hangar', detail: session.profile ? `${session.profile.balance} credits` : undefined,
          size: 'small' as const, run: () => this.open('hangar') }] : []),
      { id: 'settings', label: 'Settings', size: 'small', run: () => this.open('settings') },
      { id: 'invite', label: snapshot.listed ? 'Copy invite link' : `Invite · ${session.code}`, size: 'small',
        run: this.actions.copyInvite },
      { id: 'leave', label: 'Leave game', size: 'small', run: () => session.leave() },
    ];
    const title = roomTitle(snapshot);
    if (snapshot.phase !== 'briefing') return this.flightView(snapshot, status, title, extras);
    const previous = session.lastRun;
    if (previous) this.addCopyStats(extras, previous);
    const notes = [...missionBrief(snapshot.plan), sharedSummary(session), suggestionText(session), snapshot.issue,
      ...(previous ? runSummaryLines(previous) : [])]
      .filter((line): line is string => Boolean(line));
    return {
      title, detail: status || (session.hosting ? 'Choose the mission and aircraft, then launch.' :
        'The host chooses the mission. Pick your aircraft or seat, then select Ready.'),
      notes, sections: [{ tiles: this.hubTiles(snapshot) }, { tiles: this.crewTiles(snapshot) }, { tiles: extras }],
    };
  }

  private hubTiles(snapshot: Snapshot): MenuTile[] {
    const { session } = this;
    const { plan } = snapshot;
    const hosting = session.hosting;
    const definition = mission(plan.mission);
    const shared = sharedCrew(plan);
    const seat = session.reservation;
    const mine = seat ? seatAircraft(snapshot, seat) : plan.aircraft[0];
    const tiles: MenuTile[] = [{
      id: 'mission', label: planTitle(plan) + (plan.intensity && plan.intensity !== 'standard' ?
        ` · ${plan.intensity === 'hard' ? 'Hard' : 'Relaxed'}` : ''),
      detail: `${maps[definition.map].label} · ${missionGoal(plan.mission)}`, size: 'card',
      badge: hosting ? 'Mission' : 'Suggest mission', run: () => this.open('mission'),
    }, {
      id: 'aircraft', label: aircraftDefinitions[shared ? plan.aircraft[0] : mine].name, image: shared ? plan.aircraft[0] : mine,
      detail: shared ? 'Two-seater · pilot and gunner' : plan.aircraft.length > 1 ? 'Single-seaters · one each' : 'Single-seater',
      size: 'card', badge: 'Aircraft',
      run: hosting || !shared ? () => this.open('aircraft') : undefined,
    }];
    if (shared) {
      tiles.push({
        id: 'seat', label: seat ? roleName(snapshot, seat) : 'Choose a seat', size: 'card', badge: 'Seat',
        detail: this.crewmateSeat(snapshot), run: session.profile || snapshot.mode === 'sandbox' ? () => this.open('seat') : undefined,
      });
    }
    return tiles;
  }

  /** Where the other player sits aboard a two-seater. */
  private crewmateSeat(snapshot: Snapshot) {
    const other = snapshot.seats.find((seat) => seat.occupant && seat.occupant !== this.session.playerId);
    if (other) return `Crewmate · ${roleName(snapshot, other)}`;
    const pilot = snapshot.seats.find((seat) => seat.role === 'pilot');
    return pilot && !pilot.occupant ? 'The autopilot flies an empty pilot seat' : 'Gunner seat open';
  }

  /** Ready for a guest, Launch for the host (launching is the host's ready), and the suggestion controls. */
  private crewTiles(snapshot: Snapshot): MenuTile[] {
    const { session } = this;
    const tiles: MenuTile[] = [];
    const suggestion = snapshot.suggestion;
    if (suggestion && session.hosting) {
      tiles.push({ id: 'accept', label: 'Accept suggestion', detail: planTitle(suggestion.plan), size: 'tile',
        run: () => session.setPlan(suggestion.plan) });
    } else if (suggestion && suggestion.by === session.playerId) {
      tiles.push({ id: 'withdraw', label: 'Withdraw suggestion', detail: planTitle(suggestion.plan), size: 'tile',
        run: () => session.suggest(null) });
    }
    const seat = session.reservation;
    if (session.hosting) {
      const ready = crewReady(snapshot, session.playerId);
      tiles.push({ id: 'launch', label: 'Launch', primary: true, size: 'hero',
        detail: ready ? (snapshot.players > 1 ? 'Your crewmate is ready' : 'Fly now') :
          snapshot.issue ? 'Choose a mission this crew can fly' : !seat ? 'Choose a seat first' : 'Waiting for your crewmate',
        run: ready ? () => session.launch() : undefined });
    } else {
      tiles.push({ id: 'ready', label: seat?.ready ? 'Ready ✓' : 'Ready', primary: !seat?.ready, size: 'hero',
        selected: Boolean(seat?.ready), detail: !seat ? 'Choose a seat first' : seat.ready ? 'Select to wait' : 'Tell the host to launch',
        run: seat ? () => session.setReady(!seat.ready) : undefined });
    }
    return tiles;
  }

  /** A player out of their seat during a flight: rejoin, and the host's mission controls. */
  private addCopyStats(tiles: MenuTile[], stats: RunSummary) {
    const { copyStats } = this.actions;
    if (copyStats) tiles.push({ id: 'copy-stats', label: 'Copy stats', size: 'small', run: () => copyStats(stats) });
  }

  private flightView(snapshot: Snapshot, status: string, title: string, extras: MenuTile[]): MenuView {
    const { session } = this;
    const seats: MenuTile[] = snapshot.seats.filter((seat) => !seat.occupant).map((seat) => ({
      id: `seat-${seat.id}`, label: `Take the ${roleName(snapshot, seat).toLowerCase()} seat`,
      detail: aircraftDefinitions[seatAircraft(snapshot, seat)].name, size: 'card', image: seatAircraft(snapshot, seat),
      run: snapshot.mode === 'arcade' && !session.profile ? undefined : () => session.claim(seat.id),
    }));
    const host: MenuTile[] = [];
    if (session.hosting) {
      // After a completed mission, the next one first (ADR 65).
      if (snapshot.next && snapshot.strike?.complete) {
        host.push({ id: 'fly-next', label: 'Fly next', detail: mission(snapshot.next).label, size: 'card', primary: true,
          run: () => session.flyNext() });
      }
      if (snapshot.strike) {
        host.push({ id: 'retry', label: 'Retry', size: 'tile', detail: snapshot.mode === 'arcade' ? snapshot.issue : undefined,
          run: snapshot.mode === 'arcade' && snapshot.issue ? undefined : () => session.restart() });
      }
      if (canEndMission(session)) host.push({ id: 'end', label: 'End mission for crew', size: 'tile', run: () => session.endMission() });
      host.push({ id: 'briefing', label: 'Back to briefing', size: 'tile', run: () => session.openBriefing() });
    }
    const earnings = earningsSummary(snapshot, session.earnings);
    const stats = snapshot.phase === 'debrief' ? session.debriefStats : session.lastRun;
    if (stats) this.addCopyStats(extras, stats);
    return {
      title, detail: status || `${phaseNames[snapshot.phase]} · ${seats.length ? 'Take a seat to rejoin the flight.' :
        'Waiting for the host to return to the briefing.'}`,
      notes: [...(earnings ? [earnings] : []), ...(stats ? runSummaryLines(stats) : [])], sections: [{ tiles: seats }, { tiles: host }, { tiles: extras }],
    };
  }

  /**
   * The Mission page (ADR 66): one card per place, with the selected mission's difficulty below. A place's page lists
   * its missions in tree order, one row per branch, with locked missions as compact previews.
   */
  private missionView(status: string): MenuView {
    const { session } = this;
    const snapshot = session.snapshot!;
    const { plan } = snapshot;
    const hosting = session.hosting;
    const arcade = snapshot.mode === 'arcade';
    const list = arcade ? arcadeMissions : activities;
    if (this.place) return this.placeView(this.place, list, status);
    const current = selectedMission(session);
    const crewMissions = snapshot.crewMissions ?? [];
    const tiles = placeIds.flatMap((place): MenuTile[] => {
      const ids = list.filter((id) => missionPlace(id) === place);
      if (!ids.length) return [];
      const open = ids.some((id) => ownsMission(session, id) || crewMissions.includes(id));
      const holds = current !== undefined && ids.includes(current);
      return [{
        id: `place-${place}`, label: places[place].label, size: 'tile', selected: holds,
        detail: open ? placeDetail(session.profile, place, ids, arcade) : placeLocked(session.profile, ids),
        badge: holds ? `Selected · ${mission(current).label}` : undefined,
        run: open ? () => this.openPlace(place) : undefined,
      }];
    });
    const sections: MenuSection[] = [{ tiles }];
    const difficulty = difficultyChoices(plan);
    if (hosting && difficulty.length) {
      const intensity = mission(plan.mission).intensity;
      sections.push({
        heading: `${planTitle(plan)} · ${intensity === 'aa' ? 'AA intensity' : intensity === 'drones' ? 'Drone intensity' :
          'Armor difficulty'}`,
        tiles: difficulty.map(({ id, label }) => {
          const [name, help] = label.split(' · ');
          return { id: `intensity-${id}`, label: name, detail: help, size: 'small', selected: plan.intensity === id,
            run: () => session.setPlan({ ...plan, intensity: id }) };
        }),
      });
    }
    sections.push({ tiles: [{ id: 'done', label: 'Done', size: 'small', primary: true, run: () => this.open('home') }] });
    return {
      title: hosting ? 'Choose a mission' : 'Suggest a mission',
      detail: status || (hosting ? 'Choose a place, then a mission. Any compatible aircraft can fly it.' :
        'The host sees your suggestion and can accept it.'),
      notes: [], back: () => this.open('home'), sections,
    };
  }

  private placeView(place: PlaceId, list: readonly Activity[], status: string): MenuView {
    const { session } = this;
    const snapshot = session.snapshot!;
    const hosting = session.hosting;
    const arcade = snapshot.mode === 'arcade';
    const current = selectedMission(session);
    const crewMissions = snapshot.crewMissions ?? [];
    const crewOwned = crewUnlocksSeen(session);
    const pick = (choice: Activity) => {
      const request = missionRequest(session, choice);
      if (hosting) {
        if (request) session.setPlan(request);
      } else session.suggest(request ?? null);
      // The host chooses a difficulty with the selected mission, on the list of places.
      if (hosting && mission(choice).intensity) this.openPlace(undefined);
      else this.open('home');
    };
    const tile = (id: Activity): MenuTile => {
      const definition = mission(id);
      const mine = ownsMission(session, id);
      const open = mine || crewMissions.includes(id);
      // A helicopter mission needs a helicopter; every other mission can be flown in the starting trainer.
      const flyable = !arcade || aircraftOptions({ mission: id, aircraft: [] }, 'arcade', crewOwned).length > 0;
      const progress = arcade ? missionProgress(session.profile, id) : undefined;
      const ready = open && flyable;
      return {
        id, label: definition.label, size: ready ? 'quarter' : 'small', selected: current === id,
        detail: !open ? progress! : !flyable ? `Needs the ${aircraftDefinitions[suggestedAircraft(id)].name} · Hangar` :
          `${missionGoal(id)}${mine ? '' : ' · Shared by your crewmate'}`,
        badge: ready ? progress : undefined,
        run: ready ? () => pick(id) : undefined,
      };
    };
    return {
      title: places[place].label,
      detail: status || (hosting ? 'Each row opens from the mission before it. Any compatible aircraft can fly it.' :
        'The host sees your suggestion and can accept it.'),
      notes: [], back: () => this.openPlace(undefined),
      sections: placeBranches(place, list).map((branch) => ({ heading: branchHeading(branch), tiles: branch.missions.map(tile) })),
    };
  }

  private aircraftView(status: string): MenuView {
    const { session } = this;
    const snapshot = session.snapshot!;
    const { plan, mode } = snapshot;
    const hosting = session.hosting;
    const owned = session.profile?.owned ?? [];
    const crew = snapshot.crewAircraft ?? [];
    const seat = session.reservation;
    const current = hosting || !seat ? plan.aircraft[0] : seatAircraft(snapshot, seat);
    const { suited } = mission(plan.mission);
    const tile = (archetype: Archetype): MenuTile => {
      const blocker = missionBlocker(plan.mission, archetype);
      const mine = mode === 'sandbox' || ownsAircraft(archetype, owned);
      const available = mine || crew.includes(archetype);
      const unlock = arcadeAircraft[archetype];
      return {
        id: archetype, label: aircraftDefinitions[archetype].name, image: archetype, size: 'card',
        selected: current === archetype, badge: suited.includes(archetype) ? 'Suited' : undefined,
        detail: blocker ? sentence(blocker) : !available && unlock ? `Hangar · ${unlocks[unlock].cost} credits` :
          mine ? crewedAircraft(archetype) ? 'Pilot and gunner' : 'One pilot' : 'Shared by your crewmate',
        run: blocker || !available ? undefined : () => {
          session.setAircraft(archetype);
          this.open('home');
        },
      };
    };
    const sections: MenuSection[] = [];
    if (hosting) sections.push({ heading: 'Two-seaters · fly together', tiles: archetypes.filter(crewedAircraft).map(tile) });
    sections.push({ heading: hosting ? 'Single-seaters · each player flies their own' : 'Your single-seater',
      tiles: archetypes.filter((archetype) => !crewedAircraft(archetype)).map(tile) });
    return {
      title: hosting ? 'Choose the aircraft' : 'Choose your aircraft',
      detail: status || (hosting ? 'A two-seater carries the whole crew. With a single-seater, your crewmate brings their own.' :
        'The host flies a single-seater, so you bring your own.'),
      notes: [], back: () => this.open('home'), sections,
    };
  }

  private seatView(status: string): MenuView {
    const { session } = this;
    const snapshot = session.snapshot!;
    const mine = session.reservation;
    const tiles = snapshot.seats.map((seat): MenuTile => {
      const yours = seat.occupant === session.playerId;
      const empty = !seat.occupant;
      return {
        id: seat.id, label: roleName(snapshot, seat), size: 'card', selected: yours,
        detail: yours ? 'Your seat' : empty ? seat.role === 'pilot' ? 'Open · the autopilot flies it empty' : 'Open' :
          mine ? 'Your crewmate · select to swap' : 'Your crewmate',
        badge: seat.ready ? 'Ready' : undefined,
        run: yours || (!empty && !mine) ? undefined : () => {
          session.claim(seat.id);
          this.open('home');
        },
      };
    });
    return {
      title: 'Choose your seat', detail: status || `${aircraftDefinitions[snapshot.plan.aircraft[0]].name} · either seat works solo`,
      notes: [], back: () => this.open('home'), sections: [{ tiles }],
    };
  }
}

