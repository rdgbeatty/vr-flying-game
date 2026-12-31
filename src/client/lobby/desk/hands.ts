import { Matrix4, Quaternion, Vector3, type Object3D } from '@iwsdk/core';
import { gloveTip } from '../../../scene-assets/gloves.ts';
import type { HandState } from '../../hand-state.ts';
import { Haul } from '../../haul.ts';

// How a hand works the things on the dispatch desk (ADR 98), without drawing them, so the rules run in the Node tests.
// A hand near a part makes it glow, and closing on it takes it, with the grip or the trigger. Nothing here allocates
// once it is built, because it runs every frame.

export const sides = ['left', 'right'] as const;
export type Side = typeof sides[number];

/** A controller this frame, in the room: metres from the middle of the desk at floor height. */
export interface HandInput {
  tracked: boolean;
  readonly at: Vector3;
  readonly turn: Quaternion;
  /** The grip or the trigger is closed. */
  closed: boolean;
  pulse(strength: number, ms: number): void;
}

/** The same hand as a part sees it: in the room, or in the frame of the desk that turns. */
export interface Hand { readonly at: Vector3; readonly turn: Quaternion; readonly tip: Vector3 }

export interface Part {
  readonly name: string;
  /** A part in the `room` stays where it is while the desk turns under it. */
  readonly frame: 'room' | 'desk';
  /** How near a hand has to be. */
  readonly reach: number;
  on: boolean;
  /** Detents passed since the last frame. Each is felt in the hand and heard. */
  clicks: number;
  /** Metres from the hand to the part. */
  gap(hand: Hand): number;
  /** `room` is the same hand in the room, for something carried off a desk that turns. */
  take(hand: Hand, side: Side, room: Hand): void;
  hold?(hand: Hand, side: Side, dt: number, room: Hand): void;
  /** `lost` when the controller went out of sight, or the part was switched off, rather than let go. */
  drop?(hand: Hand, side: Side, lost: boolean): void;
  /** Every frame, held or not. `near` is a hand with nothing in it that has come close, for a button to be pushed by. */
  update?(dt: number, near: Hand | undefined): void;
  glow?(state: HandState): void;
}

/** From the grip to the end of the pointing finger, in the hand's own frame. */
const finger = new Vector3(...gloveTip);
const up = new Vector3(0, 1, 0);

class DeskHand {
  readonly room: Hand = { at: new Vector3(), turn: new Quaternion(), tip: new Vector3() };
  readonly desk: Hand = { at: new Vector3(), turn: new Quaternion(), tip: new Vector3() };
  closed = true;
  part?: Part;
  near?: Part;
  tracked = false;
  in(part: Part) { return part.frame === 'room' ? this.room : this.desk; }
}

/** Two hands and everything they can take hold of. */
export class Hands {
  readonly left = new DeskHand();
  readonly right = new DeskHand();
  /** How far the desk is turned, in radians, positive to the left as it comes round. */
  turn = 0;
  /** The hand that did the last thing, for a word about it to stand beside. */
  acting: Side = 'right';
  /** Everything a hand can take hold of. */
  readonly parts: Part[] = [];
  /** Hears a hand take something, let it go, or work it past a detent. */
  heard?: (did: 'take' | 'drop' | 'click', part: Part, side: Side) => void;
  private readonly undo = new Quaternion();

  add<P extends Part>(part: P) { this.parts.push(part); return part; }
  remove(part: Part) {
    const i = this.parts.indexOf(part);
    if (i >= 0) this.parts.splice(i, 1);
    for (const side of sides) {
      const hand = this[side];
      if (hand.part === part) hand.part = undefined;
      if (hand.near === part) hand.near = undefined;
    }
  }

  /** Lets go of everything, and waits for open hands. For when the desk appears, or the player looks away to a menu. */
  reset() {
    for (const side of sides) {
      const hand = this[side];
      this.let(hand, side, true);
      hand.closed = true;
      hand.near = undefined;
    }
    for (const part of this.parts) part.glow?.('idle');
  }

  private let(hand: DeskHand, side: Side, lost: boolean) {
    const { part } = hand;
    hand.part = undefined;
    if (!part) return;
    this.acting = side;
    this.heard?.('drop', part, side);
    part.drop?.(hand.in(part), side, lost);
  }

  private nearest(hand: DeskHand, other: DeskHand) {
    let found: Part | undefined, best = 1;
    for (const part of this.parts) {
      if (!part.on || part === other.part) continue;
      // Compared by how far into each part's reach the hand is, so a small key beside a big lever can still be taken.
      const share = part.gap(hand.in(part)) / part.reach;
      if (share < best) { best = share; found = part; }
    }
    return found;
  }

  update(input: Record<Side, HandInput>, dt: number) {
    this.undo.setFromAxisAngle(up, -this.turn);
    for (const side of sides) {
      const hand = this[side], from = input[side], { room, desk } = hand;
      hand.tracked = from.tracked;
      if (!from.tracked) {
        this.let(hand, side, true);
        hand.near = undefined;
        hand.closed = true;
        continue;
      }
      room.at.copy(from.at);
      room.turn.copy(from.turn);
      room.tip.copy(finger).applyQuaternion(from.turn).add(from.at);
      desk.at.copy(room.at).applyQuaternion(this.undo);
      desk.tip.copy(room.tip).applyQuaternion(this.undo);
      desk.turn.copy(this.undo).multiply(room.turn);
      if (hand.part && (!from.closed || !hand.part.on)) {
        const lost = from.closed;
        this.let(hand, side, lost);
        if (!lost) from.pulse(.15, 25);
      }
    }
    for (const side of sides) {
      const hand = this[side], from = input[side];
      if (!hand.tracked) continue;
      const near = hand.part ? undefined : this.nearest(hand, this[side === 'left' ? 'right' : 'left']);
      if (near && near !== hand.near) from.pulse(.08, 12);
      hand.near = near;
      if (near && from.closed && !hand.closed) {
        hand.part = near;
        hand.near = undefined;
        this.acting = side;
        this.heard?.('take', near, side);
        near.take(hand.in(near), side, hand.room);
        from.pulse(.3, 35);
      }
      hand.closed = from.closed;
      if (hand.part) this.acting = side;
      hand.part?.hold?.(hand.in(hand.part), side, dt, hand.room);
    }
    for (const part of this.parts) {
      const near = this.left.near === part ? this.left : this.right.near === part ? this.right : undefined;
      if (near) this.acting = near === this.left ? 'left' : 'right';
      part.update?.(dt, near?.in(part));
      part.glow?.(this.left.part === part || this.right.part === part ? 'held' : near ? 'near' : 'idle');
      if (!part.clicks) continue;
      part.clicks = 0;
      const side = this.left.part === part ? 'left' : this.right.part === part ? 'right' : this.acting;
      if (this[side].tracked) input[side].pulse(.22, 14);
      this.heard?.('click', part, side);
    }
  }
}

/** Radians between two detents of the knob and the rail. */
const notch = Math.PI / 12;

/** What every part has in common. `at` is its handle, and may move. */
abstract class Handle {
  on = true;
  clicks = 0;
  readonly at = new Vector3();
  readonly name: string;
  readonly frame: 'room' | 'desk';
  readonly reach: number;
  glow?: (state: HandState) => void;
  constructor(name: string, reach: number, frame: 'room' | 'desk' = 'desk') {
    this.name = name;
    this.reach = reach;
    this.frame = frame;
  }
  gap(hand: Hand) { return hand.at.distanceTo(this.at); }
}

/**
 * A lever or a drawer: it slides from `from` to `to`, lags the hand a little, and past halfway goes the rest of the way
 * by itself. `moved` hears where a hand sent it. `send` moves it without telling anyone, for a change that came from the server.
 */
export class Slide extends Handle implements Part {
  private readonly haul: Haul;
  private readonly along = new Vector3();
  private readonly from: Vector3;
  private readonly length: number;
  private out = false;
  private readonly moved: (out: boolean) => void;

  constructor(name: string, reach: number, from: Vector3, to: Vector3, moved: (out: boolean) => void) {
    super(name, reach);
    this.from = from.clone();
    this.along.copy(to).sub(from);
    this.length = this.along.length();
    this.along.divideScalar(this.length);
    this.haul = new Haul(this.length);
    this.moved = moved;
    this.at.copy(from);
  }

  /** 0 at `from`, 1 at `to`. */
  get travel() { return this.haul.travel; }
  get held() { return this.haul.hauling; }

  send(out: boolean) {
    this.out = out;
    if (!this.haul.hauling) this.haul.send(out);
  }

  /** Back at the start at once, for a handle that has done its work and is used again. */
  reset() { this.haul.reset(); this.out = false; }

  private way(hand: Hand) { return -hand.at.dot(this.along); }
  take(hand: Hand) { this.haul.grab(this.way(hand)); }
  hold(hand: Hand) { this.haul.pull(this.way(hand)); }
  drop(_hand: Hand, _side: Side, lost: boolean) {
    if (lost) this.haul.send(this.out);
    else this.haul.release();
  }

  update(dt: number) {
    const settled = this.haul.update(dt);
    this.at.copy(this.along).multiplyScalar(this.haul.travel * this.length).add(this.from);
    if (!settled || (settled === 'out') === this.out) return;
    this.out = !this.out;
    this.clicks++;
    this.moved(this.out);
  }
}

/** A knob: the wrist turns it. `turned` hears radians clockwise as the player sees it, with the hand's slide to the right added on. */
export class Knob extends Handle implements Part {
  angle = 0;
  private readonly axis: Vector3;
  private readonly right: Vector3;
  private readonly before = new Quaternion();
  private readonly change = new Quaternion();
  private readonly last = new Vector3();
  private readonly turned: (radians: number) => void;

  /** `axis` points out of the panel at the player, and `right` along it. */
  constructor(name: string, reach: number, at: Vector3, axis: Vector3, right: Vector3, turned: (radians: number) => void) {
    super(name, reach);
    this.at.copy(at);
    this.axis = axis.clone().normalize();
    this.right = right.clone().normalize();
    this.turned = turned;
  }

  take(hand: Hand) { this.before.copy(hand.turn); this.last.copy(hand.at); }

  hold(hand: Hand) {
    const { change, axis } = this;
    change.copy(this.before).invert().premultiply(hand.turn);
    // Of the hand's whole turn since the last frame, the part that is about the knob's own axis.
    let turn = 2 * Math.atan2(change.x * axis.x + change.y * axis.y + change.z * axis.z, change.w);
    if (turn > Math.PI) turn -= 2 * Math.PI;
    else if (turn < -Math.PI) turn += 2 * Math.PI;
    // Someone who pushes the knob sideways instead of turning it gets there too: a radian for each 6 cm.
    const slide = this.last.negate().add(hand.at).dot(this.right) / .06;
    this.before.copy(hand.turn);
    this.last.copy(hand.at);
    const clockwise = slide - turn;
    if (!clockwise) return;
    if (Math.floor(this.angle / notch) !== Math.floor((this.angle + clockwise) / notch)) this.clicks++;
    this.angle += clockwise;
    this.turned(clockwise);
  }
}

/** A crank: carried right round, clockwise about `axis`, it says so once. Let go early, it falls back. */
export class Crank extends Handle implements Part {
  /** How far round, from 0 to 1. */
  round = 0;
  private held = false;
  private last = 0;
  private spent = false;
  private readonly middle: Vector3;
  private readonly rest: Vector3;
  private readonly across: Vector3;
  private readonly done: () => void;
  private readonly arm = new Vector3();

  constructor(name: string, reach: number, middle: Vector3, knob: Vector3, axis: Vector3, done: () => void) {
    super(name, reach);
    this.middle = middle.clone();
    this.rest = knob.clone().sub(middle);
    this.across = new Vector3().crossVectors(this.rest, axis);
    this.done = done;
    this.place();
  }

  private angle(hand: Hand) {
    this.arm.copy(hand.at).sub(this.middle);
    return Math.atan2(this.arm.dot(this.across), this.arm.dot(this.rest));
  }

  private place() {
    const angle = this.round * 2 * Math.PI;
    this.at.copy(this.rest).multiplyScalar(Math.cos(angle)).addScaledVector(this.across, Math.sin(angle)).add(this.middle);
  }

  take(hand: Hand) { this.held = true; this.last = this.angle(hand); }

  hold(hand: Hand) {
    const angle = this.angle(hand);
    let step = angle - this.last;
    if (step > Math.PI) step -= 2 * Math.PI;
    else if (step < -Math.PI) step += 2 * Math.PI;
    this.last = angle;
    if (this.spent) return;
    const before = this.round;
    this.round = Math.max(0, before + step / (2 * Math.PI));
    if (Math.floor(before * 12) !== Math.floor(this.round * 12)) this.clicks++;
    // It rings just before the top, so the hand does not have to find the exact place.
    if (this.round < .96) return;
    this.round = 1;
    this.spent = true;
    this.done();
  }

  drop() { this.held = false; }

  update(dt: number) {
    if (!this.held && this.round) {
      if (this.spent) this.round = 0;
      else this.round = Math.max(0, this.round - 1.6 * dt);
      this.spent = false;
    }
    this.place();
  }
}

/** One wheel of the code: it steps as the hand slides up or down it, and once for a tap. */
export class Wheel extends Handle implements Part {
  private height = 0;
  private moved = false;
  private readonly up: Vector3;
  private readonly step: (by: 1 | -1) => void;

  constructor(name: string, reach: number, at: Vector3, upward: Vector3, step: (by: 1 | -1) => void) {
    super(name, reach);
    this.at.copy(at);
    this.up = upward.clone().normalize();
    this.step = step;
  }

  gap(hand: Hand) { return hand.tip.distanceTo(this.at); }
  take(hand: Hand) { this.height = hand.at.dot(this.up); this.moved = false; }
  hold(hand: Hand) {
    const height = hand.at.dot(this.up);
    while (Math.abs(height - this.height) >= .014) {
      const by = height > this.height ? 1 : -1;
      this.height += by * .014;
      this.moved = true;
      this.clicks++;
      this.step(by);
    }
  }
  drop(_hand: Hand, _side: Side, lost: boolean) { if (lost || this.moved) return; this.clicks++; this.step(1); }
}

/** A key pushed in with a finger, or by closing the hand at it. `node` is its face: across, out of the panel, and down. */
export class Key extends Handle implements Part {
  /** 0 up, 1 pushed home. */
  depth = 0;
  private closed = false;
  private ready = false;
  private readonly inverse = new Matrix4();
  private readonly local = new Vector3();
  private readonly half: { x: number; z: number };
  private readonly pushed: () => void;
  static readonly travel = .012;

  constructor(name: string, width: number, height: number, pushed: () => void) {
    super(name, .05);
    this.half = { x: width / 2, z: height / 2 };
    this.pushed = pushed;
  }

  /** Reads where `node` is on the desk. Call once it is in place. */
  settle(node: Object3D, desk: Object3D) {
    node.updateWorldMatrix(true, false);
    desk.updateWorldMatrix(true, false);
    this.inverse.copy(node.matrixWorld).invert().multiply(desk.matrixWorld);
    node.getWorldPosition(this.at);
    desk.worldToLocal(this.at);
    return this;
  }

  gap(hand: Hand) {
    const { local, half } = this;
    local.copy(hand.tip).applyMatrix4(this.inverse);
    return Math.hypot(Math.max(0, Math.abs(local.x) - half.x), Math.max(0, Math.abs(local.z) - half.z), Math.max(0, local.y - Key.travel, -local.y - .03));
  }

  take() { this.closed = true; this.fire(); }
  drop() { this.closed = false; }

  private fire() {
    // A finger that has just pushed the key and then closes on it has pushed it once.
    if (this.ready) { this.clicks++; this.pushed(); }
    this.ready = false;
  }

  update(dt: number, near: Hand | undefined) {
    let push = this.closed ? 1 : 0;
    if (near && !push) {
      const { x, y, z } = this.local.copy(near.tip).applyMatrix4(this.inverse);
      const over = Math.abs(x) < this.half.x + .006 && Math.abs(z) < this.half.z + .006 && y > -.03;
      if (over) push = Math.min(1, Math.max(0, 1 - y / Key.travel));
      if (push >= .95) this.fire();
    }
    // A key that is off cannot see the finger. JOIN goes off while the server answers and comes back as LEAVE, under the same finger.
    if (push < .2 && this.on) this.ready = true;
    this.depth = push > this.depth ? push : Math.max(push, this.depth - 9 * dt);
  }
}

/**
 * The rail that turns the desk. The desk follows the hand round, runs on a little when it is let go, and settles with
 * the nearest of `stops` in front if it comes to rest close to one.
 */
export class Rail extends Handle implements Part {
  /** Radians, positive to the left. */
  turn = 0;
  private speed = 0;
  private last = 0;
  private holder?: Side;
  private readonly inner: number;
  private readonly outer: number;
  private readonly height: number;
  private readonly stops: readonly number[];

  constructor(inner: number, outer: number, height: number, stops: readonly number[]) {
    super('rail', .06, 'room');
    this.inner = inner;
    this.outer = outer;
    this.height = height;
    this.stops = stops;
  }

  /** Either edge of the desk: the rail round the player, and the brass round the outside. */
  gap({ at: { x, y, z } }: Hand) {
    const r = Math.hypot(x, z);
    return Math.hypot(Math.min(Math.abs(r - this.inner), Math.abs(r - this.outer)), y - this.height);
  }

  private heading({ at: { x, z } }: Hand) { return Math.atan2(-x, -z); }

  take(hand: Hand, side: Side) { this.holder = side; this.last = this.heading(hand); this.speed = 0; }

  hold(hand: Hand, side: Side, dt: number) {
    if (this.holder !== side) return;
    const heading = this.heading(hand), before = this.turn;
    const step = wrap(heading - this.last);
    this.last = heading;
    this.turn = wrap(before + step);
    if (Math.floor(before / notch) !== Math.floor(this.turn / notch)) this.clicks++;
    if (dt > 0) this.speed += (step / dt - this.speed) * Math.min(1, dt * 18);
  }

  drop(_hand: Hand, side: Side, lost: boolean) {
    if (this.holder !== side) return;
    this.holder = undefined;
    this.speed = lost ? 0 : Math.max(-3.5, Math.min(3.5, this.speed));
  }

  update(dt: number) {
    if (this.holder) return;
    let nearest = Infinity;
    for (const stop of this.stops) {
      const way = wrap(stop - this.turn);
      if (Math.abs(way) < Math.abs(nearest)) nearest = way;
    }
    if (Math.abs(this.speed) < .35 && Math.abs(nearest) < .25) {
      this.speed = 0;
      this.turn = wrap(this.turn + nearest * (1 - Math.exp(-6 * dt)));
      return;
    }
    this.turn = wrap(this.turn + this.speed * dt);
    this.speed *= Math.exp(-2.6 * dt);
    if (Math.abs(this.speed) < .02) this.speed = 0;
  }
}

export const wrap = (radians: number) => {
  const turn = radians % (2 * Math.PI);
  return turn > Math.PI ? turn - 2 * Math.PI : turn < -Math.PI ? turn + 2 * Math.PI : turn;
};

/** How a carried thing sits in the hand once it has been picked up, in the hand's frame. */
export interface Hold { readonly at: Vector3; readonly turn: Quaternion }

/**
 * Something picked up and carried: a toy aircraft or a trinket. It comes with the hand, and `drop` hears where it was let
 * go. `at` is where it rests, in its own frame, and `body` is where it is now, in the room.
 */
export class Carry extends Handle implements Part {
  readonly body = { at: new Vector3(), turn: new Quaternion() };
  carried = false;
  private readonly grip: Hold;
  private readonly offset = { at: new Vector3(), turn: new Quaternion() };
  private readonly events: { taken(): void; moved(at: Vector3): void; dropped(at: Vector3, lost: boolean): void };
  private readonly start: (body: Carry['body']) => void;

  /** `start` writes where the thing is in the room as it is taken, so it does not jump into the hand. */
  constructor(name: string, reach: number, grip: Hold, start: (body: Carry['body']) => void, events: Carry['events']) {
    super(name, reach);
    this.grip = grip;
    this.start = start;
    this.events = events;
  }

  /** Taken with the palm or with the fingers. */
  gap(hand: Hand) { return Math.min(hand.at.distanceTo(this.at), hand.tip.distanceTo(this.at)); }

  take(_hand: Hand, _side: Side, room: Hand) {
    const { body, offset } = this;
    this.start(body);
    offset.turn.copy(room.turn).invert();
    offset.at.copy(body.at).sub(room.at).applyQuaternion(offset.turn);
    offset.turn.multiply(body.turn);
    this.carried = true;
    this.events.taken();
  }

  hold(_hand: Hand, _side: Side, dt: number, room: Hand) {
    const { body, offset, grip } = this;
    const ease = 1 - Math.exp(-14 * dt);
    offset.at.lerp(grip.at, ease);
    offset.turn.slerp(grip.turn, ease);
    body.at.copy(offset.at).applyQuaternion(room.turn).add(room.at);
    body.turn.copy(room.turn).multiply(offset.turn);
    this.events.moved(body.at);
  }

  drop(_hand: Hand, _side: Side, lost: boolean) {
    this.carried = false;
    this.events.dropped(this.body.at, lost);
  }
}
