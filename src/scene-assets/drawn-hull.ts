import { BoxGeometry, CapsuleGeometry, Mesh, type BufferGeometry, type Vector3 } from '@iwsdk/core';
import { canopyGlass, skin, type Skin } from '../look/airframe-material.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import { pipe, type Skins } from './airframe.ts';
import { bulkhead, deck, hullSkin, turnedOver, type Hull } from './cabin.ts';

// Hulls drawn by their outline. The glass is cut from the same surface as the skin, so a canopy always meets its nose.

/** Points of a line along the aircraft: [z, value]. */
type Line = readonly (readonly [number, number])[];

/** A smooth curve through points that never overshoots them. */
function curve(points: Line) {
  const n = points.length, rise: number[] = [], slope: number[] = [];
  for (let i = 0; i < n - 1; i++) rise.push((points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0]));
  for (let i = 0; i < n; i++) {
    const a = rise[Math.max(0, i - 1)], b = rise[Math.min(n - 2, i)];
    slope.push(a * b <= 0 ? 0 : 2 * a * b / (a + b));
  }
  return (z: number) => {
    let i = 0;
    while (i < n - 2 && z > points[i + 1][0]) i++;
    const h = points[i + 1][0] - points[i][0], t = Math.max(0, Math.min(1, (z - points[i][0]) / h)), t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * points[i][1] + (t3 - 2 * t2 + t) * h * slope[i] + (3 * t2 - 2 * t3) * points[i + 1][1] + (t3 - t2) * h * slope[i + 1];
  };
}

export interface Outline {
  /** Half width, roof height and belly height along Z. */
  width: Line; top: Line; bottom: Line;
  /** Each end: its z, the length over which it rounds off, and the height of its tip. */
  nose: Vec3; tail: Vec3;
}

export interface DrawnHull extends Hull { top(z: number): number; rise(z: number): number }

export function drawnHull({ width, top, bottom, nose, tail }: Outline): DrawnHull {
  const w = curve(width), t = curve(top), b = curve(bottom);
  const end = (z: number): [number, number] => {
    const front = (z - nose[0]) / nose[1], back = (tail[0] - z) / tail[1], near = Math.min(front, back);
    return [near >= 1 ? 1 : Math.sqrt(Math.max(0, 1 - (1 - Math.max(0, near)) ** 2)), front < back ? nose[2] : tail[2]];
  };
  const limit = (line: (z: number) => number, z: number) => { const [k, y] = end(z); return y + (line(z) - y) * k; };
  return {
    front: nose[0], back: tail[0], center: [0, 0],
    at: (u) => nose[0] + (tail[0] - nose[0]) * (0.6 * u + 0.4 * (1 - Math.cos(Math.PI * u)) / 2),
    top: (z) => limit(t, z),
    rise: (z) => (limit(t, z) + limit(b, z)) / 2,
    radii(z, out) {
      out[0] = w(z) * end(z)[0];
      out[1] = (limit(t, z) - limit(b, z)) / 2;
      return out;
    },
  };
}

const sizes = [0, 0];
const clamp = (x: number) => Math.max(-1, Math.min(1, x));
/** A place on the hull, for an angle from the top towards starboard. */
export function onHull(hull: Hull, angle: number, z: number, grow = 0): Vec3 {
  hull.radii(z, sizes);
  return [Math.sin(angle) * (sizes[0] + grow), hull.center[1] + (hull.rise?.(z) ?? 0) + Math.cos(angle) * (sizes[1] + grow), z];
}
/** The angle at which the hull passes a height, or a distance from the middle. */
export function angleAtHeight(hull: Hull, y: number, z: number) {
  hull.radii(z, sizes);
  return Math.acos(clamp((y - hull.center[1] - (hull.rise?.(z) ?? 0)) / Math.max(1e-4, sizes[1])));
}
function angleAtSide(hull: Hull, x: number, z: number) {
  hull.radii(z, sizes);
  return Math.asin(clamp(x / Math.max(1e-4, sizes[0])));
}

export interface Glasshouse {
  /** The sill's height along Z. The glass is everything above it, so it starts where the roof line first rises past it. */
  sill: Line;
  back: number;
  /** Frames: hoops across, and lines that run aft at a distance from the middle up to a hoop. */
  hoops: readonly number[];
  posts?: readonly (readonly [side: number, back: number])[];
}

export function glasshouse(hull: DrawnHull, { sill, back, hoops, posts = [] }: Glasshouse) {
  const height = curve(sill);
  let low = hull.front + 0.02, high = back;
  // The first z, going aft, where the roof stands above the sill.
  for (let z = low; z < back; z += 0.02) if (hull.top(z) > height(z)) { high = z; low = z - 0.02; break; }
  for (let i = 0; i < 20; i++) { const middle = (low + high) / 2; if (hull.top(middle) > height(middle)) high = middle; else low = middle; }
  const front = high;
  const glass = (p: Vector3) => p.z > front && p.z < back && p.y > height(p.z);
  const limit = (z: number) => angleAtHeight(hull, height(z), z);
  /** The frames as pipes, standing out from the glass or set just inside it. */
  const frames = (radius: number, grow: number, edge = radius * 1.5): BufferGeometry[] => {
    const result: BufferGeometry[] = [], steps = 28;
    const half = Array.from({ length: steps + 1 }, (_, i) => { const t = i / steps, z = front + (back - front) * t * t; return [z, limit(z)] as const; });
    result.push(pipe([...half.slice(1).reverse().map(([z, a]) => onHull(hull, -a, z, grow)), ...half.map(([z, a]) => onHull(hull, a, z, grow))], edge, 90, 6));
    for (const z of [...hoops, back]) {
      result.push(pipe(Array.from({ length: 21 }, (_, i) => onHull(hull, limit(z) * (i / 10 - 1), z, grow)), z === back ? edge : radius, 40, 6));
    }
    for (const [x, end] of posts) for (const side of [-1, 1]) {
      const line: Vec3[] = [];
      for (let i = 0; i <= 40; i++) {
        const z = front + (end - front) * i / 40, angle = angleAtSide(hull, x, z), at = onHull(hull, side * angle, z, grow);
        if (at[1] >= height(z) - 0.02 && Math.abs(Math.abs(at[0]) - x) < 0.05) line.push(at);
      }
      if (line.length > 3) result.push(pipe(line, radius, 30, 6));
    }
    return result;
  };
  return { glass, frames };
}

/** The painted skin, the glass and the inside of the cabin that shows through it, as seen from outside. */
export function glazedBody(body: Skins, fittings: Skins, hull: DrawnHull, glass: (p: Vector3) => boolean, frames: readonly BufferGeometry[],
  room: { front: number; back: number; floor: number; lining?: typeof skin.shell | typeof skin.dark }, rows = 84, columns = 56) {
  const cut = hullSkin(hull, glass, rows, columns, 0.045);
  body.add(cut.skin, skin.hull);
  fittings.add(cut.rim, skin.frame).add(turnedOver(cut.rim), skin.frame);
  for (const frame of frames) fittings.add(frame, skin.frame);
  const { front, back, floor, lining = skin.dark } = room;
  const inside = hullSkin(hull, (p) => glass(p) || p.z < front || p.z > back || p.y < floor - 0.1, 48, 40).skin;
  fittings.add(turnedOver(inside), lining, [0, 0, 0], [0.985, 0.985, 1]);
  sheet(fittings, deck(hull, floor, front, back), skin.dark);
  sheet(fittings, bulkhead(hull, back), lining);
  return pane(hull, (p) => !glass(p), rows, columns);
}

/** A flat sheet seen from either side. */
export function sheet(skins: Skins, flat: BufferGeometry, kind: Skin) {
  const open = flat.index ? flat.toNonIndexed() : flat;
  skins.add(open, kind).add(turnedOver(open), kind);
}

/** Glass on a hull's own surface. */
export function pane(hull: Hull, cut: (p: Vector3) => boolean, rows = 72, columns = 56, name = 'Canopy') {
  const mesh = new Mesh(hullSkin(hull, cut, rows, columns).skin, canopyGlass);
  mesh.name = name;
  mesh.renderOrder = 6;
  return mesh;
}

/** A seat and a dial panel, seen through the glass from outside. The eye is where the crew member's is. */
export function outsideSeat(skins: Skins, [x, y, z]: Vec3, panel = 0.62) {
  skins.add(new BoxGeometry(0.50, 0.12, 0.48), skin.leather, [x, y - 0.78, z + 0.08]);
  skins.add(new CapsuleGeometry(0.22, 0.42, 4, 12), skin.leather, [x, y - 0.38, z + 0.36], [1.05, 1, 0.34]);
  if (panel) skins.add(new BoxGeometry(panel, 0.26, 0.10), skin.dark, [x, y - 0.40, z - 0.72], [1, 1, 1], [-0.25, 0, 0]);
}
