import { BufferAttribute, BufferGeometry, Group, Mesh, MeshBasicMaterial, Vector3, type Object3D } from '@iwsdk/core';
import type { Archetype } from '../../../shared/aircraft.ts';
import { arcadeAircraft } from '../../../shared/missions/plan.ts';
import { items, type Item } from '../../../shared/progression.ts';
import { ball, box, brass, drum, flat, fuse, group, matte, moving, pi, ring, slab, station, steel, texture } from '../dispatch/parts.ts';
import type { Sheet } from '../dispatch/print.ts';
import { at, shop, tier, till as tillBody, timber, top } from './bench.ts';
import { amber, Figures, glows, green, letters, panel, plane, plinth, spot, word } from './fittings.ts';
import { Crank, Slide } from './hands.ts';
import type { DeskState, Drawer, Shelf } from './state.ts';
import type { Table } from './table.ts';
import { cardGrip, Thing, toyGrip, type Bench } from './things.ts';
import { charm, itemBack, itemName, livery, orange, planeWord, yellow } from './toys.ts';

// What the player owns and what is for sale (ADR 98): toy aircraft on two shelves, trinkets in coloured drawers, and the
// till that turns one into the other.

const planes: readonly Archetype[] = ['trainer', 'swift', 'bulwark', 'helicopter', 'fortress', 'bomber'];
/** Degrees round the ring and metres from its middle, on the player's shelf and on the shop's. One-seaters stand in front. */
const mine: Record<Archetype, readonly [number, number]> = {
  trainer: [54, 0.475],
  swift: [84, 0.475],
  bulwark: [48, 0.65],
  helicopter: [66, 0.65],
  fortress: [84, 0.65],
  bomber: [102, 0.65],
};
const theirs: Record<Archetype, readonly [number, number]> = {
  trainer: [204, 0.475],
  swift: [172, 0.475],
  bulwark: [201, 0.475],
  helicopter: [168, 0.65],
  fortress: [189, 0.65],
  bomber: [210, 0.65],
};
/** Every toy is turned three quarters towards the player. */
const facing = pi - 0.5;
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

/** The two sides of a card, side by side in one picture. */
function cardPicture(item: Item) {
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

let cardShape: BufferGeometry | undefined;
/** One mesh with a face on each side, a millimetre apart. */
function cardGeometry() {
  if (cardShape) return cardShape;
  const position: number[] = [],
    uv: number[] = [],
    x = card.w / 2,
    z = card.h / 2;
  for (const back of [0, 1]) {
    const y = back ? -0.0006 : 0.0006,
      flip = back ? -1 : 1;
    // Turned over about its long side, the words on the back are the right way up.
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      position.push((u * 2 - 1) * x * flip, y, (1 - v * 2) * z);
      uv.push((u + back) / 2, v);
    }
  }
  cardShape = new BufferGeometry();
  cardShape.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  cardShape.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  cardShape.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  return cardShape;
}

/** Something from a drawer. For sale, it is wired to its card; owned, it is loose. */
class Trinket {
  readonly thing: Thing;
  readonly item: Item;
  readonly bed: Group;
  private readonly tray: Object3D;
  private owned?: boolean;

  constructor(bench: Bench, goods: Goods, item: Item, bed: Group) {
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
    });
    this.thing.node.name = item;
  }

  show(owned: boolean, laid: boolean) {
    if (owned !== this.owned) {
      this.owned = owned;
      const root = moving(new Group()),
        toy = charm(this.item, owned ? 0.042 : 0.05);
      if (!owned) {
        root.add(moving(new Mesh(cardGeometry(), new MeshBasicMaterial({ map: cardPicture(this.item) }))));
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

/** A drawer: a coloured front with its aircraft's name, and what is inside. */
class Box {
  readonly plane?: Archetype;
  readonly slide: Slide;
  readonly trinkets: Trinket[] = [];
  private readonly root: Group;
  private readonly inside: Group;
  private readonly lamp: Mesh;
  static readonly travel = 0.185;

  constructor(bench: Bench, goods: Goods, chest: Group, row: number, { plane: kind, trinkets }: Drawer) {
    this.plane = kind;
    this.root = moving(group(chest, 0, -row * 0.046 - 0.005, 0));
    const color = kind ? livery[kind] : 0x24434d,
      front = slab(this.root, 0.27, 0.018, 0.04, 0.005, color, 0, 0, 0.006);
    front.rotation.x = pi / 2 - 0.55;
    const handle = moving(group(this.root));
    box(handle, 0.09, 0.01, 0.014, yellow, 0, 0.004, 0.02);
    fuse(handle);
    const name = group(this.root, -0.086, 0.0085, 0.0135);
    name.rotation.x = pi / 2 - 0.55;
    word(name, kind ? planeWord[kind] : 'SHARED', 0.07, 0.02, kind === 'trainer' ? '#33251c' : '#fff3d6', 0, 0.0008, 0);
    this.lamp = moving(ball(this.root, 0.006, 0.006, 0.006, flat(amber), 0.1, 0.009, 0.016));

    const rows = trinkets.length > 4 ? 2 : 1,
      deep = rows > 1 ? 0.25 : 0.16;
    this.inside = moving(group(this.root));
    const wood = 0x7b4427;
    slab(this.inside, 0.262, 0.006, deep, 0.004, wood, 0, -0.017, -deep / 2);
    box(this.inside, 0.25, 0.003, deep - 0.012, matte(0x7a2430), 0, -0.0125, -deep / 2);
    for (const x of [-0.128, 0.128]) box(this.inside, 0.006, 0.034, deep, wood, x, -0.003, -deep / 2);
    if (rows > 1) box(this.inside, 0.25, 0.05, 0.1, wood, 0, 0.01, -0.19);
    const across = rows > 1 ? 4 : trinkets.length;
    trinkets.forEach(({ item }, i) => {
      const back = i >= across,
        column = i % across,
        pitch = rows > 1 ? 0.061 : 0.082;
      const bed = moving(group(this.inside, (column - (across - 1) / 2) * pitch, back ? 0.052 : 0.006, back ? -0.165 : -0.076));
      // Leaning towards the player, each one a little differently, as if put down by hand.
      bed.rotation.set(back ? 0.75 : 0.36, column % 2 ? 0.06 : -0.05, 0, 'YXZ');
      if (rows > 1) bed.scale.setScalar(0.74);
      this.trinkets.push(new Trinket(bench, goods, item, bed));
    });
    fuse(this.inside);
    fuse(this.root);
    const from = spot(this.root, bench.ring, 0, 0.004, 0.024),
      to = spot(this.root, bench.ring, 0, 0.004, 0.024 + Box.travel);
    this.slide = bench.hands.add(
      new Slide(`drawer ${kind ?? 'shared'}`, 0.05, from, to, (out) => {
        if (out) goods.opened(this);
      }),
    );
    this.slide.glow = glows(handle);
  }

  show({ trinkets }: Drawer, laid?: Item) {
    trinkets.forEach(({ item, owned }, i) => this.trinkets[i].show(owned, laid === item));
    this.lamp.visible = trinkets.some(({ needed }) => needed);
  }

  update(dt: number) {
    const { travel } = this.slide;
    this.root.position.z = travel * Box.travel;
    this.inside.visible = travel > 0.02;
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

/** A toy aircraft on one of the shelves. */
class Model {
  readonly kind: Archetype;
  readonly thing: Thing;
  private readonly own: Group;
  private readonly sale: Group;
  /** Where it stands on each shelf. */
  private readonly home: Group;
  private readonly stall: Group;
  private readonly tag: Group;
  private readonly borrowed: Mesh;
  from: Shelf['from'] = 'mine';

  constructor(bench: Bench, goods: Goods, kind: Archetype) {
    this.kind = kind;
    const { table } = goods,
      item = arcadeAircraft[kind];
    const place = ([angle, r]: readonly [number, number]) => {
      const slot = moving(station(bench.ring, angle, r, top + (r < 0.56 ? 0.024 : 0.132))),
        stand = moving(group(slot, 0, 0.012, 0));
      plinth(slot, 0.058);
      stand.rotation.y = facing;
      fuse(slot);
      return [slot, stand] as const;
    };
    [this.own, this.home] = place(mine[kind]);
    [this.sale, this.stall] = place(theirs[kind]);
    this.borrowed = moving(ring(this.own, 0.058, 0.0035, orange, 0, 0.004));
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
        // The big aircraft outside stays until the server has answered, so it does not change twice.
        if (site && !refused) table.land(site.id, this.thing, () => bench.rules.hold(undefined));
        else bench.rules.hold(undefined);
        bench.act(refused);
        return refused ? undefined : site ? table.landing : sold ? goods.tray : undefined;
      },
    });
    this.tag = moving(new Group());
    this.tag.rotation.y = -facing;
    const slip = group(this.tag, 0, -0.006, 0.066);
    slip.rotation.x = 0.9;
    slab(slip, 0.056, 0.003, 0.032, 0.005, matte(0xfff0c4));
    ring(slip, 0.003, 0.001, brass, -0.021, 0.003);
    fuse(this.tag);
    if (item) {
      const cost = moving(group(this.tag, 0, -0.006, 0.066));
      cost.rotation.x = 0.9;
      word(cost, String(items[item].cost), 0.038, 0.026, '#a5301a', 0.005, 0.0026, 0);
    }
    this.thing.fill(plane(kind, 0.15), this.tag);
    this.thing.node.name = kind;
  }

  show({ from }: Shelf, flying: boolean, tray: Object3D | undefined, landing: boolean) {
    this.from = from;
    this.own.visible = from !== 'shop';
    this.sale.visible = from === 'shop';
    this.borrowed.visible = from === 'friend';
    this.tag.visible = from !== 'mine' && !tray;
    if (landing) return;
    const { thing } = this;
    thing.node.visible = !flying || thing.carry.carried;
    thing.rest(tray ?? (from === 'shop' ? this.stall : this.home));
    thing.carry.on = thing.node.visible;
  }
}

// ---- All of it -----------------------------------------------------------------------------------------------------

export class Goods {
  readonly table: Table;
  /** Where an aircraft stands on the till's tray, and where a card leans on it. */
  readonly tray: Group;
  readonly rest: Group;
  laid?: Item;
  private readonly bench: Bench;
  private readonly models: Model[];
  private readonly chests: Group[];
  private readonly shopWood: Group;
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
    const { ring: desk } = bench,
      wood = timber();
    tier(desk, at.shelf, false, wood);
    tier(desk, at.shelf, true, wood);
    this.shopWood = moving(group(desk));
    shop(this.shopWood);
    fuse(this.shopWood);

    // The till.
    const body = station(desk, at.till[0], at.till[1], top),
      hood = tillBody(body);
    this.tray = moving(group(body, 0, 0.087, 0.072));
    this.tray.rotation.y = facing;
    this.rest = moving(group(body, 0, 0.1, 0.078));
    this.rest.rotation.x = 0.5;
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

    this.chests = at.drawers.map(([angle, r]) => moving(station(desk, angle, r, top - 0.062)));
    this.models = planes.map((kind) => new Model(bench, this, kind));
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

  show({ shelf, drawers, till, map }: DeskState) {
    const { bench } = this;
    this.laid = till.tray;
    const kept = JSON.stringify(drawers.map(({ plane: kind, trinkets }) => [kind, trinkets.map(({ item }) => item)]));
    if (kept !== this.kept) {
      this.kept = kept;
      const open = this.drawers.find(({ slide }) => slide.travel > 0.5)?.plane;
      for (const box of this.drawers) {
        box.remove();
        bench.hands.remove(box.slide);
        for (const { thing } of box.trinkets) {
          bench.hands.remove(thing.carry);
          thing.node.removeFromParent();
        }
      }
      // The drawers fill the first chest from the top, then the second.
      const tall = Math.max(4, Math.ceil(drawers.length / 2));
      this.drawers = drawers.map((drawer, i) => new Box(bench, this, this.chests[i < tall ? 0 : 1], i % tall, drawer));
      if (open) this.drawers.find(({ plane: kind }) => kind === open)?.slide.send(true);
    }
    this.drawers.forEach((box, i) => box.show(drawers[i], till.tray));
    const flying = new Set(map.sites.flatMap(({ solid }) => solid?.filter(({ crew }) => crew.includes('me')).map(({ plane: kind }) => kind) ?? []));
    this.models.forEach((model, i) =>
      model.show(
        shelf[i],
        flying.has(model.kind),
        till.tray && arcadeAircraft[model.kind] === till.tray ? this.tray : undefined,
        this.table.expects(model.thing),
      ),
    );
    this.shopWood.visible = shelf.some(({ from }) => from === 'shop');
    this.creditsRow.visible = till.credits !== undefined;
    this.credits.set(String(Math.min(9999, till.credits ?? 0)));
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
