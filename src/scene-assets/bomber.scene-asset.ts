import { CylinderGeometry, Group, Mesh, SphereGeometry, Vector3 } from '@iwsdk/core';
import { airframeMaterial, skin } from '../look/airframe-material.ts';
import { PaintMaterial } from '../look/paint-material.ts';
import { aircraftDefinitions } from '../shared/aircraft.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import {
  landingGear, lathe, muzzleMark, nacelle, ovalHull, pilotFigure, pipe, propellerDisc, radialEngine,
  roundedRibs, Skins, uprightFin, wingPair, type Rib,
} from './airframe.ts';
import {
  bulkhead, cabin, cabinMaterials, cabinShell, crewSeat, deck, ellipsoidHull, hullSkin, insideHull, Kit, slab, turnedOver,
  type Eye,
} from './cabin.ts';
import { drawnHull, onHull, outsideSeat, pane, sheet } from './drawn-hull.ts';

// The Lantern: four radial engines, a solid nose, twin fins, and a gunner's ball under the belly.

const paint = airframeMaterial('bomber');
export const bomber = new Group();
bomber.name = 'Lantern Bomber';
const fuselageScale: Vec3 = [1.68, 1.38, 7.75];
const body = ellipsoidHull(fuselageScale);
// The canopy rises out of the back and fairs into it again. It is tall enough for the pilot's head.
const canopy = drawnHull({
  width: [[-5.5, 0.62], [-4.6, 0.80], [-3.6, 0.90], [-2.4, 0.88], [-1.2, 0.66], [0.2, 0.40]],
  top: [[-5.5, 0.80], [-4.95, 1.06], [-4.45, 1.46], [-3.95, 1.80], [-3.3, 1.92], [-2.5, 1.90], [-1.6, 1.68], [-0.6, 1.42], [0.2, 1.28]],
  bottom: [[-5.5, 0.35], [0.2, 0.35]],
  nose: [-5.5, 0.4, 0.55], tail: [0.2, 0.3, 0.6],
});
const glassEnd = -2.25;
const underCanopy = (p: Vector3) => insideHull(canopy, p);
const onBody = (p: Vector3) => insideHull(body, p);
/** The canopy's frames: hoops, and two lines each side running aft. */
function canopyLines(grow: number, radius: number) {
  const lines: ReturnType<typeof pipe>[] = [], probe = new Vector3();
  const clear = (points: Vec3[]) => points.filter((p) => !onBody(probe.set(...p)));
  // The first hoop is far enough aft to pass above the pilot's horizon.
  for (const z of [-3.92, -3.10, glassEnd]) {
    const hoop = Array.from({ length: 41 }, (_, i) => onHull(canopy, (i / 40 - 0.5) * Math.PI * 1.3, z, grow));
    lines.push(pipe(clear(hoop), z === glassEnd ? radius * 1.4 : radius, 40, 6));
  }
  for (const side of [-1, 1]) lines.push(pipe(clear(Array.from({ length: 41 }, (_, i) => {
    const z = -5.3 + (glassEnd + 5.3) * i / 40;
    return onHull(canopy, side * (0.62 + 0.10 * Math.max(0, (z + 4.4) / 2)), z, grow);
  })), radius, 40, 6));
  return lines;
}
const pilotStation = aircraftDefinitions.bomber.stations[0];
{
  const hull = new Skins(), fittings = new Skins();
  const main = hullSkin(body, (p) => underCanopy(p) && p.z < glassEnd, 84, 64);
  hull.add(main.skin, skin.hull);
  // The fairing behind the glass is painted like the hull.
  const cover = hullSkin(canopy, (p) => p.z < glassEnd || onBody(p), 64, 48);
  hull.add(cover.skin, skin.hull);
  const sill = hullSkin(canopy, (p) => p.z > glassEnd || onBody(p), 64, 48);
  fittings.add(sill.rim, skin.frame).add(turnedOver(sill.rim), skin.frame);
  for (const line of canopyLines(0.006, 0.020)) fittings.add(line, skin.frame);
  // The rail where the glass meets the back.
  for (const side of [-1, 1]) fittings.add(pipe(Array.from({ length: 31 }, (_, i): Vec3 => {
    const t = i / 30, z = -5.02 + (glassEnd + 5.02) * t * t;
    const probe = new Vector3();
    let low = 0, high = Math.PI * 0.75;
    for (let k = 0; k < 18; k++) {
      const middle = (low + high) / 2;
      if (onBody(probe.set(...onHull(canopy, middle, z)))) high = middle; else low = middle;
    }
    return onHull(canopy, side * low, z, 0.008);
  }), 0.034, 44, 6), skin.frame);
  // What shows through the glass: the side walls, a floor, the seat and its dials.
  const walls = hullSkin(body, (p) => underCanopy(p) || p.z < -5.2 || p.z > glassEnd || p.y < 0.35, 40, 48).skin;
  fittings.add(turnedOver(walls), skin.dark, [0, 0, 0], [0.98, 0.98, 1]);
  for (const flat of [deck(body, 0.42, -5.1, glassEnd), bulkhead(body, glassEnd), bulkhead(canopy, glassEnd - 0.01)]) sheet(fittings, flat, skin.dark);
  outsideSeat(fittings, pilotStation.eye);
  pilotFigure(fittings, pilotStation.eye);
  cabinShell(bomber, hull.mesh('Tapered fuselage', paint), fittings.mesh('Cockpit frame and pilot', paint),
    pane(canopy, (p) => p.z > glassEnd || onBody(p), 64, 48));

  // A solid nose with a gold cap.
  const nose = new Skins(), cap = -0.955;
  ovalHull(nose, skin.shell, [fuselageScale[0] * 1.004, fuselageScale[1] * 1.004, fuselageScale[2] * 1.002], [0, 0, 0], -1, cap, 48, 10);
  nose.add(pipe(Array.from({ length: 41 }, (_, i): Vec3 => onHull(body, i / 40 * Math.PI * 2, fuselageScale[2] * cap, 0.004)), 0.020, 60, 6), skin.frame);
  // The pilot's gun fires from low in the nose.
  const [gunX, gunY, gunZ] = aircraftDefinitions.bomber.weaponMounts.gun.position;
  nose.add(new CylinderGeometry(0.030, 0.038, 0.9, 10).rotateX(Math.PI / 2), skin.dark, [gunX, gunY, gunZ + 0.455]);
  nose.add(new SphereGeometry(0.11, 16, 10), skin.shell, [gunX, gunY, -7.55]);
  muzzleMark(bomber, 'Pilot gun muzzle', [gunX, gunY, gunZ]);
  // A tail cone, an aerial and its wire.
  ovalHull(nose, skin.shell, [0.60, 0.50, 0.92], [0, 0.26, 6.58], -0.4, 1, 28, 14);
  nose.add(new CylinderGeometry(0.014, 0.024, 0.7, 6), skin.steel, [0, 1.58, -0.6]);
  for (const side of [-1, 1]) nose.add(pipe([[0, 1.9, -0.6], [side * 1.4, 2.05, 2.6], [side * 2.82, 2.34, 5.6]], 0.006, 8, 4), skin.dark);
  // Tricycle gear that folds in flight, long enough to keep the belly ball turret clear of the runway.
  landingGear(bomber, paint, aircraftDefinitions.bomber.aerodynamics.gearHeight, [
    { x: 3.58, z: -0.3, top: -0.75, radius: 0.55, width: 0.32 }, { x: 0, z: -4.6, top: -1.0, radius: 0.34, width: 0.2 },
  ]);
  bomber.add(nose.mesh('Nose cap, gun and aerial', paint));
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
const hull = body;
const back = pilot.position[2] + 0.7;
const floor = pilot.position[1] - 1.1;
const kit = new Kit();
crewSeat(kit, pilot, floor);
kit.add(deck(hull, floor, -5.6, back), cabinMaterials.floor);
kit.add(bulkhead(hull, back), cabinMaterials.structure);
for (const line of canopyLines(-0.02, 0.016)) kit.add(line, cabinMaterials.frame);
for (const side of [-1, 1]) {
  kit.add(slab(0.18, 0.70, 0.30, 0.04, 0.02), cabinMaterials.structure,
    [side * 0.46, pilot.position[1] - 0.62, pilot.position[2] - 0.10], [Math.PI / 2, 0, 0]);
}
cabin(bomber, hull, (p) => underCanopy(p) && p.z < back, paint, kit, 96, 64);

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
