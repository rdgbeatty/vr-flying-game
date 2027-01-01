import { CanvasTexture, Group, Mesh, MeshBasicMaterial, Vector3, type BufferGeometry } from '@iwsdk/core';
import { beam, box, brass, drum, flat, fuse, group, moving, pi, slab, station, texture } from '../dispatch/parts.ts';
import { at, top } from './bench.ts';
import { letters } from './fittings.ts';
import { Card } from './hands.ts';
import type { DeskState, Report } from './state.ts';
import { cardGrip, cardShape, Thing, type Bench } from './things.ts';

// The last flight, on a card in a clip beside the map (ADR 99): how it went and what it paid on the front, and the numbers
// on the back. It is picked up and turned over like a card from a drawer, and goes when the next flight does.

const card = { w: 0.118, h: 0.152 },
  px = 4200,
  W = Math.round(card.w * px),
  H = Math.round(card.h * px);
const bands: Record<Report['result'], string> = { COMPLETE: '#1c7a4b', FAILED: '#a02a1e', ENDED: '#3f5258' };
const face = (size: number) => `900 ${size}px "DejaVu Sans", Arial, sans-serif`;

/** Words from the left, narrowed to fit. */
function left(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, room: number) {
  c.save();
  c.font = face(size);
  c.textAlign = 'left';
  c.textBaseline = 'middle';
  c.fillStyle = color;
  c.translate(x, y);
  c.scale(Math.min(0.86, room / c.measureText(text).width), 1);
  c.fillText(text, 0, 0);
  c.restore();
}

export function draw(c: CanvasRenderingContext2D, { mission, result, credits, marks, facts }: Report) {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#fff3d6';
  c.fillRect(0, 0, W * 2, H);
  for (const x of [0, W]) {
    c.fillStyle = bands[result];
    c.beginPath();
    c.roundRect(x + 12, 12, W - 24, 104, 20);
    c.fill();
  }
  letters(c, result, W / 2, 68, 74, '#fff3d6', W - 60);
  letters(c, mission.toUpperCase(), W / 2, 166, 44, '#1a2b2e', W - 40);
  let y = 226;
  if (credits !== undefined) {
    letters(c, `+${credits}`, W / 2, y + 62, 132, '#a5301a', W - 60);
    letters(c, 'CREDITS', W / 2, y + 144, 30, '#6b5a3a', W - 60);
    y += 196;
  }
  // Practice pays nothing and has no challenges, so its numbers are on both sides.
  const list = (top: number) => {
    const line = Math.min(62, (H - top - 12) / Math.max(1, facts.length));
    facts.forEach(([name, value], i) => {
      const middle = top + (i + 0.5) * line;
      left(c, name, 30, middle, 36, '#4a3f2a', W * 0.56);
      c.font = face(38);
      c.textAlign = 'right';
      c.textBaseline = 'middle';
      c.fillStyle = '#1a2b2e';
      c.fillText(value, W - 30, middle, W * 0.34);
      c.fillStyle = '#dcc99a';
      c.fillRect(30, middle + line / 2 - 1, W - 60, 2);
    });
  };
  if (credits === undefined) list(y);
  const row = Math.min(58, (H - 24 - y) / Math.max(1, marks.length));
  marks.forEach(({ word, done }, i) => {
    const middle = y + (i + 0.5) * row;
    c.lineWidth = 5;
    c.strokeStyle = '#1a2b2e';
    c.strokeRect(34, middle - 17, 34, 34);
    if (done) {
      c.strokeStyle = '#1c7a4b';
      c.lineWidth = 11;
      c.beginPath();
      c.moveTo(38, middle - 2);
      c.lineTo(50, middle + 13);
      c.lineTo(76, middle - 24);
      c.stroke();
    }
    left(c, word, 92, middle + 2, 34, done ? '#1a2b2e' : '#8b7b58', W - 120);
  });
  c.translate(W, 0);
  letters(c, mission.toUpperCase(), W / 2, 68, 50, '#fff3d6', W - 60);
  list(138);
}

/** The clip's stem leans over the map's corner, so the card is within reach. */
const jawAt = { y: 0.172, z: 0.075 };
function clip(p: Group) {
  drum(p, 0.034, 0.01, brass, 0, 0.005, 0, 0.03, 24);
  beam(p, new Vector3(0, 0.006, 0), new Vector3(0, 0.1, 0.004), 0.007, brass);
  beam(p, new Vector3(0, 0.098, 0.003), new Vector3(0, jawAt.y - 0.004, jawAt.z), 0.007, brass);
  const jaw = group(p, 0, jawAt.y, jawAt.z);
  jaw.rotation.x = pi / 2 - 0.34;
  slab(jaw, 0.052, 0.007, 0.018, 0.004, brass, 0, -0.005, 0);
  box(jaw, 0.04, 0.003, 0.006, 0x2a2320, 0, 0.0035, 0.006);
}

export class FlightCard {
  private readonly thing: Thing<Card>;
  private readonly stand: Group;
  private readonly holder: Group;
  private readonly ink: CanvasRenderingContext2D;
  private readonly print: CanvasTexture;
  private shown?: string;
  private up = 1;

  constructor(bench: Bench) {
    this.stand = moving(station(bench.ring, at.clip[0], at.clip[1], top));
    clip(this.stand);
    this.holder = moving(group(this.stand, 0, jawAt.y + 0.002, jawAt.z));
    this.holder.rotation.x = pi / 2 - 0.34;
    const rest = moving(group(this.holder, 0, 0, -card.h / 2 - 0.004));
    fuse(this.stand);
    this.print = texture(W * 2, H, () => {});
    this.ink = (this.print.image as HTMLCanvasElement).getContext('2d')!;
    this.thing = new Thing(bench, 'report', 0.085, cardGrip, rest, { dropped: () => undefined },
      (name, reach, grip, start, events) => new Card(name, reach, grip, card.h / 2, bench.hands.eye, start, events));
    const root = moving(new Group());
    root.add(moving(new Mesh(cardShape(card.w, card.h) as BufferGeometry, new MeshBasicMaterial({ map: this.print }))));
    const edge = moving(slab(root, card.w - 0.001, 0.0004, card.h - 0.001, 0.002, flat(0xd9c690)));
    edge.position.y = 0;
    this.thing.fill(root);
    this.stand.visible = false;
    bench.unseen.push(this.print);
  }

  show({ report }: DeskState) {
    this.stand.visible = this.thing.node.visible = this.thing.carry.on = Boolean(report);
    if (!report) {
      this.shown = undefined;
      return;
    }
    const key = JSON.stringify(report);
    if (key === this.shown) return;
    if (!this.shown?.includes(report.id)) this.up = 0;
    this.shown = key;
    draw(this.ink, report);
    this.print.needsUpdate = true;
  }

  update(dt: number) {
    if (!this.stand.visible) return;
    if (this.up < 1) {
      this.up = Math.min(1, this.up + dt / 0.6);
      const left = 1 - this.up;
      this.stand.scale.setScalar(1 - left * left * left * 0.999);
    }
    this.thing.update(dt);
  }
}
