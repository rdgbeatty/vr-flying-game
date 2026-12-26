import { Color, Group } from '@iwsdk/core';
import { PaintMaterial } from '../../../look/paint-material.ts';
import type { Activity } from '../../../shared/missions/catalog.ts';
import { aircraft } from './hangar.ts';
import { aircraftRack, signCount, type DispatchModel, type DispatchState, type Slip } from './model.ts';
import {
  arc, badge, ball, box, brass, dark, deg, drum, edge, enamel, fuse, group, ivory, matte, metal, moving, pi, ring, screw, shadow, slab, station,
  steel, teal, walnut,
} from './parts.ts';
import { line, Print, words, type Sheet } from './print.ts';
import { Relief } from './relief.ts';
import { Targets } from './targets.ts';

type Rack = typeof aircraftRack[number];
const ink = '#132f39', cream = '#fff0c8', amber = '#ffbc5e', orange = '#c44523', gold = '#ffd665', dim = '#b9aa8c';
const top = .8, angle = 51;

/** A part whose colour says something: chosen, locked, lit. */
const signal = (color: number, gloss = 0) => new PaintMaterial({ color, gloss });
const colors = { chosen: new Color(0x9c2a12), over: new Color(0xe07a1f), rest: new Color(teal), locked: new Color(0x4b4843),
  suggested: new Color(0x2f7fa3), brass: new Color(0xc98a34), gold: new Color(0xffcd47) };

function printSlip(sheet: Sheet, { kind, title, detail, note }: Slip) {
  const paper = kind === 'crew' || kind === 'code' ? '#ffcb68' : '#fff1c9';
  sheet.draw([kind, title, detail, note].join('|'), (c, w, h) => {
    c.scale(w / 600, h / 850);
    c.fillStyle = kind === 'blank' ? '#d9cba4' : paper; c.fillRect(0, 0, 600, 850);
    c.fillStyle = kind === 'new' ? '#174852' : '#da502a'; c.fillRect(0, 0, 600, 32);
    if (kind !== 'blank') badge(c, 300, 116, 61);
    c.fillStyle = ink;
    for (let i = 16; i < 590; i += 22) c.fillRect(i, 197, 13, 4);
    line(c, title.toUpperCase(), 300, 281, 94, ink, 554);
    c.fillRect(32, 352, 536, 7);
    line(c, detail.toUpperCase(), 300, 410, 67, ink, 540);
    line(c, note.toUpperCase(), 300, 501, 54, orange, 540);
    for (let i = 0; i < 6; i++) c.fillRect(38, 584 + 38 * i, 524, 2);
  });
}

/** The desk and everything on it that moves. It reads the model's state; `Dispatch` handles the pointing. */
export class Desk {
  readonly targets = new Targets();
  readonly print = new Print();
  readonly relief: Relief;
  readonly signs: Group[] = [];
  private readonly model: DispatchModel;
  private readonly signSheets: Sheet[] = [];
  private readonly signFaces: PaintMaterial[] = [];
  private readonly signPins: PaintMaterial[] = [];
  private readonly bays: { craft: Group; rim: PaintMaterial; sheet: Sheet; plane?: Rack }[] = [];
  private readonly slips: { bundle: Group; sheet: Sheet; caption: Sheet }[] = [];
  private readonly lamps: { glass: PaintMaterial; name: Sheet; check: Sheet }[] = [];
  private readonly turners = moving(new Group());
  private readonly turnerSheets: Sheet[] = [];
  private readonly card = moving(new Group());
  private readonly cardSheet: Sheet;
  private readonly brief: Sheet;
  private readonly holder: Sheet;
  private readonly placard: Sheet;
  private readonly key: Group;
  private readonly models = new Map<string, Group>();

  constructor(parent: Group, model: DispatchModel) {
    this.model = model;
    const root = moving(group(parent)), { print, targets } = this;
    this.carcass(root);
    const table = group(root, 0, .885, -.787);
    table.rotation.x = 10 * deg;
    shadow(root, 1.04, .8, .016, .802, -.787, .85);
    this.rim(table);
    // The tall slips come first, so the small faces fill the picture beside them.
    this.ticketHolder(root);
    this.relief = new Relief(table);
    targets.add('runway', this.relief.runway, [.11, .05, .13], [0, .02, 0]);
    this.signposts(table);

    // The mission plate, and the slip a crewmate's suggestion lies on.
    const tablet = group(table, 0, .02, .226);
    tablet.rotation.x = .36;
    slab(tablet, .33, .013, .066, .009, brass);
    slab(tablet, .316, .004, .057, .006, matte(0x1c5157), 0, .008);
    this.brief = print.sheet(tablet, .308, .052, 720, 0, .0106, 0);
    targets.add('brief', tablet, [.33, .02, .066]);
    this.card.position.set(0, .047, .168); this.card.rotation.x = .5;
    table.add(this.card);
    slab(this.card, .29, .003, .054, .004, matte(0xf0b850));
    this.cardSheet = print.sheet(this.card, .28, .047, 640, 0, .0024, 0);
    targets.add('card', this.card, [.29, .02, .054]);
    for (const [action, x, text] of [['menu', -.232, 'Menu'], ['earlier', .204, '◀'], ['later', .256, '▶']] as const) {
      const side = Math.sign(x), wide = action === 'menu' ? .086 : .046, tab = group(table, x, .024, action === 'earlier' ? .214 : .2 + (action === 'later' ? -.004 : 0));
      tab.rotation.y = side * .3; tab.rotation.x = .32;
      slab(tab, wide, .012, .046, .009, brass);
      slab(tab, wide - .007, .004, .039, .006, matte(0x173840), 0, .008);
      print.sheet(tab, wide - .014, .024, action === 'menu' ? 180 : 80, 0, .0105, 0).draw(text, (c, w, h) => line(c, text.toUpperCase(), w / 2, h * .54, h * .9, cream, w));
      targets.add(action, tab, [wide + .004, .02, .05]);
    }

    this.key = this.starter(root);
    this.turntable(root);
    this.holder = this.plaque(root, -angle, .294, .08, 'holder', matte(0x1d3f46));
    this.placard = this.plaque(root, angle, .294, .08, 'placard', matte(0xe0bd7c));
    fuse(root);
    for (const part of [this.card, this.turners, ...this.slips.map(({ bundle }) => bundle), this.key]) fuse(part);
    root.add(print.mesh);
  }

  private carcass(root: Group) {
    const wood = walnut();
    arc(root, .327, 1.056, -73, 73, top - .238, .335, teal);
    arc(root, .306, 1.075, -74, 74, top - .128, .019, brass);
    arc(root, .294, 1.09, -75, 75, top - .076, .057, 0x522a1a);
    arc(root, .281, 1.096, -75, 75, top - .057, .009, edge);
    arc(root, .273, 1.103, -75, 75, top - .026, .052, wood);
    arc(root, .274, .284, -75, 75, top - .017, .033, brass);
    arc(root, 1.092, 1.104, -75, 75, top - .021, .043, brass);
    for (const r of [.291, 1.077, 1.088]) arc(root, r, r + .003, -74, 74, top + .0005, .0015, brass);
    for (const d of [-1, 1]) {
      box(station(root, d * 33, .811, top + .002), .004, .001, .53, brass);
      for (const r of [.32, .71, 1.035]) screw(station(root, d * 72, r, top), 0, .001, 0, .008);
      box(station(root, d * 73.8, .685, top + .001), .004, .001, .75, brass);
      for (let a = 6; a < 71; a += 9) screw(station(root, d * a, 1.059, top), 0, .001, 0, .005);
      for (let i = 0; i < 10; i++) box(station(root, (i + .5) * 7.1 * d, .329, top - .27), .003, .186, .006, dark);
    }
  }

  /** The round tray the relief sits in. */
  private rim(table: Group) {
    const disk = (r: number, y: number, h: number, c: Parameters<typeof drum>[3]) => { drum(table, r, h, c, 0, y, 0, r, 72).scale.z = .76; };
    disk(.425, -.055, .089, 0x58311f);
    disk(.429, -.013, .007, brass);
    disk(.425, -.007, .009, 0x183f41);
    disk(.415, -.002, .006, edge);
    ring(table, .404, .004, brass, 0, .003).scale.y = .76;
    for (let i = 0; i < 12; i++) {
      const a = i * pi / 6;
      screw(table, .414 * Math.sin(a), .002, .414 * .76 * Math.cos(a), .0056);
    }
  }

  /** Signs stand behind the land, so none hides a target. */
  private signposts(table: Group) {
    for (let i = 0; i < signCount; i++) {
      const side = i - 1, post = group(table, side * .27, 0, side ? -.185 : -.284), height = side ? .1 : .125;
      drum(post, .02, .006, brass, 0, .003, 0, .016);
      drum(post, .003, height, brass, 0, height / 2, 0, .003, 8);
      const plate = group(post, 0, height + .012, 0);
      plate.rotation.set(pi * .3, 0, -side * .1);
      slab(plate, .242, .007, .066, .009, edge);
      const face = signal(teal), pin = signal(0xc98a34, .85);
      moving(slab(plate, .235, .008, .059, .007, face, 0, .002));
      moving(ball(post, .007, .008, .007, pin, 0, height + .046, -.012));
      this.signFaces.push(face);
      this.signPins.push(pin);
      this.signSheets.push(this.print.sheet(plate, .226, .052, 520, 0, .0066, 0));
      this.signs.push(plate);
      this.targets.add(`sign-${i as 0 | 1 | 2}`, plate, [.245, .03, .07]);
    }
  }

  private plaque(root: Group, at: number, w: number, d: number, action: 'holder' | 'placard', face: Parameters<typeof slab>[5]) {
    const stand = station(root, at, .475, .846);
    stand.rotation.x = 19 * deg;
    slab(stand, w, .078, d + .009, .011, 0x532919, 0, -.026);
    slab(stand, w - .006, .004, d + .002, .009, brass, 0, .013);
    slab(stand, w - .018, .003, d - .009, .007, face, 0, .016);
    this.targets.add(action, stand, [w, .03, d + .01]);
    return this.print.sheet(stand, w - .034, d - .018, 560, 0, .0182, 0);
  }

  private ticketHolder(root: Group) {
    const base = station(root, -angle, .695, top), wood = metal(0x824325, .06);
    shadow(base, .56, .38, 0, .002, 0);
    slab(base, .447, .032, .219, .019, wood, 0, .021);
    slab(base, .45, .007, .22, .018, brass, 0, .014);
    const rack = group(base, 0, .151, -.035);
    rack.rotation.x = 58 * deg;
    slab(rack, .439, .023, .301, .014, wood, 0, -.022, 0);
    slab(rack, .415, .01, .279, .012, dark, 0, -.008);
    for (const slot of [0, 1] as const) {
      const x = slot ? .104 : -.104, bundle = moving(group(rack, x, 0, 0));
      slab(bundle, .187, .017, .264, .009, ivory, 0, .003);
      const sheet = this.print.sheet(bundle, .185, .262, 380, 0, .0122, 0);
      const lip = group(rack, x, .034, .096);
      slab(lip, .212, .04, .091, .006, wood);
      slab(lip, .192, .006, .057, .005, brass, 0, .023, 0);
      slab(lip, .176, .003, .046, .004, 0x233b39, 0, .027);
      for (const d of [-1, 1]) screw(lip, d * .09, .027, 0, .003);
      this.slips.push({ bundle, sheet, caption: this.print.sheet(lip, .168, .03, 360, 0, .029, 0) });
      this.targets.add(`slip-${slot}`, rack, [.2, .06, .3], [x, .03, 0]);
    }
    for (const x of [-.214, 0, .214]) slab(rack, .012, .059, .106, .003, wood, x, .024, .089);
    // Two keys turn through the listed flights when there are more than fit.
    rack.add(this.turners);
    for (const [action, x, text] of [['slips-back', -.242, '◀'], ['slips-on', .242, '▶']] as const) {
      const key = group(this.turners, x, .01, .09);
      drum(key, .022, .014, brass, 0, .007);
      drum(key, .018, .014, edge, 0, .012);
      const sheet = this.print.sheet(key, .024, .024, 72, 0, .0195, 0);
      sheet.draw(text, (c, w, h) => line(c, text, w / 2, h * .54, h * .85, ink, w));
      this.turnerSheets.push(sheet);
      this.targets.add(action, key, [.046, .04, .046], [0, .01, 0]);
    }
  }

  private starter(root: Group) {
    const { print } = this;
    const stand = station(root, angle, .67, top);
    shadow(stand, .59, .39, 0, .002, 0);
    slab(stand, .454, .033, .265, .022, 0x673623, 0, .019);
    const panel = group(stand, 0, .118, -.014);
    panel.rotation.x = 37 * deg;
    slab(panel, .434, .078, .26, .025, 0x7d4025, 0, -.031);
    slab(panel, .426, .01, .252, .024, brass, 0, .012);
    slab(panel, .418, .009, .244, .021, enamel, 0, .018);
    for (const x of [-.188, .188]) for (const z of [-.101, .101]) screw(panel, x, .024, z);
    const caption = (parent: Group, text: string, w: number, d: number, x: number, y: number, z: number) =>
      print.sheet(parent, w, d, 260, x, y, z).draw(text, (c, wide, tall) => line(c, text, wide / 2, tall * .54, tall * .95, cream, wide));
    caption(panel, 'READY', .111, .026, -.079, .0235, -.083);
    for (const x of [-.158, 0]) box(panel, .035, .001, .002, edge, x, .023, -.083);
    for (const lamp of [0, 1] as const) {
      const socket = group(panel, lamp ? -.012 : -.142, .022, -.006);
      drum(socket, .046, .016, dark, 0, .009, 0);
      drum(socket, .044, .014, brass, 0, .018, 0, .041);
      ring(socket, .038, .003, edge, 0, .027, 0);
      const glass = signal(0x254744, .45);
      moving(ball(socket, .035, .02, .035, glass, 0, .026, 0));
      slab(socket, .122, .006, .054, .005, edge, 0, .004, .079);
      const check = print.sheet(socket, .05, .05, 96, 0, .0475, 0);
      check.draw('check', (c, w, h) => line(c, '✓', w / 2, h * .54, h, '#0d3a25', w));
      this.lamps.push({ glass, name: print.sheet(socket, .114, .048, 280, 0, .0078, .079), check });
      this.targets.add(`lamp-${lamp}`, socket, [.124, .06, .16], [0, .02, .03]);
    }
    const ignition = group(panel, .132, .022, -.003);
    caption(ignition, 'LAUNCH', .124, .026, 0, .0015, -.08);
    drum(ignition, .062, .009, dark, 0, .006);
    drum(ignition, .055, .017, steel, 0, .015, 0, .053);
    ring(ignition, .048, .004, brass, 0, .024);
    drum(ignition, .041, .014, brass, 0, .025);
    drum(ignition, .029, .007, 0x603d24, 0, .031);
    box(ignition, .009, .002, .047, dark, 0, .035, 0);
    const key = moving(group(ignition, 0, .035, 0));
    box(key, .01, .047, .024, brass, 0, .016);
    slab(key, .065, .009, .038, .012, brass, 0, .046, 0).rotation.z = pi / 2;
    ring(key, .019, .003, steel, 0, .064, .029).rotation.x = 0;
    const tab = group(key, 0, .066, .046);
    tab.rotation.set(.16, -.17, 0);
    slab(tab, .035, .005, .115, .006, 0xc5331a, 0, 0, .059);
    ring(tab, .006, .0016, brass, 0, .003, .011);
    this.targets.add('launch', ignition, [.13, .1, .15], [0, .04, .01]);
    return key;
  }

  private turntable(root: Group) {
    arc(root, .297, .499, -40, 40, top + .006, .012, brass);
    arc(root, .302, .493, -39.5, 39.5, top + .014, .008, 0x164045);
    for (const i of [0, 1, 2] as const) {
      const bay = station(root, (i - 1) * 24, .398, top + .018), plinth = group(bay, 0, .002, -.014);
      drum(plinth, .081, .01, dark, 0, .005);
      drum(plinth, .077, .008, brass, 0, .012);
      drum(plinth, .073, .005, 0x244f52, 0, .018);
      const rim = signal(0xc98a34, .8);
      moving(ring(plinth, .071, .0025, rim, 0, .021));
      drum(plinth, .013, .022, brass, 0, .03, 0, .006);
      slab(bay, .134, .006, .042, .006, matte(0x1a4249), 0, .017, .077);
      this.bays.push({ rim, craft: moving(group(plinth, 0, .042)), sheet: this.print.sheet(bay, .126, .037, 330, 0, .0205, .077) });
      this.targets.add(`bay-${i}`, bay, [.16, .11, .2], [0, .05, .01]);
    }
    for (const dir of [-1, 1]) {
      const key = station(root, dir * 38, .425, top + .012), text = dir < 0 ? '◀' : '▶';
      drum(key, .026, .014, brass, 0, .007);
      drum(key, .023, .014, 0x854e29, 0, .016);
      drum(key, .022, .009, edge, 0, .022);
      this.print.sheet(key, .027, .027, 80, 0, .0272, 0).draw(text, (c, w, h) => line(c, text, w / 2, h * .54, h * .85, ink, w));
      this.targets.add(dir < 0 ? 'previous' : 'next', key, [.054, .05, .054], [0, .02, 0]);
    }
  }

  /** Models are drawn once each and moved between places. */
  miniature(plane: Rack, span: number, where: string) {
    const key = `${where}/${plane}`;
    if (!this.models.has(key)) this.models.set(key, aircraft(plane, span));
    return this.models.get(key)!;
  }

  /** The signs, the relief and the mission plate, for the plan or for a miniature held over a sign. */
  preview(state: DispatchState, over = -1, held?: Rack) {
    const id: Activity = state.signs[over]?.id ?? state.mission;
    const refused = over >= 0 ? this.model.refusal(id, held) : undefined;
    state.signs.forEach((sign, i) => {
      const chosen = sign.id === state.mission;
      this.signFaces[i].color.copy(i === over ? refused ? colors.locked : colors.over : chosen ? colors.chosen :
        sign.id === state.suggested ? colors.suggested : sign.open ? colors.rest : colors.locked);
      this.signPins[i].color.copy(chosen || i === over ? colors.gold : colors.brass);
    });
    this.relief.show(this.model.mapFor(id), state.signs.some((sign) => sign.id === id) ? id : undefined);
    const { title, note, warning } = this.model.brief(id, refused);
    this.brief.draw([title, note, warning].join('|'), (c, w, h) => words(c, w, h, { title, note }, warning ? '#ffa25a' : cream, amber));
  }

  display(state: DispatchState) {
    const { targets } = this;
    for (let i = 0; i < signCount; i++) {
      const sign = state.signs[i];
      targets.enable(`sign-${i as 0 | 1 | 2}`, Boolean(sign));
      this.signSheets[i].draw(sign ? [sign.title, sign.note, sign.open, sign.id === state.mission].join('|') : 'blank', (c, w, h) => {
        if (sign) words(c, w, h, sign, sign.open ? cream : dim, sign.id === state.mission ? cream : sign.open ? amber : dim);
      });
      if (!sign) { this.signFaces[i].color.copy(colors.locked); this.signPins[i].color.copy(colors.brass); }
    }
    this.preview(state);
    state.bays.forEach((bay, i) => {
      const slot = this.bays[i], plane = bay.plane as Rack, chosen = plane === state.plane;
      if (slot.plane !== plane) {
        slot.craft.clear();
        const model = this.miniature(plane, .144, 'rack');
        model.rotation.y = pi - .35;
        slot.craft.add(model);
        slot.plane = plane;
      }
      slot.rim.color.copy(chosen ? colors.gold : bay.owned ? colors.brass : colors.locked);
      slot.sheet.draw([bay.title, bay.note, chosen].join('|'), (c, w, h) =>
        words(c, w, h, bay, chosen ? gold : bay.owned ? cream : dim, bay.owned ? amber : '#ffa25a'));
    });
    const { runway } = this.relief;
    const parked = this.miniature(state.plane as Rack, .098, 'runway');
    if (runway.children[0] !== parked) { runway.clear(); runway.add(parked); }
    state.slips.forEach((slip, i) => {
      const { bundle, sheet, caption } = this.slips[i];
      bundle.position.z = slip.taken ? -.045 : 0;
      printSlip(sheet, slip);
      caption.draw(slip.caption, (c, w, h) => line(c, slip.caption.toUpperCase(), w / 2, h * .54, h * .85, cream, w * .97));
    });
    this.turners.visible = state.more;
    for (const sheet of this.turnerSheets) sheet.shown = state.more;
    targets.enable('slips-back', state.more);
    targets.enable('slips-on', state.more);
    this.card.visible = this.cardSheet.shown = Boolean(state.card);
    targets.enable('card', Boolean(state.card));
    if (state.card) {
      const { card } = state;
      this.cardSheet.draw([card.title, card.note].join('|'), (c, w, h) => words(c, w, h, card, ink, orange));
    }
    const plate = (sheet: Sheet, text: { title: string; note: string }, color: string, second: string) =>
      sheet.draw([text.title, text.note].join('|'), (c, w, h) => words(c, w, h, text, color, second));
    plate(this.holder, state.holder, cream, amber);
    plate(this.placard, state.placard, ink, '#6b3415');
    state.lamps.forEach(({ name, who, lit }, i) => {
      const lamp = this.lamps[i];
      lamp.glass.color.set(lit ? 0x29c946 : 0x365655);
      lamp.glass.emissive.set(lit ? 0x2fae46 : 0);
      lamp.glass.refreshGlow();
      lamp.check.shown = lit;
      plate(lamp.name, { title: name, note: who }, ink, orange);
    });
    this.key.visible = state.key;
    this.key.rotation.y = state.launch ? 0 : .55;
    this.print.lay();
    targets.refresh();
  }

  /** Lifts a miniature off the desk, or puts them all back. */
  lift(action?: string) {
    this.relief.runway.visible = action !== 'runway';
    this.bays.forEach(({ craft }, i) => { craft.visible = action !== `bay-${i}`; });
  }
}
