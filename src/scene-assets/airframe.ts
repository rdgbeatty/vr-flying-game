import {
  BufferGeometry, CapsuleGeometry, CatmullRomCurve3, CylinderGeometry, Float32BufferAttribute, Group, LatheGeometry, Matrix4, Mesh,
  Object3D, RingGeometry, SphereGeometry, TubeGeometry, Vector2, Vector3, type Material,
} from '@iwsdk/core';
import { canopyGlass, propellerBlur, skin, type Skin } from '../look/airframe-material.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import { joinGeometry } from './cabin.ts';

// Building blocks for airframes: skins, lofted wings and round cowlings, in aircraft metres with the nose along -Z. Every
// corner says what it belongs to (`skin`), and wings also say where on the wing it is (`foil`: how far back along the
// chord from 0 to 1, how far out, and the chord's length). The paint shader needs nothing else.

const holder = new Object3D();

/** Collects parts of one airframe that are drawn together. */
export class Skins {
  private readonly parts: BufferGeometry[] = [];

  add(geometry: BufferGeometry, kind: Skin, at: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1], turn: Vec3 = [0, 0, 0]) {
    holder.position.set(...at);
    holder.scale.set(...scale);
    holder.rotation.set(...turn);
    holder.updateMatrix();
    return this.place(geometry, kind, holder.matrix);
  }

  place(geometry: BufferGeometry, kind: Skin, matrix: Matrix4) {
    const part = (geometry.index ? geometry.toNonIndexed() : geometry.clone()).applyMatrix4(matrix);
    const corners = part.getAttribute('position').count;
    for (const name of Object.keys(part.attributes)) if (!['position', 'normal', 'foil'].includes(name)) part.deleteAttribute(name);
    part.setAttribute('skin', new Float32BufferAttribute(new Float32Array(corners).fill(kind), 1));
    if (!part.hasAttribute('foil')) part.setAttribute('foil', new Float32BufferAttribute(new Float32Array(corners * 3), 3));
    this.parts.push(part);
    return this;
  }

  /** Moves everything collected so far. */
  turn(matrix: Matrix4) {
    for (const part of this.parts) part.applyMatrix4(matrix);
    return this;
  }

  geometry() { return joinGeometry(this.parts); }

  mesh(name: string, material: Material) {
    const mesh = new Mesh(this.geometry(), material);
    mesh.name = name;
    return mesh;
  }
}

export const pipe = (points: readonly Vec3[], radius: number, segments = 24, sides = 8) =>
  new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p))), segments, radius, sides);

/** A smooth lathe about Z from [radius, z] points. */
export function lathe(points: readonly (readonly [number, number])[], sides: number, steps = 40) {
  const curve = new CatmullRomCurve3(points.map(([r, z]) => new Vector3(r, z, 0)), false, 'centripetal');
  return new LatheGeometry(curve.getPoints(steps).map((p) => new Vector2(Math.max(0, p.x), p.y)), sides).rotateX(Math.PI / 2);
}

/** One section of a wing: distance out, leading edge, chord, and thickness as a share of the chord. */
export interface Rib { out: number; edge: number; chord: number; thick: number }

/** A wing through airfoil sections. `place` puts (out, up, aft) where it belongs. */
export function loft(ribs: readonly Rib[], place: (out: number, up: number, z: number) => Vec3, steps = 12) {
  const across = 2 * steps + 1, positions: number[] = [], foil: number[] = [], index: number[] = [];
  for (const { out, edge, chord, thick } of ribs) for (let i = 0; i < across; i++) {
    const top = i <= steps, u = top ? 1 - i / steps : (i - steps) / steps, x = u * u * (3 - 2 * u) * 0.35 + u * u * 0.65;
    const y = 5 * thick * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
    positions.push(...place(out, (top ? y * 1.12 : -y * 0.88) * chord, edge + x * chord));
    foil.push(x, out / ribs[ribs.length - 1].out, chord);
  }
  for (let i = 0; i < ribs.length - 1; i++) for (let j = 0; j < across - 1; j++) {
    const a = i * across + j;
    index.push(a, a + across, a + 1, a + 1, a + across, a + across + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('foil', new Float32BufferAttribute(foil, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** The same surface facing the other way, for the mirrored wing. */
export function mirrored(geometry: BufferGeometry) {
  const index = Array.from(geometry.index!.array);
  for (let k = 0; k < index.length; k += 3) [index[k], index[k + 1]] = [index[k + 1], index[k]];
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** Both wings from one set of ribs, at a height and rising by `rise` for each metre out. */
export function wingPair(skins: Skins, ribs: readonly Rib[], y: number, rise: number, kind: Skin = skin.wing) {
  skins.add(loft(ribs, (out, up, z) => [out, y + up + out * rise, z]), kind);
  skins.add(mirrored(loft(ribs, (out, up, z) => [-out, y + up + out * rise, z])), kind);
}

/** An upright fin at `x`, from `y` up. */
export function uprightFin(skins: Skins, ribs: readonly Rib[], y: number, x = 0) {
  skins.add(mirrored(loft(ribs, (out, up, z) => [x + up, y + out, z])), skin.fin);
}

/** Ribs whose chord rounds off towards the tip. */
export function roundedRibs(shares: readonly number[], span: number, power: number, at: (share: number) => { edge: number; chord: number; thick: number },
  middle = 0.5): Rib[] {
  return shares.map((share) => {
    const { edge, chord, thick } = at(share), left = Math.sqrt(Math.max(0.03, 1 - (share / 1.01) ** power));
    return { out: share * span, edge: edge + chord * (1 - left) * middle, chord: chord * left, thick };
  });
}

/** A closed skin through rings of points. Each row maps an angle, measured from the top, to a place. */
export function rings(rows: readonly ((angle: number) => Vec3)[], columns = 64) {
  const positions: number[] = [], index: number[] = [];
  for (const row of rows) for (let j = 0; j <= columns; j++) positions.push(...row(j / columns * Math.PI * 2));
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < columns; j++) {
    const a = i * (columns + 1) + j, c = a + columns + 1;
    index.push(a, c, a + 1, a + 1, c, c + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // Join the normals where the first and last columns meet.
  const normal = geometry.getAttribute('normal');
  for (let i = 0; i < rows.length; i++) {
    const a = i * (columns + 1), b = a + columns;
    const n = new Vector3().fromBufferAttribute(normal, a).add(new Vector3().fromBufferAttribute(normal, b)).normalize();
    normal.setXYZ(a, n.x, n.y, n.z);
    normal.setXYZ(b, n.x, n.y, n.z);
  }
  return geometry;
}

/** A hull given by rows of [z, half width, half height, centre height], joined by smooth curves. */
export function section(table: readonly (readonly [number, number, number, number])[], z: number, flat = false): Vec3 {
  let i = 0;
  while (i < table.length - 2 && z > table[i + 1][0]) i++;
  const a = table[i], b = table[i + 1], h = b[0] - a[0], t = Math.max(0, Math.min(1, (z - a[0]) / h)), t2 = t * t, t3 = t2 * t;
  const slope = (k: number, c: number) => {
    const before = table[Math.max(0, k - 1)], after = table[Math.min(table.length - 1, k + 1)];
    return flat && k === 0 ? 0 : (after[c] - before[c]) / (after[0] - before[0]);
  };
  const at = (c: number) => (2 * t3 - 3 * t2 + 1) * a[c] + (t3 - 2 * t2 + t) * h * slope(i, c) +
    (3 * t2 - 2 * t3) * b[c] + (t3 - t2) * h * slope(i + 1, c);
  return [Math.max(0, at(1)), Math.max(0, at(2)), at(3)];
}

const ball = new SphereGeometry(1, 18, 12);

/** A pilot, seen from outside. Origin at the eye. */
export function pilotFigure(skins: Skins, [x, y, z]: Vec3, look = 0) {
  const at = (dx: number, dy: number, dz: number): Vec3 => [x + dx, y + dy, z + dz];
  skins.add(ball, skin.helmet, at(0, 0.035, 0.075), [0.135, 0.145, 0.155], [0, look, 0]);
  skins.add(new SphereGeometry(1, 14, 8, Math.PI * 1.12, Math.PI * 0.76, Math.PI * 0.32, Math.PI * 0.36), skin.visor,
    at(0, 0.025, 0.07), [0.142, 0.150, 0.162], [0, look, 0]);
  skins.add(new CylinderGeometry(0.06, 0.07, 0.16, 10), skin.suit, at(0, -0.12, 0.11));
  skins.add(new CapsuleGeometry(0.17, 0.26, 4, 12), skin.suit, at(0, -0.36, 0.17), [1.2, 1, 0.75]);
  for (const side of [-1, 1]) {
    skins.add(pipe([at(side * 0.2, -0.19, 0.18), at(side * 0.27, -0.42, 0.02), at(side * 0.2, -0.47, -0.25)], 0.05, 8, 6), skin.suit);
    skins.add(pipe([at(side * 0.08, -0.2, 0.04), at(side * 0.09, -0.35, 0.03), at(side * 0.1, -0.5, 0.06)], 0.018, 6, 5), skin.leather);
  }
}

/** A canopy's glass, open underneath. */
export function canopyPane([x, y, z]: Vec3, scale: Vec3) {
  const mesh = new Mesh(new SphereGeometry(1, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.56), canopyGlass);
  mesh.name = 'Canopy';
  mesh.position.set(x, y, z);
  mesh.scale.set(...scale);
  mesh.renderOrder = 6;
  return mesh;
}

/** The frame round a canopy: hoops at shares of its length, a sill, and the dark cockpit under the glass. */
export function canopyBars(skins: Skins, [x, y, z]: Vec3, [width, height, length]: Vec3, hoops: readonly number[]) {
  for (const share of hoops) {
    const k = Math.sqrt(1 - share * share) * 1.01;
    skins.add(pipe(Array.from({ length: 19 }, (_, i): Vec3 => {
      const angle = -0.1 + i / 18 * (Math.PI + 0.2);
      return [x + Math.cos(angle) * width * k, y + Math.sin(angle) * height * k, z + share * length];
    }), 0.018, 30, 5), skin.frame);
  }
  for (const side of [-1, 1]) skins.add(pipe(Array.from({ length: 19 }, (_, i): Vec3 => {
    const angle = i / 18 * Math.PI;
    return [x + side * Math.sin(angle) * width * 1.015, y - 0.03, z - Math.cos(angle) * length];
  }), 0.026, 30, 5), skin.frame);
  skins.add(ball, skin.dark, [x, y - 0.12, z], [width * 0.92, 0.12, length * 0.92]);
}

/** Nine cylinders behind a cowling's open front. */
export function radialEngine(skins: Skins, [x, y, z]: Vec3, radius: number) {
  skins.add(new CylinderGeometry(radius * 0.92, radius * 0.92, 0.04, 24).rotateX(Math.PI / 2), skin.dark, [x, y, z + 0.14]);
  const cylinder = new CylinderGeometry(radius * 0.13, radius * 0.16, radius * 0.5, 8);
  const cooling = new CylinderGeometry(radius * 0.18, radius * 0.18, 0.012, 8);
  for (let i = 0; i < 9; i++) {
    const angle = i / 9 * Math.PI * 2, sin = Math.sin(angle), cos = Math.cos(angle);
    skins.add(cylinder, skin.steel, [x + sin * radius * 0.56, y + cos * radius * 0.56, z], [1, 1, 1], [0, 0, -angle]);
    for (const share of [0.44, 0.56, 0.68]) skins.add(cooling, skin.dark, [x + sin * radius * share, y + cos * radius * share, z], [1, 1, 1], [0, 0, -angle]);
  }
}

/** A cowling and its tapering fairing, open at the front at `z`. The paint shader reads `foil` as aft, angle and height. */
export function nacelle(skins: Skins, [x, y, z]: Vec3, radius: number, length: number) {
  const part = (points: readonly (readonly [number, number])[], drop: number, steps: number) => {
    const geometry = lathe(points.map(([r, aft]) => [r * radius, z + aft] as const), 28, steps);
    const place = geometry.getAttribute('position'), foil = new Float32Array(place.count * 3);
    for (let i = 0; i < place.count; i++) foil.set([place.getZ(i) - z, Math.atan2(place.getX(i), place.getY(i)), place.getY(i) - drop], i * 3);
    geometry.setAttribute('foil', new Float32BufferAttribute(foil, 3));
    skins.add(geometry, skin.nacelle, [x, y - drop, 0]);
  };
  part([[0.72, 0.07], [0.83, 0], [0.94, 0.07], [0.99, 0.29], [1, 0.64], [0.97, 0.91]], 0, 20);
  part([[0.90, 0.89], [0.875, 1.49], [0.73, length * 0.70], [0.42, length * 0.91], [0, length]], 0.03, 20);
}

/** One leg of the landing gear: where it leaves the airframe, and its wheel. */
export interface GearLeg { x: number; z: number; top: number; radius: number; width: number }

/** Legs and wheels that reach the runway `height` below the aircraft's origin. */
export function gearLegs(skins: Skins, height: number, legs: readonly GearLeg[]) {
  for (const { x, z, top, radius, width } of legs) for (const side of x ? [-1, 1] : [1]) {
    const axle = radius - height, cx = side * x, fork = width / 2 + 0.03;
    skins.add(new CylinderGeometry(radius, radius, width * 0.62, 24).rotateZ(Math.PI / 2), skin.dark, [cx, axle, z]);
    skins.add(new CylinderGeometry(radius * 0.86, radius * 0.86, width, 24).rotateZ(Math.PI / 2), skin.dark, [cx, axle, z]);
    skins.add(new CylinderGeometry(radius * 0.52, radius * 0.52, width + 0.012, 16).rotateZ(Math.PI / 2), skin.frame, [cx, axle, z]);
    skins.add(new CylinderGeometry(radius * 0.16, radius * 0.16, width + 0.07, 10).rotateZ(Math.PI / 2), skin.steel, [cx, axle, z]);
    skins.add(pipe([[cx, top, z - 0.04], [cx, axle + radius + 0.09, z - 0.02], [cx + side * fork, axle + radius * 0.7, z], [cx + side * fork, axle, z]],
      Math.max(0.022, radius * 0.13), 16, 8), skin.steel);
    skins.add(pipe([[cx, axle + radius + 0.12, z], [cx, (axle + radius + top) / 2, z + 0.16], [cx, top, z + 0.30]], 0.018, 8, 6), skin.steel);
  }
}

/** Gear that the aircraft view raises in flight. */
export function landingGear(model: Object3D, material: Material, height: number, legs: readonly GearLeg[]) {
  const skins = new Skins();
  gearLegs(skins, height, legs);
  const gear = new Group();
  gear.name = 'Landing gear';
  gear.add(skins.mesh('Gear legs and wheels', material));
  model.add(gear);
}

/** The surface of an ellipsoid between two stations along Z. */
export function ovalHull(skins: Skins, kind: Skin, scale: Vec3, at: Vec3, from = -1, to = 1, sides = 48, steps = 44) {
  const rows = Array.from({ length: steps + 1 }, (_, i) => {
    const u = Math.acos(-from) + (Math.acos(-to) - Math.acos(-from)) * i / steps;
    return (angle: number): Vec3 => [Math.sin(angle) * Math.sin(u), Math.cos(angle) * Math.sin(u), -Math.cos(u)];
  });
  skins.add(rings(rows, sides), kind, at, scale);
}

/** The blur of a turning propeller. */
export function propellerDisc([x, y, z]: Vec3, radius: number) {
  const mesh = new Mesh(new RingGeometry(0.16, 1, 40, 1), propellerBlur);
  mesh.name = 'Propeller disc';
  mesh.position.set(x, y, z);
  mesh.scale.setScalar(radius);
  mesh.rotation.z = x;
  mesh.renderOrder = 5;
  return mesh;
}

/** Marks the muzzle the server fires from, so tests and effects can find it. */
export function muzzleMark(parent: Object3D, name: string, position: Vec3) {
  const tip = new Object3D();
  tip.name = name;
  tip.position.set(...position);
  parent.add(tip);
}
