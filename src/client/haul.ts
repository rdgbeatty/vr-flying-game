import type { Vector3 } from '@iwsdk/core';
import { clamp } from '../shared/flight-math.ts';
import type { AimCommand } from '../shared/protocol.ts';
import type { Visor } from './visor.ts';

// Hauling a gunner's fitting out and putting it away ([ADR 85](../../docs/adr/85-gunner-stations.md)): the laser scope out of
// the roof or the dash, the Seeker's eye off its button, the bomb's station down its track, and the cannon's handle back. A
// fitting has weight: it lags the hand that hauls it, and goes the rest of the way by itself once the haul is nearly done or
// the hand lets go past halfway.

/** How close to the end of its travel the fitting takes over from the hand. */
const catchAt = 0.93;
/** How quickly the fitting closes on the hand, per second, and its speed when it moves by itself, in travels a second. */
const follow = 13;
const runaway = 3.4;

export class Haul {
  /** 0 stowed, 1 out and locked. */
  travel = 0;
  /** Locked out, with its weapon live. It stays open until the fitting has clearly started back. */
  open = false;
  hauling = false;
  /** How far the hand goes between stowed and out, in metres, or 1 for a fitting that measures its way in travels. */
  private readonly length: number;
  private goal = 0;
  private from = 0;
  private grabbedAt = 0;
  private wanted = 0;

  constructor(length: number) { this.length = length; }

  /** A hand takes the handle at `at` along its way, which falls as the fitting comes out. */
  grab(at: number) {
    this.hauling = true;
    this.from = this.wanted = this.travel;
    this.grabbedAt = at;
  }

  /** The hauling hand is at `at`. Near the end of the haul the fitting leaves the hand and locks. */
  pull(at: number) {
    if (!this.hauling) return;
    this.wanted = clamp(this.from + (this.grabbedAt - at) / this.length, 0, 1);
    if (this.from < 0.5 ? this.wanted >= catchAt : this.wanted <= 1 - catchAt) this.send(this.from < 0.5);
  }

  /** The hand lets go: past halfway the fitting carries on, and short of it the fitting goes back. */
  release() {
    if (this.hauling) this.send(this.from < 0.5 ? this.travel > 0.45 : this.travel > 0.55);
  }

  /** Sends the fitting out or away by itself. */
  send(out: boolean) {
    this.hauling = false;
    this.goal = out ? 1 : 0;
  }

  /** Stows the fitting at once, for a new seat or a new aircraft, or puts it `out`. */
  reset(out = false) {
    this.send(out);
    this.travel = out ? 1 : 0;
    this.open = out;
  }

  /** Moves the fitting, and says when it has just locked out or been put away. */
  update(dt: number): 'out' | 'away' | undefined {
    const before = this.travel;
    if (this.hauling) this.travel += (this.wanted - before) * (1 - Math.exp(-follow * dt));
    else this.travel = before + clamp(this.goal - before, -runaway * dt, runaway * dt);
    if (this.open && this.travel < 0.85) this.open = false;
    if (this.travel === before) return undefined;
    if (!this.hauling && this.travel === 1 && !this.open) {
      this.open = true;
      return 'out';
    }
    return !this.hauling && this.travel === 0 ? 'away' : undefined;
  }
}

/** A fitting a hand hauls out by its handle. Points are in the seat's frame and follow the fitting as it moves. */
export interface Fitting {
  readonly haul: Haul;
  readonly handle: Vector3;
  /** Where a hand is along the handle's way, which falls as the fitting comes out. */
  along(hand: Vector3): number;
  /** Whether a pull of its trigger, or a press of its button, launches now. */
  readonly ready: boolean;
}

/** What the gunner's hands work for the Seeker. */
export interface SeekerControls extends Fitting {
  /** The button that launches it, and the key that lets go of its target. */
  readonly fire: Vector3;
  readonly drop: Vector3;
}

/**
 * What the gunner's hands work for the glide bomb. With the visor at their face, the points are in the bomb's cockpit
 * rather than on the station, in the same frame round the gunner's eye.
 */
export interface GlideControls extends Fitting {
  /** The visor's left and right handles and the one on the lid in the sill. Any of them hauls the station. */
  readonly handles: readonly Vector3[];
  /** Which of them the hand that hauls it has. */
  part: number;
  /** The grip of the stick, which leans with the steering. */
  readonly grip: Vector3;
  /** The button that launches a bomb. */
  readonly fire: Vector3;
  /** The handle in the bomb that goes back to the seat. */
  readonly seat: Vector3;
  readonly visor: Visor;
  /** A hand at `hand` takes one of the visor's handles once it is down, and moves it, as `Visor.carry` says. */
  takeVisor(hand: Vector3): void;
  carryVisor(hand: Vector3): 'stow' | 'shut' | undefined;
  /** How far the picture the stick steers is turned from the seat's front, in radians to the left. */
  readonly heading: number;
}

/** What the Portside gunner's hands work on the window gun. Its yellow handle, hauled back, loads the cannon. */
export interface GunControls extends Fitting {
  readonly grips: { readonly left: Vector3; readonly right: Vector3 };
  /** The aim a hand at `hand` holds the gun at by one of its grips, in radians. Only its changes count. */
  bearing(side: 'left' | 'right', hand: Vector3, out: AimCommand): void;
}

/** What the gunner's hands work on the laser scope. */
export interface ScopeControls extends Fitting {
  readonly grips: { readonly left: Vector3; readonly right: Vector3 };
  /** The keys on its shoulders. */
  readonly zoomKeys: { readonly 'zoom-in': Vector3; readonly 'zoom-out': Vector3 };
  /** How far its picture is turned from the seat's front, in radians to the left, so a push to the right is to its right. */
  readonly heading: number;
  /** How far the grips are pushed, -1 to 1: positive is right and up in the picture. */
  readonly steer: { yaw: number; pitch: number };
  /** Where the hands hold the grips, for the glass to show: right and up from the middle, 1 at full push. */
  readonly push: { x: number; y: number; held: boolean };
}
