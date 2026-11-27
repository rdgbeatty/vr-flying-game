import { clamp, rotateVector, type Vec3 } from '../src/shared/flight-math.ts';
import type { AircraftSnapshot } from '../src/shared/protocol.ts';

export function trainerAim(craft: AircraftSnapshot, target: Vec3) {
  const [x, y, z] = craft.position;
  const direction = rotateVector(craft.orientation, 0, 0, -1);
  const desired = Math.atan2(target[1] + 2.4 - y, Math.hypot(x - target[0], z - target[2]));
  const error = desired - Math.asin(direction[1]);
  return {
    command: { pitch: clamp(error * 3, -0.6, 0.6), yaw: 0, roll: 0, throttle: 0.52 },
    weapons: { gun: Math.abs(error) < 0.04, assist: false },
  };
}
