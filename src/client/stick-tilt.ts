import { Quaternion, Vector3 } from '@iwsdk/core';
import { clamp, deadZone } from '../shared/flight.ts';
import type { AimCommand } from '../shared/protocol.ts';

// How the glide bomb's stick steers ([ADR 85](../../docs/adr/85-gunner-stations.md)). A hand leans a fixed stick by moving,
// by turning its wrist, or mostly by both, so the steering is the sum. It is measured against the picture the gunner looks
// at while they steer: pushed or tipped toward the console's screen the bomb dives, pulled back it climbs, and to a side it
// turns that way. The turn is from where the hand took the stick, so it works however the hand holds the controller.

/** The turn of the wrist since it took the stick, in radians, or the movement of the hand, in metres, for full deflection. */
export const stickTilt = 0.5;
export const stickPush = 0.10;
const stickDeadZone = 0.1;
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
  out.pitch = clamp(deadZone(tipped.z / full + shifted.z / stickPush, stickDeadZone) * sensitivity);
  out.yaw = clamp(deadZone((tipped.x + pointed.x) / full + shifted.x / stickPush, stickDeadZone) * sensitivity);
  return out;
}

/** How far a hand has turned clockwise about the way it points since it was at `neutral`, in radians. */
export function wristTwist(neutral: Quaternion, rotation: Quaternion) {
  tilt.copy(neutral).invert().multiply(rotation);
  const twist = -2 * Math.atan2(tilt.z, tilt.w);
  return twist > Math.PI ? twist - 2 * Math.PI : twist < -Math.PI ? twist + 2 * Math.PI : twist;
}
