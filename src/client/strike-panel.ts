import {
  CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, RingGeometry, SRGBColorSpace,
} from '@iwsdk/core';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import type { StrikeSnapshot } from '../shared/strike.ts';
import { aircraftStatus, crewArsenal, defenseCue, pilotGunLabel, strikeProgress } from './flight-text.ts';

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
  private health = '';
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
    drop: boolean, gunner: boolean, pilotPresent: boolean, poweredTurret: boolean, direction: string, debrief: boolean) {
    const { weapons } = flight;
    const takeControls = flight.autopilot === 'take-controls' && !debrief;
    this.root.visible = Boolean(flight.autopilot || strike && (weapons || flight.crew || flight.health !== undefined));
    if (!this.root.visible) return;
    if (poweredTurret) this.display.position.set(-0.34, -0.42, -0.81);
    else if (gunner) this.display.position.set(-0.32, -0.18, -0.78);
    else this.display.position.set(0, 0.28, -1.14);
    const health = aircraftStatus(flight, direction).toUpperCase();
    const scale = poweredTurret ? 0.74 : 1;
    this.display.scale.set(scale, scale * (health ? 1.45 : 1), scale);
    this.reticle.visible = !gunner && Boolean(strike && weapons) && !strike?.defense;
    this.reticle.material.color.setHex(hit ? 0x9ff4c4 : 0xffdf99);
    const locked = flight.crew?.designation;
    const lost = strike?.theater?.failed || strike?.convoy?.failed || strike?.defense?.stage === 'lost';
    const top = takeControls ? 'TAKE CONTROLS' : hit && gunner && !strike?.complete && !lost ? 'HIT CONFIRMED' :
      strike ? `${strikeProgress(strike, debrief).toUpperCase()}   ·   ${strike.score} PTS` : 'FLIGHT PRACTICE';
    const state = weapons && weapons.bombReadyAt > tick ? 'WAIT' : drop ? 'DROP' : '';
    const bottom = strike?.complete || lost || debrief && strike?.theater ? 'HOST CAN RETRY' : hit && !gunner ? 'HIT CONFIRMED' :
      strike?.defense && !gunner ? defenseCue(strike, drop).toUpperCase() :
      flight.crew ? crewArsenal(flight, gunner, tick, pilotPresent,
        gunner && strike?.glides?.some((glide) => glide.aircraftId === flight.id)).toUpperCase() :
        strike ? `${pilotGunLabel(flight).toUpperCase()} ${weapons?.gun ?? '∞'}   ·   BOMB ${weapons?.bomb ?? '∞'} ${state}` : 'STRAIGHT & LEVEL';
    const lit = Boolean(strike?.complete || lost || hit || drop || locked);
    if (top === this.first && bottom === this.second && health === this.health && lit === this.lit) return;
    this.first = top;
    this.second = bottom;
    this.health = health;
    this.lit = lit;
    const { context } = this;
    context.fillStyle = takeControls ? '#61451c' : lost ? '#692e34' : lit ? '#164539' : '#172a30';
    context.fillRect(0, 0, 512, 124);
    context.fillStyle = '#f0efd9';
    context.font = '700 38px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(top, 256, health ? 22 : 35, 474);
    context.fillStyle = lit ? '#bbffdc' : '#ffdb91';
    context.fillText(bottom, 256, health ? 62 : 89, 474);
    if (health) {
      context.fillStyle = direction || flight.boundary ? '#ffc485' : '#f0efd9';
      context.fillText(health, 256, 102, 474);
    }
    this.texture.needsUpdate = true;
  }
}
