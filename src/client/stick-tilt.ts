import { Quaternion, Vector3 } from '@iwsdk/core';
import { clamp, deadZone } from '../shared/flight.ts';
import type { AimCommand } from '../shared/protocol.ts';

// How the held glide stick steers its bomb ([ADR 63](../../docs/adr/63-gunner-tools.md)). Steering is the stick's turn
// since the bomb launched, in the stick's own frame, so it works however the hand held it: tipping the stick down
// dives and up climbs, and leaning it or pointing it to a side turns that way.

/** The turn from launch, in radians, that gives full deflection. */
export const stickTilt = 0.5;
const stickDeadZone = 0.1;
const full = Math.sin(stickTilt);
const forward = new Vector3(0, 0, -1);
const upward = new Vector3(0, 1, 0);
const tilt = new Quaternion();
const tipped = new Vector3();
const leaned = new Vector3();

/** Writes into `out` the glide command for a stick at `rotation` that pointed along `neutral` at launch. */
export function stickSteering(neutral: Quaternion, rotation: Quaternion, sensitivity: number, out: AimCommand) {
  tilt.copy(neutral).invert().multiply(rotation);
  tipped.copy(forward).applyQuaternion(tilt);
  leaned.copy(upward).applyQuaternion(tilt);
  out.pitch = clamp(deadZone(tipped.y / full, stickDeadZone) * sensitivity);
  out.yaw = clamp(deadZone((tipped.x + leaned.x) / full, stickDeadZone) * sensitivity);
  return out;
}
