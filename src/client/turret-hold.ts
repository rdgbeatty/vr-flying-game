import { aimPitch, aimYaw, pitchCommand, yawCommand, type AimMount } from '../shared/aircraft.ts';
import { rotateVector, type Orientation, type Vec3 } from '../shared/flight-math.ts';
import type { AimCommand } from '../shared/protocol.ts';
import { aimForFlight, shotFlight } from '../shared/weapons.ts';

/** The aircraft as drawn this frame. */
export interface TurretPose {
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly quaternion: { readonly x: number; readonly y: number; readonly z: number; readonly w: number };
}

/** A smaller change in the aim command than this is rounding, not the gunner moving the turret. */
const still = 1e-5;

/**
 * The turret stabiliser ([ADR 64](../../docs/adr/64-progression-and-economy.md)). It holds the guns on a point in the
 * world while the aircraft turns and moves: `steady` corrects the aim before the gunner's input each frame, and
 * `track` takes a new point whenever the gunner has moved the turret since. It runs in the client, where the gunner's
 * aim lives, so the sight, the view and the aim message all carry the held aim. At a travel stop the turret waits
 * there and picks the point up again when it comes back within reach.
 */
export class TurretHold {
  private readonly point: Vec3 = [0, 0, 0];
  private held = false;
  private readonly last: AimCommand = { yaw: 0, pitch: 0 };
  private readonly result: AimCommand = { yaw: 0, pitch: 0 };
  private readonly pivot: Vec3 = [0, 0, 0];
  private readonly direction: Vec3 = [0, 0, 0];
  private readonly orientation: Orientation = [0, 0, 0, 1];

  release() { this.held = false; }

  /** The aim that keeps rounds on the held point from this pose, or the aim given while nothing is held. */
  steady(pose: TurretPose, velocity: Readonly<Vec3>, mount: AimMount, aim: Readonly<AimCommand>): Readonly<AimCommand> {
    const { point, pivot, direction, orientation, result, last } = this;
    result.yaw = aim.yaw;
    result.pitch = aim.pitch;
    if (this.held) {
      this.place(pose, mount);
      const x = point[0] - pivot[0], y = point[1] - pivot[1], z = point[2] - pivot[2];
      const distance = Math.hypot(x, y, z);
      if (distance > 1) {
        aimForFlight(x / distance, y / distance, z / distance, velocity, direction);
        orientation[0] *= -1; orientation[1] *= -1; orientation[2] *= -1;
        rotateVector(orientation, direction[0], direction[1], direction[2], direction);
        const bearing = Math.atan2(-direction[0], -direction[2]);
        result.yaw = yawCommand(mount, wrap((mount.heading ?? 0) - bearing));
        result.pitch = pitchCommand(mount, Math.atan2(direction[1], Math.hypot(direction[0], direction[2])));
      }
    }
    last.yaw = result.yaw;
    last.pitch = result.pitch;
    return result;
  }

  /**
   * Holds the point `distance` metres along the guns' line if the gunner moved the turret since `steady`, or nothing
   * is held yet. The line runs from the turret's pivot, not a barrel, so holding a point gives back exactly this aim.
   */
  track(pose: TurretPose, velocity: Readonly<Vec3>, mount: AimMount, aim: Readonly<AimCommand>, distance: number) {
    const { point, pivot, direction, orientation, last } = this;
    if (this.held && Math.abs(aim.yaw - last.yaw) < still && Math.abs(aim.pitch - last.pitch) < still) return;
    this.place(pose, mount);
    const bearing = (mount.heading ?? 0) - aimYaw(mount, aim.yaw);
    const pitch = aimPitch(mount, aim.pitch);
    const level = Math.cos(pitch);
    rotateVector(orientation, -Math.sin(bearing) * level, Math.sin(pitch), -Math.cos(bearing) * level, direction);
    shotFlight(direction[0], direction[1], direction[2], velocity, direction);
    for (let axis = 0; axis < 3; axis++) point[axis] = pivot[axis] + direction[axis] * distance;
    this.held = true;
  }

  private place({ position, quaternion }: TurretPose, mount: AimMount) {
    const { pivot, orientation } = this;
    orientation[0] = quaternion.x; orientation[1] = quaternion.y; orientation[2] = quaternion.z; orientation[3] = quaternion.w;
    rotateVector(orientation, mount.position[0], mount.position[1], mount.position[2], pivot);
    pivot[0] += position.x; pivot[1] += position.y; pivot[2] += position.z;
  }
}

const wrap = (angle: number) => angle - Math.PI * 2 * Math.round(angle / (Math.PI * 2));
