import {
  BoxGeometry, CatmullRomCurve3, CylinderGeometry, Group, Mesh, MeshLambertMaterial, SphereGeometry,
  TubeGeometry, Vector3,
} from '@iwsdk/core';
import type { Vec3 } from '../shared/flight-math.ts';
import { aircraftDefinitions } from '../shared/aircraft.ts';
import { rocketFlight } from '../shared/weapons.ts';
import { pilotGun } from './geometry.ts';
import {
  bulkhead, cabin, cabinMaterials, cabinShell, canopyFrame, crewSeat, deck, ellipsoidHull, insideEllipsoid, Kit, slab,
  type Eye,
} from './cabin.ts';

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
const fuselage = { position: [0, 0, -0.24] as Vec3, scale: [1.13, 0.86, 2.48] as Vec3 };
// A tall bubble canopy over both seats, with the transmission behind and above their heads.
const canopy = { position: [0, 0.45, -1.0] as Vec3, scale: [1.08, 0.68, 1.40] as Vec3 };
cabinShell(helicopter, hull('Cabin fuselage', olive, fuselage.scale, fuselage.position),
  hull('Sloped canopy', glass, canopy.scale, canopy.position));
helicopter.add(
  hull('Transmission cowling', charcoal, [0.72, 0.36, 0.85], [0, 0.86, 0.45]),
  hull('Vertical tail', olive, [0.15, 0.92, 0.55], [0, 0.53, 4.81]),
  hull('Horizontal tail', olive, [1.06, 0.09, 0.40], [0, 0.37, 4.09]),
);
const tailBoom = new Mesh(new CylinderGeometry(0.18, 0.50, 3.55, 10).rotateX(Math.PI / 2), olive);
tailBoom.name = 'Tapered tail boom';
tailBoom.position.set(0, 0.12, 3.0);
helicopter.add(tailBoom);
// The pilot's chin gun, below the gunner's nose turret.
pilotGun(helicopter, aircraftDefinitions.helicopter.weaponMounts.gun.position, 0.85,
  { scale: [0.13, 0.11, 0.40], material: charcoal });
// Stub wings with a rocket pod under each tip, where the pilot's rockets leave from (ADR 64). They keep to the
// airframe's own colours, so they merge into its draw calls.
const stores = new Kit();
const { position: launch } = aircraftDefinitions.helicopter.weaponMounts.bomb;
const podLength = 1.5;
stores.add(slab(rocketFlight.spread * 2, 0.62, 0.09, 0.03, 0.012), olive, [0, launch[1] + 0.27, launch[2] + 0.85], [Math.PI / 2, 0, 0]);
for (const side of [-1, 1]) {
  const x = side * rocketFlight.spread;
  stores.add(new CylinderGeometry(0.19, 0.19, podLength, 12).rotateX(Math.PI / 2), charcoal, [x, launch[1], launch[2] + podLength / 2]);
  stores.add(new CylinderGeometry(0.19, 0.08, 0.28, 12).rotateX(Math.PI / 2), charcoal, [x, launch[1], launch[2] + podLength + 0.14]);
  // Four tube mouths in the front face, a hand's breadth ahead of it.
  for (let tube = 0; tube < 4; tube++) {
    const angle = Math.PI / 4 + tube * Math.PI / 2;
    stores.add(new CylinderGeometry(0.06, 0.06, 0.05, 8).rotateX(Math.PI / 2), olive,
      [x + Math.cos(angle) * 0.095, launch[1] + Math.sin(angle) * 0.095, launch[2] - 0.01]);
  }
}
stores.build(helicopter);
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

// Both seats share one cabin, side by side with nothing between them.
const stations = aircraftDefinitions.helicopter.stations.map((station): Eye => ({ position: station.eye, heading: station.heading }));
const cabinHull = ellipsoidHull(fuselage.scale, fuselage.position);
const back = -0.30;
const floor = stations[0].position[1] - 1.1;
const kit = new Kit();
for (const eye of stations) crewSeat(kit, eye, floor);
kit.add(deck(cabinHull, floor, -2.25, back), cabinMaterials.floor);
kit.add(bulkhead(cabinHull, back), cabinMaterials.structure);
// A low console between the seats, clear of the line between the two crew.
kit.add(slab(0.26, 0.9, 0.34, 0.05, 0.02), cabinMaterials.structure, [0, floor + 0.17, -1.3], [Math.PI / 2, 0, 0]);
const canopyHull = ellipsoidHull(canopy.scale, canopy.position);
for (const z of [-0.25]) {
  const hoop = canopyFrame(canopyHull, cabinHull, z, 0.026);
  if (hoop) kit.add(hoop, cabinMaterials.frame);
}
cabin(helicopter, cabinHull, (p) => insideEllipsoid(p, canopy.position, canopy.scale) && p.z < back, olive, kit, 72, 56);
