import {
  BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, Group, Mesh, Object3D,
} from '@iwsdk/core';
import { airframeMaterial, skin } from '../look/airframe-material.ts';
import {
  landingGear, lathe, loft, mirrored, nacelle, ovalHull, pilotFigure, pipe, propellerDisc, radialEngine, roundedRibs,
  Skins, uprightFin, wingPair, type Rib,
} from './airframe.ts';
import { angleAtHeight, drawnHull, glasshouse, glazedBody, onHull, outsideSeat } from './drawn-hull.ts';
import { aircraftDefinitions } from '../shared/aircraft.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import {
  bulkhead, cabin, cabinMaterials, cabinShell, crewSeat, deck, inView, Kit, ribs,
  slab, tube, type Eye,
} from './cabin.ts';
import { PaintMaterial } from '../look/paint-material.ts';
import { plate } from './control-panel.scene-asset.ts';
import { cannonPlace, gunCrossbar, gunGrip, gunPad } from './window-gun.scene-asset.ts';

const paint = airframeMaterial('gunship');
const slate = new PaintMaterial({ color: 0x3d5c4c });
const dark = new PaintMaterial({ color: 0x29363a });
const teal = new PaintMaterial({ color: 0x78c2c2 });
const cream = new PaintMaterial({ color: 0xe0c48f });
const gunMetal = new PaintMaterial({ color: 0x3b4446 });

// The fuselage runs from z -6.9 at the nose to 7.3 at the tail, long enough that the gun station sits well aft
// of the wing.
const outline = drawnHull({
  width: [[-6.35, 1.06], [-5.4, 1.20], [-4.2, 1.42], [-2.5, 1.54], [1.5, 1.55], [2.7, 1.48], [4.2, 1.12], [5.8, 0.62], [7.3, 0.28]],
  top: [[-6.35, 0.36], [-5.7, 0.40], [-5.22, 0.48], [-4.75, 0.82], [-4.15, 1.36], [-3.5, 1.53], [-2.4, 1.54], [0, 1.52], [2.2, 1.38], [4.2, 1.08], [5.8, 0.82], [7.3, 0.66]],
  bottom: [[-6.35, -0.92], [-5.6, -1.06], [-4.6, -1.22], [-2.5, -1.30], [1.6, -1.30], [3.1, -1.14], [4.6, -0.66], [6, -0.10], [7.3, 0.26]],
  nose: [-6.35, 1.15, -0.26], tail: [7.3, 0.5, 0.46],
});
const house = glasshouse(outline, { sill: [[-6.3, 0.46], [-5, 0.46], [-3.6, 0.46], [-2.3, 0.50]], back: -2.5, hoops: [-4.12, -3.3], posts: [[0.50, -4.12]] });

export const fortress = new Group();
fortress.name = 'Portside Gunship';
{
  const hull = new Skins(), fittings = new Skins();
  const canopy = glazedBody(hull, fittings, outline, house.glass, house.frames(0.022, 0.006), { front: -5.3, back: -2.3, floor: -0.05 });
  outsideSeat(fittings, aircraftDefinitions.fortress.stations[0].eye);
  // Portholes down the hold, on both sides.
  for (const side of [-1, 1]) for (const z of side < 0 ? [-1.5, -0.55, 0.4] : [-1.5, -0.55, 0.4, 1.9, 2.85]) {
    const ring = Array.from({ length: 25 }, (_, i): Vec3 => {
      const t = i / 24 * Math.PI * 2, y = 0.42 + Math.sin(t) * 0.19;
      return onHull(outline, side * angleAtHeight(outline, y, z + Math.cos(t) * 0.19), z + Math.cos(t) * 0.19, 0.008);
    });
    const [cx, cy, cz] = onHull(outline, side * angleAtHeight(outline, 0.42, z), z, 0.012), disc: number[] = [];
    for (let i = 0; i < 24; i++) disc.push(cx, cy, cz, ...(side > 0 ? [...ring[i + 1], ...ring[i]] : [...ring[i], ...ring[i + 1]]));
    const face = new BufferGeometry();
    face.setAttribute('position', new Float32BufferAttribute(disc, 3));
    face.computeVertexNormals();
    fittings.add(face, skin.dark).add(pipe(ring, 0.022, 30, 6), skin.frame);
  }
  pilotFigure(fittings, aircraftDefinitions.fortress.stations[0].eye);
  // The gunner's window, dark from outside, in a cream frame.
  const onSide = (z: number, y: number, grow: number) => onHull(outline, -angleAtHeight(outline, y, z), z, grow);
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
  cabinShell(fortress, hull.mesh('Broad cargo fuselage', paint), fittings.mesh('Window frames and pilot', paint), canopy);
}

// A gull wing on the shoulders of the hull, after side-firing gunships: the gunner looks and fires under it, and the
// bend lifts it out of more of that view. The chord is short for the span, about 3.1 m past the root and 1.5 m at the
// tips, so the trailing edge stays well ahead of the gun. Its area is about the flight model's 49 m².
// Inside the cabin the root is a ceiling over the crew.
{
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const wing = new Skins(), tail = new Skins(), fin = new Skins(), engines = new Skins();
  /** The wing bends up from the shoulders of the hull to the engines, then runs nearly level. */
  const height = (x: number) => { const t = Math.max(0, Math.min(1, (x - 1) / 2.9)); return 1.18 + 0.78 * t * t * (3 - 2 * t) + 0.008 * x; };
  // The root is longer and thicker, so the wing grows out of the hull.
  const ribs = [0, 1.1, 1.3, 1.55, 1.85, 2.2, 2.6, 2.9, 3.2, 3.6, 4, 4.55, 6, 7.4, 8.6, 9.4, 9.85, 10.1, 10.25].map((x): Rib => {
    const root = Math.max(0, 1 - Math.max(0, x - 1.1) / 1.5) ** 2, round = x > 9 ? Math.sqrt(Math.max(0.03, 1 - ((x - 9) / 1.27) ** 2.2)) : 1;
    const t = Math.max(0, (x - 3) / 7.2), front = mix(-2.02, -0.90, t) - 0.55 * root, chord = mix(1.12, 0.66, t) + 0.70 * root - front;
    return { out: x, edge: front + chord * (1 - round) * 0.45, chord: chord * round, thick: mix(0.14, 0.11, x / 10) - 0.018 * root };
  });
  wing.add(loft(ribs, (out, up, z) => [out, height(out) + up, z]), skin.wing);
  wing.add(mirrored(loft(ribs, (out, up, z) => [-out, height(out) + up, z])), skin.wing);
  wingPair(tail, roundedRibs([0, 0.2, 0.4, 0.6, 0.78, 0.92, 1], 3.3, 4, (f) => ({ edge: 5.0 + 0.40 * f, chord: 1.72 - 0.55 * f, thick: 0.09 })), 0.52, 0.02, skin.tailplane);
  uprightFin(fin, roundedRibs([0, 0.06, 0.12, 0.18, 0.26, 0.38, 0.58, 0.76, 0.9, 0.97, 1], 2.75, 3, (f) => {
    // A long fillet runs forward from the fin along the back.
    const fillet = 1.7 * Math.max(0, 1 - f / 0.28) ** 2;
    return { edge: 4.75 + 1.05 * f - fillet, chord: 2.35 - 1.15 * f + fillet, thick: 0.085 };
  }, 0.55), 0.70);
  fortress.add(wing.mesh('Tapered main wings', paint), tail.mesh('Tailplane', paint), fin.mesh('Tail fin', paint));
  for (const side of [-1, 1]) {
    // At the top of the bend.
    const x = side * 3.9, y = height(3.9) - 0.13;
    nacelle(engines, [x, y, -2.55], 0.60, 4.0);
    radialEngine(engines, [x, y, -2.30], 0.47);
    engines.add(lathe([[0, -2.98], [0.13, -2.87], [0.185, -2.68], [0.19, -2.52]], 20, 12), skin.spinner, [x, y, 0]);
    for (const wall of [-1, 1]) engines.add(pipe([[x + wall * 0.44, y - 0.30, -1.70], [x + wall * 0.55, y - 0.36, -1.45], [x + wall * 0.54, y - 0.38, -1.05]], 0.045, 6, 7), skin.exhaust);
    fortress.add(propellerDisc([x, y, -2.68], 1.42));
  }
  fortress.add(engines.mesh('Engine nacelles', paint));
  // The main legs come out of blisters low on the fuselage, as on a cargo aircraft.
  const blisters = new Skins();
  for (const side of [-1, 1]) ovalHull(blisters, skin.cheek, [0.36, 0.40, 1.55], [side * 1.30, -0.68, 0.55], -1, 1, 24, 20);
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
const hull = outline;
/** The port window as the gunner sees it: 124° wide, from 30° below eye level to 40° above. */
const window = (p: Parameters<typeof inView>[1]) => inView(gunner, p, [-62, 62], [-30, 40]);
const open = (p: Parameters<typeof inView>[1]) => house.glass(p) || window(p);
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
for (const frame of house.frames(0.018, -0.02, 0.022)) kit.add(frame, cabinMaterials.frame);
for (const side of [-1, 1]) {
  // Side consoles beside the pilot, below the sill.
  kit.add(slab(0.16, 0.62, 0.28, 0.04, 0.02), cabinMaterials.structure,
    [side * 0.42, pilot.position[1] - 0.62, pilot.position[2] - 0.08], [Math.PI / 2, 0, 0]);
}
// The window sill and the gun's pintle post. The gun itself is the `portGun` turret model.
const mount = definition.aimMount;
const sill = 0.15;
// It is cut back round the gun, so the grips swing over it, and narrow, so the laser scope's screen comes up past it.
for (const end of [-1, 1]) kit.add(new BoxGeometry(0.12, 0.05, 0.80), cabinMaterials.structure, [mount.position[0] - 0.01, sill, mount.position[2] + end * 0.80]);
kit.add(new BoxGeometry(0.05, 0.05, 0.84), cabinMaterials.structure, [mount.position[0] - 0.045, sill, mount.position[2]]);
kit.add(new CylinderGeometry(0.03, 0.045, mount.position[1] - sill - 0.08, 10), cabinMaterials.metal,
  [mount.position[0], (mount.position[1] - 0.08 + sill) / 2, mount.position[2]]);
// Ammunition boxes on the floor, aft of the gun and clear of the laser scope's box on either side of the seat.
kit.add(new BoxGeometry(0.34, 0.26, 0.24), gunMetal, [mount.position[0] + 0.32, gunnerFloor + 0.13, mount.position[2] + 1.00]);
kit.add(new BoxGeometry(0.34, 0.26, 0.24), gunMetal, [mount.position[0] + 0.32, gunnerFloor + 0.13, mount.position[2] + 1.26]);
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
  const tip = new Object3D();
  tip.name = 'Muzzle';
  tip.position.set(x, 0, -reach);
  swivel.add(tip);
}
gun.add(new BoxGeometry(0.07, 0.11, 0.16), cream, [-spacing - 0.07, -0.01, 0.0]);
gun.add(new BoxGeometry(0.035, 0.045, 0.035), gunMetal, [0, 0.06, -0.12]);
// The gunner holds it by two grips on a bar across the back. The pads are a little thinner than the ones in the gunner's own
// cockpit (`window-gun.scene-asset.ts`), which cover them.
gun.add(tube(gunCrossbar, 0.011, 40, 10), cabinMaterials.metal);
for (const side of [-1, 1]) gun.add(tube(gunPad, 0.0165, 12, 10), cabinMaterials.upholstery, [side * gunGrip[0], gunGrip[1], gunGrip[2]], [0.10, 0, side * 0.04]);
// The cannon, square and slotted, on the right of the guns.
{
  const { x, y } = cannonPlace;
  gun.add(plate(0.098, 0.098, 0.32, 0.016), gunMetal, [x, y, 0.225]);
  gun.add(plate(0.078, 0.078, 0.36, 0.014), cabinMaterials.metal, [x, y, -0.095]);
  for (let i = 0; i < 5; i++) for (const side of [-1, 1]) {
    gun.add(new BoxGeometry(0.004, 0.030, 0.034), gunMetal, [x + side * 0.0385, y, -0.15 - i * 0.062]);
    gun.add(new BoxGeometry(0.030, 0.004, 0.034), gunMetal, [x, y + 0.0385, -0.15 - i * 0.062]);
  }
  gun.add(plate(0.050, 0.050, 0.20, 0.010), gunMetal, [x, y, -0.45]);
  gun.add(plate(0.086, 0.062, 0.095, 0.010), cabinMaterials.metal, [x, y, -0.6325]);
  for (const z of [-0.660, -0.697]) gun.add(new BoxGeometry(0.090, 0.030, 0.014), gunMetal, [x, y, z]);
  for (const [z, height, depth] of [[0, 0.030, 0.070], [-0.13, 0.024, 0.040]] as const) gun.add(new BoxGeometry(0.115, height, depth), cabinMaterials.metal, [0.125, -0.033, z]);
}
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
