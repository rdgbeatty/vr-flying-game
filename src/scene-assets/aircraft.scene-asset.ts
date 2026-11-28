import {
  CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  Shape, SphereGeometry, Vector2,
} from '@iwsdk/core';
import { box } from './geometry.ts';

const blue = new MeshBasicMaterial({ color: 0x1c91c2 });
const orange = new MeshBasicMaterial({ color: 0xda754e });
const canopy = new MeshBasicMaterial({ color: 0x8dd0d3 });
const tips = new MeshBasicMaterial({ color: 0xf8e1a3 });

function shell(parent: Group, paint: MeshBasicMaterial, scale: [number, number, number]) {
  const body = new Mesh(new SphereGeometry(1, 14, 9), paint);
  body.name = 'Fuselage';
  body.scale.set(...scale);
  parent.add(body);
}

function plane(paint: MeshBasicMaterial) {
  const model = new Group();
  shell(model, paint, [0.83, 0.69, 3.6]);
  box(model, [10, 0.18, 1.55], paint, [0, -0.19, 0.12], 'Wing');
  box(model, [0.55, 0.19, 1.55], tips, [-4.86, -0.19, 0.12]);
  box(model, [0.55, 0.19, 1.55], tips, [4.86, -0.19, 0.12]);
  box(model, [3.7, 0.15, 0.72], paint, [0, 0.07, 2.82], 'Tailplane');
  box(model, [0.15, 1.28, 0.74], paint, [0, 0.59, 2.82], 'Fin').rotation.x = -0.32;
  const glass = new Mesh(new SphereGeometry(1, 12, 8), canopy);
  glass.name = 'Canopy';
  glass.position.set(0, 0.55, -0.28);
  glass.scale.set(0.57, 0.4, 1.32);
  model.add(glass);
  return model;
}

export const bluePlane = plane(blue);
export const orangePlane = plane(orange);

export const bulwarkPlane = new Group();
bulwarkPlane.name = 'Bulwark light attack aircraft';
const olive = new MeshLambertMaterial({ color: 0x657261 });
const underside = new MeshLambertMaterial({ color: 0x66706d });
const fittings = new MeshLambertMaterial({ color: 0x343c39 });
const amber = new MeshLambertMaterial({ color: 0xbc9a5c });
const cockpitGlass = new MeshLambertMaterial({ color: 0x53716f });
const rounded = new SphereGeometry(1, 20, 12);
const body = new Mesh(new LatheGeometry([
  new Vector2(0, -3.17), new Vector2(0.70, -3.17), new Vector2(0.86, -2.55),
  new Vector2(0.90, -1.80), new Vector2(0.94, -0.85), new Vector2(0.83, 0.45),
  new Vector2(0.56, 2.15), new Vector2(0.27, 3.60), new Vector2(0, 4.12),
], 24).rotateX(Math.PI / 2), olive);
body.name = 'Tapered fuselage';
body.scale.y = 0.80;
bulwarkPlane.add(body);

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
shell(swiftPlane, swiftPaint, [0.72, 0.66, 4.05]);
const swiftWing = new Mesh(new ExtrudeGeometry(tangentShape([
  [-4.25, -1.5], [-1.0, 1.65], [1.0, 1.65], [4.25, -1.5], [4.2, -2.1], [-4.2, -2.1],
]), { depth: 0.13, bevelEnabled: false }).rotateX(-Math.PI / 2), swiftPaint);
swiftWing.position.y = -0.25;
swiftPlane.add(swiftWing);
box(swiftPlane, [3.3, 0.14, 0.95], swiftPaint, [0, 0.17, 2.98]);
box(swiftPlane, [0.17, 1.3, 0.92], tips, [0, 0.65, 3.0]).rotation.x = -0.32;
box(swiftPlane, [0.35, 0.15, 0.48], tips, [-4, -0.12, 1.8]);
box(swiftPlane, [0.35, 0.15, 0.48], tips, [4, -0.12, 1.8]);
const swiftCanopy = new Mesh(new SphereGeometry(1, 12, 8), canopy);
swiftCanopy.scale.set(0.55, 0.4, 1.17);
swiftCanopy.position.set(0, 0.54, -0.62);
swiftPlane.add(swiftCanopy);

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
}

streamlined('Raised cockpit canopy', [0.60, 0.45, 1.06], [0, 0.73, -0.65], cockpitGlass);
streamlined('Cockpit canopy frame', [0.61, 0.08, 1.07], [0, 0.71, -0.65], olive);
streamlined('Tailplane', [1.85, 0.10, 0.60], [0, 0.14, 3.21]);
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
