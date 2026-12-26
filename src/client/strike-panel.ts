import {
  CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace,
} from '@iwsdk/core';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import type { StrikeSnapshot } from '../shared/strike.ts';
import {
  aircraftStatus, crewArsenal, defenseCue, healthAlarm, pilotGunLabel, pilotHealth, strikeProgress,
} from './flight-text.ts';
import { missionSign, missionSignWidth } from './cockpit-layout.ts';
import type { SeatCapabilities } from './seat-context.ts';
import type { GlareshieldText } from './glareshield.ts';
import type { InstrumentPanel } from './instruments.ts';
import { fitText } from './panel-surface.ts';

const WIDTH = 512;
/** Three rows; two-row text uses the top two thirds of the canvas, so letters keep their proportions. */
const HEIGHT = 186;
const TWO_ROWS = 124;

/**
 * Mission text for the seat. A pilot reads it on the glare shield and the annunciator (ADR 55); a gunner on a
 * display at the station.
 */
export class StrikePanel {
  readonly root = new Group();
  private readonly canvas = document.createElement('canvas');
  private readonly context = this.canvas.getContext('2d', { alpha: false })!;
  private readonly texture = new CanvasTexture(this.canvas);
  private readonly display = new Mesh(new PlaneGeometry(missionSignWidth, missionSignWidth * HEIGHT / WIDTH), new MeshBasicMaterial({
    map: this.texture, toneMapped: false,
  }));
  private readonly pilotText: GlareshieldText = { objective: '', weapons: '', weaponsLit: false, health: '', healthAlarm: false };
  private readonly cue = { text: '', warning: false };
  private first = '';
  private second = '';
  private health = '';
  private lit = false;
  /** The laser scope is down in front of the display's usual place, so it sits between the scope and the yoke. */
  besideScope = false;

  constructor(parent: Group, private readonly instruments: InstrumentPanel) {
    this.root.name = 'Strike instruments';
    this.root.visible = false;
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.texture.colorSpace = SRGBColorSpace;
    this.display.name = 'Gunner mission display';
    this.root.add(this.display);
    parent.add(this.root);
  }

  setGunOnTarget(onTarget: boolean) {
    this.instruments.glareshield.setGunOnTarget(onTarget);
  }

  update(strike: StrikeSnapshot | undefined, flight: AircraftSnapshot, tick: number, hit: boolean,
    drop: boolean, seat: SeatCapabilities, pilotPresent: boolean, direction: string, debrief: boolean,
    siteObjective?: string, targetsLeft?: number) {
    const shown = Boolean(flight.autopilot || strike && (flight.weapons || flight.crew || flight.health !== undefined));
    if (seat.flies) {
      this.root.visible = false;
      this.updatePilot(shown ? strike : undefined, flight, tick, hit, drop, direction, debrief, shown, siteObjective);
      return;
    }
    this.instruments.glareshield.update(undefined);
    this.instruments.setCue(undefined);
    this.root.visible = shown;
    if (!shown) return;
    this.updateGunner(strike, flight, tick, hit, pilotPresent, seat, direction, debrief, targetsLeft);
  }

  private updatePilot(strike: StrikeSnapshot | undefined, flight: AircraftSnapshot, tick: number, hit: boolean,
    drop: boolean, direction: string, debrief: boolean, shown: boolean, siteObjective?: string) {
    if (!shown) {
      this.instruments.glareshield.update(undefined);
      this.instruments.setCue(undefined);
      return;
    }
    const { weapons } = flight;
    const lost = strike?.theater?.failed || strike?.defense?.stage === 'lost';
    const ended = strike?.complete || lost || debrief && strike?.theater;
    const status = this.pilotText;
    status.objective = siteObjective ?? (!strike ? '' : (ended ? `${strikeProgress(strike, debrief, true)} · Host can retry` :
      strike.defense ? `${defenseCue(strike, drop)} · ${strikeProgress(strike, debrief, true)} · ${strike.score} pts` :
      `${strikeProgress(strike, debrief, true)} · ${strike.score} pts`).toUpperCase());
    const state = weapons && weapons.bombReadyAt > tick ? 'WAIT' : drop ? 'DROP' : '';
    status.weapons = flight.crew ? crewArsenal(flight, undefined, tick, true, false, drop).toUpperCase() :
      strike && (weapons || !strike.defense) ?
        // Every fixed gun reads GUN here, so the plate fits; the desktop panel names it.
        `GUN ${weapons?.gun ?? '∞'} · BOMB ${weapons?.bomb ?? '∞'} ${state}`.trimEnd() : '';
    status.weaponsLit = drop;
    status.health = pilotHealth(flight).toUpperCase();
    status.healthAlarm = healthAlarm(flight);
    this.instruments.glareshield.update(status);
    // Warnings first: leaving the flight area, then flak; a confirmed hit is good news.
    const cue = this.cue;
    cue.text = flight.boundary === 'warning' ? 'LEAVING FLIGHT AREA' : direction ? `FLAK ${direction.toUpperCase()}` :
      hit && !ended ? 'HIT CONFIRMED' : '';
    cue.warning = cue.text !== 'HIT CONFIRMED';
    this.instruments.setCue(cue.text ? cue : undefined);
  }

  private updateGunner(strike: StrikeSnapshot | undefined, flight: AircraftSnapshot, tick: number, hit: boolean,
    pilotPresent: boolean, seat: SeatCapabilities, direction: string, debrief: boolean, targetsLeft?: number) {
    const { poweredTurret } = seat;
    const takeControls = flight.autopilot === 'take-controls' && !debrief;
    const place = missionSign(poweredTurret ? 'turret' : seat.windowGun ? 'window' : 'cabin', this.besideScope);
    this.display.position.set(...place.position);
    this.display.rotation.y = place.turn;
    const health = aircraftStatus(flight, direction).toUpperCase();
    const rows = health ? HEIGHT : TWO_ROWS;
    // Show only the rows in use, at the canvas's own aspect.
    const { scale } = place;
    this.display.scale.set(scale, scale * rows / HEIGHT, scale);
    this.texture.repeat.y = rows / HEIGHT;
    this.texture.offset.y = 1 - rows / HEIGHT;
    const locked = flight.crew?.designation;
    const lost = strike?.theater?.failed || strike?.defense?.stage === 'lost';
    const top = takeControls ? 'TAKE CONTROLS' : hit && !strike?.complete && !lost ? 'HIT CONFIRMED' :
      strike && targetsLeft !== undefined && !debrief ? `TARGETS LEFT ${targetsLeft}   ·   ${strike.score} PTS` :
      strike ? `${strikeProgress(strike, debrief, true).toUpperCase()}   ·   ${strike.score} PTS` : 'FLIGHT PRACTICE';
    const bottom = strike?.complete || lost || debrief && strike?.theater ? 'HOST CAN RETRY' :
      flight.crew ? crewArsenal(flight, seat, tick, pilotPresent,
        strike?.glides?.some((glide) => glide.aircraftId === flight.id)).toUpperCase() :
      strike ? `${pilotGunLabel(flight).toUpperCase()} ${flight.weapons?.gun ?? '∞'}` : 'STRAIGHT & LEVEL';
    const lit = Boolean(strike?.complete || lost || hit || locked);
    if (top === this.first && bottom === this.second && health === this.health && lit === this.lit) return;
    this.first = top;
    this.second = bottom;
    this.health = health;
    this.lit = lit;
    const { context } = this;
    context.fillStyle = takeControls ? '#61451c' : lost ? '#692e34' : lit ? '#164539' : '#172a30';
    context.fillRect(0, 0, WIDTH, HEIGHT);
    fitText(context, top, WIDTH / 2, 36, WIDTH - 38, 38, 28, '#f0efd9');
    fitText(context, bottom, WIDTH / 2, 90, WIDTH - 38, 38, 28, lit ? '#bbffdc' : '#ffdb91');
    if (health) fitText(context, health, WIDTH / 2, 148, WIDTH - 38, 38, 28, direction || flight.boundary ? '#ffc485' : '#f0efd9');
    this.texture.needsUpdate = true;
  }
}
