import type { Orientation, Vec3 } from '../shared/flight-math.ts';

/** Where an aircraft was, for firing a gun from it. */
export interface ShotPose {
  position: Vec3;
  velocity: Vec3;
  orientation: Orientation;
  /** The server tick of a pose from the history, possibly fractional. Absent for the current pose. */
  tick?: number;
}

/** How far back a client may ask a gun to fire from: about 300 ms, covering the playback buffer and a slow link. */
export const maxRewindTicks = 9;
const capacity = maxRewindTicks + 2;

/**
 * An aircraft's recent poses, one per tick, so a gun fires from the pose the player saw when they aimed.
 * Clients draw aircraft a short buffer behind the server and the input takes time to arrive, so firing from
 * the current pose sends rounds where the nose will be, well off the sight in a turn. Allocates nothing per tick.
 */
export class PoseHistory {
  private readonly ticks = new Float64Array(capacity).fill(-1);
  private readonly poses: ShotPose[] = Array.from({ length: capacity }, () => ({
    position: [0, 0, 0] as Vec3, velocity: [0, 0, 0] as Vec3, orientation: [0, 0, 0, 1] as Orientation,
  }));
  private readonly rewound: ShotPose = { position: [0, 0, 0], velocity: [0, 0, 0], orientation: [0, 0, 0, 1], tick: 0 };

  record(tick: number, { position, velocity, orientation }: ShotPose) {
    const slot = tick % capacity;
    this.ticks[slot] = tick;
    const pose = this.poses[slot];
    for (let axis = 0; axis < 3; axis++) {
      pose.position[axis] = position[axis];
      pose.velocity[axis] = velocity[axis];
    }
    for (let axis = 0; axis < 4; axis++) pose.orientation[axis] = orientation[axis];
  }

  /** Forget the path, after a reset or respawn moves the aircraft. */
  clear() { this.ticks.fill(-1); }

  /**
   * The pose `lag` ticks (possibly fractional, at most `maxRewindTicks`) before `tick`, between recorded ticks.
   * Ticks it does not hold, such as those before a reset, give the current pose.
   */
  at(tick: number, lag: number, current: ShotPose): ShotPose {
    const view = tick - Math.min(Math.max(lag, 0), maxRewindTicks);
    const before = Math.floor(view);
    const a = this.pose(before);
    if (!a) return current;
    const b = view > before ? this.pose(before + 1) ?? current : a;
    const t = view - before;
    const { position, velocity, orientation } = this.rewound;
    this.rewound.tick = view;
    for (let axis = 0; axis < 3; axis++) {
      position[axis] = a.position[axis] + (b.position[axis] - a.position[axis]) * t;
      velocity[axis] = a.velocity[axis] + (b.velocity[axis] - a.velocity[axis]) * t;
    }
    // Normalized lerp along the shorter arc: poses a tick apart turn by a few degrees at most.
    const sign = a.orientation[0] * b.orientation[0] + a.orientation[1] * b.orientation[1] +
      a.orientation[2] * b.orientation[2] + a.orientation[3] * b.orientation[3] < 0 ? -1 : 1;
    let length = 0;
    for (let axis = 0; axis < 4; axis++) {
      orientation[axis] = a.orientation[axis] + (b.orientation[axis] * sign - a.orientation[axis]) * t;
      length += orientation[axis] * orientation[axis];
    }
    length = Math.sqrt(length);
    for (let axis = 0; axis < 4; axis++) orientation[axis] /= length;
    return this.rewound;
  }

  private pose(tick: number) {
    const slot = ((tick % capacity) + capacity) % capacity;
    return this.ticks[slot] === tick ? this.poses[slot] : undefined;
  }
}
