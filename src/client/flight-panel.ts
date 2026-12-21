import { copyRunStats } from './copy-run-stats.ts';
import { runSummaryLines } from './run-summary-text.ts';
import { rotateVector } from '../shared/flight-math.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import type { SeatCapabilities } from './seat-context.ts';
import { dropAvailable, switchVisible, type CockpitAction, type SeatControls } from './cockpit-actions.ts';
import { CrewMenu, type CrewMenuActions } from './cockpit-menu.ts';
import { element } from './dom.ts';
import {
  aircraftStatus, controlGuide, dropLabel, gunnerLesson, holdLabel, showsStrikePanel, stationTitle, strikeProgress, telemetry, waypointText,
  weaponStatus,
} from './flight-text.ts';
import { distanceLabel, waypointBearing, type MapWaypoint } from './map-model.ts';
import type { FrameTiming } from './frame-timing.ts';
import type { CockpitInput } from './input.ts';
import type { MenuTile } from './lobby/lobby-menu.ts';
import { earningsSummary } from './lobby/lobby-text.ts';
import type { ClientSession } from './session.ts';
import { comfortRows, sliders, type CockpitSettings, type ComfortRow, type Store } from './settings.ts';

export interface FlightPanelActions extends Omit<CrewMenuActions, 'changed'> {
  advanceLesson(): void;
  dismissLesson(): void;
}

const formatted = (number: number) => number.toFixed(2);

/** The desktop panel shown while seated, including Controls and comfort and Diagnostics. */
export class FlightPanel {
  private readonly session: ClientSession;
  private readonly controls: SeatControls;
  private readonly settings: Store<CockpitSettings>;
  /** The crew screen's menu, drawn here as buttons so desktop and VR offer the same choices. */
  private readonly crew: CrewMenu;
  private crewLayout = '';
  private readonly crewButtons = new Map<string, HTMLButtonElement>();
  private crewTiles: MenuTile[] = [];
  private readonly comfortFields = new Map<ComfortRow, HTMLInputElement | HTMLSelectElement>();
  private mapOverlay = false;
  /** The moving map's redraw timing, for Diagnostics. */
  mapTiming?: { readonly drawMs: number; readonly draws: number; readonly unchanged: number; readonly uploads: number };
  private waypoint = '';
  private readonly bearing = { bearing: 0, turn: 0, distance: 0 };

  constructor(session: ClientSession, controls: SeatControls, settings: Store<CockpitSettings>, actions: FlightPanelActions) {
    this.session = session;
    this.controls = controls;
    this.settings = settings;
    this.crew = new CrewMenu(session, controls, settings, { ...actions, changed: () => this.renderCrew(),
      copyStats: async () => {
        const stats = session.debriefStats ?? session.lastRun;
        if (stats && await copyRunStats(stats)) session.setNotice('Run stats copied.');
      },
    }, { platform: 'desktop' });
    element('gunner-lesson-next').onclick = () => actions.advanceLesson();
    element('gunner-lesson-skip').onclick = () => actions.dismissLesson();
    for (const action of ['drop', 'hold', 'zoom'] as const) element(action).onclick = () => actions.action(action);
    element('map-mode').onclick = () => actions.action('map-mode');
    element('map-range').onclick = () => actions.action('map-range');
    element('map-close').onclick = () => actions.action('map');
    this.bindSettings();
  }

  /** One control per comfort row: a checkbox for a toggle, a list for choices and a slider otherwise. */
  private bindSettings() {
    const rows = element('comfort-rows');
    for (const row of comfortRows) {
      const id = `comfort-${row.id}`;
      const label = document.createElement('label');
      let field: HTMLInputElement | HTMLSelectElement;
      const choices = row.choices as readonly { value: unknown; label: string }[] | undefined;
      if (choices && typeof choices[0].value === 'boolean') {
        field = document.createElement('input');
        field.type = 'checkbox';
        field.onchange = () => this.settings.update({ [row.key]: (field as HTMLInputElement).checked });
        label.append(field, ` ${row.desktop}`);
        rows.append(label);
      } else {
        label.htmlFor = id;
        label.textContent = row.desktop;
        if (choices) {
          const select = field = document.createElement('select');
          for (const [index, choice] of choices.entries()) select.append(new Option(choice.label, String(index)));
          select.onchange = () => this.settings.update({ [row.key]: choices[Number(select.value)].value });
        } else {
          const slider = sliders[row.key as keyof typeof sliders];
          const range = field = document.createElement('input');
          range.type = 'range';
          range.min = String(slider.min);
          range.max = String(slider.max);
          range.step = String(slider.step);
          range.oninput = () => this.settings.update({ [row.key]: Number(range.value) });
        }
        rows.append(label, field);
      }
      field.id = id;
      this.comfortFields.set(row, field);
    }
    this.settings.subscribe(() => this.showSettings());
    this.showSettings();
  }

  /** Mirrors settings changed from the VR menus. */
  private showSettings() {
    const value = this.settings.value;
    for (const [row, field] of this.comfortFields) {
      const current = value[row.key];
      if (field instanceof HTMLSelectElement) {
        const index = (row.choices as readonly { value: unknown }[]).findIndex((choice) => choice.value === current);
        field.value = String(Math.max(0, index));
      } else if (field.type === 'checkbox') field.checked = Boolean(current);
      else field.value = String(current);
    }
    this.renderCrew();
  }

  /** The crew screen's Mission page, Center view and the gunner lesson, as buttons. */
  private renderCrew() {
    const tiles = this.crewTiles = [
      ...this.crew.sections('mission').flatMap((section) => section.tiles),
      ...this.crew.sections('comfort')[0].tiles.slice(0, 1),
      ...this.crew.sections('help').flatMap((section) => section.tiles),
    ];
    const layout = tiles.map((tile) => tile.id).join('|');
    const container = element('crew-actions');
    if (layout !== this.crewLayout) {
      this.crewLayout = layout;
      this.crewButtons.clear();
      container.replaceChildren(...tiles.map((tile) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.tile = tile.id;
        button.onclick = () => this.crewTiles.find((entry) => entry.id === tile.id)?.run?.();
        this.crewButtons.set(tile.id, button);
        return button;
      }));
    }
    for (const tile of tiles) {
      const button = this.crewButtons.get(tile.id)!;
      if (button.textContent !== tile.label) button.textContent = tile.label;
      button.title = tile.detail ?? '';
      button.disabled = !tile.run;
      button.classList.toggle('primary', Boolean(tile.primary));
      button.setAttribute('aria-pressed', String(Boolean(tile.selected)));
    }
  }

  /** Updates everything that changes with the seat, the room or a pending seat change. */
  render() {
    const { session, controls } = this;
    const { seat, station, definition, flight, capabilities } = session.seat;
    element('flight-panel').hidden = !seat;
    element('map-overlay').hidden = !seat || !this.mapOverlay;
    if (!seat) this.crew.reset();
    this.renderCrew();

    const snapshot = session.snapshot;
    element('arcade-flight').hidden = snapshot?.mode !== 'arcade';
    const summary = earningsSummary(snapshot, session.earnings);
    if (summary !== undefined) element('flight-earnings').textContent = summary;
    const stats = session.debriefStats ?? session.lastRun;
    element('flight-run-stats').textContent = stats ? runSummaryLines(stats).join(' · ') : '';
    element('flight-run-stats').hidden = !stats;
    if (!station || !definition) return;
    element('station').textContent = stationTitle(definition, station, capabilities);
    element('strike-panel').hidden = !showsStrikePanel(capabilities);
    for (const action of ['drop', 'hold', 'zoom'] as const) {
      element(action).hidden = action === 'drop' ? !dropAvailable(controls) : !switchVisible(controls, action);
    }
    element('drop').textContent = dropLabel(capabilities);
    element('hold').textContent = holdLabel(capabilities, flight);
    element('control-guide').textContent = controlGuide(capabilities, flight, snapshot?.strike);
  }

  renderLesson(seat: SeatCapabilities, step: 0 | 1 | undefined) {
    const panel = element('gunner-lesson');
    if (step === undefined && panel.contains(document.activeElement)) {
      element('scene-container').focus({ preventScroll: true });
    }
    panel.hidden = step === undefined;
    if (step === undefined) return;
    const lesson = gunnerLesson(step, seat);
    const title = element('gunner-lesson-title');
    if (title.textContent === lesson.title) return;
    title.textContent = lesson.title;
    element('gunner-lesson-detail').textContent = lesson.desktop;
    element('gunner-lesson-next').textContent = step === 0 ? 'Next' : 'Resume controls';
    element('gunner-lesson-skip').hidden = step !== 0;
  }

  /** Puts the map's canvas in the seated panel, or in the large overlay. */
  showMap(canvas: HTMLCanvasElement, overlay: boolean) {
    this.mapOverlay = overlay;
    element(overlay ? 'map-overlay-canvas' : 'flight-map').append(canvas);
    element('map-overlay').hidden = !overlay || !this.session.seat.seat;
  }

  /** The active waypoint's line, refreshed with the readouts, and the overlay's mode label. */
  showWaypoint(waypoint: MapWaypoint | undefined, x: number, z: number, heading: number, map: { northUp: boolean }) {
    const line = element('waypoint-status');
    const mode = map.northUp ? 'Track-up' : 'North-up';
    if (element('map-mode').textContent !== mode) element('map-mode').textContent = mode;
    line.hidden = !waypoint;
    if (!waypoint) return;
    const { distance, turn } = waypointBearing({ x, z }, heading, waypoint, this.bearing);
    const label = waypoint.objective ? `${waypoint.label} · ${waypoint.objective}` : waypoint.label;
    const text = waypointText(label, distanceLabel(distance), turn * 180 / Math.PI);
    if (text !== this.waypoint) line.textContent = this.waypoint = text;
  }

  setZoom(zoom: number) { element('zoom').textContent = `Scope ${zoom}×`; }

  cursor(visible: boolean, pointer: CockpitInput['pointer']) {
    const cursor = element('aim-cursor');
    cursor.hidden = !visible || !pointer.active;
    if (!cursor.hidden) {
      cursor.style.left = `${pointer.x}px`;
      cursor.style.top = `${pointer.y}px`;
    }
  }

  /** Refreshes the readouts several times a second. */
  update(flight: AircraftSnapshot, pilotPresent: boolean, hit: boolean, dropReady: boolean,
    input: CockpitInput, timing: FrameTiming, rtt: number | null, direction: string) {
    const snapshot = this.session.snapshot!;
    const { strike, tick } = snapshot;
    const seat = this.controls.capabilities;
    const status = aircraftStatus(flight, direction);
    const readout = telemetry(flight, seat.flies, input.flight.throttle, this.session.seat.airfieldWarning);
    element('telemetry').textContent = readout + (status ? `  ·  ${status}` : '');
    if (strike && (flight.weapons || flight.crew)) {
      const { bomb, bombReadyAt } = flight.weapons ?? { bomb: 0, bombReadyAt: 0 };
      element('strike-status').textContent = `${strikeProgress(strike, snapshot.phase === 'debrief')} · ${strike.score} pts`;
      element('weapon-status').textContent = weaponStatus(strike, flight, seat, tick, pilotPresent, hit, dropReady);
      element<HTMLButtonElement>('drop').disabled = strike.complete || bomb === 0 || bombReadyAt > tick ||
        (seat.payloadPilot && !dropReady);
    }
    // Refreshes assist, a lapsed confirmation and the seat offer.
    this.crew.expire();
    this.renderCrew();
    element('hold').setAttribute('aria-pressed', String(Boolean(flight.headingHold || flight.rotaryHold)));
    if (!element<HTMLDetailsElement>('diagnostics').open) return;
    const { pitch, roll, yaw, throttle } = input.flight;
    const { left, right } = input.hands;
    const forward = rotateVector(flight.orientation, 0, 0, -1);
    const heading = Math.atan2(-forward[0], -forward[2]);
    const { aero } = flight;
    element('debug').textContent = [
      `Room ${this.session.code} • ${snapshot.players}/2 • ${this.session.seat.seat!.id}`,
      `Tick ${tick} • ${Math.round(timing.fps)} fps • ${timing.frameMs.toFixed(1)} ms avg • ${timing.longestMs.toFixed(1)} ms peak • ${Math.round(rtt ?? 0)} ms RTT`,
      `Pitch ${formatted(pitch)}  Roll ${formatted(roll)}  Yaw ${formatted(yaw)}  Power ${formatted(throttle)}`,
      `L ${left.held ?? (left.tracked ? 'tracked' : '–')}  R ${right.held ?? (right.tracked ? 'tracked' : '–')}`,
      `Position ${flight.position.map(formatted).join(', ')}  Heading ${formatted(heading)}`,
      ...(aero ? [`AoA ${formatted(aero.angleOfAttack * 180 / Math.PI)}°  Load ${formatted(aero.loadFactor)} g  Vertical ${formatted(flight.velocity[1])} m/s`] : []),
      `Aim ${formatted(flight.aim.yaw)}, ${formatted(flight.aim.pitch)}  Reset ${flight.generation}`,
      ...(this.mapTiming ? [`Map ${formatted(this.mapTiming.drawMs)} ms a redraw · ${this.mapTiming.draws} redraws · ` +
        `${this.mapTiming.unchanged} unchanged · ${this.mapTiming.uploads} uploads`] : []),
    ].join('\n');
  }
}
