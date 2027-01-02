import { Group, Mesh, MeshBasicMaterial, Vector3, type BufferGeometry, type CanvasTexture, type Object3D } from '@iwsdk/core';
import type { Archetype } from '../../../shared/aircraft.ts';
import { arcadeAircraft } from '../../../shared/missions/plan.ts';
import { items, type Item } from '../../../shared/progression.ts';
import { ball, box, brass, drum, flat, fuse, group, matte, moving, pi, ring, slab, station, steel, texture } from '../dispatch/parts.ts';
import type { Sheet } from '../dispatch/print.ts';
import { at, cabinet, chest, counter, podium, row, till as tillBody, top } from './bench.ts';
import { amber, Figures, glows, green, letters, panel, plane, spot, word } from './fittings.ts';
import { Card, Crank, Perched, Slide } from './hands.ts';
import type { DeskState, Drawer, Refusal, Shelf } from './state.ts';
import type { Table } from './table.ts';
import { cardGrip, cardShape, Thing, toyGrip, type Bench } from './things.ts';
import { charm, itemBack, itemName, livery, orange, planeWord, yellow } from './toys.ts';

// What the player owns and what is for sale (ADR 98): every toy aircraft along one shelf, trinkets in coloured drawers, and
// the till that turns one into the other.

/** Along the shelf from the map: one-seaters, then those with a gunner. Each has its place whether it is owned or for sale. */
const planes: readonly Archetype[] = ['trainer', 'swift', 'bulwark', 'helicopter', 'fortress', 'bomber'];
/** Every drawer has a place of its own, from the top, so the player learns where things are. */
const slots: readonly (readonly Drawer['holds'][])[] = [
  ['trainer', 'swift', 'bulwark', 'helicopter'],
  ['weapons', 'upgrades', 'fortress', 'bomber'],
];
const drawerPaint = { ...livery, weapons: 0x24434d, upgrades: 0x5b4a36 },
  drawerWord = { ...planeWord, weapons: 'WEAPONS', upgrades: 'UPGRADES' };
/** Every toy is turned half towards the player, as the big one outside is, which also takes the least room on a step. */
const facing = pi - 0.8;
const css = (color: number) => '#' + color.toString(16).padStart(6, '0');

// ---- Cards ---------------------------------------------------------------------------------------------------------

const card = { w: 0.082, h: 0.108 },
  px = 3900,
  W = card.w * px,
  H = card.h * px;

function lines(c: CanvasRenderingContext2D, text: string, size: number, room: number) {
  c.font = `900 ${size}px "DejaVu Sans", Arial, sans-serif`;
  const out: string[] = [];
  for (const next of text.split(' ')) {
    const last = out.at(-1);
    if (last !== undefined && c.measureText(`${last} ${next}`).width * 0.84 <= room) out[out.length - 1] = `${last} ${next}`;
    else out.push(next);
  }
  return out;
}

const pictures = new Map<Item, CanvasTexture>();
/** The two sides of a card, side by side in one picture. It is drawn once. */
function cardPicture(item: Item, { unseen }: Bench) {
  let picture = pictures.get(item);
  if (!picture) {
    pictures.set(item, (picture = drawCard(item)));
    unseen.push(picture);
  }
  return picture;
}
function drawCard(item: Item) {
  const back = itemBack(item),
    color = back.fits.length === 1 ? livery[back.fits[0]] : 0x24434d;
  return texture(W * 2, H, (c) => {
    c.fillStyle = '#fff3d6';
    c.fillRect(0, 0, W * 2, H);
    c.fillStyle = css(color);
    c.beginPath();
    c.roundRect(10, 10, W - 20, H - 122, 20);
    c.fill();
    c.fillStyle = '#ffffff1c';
    for (let i = 0; i < 9; i++) {
      const a = (i * pi * 2) / 9;
      c.beginPath();
      c.moveTo(W / 2, 160);
      c.arc(W / 2, 160, 146, a, a + 0.32);
      c.fill();
    }
    letters(c, itemName(item), W / 2, H - 86, 38, '#1a2b2e', W - 30);
    c.fillStyle = '#b0301c';
    c.beginPath();
    c.roundRect(W / 2 - 56, H - 60, 112, 50, 14);
    c.fill();
    letters(c, String(items[item].cost), W / 2, H - 33, 40, '#fff3d6', 100);

    c.translate(W, 0);
    c.fillStyle = '#24434d';
    c.beginPath();
    c.roundRect(10, 10, W - 20, 104, 17);
    c.fill();
    letters(c, back.big, W / 2, 65, 54, '#ffd35c', W - 44);
    lines(c, back.text, 28, W - 40).forEach((line, i) => {
      c.save();
      c.translate(20, 146 + i * 36);
      c.scale(0.84, 1);
      c.textAlign = 'left';
      c.textBaseline = 'middle';
      c.fillStyle = '#1a2b2e';
      c.fillText(line, 0, 0);
      c.restore();
    });
    if (back.who) letters(c, `FOR THE ${back.who}`, W / 2, H - 70, 24, '#a5301a', W - 30);
    back.fits.forEach((fits, i) => {
      const wide = (W - 28) / back.fits.length;
      c.fillStyle = css(livery[fits]);
      c.beginPath();
      c.roundRect(14 + i * wide + 2, H - 50, wide - 4, 36, 9);
      c.fill();
      letters(c, planeWord[fits], 14 + (i + 0.5) * wide, H - 31, 21, fits === 'trainer' ? '#33251c' : '#fff3d6', wide - 10);
    });
  });
}

let shape: BufferGeometry | undefined;
const cardGeometry = () => shape ??= cardShape(card.w, card.h);

/** Something from a drawer. For sale, it is wired to its card; owned, it is loose. */
class Trinket {
  readonly thing: Thing<Card>;
  readonly item: Item;
  readonly bed: Group;
  private readonly tray: Object3D;
  private readonly bench: Bench;
  private owned?: boolean;

  constructor(bench: Bench, goods: Goods, item: Item, bed: Group) {
    this.bench = bench;
    this.item = item;
    this.bed = bed;
    this.tray = goods.rest;
    this.thing = new Thing(bench, item, 0.05, cardGrip, bed, {
      taken: () => {
        if (goods.laid === item) bench.act(bench.rules.lay(undefined));
      },
      moved: (at) => goods.offer(at),
      dropped: (at) => {
        goods.offer(undefined);
        if (!goods.over(at)) return this.bed;
        const refused = bench.rules.lay(item);
        bench.act(refused);
        return refused ? this.bed : this.tray;
      },
    }, (name, reach, grip, start, events) => new Card(name, reach, grip, card.h / 2, bench.hands.eye, start, events));
    this.thing.node.name = item;
  }

  show(owned: boolean, laid: boolean) {
    if (owned !== this.owned) {
      this.owned = this.thing.carry.loose = owned;
      const root = moving(new Group()),
        toy = charm(this.item, owned ? 0.042 : 0.05);
      if (!owned) {
        root.add(moving(new Mesh(cardGeometry(), new MeshBasicMaterial({ map: cardPicture(this.item, this.bench) }))));
        toy.position.set(0, 0.0012, -0.014);
        for (const x of [-0.017, 0.017]) ball(root, 0.0018, 0.0012, 0.0018, brass, x, 0.0018, -0.014);
      } else {
        toy.position.set(0, 0.002, -0.01);
        slab(root, 0.066, 0.003, 0.017, 0.003, brass, 0, 0.001, 0.042);
        word(root, itemName(this.item), 0.06, 0.013, '#2a1a10', 0, 0.0031, 0.042);
      }
      toy.rotation.y = 0.4;
      root.add(toy);
      fuse(toy);
      this.thing.fill(root);
    }
    this.thing.rest(laid ? this.tray : this.bed);
  }
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** A drawer: a coloured front with its aircraft's name, and what is inside. It comes all the way out, and its cards stand up as it does. */
class Box {
  readonly holds: Drawer['holds'];
  readonly slide: Slide;
  readonly trinkets: Trinket[] = [];
  private readonly root: Group;
  private readonly inside: Group;
  private readonly lamp: Mesh;
  private readonly beds: Group[];
  private stood = -1;
  static readonly travel = 0.146;
  private static readonly deep = 0.132;

  constructor(bench: Bench, goods: Goods, face: Group, { holds, trinkets }: Drawer) {
    this.holds = holds;
    this.root = moving(group(face, 0, 0, 0.004));
    const color = drawerPaint[holds],
      lean = pi / 2 - 0.36,
      front = slab(this.root, chest.wide - 0.008, 0.012, chest.high - 0.003, 0.005, color, 0, 0, 0.003);
    front.rotation.x = lean;
    const handle = moving(group(this.root, 0, -0.002, 0.0195));
    handle.rotation.x = lean - pi / 2;
    // Dark behind the handle, which would be lost on the trainer's yellow.
    slab(front, 0.112, 0.003, 0.023, 0.006, 0x1d2a2c, 0, 0.0062, 0.003);
    box(handle, 0.088, 0.011, 0.013, yellow);
    for (const x of [-0.036, 0.036]) box(handle, 0.008, 0.007, 0.014, brass, x, 0, -0.01);
    fuse(handle);
    const name = group(this.root, 0, 0, 0.003);
    name.rotation.x = lean;
    word(name, drawerWord[holds], 0.074, 0.021, holds === 'trainer' ? '#33251c' : '#fff3d6', -0.097, 0.0068, 0);
    this.lamp = moving(ball(name, 0.006, 0.006, 0.006, flat(amber), 0.118, 0.008, 0));

    this.inside = moving(group(this.root, 0, 0, -0.006));
    const { deep } = Box,
      w = chest.wide - 0.03,
      wood = 0x7b4427,
      floor = -chest.high / 2 + 0.004;
    slab(this.inside, w, 0.005, deep, 0.004, wood, 0, floor, -deep / 2);
    box(this.inside, w - 0.012, 0.002, deep - 0.01, matte(0x7a2430), 0, floor + 0.0032, -deep / 2);
    for (const x of [-1, 1]) box(this.inside, 0.005, 0.026, deep, wood, (x * (w - 0.005)) / 2, floor + 0.013, -deep / 2);
    box(this.inside, w, 0.026, 0.005, wood, 0, floor + 0.013, -deep + 0.0025);
    const count = trinkets.length,
      size = count > 3 ? 0.78 : 1,
      pitch = count > 3 ? 0.0655 : 0.087;
    this.beds = trinkets.map(({ item }, i) => {
      const bed = moving(group(this.inside, (i - (count - 1) / 2) * pitch, 0, 0));
      bed.scale.setScalar(size);
      this.trinkets.push(new Trinket(bench, goods, item, bed));
      return bed;
    });
    this.stand(0);
    fuse(this.inside);
    fuse(this.root);
    const from = spot(handle, bench.ring);
    this.root.position.z += Box.travel;
    const to = spot(handle, bench.ring);
    this.root.position.z -= Box.travel;
    this.slide = bench.hands.add(
      new Slide(`drawer ${holds}`, 0.05, from, to, (out) => {
        if (out) goods.opened(this);
      }),
    );
    this.slide.glow = glows(handle);
  }

  /** Cards lie flat while the drawer is shut. Each one turns up about its lower edge, a little differently, as if put in by hand. */
  private stand(up: number) {
    if (up === this.stood) return;
    this.stood = up;
    const half = (card.h / 2) * this.beds[0].scale.x,
      floor = -chest.high / 2 + 0.0095;
    this.beds.forEach((bed, i) => {
      const lean = 0.74 * up;
      bed.rotation.set(lean, (i % 2 ? 0.045 : -0.035) * up, 0, 'YXZ');
      // Up clear of the drawer's front, which would hide the name.
      bed.position.y = floor + 0.02 * up + half * Math.sin(lean);
      bed.position.z = -0.014 - 0.012 * up - half * Math.cos(lean);
    });
  }

  show({ trinkets }: Drawer, laid?: Item) {
    trinkets.forEach(({ item, owned }, i) => this.trinkets[i].show(owned, laid === item));
    this.lamp.visible = trinkets.some(({ needed }) => needed);
  }

  update(dt: number) {
    const { travel } = this.slide;
    this.root.position.z = 0.004 + travel * Box.travel;
    this.inside.visible = travel > 0.02;
    this.stand(smooth(Math.max(0, Math.min(1, (travel - 0.45) / 0.5))));
    for (const { thing, bed } of this.trinkets) {
      thing.update(dt);
      thing.carry.on = thing.node.parent !== bed || travel > 0.6;
    }
  }
  remove() {
    this.root.removeFromParent();
  }
}

// ---- Aircraft ------------------------------------------------------------------------------------------------------

/**
 * A toy aircraft on the shelf, and its stand. Touched there, it changes places with the one on the map. Carried off, it
 * goes where the hand puts it or back here. The player's own is in one place at a time: while it stands on the map, its
 * stand is empty and lit green.
 */
class Model {
  readonly kind: Archetype;
  readonly thing: Thing<Perched>;
  private readonly home: Group;
  private readonly tag: Group;
  private readonly lamp: Group;
  private readonly borrowed: Mesh;
  private landed = false;
  /** On the map, and unknown until the desk has been drawn once. */
  private away?: boolean;
  private laid = false;
  from: Shelf['from'] = 'mine';

  constructor(bench: Bench, goods: Goods, kind: Archetype, i: number) {
    this.kind = kind;
    const { table } = goods,
      item = arcadeAircraft[kind],
      { slot, plate } = podium(bench.ring, i);
    moving(slot);
    bench.print.sheet(plate, 0.106, 0.0205, 420, 0, 0.0062, 0)
      .draw(kind, (c, w, h) => letters(c, planeWord[kind], w / 2, h * 0.54, h * 0.92, '#fff3d6', w * 0.98));
    this.home = moving(group(slot, 0, 0.012, 0));
    this.home.rotation.y = facing;
    fuse(slot);
    this.lamp = moving(group(slot));
    drum(this.lamp, 0.0535, 0.008, flat(0x2c9c58), 0, 0.0036, 0, 0.0535, 32);
    ring(this.lamp, 0.0575, 0.0042, flat(green), 0, 0.006);
    fuse(this.lamp);
    this.borrowed = moving(ring(slot, 0.058, 0.0035, orange, 0, 0.004));
    const done = () => bench.rules.hold(undefined);
    const putBack = () => {
      goods.offer(undefined);
      table.leave(this.thing.carry.body.at);
      done();
      bench.act();
    };
    this.thing = new Thing(bench, kind, 0.075, toyGrip, this.home, {
      taken: () => {
        bench.rules.hold(kind);
        if (item && goods.laid === item) bench.rules.lay(undefined);
        bench.act();
      },
      moved: (at) => {
        goods.offer(this.from === 'mine' ? undefined : at);
        table.hover(at, kind);
      },
      dropped: (at) => {
        goods.offer(undefined);
        const site = table.leave(at),
          sold = !site && item && this.from !== 'mine' && goods.over(at);
        const refused = site ? bench.rules.place(kind, site.id) : sold ? bench.rules.lay(item) : undefined;
        const there = site && !refused && table.meets(site.id, kind, this.thing);
        // The big aircraft outside stays until the server has answered, so it does not change twice.
        if (site && !refused && !there) table.land(site.id, this.thing, done);
        else bench.rules.hold(undefined);
        bench.act(refused);
        return refused ? undefined : there ? null : site ? table.landing : sold ? goods.tray : undefined;
      },
      thrown: () => putBack(),
      over: (at) => Boolean(table.over(at)) || Boolean(item && this.from !== 'mine' && goods.over(at)),
      lost: () => putBack(),
    }, (...given) => new Perched(...given, () => this.thing.resting && !this.laid, () => {
      const refused: Refusal | undefined = this.from === 'shop' ? 'BUY FIRST' : bench.rules.pick(kind);
      if (!refused) table.call(kind, this.thing, done);
      bench.act(refused);
    }));
    this.tag = moving(new Group());
    this.tag.rotation.y = -facing;
    const slip = group(this.tag, 0, 0, 0.06);
    slip.rotation.x = 0.9;
    slab(slip, 0.056, 0.003, 0.032, 0.005, matte(0xfff0c4));
    ring(slip, 0.003, 0.001, brass, -0.021, 0.003);
    fuse(this.tag);
    if (item) {
      const cost = moving(group(this.tag, 0, 0, 0.06));
      cost.rotation.x = 0.9;
      word(cost, String(items[item].cost), 0.038, 0.026, '#a5301a', 0.005, 0.0026, 0);
    }
    this.thing.fill(plane(kind, 0.15), this.tag);
    this.thing.node.name = kind;
    this.thing.plane = kind;
  }

  /** Returns whether it waits here for its map to unroll. */
  show({ from, chosen }: Shelf, tray: Object3D | undefined, landing: boolean, table: Table) {
    const { thing, kind } = this;
    this.from = from;
    this.laid = Boolean(tray);
    this.lamp.visible = chosen && from !== 'shop';
    this.borrowed.visible = from === 'friend' && !chosen;
    this.tag.visible = from !== 'mine' && !tray;
    if (landing) {
      this.landed = true;
      return false;
    }
    // A friend's or the shop's stays on the shelf, where it is for sale, and the one on the map is another.
    const away = from === 'mine' && table.has(kind) && !thing.carry.carried,
      wait = away && this.away === false && table.rolling;
    if (away && !wait) {
      if (!this.away) {
        if (this.away === false) table.receive(kind, thing);
        thing.stow(this.home);
      }
    } else if (this.away) {
      const from = table.left(kind);
      if (from) thing.comeFrom(from);
    } else thing.rest(tray ?? this.home, this.landed && chosen);
    this.away = away && !wait;
    thing.node.visible = thing.carry.on = !this.away;
    this.landed = false;
    return wait;
  }
}

// ---- All of it -----------------------------------------------------------------------------------------------------

export class Goods {
  readonly table: Table;
  /** Where an aircraft stands on the till's tray, and where a card leans on it. */
  readonly tray: Group;
  readonly rest: Group;
  private readonly easel: Group;
  laid?: Item;
  private readonly bench: Bench;
  private readonly models: Model[];
  /** The front of each drawer's place. */
  private readonly faces = new Map<Drawer['holds'], Group>();
  /** Plain wood, where the player has no drawer yet. */
  private readonly blanks = new Map<Drawer['holds'], Object3D>();
  /** Every toy aircraft on the shelf. */
  readonly toys: readonly Thing[];
  private drawers: Box[] = [];
  private kept = '';
  private readonly credits: Figures;
  private readonly creditsRow: Group;
  private readonly crank: Crank;
  private readonly arm: Group;
  private readonly lamp: Mesh<BufferGeometry, MeshBasicMaterial>;
  private readonly rim: Mesh;
  private readonly flags: { root: Group; sheet: Sheet }[] = [];
  private flagged = 0;
  private price = '';
  private readonly drop = new Vector3();
  private readonly trayAt: Vector3;

  constructor(bench: Bench, table: Table) {
    this.bench = bench;
    this.table = table;
    const { ring: desk } = bench;
    at.chests.forEach((angle, i) => {
      const body = cabinet(desk, angle);
      slots[i].forEach((holds, n) => {
        const face = moving(row(body, n)),
          blank = moving(group(face, 0, 0, 0.007));
        slab(blank, chest.wide - 0.008, 0.012, chest.high - 0.003, 0.005, 0x8a4a28).rotation.x = pi / 2 - 0.36;
        fuse(blank);
        this.faces.set(holds, face);
        this.blanks.set(holds, blank);
      });
    });
    counter(desk);

    // The till.
    const body = station(desk, at.till[0], at.till[1], top),
      hood = tillBody(body);
    this.tray = moving(group(body, 0, 0.087, 0.072));
    this.tray.rotation.y = facing;
    // A card stands on a brass ledge and leans back, clear of the tray and below the player's credits.
    this.easel = moving(group(body, 0, 0.0875, 0.149));
    this.easel.rotation.x = 0.6;
    box(this.easel, 0.06, 0.003, 0.004, brass, 0, 0.008, 0.0035);
    box(this.easel, 0.07, 0.006, 0.006, brass, 0, 0, 0.001);
    for (const x of [-0.02, 0.02]) box(this.easel, 0.005, 0.0025, 0.07, brass, x, -0.0025, -0.034);
    this.rest = moving(group(this.easel, 0, 0.0012, -0.001 - card.h / 2));
    fuse(this.easel);
    this.trayAt = spot(this.tray, desk);
    this.rim = moving(ring(body, 0.072, 0.0035, flat(green), 0, 0.085, 0.072));
    this.rim.visible = false;
    const face = panel(hood, 0, 0.045, 0.0435);
    slab(face, 0.134, 0.006, 0.05, 0.006, brass, 0, 0.001, 0);
    this.creditsRow = moving(group(face, 0, 0.017, 0));
    this.credits = new Figures(this.creditsRow, 4, 0.029, 0.021, 0.026);
    for (let i = 0; i < 3; i++) {
      const root = moving(group(hood, (i - 1) * 0.05, 0.09, 0));
      box(root, 0.003, 0.05, 0.003, brass, 0, 0, 0);
      const plate = group(root, 0, 0.052, 0);
      plate.rotation.x = pi / 2 - 0.12;
      slab(plate, 0.046, 0.004, 0.062, 0.006, 0xb0301c);
      const sheet = bench.print.sheet(plate, 0.04, 0.056, 72, 0, 0.003, 0);
      fuse(root);
      root.visible = sheet.shown = false;
      this.flags.push({ root, sheet });
    }
    this.arm = moving(group(body, 0.142, 0.105, -0.03));
    this.arm.rotation.x = -0.25;
    drum(this.arm, 0.018, 0.03, 0xd9a02f, -0.008, 0, 0).rotation.z = pi / 2;
    box(this.arm, 0.009, 0.115, 0.014, steel, 0.01, 0.055, 0);
    const knob = moving(drum(this.arm, 0.0125, 0.062, yellow, 0.036, 0.108, 0, 0.0125, 16));
    knob.rotation.z = pi / 2;
    const middle = spot(this.arm, desk, 0.036, 0, 0),
      handle = spot(this.arm, desk, 0.036, 0.108, 0),
      left = spot(this.arm, desk, -0.964, 0, 0).sub(middle);
    this.crank = bench.hands.add(new Crank('crank', 0.06, middle, handle, left, () => bench.act(bench.rules.crank())));
    this.crank.glow = glows(knob);
    fuse(this.arm);
    this.lamp = moving(ball(body, 0.009, 0.009, 0.009, new MeshBasicMaterial(), 0.09, 0.088, 0.03)) as Mesh<BufferGeometry, MeshBasicMaterial>;

    this.models = planes.map((kind, i) => new Model(bench, this, kind, i));
    this.toys = this.models.map(({ thing }) => thing);
  }

  /** Where the till's tray is, for the emulated hands of the tests. */
  targets(add: (name: string, at: Vector3, normal: Vector3) => void) {
    add('desk/on till', this.trayAt, new Vector3(0, 1, 0));
  }
  /** Whether something let go at `room` is over the till's tray. */
  over(room: Vector3) {
    const { ring: desk, room: root } = this.bench;
    desk.worldToLocal(root.localToWorld(this.drop.copy(room)));
    return (
      Math.hypot(this.drop.x - this.trayAt.x, this.drop.z - this.trayAt.z) < 0.1 && this.drop.y > this.trayAt.y - 0.04 && this.drop.y < this.trayAt.y + 0.2
    );
  }
  /** Lights the tray's edge while something for sale is held above it. */
  offer(room: Vector3 | undefined) {
    this.rim.visible = Boolean(room && this.over(room));
  }
  /** Only one drawer stands open, because they are above each other. */
  opened(box: Box) {
    for (const other of this.drawers) if (other !== box) other.slide.send(false);
  }

  show({ shelf, drawers, till }: DeskState) {
    const { bench } = this;
    this.laid = till.tray;
    const kept = JSON.stringify(drawers.map(({ holds, trinkets }) => [holds, trinkets.map(({ item }) => item)]));
    if (kept !== this.kept) {
      this.kept = kept;
      const open = this.drawers.find(({ slide }) => slide.travel > 0.5)?.holds;
      for (const box of this.drawers) {
        box.remove();
        bench.hands.remove(box.slide);
        for (const { thing } of box.trinkets) {
          bench.hands.remove(thing.carry);
          thing.node.removeFromParent();
        }
      }
      this.drawers = drawers.map((drawer) => new Box(bench, this, this.faces.get(drawer.holds)!, drawer));
      for (const [holds, blank] of this.blanks) blank.visible = !this.drawers.some((box) => box.holds === holds);
      if (open) this.drawers.find(({ holds }) => holds === open)?.slide.send(true);
    }
    this.drawers.forEach((box, i) => box.show(drawers[i], till.tray));
    let wait = false;
    this.models.forEach((model, i) => {
      const tray = till.tray && arcadeAircraft[model.kind] === till.tray ? this.tray : undefined;
      if (model.show(shelf[i], tray, this.table.expects(model.thing), this.table)) wait = true;
    });
    if (wait) this.table.wait();
    this.creditsRow.visible = till.credits !== undefined;
    this.credits.set(String(Math.min(9999, till.credits ?? 0)));
    this.easel.visible = this.drawers.some(({ trinkets }) => trinkets.some(({ item }) => item === till.tray));
    this.crank.on = Boolean(till.tray);
    this.lamp.material.color.set(!till.tray ? 0x4a453a : till.ready ? green : 0xff5a3c);
    const price = till.price === undefined ? '' : String(till.price);
    if (price)
      this.flags.forEach(({ sheet }, i) => sheet.draw(price[i] ?? '', (c, w, h) => letters(c, price[i] ?? '', w / 2, h * 0.54, h * 0.92, '#fff3d6', w * 0.96)));
    this.price = price;
  }

  update(dt: number) {
    this.credits.update(dt);
    this.arm.rotation.x = -0.25 + this.crank.round * 2 * pi;
    const up = this.price ? 1 : 0;
    if (this.flagged !== up) {
      this.flagged += Math.max(-dt * 5, Math.min(dt * 5, up - this.flagged));
      for (const { root, sheet } of this.flags) {
        root.visible = sheet.shown = this.flagged > 0.02;
        root.position.y = 0.03 + 0.062 * this.flagged;
      }
      this.bench.stale = true;
    }
    for (const { thing } of this.models) thing.update(dt);
    for (const box of this.drawers) box.update(dt);
  }

  /** The aircraft in the player's hand. */
  get holding() {
    return this.models.find(({ thing }) => thing.carry.carried)?.kind;
  }
  settle() {
    this.credits.settle();
  }
}
