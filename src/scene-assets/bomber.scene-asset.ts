import {
  BoxGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshLambertMaterial, Shape, SphereGeometry,
} from '@iwsdk/core';
import { aircraftDefinitions } from '../shared/aircraft.ts';
import { pilotGun } from './geometry.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import {
  bulkhead, cabin, cabinMaterials, cabinShell, canopyFrame, crewSeat, deck, ellipsoidHull, insideEllipsoid, Kit, slab,
  type Eye,
} from './cabin.ts';

const paint = new MeshLambertMaterial({ color: 0x626951 });
const trim = new MeshLambertMaterial({ color: 0xbdb18c });
const glass = new MeshLambertMaterial({ color: 0x779da4 });
const dark = new MeshLambertMaterial({ color: 0x3a4242 });
const amber = new MeshLambertMaterial({ color: 0xc6794a });
const silver = new MeshLambertMaterial({ color: 0xafada2 });
const sphere = new SphereGeometry(1, 16, 10);

function ellipsoid(parent: Group, name: string, surface: MeshLambertMaterial,
  scale: [number, number, number], position: [number, number, number]) {
  const mesh = new Mesh(sphere, surface);
  mesh.name = name;
  mesh.scale.set(...scale);
  mesh.position.set(...position);
  parent.add(mesh);
  return mesh;
}

export const bomber = new Group();
bomber.name = 'Lantern Bomber';
const fuselageScale: Vec3 = [1.68, 1.38, 7.75];
// Tall enough for the pilot's head, who sits high enough to see over the nose.
const glazing = { position: [0, 1.12, -3.77] as Vec3, scale: [1.15, 0.60, 1.70] as Vec3 };
cabinShell(bomber, ellipsoid(bomber, 'Tapered fuselage', paint, fuselageScale, [0, 0, 0]),
  ellipsoid(bomber, 'Raised cockpit glazing', glass, glazing.scale, glazing.position));
ellipsoid(bomber, 'Glazed nose', glass, [0.79, 0.72, 1.32], [0, 0, -6.53]);
// The pilot's gun fires from the low point of the glazed nose.
pilotGun(bomber, aircraftDefinitions.bomber.weaponMounts.gun.position, 0.6);
ellipsoid(bomber, 'Rear turret fairing', dark, [0.62, 0.50, 0.91], [0, 0.28, 6.58]);

const wing = new Shape();
wing.moveTo(-12, -0.75); wing.lineTo(-11.8, 0.58); wing.lineTo(-4.2, 1.9);
wing.lineTo(4.2, 1.9); wing.lineTo(11.8, 0.58); wing.lineTo(12, -0.75);
wing.lineTo(3.30, -1.6); wing.lineTo(-3.30, -1.6); wing.closePath();
const main = new Mesh(new ExtrudeGeometry(wing, {
  depth: 0.26, bevelSize: 0.19, bevelThickness: 0.12, bevelSegments: 1,
}).rotateX(-Math.PI / 2), paint);
main.position.y = -0.36;
main.name = 'Main wings';
bomber.add(main);
ellipsoid(bomber, 'Tailplane', paint, [4.12, 0.19, 1.00], [0, 0.44, 5.50]);

const engineFace = new CylinderGeometry(0.51, 0.54, 0.16, 12).rotateX(Math.PI / 2);
const blade = new BoxGeometry(0.135, 1.63, 0.065);
for (const side of [-1, 1]) {
  const fin = ellipsoid(bomber, 'Twin tail fin', paint, [0.22, 1.42, 1.08], [side * 2.82, 1.08, 5.54]);
  fin.rotation.x = 0.18;
  for (const span of [3.58, 6.59]) {
    const x = side * span;
    ellipsoid(bomber, 'Engine nacelle', paint, [0.64, 0.63, 1.58], [x, -0.36, -0.54]);
    const intake = new Mesh(engineFace, dark);
    intake.position.set(x, -0.36, -1.83);
    bomber.add(intake);
    const propeller = new Group();
    propeller.name = 'Propeller';
    propeller.position.set(x, -0.36, -2.01);
    for (const angle of [0.4, 1.97]) {
      const part = new Mesh(blade, trim);
      part.rotation.z = angle;
      propeller.add(part);
    }
    bomber.add(propeller);
  }
}

// Fixed tricycle gear. Its wheels touch the ground 2.45 m below the origin (the bomber's `gearHeight`), which keeps
// the belly ball turret clear of the runway.
const strut = new CylinderGeometry(0.08, 0.1, 1, 8);
const wheel = new CylinderGeometry(1, 1, 1, 16).rotateZ(Math.PI / 2);
function gearLeg(name: string, x: number, z: number, top: number, radius: number, width: number) {
  const axle = -2.45 + radius;
  const leg = new Mesh(strut, silver);
  leg.name = `${name} strut`;
  leg.scale.y = top - axle;
  leg.position.set(x, (top + axle) / 2, z);
  bomber.add(leg);
  const tyre = new Mesh(wheel, dark);
  tyre.name = `${name} wheel`;
  tyre.scale.set(width, radius, radius);
  tyre.position.set(x, axle, z);
  bomber.add(tyre);
}
for (const side of [-1, 1]) gearLeg(side < 0 ? 'Left main gear' : 'Right main gear', side * 3.58, -0.3, -0.85, 0.55, 0.32);
gearLeg('Nose gear', 0, -4.6, -1.0, 0.32, 0.2);

// The pilot's cockpit under the raised glazing. The belly ball is sealed off and keeps the whole exterior.
const pilotStation = aircraftDefinitions.bomber.stations[0];
const pilot: Eye = { position: pilotStation.eye, heading: pilotStation.heading };
const hull = ellipsoidHull(fuselageScale);
const back = pilot.position[2] + 0.7;
const floor = pilot.position[1] - 1.1;
const kit = new Kit();
crewSeat(kit, pilot, floor);
kit.add(deck(hull, floor, -5.6, back), cabinMaterials.floor);
kit.add(bulkhead(hull, back), cabinMaterials.structure);
const hoop = canopyFrame(ellipsoidHull(glazing.scale, glazing.position), hull, back + 0.03, 0.026);
if (hoop) kit.add(hoop, cabinMaterials.frame);
for (const side of [-1, 1]) {
  kit.add(slab(0.18, 0.70, 0.30, 0.04, 0.02), cabinMaterials.structure,
    [side * 0.46, pilot.position[1] - 0.62, pilot.position[2] - 0.10], [Math.PI / 2, 0, 0]);
}
cabin(bomber, hull, (p) => insideEllipsoid(p, glazing.position, glazing.scale) && p.z < back, paint, kit, 96, 64);

export const defenseDrone = new Group();
defenseDrone.name = 'Kite drone';
ellipsoid(defenseDrone, 'Drone body', dark, [2.06, 0.97, 3.50], [0, 0, 0]);
ellipsoid(defenseDrone, 'Sensor dome', amber, [1.41, 0.58, 1.82], [0, 0.58, -0.84]);
for (const side of [-1, 1]) {
  const brace = ellipsoid(defenseDrone, 'Swept wing', silver, [4.1, 0.22, 0.91], [side * 2.95, 0, 0.52]);
  brace.rotation.y = side * 0.36;
  ellipsoid(defenseDrone, 'Wingtip pod', amber, [0.53, 0.48, 0.93], [side * 6.12, 0, 1.84]);
}
