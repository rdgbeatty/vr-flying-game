import {
  BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, Group, Mesh, Object3D,
} from '@iwsdk/core';
import { airframeMaterial, skin } from '../look/airframe-material.ts';
import {
  canopyBars, canopyPane, landingGear, lathe, nacelle, ovalHull, pilotFigure, pipe, propellerDisc, radialEngine, roundedRibs,
  Skins, uprightFin, wingPair, type Rib,
} from './airframe.ts';
import { aircraftDefinitions } from '../shared/aircraft.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import {
  bulkhead, cabin, cabinMaterials, cabinShell, canopyFrame, crewSeat, deck, ellipsoidHull, insideEllipsoid, inView, Kit, ribs,
  slab, tube, type Eye,
} from './cabin.ts';
import { PaintMaterial } from '../look/paint-material.ts';

const paint = airframeMaterial('gunship');
const slate = new PaintMaterial({ color: 0x3d5c4c });
const dark = new PaintMaterial({ color: 0x29363a });
const teal = new PaintMaterial({ color: 0x78c2c2 });
const cream = new PaintMaterial({ color: 0xe0c48f });
const gunMetal = new PaintMaterial({ color: 0x3b4446 });

// The fuselage runs from z -6.9 at the nose to 7.3 at the tail, long enough that the gun station sits well aft
// of the wing.
const fuselageScale: Vec3 = [1.55, 1.28, 7.1];
const fuselageCenter: Vec3 = [0, 0, 0.2];
// A glazed nose: the pilot sees forward and down through it, and over the short solid nose cap.
const glazing = { position: [0, 0.70, -4.7] as Vec3, scale: [1.18, 0.66, 2.05] as Vec3 };

export const fortress = new Group();
fortress.name = 'Portside Gunship';
{
  const hull = new Skins(), fittings = new Skins();
  ovalHull(hull, skin.hull, fuselageScale, fuselageCenter, -1, 1, 56, 60);
  canopyBars(fittings, glazing.position, glazing.scale, [-0.78, -0.45, -0.1, 0.25, 0.58]);
  pilotFigure(fittings, aircraftDefinitions.fortress.stations[0].eye);
  // The gunner's window, dark from outside, in a cream frame.
  const onSide = (z: number, y: number, grow: number): Vec3 => {
    const k = 1 - ((z - fuselageCenter[2]) / fuselageScale[2]) ** 2 - (y / fuselageScale[1]) ** 2;
    return [-fuselageScale[0] * Math.sqrt(Math.max(0, k)) - grow, y, z];
  };
  const [, , gunZ] = aircraftDefinitions.fortress.aimMount.position, rows = 6, columns = 14;
  const positions: number[] = [], index: number[] = [];
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= columns; j++) positions.push(...onSide(gunZ - 1.05 + j / columns * 2.1, 0.16 + i / rows * 0.68, 0.012));
  for (let i = 0; i < rows; i++) for (let j = 0; j < columns; j++) {
    const a = i * (columns + 1) + j;
    index.push(a, a + 1, a + columns + 1, a + 1, a + columns + 2, a + columns + 1);
  }
  const pane = new BufferGeometry();
  pane.setAttribute('position', new Float32BufferAttribute(positions, 3));
  pane.setIndex(index);
  pane.computeVertexNormals();
  fittings.add(pane, skin.dark);
  const rim = (t: number): Vec3 => {
    const angle = t * Math.PI * 2, k = (Math.abs(Math.cos(angle)) ** 6 + Math.abs(Math.sin(angle)) ** 6) ** (-1 / 6);
    return onSide(gunZ + Math.cos(angle) * k * 1.05, 0.50 + Math.sin(angle) * k * 0.34, 0.012);
  };
  fittings.add(pipe(Array.from({ length: 49 }, (_, i) => rim(i / 48)), 0.030, 72, 6), skin.frame);
  cabinShell(fortress, hull.mesh('Broad cargo fuselage', paint), fittings.mesh('Window frames and pilot', paint),
    canopyPane(glazing.position, glazing.scale));
}

// A high wing across the top of the fuselage, after side-firing gunships: the gunner looks and fires under it.
// The chord is short for the span, about 3.1 m at the root and 1.5 m at the tips, so the trailing edge
// (z 1.15) stays well ahead of the gun. Its area is about the flight model's 49 m².
// The underside is 1.02 m above the aircraft origin, so inside the cabin it is a ceiling over the crew.
{
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const wing = new Skins(), tail = new Skins(), fin = new Skins(), engines = new Skins();
  wingPair(wing, [0, 1.5, 3, 4.55, 6, 7.4, 8.6, 9.4, 9.85, 10.1, 10.25].map((x): Rib => {
    const round = x > 9 ? Math.sqrt(Math.max(0.03, 1 - ((x - 9) / 1.27) ** 2.2)) : 1;
    const front = x < 3 ? -2.02 : mix(-2.02, -0.90, (x - 3) / 7.2), rear = x < 3 ? 1.12 : mix(1.12, 0.66, (x - 3) / 7.2);
    return { out: x, edge: front + (rear - front) * (1 - round) * 0.45, chord: (rear - front) * round, thick: mix(0.14, 0.11, x / 10) };
  }), 1.23, 0.012);
  wingPair(tail, roundedRibs([0, 0.2, 0.4, 0.6, 0.78, 0.92, 1], 3.3, 4, (f) => ({ edge: 4.70 + 0.35 * f, chord: 1.62 - 0.5 * f, thick: 0.09 })), 0.07, 0, skin.tailplane);
  uprightFin(fin, roundedRibs([0, 0.18, 0.38, 0.58, 0.76, 0.9, 0.97, 1], 2.35, 3, (f) => ({ edge: 4.35 + 1.05 * f, chord: 2.45 - 1.2 * f, thick: 0.085 }), 0.55), 0.10);
  fortress.add(wing.mesh('Tapered main wings', paint), tail.mesh('Tailplane', paint), fin.mesh('Tail fin', paint));
  for (const side of [-1, 1]) {
    // Slung under the wing, as on a high-wing transport.
    const x = side * 4.55, y = 1.11;
    nacelle(engines, [x, y, -2.55], 0.60, 4.0);
    radialEngine(engines, [x, y, -2.30], 0.47);
    engines.add(lathe([[0, -2.98], [0.13, -2.87], [0.185, -2.68], [0.19, -2.52]], 20, 12), skin.spinner, [x, y, 0]);
    for (const wall of [-1, 1]) engines.add(pipe([[x + wall * 0.44, y - 0.30, -1.70], [x + wall * 0.55, y - 0.36, -1.45], [x + wall * 0.54, y - 0.38, -1.05]], 0.045, 6, 7), skin.exhaust);
    fortress.add(propellerDisc([x, y, -2.68], 1.42));
  }
  fortress.add(engines.mesh('Engine nacelles', paint));
  // The main legs come out of blisters low on the fuselage, as on a cargo aircraft.
  const blisters = new Skins();
  for (const side of [-1, 1]) ovalHull(blisters, skin.nacelle, [0.34, 0.34, 1.15], [side * 1.32, -0.62, 0.55], -1, 1, 20, 16);
  fortress.add(blisters.mesh('Wheel blisters', paint));
  landingGear(fortress, paint, aircraftDefinitions.fortress.aerodynamics.gearHeight, [
    { x: 1.42, z: 0.55, top: -0.70, radius: 0.42, width: 0.26 }, { x: 0, z: -4.3, top: -0.85, radius: 0.28, width: 0.18 },
  ]);
}

// The cabin seen from either seat. It is open from the glazed nose back past the port gunner's window, so the
// crew can see each other.
const definition = aircraftDefinitions.fortress;
const [pilotStation, gunnerStation] = definition.stations;
const pilot: Eye = { position: pilotStation.eye, heading: pilotStation.heading };
const gunner: Eye = { position: gunnerStation.eye, heading: gunnerStation.heading };
const hull = ellipsoidHull(fuselageScale, fuselageCenter);
const glazingHull = ellipsoidHull(glazing.scale, glazing.position);
/** The port window as the gunner sees it: 124° wide, from 30° below eye level to 40° above. */
const window = (p: Parameters<typeof inView>[1]) => inView(gunner, p, [-62, 62], [-30, 40]);
const open = (p: Parameters<typeof inView>[1]) => insideEllipsoid(p, glazing.position, glazing.scale) || window(p);
const pilotFloor = pilot.position[1] - 1.04;
const gunnerFloor = gunner.position[1] - 1.12;
// The pilot's raised deck ends at a step; one lower deck runs from there under the wing to the gun station.
const pilotDeckEnd = -1.95;
const cabinEnd = 4.45;
const kit = new Kit();
crewSeat(kit, pilot, pilotFloor);
crewSeat(kit, gunner, gunnerFloor);
kit.add(deck(hull, pilotFloor, -5.4, pilotDeckEnd), cabinMaterials.floor);
kit.add(bulkhead(hull, pilotDeckEnd, pilotFloor), cabinMaterials.structure);
kit.add(deck(hull, gunnerFloor, pilotDeckEnd, cabinEnd), cabinMaterials.floor);
ribs(kit, hull, open, [-2.75, -2.0, -1.25, -0.5, 0.25, 1.0, 4.15], 0.03, gunnerFloor);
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
kit.add(bulkhead(hull, cabinEnd), cabinMaterials.structure);
cabin(fortress, hull, open, paint, kit, 96, 64);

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
