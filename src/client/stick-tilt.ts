import { Quaternion, Vector3 } from '@iwsdk/core';
import { clamp } from '../shared/flight.ts';
import type { AimCommand } from '../shared/protocol.ts';

// How the glide bomb's stick steers ([ADR 85](../../docs/adr/85-gunner-stations.md)). A hand leans a fixed stick by moving,
// by turning its wrist, or mostly by both, so the steering is the sum. It is measured against the picture the gunner looks
// at while they steer: pushed or tipped toward the picture the bomb dives, pulled back it climbs, and to a side it
// turns that way. The turn is from where the hand took the stick, so it works however the hand holds the controller. There is
// no dead zone, so the smallest correction counts ([ADR 100](../../docs/adr/100-watch-the-bomb-hit.md)).

/** The turn of the wrist since it took the stick, in radians, or the movement of the hand, in metres, for full deflection. */
export const stickTilt = 0.5;
export const stickPush = 0.10;
const full = Math.sin(stickTilt);
const vertical = new Vector3(0, 1, 0);
const tilt = new Quaternion();
const tipped = new Vector3();
const pointed = new Vector3();
const shifted = new Vector3();

/**
 * Writes into `out` the steering for a hand that took the stick at `neutral`, is now at `rotation` and has `moved` since, in
 * the seat's frame. `heading` is how far the picture is turned to the left of the seat's front, in radians.
 */
export function stickSteering(neutral: Quaternion, rotation: Quaternion, moved: Vector3, heading: number, sensitivity: number,
  out: AimCommand) {
  tilt.copy(neutral).invert().premultiply(rotation);
  tipped.copy(vertical).applyQuaternion(tilt).applyAxisAngle(vertical, -heading);
  pointed.set(0, 0, -1).applyAxisAngle(vertical, heading).applyQuaternion(tilt).applyAxisAngle(vertical, -heading);
  shifted.copy(moved).applyAxisAngle(vertical, -heading);
  out.pitch = clamp((tipped.z / full + shifted.z / stickPush) * sensitivity);
  out.yaw = clamp(((tipped.x + pointed.x) / full + shifted.x / stickPush) * sensitivity);
  return out;
}
