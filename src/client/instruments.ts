import {
  CanvasTexture, CircleGeometry, Group, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry,
  Quaternion, Shape, ShapeGeometry, SRGBColorSpace,
} from '@iwsdk/core';
import { addInstrumentBezel } from '../scene-assets/cockpit.scene-asset.ts';
import { clamp, KNOTS_PER_MPS } from '../shared/flight-math.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import { aircraftDefinitions } from '../shared/aircraft.ts';
import { serviceStatus } from './flight-text.ts';

const faceSize = 384;
const faceDiameter = 0.245;
const rad = Math.PI / 180;
const ink = '#ecf2e7';
const muted = '#bccac3';
const marker = '#ffd787';
const font = 'system-ui, sans-serif';
const digits = 'ui-monospace, monospace';
const needlePaint = new MeshBasicMaterial({ color: 0xffd993, toneMapped: false });
const hubPaint = new MeshBasicMaterial({ color: 0x263236, toneMapped: false });

function surface(width: number, height: number, physicalWidth: number, physicalHeight: number, circular = false, rasterScale = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * rasterScale);
  canvas.height = Math.round(height * rasterScale);
  const context = canvas.getContext('2d', { alpha: false })!;
  if (rasterScale !== 1) context.scale(rasterScale, rasterScale);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  const mesh = new Mesh(circular ? new CircleGeometry(physicalWidth / 2, 48) : new PlaneGeometry(physicalWidth, physicalHeight),
    new MeshBasicMaterial({ map: texture, toneMapped: false }));
  return { context, texture, mesh };
}

function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, size: number,
  color = ink, family = font, weight = 700) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px ${family}`;
  ctx.fillText(value, x, y);
}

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

class Readout {
  readonly display = surface(224, 88, 0.113, 0.044);
  private value = '';
  private large = false;

  constructor(parent: Group, y: number, name: string) {
    this.display.mesh.name = name;
    this.display.mesh.position.set(0, y, 0.025);
    parent.add(this.display.mesh);
  }

  update(value: string, large: boolean) {
    if (value === this.value && large === this.large) return;
    this.value = value;
    this.large = large;
    const { context, texture } = this.display;
    context.fillStyle = '#526463';
    context.fillRect(0, 0, 224, 88);
    context.fillStyle = '#0c171a';
    context.fillRect(5, 5, 214, 78);
    text(context, value, 112, 46, large ? 66 : 55, ink, digits);
    texture.needsUpdate = true;
  }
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
  private readonly face = surface(faceSize, faceSize, faceDiameter, faceDiameter, true);
  private readonly readout: Readout;
  private readonly needle: Mesh<ShapeGeometry, MeshBasicMaterial>;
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
        text(ctx, String(fraction * scale.max / scale.divisor),
          192 + 119 * Math.sin(angle), 192 - 119 * Math.cos(angle), 33);
      }
    }
    text(ctx, scale.title, 192, 234, 30);
    text(ctx, scale.units, 192, 262, 24, muted, font, 600);
    this.face.texture.needsUpdate = true;
  }

  update(value: number, large: boolean) {
    const scale = this.scale!;
    const ratio = scale === altitudeScale ? (value % scale.max) / scale.max : clamp(value / scale.max, 0, 1);
    this.needle.rotation.z = -(scale.start + ratio * scale.sweep);
    this.readout.update(String(Math.round(value)), large);
  }
}

class AttitudeDial {
  readonly group = dial('Attitude indicator', 0);
  private readonly face = surface(faceSize, faceSize, faceDiameter, faceDiameter, true, 2 / 3);
  private readonly heading = new Readout(this.group, -0.077, 'Heading in degrees');
  private pitch = Infinity;
  private bank = Infinity;

  constructor() {
    this.face.mesh.name = 'Artificial horizon';
    this.face.mesh.position.z = 0.016;
    this.group.add(this.face.mesh);
  }

  update(pitch: number, bank: number, heading: number, large: boolean) {
    this.heading.update(String(heading).padStart(3, '0') + '°', large);
    if (Math.abs(pitch - this.pitch) < 0.008 && Math.abs(bank - this.bank) < 0.008) return;
    this.pitch = pitch;
    this.bank = bank;
    const ctx = this.face.context;
    ctx.fillStyle = '#111a1e';
    ctx.fillRect(0, 0, faceSize, faceSize);
    ctx.save();
    ctx.beginPath();
    ctx.arc(192, 192, 154, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(192, 192);
    ctx.rotate(bank);
    const deflection = pitch * 455;
    ctx.translate(0, deflection);
    ctx.fillStyle = '#276d8b';
    ctx.fillRect(-1000, -1500, 2000, 1500);
    ctx.fillStyle = '#754a37';
    ctx.fillRect(-1000, 0, 2000, 1500);
    ctx.fillStyle = ink;
    ctx.fillRect(-600, -3, 1200, 6);
    for (const mark of [-30, -20, -10, 10, 20, 30]) {
      const y = -mark * rad * 455;
      if (Math.abs(y + deflection) > 154) continue;
      const width = Math.abs(mark) === 10 ? 54 : 38;
      ctx.fillRect(-width, y - 2, width * 2, 4);
      text(ctx, String(Math.abs(mark)), width + 25, y, 24);
    }
    ctx.restore();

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
    this.face.texture.needsUpdate = true;
  }
}

export class InstrumentPanel {
  private readonly speed = new NeedleDial('Airspeed indicator', -0.323);
  private readonly attitude = new AttitudeDial();
  private readonly altitude = new NeedleDial('Altimeter', 0.323);
  private readonly annunciator = surface(544, 84, 0.386, 0.054);
  private annunciation = '';
  private large = false;
  private updatedAt = -Infinity;
  private indicatedSpeed = 0;
  private aircraft = '';
  private generation = -1;

  constructor(mount: Group) {
    this.annunciator.mesh.name = 'Flight mode and stall annunciator';
    this.annunciator.mesh.position.set(0, 0.160, 0.018);
    mount.add(this.speed.group, this.attitude.group, this.altitude.group, this.annunciator.mesh);
    this.altitude.setScale(altitudeScale);
  }

  update(flight: AircraftSnapshot, attitude: Quaternion, altitudeMeters: number, throttle: number,
    pilot: boolean, large: boolean, now: number) {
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

    const stall = flight.aero?.stall;
    const warning = stall === 'stalled' ? 'STALL' : stall === 'approaching' ? 'APPROACHING STALL' : '';
    const service = serviceStatus(flight.service);
    const mode = flight.landed ? 'LANDED' : flight.aero?.onRunway ? 'ON RUNWAY' : flight.rotaryHold === 'hover' ? 'HOVER HOLD' :
      flight.rotaryHold === 'altitude' ? 'ALT HOLD' : flight.assist ? 'ASSIST' : 'DIRECT';
    const power = pilot && !service ? `${Math.round(throttle * 100)}% ${aircraftDefinitions[flight.archetype].model === 'rotary-wing' ? 'COL' : 'PWR'}` : '';
    this.updateAnnunciator(warning, service ? service.toUpperCase() : mode, power, large);
  }

  private updateAnnunciator(warning: string, mode: string, power: string, large: boolean) {
    const content = warning || `${mode}/${power}`;
    if (content === this.annunciation && large === this.large) return;
    this.annunciation = content;
    this.large = large;
    const { context, texture } = this.annunciator;
    context.fillStyle = warning ? '#ffbe78' : '#566461';
    context.fillRect(0, 0, 544, 84);
    context.fillStyle = warning ? '#5e2817' : '#131f23';
    context.fillRect(5, 5, 534, 74);
    const size = large ? 47 : 39;
    if (warning) text(context, warning, 272, 44, size, '#fff5e5');
    else {
      text(context, mode, power ? 142 : 272, 44, size, '#d8e8dd');
      if (power) {
        context.fillStyle = '#738b83';
        context.fillRect(266, 22, 2, 40);
        text(context, power, 401, 44, size);
      }
    }
    texture.needsUpdate = true;
  }
}
