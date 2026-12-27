import type { Vector3 } from '@iwsdk/core';
import { clamp } from '../shared/flight-math.ts';

// Pulling the laser scope down from the roof and pushing it back ([ADR 85](../../docs/adr/85-gunner-stations.md)).
// The scope has weight: it lags the hand that hauls it, and goes the rest of the way by itself once the haul is
// nearly done or the hand lets go past halfway.

/** How far the handle moves between folded and down, in metres, so the scope keeps pace with the hand. */
export const haulLength = 0.52;
/** How close to the end of its travel the scope takes over from the hand. */
const catchAt = 0.93;
/** How quickly the scope closes on the hand, per second, and its speed when it moves by itself, in travels a second. */
const follow = 13;
const runaway = 3.4;

export class ScopeHaul {
  /** 0 folded against the roof, 1 down and locked. */
  travel = 0;
  /** Locked down, with the beam on. It stays open until the scope has clearly started back up. */
  open = false;
  hauling = false;
  private goal = 0;
  private from = 0;
  private grabbedAt = 0;
  private wanted = 0;

  /** A hand takes the handle at height `y`, in metres. */
  grab(y: number) {
    this.hauling = true;
    this.from = this.wanted = this.travel;
    this.grabbedAt = y;
  }

  /** The hauling hand is at `y`. Near the end of the haul the scope leaves the hand and locks. */
  pull(y: number) {
    if (!this.hauling) return;
    this.wanted = clamp(this.from + (this.grabbedAt - y) / haulLength, 0, 1);
    if (this.from < 0.5 ? this.wanted >= catchAt : this.wanted <= 1 - catchAt) this.send(this.from < 0.5);
  }

  /** The hand lets go: past halfway the scope carries on, and short of it the scope goes back. */
  release() {
    if (this.hauling) this.send(this.from < 0.5 ? this.travel > 0.45 : this.travel > 0.55);
  }

  /** Sends the scope down or away by itself. */
  send(down: boolean) {
    this.hauling = false;
    this.goal = down ? 1 : 0;
  }

  /** Folds the scope away at once, for a new seat or a new aircraft. */
  reset() {
    this.send(false);
    this.travel = 0;
    this.open = false;
  }

  /** Moves the scope, and says when it has just locked down or folded away. */
  update(dt: number): 'down' | 'up' | undefined {
    const before = this.travel;
    if (this.hauling) this.travel += (this.wanted - before) * (1 - Math.exp(-follow * dt));
    else this.travel = before + clamp(this.goal - before, -runaway * dt, runaway * dt);
    if (this.open && this.travel < 0.85) this.open = false;
    if (this.travel === before) return undefined;
    if (!this.hauling && this.travel === 1 && !this.open) {
      this.open = true;
      return 'down';
    }
    return !this.hauling && this.travel === 0 ? 'up' : undefined;
  }
}

/** What the gunner's hands work on the scope. Points are in the seat's frame and follow the scope as it moves. */
export interface ScopeControls {
  readonly haul: ScopeHaul;
  readonly handle: Vector3;
  readonly grips: { readonly left: Vector3; readonly right: Vector3 };
  /** How far the grips are pushed, -1 to 1: positive is right and up in the picture. */
  readonly steer: { yaw: number; pitch: number };
  /** Where the hands hold the grips, for the glass to show: right and up from the middle, 1 at full push. */
  readonly push: { x: number; y: number; held: boolean };
  /** Whether a pull of the trigger launches now. */
  readonly ready: boolean;
  /** Turns the zoom one stop in, or out for -1. Says whether it changed. */
  turnZoom(step: number): boolean;
}
