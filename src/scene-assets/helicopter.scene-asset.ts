import {
  BoxGeometry, CatmullRomCurve3, CylinderGeometry, Group, Mesh, MeshLambertMaterial, SphereGeometry,
  TubeGeometry, Vector3,
} from '@iwsdk/core';
import type { Vec3 } from '../shared/flight-math.ts';

const olive = new MeshLambertMaterial({ color: 0x59674e });
const glass = new MeshLambertMaterial({ color: 0x779ca4 });
const charcoal = new MeshLambertMaterial({ color: 0x2a3938 });
const gold = new MeshLambertMaterial({ color: 0xd8ad6b });
const fairing = new SphereGeometry(1, 18, 10);

function hull(name: string, color: MeshLambertMaterial, scale: Vec3, at: Vec3) {
  const mesh = new Mesh(fairing, color);
  mesh.name = name;
  mesh.scale.set(...scale);
  mesh.position.set(...at);
  return mesh;
}

function tube(name: string, points: Vec3[], radius: number, color: MeshLambertMaterial) {
  const path = new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y, z)));
  const mesh = new Mesh(new TubeGeometry(path, 12, radius, 6), color);
  mesh.name = name;
  return mesh;
}

export const helicopter = new Group();
helicopter.name = 'Kestrel helicopter';
helicopter.add(
  hull('Cabin fuselage', olive, [1.13, 0.86, 2.48], [0, 0, -0.24]),
  hull('Sloped canopy', glass, [1.02, 0.59, 1.25], [0, 0.42, -1.31]),
  hull('Transmission cowling', charcoal, [0.79, 0.40, 0.92], [0, 0.74, 0.24]),
  hull('Vertical tail', olive, [0.15, 0.92, 0.55], [0, 0.53, 4.81]),
  hull('Horizontal tail', olive, [1.06, 0.09, 0.40], [0, 0.37, 4.09]),
);
const tailBoom = new Mesh(new CylinderGeometry(0.18, 0.50, 3.55, 10).rotateX(Math.PI / 2), olive);
tailBoom.name = 'Tapered tail boom';
tailBoom.position.set(0, 0.12, 3.0);
helicopter.add(tailBoom);
for (const side of [-1, 1]) {
  const x = side * 0.92;
  helicopter.add(tube('Landing skid', [[x, -1.14, 1.30], [x, -1.14, -1.64], [x, -0.94, -2.06]], 0.083, charcoal));
  for (const z of [-1.23, 0.94]) {
    helicopter.add(tube('Skid support', [[side * 0.55, -0.61, z], [side * 0.80, -0.91, z], [x, -1.13, z]], 0.071, charcoal));
  }
}
const mast = new Mesh(new CylinderGeometry(0.15, 0.21, 0.42, 8), charcoal);
mast.name = 'Rotor mast';
mast.position.set(0, 1.20, 0.20);
helicopter.add(mast);
const rotor = new Group();
rotor.name = 'Main rotor';
rotor.position.set(0, 1.43, 0.20);
rotor.add(hull('Rotor hub', charcoal, [0.29, 0.11, 0.29], [0, 0, 0]));
const blade = new BoxGeometry(4.3, 0.048, 0.23);
const tip = new BoxGeometry(0.44, 0.050, 0.235);
for (let i = 0; i < 4; i++) {
  const arm = new Group();
  arm.rotation.y = i * Math.PI / 2;
  const panel = new Mesh(blade, charcoal);
  panel.position.x = 2.36;
  const stripe = new Mesh(tip, gold);
  stripe.position.x = 4.39;
  arm.add(panel, stripe);
  rotor.add(arm);
}
helicopter.add(rotor);
const tailRotor = new Mesh(new BoxGeometry(0.075, 1.62, 0.11), charcoal);
tailRotor.name = 'Tail rotor';
tailRotor.position.set(-0.24, 0.62, 4.87);
helicopter.add(tailRotor);

export const helicopterCabin = new Group();
helicopterCabin.name = 'Helicopter cabin trim';
for (const side of [-1, 1]) {
  helicopterCabin.add(tube('Lower windscreen frame', [
    [side * 0.67, -0.29, -0.99], [side * 0.66, -0.53, -0.91], [side * 0.55, -0.68, -0.72],
    [side * 0.35, -0.69, -0.54],
  ], 0.024, olive));
}
helicopterCabin.add(tube('Overhead windscreen frame', [[-0.38, 0.48, -0.80], [0, 0.55, -0.76],
  [0.38, 0.48, -0.80]], 0.027, olive));
