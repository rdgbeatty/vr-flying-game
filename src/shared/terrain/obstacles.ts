import type { Vec3 } from '../flight-math.ts';

/** World metres. Bottom and top are absolute elevations, so a deck can have free space underneath. */
export type Obstacle = { id: string; x: number; z: number; bottom: number; top: number } & (
  { kind: 'box'; width: number; length: number } | { kind: 'cylinder'; radius: number }
);

const bucketSize = 128;
// Signed cell coordinates within a 4,000 km wide theater have distinct keys.
const key = (x: number, z: number) => x + z * 65536;

function entry(o: Obstacle, a: Vec3, dx: number, dy: number, dz: number) {
  let near = 0, far = 1;
  for (let axis = 0; axis < 3; axis++) {
    let low: number, high: number, delta: number;
    if (axis === 1) {
      low = o.bottom; high = o.top; delta = dy;
    } else {
      if (o.kind === 'cylinder') continue;
      const center = axis === 0 ? o.x : o.z;
      const half = (axis === 0 ? o.width : o.length) / 2;
      low = center - half; high = center + half; delta = axis === 0 ? dx : dz;
    }
    if (delta === 0) {
      if (a[axis] < low || a[axis] > high) return Infinity;
    } else {
      const t0 = (low - a[axis]) / delta, t1 = (high - a[axis]) / delta;
      near = Math.max(near, Math.min(t0, t1));
      far = Math.min(far, Math.max(t0, t1));
    }
  }
  if (o.kind === 'cylinder') {
    const x = a[0] - o.x, z = a[2] - o.z;
    const c = x*x + z*z - o.radius*o.radius;
    const speed2 = dx*dx + dz*dz;
    if (speed2 === 0) {
      if (c > 0) return Infinity;
    } else {
      const dot = x*dx + z*dz;
      const disc = dot*dot - speed2*c;
      if (disc < 0) return Infinity;
      const root = Math.sqrt(disc);
      near = Math.max(near, (-dot - root) / speed2);
      far = Math.min(far, (-dot + root) / speed2);
    }
  }
  return near <= far ? near : Infinity;
}

export class ObstacleIndex {
  private readonly buckets = new Map<number, Obstacle[]>();

  constructor(obstacles: readonly Obstacle[]) {
    for (const o of obstacles) {
      const w = o.kind === 'box' ? o.width / 2 : o.radius;
      const h = o.kind === 'box' ? o.length / 2 : o.radius;
      for (let z = Math.floor((o.z-h)/bucketSize); z <= Math.floor((o.z+h)/bucketSize); z++) {
        for (let x = Math.floor((o.x-w)/bucketSize); x <= Math.floor((o.x+w)/bucketSize); x++) {
          const id = key(x, z);
          const bucket = this.buckets.get(id);
          if (bucket) bucket.push(o);
          else this.buckets.set(id, [o]);
        }
      }
    }
  }

  at(point: Vec3) {
    const bucket = this.buckets.get(key(Math.floor(point[0]/bucketSize), Math.floor(point[2]/bucketSize)));
    if (bucket) for (const obstacle of bucket) {
      if (entry(obstacle, point, 0, 0, 0) === 0) return obstacle;
    }
  }

  firstHit(a: Vec3, b: Vec3) {
    const dx = b[0]-a[0], dy = b[1]-a[1], dz = b[2]-a[2];
    let hit = Infinity;
    // Clip the bucket range to each crossed row, keeping diagonal queries linear in length.
    for (let z = Math.floor(Math.min(a[2], b[2])/bucketSize); z <= Math.floor(Math.max(a[2], b[2])/bucketSize); z++) {
      const t0 = dz ? Math.max(0, Math.min(1, (z*bucketSize-a[2])/dz)) : 0;
      const t1 = dz ? Math.max(0, Math.min(1, ((z+1)*bucketSize-a[2])/dz)) : 1;
      const x0 = a[0]+dx*t0, x1 = a[0]+dx*t1;
      for (let x = Math.floor(Math.min(x0, x1)/bucketSize); x <= Math.floor(Math.max(x0, x1)/bucketSize); x++) {
        const bucket = this.buckets.get(key(x, z));
        if (bucket) for (const obstacle of bucket) hit = Math.min(hit, entry(obstacle, a, dx, dy, dz));
      }
    }
    return hit;
  }
}
