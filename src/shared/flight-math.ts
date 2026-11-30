export type Vec3 = [number, number, number];
/** Body-to-world rotation, in Three.js [x, y, z, w] order. +Y up, -Z forward. */
export type Orientation = [number, number, number, number];

export const clamp = (value: number, min = -1, max = 1) => Math.min(max, Math.max(min, value));
export const radians = (degrees: number) => degrees * Math.PI / 180;
export const KNOTS_PER_MPS = 3600 / 1852;
export const GRAVITY = 9.80665;

export function orientationFromEuler(pitch: number, heading: number, bank: number, out: Orientation = [0, 0, 0, 1]): Orientation {
  const sx = Math.sin(pitch / 2);
  const cx = Math.cos(pitch / 2);
  const sy = Math.sin(heading / 2);
  const cy = Math.cos(heading / 2);
  const sz = Math.sin(bank / 2);
  const cz = Math.cos(bank / 2);
  out[0] = sx * cy * cz + cx * sy * sz;
  out[1] = cx * sy * cz - sx * cy * sz;
  out[2] = cx * cy * sz - sx * sy * cz;
  out[3] = cx * cy * cz + sx * sy * sz;
  return out;
}

export function rotateVector(q: Orientation, x: number, y: number, z: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const [qx, qy, qz, w] = q;
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  out[0] = x + w * tx + qy * tz - qz * ty;
  out[1] = y + w * ty + qz * tx - qx * tz;
  out[2] = z + w * tz + qx * ty - qy * tx;
  return out;
}

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];

/** Integrate a body-axis angular velocity in radians per second. */
export function integrateOrientation(q: Orientation, angularVelocity: Vec3, dt: number) {
  const [p, y, r] = angularVelocity;
  const speed = Math.hypot(p, y, r);
  if (speed < 1e-10) return;
  const halfAngle = speed * dt / 2;
  const s = Math.sin(halfAngle) / speed;
  const dx = p * s, dy = y * s, dz = r * s, dw = Math.cos(halfAngle);
  const [qx, qy, qz, qw] = q;
  q[0] = qw * dx + qx * dw + qy * dz - qz * dy;
  q[1] = qw * dy - qx * dz + qy * dw + qz * dx;
  q[2] = qw * dz + qx * dy - qy * dx + qz * dw;
  q[3] = qw * dw - qx * dx - qy * dy - qz * dz;
  const inverseLength = 1 / Math.hypot(...q);
  for (let axis = 0; axis < 4; axis++) q[axis] *= inverseLength;
}

export function bankAngle([x, y, z, w]: Orientation): number {
  return Math.atan2(2 * (x * y + w * z), 1 - 2 * (x * x + z * z));
}
