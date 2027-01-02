import { CanvasTexture, Color, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3, type Object3D } from '@iwsdk/core';
import type { Archetype } from '../../../shared/aircraft.ts';
import { box, brass, deg, enamel, fuse, group, ivory, moving, slab, station, steel } from '../dispatch/parts.ts';
import { Print } from '../dispatch/print.ts';
import { Arms } from './arms.ts';
import { at, rim, ring, top } from './bench.ts';
import { Charts } from './charts.ts';
import { amber, glows, green, letters, spot, word } from './fittings.ts';
import { Goods } from './goods.ts';
import { Hands, Key, Rail, sides, Slide, wrap, type HandInput, type Part, type Side } from './hands.ts';
import type { Shot } from '../../audio/mixer.ts';
import { RadioSet } from './radio.ts';
import { FlightCard } from './report.ts';
import { SecondDesk } from './second.ts';
import { Solids } from './solids.ts';
import type { DeskRules, DeskState, Refusal } from './state.ts';
import { Table } from './table.ts';
import type { Bench, Thing } from './things.ts';
import { yellow } from './toys.ts';

// This player's own dispatch desk (ADR 98): it draws what the rules say, and hands work it.

/** What the player turns to: the map, the two chests, the till and the radio. */
const stops = [0, ...at.chests, at.till[0], at.radio[0]].map((angle) => wrap(angle * deg));
/** A paper slip that stands behind the map while the server has something to say, such as a lost connection. It does not turn with the desk. */
class Slip {
  private readonly root: Group;
  private readonly page = document.createElement('canvas');
  private readonly print = new CanvasTexture(this.page);
  private text = '';

  constructor(room: Object3D) {
    const root = (this.root = moving(group(room, 0, 1.085, -0.765)));
    root.rotation.x = Math.PI / 2 - 0.3;
    slab(root, 0.6, 0.003, 0.074, 0.006, 0xeedfb2);
    fuse(root);
    [this.page.width, this.page.height] = [1024, 112];
    this.print.colorSpace = SRGBColorSpace;
    const face = new Mesh(new PlaneGeometry(0.58, 0.0634), new MeshBasicMaterial({ map: this.print, transparent: true }));
    face.rotation.x = -Math.PI / 2;
    face.position.y = 0.0025;
    root.add(face);
    root.visible = false;
  }

  show(text: string) {
    this.root.visible = Boolean(text);
    if (!text || text === this.text) return;
    this.text = text;
    const c = this.page.getContext('2d')!;
    c.clearRect(0, 0, this.page.width, this.page.height);
    letters(c, text, this.page.width / 2, this.page.height / 2, 46, '#3a2417', this.page.width * 0.96);
    this.print.needsUpdate = true;
  }
}

const dull = new Color(0xb9b29a),
  lit = new Color(amber);
/** How long a word about a refusal stays, in seconds. */
const lasting = 1.6;

export class Desk {
  /** The room at floor height, with this desk in the middle. The desk inside it turns. */
  readonly root: Group;
  readonly hands = new Hands();
  readonly rail: Rail;
  state: DeskState;
  /** The rules have changed something, so the session's own state is out of date on the desk. */
  private changed = true;
  private shown = '';
  readonly ring: Group;
  private readonly print = new Print();
  private readonly slip: Slip;
  private readonly bench: Bench;
  private readonly rules: DeskRules;
  private readonly table: Table;
  private readonly charts: Charts;
  private readonly card: FlightCard;
  private readonly goods: Goods;
  private readonly radio: RadioSet;
  readonly second: SecondDesk;
  /** What stops whatever flies: everything under this desk's parent, which is the hangar. */
  readonly solids: Solids;
  /** What the toy aircraft in the player's hands fire and drop. */
  private readonly arms: Arms;
  private readonly held: Record<Side, Thing | undefined> = { left: undefined, right: undefined };
  private readonly lever: Group;
  private readonly throttle: Slide;
  private readonly plate: MeshBasicMaterial;
  private readonly says: Record<'ready' | 'board', Mesh>;
  private readonly words = new Map<Refusal, Mesh>();
  private readonly note: Group;
  private noted = 0;
  private readonly eye = new Vector3();

  private readonly sound: (name: Shot, volume: number, rate?: number) => void;

  constructor(parent: Object3D, rules: DeskRules, sound: (name: Shot, volume: number, rate?: number) => void) {
    this.rules = rules;
    this.sound = sound;
    this.root = group(parent);
    this.root.name = 'Dispatch desk';
    this.ring = moving(group(this.root));
    this.solids = new Solids(this.root, parent);
    this.state = rules.state();
    const { hands, print } = this;
    this.bench = {
      room: this.root,
      ring: this.ring,
      print,
      hands,
      rules,
      stale: true,
      unseen: [],
      act: (refused) => {
        this.changed = true;
        if (refused) {
          this.say(refused, lasting);
          sound('caution', 0.26);
        }
      },
      warn: (refused) => this.say(refused, 0.2),
      sound,
      solids: this.solids,
      crash: (at) => this.arms.boom(at, 0.12, 0.34),
    };
    const { bench } = this;
    ring(this.ring);
    this.table = new Table(bench);
    this.charts = new Charts(bench, this.table);
    this.card = new FlightCard(bench);
    this.goods = new Goods(bench, this.table);
    this.radio = new RadioSet(bench, station(this.ring, at.radio[0], at.radio[1], top));
    this.rail = hands.add(new Rail(rim, top + 0.012, stops));

    // The throttle: all the way forward is ready.
    const quad = group(this.ring, -0.412, top, -0.425);
    slab(quad, 0.115, 0.05, 0.25, 0.018, 0x33251c, 0, 0.026);
    slab(quad, 0.103, 0.006, 0.238, 0.014, brass, 0, 0.053);
    slab(quad, 0.095, 0.004, 0.23, 0.012, enamel, 0, 0.058);
    box(quad, 0.014, 0.003, 0.19, 0x0c1719, 0, 0.0605, 0);
    for (let i = 0; i < 5; i++) box(quad, 0.012, 0.001, 0.002, ivory, 0.026, 0.0606, 0.08 - i * 0.04);
    this.lever = moving(group(quad, 0, 0.05, 0));
    box(this.lever, 0.011, 0.085, 0.018, steel, 0, 0.04, 0);
    const grip = moving(group(this.lever, 0, 0.096, 0));
    slab(grip, 0.074, 0.03, 0.04, 0.012, yellow);
    for (const x of [-0.02, 0, 0.02]) box(grip, 0.003, 0.0318, 0.0418, 0xc98a10, x, 0, 0);
    fuse(grip);
    fuse(this.lever);
    const handle = (forward: number) => {
      this.push(forward);
      return spot(grip, this.ring);
    };
    this.throttle = hands.add(
      new Slide('throttle', 0.075, handle(0), handle(1), (forward) => {
        const refused = rules.throttle(forward);
        if (refused) this.throttle.send(!forward);
        bench.act(refused);
      }),
    );
    this.throttle.glow = glows(grip);
    const ready = group(quad, 0, 0.072, -0.134);
    ready.rotation.x = 0.75;
    box(quad, 0.02, 0.07, 0.012, 0x2a2320, 0, 0.035, -0.139);
    slab(ready, 0.112, 0.02, 0.054, 0.01, 0x2a2320);
    this.plate = new MeshBasicMaterial();
    moving(slab(ready, 0.1, 0.008, 0.042, 0.007, this.plate, 0, 0.012));
    const say = (text: string) => word(ready, text, 0.086, 0.026, '#17333a', 0, 0.0165, 0);
    this.says = { ready: say('READY'), board: say('BOARD') };

    this.second = new SecondDesk(this.root);
    this.arms = new Arms(this.root, this.solids, sound);
    this.note = moving(group(this.root));
    this.slip = new Slip(this.root);
    hands.heard = (did, part) => {
      if (did === 'take') sound('tap', 0.24, 1.15);
      else if (did === 'drop') sound('tap', 0.17, 0.9);
      else if (part instanceof Key) sound('click', 0.42);
      else if (part instanceof Slide) sound('latch', 0.34, 1.1);
      else sound('switch', 0.13, 1.5);
    };
    this.ring.add(moving(print.mesh));
    fuse(this.ring);
    this.refresh();
    this.radio.settle();
    this.goods.settle();
  }

  /** The aircraft that stands outside. */
  get outside(): Archetype {
    return this.state.outside;
  }
  /** The session has changed. */
  sync() {
    this.rules.sync();
    this.changed = true;
  }

  /** Brings the map round to the front, for a player who has just come back to the desk. */
  face() {
    this.rail.turn = 0;
  }

  /** Makes what the player has not seen yet. */
  prepare() {
    this.table.prepare();
  }
  /** A picture that the graphics chip does not have yet. */
  unseen() {
    return this.bench.unseen.pop();
  }

  /** How far the desk is turned, in whole degrees, and the toy in this player's hand, for the friend to see. */
  get degrees() {
    return Math.round(wrap(this.rail.turn) / deg);
  }
  get holding(): Archetype | undefined {
    return this.goods.holding ?? this.table.holding;
  }

  /** Where the emulated hands of the browser tests find each part. */
  targets(add: (name: string, at?: Vector3, normal?: Vector3) => void) {
    const up = new Vector3(0, 1, 0);
    for (const part of this.hands.parts) {
      if (part === this.rail) add('desk/rail', station(new Group(), -58, rim.inner, top + 0.012).position, up);
      else if (part.on) add(`desk/${part.name}`, (part as Slide).at, up);
    }
    this.table.targets(add);
    this.goods.targets(add);
    this.arms.targets((name, at) => add(`desk/${name}`, this.ring.worldToLocal(this.root.localToWorld(at.clone())), up));
  }

  /** The toy aircraft that `part` carries. */
  private toy(part: Part | undefined) {
    if (part) for (const { toys } of [this.goods, this.table]) for (const toy of toys) if (toy.carry === part && toy.carry.carried) return toy;
  }

  private push(forward: number) {
    this.lever.position.z = 0.078 - forward * 0.156;
    this.lever.rotation.x = 0.3 - forward * 0.6;
  }

  private refresh() {
    this.changed = false;
    const before = this.state,
      state = (this.state = this.rules.state()),
      key = JSON.stringify(state);
    // A toy that could not stay where it was put goes back, though nothing on the desk has changed.
    if (key === this.shown && !this.bench.stale) {
      this.table.show(state);
      this.goods.show(state);
      return;
    }
    if (this.shown) this.announce(before, state);
    this.shown = key;
    this.slip.show(state.notice);
    this.table.show(state);
    this.charts.show(state);
    this.card.show(state);
    this.goods.show(state);
    this.radio.show(state);
    this.second.show(state);
    this.throttle.send(state.throttle);
    this.plate.color.set(state.throttle ? green : 0xb9b29a);
    this.says.board.visible = state.aloft;
    this.says.ready.visible = !state.aloft;
    this.bench.stale = true;
  }

  /** What changed that a player should hear, wherever they are looking. */
  private announce(before: DeskState, { till, other, radio, starting, friendReady, drawers, shelf, map, report }: DeskState) {
    const { sound } = this,
      bought = before.till.tray;
    if (map.chart !== before.map.chart) sound('latch', 0.3, 0.7);
    if (report && report.id !== before.report?.id) sound('chime', 0.36, report.result === 'COMPLETE' ? 1 : 0.7);
    if (starting && !before.starting) sound('complete', 0.4);
    else if (friendReady && !before.friendReady) sound('chime', 0.34, 1.25);
    if (other.friend === 'here' && before.other.friend !== 'here') sound('radio', 0.42);
    else if (other.friend !== 'here' && before.other.friend === 'here') sound('switch', 0.4, 0.62);
    else if (radio.mode === 'find' && before.radio.mode !== 'find') sound('radio', 0.24, 1.2);
    if (
      bought &&
      !till.tray &&
      (drawers.some(({ trinkets }) => trinkets.some(({ item, owned }) => item === bought && owned)) || JSON.stringify(shelf) !== JSON.stringify(before.shelf))
    )
      sound('chime', 0.5);
  }

  /** A refusal stands beside the hand that was refused. */
  private say(refused: Refusal, seconds: number) {
    let mesh = this.words.get(refused);
    if (!mesh) {
      const wide = 0.017 * refused.length + 0.02,
        sign = moving(group(this.note));
      sign.rotation.x = Math.PI / 2;
      slab(sign, wide, 0.004, 0.036, 0.008, 0x7a1f1c);
      word(sign, refused, wide - 0.014, 0.026, '#fff3d6', 0, 0.0032, 0);
      fuse(sign);
      this.words.set(refused, (mesh = sign as unknown as Mesh));
    }
    for (const [name, other] of this.words) other.visible = name === refused;
    this.noted = Math.max(this.noted, seconds);
    const hand = this.hands[this.hands.acting].room;
    this.note.position.copy(hand.at).setY(hand.at.y + 0.13);
  }

  /** Lets go of everything. Call when the desk appears or a menu covers it. */
  reset() {
    this.hands.reset();
    this.arms.clear();
  }

  /** `eye` is the player's head in the room. */
  update(now: number, dt: number, input: Record<Side, HandInput>, eye: Vector3) {
    const { hands, rail, ring: desk, note } = this;
    this.solids.moved();
    hands.turn = rail.turn;
    hands.eye.copy(eye);
    hands.update(input, dt);
    hands.turn = desk.rotation.y = rail.turn;
    if (this.changed) this.refresh();
    this.push(this.throttle.travel);
    // A lever that takes the player back to an aircraft in the air asks for a hand.
    if (this.state.aloft && !this.state.throttle) this.plate.color.copy(dull).lerp(lit, 0.5 + 0.5 * Math.sin(now / 320));
    this.table.update(now, dt);
    this.charts.update(now, dt);
    this.card.update(dt);
    this.goods.update(dt);
    for (const side of sides) this.held[side] = this.toy(hands[side].part);
    this.arms.update(dt, this.held, input, hands.eye);
    this.radio.update(now, dt, Key.travel);
    this.second.update(dt);
    this.noted = Math.max(0, this.noted - dt);
    note.visible = this.noted > 0;
    if (note.visible) note.lookAt(this.root.localToWorld(this.eye.copy(eye)));
    if (this.bench.stale) {
      this.bench.stale = false;
      this.print.lay();
    }
  }
}
export const still = { left: idle(), right: idle() };
/** A hand that is not there. */
function idle(): HandInput {
  return { tracked: false, at: new Vector3(), turn: new Quaternion(), closed: false, grip: false, trigger: false, release: false, pulse() {} };
}
