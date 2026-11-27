import {
  CapsuleGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry,
  SphereGeometry, TorusGeometry, TubeGeometry, Vector3, CatmullRomCurve3,
} from '@iwsdk/core';
import { box } from './geometry.ts';

const skin = new MeshLambertMaterial({ color: 0x687367 });
const metal = new MeshLambertMaterial({ color: 0x344741 });
const steel = new MeshLambertMaterial({ color: 0x4b524a });
const rubber = new MeshLambertMaterial({ color: 0x242725 });
const fabric = new MeshLambertMaterial({ color: 0x655b46 });
const cream = new MeshBasicMaterial({ color: 0xdcd3af });
const lamp = new MeshBasicMaterial({ color: 0xb5c984 });
const glazing = new MeshBasicMaterial({
  color: 0xafd0d3, transparent: true, opacity: 0.075, depthWrite: false, side: DoubleSide,
});
const lens = new MeshBasicMaterial({
  color: 0xb3d5ac, transparent: true, opacity: 0.16, depthWrite: false, side: DoubleSide,
});
const sphere = new SphereGeometry(1, 20, 12);
const halfShell = new SphereGeometry(1, 24, 14, 0, Math.PI * 2, Math.PI * 0.70, Math.PI * 0.30);

function oval(parent: Group, name: string, material: MeshLambertMaterial | MeshBasicMaterial,
  scale: [number, number, number], x: number, y: number, z: number, geometry = sphere) {
  const part = new Mesh(geometry, material);
  part.name = name;
  part.scale.set(...scale);
  part.position.set(x, y, z);
  parent.add(part);
  return part;
}

function rib(parent: Group, name: string, points: [number, number, number][], radius = 0.016) {
  const curve = new CatmullRomCurve3(points.map((point) => new Vector3(...point)));
  const part = new Mesh(new TubeGeometry(curve, 16, radius, 5), metal);
  part.name = name;
  parent.add(part);
}

function barrels(parent: Group) {
  const barrel = new CylinderGeometry(0.028, 0.04, 0.69, 8).rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    const x = side * 0.51;
    oval(parent, 'Protective barrel boot', rubber, [0.11, 0.10, 0.18], x, 0, -0.60);
    const tube = new Mesh(barrel, steel);
    tube.name = 'Arcade gun barrel';
    tube.position.set(x, 0, -0.835);
    parent.add(tube);
  }
}

function ball(parent: Group) {
  oval(parent, 'Glazed ball', glazing, [0.87, 0.80, 0.93], 0, 0.06, -0.10);
  oval(parent, 'Lower shell', skin, [0.87, 0.795, 0.925], 0, 0.058, -0.10, halfShell);
  for (const side of [-1, 1]) {
    rib(parent, 'Curved glazing bow', [[side * 0.55, -0.48, -0.42], [side * 0.61, -0.03, -0.76],
      [side * 0.56, 0.48, -0.59], [side * 0.40, 0.72, -0.43]], 0.020);
  }
  barrels(parent);
}

/** Origin at the authoritative aim pivot, forward along negative Z. */
export const poweredNose = new Group();
poweredNose.name = 'Powered nose assembly';
const swivel = new Group();
swivel.name = 'Turret swivel';
poweredNose.add(swivel);
oval(poweredNose, 'Fixed nose collar', metal, [0.94, 0.83, 0.41], 0, 0.02, 0.52);
for (const side of [-1, 1]) {
  oval(poweredNose, 'Collar bearing', steel, [0.13, 0.23, 0.24], side * 0.85, 0.04, 0.36);
}
ball(swivel);

/** Cockpit origin is the seated eye. */
export const poweredNoseInterior = new Group();
poweredNoseInterior.name = 'Powered nose interior';
oval(poweredNoseInterior, 'Clear observation bubble', glazing, [0.87, 0.87, 0.93], 0, -0.17, -0.22);
const lowerCage = new Group();
lowerCage.name = 'Moving lower cage';
poweredNoseInterior.add(lowerCage);
const pivot = new Group();
pivot.name = 'Local nose gimbal';
poweredNoseInterior.add(pivot);
barrels(pivot);
const sight = new Group();
sight.name = 'Reflector sight';
sight.position.set(0, 0.18, -0.85);
pivot.add(sight);
box(sight, [0.145, 0.07, 0.17], rubber, [0, -0.065, 0.036], 'Sight housing');
const pane = new Mesh(new PlaneGeometry(0.14, 0.095), lens);
sight.add(pane);
const dot = new Mesh(new TorusGeometry(0.019, 0.0018, 4, 16), cream);
dot.position.z = 0.003;
sight.add(dot);

for (const side of [-1, 1]) {
  rib(poweredNoseInterior, 'Slender canopy bow', [[side * 0.57, -0.65, -0.49], [side * 0.68, -0.22, -0.81],
    [side * 0.62, 0.35, -0.69], [side * 0.46, 0.59, -0.49], [side * 0.37, 0.63, 0.35]]);
  rib(lowerCage, 'Lower moving sill', [[side * 0.63, -0.69, 0.12], [side * 0.68, -0.66, -0.45],
    [side * 0.47, -0.73, -0.83]], 0.035);
  oval(poweredNoseInterior, 'Side bearing housing', metal, [0.17, 0.16, 0.23], side * 0.62, -0.49, -0.43);
}
const hatch = new Mesh(new TorusGeometry(0.68, 0.028, 6, 28), metal);
hatch.name = 'Rear entry ring';
hatch.position.set(0, -0.20, 0.43);
poweredNoseInterior.add(hatch);
oval(poweredNoseInterior, 'Padded seatback', fabric, [0.30, 0.46, 0.085], 0, -0.37, 0.29);
oval(poweredNoseInterior, 'Seat cushion', fabric, [0.30, 0.07, 0.31], 0, -0.65, 0.04);
box(poweredNoseInterior, [0.83, 0.08, 0.53], rubber, [0, -0.78, -0.14], 'Footwell');
box(poweredNoseInterior, [0.48, 0.075, 0.17], metal, [0, -0.55, -0.49], 'Low station panel');
oval(poweredNoseInterior, 'Round status gauge', rubber, [0.058, 0.058, 0.028], -0.32, -0.43, -0.57);
oval(poweredNoseInterior, 'Gauge face', cream, [0.037, 0.037, 0.004], -0.32, -0.43, -0.542);
oval(poweredNoseInterior, 'Readiness lamp', lamp, [0.022, 0.022, 0.014], 0.31, -0.455, -0.53);
box(poweredNoseInterior, [0.10, 0.048, 0.04], rubber, [0.37, -0.50, -0.53], 'Intercom fitting');

export const poweredYoke = new Group();
poweredYoke.name = 'Powered nose yoke';
const column = new Mesh(new CylinderGeometry(0.024, 0.053, 0.24, 10), steel);
column.position.y = -0.12;
poweredYoke.add(column);
const bar = new Mesh(new CapsuleGeometry(0.025, 0.31, 3, 8).rotateZ(Math.PI / 2), metal);
poweredYoke.add(bar);
const handle = new CapsuleGeometry(0.026, 0.084, 4, 9);
for (const side of [-1, 1]) {
  const grip = new Mesh(handle, rubber);
  grip.name = side < 0 ? 'Nose left grip' : 'Nose right grip';
  grip.position.x = 0.16 * side;
  grip.rotation.z = 0.22 * side;
  poweredYoke.add(grip);
}
