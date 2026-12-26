import { BoxGeometry, CylinderGeometry, Group, SphereGeometry } from '@iwsdk/core';
import { airframeMaterial, skin } from '../look/airframe-material.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import { aircraftDefinitions } from '../shared/aircraft.ts';
import { rocketFlight } from '../shared/weapons.ts';
import { lathe, muzzleMark, ovalHull, pilotFigure, pipe, roundedRibs, Skins, uprightFin, wingPair } from './airframe.ts';
import { bulkhead, cabin, cabinMaterials, cabinShell, crewSeat, deck, Kit, slab, type Eye } from './cabin.ts';
import { drawnHull, glasshouse, glazedBody, outsideSeat } from './drawn-hull.ts';

const paint = airframeMaterial('kestrel');
export const helicopter = new Group();
helicopter.name = 'Kestrel helicopter';
// One line runs from the nose over both crew and out along the boom.
const outline = drawnHull({
  width: [[-2.78, 0.72], [-2.2, 0.96], [-1.5, 1.10], [-0.7, 1.13], [0.2, 1.04], [1.1, 0.74], [2.0, 0.42], [3.2, 0.26], [5.0, 0.16]],
  top: [[-2.78, 0.30], [-2.45, 0.36], [-2.1, 0.60], [-1.6, 1.02], [-1.0, 1.26], [-0.3, 1.30], [0.5, 1.14], [1.3, 0.80], [2.2, 0.50], [3.4, 0.36], [5.0, 0.30]],
  bottom: [[-2.78, -0.42], [-2.2, -0.70], [-1.4, -0.86], [0.2, -0.84], [1.1, -0.62], [2.0, -0.30], [3.2, -0.10], [5.0, 0.0]],
  nose: [-2.78, 0.62, -0.04], tail: [5.02, 0.2, 0.15],
});
// An open bubble over both seats. Its one hoop stands beside the gunner and behind the pilot, out of both views ahead.
const house = glasshouse(outline, { sill: [[-2.7, 0.30], [-2.3, 0.20], [-1.7, 0.0], [-0.3, 0.02]], back: -0.34, hoops: [-0.84] });
{
  const hull = new Skins(), fittings = new Skins();
  const canopy = glazedBody(hull, fittings, outline, house.glass, house.frames(0.020, 0.005),
    { front: -2.5, back: -0.28, floor: -0.42, lining: skin.shell }, 110, 56);
  for (const { eye } of aircraftDefinitions.helicopter.stations) outsideSeat(fittings, eye, 0);
  // One dial panel across both seats.
  fittings.add(new BoxGeometry(1.1, 0.30, 0.16), skin.dark, [0, 0.28, -1.86], [1, 1, 1], [-0.3, 0, 0]);
  for (const { eye } of aircraftDefinitions.helicopter.stations) pilotFigure(fittings, eye, eye[0] < 0 ? 0.1 : -0.1);
  cabinShell(helicopter, hull.mesh('Cabin fuselage', paint), fittings.mesh('Canopy frame and crew', paint), canopy);

  const body = new Skins();
  // The engine cover and its exhausts, clear of the rotor above.
  ovalHull(body, skin.shell, [0.50, 0.36, 1.15], [0, 1.08, 0.78], -1, 1, 32, 22);
  for (const side of [-1, 1]) body.add(pipe([[side * 0.34, 1.10, 1.10], [side * 0.50, 1.16, 1.32], [side * 0.56, 1.18, 1.62]], 0.085, 8, 10), skin.exhaust);
  uprightFin(body, roundedRibs([0, 0.2, 0.4, 0.62, 0.8, 0.93, 1], 1.50, 3, (f) => ({ edge: 4.20 + 0.52 * f, chord: 1.05 - 0.40 * f, thick: 0.10 }), 0.6), 0.08);
  wingPair(body, roundedRibs([0, 0.3, 0.6, 0.82, 0.95, 1], 1.10, 4, (f) => ({ edge: 3.72 + 0.10 * f, chord: 0.72 - 0.14 * f, thick: 0.10 })), 0.30, 0, skin.tailplane);
  // The pilot's chin gun, below the gunner's nose turret.
  const [, gunY, gunZ] = aircraftDefinitions.helicopter.weaponMounts.gun.position;
  ovalHull(body, skin.shell, [0.15, 0.13, 0.46], [0, gunY + 0.03, gunZ + 0.95], -1, 1, 18, 12);
  body.add(new CylinderGeometry(0.028, 0.036, 0.9, 10).rotateX(Math.PI / 2), skin.dark, [0, gunY, gunZ + 0.455]);
  muzzleMark(helicopter, 'Pilot gun muzzle', [0, gunY, gunZ]);
  // Stub wings with a rocket pod under each tip, where the pilot's rockets leave from (ADR 64).
  const { position: launch } = aircraftDefinitions.helicopter.weaponMounts.bomb, podLength = 1.5;
  wingPair(body, roundedRibs([0, 0.4, 0.8, 0.95, 1], rocketFlight.spread + 0.16, 6, (f) => ({ edge: launch[2] + 0.50 + 0.10 * f, chord: 0.74 - 0.12 * f, thick: 0.13 })), launch[1] + 0.29, 0);
  for (const side of [-1, 1]) {
    const x = side * rocketFlight.spread;
    body.add(lathe([[0.17, launch[2]], [0.195, launch[2] + 0.04], [0.195, launch[2] + podLength], [0.12, launch[2] + podLength + 0.22], [0, launch[2] + podLength + 0.30]], 20, 20),
      skin.store, [x, launch[1], 0]);
    body.add(new CylinderGeometry(0.175, 0.175, 0.02, 20).rotateX(Math.PI / 2), skin.steel, [x, launch[1], launch[2] + 0.01]);
    // Four tube mouths in the front face.
    for (let tube = 0; tube < 4; tube++) {
      const angle = Math.PI / 4 + tube * Math.PI / 2;
      body.add(new CylinderGeometry(0.058, 0.058, 0.03, 12).rotateX(Math.PI / 2), skin.dark, [x + Math.cos(angle) * 0.095, launch[1] + Math.sin(angle) * 0.095, launch[2] - 0.005]);
    }
    const skid = side * 0.92;
    body.add(pipe([[skid, -1.14, 1.45], [skid, -1.14, 0], [skid, -1.14, -1.55], [skid, -1.06, -1.88], [skid, -0.90, -2.08]], 0.075, 28, 10), skin.steel);
    for (const z of [-1.23, 0.94]) body.add(pipe([[side * 0.50, -0.60, z], [side * 0.80, -0.88, z], [skid, -1.13, z]], 0.055, 10, 8), skin.frame);
  }
  body.add(new CylinderGeometry(0.10, 0.20, 0.52, 16), skin.steel, [0, 1.42, 0.20]);
  // The tail rotor, a blur beside the fin.
  body.add(new CylinderGeometry(0.06, 0.06, 0.24, 12).rotateZ(Math.PI / 2), skin.steel, [-0.17, 0.92, 4.86]);
  for (const angle of [0.5, 0.5 + Math.PI / 2]) body.add(new BoxGeometry(0.02, 1.5, 0.10), skin.dark, [-0.27, 0.92, 4.86], [1, 1, 1], [angle, 0, 0]);
  helicopter.add(body.mesh('Tail boom, skids and rocket pods', paint));

  const rotor = new Group(), blades = new Skins();
  rotor.name = 'Main rotor';
  rotor.position.set(0, 1.70, 0.20);
  blades.add(new SphereGeometry(1, 18, 10), skin.steel, [0, 0, 0], [0.24, 0.11, 0.24]);
  const root = new BoxGeometry(0.75, 0.05, 0.07), blade = new BoxGeometry(3.75, 0.028, 0.25, 4, 1, 1), tip = new BoxGeometry(0.42, 0.030, 0.252);
  for (let i = 0; i < 4; i++) {
    const angle = i * Math.PI / 2, out = (r: number): Vec3 => [Math.cos(angle) * r, 0, -Math.sin(angle) * r];
    blades.add(root, skin.steel, out(0.45), [1, 1, 1], [0, angle, 0]);
    blades.add(blade, skin.dark, out(2.30), [1, 1, 1], [0, angle, 0]);
    blades.add(tip, skin.spinner, out(4.38), [1, 1, 1], [0, angle, 0]);
  }
  rotor.add(blades.mesh('Main rotor', paint));
  helicopter.add(rotor);
}

// Both seats share one cabin, side by side with nothing between them.
const stations = aircraftDefinitions.helicopter.stations.map((station): Eye => ({ position: station.eye, heading: station.heading }));
const cabinHull = outline;
const back = -0.30;
const floor = stations[0].position[1] - 1.1;
const kit = new Kit();
for (const eye of stations) crewSeat(kit, eye, floor);
kit.add(deck(cabinHull, floor, -2.25, back), cabinMaterials.floor);
kit.add(bulkhead(cabinHull, back), cabinMaterials.structure);
// A low console between the seats, clear of the line between the two crew.
kit.add(slab(0.26, 0.9, 0.34, 0.05, 0.02), cabinMaterials.structure, [0, floor + 0.17, -1.3], [Math.PI / 2, 0, 0]);
// A cover over the ring of the gunner's turret, which comes up through the nose.
const [ringX, ringY, ringZ] = aircraftDefinitions.helicopter.aimMount.position;
kit.add(new CylinderGeometry(0.245, 0.33, 0.20, 28), cabinMaterials.structure, [ringX, ringY - 0.145, ringZ]);
for (const frame of house.frames(0.016, -0.02, 0.022)) kit.add(frame, cabinMaterials.frame);
cabin(helicopter, cabinHull, house.glass, paint, kit, 110, 56);
