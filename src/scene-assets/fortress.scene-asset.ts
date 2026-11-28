import {
  BoxGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshLambertMaterial, Object3D, Shape, SphereGeometry,
} from '@iwsdk/core';
import { aircraftDefinitions } from '../shared/aircraft.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import {
  bulkhead, cabin, cabinMaterials, cabinShell, canopyFrame, crewSeat, deck, ellipsoidHull, insideEllipsoid, inView, Kit, ribs,
  slab, tube, type Eye,
} from './cabin.ts';

const slate = new MeshLambertMaterial({ color: 0x496c76 });
const dark = new MeshLambertMaterial({ color: 0x29363a });
const teal = new MeshLambertMaterial({ color: 0x78c2c2 });
const cream = new MeshLambertMaterial({ color: 0xe0c48f });
const gunMetal = new MeshLambertMaterial({ color: 0x3b4446 });
const sphere = new SphereGeometry(1, 18, 10);

const fuselageScale: Vec3 = [1.55, 1.28, 6.9];
// A glazed nose: the pilot sees forward and down through it, and over the short solid nose cap.
const glazing = { position: [0, 0.70, -4.7] as Vec3, scale: [1.18, 0.66, 2.05] as Vec3 };

export const fortress = new Group();
fortress.name = 'Portside Gunship';
const fuselage = new Mesh(sphere, slate);
fuselage.name = 'Broad cargo fuselage';
fuselage.scale.set(...fuselageScale);
const nose = new Mesh(sphere, teal);
nose.name = 'Forward cockpit glazing';
nose.scale.set(...glazing.scale);
nose.position.set(...glazing.position);
cabinShell(fortress, fuselage, nose);

const planform = new Shape();
planform.moveTo(-10.1, -0.95);
planform.lineTo(-9.7, 0.82);
planform.lineTo(-2.9, 1.91);
planform.lineTo(2.9, 1.91);
planform.lineTo(9.7, 0.82);
planform.lineTo(10.1, -0.95);
planform.lineTo(3.1, -1.66);
planform.lineTo(-3.1, -1.66);
planform.closePath();
const wings = new Mesh(new ExtrudeGeometry(planform, {
  depth: 0.17, bevelSize: 0.15, bevelThickness: 0.10, bevelSegments: 1,
}).rotateX(-Math.PI / 2), slate);
wings.name = 'Tapered main wings';
wings.position.y = -0.33;
fortress.add(wings);

for (const side of [-1, 1]) {
  const engine = new Mesh(sphere, slate);
  engine.name = 'Engine nacelle';
  engine.scale.set(0.68, 0.65, 1.94);
  engine.position.set(side * 4.55, -0.25, -0.2);
  fortress.add(engine);
  const intake = new Mesh(new CylinderGeometry(0.32, 0.42, 0.19, 12).rotateX(Math.PI / 2), dark);
  intake.name = 'Engine intake';
  intake.position.set(side * 4.55, -0.25, -1.92);
  fortress.add(intake);
  const tip = new Mesh(sphere, cream);
  tip.name = 'Wingtip';
  tip.scale.set(0.50, 0.11, 0.61);
  tip.position.set(side * 9.87, -0.18, 0.1);
  fortress.add(tip);
}
const tail = new Mesh(sphere, slate);
tail.name = 'Tailplane';
tail.scale.set(3.25, 0.16, 0.91);
tail.position.set(0, 0.07, 5.06);
fortress.add(tail);
const fin = new Mesh(sphere, slate);
fin.name = 'Tail fin';
fin.scale.set(0.18, 1.50, 0.94);
fin.position.set(0, 0.73, 5.36);
fin.rotation.x = 0.31;
fortress.add(fin);

// The cabin seen from either seat. It is open from the glazed nose back past the port gunner's window, so the
// crew can see each other.
const definition = aircraftDefinitions.fortress;
const [pilotStation, gunnerStation] = definition.stations;
const pilot: Eye = { position: pilotStation.eye, heading: pilotStation.heading };
const gunner: Eye = { position: gunnerStation.eye, heading: gunnerStation.heading };
const hull = ellipsoidHull(fuselageScale);
const glazingHull = ellipsoidHull(glazing.scale, glazing.position);
/** The port window as the gunner sees it: 124° wide, from 30° below eye level to 40° above. */
const window = (p: Parameters<typeof inView>[1]) => inView(gunner, p, [-62, 62], [-30, 40]);
const open = (p: Parameters<typeof inView>[1]) => insideEllipsoid(p, glazing.position, glazing.scale) || window(p);
const pilotFloor = pilot.position[1] - 1.04;
const gunnerFloor = gunner.position[1] - 1.12;
// The wing passes through the cabin between the seats, like a spar box; its trailing edge is at z 1.81.
const wingBack = 1.83;
const kit = new Kit();
crewSeat(kit, pilot, pilotFloor);
crewSeat(kit, gunner, gunnerFloor);
kit.add(deck(hull, pilotFloor, -5.4, -1.95), cabinMaterials.floor);
kit.add(deck(hull, gunnerFloor, wingBack, 4.05), cabinMaterials.floor);
ribs(kit, hull, open, [-2.75, -2.0, -1.25, -0.5, 0.25, 1.0, 3.75], 0.03, gunnerFloor);
for (const z of [-3.05]) {
  const hoop = canopyFrame(glazingHull, hull, z, 0.022);
  if (hoop) kit.add(hoop, cabinMaterials.frame);
}
for (const side of [-1, 1]) {
  // Side consoles beside the pilot, below the sill.
  kit.add(slab(0.16, 0.62, 0.28, 0.04, 0.02), cabinMaterials.structure,
    [side * 0.42, pilot.position[1] - 0.62, pilot.position[2] - 0.08], [Math.PI / 2, 0, 0]);
}
// The window sill and the gun's pintle post. The gun itself is the `portGun` turret model.
const mount = definition.aimMount;
const sill = 0.15;
kit.add(new BoxGeometry(0.20, 0.05, 2.4), cabinMaterials.structure, [mount.position[0] + 0.03, sill, mount.position[2]]);
kit.add(new CylinderGeometry(0.03, 0.045, mount.position[1] - sill - 0.08, 10), cabinMaterials.metal,
  [mount.position[0], (mount.position[1] - 0.08 + sill) / 2, mount.position[2]]);
// Ammunition boxes on the floor, below and aft of the gun.
kit.add(new BoxGeometry(0.34, 0.26, 0.24), gunMetal, [mount.position[0] + 0.32, gunnerFloor + 0.13, mount.position[2] + 0.66]);
kit.add(new BoxGeometry(0.34, 0.26, 0.24), gunMetal, [mount.position[0] + 0.32, gunnerFloor + 0.13, mount.position[2] + 0.92]);
// The cabin ends at a bulkhead ahead of the tailplane and fin roots, so they never show inside it.
kit.add(bulkhead(hull, 4.05), cabinMaterials.structure);
cabin(fortress, hull, open, slate, kit, 96, 64);

/**
 * The twin gun on the port window pintle, after paired flexible guns on a waist mount. Origin at the pivot,
 * barrels along -Z. It is built from the aim mount, so each barrel tip (a `Muzzle` marker) is exactly where the
 * server starts that barrel's shots.
 */
export const portGun = new Group();
portGun.name = 'Port window gun';
const yoke = new Mesh(new CylinderGeometry(0.04, 0.04, 0.07, 12), gunMetal);
yoke.name = 'Pintle head';
yoke.position.y = -0.075;
portGun.add(yoke);
const swivel = new Group();
swivel.name = 'Turret swivel';
portGun.add(swivel);
const reach = mount.muzzle ?? 0.67;
const spacing = mount.muzzleOffset ?? 0.085;
const jacket = 0.44;
const gun = new Kit();
// The cradle joins both receivers at the pivot.
gun.add(new BoxGeometry(spacing * 2, 0.035, 0.08), gunMetal, [0, -0.045, 0]);
gun.add(new BoxGeometry(0.03, 0.05, 0.05), gunMetal, [0, -0.06, 0]);
for (const side of [-1, 1]) {
  const x = side * spacing;
  gun.add(new BoxGeometry(0.06, 0.075, 0.30), gunMetal, [x, 0, 0.03]);
  // Perforated cooling jacket, then the bare barrel and a flash hider at the tip.
  gun.add(new CylinderGeometry(0.026, 0.026, jacket, 12).rotateX(Math.PI / 2), cabinMaterials.metal, [x, 0, -0.12 - jacket / 2]);
  gun.add(new CylinderGeometry(0.013, 0.013, reach - jacket - 0.16, 8).rotateX(Math.PI / 2), gunMetal,
    [x, 0, -(reach + jacket + 0.08) / 2]);
  gun.add(new CylinderGeometry(0.02, 0.017, 0.05, 8).rotateX(Math.PI / 2), gunMetal, [x, 0, -reach + 0.025]);
  // Spade grip.
  gun.add(tube([[x, -0.01, 0.18], [x * 1.25, -0.04, 0.24], [x * 1.3, -0.10, 0.25]], 0.016, 8), cabinMaterials.upholstery);
  const tip = new Object3D();
  tip.name = 'Muzzle';
  tip.position.set(x, 0, -reach);
  swivel.add(tip);
}
gun.add(new BoxGeometry(0.07, 0.11, 0.16), cream, [-spacing - 0.07, -0.01, 0.0]);
gun.add(new BoxGeometry(0.035, 0.045, 0.035), gunMetal, [0, 0.06, -0.12]);
gun.build(swivel);

export const convoyTruck = new Group();
convoyTruck.name = 'Friendly convoy hauler';
const bed = new Mesh(new BoxGeometry(4.35, 1.3, 7.6), dark);
bed.position.y = 1.38;
const cargo = new Mesh(new BoxGeometry(3.95, 2.12, 4.65), teal);
cargo.position.set(0, 2.72, 1.20);
const cab = new Mesh(new BoxGeometry(3.6, 2.05, 2.26), slate);
cab.position.set(0, 2.64, -2.44);
const glass = new Mesh(new BoxGeometry(2.92, 0.55, 0.1), cream);
glass.position.set(0, 3.14, -3.60);
convoyTruck.add(bed, cargo, cab, glass);
const wheel = new CylinderGeometry(1.09, 1.09, 0.74, 9).rotateZ(Math.PI / 2);
for (const x of [-2.04, 2.04]) for (const z of [-2.53, 2.55]) {
  const tyre = new Mesh(wheel, dark);
  tyre.position.set(x, 1.09, z);
  convoyTruck.add(tyre);
}
