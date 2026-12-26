import {
  CapsuleGeometry, CylinderGeometry, Group, Path, Shape, SphereGeometry, ExtrudeGeometry, BoxGeometry, type Vector3,
} from '@iwsdk/core';
import { airframeMaterial, skin } from '../look/airframe-material.ts';
import type { LiveryId } from '../look/liveries.ts';
import { aircraftDefinitions } from '../shared/aircraft.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import {
  canopyBars, canopyPane, landingGear, lathe, muzzleMark, nacelle, pilotFigure, pipe, propellerDisc, radialEngine, rings, roundedRibs,
  section, Skins, uprightFin, wingPair, type Rib,
} from './airframe.ts';
import { ballSocket, bulwarkHull, bulwarkSkin, edgeLine, hullAngle, hullAt, hullEdge } from './bulwark-shape.ts';
import {
  bulkhead, cabin, cabinMaterials, cabinShell, canopyFrame, ellipsoidHull, insideEllipsoid, Kit, type Eye, type Hull,
} from './cabin.ts';
import { fighterCockpit } from './cockpit.scene-asset.ts';

// The squadron's three small aircraft (ADR 87). Each has a `Cabin shell` that encloses its crew, seen from outside, and a
// `Cabin` drawn in its place from the seats.

const pilotEye = (archetype: 'trainer' | 'swift' | 'bulwark'): Eye =>
  ({ position: aircraftDefinitions[archetype].stations[0].eye, heading: 0 });

interface Bubble { position: Vec3; scale: Vec3; hoops: readonly number[] }

/** The canopy, its frame and the pilot under it, all hidden from the pilot's own seat. */
function canopyShell(model: Group, livery: LiveryId, hull: Skins, { position, scale, hoops }: Bubble, eye: Eye) {
  const frame = new Skins();
  canopyBars(frame, position, scale, hoops);
  pilotFigure(frame, eye.position, 0.2);
  cabinShell(model, hull.mesh('Fuselage', airframeMaterial(livery)), frame.mesh('Canopy frame and pilot', airframeMaterial(livery)),
    canopyPane(position, scale));
}

/** The cockpit under a bubble canopy: the fuselage is open where the glass covers it and where the seat's tub stands. */
function bubbleCabin(model: Group, livery: LiveryId, hull: Hull, glass: Bubble, eye: Eye, open?: (p: Vector3) => boolean,
  fit?: (kit: Kit) => void) {
  const [x, y, z] = eye.position, back = z + 0.55, kit = new Kit();
  fighterCockpit(kit, eye, Boolean(fit));
  kit.add(bulkhead(hull, back), cabinMaterials.structure);
  const hoop = canopyFrame(ellipsoidHull([glass.scale[0], glass.scale[1] * 0.96, glass.scale[2]], glass.position), hull, back + 0.02, 0.024);
  if (hoop) kit.add(hoop, cabinMaterials.frame);
  fit?.(kit);
  // Nothing of the hull may run through the tub, where its edge would cross the dials.
  const tub = (p: Vector3, grow = 0) => p.z < back && p.y < y - 0.24 + grow && Math.abs(p.x - x) < 0.585 + grow &&
    (!fit || p.y > 0.46 && p.z > -2.60);
  return cabin(model, hull, (p) => (insideEllipsoid(p, glass.position, glass.scale) && p.z < back) || tub(p) || Boolean(open?.(p)),
    airframeMaterial(livery), kit, 72, 64, (p) => tub(p, 0.03));
}

// --- Trainer: a round engine in a short cowling, straight wings and a big canopy -------------------------------------

const trainerRows = [
  [-2.08, 0.74, 0.622, 0], [-1.5, 0.80, 0.672, 0], [-0.4, 0.83, 0.697, 0], [0.7, 0.79, 0.664, 0], [1.9, 0.62, 0.521, 0],
  [2.95, 0.36, 0.302, 0], [3.52, 0.12, 0.101, 0], [3.6, 0, 0, 0],
] as const;

const tableHull = (rows: readonly (readonly [number, number, number, number])[]): Hull => ({
  front: rows[0][0], back: rows[rows.length - 1][0], center: [0, 0],
  at: (u) => rows[0][0] + (rows[rows.length - 1][0] - rows[0][0]) * u,
  rise: (z) => section(rows, z)[2],
  radii(z, out) {
    [out[0], out[1]] = section(rows, z);
    return out;
  },
});

const trainerGlass: Bubble = { position: [0, 0.60, -0.40], scale: [0.60, 0.53, 1.30], hoops: [-0.72, -0.15, 0.42] };

function trainer(livery: 'trainer' | 'trainerTwo') {
  const model = new Group();
  model.name = 'Trainer';
  const paint = airframeMaterial(livery), eye = pilotEye('trainer');
  const hull = new Skins();
  hull.add(lathe(trainerRows.map(([z, width]) => [width, z] as const), 40, 44), skin.hull, [0, 0, 0], [1, 0.84, 1]);
  canopyShell(model, livery, hull, trainerGlass, eye);

  const nose = new Skins();
  nose.add(lathe([[0.58, -2.98], [0.66, -3.05], [0.74, -2.98], [0.80, -2.72], [0.815, -2.3], [0.80, -2.05]], 40, 26), skin.hull, [0, 0, 0], [1, 0.86, 1]);
  radialEngine(nose, [0, 0, -2.86], 0.60);
  nose.add(lathe([[0, -3.42], [0.11, -3.34], [0.16, -3.18], [0.17, -2.98]], 20, 12), skin.spinner);
  nose.add(pipe([[0, 0.60, 0.9], [0, 0.50, 1.7], [0, 0.34, 2.5]], 0.08, 10, 8), skin.hull);
  for (const side of [-1, 1]) for (let i = 0; i < 2; i++) {
    nose.add(pipe([[side * 0.66, -0.30 - i * 0.1, -2.0], [side * 0.78, -0.36 - i * 0.1, -1.85], [side * 0.77, -0.38 - i * 0.1, -1.55]], 0.036, 6, 7), skin.exhaust);
  }
  const [gunX, gunY, gunZ] = aircraftDefinitions.trainer.weaponMounts!.gun.position;
  nose.add(new CylinderGeometry(0.026, 0.034, 0.9, 10).rotateX(Math.PI / 2), skin.dark, [gunX, gunY, gunZ + 0.45]);
  model.add(nose.mesh('Engine cowling', paint));
  muzzleMark(model, 'Pilot gun muzzle', [gunX, gunY, gunZ]);

  const wing = new Skins();
  wingPair(wing, [0, 1.2, 2.4, 3.4, 4.1, 4.6, 4.85, 4.97, 5.02].map((x): Rib => {
    const round = x > 4.3 ? Math.sqrt(Math.max(0.02, 1 - ((x - 4.3) / 0.73) ** 2.4)) : 1, chord = 1.62 - 0.055 * x;
    return { out: x, edge: -0.68 + 0.02 * x + chord * (1 - round) * 0.45, chord: chord * round, thick: 0.135 };
  }), -0.20, 0.035);
  model.add(wing.mesh('Wing', paint));
  const tail = new Skins();
  wingPair(tail, roundedRibs([0, 0.3, 0.55, 0.75, 0.88, 0.96, 1], 1.85, 3.4, (f) => ({ edge: 2.42 + 0.26 * f, chord: 0.82 * (1 - 0.18 * f), thick: 0.09 })), 0.09, 0, skin.tailplane);
  model.add(tail.mesh('Tailplane', paint));
  const fin = new Skins();
  uprightFin(fin, roundedRibs([0, 0.22, 0.45, 0.68, 0.84, 0.94, 1], 1.26, 3.2, (q) => ({ edge: 2.18 + 0.655 * q, chord: 1.32 * (1 - 0.36 * q), thick: 0.085 })), 0.10);
  model.add(fin.mesh('Fin', paint), propellerDisc([0, 0, -3.1], 1.07));
  landingGear(model, paint, aircraftDefinitions.trainer.aerodynamics.gearHeight, [
    { x: 1.55, z: 0.10, top: -0.18, radius: 0.27, width: 0.16 }, { x: 0, z: -1.75, top: -0.50, radius: 0.20, width: 0.12 },
  ]);
  bubbleCabin(model, livery, tableHull(trainerRows), trainerGlass, eye);
  return model;
}

export const bluePlane = trainer('trainer');
export const orangePlane = trainer('trainerTwo');

// --- Swift: an early jet with an open nose, one engine in the body and swept wings ------------------------------------

const swiftRows = [
  [-4.06, 0.350, 0.300, -0.050], [-3.88, 0.420, 0.372, -0.045], [-3.55, 0.492, 0.450, -0.035], [-2.95, 0.570, 0.540, -0.025],
  [-2.25, 0.632, 0.612, -0.015], [-1.4, 0.680, 0.668, -0.015], [-0.5, 0.705, 0.700, -0.030], [0.5, 0.700, 0.695, -0.035],
  [1.5, 0.635, 0.615, -0.020], [2.5, 0.515, 0.485, 0], [3.3, 0.400, 0.375, 0.005], [3.86, 0.325, 0.312, 0],
] as const;
const swiftGlass: Bubble = { position: [0, 0.58, -0.70], scale: [0.56, 0.54, 1.25], hoops: [-0.60] };

/** Ribs of a swept surface whose tip rounds off over its last `round` metres. */
const swept = (span: number, edge: number, sweep: number, root: number, tip: number, thick: number, from: number, round: number) =>
  [0, 0.12, 0.25, 0.4, 0.55, 0.7, 0.8, 0.88, 0.93, 0.965, 0.985, 1].map((share): Rib => {
    const x = share * span, out = Math.max(0, x - from), chord = root + (tip - root) * out / (span - from);
    const left = Math.sqrt(Math.max(0.03, 1 - (Math.max(0, (x - span + round) / round) / 1.01) ** 2.6));
    return { out: x, edge: edge + out * sweep + chord * (1 - left) * 0.55, chord: chord * left, thick };
  });

export const swiftPlane = new Group();
swiftPlane.name = 'Swift interceptor';
{
  const paint = airframeMaterial('swift'), eye = pilotEye('swift');
  // The upper lip of the intake runs a little ahead of the lower one.
  const front = (angle: number) => -4.04 - 0.105 * Math.cos(angle) - 0.03 * Math.cos(angle) ** 2;
  const on = (angle: number, z: number, inset: number, at = z): Vec3 => {
    const [width, height, rise] = section(swiftRows, at);
    return [Math.sin(angle) * (width - inset), rise + Math.cos(angle) * (height - inset), z];
  };
  const rows = (count: number, at: (u: number, angle: number) => Vec3) =>
    Array.from({ length: count + 1 }, (_, i) => (angle: number) => at(i / count, angle));
  const hull = new Skins();
  hull.add(rings(rows(44, (u, angle) => {
    const from = front(angle);
    return on(angle, from + (3.86 - from) * (u + u * u) / 2, 0);
  }), 56), skin.hull);
  canopyShell(swiftPlane, 'swift', hull, swiftGlass, eye);

  const nose = new Skins();
  // A rolled lip carries the skin into the duct, which runs back to the dark face of the engine.
  nose.add(rings(rows(9, (u, angle) => on(angle, front(angle) - Math.sin(Math.PI * u) * 0.060, 0.034 * (1 + Math.cos(Math.PI * u)), Math.max(-4.06, front(angle)))), 56), skin.hull);
  nose.add(rings(rows(6, (u, angle) => on(angle, front(angle) + (1 - u) * 1.15, 0.068 + 0.04 * (1 - u), -4.06)), 48), skin.seal);
  nose.add(new CylinderGeometry(1, 1, 0.02, 32).rotateX(Math.PI / 2), skin.dark, [0, -0.05, -2.92], [0.27, 0.22, 1]);
  nose.add(lathe([[0.325, 3.80], [0.33, 3.92], [0.30, 4.06], [0.275, 4.05], [0.27, 3.90]], 32, 14), skin.pipe, [0, 0, 0], [1, 0.96, 1]);
  nose.add(new CylinderGeometry(0.285, 0.285, 0.02, 24).rotateX(Math.PI / 2), skin.dark, [0, 0, 3.94]);
  nose.add(lathe([[0.12, 3.90], [0.09, 4.04], [0, 4.14]], 16, 6), skin.pipe);
  nose.add(pipe([[0, 0.60, 0.35], [0, 0.61, 0.9], [0, 0.58, 1.6], [0, 0.52, 2.3]], 0.10, 18, 10), skin.hull);
  // The gun: a faired barrel on the centreline, under the lower lip.
  const [, gunY, gunZ] = aircraftDefinitions.swift.weaponMounts.gun.position;
  nose.add(new CapsuleGeometry(0.062, 0.66, 6, 16).rotateX(Math.PI / 2), skin.hull, [0, gunY, gunZ + 0.50]);
  nose.add(new CylinderGeometry(0.026, 0.030, 0.50, 12).rotateX(Math.PI / 2), skin.dark, [0, gunY, gunZ + 0.255]);
  swiftPlane.add(nose.mesh('Nose intake, tailpipe and gun', paint));
  muzzleMark(swiftPlane, 'Pilot gun muzzle', [0, gunY, gunZ]);

  const wing = new Skins(), tail = new Skins(), fin = new Skins();
  wingPair(wing, swept(4.25, -1.85, 0.773, 2.50, 1.28, 0.085, 0.60, 0.35), -0.33, 0.050);
  wingPair(tail, swept(1.62, 2.52, 0.78, 1.00, 0.54, 0.08, 0.25, 0.26), 0.13, 0.15, skin.tailplane);
  uprightFin(fin, swept(1.52, 1.86, 0.84, 1.66, 0.84, 0.08, 0.20, 0.42), 0.12);
  swiftPlane.add(wing.mesh('Swept wing', paint), tail.mesh('Tailplane', paint), fin.mesh('Fin', paint));
  landingGear(swiftPlane, paint, aircraftDefinitions.swift.aerodynamics.gearHeight, [
    { x: 1.05, z: 0.55, top: -0.28, radius: 0.24, width: 0.13 }, { x: 0, z: -2.55, top: -0.45, radius: 0.18, width: 0.10 },
  ]);
  bubbleCabin(swiftPlane, 'swift', tableHull(swiftRows), swiftGlass, eye);
  // The slim nose would show its duct under the panel.
  const board = new Kit().seat(eye, new BoxGeometry(1.24, 0.44, 0.01), cabinMaterials.floor, [0, -0.56, -1.02]);
  board.build(swiftPlane.getObjectByName('Cabin') as Group);
}

// --- Bulwark: two radial engines, and a gunner's glazed ball set into the nose ----------------------------------------

export const bulwarkPlane = new Group();
bulwarkPlane.name = 'Bulwark light attack aircraft';
{
  const paint = airframeMaterial('bulwark'), eye = pilotEye('bulwark');
  const glass: Bubble = { position: [0, 0.80, -1.50], scale: [0.60, 0.66, 1.06], hoops: [-0.72, -0.18, 0.34] };
  canopyShell(bulwarkPlane, 'bulwark', new Skins().add(bulwarkSkin(), skin.hull), glass, eye);

  const nose = new Skins();
  nose.add(ballSocket(), skin.hull);
  nose.add(pipe(edgeLine(), 0.020, 144, 6), skin.seal);
  // The pilot's gun, faired into the lip under the ball.
  const [, gunY, gunZ] = aircraftDefinitions.bulwark.weaponMounts.gun.position;
  nose.add(lathe([[0, -3.74], [0.055, -3.70], [0.085, -3.5], [0.095, -3.1], [0.07, -2.6], [0, -2.2]], 16, 16), skin.hull, [0, -0.83, 0], [1.25, 1, 1]);
  nose.add(new CylinderGeometry(0.026, 0.032, 0.5, 10).rotateX(Math.PI / 2), skin.dark, [0, gunY + 0.02, gunZ + 0.25]);
  // A fairing behind the canopy, an aerial and its wire, and the airspeed probe on the left wing.
  nose.add(new SphereGeometry(1, 28, 18, 0, Math.PI * 2, 0, Math.PI / 2), skin.hull, [0, 0.60, 0.22], [0.46, 0.36, 1.08]);
  nose.add(pipe([[0, 0.55, 1.2], [0, 0.50, 1.9], [0, 0.42, 2.6]], 0.07, 10, 8), skin.hull);
  nose.add(new CylinderGeometry(0.012, 0.02, 0.5, 6), skin.steel, [0, 0.93, 1.05]);
  nose.add(pipe([[0, 1.17, 1.05], [0, 1.30, 2.4], [0, 1.44, 3.55]], 0.005, 6, 4), skin.dark);
  nose.add(new CylinderGeometry(0.012, 0.014, 0.55, 6).rotateX(Math.PI / 2), skin.steel, [-4.6, -0.2, -1.08]);
  bulwarkPlane.add(nose.mesh('Nose socket and fairings', paint));
  muzzleMark(bulwarkPlane, 'Pilot gun muzzle', [0, gunY, gunZ]);

  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const wing = new Skins(), tail = new Skins(), fin = new Skins();
  wingPair(wing, [0, 0.6, 1.15, 1.5, 2.2, 3, 3.8, 4.5, 5.0, 5.3, 5.45, 5.53].map((x): Rib => {
    const round = x > 5 ? Math.sqrt(Math.max(0.02, 1 - ((x - 5) / 0.55) ** 2)) : 1;
    const front = x < 1.5 ? -1.47 : mix(-1.47, -0.66, (x - 1.5) / 3.9), rear = x < 1.15 ? 0.79 : mix(0.79, 0.34, (x - 1.15) / 4.2);
    return { out: x, edge: mix(mix(front, rear, 0.42), front, round), chord: (rear - front) * round, thick: mix(0.15, 0.10, x / 5.5) };
  }), -0.24, 0.022);
  wingPair(tail, roundedRibs([0, 0.27, 0.54, 0.75, 0.89, 0.97, 1], 1.86, 3.4, (f) => ({ edge: 2.62 + 0.30 * f, chord: 1.16 - 0.41 * f, thick: 0.09 })), 0.16, 0, skin.tailplane);
  uprightFin(fin, roundedRibs([0, 0.23, 0.45, 0.68, 0.84, 0.95, 1], 1.33, 3.2, (f) => ({ edge: 2.35 + 0.69 * f, chord: 1.65 - 0.72 * f, thick: 0.085 }), 0.55), 0.12);
  bulwarkPlane.add(wing.mesh('Tapered wing', paint), tail.mesh('Tailplane', paint), fin.mesh('Fin', paint));

  const engines = new Skins();
  for (const x of [-2.02, 2.02]) {
    const y = -0.17;
    nacelle(engines, [x, y, -2.09], 0.64, 3.47);
    radialEngine(engines, [x, y, -1.86], 0.50);
    engines.add(new CylinderGeometry(0.15, 0.17, 0.2, 14).rotateX(Math.PI / 2), skin.steel, [x, y, -1.95]);
    engines.add(lathe([[0, -2.52], [0.13, -2.42], [0.185, -2.24], [0.19, -2.10]], 20, 12), skin.spinner, [x, y, 0]);
    for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
      engines.add(pipe([[x + side * (0.50 - i * 0.03), y - 0.22 - i * 0.09, -1.25], [x + side * (0.62 - i * 0.05), y - 0.28 - i * 0.09, -1.05],
        [x + side * (0.62 - i * 0.05), y - 0.30 - i * 0.09, -0.82]], 0.034, 5, 6), skin.exhaust);
    }
    engines.add(lathe([[0.10, -1.75], [0.14, -1.6], [0.13, -1.0], [0, -0.55]], 14, 10), skin.cheek, [x, y - 0.62, 0]);
    // A bomb under each inner wing.
    const bomb = x * 1.52;
    engines.add(lathe([[0, -1.02], [0.12, -0.86], [0.15, -0.5], [0.13, 0], [0.05, 0.42], [0, 0.5]], 16, 16), skin.store, [bomb, -0.62, 0.05]);
    engines.add(new CylinderGeometry(0.02, 0.02, 0.26, 6), skin.steel, [bomb, -0.42, -0.35]);
    for (let i = 0; i < 2; i++) engines.add(new BoxGeometry(0.34, 0.012, 0.17), skin.store, [bomb, -0.62, 0.42], [1, 1, 1], [0, 0, Math.PI / 4 + i * Math.PI / 2]);
    bulwarkPlane.add(propellerDisc([x, y, -2.2], 1.04));
  }
  bulwarkPlane.add(engines.mesh('Engine nacelles', paint));

  landingGear(bulwarkPlane, paint, aircraftDefinitions.bulwark.aerodynamics.gearHeight, [
    { x: 2.02, z: 0.10, top: -0.45, radius: 0.33, width: 0.20 }, { x: 0, z: -2.20, top: -0.72, radius: 0.22, width: 0.14 },
  ]);
  bubbleCabin(bulwarkPlane, 'bulwark', bulwarkHull, glass, eye,
    // The lip under the ball belongs to the socket, and the ball stands ahead of the collar.
    (p) => p.z < hullEdge(hullAngle(p.x, p.y, p.z)),
    (kit) => {
      // The gunner's side of the footwell: an arched frame behind the ball, and a deck.
      const z = -2.64, [width, height, rise] = hullAt(z), ring = new Shape(), arch = new Path();
      ring.absellipse(0, rise, width - 0.03, height - 0.03, 0, Math.PI * 2, false, 0);
      arch.moveTo(-0.50, -0.36);
      arch.lineTo(-0.50, 0.42);
      arch.quadraticCurveTo(-0.48, 0.74, -0.20, 0.76);
      arch.lineTo(0.20, 0.76);
      arch.quadraticCurveTo(0.48, 0.74, 0.50, 0.42);
      arch.lineTo(0.50, -0.36);
      arch.quadraticCurveTo(0.48, -0.46, 0.34, -0.46);
      arch.lineTo(-0.34, -0.46);
      arch.quadraticCurveTo(-0.48, -0.46, -0.50, -0.36);
      ring.holes.push(arch);
      kit.add(new ExtrudeGeometry(ring, { depth: 0.03, bevelEnabled: false, curveSegments: 20 }), cabinMaterials.structure, [0, 0, z]);
      kit.add(pipe([[-0.34, -0.45, z], [-0.49, -0.36, z], [-0.49, 0.42, z], [-0.42, 0.66, z], [-0.20, 0.75, z], [0.20, 0.75, z],
        [0.42, 0.66, z], [0.49, 0.42, z], [0.49, -0.36, z], [0.34, -0.45, z]], 0.022, 60, 7), cabinMaterials.frame);
      kit.add(new BoxGeometry(1.0, 0.03, 1.5), cabinMaterials.floor, [0, -0.47, -1.85]);
    });
}
