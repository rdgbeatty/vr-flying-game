import {
  BackSide, BoxGeometry, type BufferGeometry, CapsuleGeometry, CylinderGeometry, Color, Float32BufferAttribute, Group, InstancedMesh, LatheGeometry,
  type Material, Matrix4, Mesh, MeshBasicMaterial, type Object3D, type Side, Vector2, Vector3, BufferGeometry as Geometry,
} from '@iwsdk/core';
import type { Vec3 } from '../shared/flight-math.ts';
import { PaintMaterial, rolePaint } from '../look/paint-material.ts';
import type { Role } from '../look/trims.ts';
import { tube } from './cabin.ts';
import { plate } from './control-panel.scene-asset.ts';
import { placard } from './placards.ts';
import { trigger, triggerBlock } from './trigger.ts';

// What the gunner's Seeker, the glide bomb's station and the bomb's own cockpit are made of
// ([ADR 85](../../docs/adr/85-gunner-stations.md)), so a yellow handle, a FIRE button and the bomb's stick are the same
// wherever a gunner meets them. `client/fit.ts` puts the parts that carry a role in the aircraft's trim.

const quarter = Math.PI / 2;
const roles = ['wall', 'lining', 'frame', 'metal', 'pad', 'dash', 'plate', 'bezel', 'dark', 'brass'] as const satisfies readonly Role[];
const paints = (side?: Side) => Object.fromEntries(roles.map((name) => [name, rolePaint(name, 0x888888, side)])) as unknown as Record<typeof roles[number], Material>;
export const role = paints();
/** The same, seen from inside a shell. */
export const inside = paints(BackSide);
/** What a hand takes hold of to move something. */
export const yellow = new PaintMaterial({ color: 0xffc02e, gloss: 0.6, shadowed: true });
export const red = new PaintMaterial({ color: 0xc23a26, gloss: 0.55, shadowed: true });
const gripRed = new PaintMaterial({ color: 0xd4472a, gloss: 0.35, shadowed: true });

export function part(parent: Object3D, name: string, moving = false, at: Vec3 = [0, 0, 0], turn: Vec3 = [0, 0, 0]) {
  const group = new Group();
  group.name = name;
  group.userData.moving = moving;
  group.position.set(...at);
  group.rotation.set(...turn, 'YXZ');
  parent.add(group);
  return group;
}

export function add(parent: Object3D, geometry: BufferGeometry, material: Material, at: Vec3 = [0, 0, 0], turn: Vec3 = [0, 0, 0]) {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(...at);
  mesh.rotation.set(...turn);
  parent.add(mesh);
  return mesh;
}

export const box = (width: number, height: number, depth: number) => new BoxGeometry(width, height, depth);
/** A rod up +Y, which can narrow to `top`. */
export const rod = (radius: number, length: number, top = radius, sides = 16) => new CylinderGeometry(top, radius, length, sides);
export const turned = (points: readonly (readonly [radius: number, y: number])[], sides = 40) =>
  new LatheGeometry(points.map(([x, y]) => new Vector2(x, y)), sides);

/** Points round a rounded rectangle. A `power` of 2 is an ellipse, and more is squarer. */
export const loop = (width: number, height: number, z: (x: number, y: number) => number, power = 5, count = 48): Vec3[] =>
  Array.from({ length: count }, (_, i) => {
    const angle = i / count * Math.PI * 2, c = Math.cos(angle), s = Math.sin(angle);
    const k = (Math.abs(c) ** power + Math.abs(s) ** power) ** (-1 / power), x = c * k * width / 2, y = s * k * height / 2;
    return [x, y, z(x, y)];
  });

/** A skin between closed loops of the same number of points, facing away from their middles. */
export function loft(loops: readonly (readonly Vec3[])[]) {
  const n = loops[0].length, place: number[] = [], index: number[] = [];
  for (const points of loops) for (let i = 0; i <= n; i++) place.push(...points[i % n]);
  for (let r = 0; r < loops.length - 1; r++) for (let i = 0; i < n; i++) {
    const a = r * (n + 1) + i, b = a + n + 1;
    index.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const geometry = new Geometry();
  geometry.setAttribute('position', new Float32BufferAttribute(place, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const normal = geometry.getAttribute('normal');
  let outward = 0;
  loops.forEach((points, r) => {
    const middle = [0, 1, 2].map((axis) => points.reduce((sum, p) => sum + p[axis], 0) / n);
    for (let i = 0; i < n; i++) {
      const k = r * (n + 1) + i;
      outward += (points[i][0] - middle[0]) * normal.getX(k) + (points[i][1] - middle[1]) * normal.getY(k) + (points[i][2] - middle[2]) * normal.getZ(k);
    }
  });
  if (outward < 0) {
    for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
    geometry.setIndex(index);
    geometry.computeVertexNormals();
  }
  return geometry;
}

/** A flat face inside a loop, with the picture on it from corner to corner. */
export function face(width: number, height: number, power: number) {
  const points = loop(width, height, () => 0, power, 64), geometry = new Geometry();
  geometry.setAttribute('position', new Float32BufferAttribute([[0, 0, 0] as Vec3, ...points].flat(), 3));
  geometry.setAttribute('uv', new Float32BufferAttribute([0.5, 0.5, ...points.flatMap(([x, y]) => [x / width + 0.5, y / height + 0.5])], 2));
  geometry.setIndex(points.flatMap((_, i) => [0, i + 1, (i + 1) % points.length + 1]));
  geometry.computeVertexNormals();
  return geometry;
}

const along = new Vector3(), upright = new Vector3(0, 1, 0);
/** A yellow handle through `points`, with dark ends. */
export function handle(parent: Object3D, name: string, points: Vec3[], radius: number) {
  const mesh = add(parent, tube(points, radius, 40, 12), yellow);
  mesh.name = name;
  mesh.userData.lamp = true;
  for (const [end, next] of [[points[0], points[1]], [points[points.length - 1], points[points.length - 2]]]) {
    const cap = add(parent, rod(radius + 0.0022, 0.018), role.dark, end);
    cap.quaternion.setFromUnitVectors(upright, along.set(next[0] - end[0], next[1] - end[1], next[2] - end[2]).normalize());
  }
  return mesh;
}

const lampLight = new MeshBasicMaterial({ toneMapped: false });
const off = new Color(0x24302a), still = new Matrix4();
/** A row of lit shapes from `at` along +X, on a dark strip: one for each round, coloured by the client. */
export function lampRow(parent: Object3D, name: string, shape: BufferGeometry, size: number, [x, y, z]: Vec3, gap: number, count = 3, high = size * 0.64) {
  for (let i = 0; i < count; i++) add(parent, box(size + 0.005, high, 0.0016), role.dark, [x + i * gap, y, z]);
  const row = new InstancedMesh(shape, lampLight, count);
  row.name = name;
  row.userData.lamp = true;
  row.position.set(x, y, z + 0.0016);
  for (let i = 0; i < count; i++) {
    row.setMatrixAt(i, still.makeTranslation(i * gap, 0, 0));
    row.setColorAt(i, off);
  }
  parent.add(row);
  return row;
}

/** How far the FIRE button's face stands out while a press would launch, how far otherwise, and how thick it is. */
export const fireRise = { ready: 0.016, resting: 0.002, thick: 0.022 } as const;
/** The FIRE button, facing +Z, in black and yellow stripes. The word on it says whether it has gone. */
export function fireButton(parent: Object3D, width: number, height: number, at: Vec3, striped = true) {
  const holder = part(parent, 'Fire', false, at);
  if (striped) placard(holder, 'hazard', width + 0.040, [0, 0, 0.0014], { high: height + 0.040 });
  add(holder, plate(width + 0.018, height + 0.018, 0.010, 0.010, [width + 0.003, height + 0.003]), role.dark, [0, 0, 0.009]);
  const button = part(holder, 'Fire button', true, [0, 0, fireRise.resting + 0.004]);
  const cap = add(button, plate(width, height, fireRise.thick, 0.006), red);
  cap.name = 'Fire cap';
  cap.userData.lamp = true;
  for (const word of ['fire', 'away'] as const) {
    placard(button, word, width * 0.94, [0, 0, 0.0008], { high: height * 0.90, name: word === 'fire' ? 'Fire word' : 'Away word' });
  }
  return holder;
}

/** Where a hand holds the stick above its pivot. */
const stickHeight = 0.114;
/** The bomb's stick on its rubber boot, with its pivot at the origin and a trigger for each hand. The client shows one. */
export function bombStick(parent: Object3D) {
  add(parent, turned([[0.046, 0], [0.044, 0.008], [0.037, 0.012], [0.038, 0.018], [0.030, 0.022], [0.031, 0.028], [0.020, 0.033]], 28), role.pad);
  const stick = part(parent, 'Glide stick', true);
  add(stick, rod(0.011, 0.050), role.metal, [0, 0.036, 0]);
  const grip = part(stick, 'Glide grip parts', false, [0, 0.048, 0]);
  const oval = (width: number, depth: number, y: number, shift: number) =>
    loop(width, depth, () => 0, 2.7, 24).map(([a, b]): Vec3 => [a, y, b + shift]);
  const skin = add(grip, loft(([[0, 0.030, 0.036, 0], [0.004, 0.038, 0.046, 0], [0.014, 0.037, 0.045, 0], [0.032, 0.034, 0.043, 0],
    [0.058, 0.032, 0.040, -0.001], [0.084, 0.033, 0.040, -0.003], [0.104, 0.037, 0.045, -0.005], [0.122, 0.043, 0.054, -0.007],
    [0.140, 0.045, 0.058, -0.008], [0.152, 0.041, 0.053, -0.007], [0.159, 0.030, 0.040, -0.006], [0.161, 0.004, 0.006, -0.006]] as const)
    .map(([y, width, depth, shift]) => oval(width, depth, y, shift))), gripRed);
  skin.name = 'Glide grip';
  skin.userData.lamp = true;
  add(grip, loft([0.018, 0.022, 0.050, 0.078, 0.092, 0.096].map((y, i) =>
    oval(i % 5 ? 0.0355 : 0.030, i % 5 ? 0.0440 : 0.038, y, -y * 0.03))), role.pad);
  part(stick, 'Glide hold', true, [0, stickHeight, 0.002]);
  for (const side of [1, -1] as const) {
    const finger = part(grip, side > 0 ? 'Glide trigger right' : 'Glide trigger left', true);
    add(finger, triggerBlock, role.metal, [-0.036 * side, 0.128, 0.002]);
    const pull = trigger('Glide trigger', side);
    pull.position.set(-0.038 * side, 0.121, 0.008);
    finger.add(pull);
  }
  return stick;
}

/** A pill along +X, for a straight bar. */
const pill = (radius: number, length: number) => new CapsuleGeometry(radius, length, 5, 14).rotateZ(quarter);
