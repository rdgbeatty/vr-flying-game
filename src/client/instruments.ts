import { Readout } from './readout.ts';
import {
  CanvasTexture, CircleGeometry, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, Quaternion, Shape, ShapeGeometry,
  SRGBColorSpace, type ShaderMaterial,
} from '@iwsdk/core';
import { printMaterial } from '../look/print-material.ts';
import { addInstrumentBezel } from '../scene-assets/cockpit.scene-asset.ts';
import { clamp, KNOTS_PER_MPS } from '../shared/flight-math.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import { aircraftDefinitions } from '../shared/aircraft.ts';
import { serviceStatus } from './flight-text.ts';
import { GlareshieldStatus } from './glareshield.ts';
import { Lettering } from './lettering.ts';
import { font, ink, surface, text } from './panel-surface.ts';

const faceSize = 384;
const faceDiameter = 0.245;
const rad = Math.PI / 180;
const muted = '#bccac3';
const marker = '#ffd787';
const needlePaint = printMaterial('needle');
const hubPaint = printMaterial('hub');

function scaleMark(ctx: CanvasRenderingContext2D, angle: number, major: boolean) {
  const outer = 168;
  const inner = outer - (major ? 18 : 10);
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  ctx.beginPath();
  ctx.moveTo(192 + inner * sin, 192 - inner * cos);
  ctx.lineTo(192 + outer * sin, 192 - outer * cos);
  ctx.strokeStyle = major ? ink : muted;
  ctx.lineWidth = major ? 5 : 2.5;
  ctx.stroke();
}

function dial(name: string, x: number) {
  const group = new Group();
  group.name = name;
  group.position.x = x;
  addInstrumentBezel(group, 0.132);
  return group;
}

/** A dial's canvas under glass, in the aircraft's choice of black or cream. */
function printedDial() {
  const { context, texture, mesh } = surface(faceSize, faceSize, faceDiameter, faceDiameter, true);
  mesh.material.dispose();
  return { context, texture, mesh: new Mesh(mesh.geometry, printMaterial('dial', { map: texture })) };
}

interface DialScale {
  title: string;
  units: string;
  start: number;
  sweep: number;
  max: number;
  segments: number;
  majorEvery: number;
  divisor: number;
}

const knotsScale: DialScale = {
  title: 'AIRSPEED', units: 'KT', start: -135 * rad, sweep: 270 * rad,
  max: 160, segments: 16, majorEvery: 4, divisor: 1,
};
const metricScale: DialScale = {
  ...knotsScale, title: 'SPEED', units: 'M/S', max: 30, segments: 15, majorEvery: 5,
};
const altitudeScale: DialScale = {
  title: 'ALTITUDE', units: 'FT', start: 0, sweep: 2 * Math.PI,
  max: 1000, segments: 20, majorEvery: 4, divisor: 100,
};

class NeedleDial {
  readonly group: Group;
  private readonly face = printedDial();
  private readonly readout: Readout;
  private readonly needle: Mesh<ShapeGeometry, ShaderMaterial>;
  private scale?: DialScale;

  constructor(name: string, x: number) {
    this.group = dial(name, x);
    this.face.mesh.position.z = 0.015;
    this.face.mesh.name = 'Printed dial';
    this.group.add(this.face.mesh);
    const shape = new Shape();
    shape.moveTo(-0.004, -0.022);
    shape.lineTo(-0.003, 0.077);
    shape.lineTo(0, 0.103);
    shape.lineTo(0.003, 0.077);
    shape.lineTo(0.004, -0.022);
    shape.closePath();
    this.needle = new Mesh(new ShapeGeometry(shape), needlePaint);
    this.needle.name = 'Needle';
    this.needle.position.z = 0.023;
    const hub = new Mesh(new CircleGeometry(0.009, 14), hubPaint);
    hub.position.z = 0.024;
    hub.name = 'Needle hub';
    this.group.add(this.needle, hub);
    this.readout = new Readout(this.group, -0.071, 'Readout');
  }

  setScale(scale: DialScale) {
    if (scale === this.scale) return;
    this.scale = scale;
    const ctx = this.face.context;
    ctx.fillStyle = '#111a1e';
    ctx.fillRect(0, 0, faceSize, faceSize);
    const edge = ctx.createRadialGradient(192, 151, 26, 192, 192, 190);
    edge.addColorStop(0, '#233033');
    edge.addColorStop(1, '#111a1e');
    ctx.fillStyle = edge;
    ctx.beginPath();
    ctx.arc(192, 192, 190, 0, Math.PI * 2);
    ctx.fill();
    const circular = scale.sweep === 2 * Math.PI;
    for (let tick = 0; tick <= scale.segments - Number(circular); tick++) {
      const fraction = tick / scale.segments;
      const angle = scale.start + fraction * scale.sweep;
      const major = tick % scale.majorEvery === 0;
      scaleMark(ctx, angle, major);
      if (major) {
        // The first and last numbers sit smaller and higher, clear of the readout between them.
        const end = !circular && (tick === 0 || tick === scale.segments), at = end ? angle * 0.95 : angle, out = end ? 128 : 119;
        text(ctx, String(fraction * scale.max / scale.divisor),
          192 + out * Math.sin(at), 192 - out * Math.cos(at), end ? 25 : 33);
      }
    }
    text(ctx, scale.title, 192, 229, 25);
    text(ctx, scale.units, 192, 253, 20, muted, font, 600);
    this.face.texture.needsUpdate = true;
  }

  update(value: number, large: boolean) {
    const scale = this.scale!;
    const ratio = scale === altitudeScale ? (value % scale.max) / scale.max : clamp(value / scale.max, 0, 1);
    this.needle.rotation.z = -(scale.start + ratio * scale.sweep);
    this.readout.update(Math.round(value), large);
  }
}

// The horizon's card, in the dial's pixels. Beyond it the sky, the earth and the line between them carry on.
const cardWidth = 200, cardHeight = 512, pixelsPerRadian = 455;

/** The sky, the earth and the pitch ladder, painted once. The dial's shader turns and slides them. */
function horizonCard() {
  const { context: ctx, texture, mesh } = surface(cardWidth, cardHeight, 1, 1);
  mesh.geometry.dispose();
  mesh.material.dispose();
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  ctx.translate(cardWidth / 2, cardHeight / 2);
  ctx.fillStyle = '#276d8b';
  ctx.fillRect(-cardWidth, -cardHeight, cardWidth * 2, cardHeight);
  ctx.fillStyle = '#754a37';
  ctx.fillRect(-cardWidth, 0, cardWidth * 2, cardHeight);
  ctx.fillStyle = ink;
  ctx.fillRect(-cardWidth, -3, cardWidth * 2, 6);
  for (const mark of [-30, -20, -10, 10, 20, 30]) {
    const y = -mark * rad * pixelsPerRadian, width = Math.abs(mark) === 10 ? 54 : 38;
    ctx.fillRect(-width, y - 2, width * 2, 4);
    text(ctx, String(Math.abs(mark)), width + 25, y, 24);
  }
  return texture;
}

/** Everything on the attitude dial that stays still, with a hole for the horizon behind it. */
function attitudeFace() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = faceSize;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#111a1e';
  ctx.fillRect(0, 0, faceSize, faceSize);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(192, 192, 154, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  for (const degrees of [-60, -30, -15, 0, 15, 30, 60]) scaleMark(ctx, degrees * rad, degrees % 30 === 0);
  ctx.fillStyle = marker;
  ctx.beginPath();
  ctx.moveTo(192, 43);
  ctx.lineTo(180, 61);
  ctx.lineTo(204, 61);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#111a1e';
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.moveTo(84, 192);
  ctx.lineTo(151, 192);
  ctx.lineTo(151, 207);
  ctx.moveTo(300, 192);
  ctx.lineTo(233, 192);
  ctx.lineTo(233, 207);
  ctx.stroke();
  ctx.strokeStyle = marker;
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.fillRect(187, 187, 10, 10);
  ctx.fillStyle = '#172023';
  ctx.fillRect(149, 255, 86, 26);
  text(ctx, 'HDG', 192, 269, 21, muted);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  return texture;
}

class AttitudeDial {
  readonly group = dial('Attitude indicator', 0);
  private readonly face = new Mesh(new CircleGeometry(faceDiameter / 2, 48), printMaterial('dial', { map: attitudeFace(), card: horizonCard() }));
  private readonly heading = new Readout(this.group, -0.077, 'Heading in degrees', true);

  constructor() {
    this.face.name = 'Artificial horizon';
    this.face.position.z = 0.016;
    this.group.add(this.face);
  }

  update(pitch: number, bank: number, heading: number, large: boolean) {
    this.heading.update(heading, large);
    // In card widths and heights, so the shader only turns, slides and scales the dial's own coordinates.
    this.face.material.uniforms.uTurn.value.set(Math.cos(bank) * faceSize, Math.sin(bank) * faceSize, pitch * pixelsPerRadian);
  }
}

/** A short cue that replaces the flight mode on the annunciator: good news is green, a warning amber. */
export interface AnnunciatorCue { text: string; warning: boolean }

export class InstrumentPanel {
  private readonly speed = new NeedleDial('Airspeed indicator', -0.323);
  private readonly attitude = new AttitudeDial();
  private readonly altitude = new NeedleDial('Altimeter', 0.323);
  private readonly annunciator = new Lettering(544, 0.386, 80);
  readonly glareshield: GlareshieldStatus;
  private annunciation = '';
  private mode = '';
  private power = '';
  private cue = '';
  private airfield = '';
  private cueWarning = false;
  private approaching = false;
  private large = false;
  private drawnLarge = false;
  private updatedAt = -Infinity;
  private indicatedSpeed = 0;
  private aircraft = '';
  private generation = -1;

  constructor(mount: Group) {
    this.annunciator.mesh.name = 'Flight mode annunciator';
    this.annunciator.mesh.position.set(0, 0.160, 0.018);
    mount.add(this.speed.group, this.attitude.group, this.altitude.group, this.annunciator.mesh);
    this.glareshield = new GlareshieldStatus(mount);
    this.altitude.setScale(altitudeScale);
  }

  update(flight: AircraftSnapshot, attitude: Quaternion, altitudeMeters: number, throttle: number,
    pilot: boolean, large: boolean, now: number, airfield: string) {
    if (this.aircraft === flight.id && this.generation === flight.generation && now - this.updatedAt < 62) return;
    const previous = this.updatedAt;
    this.updatedAt = now;
    const change = this.aircraft !== flight.id || this.generation !== flight.generation;
    this.aircraft = flight.id;
    this.generation = flight.generation;
    const metricSpeed = Math.hypot(...flight.velocity);
    const targetSpeed = flight.aero ? metricSpeed * KNOTS_PER_MPS : metricSpeed;
    this.indicatedSpeed = change ? targetSpeed :
      this.indicatedSpeed + (targetSpeed - this.indicatedSpeed) * (1 - Math.exp(-(now - previous) / 95));
    this.speed.setScale(flight.aero ? knotsScale : metricScale);
    this.speed.update(this.indicatedSpeed, large);
    this.altitude.update(Math.max(0, altitudeMeters * 3.2808399), large);

    const { x, y, z, w } = attitude;
    const pitch = Math.asin(clamp(2 * (w * x - y * z)));
    const bank = Math.atan2(2 * (x * y + w * z), 1 - 2 * (x * x + z * z));
    const heading = Math.atan2(-2 * (x * z + w * y), 1 - 2 * (x * x + y * y));
    this.attitude.update(pitch, bank, (Math.round(heading / rad) + 360) % 360, large);

    // A stall is the head-up alert's (ADR 55); an approaching stall is a warning here, ahead of any mission cue.
    this.airfield = airfield;
    this.approaching = flight.aero?.stall === 'approaching';
    const service = serviceStatus(flight.service);
    this.mode = service ? service.toUpperCase() : flight.landed ? 'LANDED' : flight.aero?.onRunway ? 'ON RUNWAY' :
      flight.rotaryHold === 'hover' ? 'HOVER HOLD' : flight.rotaryHold === 'altitude' ? 'ALT HOLD' :
      flight.assist ? 'ASSIST' : 'DIRECT';
    this.power = pilot && !service ? `${Math.round(throttle * 100)}% ${aircraftDefinitions[flight.archetype].model === 'rotary-wing' ? 'COL' : 'PWR'}` : '';
    this.large = large;
    this.drawAnnunciator();
  }

  /** Shows a mission cue in place of the mode, such as HIT CONFIRMED or FLAK LEFT, until it is cleared. */
  setCue(cue: Readonly<AnnunciatorCue> | undefined) {
    this.cue = cue?.text ?? '';
    this.cueWarning = Boolean(cue?.warning);
    this.drawAnnunciator();
  }

  private drawAnnunciator() {
    const { mode, power, large } = this;
    const missionWarning = this.cue && this.cueWarning;
    const cue = this.approaching ? 'APPROACHING STALL' : missionWarning ? this.cue : this.airfield || this.cue;
    const warning = this.approaching || missionWarning || this.airfield;
    const content = cue ? (warning ? '!' : '+') + cue : `${mode}/${power}`;
    if (content === this.annunciation && large === this.drawnLarge) return;
    this.annunciation = content;
    this.drawnLarge = large;
    const { annunciator } = this, size = large ? 47 : 39;
    annunciator.clear(76);
    annunciator.box(0, 0, 544, 76, cue && warning ? '#ffbe78' : '#566461');
    annunciator.box(5, 5, 534, 66, !cue ? '#131f23' : warning ? '#5e2817' : '#164539');
    if (cue) annunciator.line(cue, 272, 40, 510, size, 30, warning ? '#fff5e5' : '#bbffdc');
    else {
      annunciator.line(mode, power ? 142 : 272, 40, power ? 236 : 510, size, 30, '#d8e8dd');
      if (power) {
        annunciator.line(power, 401, 40, 250, size, 30, ink);
        // Letters blend into the box drawn before them, so the divider comes last.
        annunciator.box(266, 20, 2, 36, '#738b83');
      }
    }
    annunciator.show();
  }
}
