import { type Object3D, Quaternion, Vector3 } from '@iwsdk/core';
import type { Station } from '../shared/aircraft.ts';
import { quantizeLaser, type LaserRay } from '../shared/laser.ts';

const vertical = new Vector3(0, 1, 0);

/** Where the gunner's laser or Seeker points, for the aim message: relative to the station's eye, with the seat facing -Z. */
export class SeatRay {
  readonly ray: LaserRay = [0, 0, 0, 0, 0, -1000];
  private readonly origin = new Vector3();
  private readonly inverse = new Quaternion();
  private readonly local = new Vector3();
  private readonly way = new Vector3();

  /** Takes a ray in the world. It is measured against the airframe, as the crew's poses are, so riding the turret does not skew it. */
  write(aircraft: Object3D, station: Station, from: Vector3, direction: Vector3) {
    const { origin, inverse, local, way } = this;
    origin.set(...station.eye).applyQuaternion(aircraft.quaternion).add(aircraft.position);
    inverse.setFromAxisAngle(vertical, station.heading).premultiply(aircraft.quaternion).invert();
    local.copy(from).sub(origin).applyQuaternion(inverse);
    way.copy(direction).applyQuaternion(inverse);
    quantizeLaser(local.x, local.y, local.z, way.x, way.y, way.z, this.ray);
  }
}
