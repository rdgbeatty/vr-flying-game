import type { Object3D, Quaternion } from '@iwsdk/core';
import type { AimMount } from '../shared/aircraft.ts';

/** Expresses the aircraft's gun pivot and aim in the seated cockpit's frame. */
export function poseTurretGimbal(gimbal: Object3D, cockpit: Object3D, aircraft: Object3D, mount: AimMount,
  yaw: number, pitch: number, seatInverse: Quaternion) {
  seatInverse.copy(cockpit.quaternion).invert();
  gimbal.position.set(...mount.position).applyQuaternion(aircraft.quaternion).add(aircraft.position)
    .sub(cockpit.position).applyQuaternion(seatInverse);
  gimbal.rotation.set(pitch, (mount.heading ?? 0) - yaw, 0, 'YXZ');
  gimbal.quaternion.premultiply(seatInverse.multiply(aircraft.quaternion));
}
