import { CylinderGeometry, Group, Mesh, SphereGeometry } from '@iwsdk/core';
import { airframeMaterial, canopyGlass, skin } from '../look/airframe-material.ts';
import { PaintMaterial } from '../look/paint-material.ts';
import { aircraftDefinitions } from '../shared/aircraft.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import {
  canopyBars, canopyPane, gearLegs, lathe, muzzleMark, nacelle, ovalHull, pilotFigure, pipe, propellerDisc, radialEngine,
  roundedRibs, Skins, uprightFin, wingPair, type Rib,
} from './airframe.ts';
import {
  bulkhead, cabin, cabinMaterials, cabinShell, canopyFrame, crewSeat, deck, ellipsoidHull, insideEllipsoid, Kit, slab,
  type Eye,
} from './cabin.ts';

// The Lantern: four radial engines, a glazed nose, twin fins, and a gunner's ball under the belly.

const paint = airframeMaterial('bomber');
export const bomber = new Group();
bomber.name = 'Lantern Bomber';
const fuselageScale: Vec3 = [1.68, 1.38, 7.75];
// Tall enough for the pilot's head, who sits high enough to see over the nose.
const glazing = { position: [0, 1.12, -3.77] as Vec3, scale: [1.15, 0.60, 1.70] as Vec3 };
const pilotStation = aircraftDefinitions.bomber.stations[0];
/** The nose ahead of here is glass. */
const noseEnd = -6.55;
{
  const hull = new Skins(), fittings = new Skins();
  ovalHull(hull, skin.hull, fuselageScale, [0, 0, 0], noseEnd / fuselageScale[2], 1, 56, 52);
  canopyBars(fittings, glazing.position, glazing.scale, [-0.72, -0.36, 0, 0.36, 0.72]);
  pilotFigure(fittings, pilotStation.eye);
  cabinShell(bomber, hull.mesh('Tapered fuselage', paint), fittings.mesh('Cockpit frame and pilot', paint),
    canopyPane(glazing.position, glazing.scale));

  // The nose: a glass cap in a cage of frames, with a dark cabin behind it.
  const nose = new Skins(), share = Math.sqrt(1 - (noseEnd / fuselageScale[2]) ** 2);
  const cap: Vec3 = [fuselageScale[0] * share, fuselageScale[1] * share, fuselageScale[2] + noseEnd];
  const glass = new Mesh(new SphereGeometry(1, 36, 12, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2), canopyGlass);
  glass.name = 'Glazed nose';
  glass.scale.set(...cap);
  glass.position.z = noseEnd;
  glass.renderOrder = 6;
  bomber.add(glass);
  const arc = (count: number, at: (t: number) => Vec3) => Array.from({ length: count + 1 }, (_, i) => at(i / count));
  for (const forward of [0, 0.5, 0.82]) {
    const reach = Math.sqrt(1 - forward * forward) * 1.004;
    nose.add(pipe(arc(40, (t) => [Math.sin(t * Math.PI * 2) * cap[0] * reach, Math.cos(t * Math.PI * 2) * cap[1] * reach, noseEnd - forward * cap[2]]),
      forward ? 0.016 : 0.034, 60, 6), skin.frame);
  }
  for (let i = 0; i < 4; i++) {
    const angle = i / 4 * Math.PI, x = Math.cos(angle) * cap[0], y = Math.sin(angle) * cap[1];
    nose.add(pipe(arc(24, (t) => [Math.cos(t * Math.PI) * x, Math.cos(t * Math.PI) * y, noseEnd - Math.sin(t * Math.PI) * cap[2] * 1.004]), 0.014, 36, 5), skin.frame);
  }
  nose.add(new CylinderGeometry(1, 1, 0.02, 36).rotateX(Math.PI / 2), skin.dark, [0, 0, noseEnd + 0.04], [cap[0] * 0.98, cap[1] * 0.98, 1]);
  // The pilot's gun fires from the low point of the glazed nose.
  const [gunX, gunY, gunZ] = aircraftDefinitions.bomber.weaponMounts.gun.position;
  nose.add(new CylinderGeometry(0.030, 0.038, 0.9, 10).rotateX(Math.PI / 2), skin.dark, [gunX, gunY, gunZ + 0.455]);
  nose.add(new SphereGeometry(0.11, 16, 10), skin.shell, [gunX, gunY, -7.55]);
  muzzleMark(bomber, 'Pilot gun muzzle', [gunX, gunY, gunZ]);
  // A tail cone, an aerial and its wire.
  ovalHull(nose, skin.nacelle, [0.60, 0.50, 0.92], [0, 0.26, 6.58], -0.4, 1, 28, 14);
  nose.add(new CylinderGeometry(0.014, 0.024, 0.7, 6), skin.steel, [0, 1.58, -0.6]);
  for (const side of [-1, 1]) nose.add(pipe([[0, 1.9, -0.6], [side * 1.4, 2.05, 2.6], [side * 2.82, 2.34, 5.6]], 0.006, 8, 4), skin.dark);
  // Fixed tricycle gear, long enough to keep the belly ball turret clear of the runway.
  gearLegs(nose, aircraftDefinitions.bomber.aerodynamics.gearHeight, [
    { x: 3.58, z: -0.3, top: -0.75, radius: 0.55, width: 0.32 }, { x: 0, z: -4.6, top: -1.0, radius: 0.34, width: 0.2 },
  ]);
  bomber.add(nose.mesh('Nose frames and landing gear', paint));
}
{
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const wing = new Skins(), tail = new Skins(), fins = new Skins(), engines = new Skins();
  wingPair(wing, [0, 1.8, 3.6, 5.4, 7.2, 9, 10.4, 11.3, 11.75, 12, 12.15].map((x): Rib => {
    const round = x > 11 ? Math.sqrt(Math.max(0.03, 1 - ((x - 11) / 1.17) ** 2.2)) : 1;
    const front = x < 4 ? -2.08 : mix(-2.08, -0.78, (x - 4) / 8), rear = x < 3.3 ? 1.78 : mix(1.78, 0.92, (x - 3.3) / 8.7);
    return { out: x, edge: front + (rear - front) * (1 - round) * 0.45, chord: (rear - front) * round, thick: mix(0.15, 0.11, x / 12) };
  }), -0.30, 0.022);
  wingPair(tail, roundedRibs([0, 0.2, 0.4, 0.6, 0.78, 0.92, 1], 3.75, 5, (f) => ({ edge: 4.62 + 0.18 * f, chord: 1.62 - 0.35 * f, thick: 0.09 })), 0.42, 0, skin.tailplane);
  for (const side of [-1, 1]) {
    uprightFin(fins, roundedRibs([0, 0.12, 0.3, 0.5, 0.7, 0.86, 0.95, 1], 2.55, 2.6, (f) => ({ edge: 4.52 + 0.52 * f, chord: 2.05 - 0.55 * f, thick: 0.085 })), -0.22, side * 2.82);
    ovalHull(fins, skin.hull, [0.17, 0.42, 0.9], [side * 2.82, 0.02, 5.5], -1, 1, 20, 14);
  }
  bomber.add(wing.mesh('Main wings', paint), tail.mesh('Tailplane', paint), fins.mesh('Twin tail fins', paint));
  for (const side of [-1, 1]) for (const span of [3.58, 6.59]) {
    const x = side * span, y = -0.30;
    nacelle(engines, [x, y, -2.72], 0.66, 4.1);
    radialEngine(engines, [x, y, -2.46], 0.52);
    engines.add(lathe([[0, -3.16], [0.14, -3.05], [0.20, -2.85], [0.205, -2.68]], 20, 12), skin.spinner, [x, y, 0]);
    for (const wall of [-1, 1]) engines.add(pipe([[x + wall * 0.50, y - 0.30, -1.80], [x + wall * 0.63, y - 0.37, -1.55], [x + wall * 0.62, y - 0.40, -1.15]], 0.05, 6, 7), skin.exhaust);
    bomber.add(propellerDisc([x, y, -2.84], 1.32));
  }
  bomber.add(engines.mesh('Engine nacelles', paint));
}

// The pilot's cockpit under the raised glazing. The belly ball is sealed off and keeps the whole exterior.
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
cabin(bomber, hull, (p) => p.z < noseEnd || (insideEllipsoid(p, glazing.position, glazing.scale) && p.z < back), paint, kit, 96, 64);

const dark = new PaintMaterial({ color: 0x3a4242 });
const amber = new PaintMaterial({ color: 0xc6794a });
const silver = new PaintMaterial({ color: 0xafada2 });
const sphere = new SphereGeometry(1, 20, 14);

function ellipsoid(parent: Group, name: string, surface: PaintMaterial,
  scale: [number, number, number], position: [number, number, number]) {
  const mesh = new Mesh(sphere, surface);
  mesh.name = name;
  mesh.scale.set(...scale);
  mesh.position.set(...position);
  parent.add(mesh);
  return mesh;
}

export const defenseDrone = new Group();
defenseDrone.name = 'Kite drone';
ellipsoid(defenseDrone, 'Drone body', dark, [2.06, 0.97, 3.50], [0, 0, 0]);
ellipsoid(defenseDrone, 'Sensor dome', amber, [1.41, 0.58, 1.82], [0, 0.58, -0.84]);
for (const side of [-1, 1]) {
  const brace = ellipsoid(defenseDrone, 'Swept wing', silver, [4.1, 0.22, 0.91], [side * 2.95, 0, 0.52]);
  brace.rotation.y = side * 0.36;
  ellipsoid(defenseDrone, 'Wingtip pod', amber, [0.53, 0.48, 0.93], [side * 6.12, 0, 1.84]);
}
