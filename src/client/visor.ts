import { Vector3 } from '@iwsdk/core';
import { trackCentre, visorAngle, visorReach, visorTrack } from '../scene-assets/bomb-station.scene-asset.ts';
import { clamp } from '../shared/flight-math.ts';

// The headpiece of the bomb station once it is down ([ADR 85](../../docs/adr/85-gunner-stations.md)). Its front slides out on
// bellows, so a hand on one of its side handles can bring it to the gunner's face, and then they look out of the bomb. A
// push away brings them back, and so does a pull on the handle in the bomb's cockpit. A gunner may also just lean in to
// it, and lean back. Points are in the station's frame: its middle is the gunner's eye, and it faces them from -Z.

/** How near the glass the eyes go in, how far they must have been from it first, and how far they lean back to come out, in metres. */
export const putOn = 0.20;
const clearOfFace = 0.28;
const leanOut = 0.31;
/** How far a hand pushes the visor away again, or pulls the SEAT handle, to go back to the seat. */
export const pullOff = 0.07;
/**
 * How far a hand moves before it is clear whether it pulls the visor out or pushes it back up its track, and how steep that is.
 * The track also leads back over the gunner's head, so the way up it is partly toward them.
 */
const decide = 0.035;
const steep = 0.6;
/** How quickly the front closes on the hand, and how fast it goes back by itself, per second. */
const follow = 13;
const homing = 2.6;

/** Where the glass is when the visor is down and its front is in, and the ways it slides and rides its track. */
const glass = new Vector3(0, trackCentre + Math.sin(visorAngle.down) * visorTrack, -Math.cos(visorAngle.down) * visorTrack);
const toFace = glass.clone().normalize().negate();
const upTrack = new Vector3(0, toFace.z, -toFace.y);

export class Visor {
  /** The gunner looks out of the bomb. */
  on = false;
  /** How far the front is out, from 0 to 1. */
  reach = 0;
  /** A hand has one of its handles. */
  held = false;
  /** Where the gunner's eyes were as they went in. */
  readonly eye = new Vector3();
  private readonly start = new Vector3();
  private readonly hand = new Vector3();
  private readonly moved = new Vector3();
  private from = 0;
  private wanted = 0;
  private sliding = false;
  /** The gunner leaned in, and comes out by leaning back. */
  private leant = false;
  private cleared = true;
  private left = false;

  /** A hand at `hand` closes on a side handle. */
  take(hand: Vector3) {
    this.held = true;
    this.sliding = false;
    this.grip(hand);
  }

  private grip(hand: Vector3) {
    this.hand.copy(hand);
    this.start.copy(hand);
    this.from = this.wanted = this.reach;
  }

  /**
   * Moves the front with that hand. The answer is `stow` when the hand takes the visor back up its track instead, and `shut` when
   * it pushes it straight away, which leaves it to go up by itself.
   */
  carry(hand: Vector3): 'stow' | 'shut' | undefined {
    if (!this.held) return undefined;
    this.hand.copy(hand);
    const toward = this.moved.subVectors(hand, this.start).dot(toFace), up = this.moved.dot(upTrack);
    if (this.on) {
      if (toward < -pullOff) this.leave();
      return undefined;
    }
    if (!this.sliding) {
      if (Math.max(Math.abs(toward), Math.abs(up)) < decide) return undefined;
      if (this.reach < 0.15 && up > Math.abs(toward) * steep) return 'stow';
      if (this.reach < 0.15 && toward < 0) return toward < -pullOff ? 'shut' : undefined;
      this.sliding = true;
    }
    this.wanted = clamp(this.from + toward / visorReach, 0, 1);
    return undefined;
  }

  release() { this.held = false; }

  /** Back to the seat. The front goes home by itself, or stays with a hand that has it. */
  leave() {
    if (!this.on) return;
    this.on = this.cleared = false;
    this.left = this.sliding = true;
    if (this.held) this.grip(this.hand);
  }

  /**
   * Moves the front, and says when the gunner at `eye` has just gone into the bomb or come back. `live` says there is a
   * picture to look at. Without one the answer is `dark` once, and they stay in the seat.
   */
  update(dt: number, eye: Vector3, down: boolean, live: boolean): 'on' | 'off' | 'dark' | undefined {
    if (!down) this.leave();
    if (!this.on) {
      if (!down || !this.held) this.reach = Math.max(0, this.reach - homing * dt);
      else if (this.sliding) this.reach += (this.wanted - this.reach) * (1 - Math.exp(-follow * dt));
    }
    const gap = this.moved.copy(toFace).multiplyScalar(this.reach * visorReach).add(glass).distanceTo(eye);
    if (this.on && this.leant && gap > leanOut) this.leave();
    if (this.left) {
      this.left = false;
      return 'off';
    }
    if (this.on) return undefined;
    if (gap > clearOfFace) this.cleared = true;
    if (!down || gap > putOn || !this.cleared) return undefined;
    this.cleared = false;
    if (!live) return 'dark';
    this.on = true;
    this.leant = this.reach < 0.4;
    this.eye.copy(eye);
    // A push away counts from here.
    if (this.held) this.grip(this.hand);
    return 'on';
  }

  /** Puts the front home at once, with the gunner in the seat: a new seat or aircraft. */
  reset() {
    this.on = this.held = this.sliding = this.leant = this.left = false;
    this.reach = this.wanted = this.from = 0;
    this.cleared = true;
  }
}
