import { Quaternion, Vector3 } from '@iwsdk/core';
import { clamp, radians } from '../shared/flight-math.ts';

// Where the laser scope looks ([ADR 85](../../docs/adr/85-gunner-stations.md)). The beam holds a point in the world while
// the aircraft turns and moves, and the gunner steers it from there. It leaves a lens on the outside of the aircraft, so it
// reaches about a hemisphere: at the rim it waits, rather than point through the aircraft, and takes the point up again when
// the pilot brings it back. Recentred, it looks ahead of the aircraft and turns with it, until a hand takes a grip.

/** The beam of a lens under the nose reaches this far above the airframe's level. */
export const scopeRim = radians(5);
/** Ahead is this far below the nose: enough to put the dot on the ground a few hundred metres away in level flight. */
export const scopeAhead = radians(10);
const ahead = new Vector3(0, -Math.sin(scopeAhead), -Math.cos(scopeAhead));
/** How long the beam takes to swing ahead, in seconds: quick, but the gunner sees where it went. */
const swingTime = 0.3;
/** How far behind straight down the beam is when it counts as lost, as a share of its length: 10°. */
const passed = Math.sin(radians(10));
const below = [0, -1, 0] as const;
/** How fast the picture turns to put the horizon level, in radians a second: slow enough to follow as a spot passes below. */
const levelRate = 2.5;
const vertical = new Vector3(0, 1, 0);

/**
 * How fast a push steers the beam, in radians a second. A light push moves a fixed share of the picture, so fine aim
 * works at any zoom, and a full push sweeps across the ground, more slowly while `zoom` brings it closer.
 */
export const steerRate = (push: number, view: number, zoom = 1) => push * 0.35 * view + push ** 3 * 0.5 / Math.max(1, zoom);

export class ScopeAim {
  /** Where the beam points, and which way is up in the picture, in the world. */
  readonly direction = new Vector3(0, 0, -1);
  readonly up = new Vector3(0, 1, 0);
  /** The beam is waiting at the rim, and the angle toward the rim in the picture: 0 is right and a quarter turn up. */
  limited = false;
  rimAngle = 0;
  /** The beam stays ahead of the aircraft, where `recenter` sent it. */
  centred = false;
  /** Where the beam points in the airframe, whose front is -Z. */
  readonly local = new Vector3(0, 0, -1);
  /** How much of its swing ahead is done, and where in the airframe that began. */
  private swing = 1;
  private readonly from = new Vector3();
  private readonly turn = new Quaternion();
  private readonly whole = new Quaternion();
  private readonly point = new Vector3();
  private holding = false;
  private steering = false;
  private readonly right = new Vector3();
  private readonly across = new Vector3();
  private readonly level = new Vector3();
  private readonly airframe = new Quaternion();
  /** The middle of its reach in the airframe, and the least a beam within reach points along that. */
  private readonly middle: Vector3;
  private readonly least: number;

  /** It reaches `beyond` radians past square to `middle`, which is straight down for a lens under the nose. */
  constructor(middle: readonly [number, number, number] = below, beyond = scopeRim) {
    this.middle = new Vector3(...middle);
    this.least = -Math.sin(beyond);
  }

  /** Starts along `direction`, a world direction. */
  begin(direction: Vector3) {
    this.direction.copy(direction).normalize();
    this.up.copy(vertical);
    this.holding = this.steering = this.limited = this.centred = false;
  }

  /** Sends the beam ahead of the aircraft, where it stays until a hand takes a grip. It swings there, or is there `atOnce`. */
  recenter(atOnce = false) {
    this.centred = true;
    this.holding = this.steering = false;
    this.swing = atOnce ? 1 : 0;
    this.from.copy(this.local);
  }

  /** The aircraft has left the beam's spot behind, or cannot point at it. */
  get lost() { return !this.centred && (this.limited || this.local.z > passed); }

  /**
   * Points from `lens` at the held spot, then steers by the push on the grips. `view` is the picture's width in radians. Once
   * it is ahead, a recentred beam is the gunner's again while a hand has a grip, which is `held`.
   */
  update(dt: number, lens: Vector3, aircraft: Quaternion, steer: { readonly yaw: number; readonly pitch: number }, view: number, zoom = 1,
    held = false) {
    const { direction, up, right } = this;
    this.airframe.copy(aircraft).invert();
    if (this.centred) this.lookAhead(dt, aircraft, held);
    else if (this.holding) direction.subVectors(this.point, lens).normalize();
    this.limited = this.keepInReach(aircraft);
    this.levelPicture(dt);
    this.steering = !this.centred && (steer.yaw !== 0 || steer.pitch !== 0);
    if (this.steering) {
      right.crossVectors(direction, up).normalize();
      direction.applyAxisAngle(up, -steerRate(steer.yaw, view, zoom) * dt).applyAxisAngle(right, steerRate(steer.pitch, view, zoom) * dt).normalize();
      this.limited = this.keepInReach(aircraft);
      up.addScaledVector(direction, -up.dot(direction)).normalize();
    }
    this.local.copy(direction).applyQuaternion(this.airframe);
    right.crossVectors(direction, up);
    this.level.copy(this.middle).negate().applyQuaternion(aircraft);
    this.rimAngle = Math.atan2(this.level.dot(up), this.level.dot(right));
  }

  /**
   * Takes the spot the beam found, `distance` along it, when the gunner has steered it there or nothing is held yet.
   * Pointed at open sky it holds its bearing instead, and recentred it holds nothing.
   */
  track(lens: Vector3, distance: number, struck: boolean) {
    if (this.centred || this.holding && !this.steering) return;
    this.point.copy(lens).addScaledVector(this.direction, distance);
    this.holding = struck;
  }

  /** Swings a recentred beam ahead, with the picture level. */
  private lookAhead(dt: number, aircraft: Quaternion, held: boolean) {
    const { direction, turn } = this;
    this.swing = Math.min(1, this.swing + dt / swingTime);
    direction.copy(ahead);
    if (this.swing < 1) {
      const share = this.swing ** 2 * (3 - 2 * this.swing);
      direction.copy(this.from).applyQuaternion(turn.identity().slerp(this.whole.setFromUnitVectors(this.from, ahead), share));
    } else if (held) this.centred = false;
    direction.applyQuaternion(aircraft).normalize();
    this.up.copy(vertical);
  }

  /** Stops the beam at the rim, on the same bearing from the middle of its reach. */
  private keepInReach(aircraft: Quaternion) {
    const { direction, middle, least } = this;
    direction.applyQuaternion(this.airframe);
    const along = direction.dot(middle), beyond = along < least;
    if (beyond) {
      direction.addScaledVector(middle, -along);
      // Straight away from the middle has no bearing, so it goes ahead.
      if (direction.lengthSq() < 1e-12) direction.set(0, 0, -1);
      direction.normalize().multiplyScalar(Math.sqrt(1 - least * least)).addScaledVector(middle, least);
    }
    direction.applyQuaternion(aircraft).normalize();
    return beyond;
  }

  /** Carries the picture's up along with the beam and eases it level. Straight down has no level, so it waits there. */
  private levelPicture(dt: number) {
    const { direction, up, level, across } = this;
    up.addScaledVector(direction, -up.dot(direction));
    if (up.lengthSq() < 1e-6) up.set(0, 0, -1).addScaledVector(direction, direction.z);
    up.normalize();
    level.copy(vertical).addScaledVector(direction, -direction.y);
    if (level.lengthSq() < 1e-3) return;
    across.crossVectors(direction, up);
    const turn = Math.atan2(level.dot(across), level.dot(up));
    up.applyAxisAngle(direction, clamp(turn, -levelRate * dt, levelRate * dt)).normalize();
  }
}
