import { runSummaryLines } from './run-summary-text.ts';
import type { CockpitAction, SeatControls } from './cockpit-actions.ts';
import { switchVisible } from './cockpit-actions.ts';
import { crewHelp, enemyFieldGround, stationTitle, flightMode, serviceStatus } from './flight-text.ts';
import type { FrameTiming } from './frame-timing.ts';
import type { MenuSection, MenuTile, MenuView } from './lobby/lobby-menu.ts';
import { canEndMission } from './lobby/lobby-text.ts';
import type { ClientSession } from './session.ts';
import { nextOf, shadowChoices, comfortDetail, comfortRows, comfortStep, type CockpitSettings, type ComfortRow, type Store } from './settings.ts';

// The crew screen: every seated choice that is not a console switch, as pages of tiles. The VR cockpit draws it on a
// screen built into a side console with the lobby's tile renderer, and the desktop flight panel draws the same tiles
// as buttons, so both always offer the same choices.

export type CrewPage = 'mission' | 'comfort' | 'help' | 'performance';
export const crewPages: readonly CrewPage[] = ['mission', 'comfort', 'help', 'performance'];
const pageNames: Record<CrewPage, string> = { mission: 'Mission', comfort: 'Comfort', help: 'Help', performance: 'Performance' };

/** A destructive choice must be pressed a second time within this many milliseconds. */
export const CONFIRM_MS = 4000;

export interface CrewMenuActions {
  /** A seat action: assist, reset, restart, recenter or gunner-help. */
  action(action: CockpitAction): void;
  returnToLobby(): void;
  switchSeat(): void;
  copyStats?(): void;
  /** The page or a pending confirmation changed: redraw. */
  changed(): void;
  /** The player is leaving their seat for the lobby. */
  exiting(): boolean;
}

export interface CrewMenuOptions {
  platform: 'desktop' | 'vr';
  /** Frame timing for the Performance page. */
  timing?: Pick<FrameTiming, 'fps' | 'longestMs' | 'slowFrames' | 'targetHz'>;
  now?: () => number;
}

/** Which comfort rows a seat sees. The lobby shows them all. */
export function comfortRowsFor(seat: SeatControls['capabilities']): ComfortRow[] {
  return comfortRows.filter((row) => row.scope === 'any' || (row.scope === 'pilot' && seat.flies) ||
    (row.scope === 'turret' && seat.poweredTurret));
}

export class CrewMenu {
  page: CrewPage = 'mission';
  /** The tile waiting for its second press, and when the offer lapses. */
  private confirm?: { id: string; until: number };
  private readonly session: ClientSession;
  private readonly controls: SeatControls;
  private readonly settings: Store<CockpitSettings>;
  private readonly actions: CrewMenuActions;
  private readonly options: CrewMenuOptions;
  private readonly now: () => number;

  constructor(session: ClientSession, controls: SeatControls, settings: Store<CockpitSettings>, actions: CrewMenuActions,
    options: CrewMenuOptions) {
    this.session = session;
    this.controls = controls;
    this.settings = settings;
    this.actions = actions;
    this.options = options;
    this.now = options.now ?? (() => performance.now());
  }

  /** Drops a confirmation offer that has lapsed. Returns true when one did, so a view showing it is stale. */
  expire() {
    if (!this.confirm || this.now() < this.confirm.until) return false;
    this.confirm = undefined;
    return true;
  }

  open(page: CrewPage) {
    this.page = page;
    this.confirm = undefined;
    this.actions.changed();
  }

  /** Back to the Mission page with nothing pending, for a new seat. */
  reset() {
    this.page = 'mission';
    this.confirm = undefined;
  }

  view(): MenuView {
    const { session, controls } = this;
    const { definition, station, flight, airfieldWarning } = session.seat;
    const title = definition && station ? stationTitle(definition, station, controls.capabilities) : 'Crew screen';
    const warning = airfieldWarning === enemyFieldGround ? airfieldWarning : '';
    const detail = warning || session.notice || (flight ? `${pageNames[this.page]} · ${flightMode(flight)}` : pageNames[this.page]);
    const tabs: MenuTile[] = crewPages.map((page) => ({
      id: `tab-${page}`, label: pageNames[page], size: 'small', selected: page === this.page, run: () => this.open(page),
    }));
    return { title, detail, notes: this.notes(this.page), tabs, sections: this.sections(this.page) };
  }

  /** Lines of text above a page's tiles. */
  notes(page: CrewPage): string[] {
    if (page === 'help') return crewHelp(this.controls.capabilities, this.session.seat.flight);
    if (page === 'mission') {
      const stats = this.session.debriefStats ?? this.session.lastRun;
      return stats ? runSummaryLines(stats) : [];
    }
    if (page !== 'performance') return [];
    const timing = this.options.timing;
    if (!timing?.fps) return ['Measuring frame time…'];
    return [`${Math.round(timing.fps)} FPS  ·  ${timing.longestMs.toFixed(1)} ms peak`,
      `${Math.round(timing.targetHz)} Hz target  ·  ${timing.slowFrames} slow frames`,
      'Browser frame timing over about one second.', 'Resolution and refresh rate change in the lobby Settings.'];
  }

  sections(page: CrewPage): MenuSection[] {
    switch (page) {
      case 'comfort': return [{ tiles: this.comfortTiles() }];
      case 'help': return this.controls.capabilities.gunner && switchVisible(this.controls, 'gunner-help') ?
        [{ tiles: [{ id: 'lesson', label: 'Gunner lesson', detail: 'Show it again', size: 'tile',
          run: () => this.actions.action('gunner-help') }] }] : [];
      case 'performance': {
        if (this.options.platform !== 'vr') return [];
        const { settings } = this;
        const shadows = shadowChoices.find(({ value }) => value === settings.value.cockpitShadows) ?? shadowChoices[0];
        return [{ tiles: [{
          id: 'fixed-foveation', label: 'Fixed foveation', size: 'tile',
          detail: settings.value.fixedFoveation ? 'On · Lower detail at edges' : 'Off · Uniform resolution',
          run: () => settings.update({ fixedFoveation: !settings.value.fixedFoveation }),
        }, {
          id: 'cockpit-shadows', label: 'Cockpit shadows', size: 'tile', detail: `${shadows.label} · ${shadows.detail}`,
          run: () => settings.update({ cockpitShadows: nextOf(shadowChoices, shadows).value }),
        }] }];
      }
      default: return this.missionSections();
    }
  }

  private missionSections(): MenuSection[] {
    const { session, controls, actions } = this;
    const { capabilities: seat, seatSwitch } = controls;
    const snapshot = session.snapshot;
    const flight = session.seat.flight;
    const sections: MenuSection[] = [];
    if (flight?.service) {
      // After service on a friendly runway, the seat that flies may move to the runway's start (ADR 61).
      const lineUp = seat.flies && session.seat.lineUp;
      sections.push({ tiles: [
        { id: 'service', label: serviceStatus(flight.service), detail: flight.service.point, size: lineUp ? 'tile' : 'wide' },
        ...(lineUp ? [{ id: 'line-up', label: 'Line up', size: 'tile' as const, primary: true,
          detail: this.options.platform === 'desktop' ? 'To the runway start · L' : 'To the runway start',
          run: () => actions.action('line-up') }] : []),
      ] });
    }
    const { seatSwap: request, alternateSeat } = session.seat;
    const switchSeat: MenuTile | undefined = seatSwitch.label ? {
      id: 'switch-seat', label: seatSwitch.label, size: 'tile',
      detail: request && request.to === session.playerId ? 'Requested by your crewmate' : alternateSeat?.occupant ? undefined : 'Assisted Crew',
      run: seatSwitch.available ? () => actions.switchSeat() : undefined,
    } : undefined;
    if (seat.flies && flight) {
      sections.push({ tiles: [
        { id: 'assist', label: 'Flight assist', detail: flight.assist ? 'On · Assist' : 'Off · Direct', size: 'tile',
          selected: flight.assist, run: () => actions.action('assist') },
        ...(flight.health === undefined ? [this.confirmed('reset', 'Reset aircraft', 'Back to the start',
          () => actions.action('reset'))] : []),
        ...(switchSeat ? [switchSeat] : []),
      ] });
    }
    const mission: MenuTile[] = [];
    if (snapshot?.strike && switchVisible(controls, 'restart')) {
      const blocked = snapshot.mode === 'arcade' ? snapshot.issue : undefined;
      mission.push(blocked ? { id: 'retry', label: 'Retry mission', detail: blocked, size: 'tile' } :
        this.confirmed('retry', 'Retry mission', 'Restart for the crew', () => actions.action('restart')));
    }
    if (canEndMission(session) && snapshot?.mode === 'arcade') {
      mission.push(this.confirmed('end', 'End mission', 'For the whole crew', () => session.endMission()));
    }
    const exiting = actions.exiting();
    const home = this.options.platform === 'vr' ? 'Return to hangar' : 'Return to lobby';
    // In VR the last one out ends the mission, and the desk is ready for another.
    const ends = this.options.platform === 'vr' && session.hosting && session.aloneAboard && snapshot?.strike && snapshot.phase === 'flying';
    mission.push(ends && !exiting ? this.confirmed('lobby', home, 'Ends the mission', () => actions.returnToLobby()) :
      { id: 'lobby', label: exiting ? 'Returning…' : home, detail: 'Leave your seat', size: 'tile',
        run: exiting ? undefined : () => actions.returnToLobby() });
    if (!seat.flies && switchSeat) mission.push(switchSeat);
    const stats = session.debriefStats ?? session.lastRun;
    if (stats && this.options.platform === 'desktop' && actions.copyStats) {
      mission.push({ id: 'copy-stats', label: 'Copy stats', size: 'tile', run: actions.copyStats });
    }
    sections.push({ tiles: mission });
    return sections;
  }

  private comfortTiles(): MenuTile[] {
    const { settings } = this;
    const value = settings.value;
    return [
      { id: 'recenter', label: 'Center view', detail: this.options.platform === 'vr' ? 'Or press B / Y' : 'Or press V',
        size: 'small', run: () => this.actions.action('recenter') },
      ...comfortRowsFor(this.controls.capabilities).map((row): MenuTile => ({
        id: row.id, label: row.label, detail: comfortDetail(row, value), size: 'small',
        run: () => settings.update(comfortStep(row, settings.value)),
      })),
    ];
  }

  /** A destructive choice: the first press asks for a second within `CONFIRM_MS`, which runs it. */
  private confirmed(id: string, label: string, detail: string, run: () => void): MenuTile {
    const pending = this.confirm?.id === id && this.now() < this.confirm.until;
    return {
      id, label: pending ? `Confirm ${label.split(' ')[0].toLowerCase()}` : label,
      detail: pending ? 'Press again to confirm' : detail, size: 'tile', primary: pending,
      run: () => {
        if (this.confirm?.id === id && this.now() < this.confirm.until) {
          this.confirm = undefined;
          run();
        } else this.confirm = { id, until: this.now() + CONFIRM_MS };
        this.actions.changed();
      },
    };
  }
}
