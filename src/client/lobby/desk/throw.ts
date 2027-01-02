import { Matrix4, Quaternion, Vector3 } from '@iwsdk/core';
import { shed } from './bench.ts';
import type { Probe } from './solids.ts';

// A toy aircraft thrown from the hand (ADR 103), without drawing it. It leaves with the hand's speed and glides, and then
// banks round and comes home by itself. It can only crash on the way out, so a good throw always comes back. Everything is in
// the room, in metres and seconds, and nothing allocates per frame.

/** The hand's speed above which letting go is a throw. Chosen by reasoning, and not yet tried in a headset. */
export const hurl = 1.3;
/** And over a place where it can be put down, so that someone in a hurry still puts it there. */
export const hurlOver = 2.2;
/** The fastest it goes, whatever the hand did, and how fast it can be made to roll, in radians. */
const fastest = 6, whirl = 15;
/** It glides this long before it turns for home, and is brought home after `patience` if it has not got there. */
const glide = 0.75, patience = 7;
/** How near home it is when it settles on its stand, and how high above it that is. */
const near = 0.16, above = 0.1;
/** How far it keeps from the player's eyes on the way back. */
const clear = 0.75;
/** From its middle to its nose and its wing tips, a little less than they are, so that it does not burst at a near miss. */
const long = 0.05, wide = 0.055;
/** Its wings count once it is this old, clear of whatever the hand was beside. */
const clearOfHand = 0.1;
/** How far ahead it looks on the way back, in seconds and at most in metres. */
const looks = 0.6, farthest = 1.2;
/** The longest step in which it is moved. */
const beat = 1 / 90;

const up = new Vector3(0, 1, 0), nose = new Vector3(0, 0, -1), origin = new Vector3();

export class Flight {
  readonly at = new Vector3();
  readonly turn = new Quaternion();
  private readonly go = new Vector3();
  /** Which way it points, before any roll. */
  private readonly level = new Quaternion();
  private roll = 0;
  private spin = 0;
  private bank = 0;
  private age = 0;
  /** When it turned for home. */
  private turned = Infinity;
  private readonly want = new Vector3();
  private readonly axis = new Vector3();
  private readonly goal = new Quaternion();
  private readonly matrix = new Matrix4();
  private readonly from = new Vector3();
  private readonly side = new Vector3();

  /** `spin` is how fast the wrist was turning about the way it points, clockwise. */
  launch({ at, turn }: { at: Vector3; turn: Quaternion }, speed: Vector3, spin: number) {
    this.at.copy(at);
    this.turn.copy(turn);
    this.level.copy(turn);
    this.go.copy(speed).clampLength(0, fastest);
    this.spin = Math.abs(spin) < 3 ? 0 : Math.max(-whirl, Math.min(whirl, spin * 1.4));
    this.roll = this.bank = this.age = 0;
    this.turned = Infinity;
  }

  /** `home` is its stand, `eye` the player's, and `probe` finds what is in the way. */
  step(dt: number, home: Vector3, eye: Vector3, probe: Probe): 'flying' | 'home' | 'crashed' {
    for (let left = Math.min(dt, 0.25); left > 0; left -= beat) {
      const now = this.move(Math.min(left, beat), home, eye, probe);
      if (now !== 'flying') return now;
    }
    this.turn.copy(this.level).multiply(this.goal.setFromAxisAngle(nose, this.roll + this.bank));
    return 'flying';
  }

  private move(dt: number, home: Vector3, eye: Vector3, probe: Probe) {
    const { at, go, want, axis } = this;
    this.age += dt;
    // One that is about to fly into something does.
    if (this.age > glide && this.turned === Infinity && !probe(at, want.copy(at).addScaledVector(go, 0.35))) this.turned = this.age;
    const returning = this.age - this.turned;
    let lean = 0;
    if (returning < 0) {
      // Its wings carry most of its weight.
      go.y -= 1.1 * dt;
      go.multiplyScalar(Math.exp(-0.3 * dt));
    } else {
      want.copy(home).sub(at);
      // It comes in from above, clear of the desk.
      want.y += above + 0.5 * Math.min(1, Math.max(0, Math.hypot(want.x, want.z) - 0.15));
      const far = want.length();
      // From outside, it lines up with the doors or a bay before it comes in.
      this.enter(want);
      const ahead = want.length();
      if (far < near || this.age > patience) return 'home';
      want.divideScalar(ahead || 1);
      const pace = go.length(), heading = axis.copy(go).divideScalar(pace || 1), off = Math.acos(Math.max(-1, Math.min(1, heading.dot(want))));
      // Pointed straight away from home, it turns level.
      axis.cross(want);
      if (axis.lengthSq() < 1e-6) axis.copy(up);
      axis.normalize();
      const rate = Math.min(off, (3.4 + 3 * returning) * dt);
      go.applyAxisAngle(axis, rate);
      lean = -axis.y * Math.min(1.1, off * 1.4);
      const wanted = Math.max(0.55, Math.min(4, 2.2 * far));
      go.setLength(pace + (wanted - pace) * (1 - Math.exp(-3.5 * dt)));
    }
    if (returning > 0) {
      // Round the player's head, and not through it.
      want.copy(at).sub(eye);
      const gap = want.length();
      if (gap < clear) {
        want.divideScalar(gap || 1);
        // Less and less of its speed is towards them, and none by two thirds of the way.
        const nearer = -go.dot(want), share = Math.min(1, (3 * (clear - gap)) / clear);
        go.addScaledVector(want, (clear - gap) * 60 * dt + Math.max(0, nearer) * share);
      }
      // And off the walls, the roof and the ground, and over the sill.
      const front = at.z < shed.front, beside = !front && Math.abs(at.x) > shed.x;
      const low = (front || beside ? 0.9 : at.z < shed.front + 0.9 ? shed.sill + 0.4 : 0.5) - at.y;
      if (low > 0) go.y += Math.min(0.6, low) * 45 * dt;
      if (front && Math.abs(at.x) > shed.doors) go.z -= Math.max(0, at.z - shed.front + 0.8) * 60 * dt;
      if (!front && !beside) {
        const wide = Math.abs(at.x) - shed.x + 0.7, high = at.y - shed.roof + 0.6, deep = at.z - shed.back + 0.7;
        if (wide > 0) go.x -= Math.sign(at.x) * wide * 60 * dt;
        if (high > 0) go.y -= high * 60 * dt;
        if (deep > 0) go.z -= deep * 60 * dt;
      }
      // It goes round what is in its way, and over it rather than under.
      const reach = Math.min(farthest, Math.max(0.15, looks * go.length()), at.distanceTo(home)), ahead = probe(at, want.copy(go).setLength(reach).add(at));
      if (ahead) {
        const close = (1 - ahead.along / reach) ** 2;
        go.addScaledVector(ahead.normal, close * 36 * dt);
        if (ahead.normal.y > -0.5) go.y += close * 24 * dt;
      }
    }

    const { from, side } = this;
    from.copy(at);
    at.addScaledVector(go, dt);
    want.copy(go).setLength(long).add(at);
    if (returning < 0) {
      if (probe(from, want) || (this.age > clearOfHand && (this.tip(1, from, at, probe) || this.tip(-1, from, at, probe)))) {
        at.copy(from);
        return 'crashed';
      }
    } else {
      const struck = probe(from, want);
      if (struck) {
        // What is left of a fast one's way skims along it.
        at.copy(from);
        const into = go.dot(side.copy(struck.normal));
        if (into < 0) go.addScaledVector(side, 0.05 - into);
        if (!probe(from, want.copy(go).setLength(long + go.length() * dt).add(at))) at.addScaledVector(go, dt);
      }
    }

    // The nose comes round to the way it goes.
    if (go.lengthSq() > 0.01 && Math.abs(go.y) < 0.98 * go.length()) {
      this.goal.setFromRotationMatrix(this.matrix.lookAt(origin, go, up));
      this.level.slerp(this.goal, 1 - Math.exp(-11 * dt));
    }
    this.bank += (lean - this.bank) * (1 - Math.exp(-6 * dt));
    if (this.spin) {
      this.roll += this.spin * dt;
      this.spin *= Math.exp(-0.9 * dt);
      // It rolls out level.
      if (Math.abs(this.spin) < 5 && Math.abs(wrapped(this.roll)) < 0.2) this.spin = 0;
    } else {
      this.roll = wrapped(this.roll);
      this.roll *= Math.exp(-8 * dt);
    }
    return 'flying';
  }

  /** Whether the wing tip on one side meets something between two places of its middle. */
  private tip(which: 1 | -1, from: Vector3, to: Vector3, probe: Probe) {
    const { side, axis } = this;
    side.set(which * wide, 0, 0).applyQuaternion(this.turn);
    return probe(axis.copy(from).add(side), side.add(to));
  }

  /** Outside the hangar, sets `want` to where it has to go to come in, which is not straight home. */
  private enter(want: Vector3) {
    const { at } = this, level = 1.5 - at.y, fits = at.y > shed.low && at.y < shed.high;
    if (at.z < shed.front) {
      if (Math.abs(at.x) > shed.doors || !fits) want.set(-at.x, level, Math.min(-0.3, shed.front - 0.8 - at.z));
    } else if (Math.abs(at.x) > shed.x - 0.1) {
      let bay: readonly [number, number] = shed.bays[0];
      for (const other of shed.bays) if (Math.abs(other[0] - at.z) < Math.abs(bay[0] - at.z)) bay = other;
      const side = Math.sign(at.x), along = bay[0] - at.z;
      want.set((fits && Math.abs(along) < bay[1] ? shed.x - 1 : shed.x + 0.8) * side - at.x, level, along);
    }
  }
}
const wrapped = (angle: number) => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
