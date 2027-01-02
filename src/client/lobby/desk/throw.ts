import { Matrix4, Quaternion, Vector3 } from '@iwsdk/core';
import { shed, solid, walls } from './bench.ts';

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

  /** `home` is its stand, `eye` the player's, and `turn` the desk's. */
  step(dt: number, home: Vector3, eye: Vector3, turn: number): 'flying' | 'home' | 'crashed' {
    for (let left = Math.min(dt, 0.25); left > 0; left -= beat) {
      const now = this.move(Math.min(left, beat), home, eye, turn);
      if (now !== 'flying') return now;
    }
    this.turn.copy(this.level).multiply(this.goal.setFromAxisAngle(nose, this.roll + this.bank));
    return 'flying';
  }

  private move(dt: number, home: Vector3, eye: Vector3, turn: number) {
    const { at, go, want, axis } = this;
    this.age += dt;
    // One that is about to fly into a wall does.
    if (this.age > glide && this.turned === Infinity && !walls(want.copy(at).addScaledVector(go, 0.35))) this.turned = this.age;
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
      // From outside, it lines up with the doors before it comes in.
      if (at.z < shed.front && (Math.abs(at.x) > 1.3 || at.y > 3.4)) want.set(0, 1.7 - at.y, Math.min(-0.3, shed.front - 0.8 - at.z)).setX(-at.x);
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
      const inside = at.z > shed.front, low = (inside ? (at.z < shed.front + 0.9 ? shed.sill + 0.4 : 0.5) : 0.9) - at.y;
      if (low > 0) go.y += Math.min(0.6, low) * 45 * dt;
      if (!inside && Math.abs(at.x) > 1.3) go.z -= Math.max(0, at.z - shed.front + 0.8) * 60 * dt;
      if (inside) {
        const wide = Math.abs(at.x) - shed.x + 0.7, high = at.y - shed.roof + 0.6, deep = at.z - shed.back + 0.7;
        if (wide > 0) go.x -= Math.sign(at.x) * wide * 60 * dt;
        if (high > 0) go.y -= high * 60 * dt;
        if (deep > 0) go.z -= deep * 60 * dt;
      }
    }

    at.addScaledVector(go, dt);
    if (returning >= 0 && walls(at)) {
      // What is left of a fast one's way skims along the wall.
      want.copy(at);
      at.x = Math.max(0.05 - shed.x, Math.min(shed.x - 0.05, at.x));
      at.y = Math.max(at.z < shed.front + 0.2 ? shed.sill + 0.02 : 0.02, Math.min(shed.roof - 0.05, at.y));
      at.z = Math.min(shed.back - 0.05, at.z);
      if (at.x !== want.x) go.x = 0;
      if (at.y !== want.y) go.y = 0;
      if (at.z !== want.z) go.z = 0;
    }
    if (returning < 0 && solid(at, turn)) {
      at.addScaledVector(go, -dt);
      return 'crashed';
    }

    // The nose comes round to the way it goes.
    if (go.lengthSq() > 0.01 && Math.abs(go.y) < 0.98 * go.length()) {
      this.goal.setFromRotationMatrix(this.matrix.lookAt(origin, go, up));
      this.level.slerp(this.goal, 1 - Math.exp(-9 * dt));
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
}
const wrapped = (angle: number) => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
