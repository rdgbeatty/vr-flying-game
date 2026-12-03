import {
  CapsuleGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, Object3D,
  PlaneGeometry, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, CatmullRomCurve3,
} from '@iwsdk/core';
import { aircraftDefinitions } from '../shared/aircraft.ts';
import { box } from './geometry.ts';

const skin = new MeshLambertMaterial({ color: 0x687367 });
const metal = new MeshLambertMaterial({ color: 0x344741 });
const steel = new MeshLambertMaterial({ color: 0x4b524a });
const rubber = new MeshLambertMaterial({ color: 0x242725 });
const fabric = new MeshLambertMaterial({ color: 0x655b46 });
const cream = new MeshBasicMaterial({ color: 0xdcd3af });
const lamp = new MeshBasicMaterial({ color: 0xb5c984 });
const glazing = new MeshBasicMaterial({
  color: 0xafd0d3, transparent: true, opacity: 0.075, depthWrite: false, side: DoubleSide,
});
const lens = new MeshBasicMaterial({
  color: 0xb3d5ac, transparent: true, opacity: 0.16, depthWrite: false, side: DoubleSide,
});
const sphere = new SphereGeometry(1, 20, 12);
const halfShell = new SphereGeometry(1, 24, 14, 0, Math.PI * 2, Math.PI * 0.70, Math.PI * 0.30);

function oval(parent: Group, name: string, material: MeshLambertMaterial | MeshBasicMaterial,
  scale: [number, number, number], x: number, y: number, z: number, geometry = sphere) {
  const part = new Mesh(geometry, material);
  part.name = name;
  part.scale.set(...scale);
  part.position.set(x, y, z);
  parent.add(part);
  return part;
}

function rib(parent: Group, name: string, points: [number, number, number][], radius = 0.016) {
  const curve = new CatmullRomCurve3(points.map((point) => new Vector3(...point)));
  const part = new Mesh(new TubeGeometry(curve, 16, radius, 5), metal);
  part.name = name;
  parent.add(part);
}

function barrels(parent: Group, width = 0.51, y = 0, length = 0.69, start = -0.50, boot = 1) {
  const barrel = new CylinderGeometry(0.028, 0.04, length, 8).rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    const x = side * width;
    oval(parent, 'Protective barrel boot', rubber, [0.11 * boot, 0.10 * boot, 0.18 * boot], x, y, start - 0.10 * boot);
    const tube = new Mesh(barrel, steel);
    tube.name = 'Arcade gun barrel';
    tube.position.set(x, y, start - length / 2 + 0.01);
    parent.add(tube);
    const tip = new Object3D();
    tip.name = 'Muzzle';
    tip.position.set(x, y, start - length + 0.01);
    parent.add(tip);
  }
}

/**
 * A small reflector sight glass, centred on the gunner's eye line along the bore. The reticle itself is drawn
 * out in the world where the rounds will strike (`client/gun-sight.ts`), so the glass only frames it. It has no
 * housing, which at eye level would hide the ground just below the aim.
 */
function reflectorSight(parent: Group, x: number, y: number, z: number) {
  const sight = new Group();
  sight.name = 'Reflector sight';
  sight.position.set(x, y, z);
  parent.add(sight);
  const pane = new Mesh(new PlaneGeometry(0.14, 0.095), lens);
  sight.add(pane);
}

function ball(parent: Group) {
  oval(parent, 'Glazed ball', glazing, [0.87, 0.80, 0.93], 0, 0.06, -0.10);
  oval(parent, 'Lower shell', skin, [0.87, 0.795, 0.925], 0, 0.058, -0.10, halfShell);
  for (const side of [-1, 1]) {
    rib(parent, 'Curved glazing bow', [[side * 0.55, -0.48, -0.42], [side * 0.61, -0.03, -0.76],
      [side * 0.56, 0.48, -0.59], [side * 0.40, 0.72, -0.43]], 0.020);
  }
  barrels(parent);
}

/** Origin at the authoritative aim pivot, forward along negative Z. */
export const poweredNose = new Group();
poweredNose.name = 'Powered nose assembly';
const swivel = new Group();
swivel.name = 'Turret swivel';
poweredNose.add(swivel);
// Only the lower half of the collar is solid, so the pilot behind sees over it and through the glazed ball.
const collarMetal = new MeshLambertMaterial({ color: 0x344741, side: DoubleSide });
oval(poweredNose, 'Fixed nose collar', collarMetal, [0.94, 0.83, 0.41], 0, 0.02, 0.52,
  new SphereGeometry(1, 20, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2));
for (const side of [-1, 1]) {
  oval(poweredNose, 'Collar bearing', steel, [0.13, 0.23, 0.24], side * 0.85, -0.12, 0.36);
}
ball(swivel);

/** Cockpit origin is the seated eye. */
export const poweredNoseInterior = new Group();
poweredNoseInterior.name = 'Powered nose interior';
oval(poweredNoseInterior, 'Clear observation bubble', glazing, [0.87, 0.87, 0.93], 0, -0.17, -0.22);
const lowerCage = new Group();
lowerCage.name = 'Moving lower cage';
poweredNoseInterior.add(lowerCage);
const pivot = new Group();
pivot.name = 'Local nose gimbal';
poweredNoseInterior.add(pivot);
barrels(pivot);
// The gunner's eye, in the frame of the turret pivot.
const noseEye = aircraftDefinitions.bulwark.stations[1].eye.map((value, axis) => value - aircraftDefinitions.bulwark.aimMount.position[axis]);
reflectorSight(pivot, 0, noseEye[1], -0.85);

for (const side of [-1, 1]) {
  rib(poweredNoseInterior, 'Slender canopy bow', [[side * 0.57, -0.65, -0.49], [side * 0.68, -0.22, -0.81],
    [side * 0.62, 0.35, -0.69], [side * 0.46, 0.59, -0.49], [side * 0.37, 0.63, 0.35]]);
  rib(lowerCage, 'Lower moving sill', [[side * 0.63, -0.69, 0.12], [side * 0.68, -0.66, -0.45],
    [side * 0.47, -0.73, -0.83]], 0.035);
  oval(poweredNoseInterior, 'Side bearing housing', metal, [0.17, 0.16, 0.23], side * 0.62, -0.49, -0.43);
}
const hatch = new Mesh(new TorusGeometry(0.68, 0.028, 6, 28), metal);
hatch.name = 'Rear entry ring';
hatch.position.set(0, -0.20, 0.43);
poweredNoseInterior.add(hatch);
oval(poweredNoseInterior, 'Padded seatback', fabric, [0.30, 0.46, 0.085], 0, -0.37, 0.29);
oval(poweredNoseInterior, 'Seat cushion', fabric, [0.30, 0.07, 0.31], 0, -0.65, 0.04);
box(poweredNoseInterior, [0.83, 0.08, 0.53], rubber, [0, -0.78, -0.14], 'Footwell');
box(poweredNoseInterior, [0.48, 0.075, 0.17], metal, [0, -0.55, -0.49], 'Low station panel');
oval(poweredNoseInterior, 'Round status gauge', rubber, [0.058, 0.058, 0.028], -0.32, -0.43, -0.57);
oval(poweredNoseInterior, 'Gauge face', cream, [0.037, 0.037, 0.004], -0.32, -0.43, -0.542);
oval(poweredNoseInterior, 'Readiness lamp', lamp, [0.022, 0.022, 0.014], 0.31, -0.455, -0.53);
box(poweredNoseInterior, [0.10, 0.048, 0.04], rubber, [0.37, -0.50, -0.53], 'Intercom fitting');

/**
 * The ball turret interior, inspired by the Sperry ball. The gunner's eye is the pivot, so the guns sit
 * either side of the head and the sight hangs in front. Glazing replaces most of the real armoured shell.
 */
export const ballTurretInterior = new Group();
ballTurretInterior.name = 'Ball turret interior';
oval(ballTurretInterior, 'Clear ball glazing', glazing, [0.64, 0.64, 0.64], 0, -0.04, -0.04);
for (const side of [-1, 1]) {
  // The frames sit well to either side so the forward view through the glazing stays clear.
  const meridian = new Mesh(new TorusGeometry(0.47, 0.013, 5, 36), metal);
  meridian.name = 'Ball meridian frame';
  meridian.rotation.y = Math.PI / 2;
  meridian.position.set(side * 0.43, -0.04, -0.04);
  ballTurretInterior.add(meridian);
  box(ballTurretInterior, [0.07, 0.035, 0.20], rubber, [side * 0.16, -0.56, -0.34], 'Foot rest');
}
const equator = new Mesh(new TorusGeometry(0.55, 0.022, 5, 40), metal);
equator.name = 'Ball equator frame';
equator.rotation.x = Math.PI / 2;
equator.position.set(0, -0.34, -0.04);
ballTurretInterior.add(equator);
const windowRim = new Mesh(new TorusGeometry(0.27, 0.024, 6, 30), metal);
windowRim.name = 'Front window rim';
windowRim.position.set(0, -0.02, -0.62);
ballTurretInterior.add(windowRim);
const ballHatch = new Mesh(new TorusGeometry(0.34, 0.03, 6, 28), metal);
ballHatch.name = 'Rear hatch ring';
ballHatch.position.set(0, -0.06, 0.55);
ballTurretInterior.add(ballHatch);
oval(ballTurretInterior, 'Padded backrest', fabric, [0.26, 0.34, 0.07], 0, -0.30, 0.38);
box(ballTurretInterior, [0.30, 0.07, 0.15], metal, [0.30, -0.49, -0.50], 'Low station panel');
oval(ballTurretInterior, 'Readiness lamp', lamp, [0.022, 0.022, 0.014], 0.31, -0.455, -0.53);
const ballCage = new Group();
ballCage.name = 'Moving lower cage';
ballTurretInterior.add(ballCage);
const ballGimbal = new Group();
ballGimbal.name = 'Local nose gimbal';
ballTurretInterior.add(ballGimbal);
// Level with the eye, which is the pivot, so the tips are where the server fires from (`muzzle` 1.25, `muzzleOffset` 0.3).
barrels(ballGimbal, 0.30, 0, 0.80, -0.46, 0.55);
reflectorSight(ballGimbal, 0, 0, -0.58);

/** The belly ball seen from outside. Origin at the pivot; the fixed ring sits in the fuselage above it. */
export const bellyTurret = new Group();
bellyTurret.name = 'Belly ball turret';
const ring = new Mesh(new TorusGeometry(0.47, 0.06, 8, 32), metal);
ring.name = 'Fixed belly ring';
ring.rotation.x = Math.PI / 2;
ring.position.y = 0.30;
bellyTurret.add(ring);
const bellySwivel = new Group();
bellySwivel.name = 'Turret swivel';
bellyTurret.add(bellySwivel);
oval(bellySwivel, 'Ball shell', skin, [0.48, 0.48, 0.48], 0, 0, 0);
oval(bellySwivel, 'Armoured window', lens, [0.25, 0.25, 0.06], 0, 0, -0.45);
oval(bellySwivel, 'Window frame', metal, [0.29, 0.29, 0.04], 0, 0, -0.43);
// Level with the pivot, so the tips are where the server fires from (`muzzle` 1.25, `muzzleOffset` 0.3).
barrels(bellySwivel, 0.3, 0, 0.90, -0.36);

/**
 * The two-handed slewing control, after the ERCO and Sperry paired grips on a short column.
 * Origin at the column's floor pivot. The column bends toward the commanded direction and lifts
 * for elevation, so the grips go where the hands push them.
 */
export const yokeGripHeight = 0.24;
export const poweredYoke = new Group();
poweredYoke.name = 'Powered turret yoke';
const boot = new Mesh(new CylinderGeometry(0.045, 0.062, 0.05, 12), rubber);
boot.name = 'Column boot';
boot.position.y = 0.025;
poweredYoke.add(boot);
const column = new Mesh(new CylinderGeometry(0.022, 0.034, yokeGripHeight, 10), steel);
column.position.y = yokeGripHeight / 2;
poweredYoke.add(column);
box(poweredYoke, [0.11, 0.065, 0.07], metal, [0, yokeGripHeight + 0.005, 0.01], 'Control head');
const bar = new Mesh(new CapsuleGeometry(0.02, 0.29, 3, 8).rotateZ(Math.PI / 2), metal);
bar.position.y = yokeGripHeight;
poweredYoke.add(bar);
const handle = new CapsuleGeometry(0.026, 0.084, 4, 9);
const thumb = new CylinderGeometry(0.012, 0.012, 0.012, 10);
for (const side of [-1, 1]) {
  const grip = new Mesh(handle, rubber);
  grip.name = side < 0 ? 'Nose left grip' : 'Nose right grip';
  grip.position.set(0.16 * side, yokeGripHeight, 0);
  grip.rotation.z = 0.12 * side;
  poweredYoke.add(grip);
  const button = new Mesh(thumb, lamp);
  button.name = 'Thumb fire button';
  button.position.set(0.16 * side - 0.008 * side, yokeGripHeight + 0.075, 0);
  poweredYoke.add(button);
}
