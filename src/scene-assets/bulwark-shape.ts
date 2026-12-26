import { BufferGeometry, Float32BufferAttribute } from '@iwsdk/core';
import { aircraftDefinitions } from '../shared/aircraft.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import { section } from './airframe.ts';
import type { Hull } from './cabin.ts';

// The Bulwark's hull is drawn round the gunner's ball: a collar behind it, and a lip that runs forward under it to carry
// the turret's ring and the pilot's gun. The hull, the turret and both seats are built from these numbers.

/** The ball: a true sphere on the fuselage centreline, about the gun's pivot. */
export const noseBall = { center: aircraftDefinitions.bulwark.aimMount.position as Vec3, radius: 0.82 };
const [, , ballZ] = noseBall.center;
const collar = -2.80;

const table = [
  [ballZ, 0.885, 0.865, 0.06], [-2.9, 0.895, 0.865, 0.06], [-2.4, 0.912, 0.845, 0.05], [-1.8, 0.932, 0.808, 0.03],
  [-0.85, 0.94, 0.765, 0.01], [0.45, 0.84, 0.685, 0], [2.15, 0.57, 0.46, 0], [3.5, 0.30, 0.245, 0], [4.02, 0.10, 0.085, 0], [4.12, 0, 0, 0],
] as const;

/** Half width, half height and centre height at `z`. Ahead of the ball's middle the lip closes in round it. */
export function hullAt(z: number): Vec3 {
  if (z >= ballZ) return section(table, z, true);
  const close = Math.sqrt(Math.max(0, 1 - ((z - ballZ) / 0.88) ** 2));
  return [0.885 * close, 0.865 * close, 0.06];
}

/** Where the hull starts, for an angle measured from the top. */
export function hullEdge(angle: number) {
  const cos = Math.cos(angle), brow = Math.min(1, Math.max(0, (cos - 0.62) / 0.33));
  const back = collar - 0.26 * brow * brow * (3 - 2 * brow);
  if (cos > -0.80) return back;
  const reach = Math.min(1, 0.66 / 0.865 / Math.max(-cos, 1e-3)), lip = ballZ - 0.88 * Math.sqrt(Math.max(0, 1 - reach * reach));
  const share = Math.min(1, (-cos - 0.80) / 0.11);
  return back + (lip - back) * share * share * (3 - 2 * share);
}

export const bulwarkHull: Hull = {
  front: -4.12, back: 4.11, center: [0, 0],
  rise: (z) => hullAt(z)[2],
  // Closer together at the nose, where the edge curves most.
  at: (u) => -4.12 + 8.23 * (u * 0.55 + u * u * 0.45),
  radii(z, out) {
    const [width, height] = hullAt(z);
    out[0] = width;
    out[1] = height;
    return out;
  },
};

/** The angle round the hull, from the top, of a point on it. */
export const hullAngle = (x: number, y: number, z: number) => Math.atan2(x, y - hullAt(z)[2]);

function sheet(rows: number, columns: number, at: (i: number, angle: number) => Vec3, inward = false) {
  const positions: number[] = [], index: number[] = [];
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= columns; j++) positions.push(...at(i / rows, j / columns * Math.PI * 2));
  for (let i = 0; i < rows; i++) for (let j = 0; j < columns; j++) {
    const a = i * (columns + 1) + j, c = a + columns + 1;
    index.push(...(inward ? [a, a + 1, c, a + 1, c + 1, c] : [a, c, a + 1, a + 1, c, c + 1]));
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const normal = geometry.getAttribute('normal');
  for (let i = 0; i <= rows; i++) {
    const a = i * (columns + 1), b = a + columns;
    for (let k = 0; k < 3; k++) {
      const joined = (normal.getComponent(a, k) + normal.getComponent(b, k)) / 2;
      normal.setComponent(a, k, joined);
      normal.setComponent(b, k, joined);
    }
  }
  return geometry;
}

/** The outer skin from its front edge to the tail. */
export const bulwarkSkin = () => sheet(48, 72, (u, angle) => {
  const front = hullEdge(angle), z = front + (4.11 - front) * (u * 0.55 + u * u * 0.45), [width, height, rise] = hullAt(z);
  return [Math.sin(angle) * width, rise + Math.cos(angle) * height, z];
});

/** A concave socket from the hull's edge in to the ball, so the hull closes round it. */
export const ballSocket = () => sheet(6, 120, (u, angle) => {
  const z = hullEdge(angle), [width, height, rise] = hullAt(z), x = Math.sin(angle) * width, y = Math.cos(angle) * height;
  const length = Math.hypot(x, y), reach = noseBall.radius + 0.062, inner = Math.sqrt(Math.max(0.01, reach * reach - (z + 0.10 - ballZ) ** 2));
  const at = length + (Math.min(length - 0.01, inner) - length) * u;
  return [x / length * at, rise + y / length * at, z + 0.10 * Math.sin(u * Math.PI / 2)];
}, true);

/** The line of the hull's front edge, just inside the skin. */
export const edgeLine = (points = 97) => Array.from({ length: points }, (_, i): Vec3 => {
  const angle = i / (points - 1) * Math.PI * 2, z = hullEdge(angle), [width, height, rise] = hullAt(z);
  return [Math.sin(angle) * (width - 0.006), rise + Math.cos(angle) * (height - 0.006), z];
});
