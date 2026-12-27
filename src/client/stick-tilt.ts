import { Quaternion, Vector3 } from '@iwsdk/core';
import { clamp, deadZone } from '../shared/flight.ts';
import type { AimCommand } from '../shared/protocol.ts';

// How the stick on the glide bomb console steers its bomb ([ADR 85](../../docs/adr/85-gunner-stations.md)). A hand leans a
// fixed stick by moving, by turning its wrist, or mostly by both, so the steering is the sum. Pushed forward or tipped down
// it dives, pulled back or tipped up it climbs, and to a side it turns that way. The turn is in the hand's own frame, so
// it works however the hand held the controller when the bomb left.

/** The turn of the wrist from launch, in radians, or the movement of the hand, in metres, that gives full deflection. */
export const stickTilt = 0.5;
export const stickPush = 0.10;
const stickDeadZone = 0.1;
const full = Math.sin(stickTilt);
const forward = new Vector3(0, 0, -1);
const upward = new Vector3(0, 1, 0);
const tilt = new Quaternion();
const tipped = new Vector3();
const leaned = new Vector3();

/**
 * Writes into `out` the glide command for a hand at `rotation` that pointed along `neutral` when it took the stick or the
 * bomb left, and has `moved` since in the seat's frame.
 */
export function stickSteering(neutral: Quaternion, rotation: Quaternion, moved: Vector3, sensitivity: number, out: AimCommand) {
  tilt.copy(neutral).invert().multiply(rotation);
  tipped.copy(forward).applyQuaternion(tilt);
  leaned.copy(upward).applyQuaternion(tilt);
  out.pitch = clamp(deadZone(tipped.y / full + moved.z / stickPush, stickDeadZone) * sensitivity);
  out.yaw = clamp(deadZone((tipped.x + leaned.x) / full + moved.x / stickPush, stickDeadZone) * sensitivity);
  return out;
}
