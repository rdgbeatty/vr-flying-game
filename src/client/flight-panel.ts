import { rotateVector } from '../shared/flight-math.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import { cockpitSwitches, switchVisible, type CockpitAction, type SeatControls } from './cockpit-actions.ts';
import { element } from './dom.ts';
import {
  controlGuide, dropLabel, gunnerLesson, holdLabel, showsStrikePanel, stationTitle, strikeProgress, telemetry, weaponStatus,
} from './flight-text.ts';
import type { FrameTiming } from './frame-timing.ts';
import type { CockpitInput } from './input.ts';
import { canEndSortie, earningsSummary } from './lobby/lobby-text.ts';
import type { ClientSession } from './session.ts';
import type { CockpitSettings, Store } from './settings.ts';

export interface FlightPanelActions {
  action(action: CockpitAction): void;
  returnToLobby(): void;
  switchSeat(): void;
  advanceLesson(): void;
  dismissLesson(): void;
}

const formatted = (number: number) => number.toFixed(2);

/** The desktop panel shown while seated, including Controls and comfort and Diagnostics. */
export class FlightPanel {
  private readonly session: ClientSession;
  private readonly controls: SeatControls;
  private readonly settings: Store<CockpitSettings>;

  constructor(session: ClientSession, controls: SeatControls, settings: Store<CockpitSettings>, actions: FlightPanelActions) {
    this.session = session;
    this.controls = controls;
    this.settings = settings;
    element('lobby-button').onclick = () => actions.returnToLobby();
    element('switch-seat').onclick = () => actions.switchSeat();
    element('end-sortie').onclick = () => session.endSortie();
    element('gunner-lesson-next').onclick = () => actions.advanceLesson();
    element('gunner-lesson-skip').onclick = () => actions.dismissLesson();
    for (const action of cockpitSwitches) element(action).onclick = () => actions.action(action);
    this.bindSettings();
  }

  private bindSettings() {
    const checkbox = (id: string, key: 'mirror' | 'largeHud' | 'rideTurret' | 'levelHorizon') => {
      const box = element<HTMLInputElement>(id);
      box.onchange = () => this.settings.update({ [key]: box.checked });
    };
    const number = (id: string, key: 'sensitivity' | 'seatHeight' | 'vrResolution' | 'vrRefresh', event: 'oninput' | 'onchange') => {
      const field = element<HTMLInputElement | HTMLSelectElement>(id);
      field[event] = () => this.settings.update({ [key]: Number(field.value) });
    };
    checkbox('mirror', 'mirror');
    checkbox('large-hud', 'largeHud');
    checkbox('ride-turret', 'rideTurret');
    checkbox('level-horizon', 'levelHorizon');
    number('sensitivity', 'sensitivity', 'oninput');
    number('seat-height', 'seatHeight', 'oninput');
    number('vr-resolution', 'vrResolution', 'onchange');
    number('vr-refresh', 'vrRefresh', 'onchange');
    this.settings.subscribe(() => this.showSettings());
    this.showSettings();
  }

  /** Mirrors settings changed from the VR menu. */
  private showSettings() {
    const value = this.settings.value;
    element<HTMLInputElement>('mirror').checked = value.mirror;
    element<HTMLInputElement>('large-hud').checked = value.largeHud;
    element<HTMLInputElement>('ride-turret').checked = value.rideTurret;
    element<HTMLInputElement>('level-horizon').checked = value.levelHorizon;
    element<HTMLInputElement>('sensitivity').value = String(value.sensitivity);
    element<HTMLInputElement>('seat-height').value = String(value.seatHeight);
    element<HTMLSelectElement>('vr-resolution').value = String(value.vrResolution);
    element<HTMLSelectElement>('vr-refresh').value = String(value.vrRefresh);
  }

  /** Updates everything that changes with the seat, the room or a pending seat change. */
  render() {
    const { session, controls } = this;
    const { seat, station, definition, flight, capabilities } = session.seat;
    element('flight-panel').hidden = !seat;
    const offer = controls.seatSwitch;
    const switchSeat = element<HTMLButtonElement>('switch-seat');
    switchSeat.hidden = !offer.label;
    switchSeat.disabled = !offer.available;
    if (offer.label) switchSeat.textContent = offer.label;

    const snapshot = session.snapshot;
    element('arcade-flight').hidden = snapshot?.mode !== 'arcade';
    const summary = earningsSummary(snapshot, session.earnings);
    if (summary !== undefined) {
      element('flight-earnings').textContent = summary;
      element('end-sortie').hidden = !canEndSortie(session);
    }
    if (!station || !definition) return;
    element('station').textContent = stationTitle(definition, station, capabilities);
    element('reset').hidden = element('assist').hidden = !capabilities.flies;
    element('strike-panel').hidden = !showsStrikePanel(capabilities);
    for (const action of ['drop', 'mark', 'cycle', 'hold', 'zoom', 'reach'] as const) {
      element(action).hidden = !switchVisible(controls, action);
    }
    element('drop').textContent = dropLabel(capabilities);
    element('hold').textContent = holdLabel(capabilities, flight);
    element('control-guide').textContent = controlGuide(capabilities, flight, snapshot?.strike);
  }

  renderLesson(available: boolean, step: 0 | 1 | undefined) {
    const panel = element('gunner-lesson');
    if (step === undefined && panel.contains(document.activeElement)) {
      element('scene-container').focus({ preventScroll: true });
    }
    element('gunner-help').hidden = !available || step !== undefined;
    panel.hidden = step === undefined;
    if (step === undefined) return;
    const lesson = gunnerLesson[step];
    const title = element('gunner-lesson-title');
    if (title.textContent === lesson.title) return;
    title.textContent = lesson.title;
    element('gunner-lesson-detail').textContent = lesson.desktop;
    element('gunner-lesson-next').textContent = step === 0 ? 'Next' : 'Resume controls';
    element('gunner-lesson-skip').hidden = step !== 0;
  }

  setZoom(zoom: number) { element('zoom').textContent = `Scope ${zoom}×`; }

  setReach(reach: number) {
    element('reach').textContent = `Yoke reach · ${reach > 0 ? 'Near' : reach < 0 ? 'Far' : 'Standard'}`;
  }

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
    input: CockpitInput, timing: FrameTiming, rtt: number | null) {
    const snapshot = this.session.snapshot!;
    const { strike, tick } = snapshot;
    const seat = this.controls.capabilities;
    element('telemetry').textContent = telemetry(flight, seat.flies, input.flight.throttle);
    if (strike && (flight.weapons || flight.crew)) {
      const { bomb, bombReadyAt } = flight.weapons ?? { bomb: 0, bombReadyAt: 0 };
      element('strike-status').textContent = `${strikeProgress(strike)} · ${strike.score} pts`;
      element('weapon-status').textContent = weaponStatus(strike, flight, seat, tick, pilotPresent, hit, dropReady);
      element<HTMLButtonElement>('drop').disabled = strike.complete || bomb === 0 || bombReadyAt > tick ||
        (seat.payloadPilot && !dropReady);
      element('restart').hidden = !seat.host;
    }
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
    ].join('\n');
  }
}
