import {
  CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry, Mesh, MeshBasicMaterial, Shape, SphereGeometry, Vector2,
  type Material, type Vector3,
} from '@iwsdk/core';
import { box, pilotGun } from './geometry.ts';
import { aircraftDefinitions } from '../shared/aircraft.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import {
  bulkhead, cabin, cabinMaterials, cabinShell, canopyFrame, ellipsoidHull, insideEllipsoid, Kit, profileHull,
  type Eye, type Hull,
} from './cabin.ts';
import { fighterCockpit } from './cockpit.scene-asset.ts';
import { PaintMaterial } from '../look/paint-material.ts';

const blue = new MeshBasicMaterial({ color: 0x1c91c2 });
const orange = new MeshBasicMaterial({ color: 0xda754e });
const canopy = new MeshBasicMaterial({ color: 0x8dd0d3 });
const tips = new MeshBasicMaterial({ color: 0xf8e1a3 });

function shell(paint: MeshBasicMaterial, scale: Vec3) {
  const body = new Mesh(new SphereGeometry(1, 14, 9), paint);
  body.name = 'Fuselage';
  body.scale.set(...scale);
  return body;
}

function bubble(position: Vec3, scale: Vec3) {
  const glass = new Mesh(new SphereGeometry(1, 12, 8), canopy);
  glass.name = 'Canopy';
  glass.position.set(...position);
  glass.scale.set(...scale);
  return glass;
}

const pilotEye = (archetype: 'trainer' | 'swift' | 'bulwark'): Eye =>
  ({ position: aircraftDefinitions[archetype].stations[0].eye, heading: 0 });

/**
 * A single-seat bubble cockpit: the fuselage skin is open where the canopy covers it, back to a bulkhead
 * behind the seat. Aft of that the turtle deck stays closed under the glass.
 */
function bubbleCabin(model: Group, paint: Material, hull: Hull, glass: { position: Vec3; scale: Vec3 },
  eye: Eye, extraCut?: (p: Vector3) => boolean, extra?: (kit: Kit) => void) {
  const back = eye.position[2] + 0.55;
  const kit = new Kit();
  fighterCockpit(kit, eye);
  kit.add(bulkhead(hull, back), cabinMaterials.structure);
  const canopyHull = ellipsoidHull(glass.scale, glass.position);
  const hoop = canopyFrame(canopyHull, hull, back + 0.02, 0.024);
  if (hoop) kit.add(hoop, cabinMaterials.frame);
  extra?.(kit);
  return cabin(model, hull, (p) => (insideEllipsoid(p, glass.position, glass.scale) && p.z < back) || Boolean(extraCut?.(p)),
    paint, kit);
}

// The canopy sits higher and larger than the first pass so the pilot's head fits inside it.
const trainerScale: Vec3 = [0.83, 0.69, 3.6];
const trainerCanopy = { position: [0, 0.60, -0.40] as Vec3, scale: [0.60, 0.50, 1.30] as Vec3 };
const trainerHull = ellipsoidHull(trainerScale);

function plane(paint: MeshBasicMaterial) {
  const model = new Group();
  cabinShell(model, shell(paint, trainerScale), bubble(trainerCanopy.position, trainerCanopy.scale));
  box(model, [10, 0.18, 1.55], paint, [0, -0.19, 0.12], 'Wing');
  box(model, [0.55, 0.19, 1.55], tips, [-4.86, -0.19, 0.12]);
  box(model, [0.55, 0.19, 1.55], tips, [4.86, -0.19, 0.12]);
  box(model, [3.7, 0.15, 0.72], paint, [0, 0.07, 2.82], 'Tailplane');
  box(model, [0.15, 1.28, 0.74], paint, [0, 0.59, 2.82], 'Fin').rotation.x = -0.32;
  pilotGun(model, aircraftDefinitions.trainer.weaponMounts!.gun.position, 0.4);
  return model;
}

export const bluePlane = plane(blue);
const trainerCabin = bubbleCabin(bluePlane, blue, trainerHull, trainerCanopy, pilotEye('trainer'));
export const orangePlane = plane(orange);
const orangeCabin = trainerCabin.clone();
(orangeCabin.getObjectByName('Hull skin') as Mesh).material = orange;
orangePlane.add(orangeCabin);

export const bulwarkPlane = new Group();
bulwarkPlane.name = 'Bulwark light attack aircraft';
const olive = new PaintMaterial({ color: 0x657261 });
const underside = new PaintMaterial({ color: 0x66706d });
const fittings = new PaintMaterial({ color: 0x343c39 });
const amber = new PaintMaterial({ color: 0xbc9a5c });
const cockpitGlass = new PaintMaterial({ color: 0x53716f });
const rounded = new SphereGeometry(1, 20, 12);
const bulwarkProfile = [[0, -3.17], [0.70, -3.17], [0.86, -2.55], [0.90, -1.80], [0.94, -0.85], [0.83, 0.45],
  [0.56, 2.15], [0.27, 3.60], [0, 4.12]] as const;
const body = new Mesh(new LatheGeometry(bulwarkProfile.map(([r, z]) => new Vector2(r, z)), 24).rotateX(Math.PI / 2), olive);
body.name = 'Tapered fuselage';
body.scale.y = 0.80;

function tangentShape(points: [number, number][]) {
  const shape = new Shape();
  shape.moveTo(...points[0]);
  for (const point of points.slice(1)) shape.lineTo(...point);
  shape.closePath();
  return shape;
}

export const swiftPlane = new Group();
swiftPlane.name = 'Swift interceptor';
const swiftPaint = new MeshBasicMaterial({ color: 0x584c90 });
const swiftScale: Vec3 = [0.72, 0.66, 4.05];
const swiftCanopy = { position: [0, 0.60, -0.70] as Vec3, scale: [0.56, 0.50, 1.25] as Vec3 };
cabinShell(swiftPlane, shell(swiftPaint, swiftScale), bubble(swiftCanopy.position, swiftCanopy.scale));
const swiftWing = new Mesh(new ExtrudeGeometry(tangentShape([
  [-4.25, -1.5], [-1.0, 1.65], [1.0, 1.65], [4.25, -1.5], [4.2, -2.1], [-4.2, -2.1],
]), { depth: 0.13, bevelEnabled: false }).rotateX(-Math.PI / 2), swiftPaint);
swiftWing.position.y = -0.25;
swiftPlane.add(swiftWing);
box(swiftPlane, [3.3, 0.14, 0.95], swiftPaint, [0, 0.17, 2.98]);
box(swiftPlane, [0.17, 1.3, 0.92], tips, [0, 0.65, 3.0]).rotation.x = -0.32;
box(swiftPlane, [0.35, 0.15, 0.48], tips, [-4, -0.12, 1.8]);
box(swiftPlane, [0.35, 0.15, 0.48], tips, [4, -0.12, 1.8]);
bubbleCabin(swiftPlane, swiftPaint, ellipsoidHull(swiftScale), swiftCanopy, pilotEye('swift'));
pilotGun(swiftPlane, aircraftDefinitions.swift.weaponMounts.gun.position, 0.42);

const wing = new Mesh(new ExtrudeGeometry(tangentShape([
  [-5.55, -0.02], [-5.43, 0.63], [-1.50, 1.47], [1.50, 1.47],
  [5.43, 0.63], [5.55, -0.02], [5.21, -0.36], [1.15, -0.79],
  [-1.15, -0.79], [-5.21, -0.36],
]), { depth: 0.12, bevelSize: 0.09, bevelThickness: 0.04, bevelSegments: 1 }).rotateX(-Math.PI / 2), olive);
wing.name = 'Tapered wing';
wing.position.y = -0.27;
bulwarkPlane.add(wing);

function streamlined(name: string, scale: [number, number, number], position: [number, number, number], material = olive) {
  const piece = new Mesh(rounded, material);
  piece.name = name;
  piece.scale.set(...scale);
  piece.position.set(...position);
  bulwarkPlane.add(piece);
  return piece;
}

// The raised canopy is tall enough to hold the pilot's head, above the nose ball and the gunner in it.
const bulwarkCanopy = { position: [0, 0.80, -0.70] as Vec3, scale: [0.62, 0.55, 1.10] as Vec3 };
cabinShell(bulwarkPlane, body,
  streamlined('Raised cockpit canopy', bulwarkCanopy.scale, bulwarkCanopy.position, cockpitGlass),
  streamlined('Cockpit canopy frame', [0.63, 0.08, 1.11], [0, 0.78, -0.70], olive));
// The nose gunner's station fills the glazed ball, so the skin is open wherever the ball covers it.
const noseMount = aircraftDefinitions.bulwark.aimMount.position;
const noseBall = { position: [noseMount[0], noseMount[1] + 0.06, noseMount[2] - 0.10] as Vec3, scale: [0.87, 0.80, 0.93] as Vec3 };
const bulwarkHull = profileHull(bulwarkProfile, 0.80);
bubbleCabin(bulwarkPlane, olive, bulwarkHull, bulwarkCanopy, pilotEye('bulwark'),
  (p) => insideEllipsoid(p, noseBall.position, noseBall.scale),
  (kit) => kit.add(bulkhead(bulwarkHull, noseBall.position[2] + noseBall.scale[2] - 0.02), cabinMaterials.structure));
streamlined('Tailplane', [1.85, 0.10, 0.60], [0, 0.14, 3.21]);
// The pilot's chin gun runs out under the nose ball.
pilotGun(bulwarkPlane, aircraftDefinitions.bulwark.weaponMounts.gun.position, 0.75,
  { scale: [0.12, 0.10, 0.30], material: fittings });
streamlined('Single vertical tail', [0.13, 0.78, 0.74], [0, 0.60, 3.26]);
const propeller = new CylinderGeometry(0.98, 0.98, 0.018, 28).rotateX(Math.PI / 2);
const propellerFade = new MeshBasicMaterial({ color: 0xc9ba85, transparent: true, opacity: 0.13, depthWrite: false });
for (const x of [-2.02, 2.02]) {
  streamlined('Engine nacelle fairing', [0.64, 0.65, 1.58], [x, -0.20, -0.38], underside);
  streamlined('Rounded cowling', [0.61, 0.62, 0.72], [x, -0.16, -1.34], olive);
  streamlined('Dark cowling opening', [0.42, 0.42, 0.12], [x, -0.16, -2.01], fittings);
  streamlined('Propeller spinner', [0.19, 0.19, 0.29], [x, -0.16, -2.19], amber);
  const disc = new Mesh(propeller, propellerFade);
  disc.name = 'Propeller disc';
  disc.position.set(x, -0.16, -2.09);
  bulwarkPlane.add(disc);
}
