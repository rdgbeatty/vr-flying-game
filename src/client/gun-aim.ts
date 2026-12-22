import type { Vec3 } from '../shared/flight-math.ts';
import { targetBlastDistance, targetHitDistance, type TargetHitVolume } from '../shared/target-hit-volume.ts';
import type { Terrain } from '../shared/terrain/index.ts';
import { rocketFlight, shotFlight } from '../shared/weapons.ts';

export interface GunTarget {
  readonly volume: TargetHitVolume;
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly velocity: Vec3;
  live: boolean;
}

export type GunImpact = 'target' | 'terrain' | 'range';

/** Cast the next round using the same flight direction, range and terrain cutoff as the server. */
export class GunAim {
  private readonly direction: Vec3 = [0, 0, 0];
  private readonly center: Vec3 = [0, 0, 0];
  private readonly relative: Vec3 = [0, 0, 0];

  cast(from: Vec3, aim: Vec3, velocity: Vec3, range: number, terrain: Terrain, targets: readonly GunTarget[],
    point: Vec3): GunImpact {
    return this.trace(from, shotFlight(aim[0], aim[1], aim[2], velocity, this.direction), range, terrain, targets, point);
  }

  /**
   * Cast a pair of rockets fired from midway between the pods along the unit `heading`. They fly straight at one
   * speed, so the aircraft's motion does not carry them. `target` includes a miss whose blast still reaches one.
   */
  rocket(from: Vec3, heading: Readonly<Vec3>, terrain: Terrain, targets: readonly GunTarget[], point: Vec3): GunImpact {
    const { direction, center } = this;
    const { speed, reach, radius } = rocketFlight;
    direction[0] = heading[0]; direction[1] = heading[1]; direction[2] = heading[2];
    const impact = this.trace(from, speed, reach, terrain, targets, point);
    if (impact !== 'terrain') return impact;
    const seconds = Math.hypot(point[0] - from[0], point[1] - from[1], point[2] - from[2]) / speed;
    for (let i = 0; i < targets.length; i++) {
      const { live, position, velocity, volume } = targets[i];
      if (!live) continue;
      center[0] = position.x + velocity[0] * seconds;
      center[1] = position.y + velocity[1] * seconds;
      center[2] = position.z + velocity[2] * seconds;
      if (targetBlastDistance(volume, center, point) <= radius) return 'target';
    }
    return impact;
  }

  /** Follows a shot at `speed` along `direction` to the first thing it strikes, leading moving targets. */
  private trace(from: Vec3, speed: number, range: number, terrain: Terrain, targets: readonly GunTarget[], point: Vec3): GunImpact {
    const { direction, center, relative } = this;
    point[0] = from[0] + direction[0] * range;
    point[1] = from[1] + direction[1] * range;
    point[2] = from[2] + direction[2] * range;
    const blocked = terrain.segmentBlocked(from, point, point);
    const limit = blocked ? Math.hypot(point[0] - from[0], point[1] - from[1], point[2] - from[2]) : range;
    let nearest = Infinity;
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      if (!target.live) continue;
      const { position, velocity } = target;
      center[0] = position.x; center[1] = position.y; center[2] = position.z;
      // Subtract where the target moves during the round's travel to cast against a stationary box.
      for (let axis = 0; axis < 3; axis++) relative[axis] = direction[axis] - velocity[axis] / speed;
      const distance = targetHitDistance(target.volume, center, from, relative, 0, Math.min(limit, nearest));
      if (distance < nearest && (!blocked || distance < limit)) nearest = distance;
    }
    if (nearest === Infinity) return blocked ? 'terrain' : 'range';
    for (let axis = 0; axis < 3; axis++) point[axis] = from[axis] + direction[axis] * nearest;
    return 'target';
  }
}
