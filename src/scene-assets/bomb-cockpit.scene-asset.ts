import {
  BufferGeometry, ExtrudeGeometry, Float32BufferAttribute, Group, InstancedMesh, type Material, Object3D, Path, Quaternion, Shape, ShapeGeometry, SphereGeometry, Vector3, Euler, Matrix4,
} from '@iwsdk/core';
import type { Vec3 } from '../shared/flight-math.ts';
import { PaintMaterial } from '../look/paint-material.ts';
import { trims, type Trim } from '../look/trims.ts';
import { tube } from './cabin.ts';
import { plate } from './control-panel.scene-asset.ts';
import { add, bombStick, box, fireButton, handle, inside, lampRow, part, red, rod, role } from './fittings.ts';
import { bombLamp } from './missile-lamp.ts';
import { placard } from './placards.ts';

// What the gunner sees with the visor at their face: the riveted inside of the glide bomb's nose
// ([ADR 85](../../docs/adr/85-gunner-stations.md)). It has the station's stick and FIRE button, a panel with the range bar and
// three instruments, and overhead the yellow handle that takes them back to their seat. The origin is the eye, looking
// along -Z, as a seat's is.

const quarter = Math.PI / 2, degree = Math.PI / 180;
/** Primer green over bare ribs and black crackle panels: it only has to last for one flight. */
export const bombTrim: Trim = {
  ...trims.bulwark, wear: 0.45,
  parts: {
    ...trims.bulwark.parts, wall: [0x667250, 'paint'], frame: [0x87915f, 'paint'], lining: [0x5a6646, 'paint'], metal: [0xc5c8c2, 'metal'],
    dash: [0x262b29, 'crackle'], plate: [0x1b2020, 'crackle'], bezel: [0x8f948f, 'metal'],
  },
};
/** The stick's pivot for the right hand, and the handle that goes back to the seat. */
export const bombStand = [0.262, -0.500, -0.330] as const;
const seatHandle = [0, 0.200, -0.455] as const;
/** The range bar on the panel. */
export const panelRange = [0.302, 0.060] as const;

export const bombCockpit = new Group();
bombCockpit.name = 'Bomb cockpit';
const root = part(bombCockpit, 'Bomb shell');

/** The skin's radius along the nose, about a line a little below the eye. */
const shape = [[-1.06, 0.230], [-0.97, 0.325], [-0.80, 0.430], [-0.56, 0.525], [-0.26, 0.595], [0.12, 0.630], [0.60, 0.640]] as const;
const middle = -0.04;
const radius = (z: number) => {
  let i = 1;
  while (i < shape.length - 1 && shape[i][0] < z) i++;
  const [a, b] = [shape[i - 1], shape[i]];
  return a[1] + (b[1] - a[1]) * (z - a[0]) / (b[0] - a[0]);
};
const on = (angle: number, r: number, z: number): Vec3 => [Math.cos(angle * degree) * r, middle + Math.sin(angle * degree) * r, z];
const arc = (from: number, to: number, count: number, at: (angle: number) => Vec3) => Array.from({ length: count }, (_, i) => at(from + (to - from) * i / (count - 1)));

/** The skin between two angles and two stations. */
function skin(from: number, to: number, z0: number, z1: number) {
  const rows = 13, columns = 33, place: number[] = [], index: number[] = [];
  for (let i = 0; i < rows; i++) {
    const z = z0 + (z1 - z0) * i / (rows - 1);
    for (const p of arc(from, to, columns, (angle) => on(angle, radius(z), z))) place.push(...p);
  }
  for (let r = 0; r < rows - 1; r++) for (let i = 0; i < columns - 1; i++) {
    const a = r * columns + i, b = a + columns;
    index.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(place, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  add(root, geometry, inside.wall);
}
const rivets: { readonly at: Vec3; readonly turn: Vec3; readonly size: number }[] = [];
const rivet = (at: Vec3, turn: Vec3 = [quarter, 0, 0], size = 1) => rivets.push({ at, turn, size });
/** Every rivet in one draw, on `parent`. */
function drive(parent: Object3D, material: Material = role.metal) {
  const row = new InstancedMesh(rod(0.0046, 0.004, 0.0032, 6), material, rivets.length);
  const matrix = new Matrix4(), turn = new Quaternion(), euler = new Euler(), position = new Vector3(), scale = new Vector3();
  rivets.forEach(({ at, turn: [x, y, z], size }, i) =>
    row.setMatrixAt(i, matrix.compose(position.set(...at), turn.setFromEuler(euler.set(x, y, z)), scale.setScalar(size))));
  rivets.length = 0;
  parent.add(row);
}

skin(197, 343, -0.98, 0.60);
skin(-17, 197, 0.06, 0.60);
// Pressed ring frames with lightening holes below the sill, and slim glazing bars above it.
for (const [z, holes] of [[-0.80, 9], [-0.56, 11], [-0.26, 13], [0.02, 13]] as const) {
  const r = radius(z) - 0.004, deep = 0.052, from = 198, to = 342, ring = new Shape();
  ring.absarc(0, 0, r, from * degree, to * degree, false);
  ring.absarc(0, 0, r - deep, to * degree, from * degree, true);
  ring.closePath();
  for (let i = 0; i < holes; i++) {
    const angle = (from + (to - from) * (i + 0.5) / holes) * degree, hole = new Path();
    hole.absarc(Math.cos(angle) * (r - deep / 2), Math.sin(angle) * (r - deep / 2), deep * 0.27, 0, Math.PI * 2, true);
    ring.holes.push(hole);
  }
  add(root, new ExtrudeGeometry(ring, { depth: 0.006, bevelEnabled: false, curveSegments: 24 }), role.frame, [0, middle, z - 0.003]);
  add(root, tube(arc(from, to, 30, (angle) => on(angle, r - deep, z)), 0.0048, 40, 6), role.frame);
}
for (const [z, r, thick] of [[-1.06, 0.230, 0.0125], [-0.97, 0.325, 0.0085], [-0.56, 0.525, 0.0095], [0.06, 0.624, 0.016]] as const) {
  add(root, tube(arc(0, 354, 60, (angle) => on(angle, r - 0.008, z)), thick, 96, 7, true), role.frame);
}
for (const angle of [17, 50, 90, 130, 163]) {
  add(root, tube(shape.slice(0, 6).map(([z, r]) => on(angle, r - 0.006, z)), 0.0082, 36, 7), role.frame);
  for (const z of [-0.90, -0.80, -0.70, -0.62, -0.48, -0.40, -0.32, -0.24, -0.16, -0.08]) rivet(on(angle, radius(z) - 0.0145, z), [0, 0, (angle - 90) * degree], 0.78);
}
// The sill: a longeron each side with a row of rivets.
for (const angle of [-17, 197]) {
  add(root, tube(shape.slice(0, 6).map(([z, r]) => on(angle, r - 0.008, z)), 0.0165, 40, 6), role.frame);
  const inward = angle < 0 ? 1 : -1;
  for (let i = 0; i < 15; i++) {
    const z = -0.92 + i * 0.062;
    rivet(on(angle + inward * 1.6, radius(z) - 0.023, z), [0, 0, inward * quarter * 0.7], 0.91);
  }
}
for (const angle of [212, 232, 252, 288, 308, 328]) add(root, tube(shape.slice(1).map(([z, r]) => on(angle, r - 0.008, z)), 0.0075, 30, 5), role.lining);
for (let i = 0; i < 20; i++) rivet(on(i * 18, 0.228, -1.046), undefined, 1.13);
// Two conduits and a copper line clipped along the right side, and one of each along the left.
const conduit = new PaintMaterial({ color: 0x23292a, gloss: 0.25 }), copper = new PaintMaterial({ color: 0x9c6a3c, gloss: 0.7 });
for (const [angle, inset, material, thick] of [[-24, 0.030, conduit, 0.0070], [-28.5, 0.030, conduit, 0.0070], [-32.5, 0.028, copper, 0.0042],
  [204, 0.030, conduit, 0.0070], [208, 0.028, copper, 0.0042]] as const) {
  add(root, tube(Array.from({ length: 12 }, (_, i) => {
    const z = -0.74 + i * 0.105;
    return on(angle, radius(z) - inset, z);
  }), thick, 40, 7), material);
}
for (const z of [-0.66, -0.41, -0.12]) for (const [angle, long] of [[-28, 0.100], [206, 0.056]] as const) {
  add(root, box(0.006, long, 0.011), role.frame, on(angle, radius(z) - 0.034, z), [0, 0, angle * degree]);
}
const maker = part(root, 'Bomb maker plate', false, on(216, radius(-0.60) - 0.030, -0.60));
maker.lookAt(0, 0, 0);
add(maker, plate(0.112, 0.060, 0.003, 0.005), role.brass);
placard(maker, 'maker', 0.106, [0, 0, 0.0008]);
drive(root);

// Three plates that wrap round the gunner under a padded brow.
const panel = part(bombCockpit, 'Bomb panel', false, [0, -0.318, -0.560], [-0.46, 0, 0]);
const tall = 0.196, wide = 0.340;
add(panel, plate(wide, tall, 0.030, 0.012), role.dash);
add(panel, tube([[-0.292, tall / 2 + 0.006, 0.090], [-0.236, tall / 2 + 0.014, 0.052], [-0.170, tall / 2 + 0.020, 0.018], [0, tall / 2 + 0.024, 0.012],
  [0.170, tall / 2 + 0.020, 0.018], [0.236, tall / 2 + 0.014, 0.052], [0.292, tall / 2 + 0.006, 0.090]], 0.0135, 60, 10), role.pad);
add(panel, plate(panelRange[0] + 0.016, panelRange[1] + 0.016, 0.010, 0.008, [...panelRange]), role.bezel, [0, 0.050, 0.008]);
add(panel, box(panelRange[0], panelRange[1], 0.001), role.dark, [0, 0.050, 0.0004]);
const mount = (parent: Object3D, name: string, at: Vec3) => {
  const node = new Object3D();
  node.name = name;
  node.userData.moving = true;
  node.position.set(...at);
  parent.add(node);
  return node;
};
mount(panel, 'Bomb range', [0, 0.050, 0.0014]);
/** Where the dials are across the panel, how far down it, and their radius. */
export const bombDials = { height: -0.110, horizon: 0, heading: 0.110, down: -0.043, radius: 0.0385 } as const;
const dial = bombDials.radius;
for (const x of [bombDials.height, bombDials.horizon, bombDials.heading]) {
  add(panel, rod(dial * 1.20, 0.010, dial * 1.12, 36), role.bezel, [x, bombDials.down, 0.004], [quarter, 0, 0]);
  add(panel, rod(dial * 1.04, 0.002, dial * 1.04, 36), role.dark, [x, bombDials.down, 0.0090], [quarter, 0, 0]);
  for (const angle of [45, 135, 225, 315]) rivet([x + Math.cos(angle * degree) * dial * 1.36, bombDials.down + Math.sin(angle * degree) * dial * 1.36, 0.0010], undefined, 0.70);
}
placard(panel, 'height', dial * 2, [bombDials.height, bombDials.down, 0.0106]);
const needle = part(panel, 'Bomb height needle', true, [bombDials.height, bombDials.down, 0.0114]);
const hand = new Shape();
hand.moveTo(-dial * 0.18, -dial * 0.040);
hand.lineTo(dial * 0.80, -dial * 0.008);
hand.lineTo(dial * 0.80, dial * 0.008);
hand.lineTo(-dial * 0.18, dial * 0.040);
hand.closePath();
add(needle, new ShapeGeometry(hand), new PaintMaterial({ color: 0xff7a4a, emissive: 0x7a2c12 }));
mount(panel, 'Bomb horizon', [bombDials.horizon, bombDials.down, 0.0106]);
placard(panel, 'horizon', dial * 2, [bombDials.horizon, bombDials.down, 0.0112]);
const card = part(panel, 'Bomb heading card', true, [bombDials.heading, bombDials.down, 0.0106]);
placard(card, 'heading', dial * 2, [0, 0, 0]);
placard(panel, 'heading-mark', dial * 2, [bombDials.heading, bombDials.down, 0.0112]);
mount(panel, 'Bomb numbers', [0, bombDials.down, 0.0120]);
for (const x of [-1, 1]) for (const y of [-1, 1]) rivet([x * (wide / 2 - 0.012), y * (tall / 2 - 0.012), 0.001], undefined, 0.87);
drive(panel);

const wing = (side: 1 | -1, name: string) => {
  const hinge = part(panel, `${name} hinge`, false, [side * (wide / 2 + 0.002), 0, -0.002], [0, -side * 0.55, 0]);
  const face = part(hinge, name, false, [side * 0.074, 0, 0]);
  add(face, plate(0.144, tall - 0.012, 0.028, 0.012), role.dash);
  for (const x of [-1, 1]) for (const y of [-1, 1]) rivet([x * 0.063, y * 0.083, 0.001], undefined, 0.78);
  drive(face);
  return face;
};
// Left: the bombs, what the bomb has working, and its switches.
const left = wing(-1, 'Bomb left wing');
placard(left, 'bombs', 0.144, [0, 0, 0.0010]);
lampRow(left, 'Bomb lamps', bombLamp(0.030), 0.030, [-0.038, 0.055, 0.0010], 0.038);
for (const x of [-0.040, 0, 0.040]) {
  add(left, rod(0.0078, 0.006, 0.0070, 20), role.metal, [x, 0.014, 0.003], [quarter, 0, 0]);
  add(left, rod(0.0072, 0.005, 0.0066, 6), role.metal, [x, -0.042, 0.0025], [quarter, 0, 0]);
  const up = x < 0.02 ? -1 : 1, tip = 0.011;
  add(left, rod(0.0024, 0.022, 0.0034, 8), role.metal, [x, -0.042 - Math.sin(up * 0.45) * tip, 0.004 + Math.cos(0.45) * tip], [quarter + up * 0.45, 0, 0]);
}
lampRow(left, 'Bomb status', new SphereGeometry(0.0056, 12, 8).scale(1, 1, 0.6), 0.002, [-0.040, 0.014, 0.0040], 0.040);
add(left, box(0.022, 0.0025, 0.026), red, [-0.040, -0.0295, 0.013]);
for (const x of [-1, 1]) add(left, box(0.0025, 0.022, 0.018), red, [-0.040 + x * 0.0105, -0.040, 0.009]);
// Right: FIRE and the fuses.
const right = wing(1, 'Bomb right wing');
fireButton(right, 0.086, 0.050, [0, 0.046, 0.001], false);
add(right, plate(0.118, 0.070, 0.004, 0.006), role.plate, [0, -0.040, 0.003]);
for (let i = 0; i < 5; i++) {
  add(right, rod(0.0062, 0.009, 0.0056, 14), role.dark, [-0.042 + i * 0.021, -0.030, 0.007], [quarter, 0, 0]);
  add(right, rod(0.0030, 0.002, 0.0030, 10), i === 3 ? red : role.brass, [-0.042 + i * 0.021, -0.030, 0.0120], [quarter, 0, 0]);
}
placard(right, 'fuses', 0.144, [0, 0, 0.0040]);

const stand = part(bombCockpit, 'Bomb stick stand', true, [...bombStand]);
add(stand, plate(0.130, 0.150, 0.090, 0.020), role.dash, [0, 0, 0], [-quarter, 0, 0]);
bombStick(stand);

// The way back: a yellow bar on two rods from the second ring of the frame.
const way = part(bombCockpit, 'Bomb seat bar', true, [...seatHandle], [0.36, 0, 0]);
for (const x of [-1, 1]) add(way, tube([[x * 0.044, 0, 0], [x * 0.048, 0.020, -0.008], [x * 0.054, 0.110, -0.062], [x * 0.060, 0.222, -0.197]], 0.0046, 20, 7), role.metal);
add(way, plate(0.092, 0.024, 0.006, 0.005), role.dark, [0, 0.038, -0.002]);
placard(way, 'seat', 0.086, [0, 0.038, -0.0010], { lit: true });
handle(way, 'Bomb seat handle', [[-0.050, 0, 0], [-0.025, 0, 0], [0.025, 0, 0], [0.050, 0, 0]], 0.0115);
