import {
  CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, RingGeometry, SRGBColorSpace,
} from '@iwsdk/core';
import { crewWeaponLabels } from '../shared/crew.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import type { StrikeSnapshot } from '../shared/strike.ts';

export function strikeProgress(strike: StrikeSnapshot) {
  if (strike.defense) {
    const { stage, hull, wave } = strike.defense;
    if (stage === 'secured') return 'Sortie complete';
    if (stage === 'lost') return 'Bomber lost';
    return `Hull ${hull}% · Wave ${wave}${strike.activity === 'endless' ? '' : '/2'}`;
  }
  if (strike.convoy) {
    const { health, progress, failed } = strike.convoy;
    if (failed) return 'Convoy lost';
    if (strike.complete) return 'Convoy secured';
    return `Convoy ${Math.floor(progress * 100)}% · ${health} HP`;
  }
  let destroyed = 0;
  for (const target of strike.targets) if (target.health === 0) destroyed++;
  return strike.activity === 'range' ? 'Free play' :
    strike.complete ? 'Strike complete' : `Targets ${destroyed}/${strike.targets.length}`;
}

export function crewArsenal(flight: AircraftSnapshot, gunner: boolean, tick: number, pilotPresent: boolean) {
  const crew = flight.crew!;
  const marked = crew.designation?.toUpperCase() ?? (flight.route ? 'Ready' : 'No mark');
  if (!gunner && flight.rotaryHold) {
    return `Gun ${flight.weapons?.gun ?? 0} · ${flight.rotaryHold === 'hover' ? 'Hover hold' : 'Alt hold'}`;
  }
  if (!gunner && flight.route) return `Route ${flight.headingHold ? 'on' : 'off'} · Leg ${flight.route.leg}/${flight.route.total}`;
  if (!gunner) return `Gun ${flight.weapons?.gun ?? 0} · ${flight.headingHold ? 'Hold on' : marked}`;
  const state = !pilotPresent ? 'Pilot away' : crew.readyAt[crew.weapon] > tick ? 'Cooling' : marked;
  return `${crewWeaponLabels[crew.weapon]} ${crew.ammo[crew.weapon]} · ${state}`;
}

export function defenseCue(strike: StrikeSnapshot, ready: boolean) {
  switch (strike.defense?.stage) {
    case 'survive': return 'Defend the bomber';
    case 'checkpoint': return 'Fly through checkpoint';
    case 'payload': return ready ? 'Drop payload now' : 'Fly to payload gate';
    case 'delivery': return 'Payload away';
    case 'exit': return 'Fly through exit gate';
    default: return 'Retry sortie';
  }
}

export class StrikePanel {
  readonly root = new Group();
  private readonly canvas = document.createElement('canvas');
  private readonly context = this.canvas.getContext('2d', { alpha: false })!;
  private readonly texture = new CanvasTexture(this.canvas);
  private readonly display = new Mesh(new PlaneGeometry(0.50, 0.121), new MeshBasicMaterial({
    map: this.texture, toneMapped: false,
  }));
  private readonly reticle = new Mesh(new RingGeometry(0.028, 0.033, 18),
    new MeshBasicMaterial({ color: 0xffdf99, toneMapped: false }));
  private first = '';
  private second = '';
  private lit = false;

  constructor(parent: Group) {
    this.root.name = 'Strike instruments';
    this.root.visible = false;
    this.canvas.width = 512;
    this.canvas.height = 124;
    this.texture.colorSpace = SRGBColorSpace;
    this.display.name = 'Ammo and mission display';
    this.display.position.set(0, 0.28, -1.14);
    this.reticle.name = 'Fixed gun sight';
    this.reticle.position.set(0, 0, -2.8);
    this.root.add(this.display, this.reticle);
    parent.add(this.root);
  }

  update(strike: StrikeSnapshot | undefined, flight: AircraftSnapshot, tick: number, hit: boolean,
    drop: boolean, gunner: boolean, pilotPresent: boolean, poweredNose = false) {
    const { weapons } = flight;
    const takeControls = flight.autopilot === 'take-controls';
    this.root.visible = Boolean(flight.autopilot || strike && (weapons || flight.crew));
    if (!this.root.visible) return;
    if (poweredNose) this.display.position.set(-0.35, -0.48, -0.60);
    else if (gunner) this.display.position.set(-0.32, -0.18, -0.78);
    else this.display.position.set(0, 0.28, -1.14);
    this.display.scale.setScalar(poweredNose ? 0.74 : 1);
    this.reticle.visible = !gunner && Boolean(strike && weapons) && !strike?.defense;
    this.reticle.material.color.setHex(hit ? 0x9ff4c4 : 0xffdf99);
    const mark = flight.crew?.designation;
    const top = takeControls ? 'TAKE CONTROLS' : strike ? `${strikeProgress(strike).toUpperCase()}   ·   ${strike.score} PTS` : 'FLIGHT PRACTICE';
    const state = weapons && weapons.bombReadyAt > tick ? 'WAIT' : drop ? 'DROP' : '';
    const lost = strike?.convoy?.failed || strike?.defense?.stage === 'lost';
    const bottom = strike?.complete || lost ? 'HOST CAN RETRY' : hit ? 'HIT CONFIRMED' :
      strike?.defense && !gunner ? defenseCue(strike, drop).toUpperCase() :
      flight.crew ? crewArsenal(flight, gunner, tick, pilotPresent).toUpperCase() :
        strike ? `GUN ${weapons?.gun ?? '∞'}   ·   BOMB ${weapons?.bomb ?? '∞'} ${state}` : 'STRAIGHT & LEVEL';
    const lit = Boolean(strike?.complete || lost || hit || drop || mark);
    if (top === this.first && bottom === this.second && lit === this.lit) return;
    this.first = top;
    this.second = bottom;
    this.lit = lit;
    const { context } = this;
    context.fillStyle = takeControls ? '#61451c' : lost ? '#692e34' : lit ? '#164539' : '#172a30';
    context.fillRect(0, 0, 512, 124);
    context.fillStyle = '#f0efd9';
    context.font = '700 38px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(top, 256, 35, 474);
    context.fillStyle = lit ? '#bbffdc' : '#ffdb91';
    context.fillText(bottom, 256, 89, 474);
    this.texture.needsUpdate = true;
  }
}
