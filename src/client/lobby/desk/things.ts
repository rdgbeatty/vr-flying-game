import type { Archetype } from '../../../shared/aircraft.ts';
import { BufferAttribute, BufferGeometry, Matrix4, Quaternion, Vector3, type Group, type Object3D, type Texture } from '@iwsdk/core';
import type { Shot } from '../../audio/mixer.ts';
import { group, moving } from '../dispatch/parts.ts';
import type { Print } from '../dispatch/print.ts';
import { Carry, type Hands, type Hold } from './hands.ts';
import type { Probe, Solids } from './solids.ts';
import type { DeskRules, Refusal } from './state.ts';
import { Flight, hurl, hurlOver } from './throw.ts';

// What every object on the dispatch desk is given, and the things that can be picked up and carried (ADR 98).

export interface Bench {
  /** The room at floor height, and the desk in it that turns. */
  readonly room: Group;
  readonly ring: Group;
  readonly print: Print;
  readonly hands: Hands;
  readonly rules: DeskRules;
  /** Set when something printed has moved, so the lettering is laid out again. */
  stale: boolean;
  /** Pictures in shut drawers, for the graphics chip to have before one is opened. */
  readonly unseen: Texture[];
  /** A hand has used one of the rules' verbs. Shows why it was refused, if it was. */
  act(refused?: Refusal): void;
  sound(name: Shot, volume: number, rate?: number): void;
  /** What stops something thrown. */
  readonly solids: Solids;
  /** Something thrown has hit something, here in the room. */
  crash(at: Vector3): void;
  /** Shows a refusal for as long as a thing is held where it cannot go. */
  warn(refused: Refusal): void;
}

export interface Uses {
  taken?(): void;
  /** In the room, every frame it is carried. */
  moved?(at: Vector3): void;
  /** Says where it goes next, or nothing to fly back where it came from, or `null` to be back there at once. */
  dropped(at: Vector3): Object3D | null | undefined;
  /** The controller went out of sight, or the thing was taken out of the hand. It flies back where it came from. */
  lost?(): void;
  /** It can be thrown, and it has been. It flies, and comes back where it came from. */
  thrown?(): void;
  /** Whether it is over a place where it can be put down. */
  over?(at: Vector3): boolean;
}

/** A place in the room. */
export type Pose = Carry['body'];

const inverse = new Matrix4(),
  local = new Matrix4(),
  size = new Vector3(),
  goalAt = new Vector3(),
  goalTurn = new Quaternion();

/** Metres that something rises on its way home. */
const low = 0.1;

/** Something to pick up. It rests on a node of the desk, comes with a hand, and flies back by itself. */
export class Thing<C extends Carry = Carry> {
  readonly node: Group;
  readonly carry: C;
  /** The aircraft that it is, if it is one. */
  plane?: Archetype;
  private readonly bench: Bench;
  private home: Object3D;
  private readonly from = { at: new Vector3(), turn: new Quaternion() };
  /** 1 once it is home. */
  private flown = 1;
  /** Seconds the flight takes, more for a longer one, or 0 until it is known how far it is. And how high it goes on the way. */
  private lasts = 0;
  private high = low;
  /** What it looks like. It perks up a little under a hand, and keeps its own paint, so a card can still be read. */
  private readonly model: Group;
  private perk = 0;
  private readonly flight = new Flight();
  private readonly probe: Probe = (from, to) => this.bench.solids.hit(from, to, this.node);
  private aloft = false;
  /** Below 1 while it comes back on its stand after a crash. */
  private whole = 1;
  private readonly reach: number;
  private near = false;

  /** `held` makes the part that a hand takes. It is a `Carry` unless the thing is held in a way of its own. */
  constructor(
    bench: Bench,
    name: string,
    reach: number,
    grip: Hold,
    home: Object3D,
    uses: Uses,
    held = (...given: ConstructorParameters<typeof Carry>) => new Carry(...given) as C,
  ) {
    this.bench = bench;
    this.home = home;
    this.reach = reach;
    this.node = moving(group(home));
    this.model = moving(group(this.node));
    this.carry = bench.hands.add(
      held(name, reach, grip, (body) => this.pose(body), {
        taken: () => {
          this.lift(this.carry.body);
          this.whole = 1;
          uses.taken?.();
        },
        moved: (at) => uses.moved?.(at),
        dropped: (at, lost) => {
          if (!lost && uses.thrown && this.carry.flung.length() > (uses.over?.(at) ? hurlOver : hurl)) {
            uses.thrown();
            this.toss();
            return;
          }
          if (lost) uses.lost?.();
          const next = lost ? undefined : uses.dropped(at);
          this.home = next ?? this.home;
          if (next === null) this.arrive();
          else this.fly();
        },
      }),
    );
    this.carry.glow = (state) => {
      // One that is held and has not come off its stand is still only touched.
      this.near = state === 'near' || (state === 'held' && !this.carry.carried);
    };
  }

  /** Puts a new model in it. */
  fill(...models: Object3D[]) {
    this.model.clear();
    this.model.add(...models);
  }

  get resting() {
    return this.flown === 1 && !this.carry.carried;
  }

  /** Where it is in the room. */
  pose(body: Pose) {
    this.node.updateWorldMatrix(true, false);
    this.bench.room.updateWorldMatrix(true, false);
    local.copy(inverse.copy(this.bench.room.matrixWorld).invert()).multiply(this.node.matrixWorld).decompose(body.at, body.turn, size);
  }

  /** Off the desk, into the room. */
  private lift({ at, turn }: Pose) {
    this.flown = this.lasts = 0;
    this.high = low;
    this.down();
    this.bench.room.add(this.node);
    this.node.position.copy(at);
    this.node.quaternion.copy(turn);
  }

  private down() {
    this.aloft = false;
    this.carry.reach = this.reach;
  }

  private toss() {
    const { carry, from } = this;
    this.pose(from);
    this.lift(from);
    this.flight.launch(from, carry.flung, carry.spin);
    this.aloft = true;
    // Easier to catch than it is to pick up.
    carry.reach = 2 * this.reach;
    this.bench.sound('launch', 0.14, 1.8);
  }

  private fly() {
    this.pose(this.from);
    this.lift(this.from);
  }

  /** Where it rests from now on. It flies there, or is there at once if it cannot be seen. */
  rest(home: Object3D, at = !this.node.visible) {
    if (this.home === home) return;
    this.home = home;
    if (this.carry.carried) return;
    if (at) this.arrive();
    // One that has been thrown finds its own way.
    else if (!this.aloft) this.fly();
  }

  private arrive() {
    this.flown = 1;
    this.down();
    this.home.add(this.node);
    this.node.position.set(0, 0, 0);
    this.node.quaternion.identity();
  }

  /** Is there at once, wherever it was. */
  stow(home: Object3D) {
    this.home = home;
    this.arrive();
  }

  /** Comes home from where another thing is, as if it had been that thing all along. If that was on its way to `same`, which is this one's home too, it flies on. */
  follow(other: Thing, same?: Object3D) {
    other.pose(this.from);
    this.lift(this.from);
    if (other.home !== same || !other.lasts || other.flown === 1) return;
    this.from.at.copy(other.from.at);
    this.from.turn.copy(other.from.turn);
    this.flown = other.flown;
    this.lasts = other.lasts;
  }

  /** Comes home from a place in the room, high enough to pass over something that flies the other way. */
  comeFrom({ at, turn }: Pose) {
    this.from.at.copy(at);
    this.from.turn.copy(turn);
    this.lift(this.from);
    this.high = 2 * low;
  }

  /** Flies home from where a part of the desk is. */
  emerge(from: Object3D) {
    from.updateWorldMatrix(true, false);
    this.bench.room.updateWorldMatrix(true, false);
    local.copy(inverse.copy(this.bench.room.matrixWorld).invert()).multiply(from.matrixWorld).decompose(this.from.at, this.from.turn, size);
    this.lift(this.from);
  }

  /** The next moment of a throw. */
  private soar(dt: number) {
    const { flight, node, bench } = this, now = flight.step(dt, goalAt, bench.hands.eye, this.probe);
    node.position.copy(flight.at);
    node.quaternion.copy(flight.turn);
    if (now === 'home') {
      this.fly();
      this.high = 0;
      bench.sound('tap', 0.2, 0.9);
    } else if (now === 'crashed') {
      bench.crash(flight.at);
      this.arrive();
      this.whole = -1.2;
    }
  }

  update(dt: number) {
    const { node, carry, bench } = this;
    this.perk += ((this.near ? 1 : 0) - this.perk) * (1 - Math.exp(-18 * dt));
    this.whole = Math.min(1, this.whole + dt / 0.35);
    // It swells a little past its size and back.
    const short = Math.min(1, 1 - this.whole), full = 1 - 2.7 * short ** 3 + 1.7 * short ** 2;
    this.model.scale.setScalar((1 + 0.12 * this.perk) * Math.max(0.001, full));
    if (carry.carried) {
      node.position.copy(carry.body.at);
      node.quaternion.copy(carry.body.turn);
      bench.ring.worldToLocal(bench.room.localToWorld(carry.at.copy(carry.body.at)));
      return;
    }
    if (this.flown < 1) {
      this.home.updateWorldMatrix(true, false);
      local.copy(inverse.copy(bench.room.matrixWorld).invert()).multiply(this.home.matrixWorld).decompose(goalAt, goalTurn, size);
    }
    if (this.aloft) this.soar(dt);
    else if (this.flown < 1) {
      this.lasts ||= Math.max(0.28, 0.6 * this.from.at.distanceTo(goalAt));
      this.flown = Math.min(1, this.flown + dt / this.lasts);
      const t = this.flown * this.flown * (3 - 2 * this.flown);
      node.position.lerpVectors(this.from.at, goalAt, t);
      node.position.y += this.high * Math.sin(Math.PI * t);
      node.quaternion.slerpQuaternions(this.from.turn, goalTurn, t);
      if (this.flown === 1) this.arrive();
    }
    carry.at.setFromMatrixPosition(node.matrixWorld);
    bench.ring.worldToLocal(carry.at);
  }
}

/** A card with a picture on each side, side by side in one texture. One mesh with a face on each side, a millimetre apart. */
export function cardShape(w: number, h: number) {
  const position: number[] = [],
    uv: number[] = [];
  for (const back of [0, 1]) {
    const y = back ? -0.0006 : 0.0006,
      flip = back ? -1 : 1;
    // Turned over about its long side, the words on the back are the right way up.
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      position.push((u - 0.5) * w * flip, y, (0.5 - v) * h);
      uv.push((u + back) / 2, v);
    }
  }
  const shape = new BufferGeometry();
  shape.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  shape.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  shape.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  return shape;
}

/** A toy aircraft flies ahead of the hand, and something from a drawer is held up to be looked at. */
export const toyGrip: Hold = { at: new Vector3(0, 0.01, -0.085), turn: new Quaternion() };
export const cardGrip: Hold = { at: new Vector3(0, 0.045, -0.075), turn: new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 1.05) };
export const pegGrip: Hold = { at: new Vector3(0, -0.01, -0.1), turn: new Quaternion() };
