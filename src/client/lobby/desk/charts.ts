import { BufferGeometry, Float32BufferAttribute, Group, Mesh, Quaternion, Vector3, type Object3D } from '@iwsdk/core';
import { body, box, brass, deg, drum, flat, fuse, group, moving, pi, ring, slab, station } from '../dispatch/parts.ts';
import { at, top } from './bench.ts';
import { amber, word } from './fittings.ts';
import type { Hold } from './hands.ts';
import type { Chart, DeskState } from './state.ts';
import type { Table } from './table.ts';
import { Thing, type Bench } from './things.ts';

// The maps that are not on the table (ADR 99). Each stands rolled up in a bin beside it, with its name on a tag. A hand
// takes one out and lays it on the table, where it unrolls over the map that was there, and that one goes back in the bin.

interface Look { word: string; band: number; sea: number; shore: number; land: number; hill: number }
const looks: Record<Chart, Look> = {
  islands: { word: 'ISLANDS', band: 0x12708f, sea: 0x1aa6c4, shore: 0xf0dba0, land: 0x7fae35, hill: 0x4f8a34 },
  'hollow-coast': { word: 'HOLLOW COAST', band: 0x8a5a24, sea: 0x1d8fae, shore: 0xf0dba0, land: 0xcf9a4e, hill: 0xa86a34 },
  veteran: { word: 'VETERAN', band: 0x9c211d, sea: 0x3a1b22, shore: 0xe2a25c, land: 0xa8302a, hill: 0x6e1d1e },
};
const order = Object.keys(looks) as Chart[];
export const paper = 0xf1e2bb;
/** A roll's radius and length, and how far it is from where a hand takes it up to its tag and down to its middle. */
export const roll = { r: 0.0205, long: 0.205, tag: 0.042, middle: 0.028 };
/** Upright in the fist, with its tag above the hand. */
const grip: Hold = { at: new Vector3(0, 0.045, -0.02), turn: new Quaternion() };
/** How each place in the bin leans, how far out of it the roll stands, and how near the front it is. */
const sockets = [
  { lean: -19, up: 0.147, z: 0.012 },
  { lean: -2, up: 0.184, z: -0.018 },
  { lean: 15, up: 0.147, z: 0.012 },
] as const;

/** The colour of a printed map at `u` round the roll and `v` along it, from 0 to 1. The same map every time. */
function print({ sea, shore, land, hill }: Look, u: number, v: number) {
  const high = Math.sin(u * 9.4 + 1.3) * Math.cos(v * 7.1 - 0.6) + 0.55 * Math.sin(u * 17 - v * 13) + 0.3 * Math.cos(u * 5 + v * 21);
  return v < 0.05 || v > 0.95 ? paper : high > 0.85 ? hill : high > 0.3 ? land : high > 0.12 ? shore : sea;
}

/** A sheet rolled up with its map outside and its free edge a little open. The origin is where a hand takes it. */
export function rolled(p: Object3D, chart: Chart) {
  const { r, long, middle } = roll,
    look = looks[chart],
    turns = 2.1,
    steps = 54,
    rows = 14,
    at = (i: number) => {
      const t = i / steps, loose = Math.max(0, t - 0.9) / 0.1;
      return { a: t * turns * 2 * pi + 0.5, r: r * (0.62 + 0.38 * Math.min(1, t / 0.9)) + 0.007 * loose * loose };
    },
    sheets = new Map<number, number[]>();
  const face = (color: number, ...corners: readonly (readonly [number, number, number])[]) => {
    if (!sheets.has(color)) sheets.set(color, []);
    for (const i of [0, 1, 2, 0, 2, 3]) sheets.get(color)!.push(...corners[i]);
  };
  for (let i = 0; i < steps; i++) {
    const from = at(i), to = at(i + 1), outside = i > steps * (1 - 1.12 / turns);
    const corner = (e: typeof from, y: number, thin = 0) => [Math.sin(e.a) * (e.r - thin), y, Math.cos(e.a) * (e.r - thin)] as const;
    // Only the outer turn is ever seen from outside, and the rest only at the ends, as the paper's edge.
    for (let j = 0; outside && j < rows; j++) {
      const low = (j / rows - 0.5) * long - middle, top = ((j + 1) / rows - 0.5) * long - middle;
      face(print(look, i / steps, (j + 0.5) / rows), corner(from, low), corner(to, low), corner(to, top), corner(from, top));
      if (i > steps * 0.9) face(paper, corner(to, low, 0.0008), corner(from, low, 0.0008), corner(from, top, 0.0008), corner(to, top, 0.0008));
    }
    for (const side of [1, -1]) {
      const y = side * long / 2 - middle, a = corner(from, y), b = corner(to, y), c = corner(to, y, 0.0022), d = corner(from, y, 0.0022);
      if (side > 0) face(paper, a, b, c, d);
      else face(paper, d, c, b, a);
    }
  }
  for (const [color, position] of sheets) {
    const shape = new BufferGeometry();
    shape.setAttribute('position', new Float32BufferAttribute(position, 3));
    shape.setIndex(Array.from({ length: position.length / 3 }, (_, i) => i));
    shape.computeVertexNormals();
    body(p, shape, color);
  }
  drum(p, r * 0.6, long - 0.006, 0x8f7448, 0, -middle, 0, r * 0.6, 16);
}

/** The bin. Both desks have one. */
export function bin(root: Group) {
  const g = station(root, at.bin[0], at.bin[1], top);
  drum(g, 0.05, 0.012, brass, 0, 0.006, 0, 0.047, 28);
  drum(g, 0.04, 0.078, 0x5a2c1a, 0, 0.048, 0, 0.05, 28);
  ring(g, 0.05, 0.004, brass, 0, 0.087);
  ring(g, 0.0445, 0.0026, brass, 0, 0.044);
  drum(g, 0.047, 0.002, 0x1d100a, 0, 0.0868, 0, 0.047, 24);
  return g;
}
/** Where roll `i` stands in the bin. */
export function slot(bin: Object3D, i: number) {
  const { lean, up, z } = sockets[i],
    g = group(bin, 0, 0.02, z);
  g.rotation.z = -lean * deg;
  return group(g, 0, up, 0);
}

class Roll {
  readonly id: Chart;
  readonly thing: Thing;
  private readonly home: Group;
  private readonly hint: Mesh;
  private out = false;

  constructor(bench: Bench, table: Table, id: Chart, home: Group) {
    this.id = id;
    this.home = moving(home);
    const model = moving(new Group());
    rolled(model, id);
    const tag = group(model, 0, roll.tag, roll.r + 0.006), { word: name, band } = looks[id], wide = name.length > 8 ? 0.096 : 0.07;
    tag.rotation.x = pi / 2 - 0.3;
    this.hint = moving(slab(tag, wide + 0.016, 0.003, 0.041, 0.009, flat(amber), 0, -0.002, 0));
    slab(tag, wide, 0.005, 0.027, 0.005, brass);
    slab(tag, wide - 0.005, 0.004, 0.022, 0.004, band, 0, 0.002);
    word(tag, name, wide - 0.012, 0.017, '#fff3d6', 0, 0.0045, 0);
    box(tag, 0.012, 0.012, 0.008, brass, 0, -0.005, 0);
    for (const y of [roll.tag - 0.004, -0.06]) ring(model, roll.r + 0.0006, 0.0016, band, 0, y);
    fuse(model);
    this.thing = new Thing(bench, `chart ${id}`, 0.078, grip, this.home, {
      moved: (at) => table.offer(table.under(at)),
      dropped: (at) => {
        table.offer(false);
        if (!table.under(at)) return undefined;
        bench.rules.spread(id);
        bench.act();
        return undefined;
      },
    });
    this.thing.fill(model);
  }

  show(there: boolean, spread: boolean, next: boolean) {
    const { thing } = this, { node } = thing;
    this.hint.visible = next;
    // Its paper is on the table now. It comes back once another map covers it.
    this.out = there && spread;
    if (!there || spread) {
      node.visible = thing.carry.on = false;
      thing.rest(this.home, true);
    } else if (!this.thing.node.visible) this.back = true;
  }
  private back = false;

  update(now: number, dt: number, table: Table) {
    const { thing } = this;
    if (this.back && !this.out && !table.rolling) {
      this.back = false;
      thing.node.visible = thing.carry.on = true;
      if (table.met) thing.emerge(table.edge);
    }
    if (this.hint.visible) this.hint.scale.set(1 + 0.05 * Math.sin(now / 260), 1, 1 + 0.16 * Math.sin(now / 260));
    thing.update(dt);
  }
}

/** The bin beside the map, and the maps in it. */
export class Charts {
  private readonly rolls: Roll[];
  private readonly table: Table;

  constructor(bench: Bench, table: Table) {
    this.table = table;
    const body = bin(bench.ring);
    this.rolls = order.map((id, i) => new Roll(bench, table, id, slot(body, i)));
  }

  show({ map: { chart, charts } }: DeskState) {
    for (const roll of this.rolls) {
      const entry = charts.find(({ id }) => id === roll.id);
      roll.show(Boolean(entry), chart === roll.id, Boolean(entry?.next));
    }
  }

  update(now: number, dt: number) {
    for (const roll of this.rolls) roll.update(now, dt, this.table);
  }
}
