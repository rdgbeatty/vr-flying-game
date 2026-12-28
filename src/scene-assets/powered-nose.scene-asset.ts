import {
  BufferGeometry, CapsuleGeometry, Float32BufferAttribute, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, Object3D, SphereGeometry,
  TorusGeometry, TubeGeometry, Vector3, CatmullRomCurve3,
} from '@iwsdk/core';
import { airframeMaterial, canopyGlass, skin } from '../look/airframe-material.ts';
import { aircraftDefinitions } from '../shared/aircraft.ts';
import type { Vec3 } from '../shared/flight-math.ts';
import { lathe, pipe, Skins } from './airframe.ts';
import { noseBall } from './bulwark-shape.ts';
import { cabinMaterials } from './cabin.ts';
import { box } from './geometry.ts';
import { trigger, triggerBlock } from './trigger.ts';
import { PaintMaterial, rolePaint } from '../look/paint-material.ts';

const metal = rolePaint('frame', 0x344741);
const steel = rolePaint('metal', 0x4b524a);
const rubber = rolePaint('pad', 0x242725);
const fabric = rolePaint('seat', 0x655b46);
const wall = rolePaint('wall', 0x344741);
const dash = rolePaint('dash', 0x344741);
const black = rolePaint('dark', 0x161c1e);
const cream = new PaintMaterial({ color: 0xe6dcb8, gloss: 0.6, shadowed: true });
const lamp = new MeshBasicMaterial({ color: 0xb5c984 });
const glazing = new MeshBasicMaterial({
  color: 0xafd0d3, transparent: true, opacity: 0.075, depthWrite: false, side: DoubleSide,
});
const sphere = new SphereGeometry(1, 20, 12);

function oval(parent: Group, name: string, material: PaintMaterial | MeshBasicMaterial,
  scale: [number, number, number], x: number, y: number, z: number, geometry = sphere) {
  const part = new Mesh(geometry, material);
  part.name = name;
  part.scale.set(...scale);
  part.position.set(x, y, z);
  parent.add(part);
  return part;
}

function rib(parent: Group, name: string, points: readonly [number, number, number][], radius = 0.016) {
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
    const tube = new Mesh(barrel, black);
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
 * The Bulwark's nose ball after the ERCO bow turret: a glazed ball that tips between two cheeks, which turn with it on a
 * ring in the hull's lip. Origin at the authoritative aim pivot, the ball's centre, forward along negative Z.
 */
export const poweredNose = new Group();
poweredNose.name = 'Powered nose assembly';
/** Turns with the guns but does not tip. */
const cheeks = new Group();
cheeks.name = 'Turret cheeks';
const swivel = new Group();
swivel.name = 'Turret swivel';
poweredNose.add(cheeks, swivel);
{
  const radius = noseBall.radius, paint = airframeMaterial('bulwark'), tipping = new Skins(), turning = new Skins();
  const { gun, muzzle } = { gun: aircraftDefinitions.bulwark.aimMount.muzzleOffset, muzzle: aircraftDefinitions.bulwark.aimMount.muzzle };
  /** A frame bar on the ball through directions given for 0 to 1. */
  const bar = (at: (t: number) => Vec3, thickness: number, points = 36, reach = 1.004) => pipe(Array.from({ length: points + 1 }, (_, i): Vec3 => {
    const p = at(i / points), length = Math.hypot(...p);
    return [p[0] / length * radius * reach, p[1] / length * radius * reach, p[2] / length * radius * reach];
  }), thickness, Math.round(points * 1.5), 6);
  // Solid lower shell with a sill, and the window frame and bows of the glazing.
  const sill = -0.30, round = Math.sqrt(1 - sill * sill), shellTop = Math.acos(sill);
  const lower = new SphereGeometry(radius * 1.004, 40, 16, 0, Math.PI * 2, shellTop, Math.PI - shellTop);
  tipping.add(lower, skin.shell);
  tipping.add(bar((t) => [Math.cos(t * Math.PI * 2) * round, sill, Math.sin(t * Math.PI * 2) * round], 0.020, 48), skin.frame);
  const half = 0.30, low = -0.24, high = 0.52;
  tipping.add(bar((t) => {
    // A window with rounded corners, projected onto the ball.
    const angle = t * Math.PI * 2, k = (Math.abs(Math.cos(angle)) ** 5 + Math.abs(Math.sin(angle)) ** 5) ** (-1 / 5);
    const x = Math.cos(angle) * k * half, y = (low + high) / 2 + Math.sin(angle) * k * (high - low) / 2;
    return [x, y, -Math.sqrt(1 - x * x - y * y)];
  }, 0.017, 48), skin.frame);
  for (const side of [-1, 1]) {
    tipping.add(bar((t) => [side * (0.30 - 0.04 * Math.sin(t * Math.PI)), Math.sin(0.50 + t * 2), -Math.cos(0.50 + t * 2)], 0.014), skin.frame);
  }
  tipping.add(bar((t) => [Math.sin(-1.10 + t * 2.20) * 0.98, Math.cos(-1.10 + t * 2.20) * 0.98, 0.02], 0.014), skin.frame);
  const rod = (front: number, back: number, length: number) => new CylinderGeometry(front, back, length, 12).rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    // The gun leaves the ball through a painted blister, then a dark sleeve and barrel.
    const x = side * gun;
    tipping.add(sphere, skin.shell, [x, 0, -0.60], [0.135, 0.125, 0.22]);
    tipping.add(rod(0.066, 0.075, 0.12), skin.dark, [x, 0, -0.82]).add(rod(0.040, 0.044, 0.30), skin.steel, [x, 0, -0.95]);
    tipping.add(rod(0.026, 0.026, 0.14), skin.dark, [x, 0, -1.10]).add(rod(0.036, 0.032, 0.06), skin.dark, [x, 0, -muzzle + 0.03]);
    for (let i = 0; i < 4; i++) tipping.add(rod(0.046, 0.046, 0.012), skin.dark, [x, 0, -0.86 - i * 0.055]);
    const tip = new Object3D();
    tip.name = 'Muzzle';
    tip.position.set(x, 0, -muzzle);
    swivel.add(tip);

    // The cheek: an arch on the ball either side, widening into the turning ring.
    const rows = 22, columns = 14, top = 0.60, reach = radius + 0.046, positions: number[] = [], index: number[] = [];
    const front: Vec3[] = [], back: Vec3[] = [];
    for (let i = 0; i <= rows; i++) {
      const up = -0.98 + (top + 0.98) * Math.sin(i / rows * Math.PI / 2);
      const wide = up > 0 ? 0.50 * Math.sqrt(Math.max(0, 1 - (up / top) ** 2)) : 0.50 + 0.36 * up * up;
      for (let j = 0; j <= columns; j++) {
        const across = (j / columns * 2 - 1) * wide;
        const p: Vec3 = [side * Math.cos(up) * Math.cos(across) * reach, Math.sin(up) * reach, Math.cos(up) * Math.sin(across) * reach];
        positions.push(...p);
        if (j === 0) front.push(p);
        if (j === columns) back.unshift(p);
      }
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < columns; j++) {
      const a = i * (columns + 1) + j, d = a + columns + 1;
      index.push(...(side > 0 ? [a, d, a + 1, a + 1, d, d + 1] : [a, a + 1, d, a + 1, d + 1, d]));
    }
    const arch = new BufferGeometry();
    arch.setAttribute('position', new Float32BufferAttribute(positions, 3));
    arch.setIndex(index);
    arch.computeVertexNormals();
    turning.add(arch, skin.cheek);
    const shrink = (radius + 0.026) / reach;
    turning.add(pipe([...front, ...back.slice(1)].map(([px, py, pz]): Vec3 => [px * shrink, py * shrink, pz * shrink]), 0.024, 72, 6), skin.cheek);
    turning.add(new CylinderGeometry(0.075, 0.09, 0.03, 20).rotateZ(-side * Math.PI / 2), skin.cheek, [side * (reach + 0.002), 0, 0]);
    turning.add(new CylinderGeometry(0.024, 0.027, 0.04, 6).rotateZ(-side * Math.PI / 2), skin.steel, [side * (reach + 0.012), 0, 0]);
  }
  turning.add(lathe([[0.40, -0.02], [0.56, 0.0], [0.60, 0.04], [0.575, 0.10], [0.53, 0.12]], 40, 12).rotateX(-Math.PI / 2), skin.cheek, [0, -0.72, 0]);
  // The gunner's seat, seen from the pilot's footwell window. Gunners see their own.
  const seat = new Mesh(new CapsuleGeometry(0.15, 0.16, 5, 14).scale(1.25, 1, 0.34), cabinMaterials.upholstery);
  seat.name = 'Seat back';
  seat.position.set(0, -0.18, 0.72);
  const cushion = new Mesh(new CapsuleGeometry(0.16, 0.12, 4, 12).rotateZ(Math.PI / 2).scale(1, 0.25, 1), cabinMaterials.upholstery);
  cushion.name = 'Seat cushion';
  cushion.position.set(0, -0.40, 0.50);
  const lining = new Mesh(new SphereGeometry(radius * 0.985, 36, 14, 0, Math.PI * 2, shellTop, Math.PI - shellTop), cabinMaterials.lining);
  lining.name = 'Shell lining';
  const glass = new Mesh(new SphereGeometry(radius, 32, 24), canopyGlass);
  glass.name = 'Glazed ball';
  glass.renderOrder = 6;
  swivel.add(tipping.mesh('Ball frame and guns', paint), lining, glass);
  cheeks.add(turning.mesh('Cheeks and ring', paint), seat, cushion);
}

/** Cockpit origin is the seated eye. */
export const poweredNoseInterior = new Group();
poweredNoseInterior.name = 'Powered nose interior';
const [, gunnerEye] = aircraftDefinitions.bulwark.stations;
const ballAt = noseBall.center.map((value, axis) => value - gunnerEye.eye[axis]) as Vec3;
oval(poweredNoseInterior, 'Clear observation bubble', glazing, [noseBall.radius, noseBall.radius, noseBall.radius], ...ballAt);
const lowerCage = new Group();
lowerCage.name = 'Moving lower cage';
poweredNoseInterior.add(lowerCage);
const pivot = new Group();
pivot.name = 'Local nose gimbal';
poweredNoseInterior.add(pivot);
barrels(pivot);

for (const side of [-1, 1]) {
  // Bows on the ball, well to either side of the forward view.
  rib(poweredNoseInterior, 'Slender canopy bow', Array.from({ length: 9 }, (_, i): [number, number, number] => {
    const up = -0.45 + i / 8 * 2.6, x = side * 0.62, k = Math.sqrt(1 - x * x) * 0.985 * noseBall.radius;
    return [ballAt[0] + x * noseBall.radius, ballAt[1] + Math.sin(up) * k, ballAt[2] - Math.cos(up) * k];
  }));
  rib(lowerCage, 'Lower moving sill', [[side * 0.60, -0.72, 0.02], [side * 0.68, -0.69, -0.45],
    [side * 0.44, -0.72, -0.86]], 0.035);
  oval(poweredNoseInterior, 'Side bearing housing', wall, [0.10, 0.15, 0.20], side * 0.70, ballAt[1], ballAt[2]);
}
const hatch = new Mesh(new TorusGeometry(0.68, 0.028, 6, 28), metal);
hatch.name = 'Rear entry ring';
hatch.position.set(0, -0.22, 0.26);
poweredNoseInterior.add(hatch);
oval(poweredNoseInterior, 'Padded seatback', fabric, [0.30, 0.46, 0.085], 0, -0.37, 0.29);
oval(poweredNoseInterior, 'Seat cushion', fabric, [0.30, 0.07, 0.31], 0, -0.65, 0.04);
box(poweredNoseInterior, [0.83, 0.08, 0.53], rubber, [0, -0.78, -0.14], 'Footwell');
box(poweredNoseInterior, [0.48, 0.075, 0.17], dash, [0, -0.55, -0.49], 'Low station panel');
oval(poweredNoseInterior, 'Round status gauge', rubber, [0.058, 0.058, 0.028], -0.32, -0.43, -0.57);
oval(poweredNoseInterior, 'Gauge face', cream, [0.037, 0.037, 0.004], -0.32, -0.43, -0.542);
oval(poweredNoseInterior, 'Readiness lamp', lamp, [0.022, 0.022, 0.014], 0.31, -0.455, -0.53);
box(poweredNoseInterior, [0.10, 0.048, 0.04], rubber, [0.37, -0.50, -0.53], 'Intercom fitting');

/**
 * The ball turret interior, inspired by the Sperry ball. The gunner's eye is the pivot, so the guns sit
 * either side of the head. The sight is drawn in the world (`client/gun-sight.ts`). Glazing replaces most of the
 * real armoured shell.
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
box(ballTurretInterior, [0.30, 0.07, 0.15], dash, [0.30, -0.49, -0.50], 'Low station panel');
oval(ballTurretInterior, 'Readiness lamp', lamp, [0.022, 0.022, 0.014], 0.31, -0.455, -0.53);
const ballCage = new Group();
ballCage.name = 'Moving lower cage';
ballTurretInterior.add(ballCage);
const ballGimbal = new Group();
ballGimbal.name = 'Local nose gimbal';
ballTurretInterior.add(ballGimbal);
// Level with the eye, which is the pivot, so the tips are where the server fires from (`muzzle` 1.25, `muzzleOffset` 0.3).
barrels(ballGimbal, 0.30, 0, 0.80, -0.46, 0.55);

/** The belly ball seen from outside. Origin at the pivot; the fixed ring sits in the fuselage above it. */
export const bellyTurret = new Group();
bellyTurret.name = 'Belly ball turret';
const bellySwivel = new Group();
bellySwivel.name = 'Turret swivel';
{
  const bomberPaint = airframeMaterial('bomber'), fixed = new Skins(), turning = new Skins();
  fixed.add(new TorusGeometry(0.47, 0.06, 10, 40).rotateX(Math.PI / 2), skin.cheek, [0, 0.30, 0]);
  bellyTurret.add(fixed.mesh('Fixed belly ring', bomberPaint));
  turning.add(new SphereGeometry(0.48, 36, 24), skin.shell);
  turning.add(new TorusGeometry(0.27, 0.022, 8, 32), skin.frame, [0, 0, -0.405]);
  for (const angle of [Math.PI / 4, -Math.PI / 4]) turning.add(new CapsuleGeometry(0.011, 0.5, 3, 6), skin.frame, [0, 0, -0.482], [1, 1, 1], [0, 0, angle]);
  turning.add(new SphereGeometry(1, 24, 14), skin.visor, [0, 0, -0.42], [0.255, 0.255, 0.065]);
  const rod = (front: number, back: number, length: number) => new CylinderGeometry(front, back, length, 12).rotateX(Math.PI / 2);
  // Level with the pivot, so the tips are where the server fires from.
  const { muzzle, muzzleOffset } = aircraftDefinitions.bomber.aimMount;
  for (const side of [-1, 1]) {
    const x = side * muzzleOffset;
    turning.add(new SphereGeometry(1, 16, 10), skin.shell, [x, 0, -0.38], [0.10, 0.10, 0.16]);
    turning.add(rod(0.034, 0.040, 0.52), skin.steel, [x, 0, -0.72]).add(rod(0.022, 0.022, 0.24), skin.dark, [x, 0, -1.09]);
    turning.add(rod(0.031, 0.028, 0.06), skin.dark, [x, 0, -muzzle + 0.03]);
    for (let i = 0; i < 5; i++) turning.add(rod(0.042, 0.042, 0.012), skin.dark, [x, 0, -0.62 - i * 0.07]);
    const tip = new Object3D();
    tip.name = 'Muzzle';
    tip.position.set(x, 0, -muzzle);
    bellySwivel.add(tip);
  }
  bellySwivel.add(turning.mesh('Ball shell', bomberPaint));
}
bellyTurret.add(bellySwivel);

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
box(poweredYoke, [0.11, 0.065, 0.07], black, [0, yokeGripHeight + 0.005, 0.01], 'Control head');
const bar = new Mesh(new CapsuleGeometry(0.02, 0.29, 4, 12).rotateZ(Math.PI / 2), steel);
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
  // A or X on the controller, under the same thumb. The client lights it while it would launch a Seeker.
  const button = new Mesh(thumb, lamp);
  button.name = side < 0 ? 'Nose left button' : 'Nose right button';
  button.position.set(0.16 * side - 0.008 * side, yokeGripHeight + 0.075, 0);
  poweredYoke.add(button);
  const block = new Mesh(triggerBlock, steel);
  block.position.set(0.118 * side, yokeGripHeight + 0.062, 0.004);
  poweredYoke.add(block);
  const pull = trigger(side < 0 ? 'Nose left trigger' : 'Nose right trigger', side as 1 | -1);
  pull.position.set(0.118 * side, yokeGripHeight + 0.056, 0.010);
  poweredYoke.add(pull);
}
