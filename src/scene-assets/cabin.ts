import {
  BackSide, BoxGeometry, BufferGeometry, CatmullRomCurve3, ExtrudeGeometry, DoubleSide, Euler,
  Float32BufferAttribute, Group, Matrix4, Mesh, Quaternion, Shape, ShapeGeometry, TubeGeometry, Vector3,
  type Material, type Object3D,
} from '@iwsdk/core';
import type { Vec3 } from '../shared/flight-math.ts';
import { rolePaint } from '../look/paint-material.ts';

// Cabins seen from the seat. The exterior's enclosing shell parts (the fuselage and canopies, grouped under
// `Cabin shell`) are hidden for the local crew and replaced by a `Cabin` group: the same hull surfaces with the
// glazing and windows cut out, drawn from both sides, plus seats, floors and frames. All coordinates here are
// aircraft-local, with the nose along -Z, so the cabin stays with the airframe when a gunner's seat turns.

/** A smooth hull about an axis parallel to Z: an elliptical section whose half-width and half-height vary along it. */
export interface Hull {
  readonly front: number;
  readonly back: number;
  readonly center: readonly [number, number];
  /** How far the section's middle stands above `center` at `z`. Level when left out. */
  rise?(z: number): number;
  /** The section's half-width and half-height at `z`, written to `out`. */
  radii(z: number, out: number[]): number[];
  /** The z for a parameter from 0 (front) to 1 (back). */
  at(u: number): number;
}

/** The hull of a `SphereGeometry(1)` mesh scaled by `scale` at `position`. */
export function ellipsoidHull(scale: Vec3, position: Vec3 = [0, 0, 0]): Hull {
  const [a, b, c] = scale;
  return {
    front: position[2] - c, back: position[2] + c, center: [position[0], position[1]],
    at: (u) => position[2] - c * Math.cos(Math.PI * u),
    radii(z, out) {
      const t = (z - position[2]) / c;
      const k = Math.sqrt(Math.max(0, 1 - t * t));
      out[0] = a * k;
      out[1] = b * k;
      return out;
    },
  };
}

/** A lathe of `[radius, z]` points about the Z axis, with its height scaled by `heightScale`. */
export function profileHull(points: readonly (readonly [number, number])[], heightScale: number): Hull {
  const front = points[0][1];
  const back = points[points.length - 1][1];
  return {
    front, back, center: [0, 0],
    at: (u) => front + (back - front) * u,
    radii(z, out) {
      let r = 0;
      for (let i = 1; i < points.length; i++) {
        const [r0, z0] = points[i - 1];
        const [r1, z1] = points[i];
        if (z > z1 || z1 === z0) continue;
        r = z <= z0 ? Math.max(r0, r1) : r0 + (r1 - r0) * (z - z0) / (z1 - z0);
        break;
      }
      out[0] = r;
      out[1] = r * heightScale;
      return out;
    },
  };
}

const sizes = [0, 0];
/** The height of a hull section's middle. */
const middle = (hull: Hull, z: number) => hull.center[1] + (hull.rise?.(z) ?? 0);
/** Whether a point lies inside the hull. */
export function insideHull(hull: Hull, p: Vector3, grow = 0) {
  if (p.z < hull.front - grow || p.z > hull.back + grow) return false;
  hull.radii(p.z, sizes);
  const x = (p.x - hull.center[0]) / (sizes[0] + grow);
  const y = (p.y - middle(hull, p.z)) / (sizes[1] + grow);
  return x * x + y * y < 1;
}

function surfacePoint(hull: Hull, u: number, v: number, out: Vector3) {
  const z = hull.at(u);
  hull.radii(z, sizes);
  const phi = v * Math.PI * 2;
  return out.set(hull.center[0] + sizes[0] * Math.cos(phi), middle(hull, z) + sizes[1] * Math.sin(phi), z);
}

const ahead = [0, 0];
function surfaceNormal(hull: Hull, u: number, v: number, out: Vector3) {
  const z = hull.at(u);
  const [rx, ry] = hull.radii(z, sizes);
  if (rx < 1e-4 || ry < 1e-4) return out.set(0, 0, u < 0.5 ? -1 : 1);
  const step = 1e-3;
  hull.radii(z + step, ahead);
  const phi = v * Math.PI * 2;
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  const lift = (middle(hull, z + step) - middle(hull, z)) / step;
  const dz = -(c * c * (ahead[0] - rx) / step / rx + s * s * (ahead[1] - ry) / step / ry + s * lift / ry);
  return out.set(c / rx, s / ry, dz).normalize();
}

/** Seat directions, for openings defined by what a seat sees. */
export interface Eye { position: Vec3; heading: number }

/**
 * Whether `p` lies within a box of view angles from a seat eye, in degrees: azimuth positive to the seat's
 * right and elevation positive up.
 */
export function inView(eye: Eye, p: Vector3, azimuth: [number, number], elevation: [number, number]) {
  const dx = p.x - eye.position[0];
  const dy = p.y - eye.position[1];
  const dz = p.z - eye.position[2];
  const cos = Math.cos(eye.heading);
  const sin = Math.sin(eye.heading);
  const right = dx * cos - dz * sin;
  const forward = -(dx * sin + dz * cos);
  const az = Math.atan2(right, forward) * 180 / Math.PI;
  const el = Math.atan2(dy, Math.hypot(right, forward)) * 180 / Math.PI;
  return az >= azimuth[0] && az <= azimuth[1] && el >= elevation[0] && el <= elevation[1];
}

/**
 * The hull's surface without the parts `cut` removes, as a skin and a rim. Cuts follow the true boundary:
 * each grid triangle that crosses it is clipped at points found by bisection. The rim is a strip turned in
 * from every cut edge, which reads as a window frame or cockpit coaming.
 */
export function hullSkin(hull: Hull, cut: (p: Vector3) => boolean, rows: number, columns: number, rimWidth = 0.035) {
  const skin: number[] = [];
  const skinNormals: number[] = [];
  const rim: number[] = [];
  const rimNormals: number[] = [];
  const point = new Vector3();
  const keepAt = (u: number, v: number) => !cut(surfacePoint(hull, u, v, point));
  const kept: boolean[] = [];
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= columns; j++) kept.push(keepAt(i / rows, j / columns));

  const crossing = (a: number[], b: number[]) => {
    // `a` is kept and `b` is cut.
    let low = 0;
    let high = 1;
    for (let k = 0; k < 14; k++) {
      const mid = (low + high) / 2;
      if (keepAt(a[0] + (b[0] - a[0]) * mid, a[1] + (b[1] - a[1]) * mid)) low = mid;
      else high = mid;
    }
    return [a[0] + (b[0] - a[0]) * low, a[1] + (b[1] - a[1]) * low];
  };
  const p0 = new Vector3();
  const p1 = new Vector3();
  const p2 = new Vector3();
  const n0 = new Vector3();
  const n1 = new Vector3();
  const n2 = new Vector3();
  const face = new Vector3();
  const edge = new Vector3();
  const emit = (a: number[], b: number[], c: number[]) => {
    surfacePoint(hull, a[0], a[1], p0);
    surfacePoint(hull, b[0], b[1], p1);
    surfacePoint(hull, c[0], c[1], p2);
    face.subVectors(p1, p0).cross(edge.subVectors(p2, p0));
    if (face.lengthSq() < 1e-12) return;
    surfaceNormal(hull, a[0], a[1], n0);
    surfaceNormal(hull, b[0], b[1], n1);
    surfaceNormal(hull, c[0], c[1], n2);
    const flip = face.dot(edge.copy(n0).add(n1).add(n2)) < 0;
    const order = flip ? [p0, p2, p1] : [p0, p1, p2];
    const normals = flip ? [n0, n2, n1] : [n0, n1, n2];
    for (let k = 0; k < 3; k++) {
      skin.push(order[k].x, order[k].y, order[k].z);
      skinNormals.push(normals[k].x, normals[k].y, normals[k].z);
    }
  };
  const lip = (a: number[], b: number[]) => {
    surfacePoint(hull, a[0], a[1], p0);
    surfacePoint(hull, b[0], b[1], p1);
    surfaceNormal(hull, a[0], a[1], n0);
    surfaceNormal(hull, b[0], b[1], n1);
    const corners = [p0.clone(), p1.clone(), p1.clone().addScaledVector(n1, -rimWidth), p0.clone().addScaledVector(n0, -rimWidth)];
    edge.subVectors(p1, p0).cross(n0).normalize();
    // Wound to face the way it is lit.
    face.subVectors(corners[1], corners[0]).cross(point.subVectors(corners[2], corners[0]));
    for (const index of face.dot(edge) < 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) {
      rim.push(corners[index].x, corners[index].y, corners[index].z);
      rimNormals.push(edge.x, edge.y, edge.z);
    }
  };
  const triangle = (corners: number[][], flags: boolean[]) => {
    if (flags[0] && flags[1] && flags[2]) return emit(corners[0], corners[1], corners[2]);
    if (!flags[0] && !flags[1] && !flags[2]) return;
    const polygon: number[][] = [];
    const cuts: number[][] = [];
    for (let k = 0; k < 3; k++) {
      const a = corners[k];
      const b = corners[(k + 1) % 3];
      if (flags[k]) polygon.push(a);
      if (flags[k] !== flags[(k + 1) % 3]) {
        const x = flags[k] ? crossing(a, b) : crossing(b, a);
        polygon.push(x);
        cuts.push(x);
      }
    }
    for (let k = 1; k + 1 < polygon.length; k++) emit(polygon[0], polygon[k], polygon[k + 1]);
    if (cuts.length === 2) lip(cuts[0], cuts[1]);
  };
  const index = (i: number, j: number) => i * (columns + 1) + j;
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < columns; j++) {
      const a = [i / rows, j / columns];
      const b = [(i + 1) / rows, j / columns];
      const c = [(i + 1) / rows, (j + 1) / columns];
      const d = [i / rows, (j + 1) / columns];
      const fa = kept[index(i, j)];
      const fb = kept[index(i + 1, j)];
      const fc = kept[index(i + 1, j + 1)];
      const fd = kept[index(i, j + 1)];
      triangle([a, b, c], [fa, fb, fc]);
      triangle([a, c, d], [fa, fc, fd]);
    }
  }
  return { skin: geometry(skin, skinNormals), rim: geometry(rim, rimNormals) };
}

function geometry(positions: number[], normals: number[]) {
  const result = new BufferGeometry();
  result.setAttribute('position', new Float32BufferAttribute(positions, 3));
  result.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  return result;
}

/** Joins non-indexed geometries into one. An attribute some of them lack reads as zero there. */
export function joinGeometry(parts: readonly BufferGeometry[]) {
  const sizes = new Map<string, number>();
  let corners = 0;
  for (const part of parts) {
    corners += part.getAttribute('position').count;
    for (const [name, attribute] of Object.entries(part.attributes)) sizes.set(name, attribute.itemSize);
  }
  const result = new BufferGeometry();
  for (const [name, size] of sizes) {
    const joined = new Float32Array(corners * size);
    let at = 0;
    for (const part of parts) {
      const values = part.attributes[name] as Float32BufferAttribute | undefined;
      if (values) joined.set(values.array, at);
      at += part.getAttribute('position').count * size;
    }
    result.setAttribute(name, new Float32BufferAttribute(joined, size));
  }
  return result;
}

/** Interior materials shared by every cabin. */
export const cabinMaterials = {
  lining: rolePaint('lining', 0x7d8b86, BackSide),
  structure: rolePaint('wall', 0x5d6b69, DoubleSide),
  frame: rolePaint('frame', 0x2d3739, DoubleSide),
  floor: rolePaint('floor', 0x252d2e, DoubleSide),
  upholstery: rolePaint('seat', 0x4d6664),
  stitching: rolePaint('stitch', 0x718783),
  metal: rolePaint('metal', 0x919690),
  rubber: rolePaint('pad', 0x192329),
  brass: rolePaint('brass', 0xc9a264),
};
const materialNames = new Map<Material, string>([
  [cabinMaterials.structure, 'Cabin structure'], [cabinMaterials.frame, 'Cabin frames'],
  [cabinMaterials.floor, 'Cabin floor'], [cabinMaterials.upholstery, 'Seat upholstery'],
  [cabinMaterials.stitching, 'Seat stitching'], [cabinMaterials.metal, 'Cabin fittings'], [cabinMaterials.rubber, 'Cabin padding'], [cabinMaterials.brass, 'Cabin brass'],
]);

const placement = new Matrix4();
const turn = new Quaternion();
const angles = new Euler();
const unit = new Vector3(1, 1, 1);
const offset = new Vector3();

/** Places seat-local points: `heading` turns the seat about +Y, as `Station.heading` does. */
export function seatPoint(eye: Eye, local: Vec3): Vec3 {
  const cos = Math.cos(eye.heading);
  const sin = Math.sin(eye.heading);
  const [x, y, z] = local;
  return [eye.position[0] + x * cos + z * sin, eye.position[1] + y, eye.position[2] - x * sin + z * cos];
}

/**
 * Collects static cabin parts and merges them into one mesh per material, which keeps the draw calls for a
 * whole cabin to a handful.
 */
export class Kit {
  private readonly parts = new Map<Material, BufferGeometry[]>();

  /** Adds a geometry placed at `position` with Euler `rotation`, both aircraft-local. */
  add(part: BufferGeometry, material: Material, position: Vec3 = [0, 0, 0], rotation: Vec3 = [0, 0, 0]) {
    turn.setFromEuler(angles.set(...rotation));
    placement.compose(offset.set(...position), turn, unit);
    const placed = (part.index ? part.toNonIndexed() : part.clone()).applyMatrix4(placement);
    if (!placed.getAttribute('normal')) placed.computeVertexNormals();
    const list = this.parts.get(material) ?? [];
    list.push(placed);
    // Flat sheets show from both sides.
    if (part.type === 'ShapeGeometry') list.push(turnedOver(placed));
    this.parts.set(material, list);
    return this;
  }

  /** Adds a geometry built in a seat's frame, with the seat's eye at the origin. */
  seat(eye: Eye, part: BufferGeometry, material: Material, local: Vec3 = [0, 0, 0], rotation: Vec3 = [0, 0, 0]) {
    turn.setFromEuler(angles.set(...rotation));
    const placed = (part.index ? part.toNonIndexed() : part.clone());
    placement.compose(offset.set(...local), turn, unit);
    placed.applyMatrix4(placement);
    placed.rotateY(eye.heading);
    placed.translate(...eye.position);
    if (!placed.getAttribute('normal')) placed.computeVertexNormals();
    const list = this.parts.get(material) ?? [];
    list.push(placed);
    this.parts.set(material, list);
    return this;
  }

  /** Adds the parts to `parent`, one mesh a material. `cut` drops the triangles whose middle it holds for. */
  build(parent: Group, cut?: (p: Vector3) => boolean) {
    for (const [material, list] of this.parts) {
      let whole = joinGeometry(list);
      if (cut) whole = withoutTriangles(whole, cut);
      const mesh = new Mesh(whole, material);
      mesh.name = materialNames.get(material) ?? 'Cabin part';
      parent.add(mesh);
    }
    return parent;
  }
}

/** A non-indexed geometry facing the other way. */
export function turnedOver(from: BufferGeometry) {
  const result = from.clone();
  for (const attribute of Object.values(result.attributes) as Float32BufferAttribute[]) {
    const { array, itemSize } = attribute, size = itemSize;
    for (let i = 0; i < attribute.count; i += 3) for (let k = 0; k < size; k++) {
      const b = (i + 1) * size + k, c = (i + 2) * size + k, held = array[b];
      array[b] = array[c];
      array[c] = held;
    }
  }
  const normal = result.getAttribute('normal');
  for (let i = 0; i < normal.count * 3; i++) normal.array[i] *= -1;
  return result;
}

/** A copy of a non-indexed geometry without the triangles whose middle `cut` holds for. */
export function withoutTriangles(from: BufferGeometry, cut: (p: Vector3) => boolean) {
  const place = from.getAttribute('position'), kept: number[] = [], middle = new Vector3(), corner = new Vector3();
  for (let i = 0; i < place.count; i += 3) {
    middle.set(0, 0, 0);
    for (let k = 0; k < 3; k++) middle.add(corner.fromBufferAttribute(place, i + k));
    if (!cut(middle.divideScalar(3))) kept.push(i, i + 1, i + 2);
  }
  const result = new BufferGeometry();
  for (const [name, { array, itemSize }] of Object.entries(from.attributes)) {
    const values = new Float32Array(kept.length * itemSize);
    kept.forEach((index, at) => { for (let k = 0; k < itemSize; k++) values[at * itemSize + k] = array[index * itemSize + k]; });
    result.setAttribute(name, new Float32BufferAttribute(values, itemSize));
  }
  return result;
}

/** A tube through aircraft-local points, or round them when `closed`. */
export function tube(points: Vec3[], radius: number, segments = 16, radial = 6, closed = false) {
  return new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p)), closed), segments, radius, radial, closed);
}

/**
 * Points around a hull section at `z`, inset from the skin, between two angles in degrees measured from
 * +X towards +Y. Points for which `skip` is true are left out.
 */
export function sectionPoints(hull: Hull, z: number, from: number, to: number, inset: number, count = 24) {
  const points: Vec3[] = [];
  hull.radii(z, sizes);
  const [rx, ry] = [sizes[0] - inset, sizes[1] - inset];
  for (let i = 0; i <= count; i++) {
    const phi = (from + (to - from) * i / count) * Math.PI / 180;
    points.push([hull.center[0] + rx * Math.cos(phi), middle(hull, z) + ry * Math.sin(phi), z]);
  }
  return points;
}

/** A flat bulkhead filling the hull section at `z`, below `top`. */
export function bulkhead(hull: Hull, z: number, top = Infinity, inset = 0.02) {
  hull.radii(z, sizes);
  const rx = sizes[0] - inset;
  const ry = sizes[1] - inset;
  const shape = new Shape();
  const count = 40;
  let started = false;
  for (let i = 0; i <= count; i++) {
    const phi = Math.PI * 2 * i / count;
    const x = rx * Math.cos(phi);
    const y = Math.min(ry * Math.sin(phi), top - middle(hull, z));
    if (!started) shape.moveTo(x, y);
    else shape.lineTo(x, y);
    started = true;
  }
  const result = new ShapeGeometry(shape, 1);
  result.translate(hull.center[0], middle(hull, z), z);
  return result;
}

/** Hides the exterior's enclosing parts by moving them under a `Cabin shell` group. */
export function cabinShell(model: Group, ...parts: Mesh[]) {
  const shell = new Group();
  shell.name = 'Cabin shell';
  for (const part of parts) shell.add(part);
  model.add(shell);
  return shell;
}

/**
 * The `Cabin` group: the cut skin seen from inside and out, its rims, and the kit. Hidden until a crew boards. `bare`
 * marks places where a cut edge gets no rim.
 */
export function cabin(model: Group, hull: Hull, cut: (p: Vector3) => boolean, paint: Material, kit: Kit,
  rows = 72, columns = 56, bare?: (p: Vector3) => boolean) {
  const group = new Group();
  group.name = 'Cabin';
  group.visible = false;
  const { skin, rim } = hullSkin(hull, cut, rows, columns);
  const outside = new Mesh(skin, paint);
  outside.name = 'Hull skin';
  const inside = new Mesh(skin, cabinMaterials.lining);
  inside.name = 'Hull lining';
  const strip = bare ? withoutTriangles(rim, bare) : rim;
  const edges = new Mesh(joinGeometry([strip, turnedOver(strip)]), cabinMaterials.frame);
  edges.name = 'Opening rims';
  group.add(outside, inside, edges);
  kit.build(group);
  model.add(group);
  return group;
}

/** Whether `p` lies inside an ellipsoid of half-sizes `scale` centred at `position`. */
export function insideEllipsoid(p: Vector3, position: Vec3, scale: Vec3) {
  const x = (p.x - position[0]) / scale[0];
  const y = (p.y - position[1]) / scale[1];
  const z = (p.z - position[2]) / scale[2];
  return x * x + y * y + z * z < 1;
}

/**
 * A canopy frame: the canopy's section at `z`, inset slightly, where it stands clear of the fuselage `hull`.
 * Returns the longest such arc as a tube, or nothing when the canopy does not rise above the hull there.
 */
export function canopyFrame(canopy: Hull, hull: Hull, z: number, radius: number, inset = 0.03) {
  const points = sectionPoints(canopy, z, -90, 270, inset, 72);
  const probe = new Vector3();
  let best: Vec3[] = [];
  let run: Vec3[] = [];
  for (const point of [...points, ...points]) {
    if (insideHull(hull, probe.set(...point), -inset)) {
      if (run.length > best.length) best = run;
      run = [];
    } else run.push(point);
    if (run.length > points.length) break;
  }
  if (run.length > best.length) best = run.slice(0, points.length);
  return best.length > 3 ? tube(best, radius, best.length * 2) : undefined;
}

/** A rounded slab `depth` thick, for cushions and consoles, lying in its XY plane. */
export function slab(width: number, height: number, depth: number, corner = 0.08, bevel = 0.03) {
  const x = width / 2 - bevel;
  const y = height / 2 - bevel;
  const r = Math.min(corner, x, y);
  const shape = new Shape();
  shape.moveTo(-x + r, -y);
  shape.lineTo(x - r, -y);
  shape.quadraticCurveTo(x, -y, x, -y + r);
  shape.lineTo(x, y - r);
  shape.quadraticCurveTo(x, y, x - r, y);
  shape.lineTo(-x + r, y);
  shape.quadraticCurveTo(-x, y, -x, y - r);
  shape.lineTo(-x, -y + r);
  shape.quadraticCurveTo(-x, -y, -x + r, -y);
  return new ExtrudeGeometry(shape, {
    depth: Math.max(0.001, depth - bevel * 2), bevelEnabled: true, bevelSegments: 2, bevelSize: bevel,
    bevelThickness: bevel, curveSegments: 6,
  }).translate(0, 0, -depth / 2 + bevel);
}

/**
 * A crew seat facing the station heading: cushion, back and headrest, on a post down to `floor` (an
 * aircraft-local height). The headrest stays behind the head, clear of the view.
 */
export function crewSeat(kit: Kit, eye: Eye, floor: number) {
  const { upholstery, metal, stitching } = cabinMaterials;
  kit.seat(eye, slab(0.50, 0.50, 0.10), upholstery, [0, -0.68, 0.08], [-Math.PI / 2, 0, 0]);
  kit.seat(eye, slab(0.48, 0.70, 0.10), upholstery, [0, -0.26, 0.38], [-0.12, 0, 0]);
  kit.seat(eye, slab(0.30, 0.17, 0.09, 0.06), upholstery, [0, 0.19, 0.33], [-0.12, 0, 0]);
  kit.seat(eye, tube([[-0.17, -0.55, 0.32], [-0.17, 0.05, 0.25], [0.17, 0.05, 0.25], [0.17, -0.55, 0.32]], 0.008, 12),
    stitching);
  const drop = eye.position[1] - 0.73 - floor;
  if (drop > 0.04) kit.seat(eye, new BoxGeometry(0.10, drop, 0.30), metal, [0, -0.73 - drop / 2, 0.10]);
}

/** A flat deck across the hull at height `y` from `front` to `back`, inset from the skin. */
export function deck(hull: Hull, y: number, front: number, back: number, inset = 0.03, steps = 16) {
  const edge: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const z = front + (back - front) * i / steps;
    hull.radii(z, sizes);
    const t = (y - middle(hull, z)) / sizes[1];
    edge.push([Math.max(0.02, sizes[0] * Math.sqrt(Math.max(0, 1 - t * t)) - inset), z]);
  }
  const shape = new Shape();
  edge.forEach(([w, z], i) => (i ? shape.lineTo(hull.center[0] + w, z) : shape.moveTo(hull.center[0] + w, z)));
  for (let i = edge.length - 1; i >= 0; i--) shape.lineTo(hull.center[0] - edge[i][0], edge[i][1]);
  return new ShapeGeometry(shape).rotateX(Math.PI / 2).translate(0, y, 0);
}

/**
 * Fuselage frames: rings just inside the skin at each z, broken wherever `cut` opens the skin and left out
 * below `floor`.
 */
export function ribs(kit: Kit, hull: Hull, cut: (p: Vector3) => boolean, zs: number[], radius: number, floor: number,
  inset = 0.04) {
  const skin = new Vector3();
  for (const z of zs) {
    hull.radii(z, sizes);
    const [rx, ry] = sizes;
    let run: Vec3[] = [];
    const flush = () => {
      if (run.length > 2) kit.add(tube(run, radius, run.length * 2, 5), cabinMaterials.frame);
      run = [];
    };
    const count = 96;
    // Start under the floor so a closed ring is never split at the seam.
    for (let i = 0; i <= count; i++) {
      const phi = -Math.PI / 2 + Math.PI * 2 * i / count;
      const c = Math.cos(phi);
      const s = Math.sin(phi);
      skin.set(hull.center[0] + rx * c, middle(hull, z) + ry * s, z);
      const point: Vec3 = [hull.center[0] + (rx - inset) * c, middle(hull, z) + (ry - inset) * s, z];
      if (cut(skin) || point[1] < floor) flush();
      else run.push(point);
    }
    flush();
  }
}

/**
 * Merges an instantiated model's static meshes into one mesh per material, leaving out the subtrees `keep`
 * names (parts that move or are shown and hidden). Call once after instantiating, before the model is placed.
 */
export function mergeByMaterial(root: Object3D, keep: (node: Object3D) => boolean = () => false) {
  root.updateMatrixWorld(true);
  const toRoot = new Matrix4().copy(root.matrixWorld).invert();
  const relative = new Matrix4();
  const groups = new Map<Material, BufferGeometry[]>();
  const merged: Mesh[] = [];
  const visit = (node: Object3D) => {
    if (keep(node)) return;
    for (const child of [...node.children]) visit(child);
    if (!(node instanceof Mesh) || Array.isArray(node.material)) return;
    relative.multiplyMatrices(toRoot, node.matrixWorld);
    const part = (node.geometry.index ? node.geometry.toNonIndexed() : node.geometry.clone()).applyMatrix4(relative);
    if (!part.getAttribute('normal')) part.computeVertexNormals();
    const list = groups.get(node.material) ?? [];
    list.push(part);
    groups.set(node.material, list);
    merged.push(node);
  };
  for (const child of [...root.children]) visit(child);
  for (const mesh of merged) mesh.removeFromParent();
  for (const [material, list] of groups) {
    const mesh = new Mesh(joinGeometry(list), material);
    mesh.name = `Merged ${root.name || 'parts'}`;
    root.add(mesh);
  }
  return root;
}
