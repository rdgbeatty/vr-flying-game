import {
  CapsuleGeometry, Color, CylinderGeometry, Float32BufferAttribute, Group, Mesh, SphereGeometry, TorusGeometry, type BufferGeometry,
} from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';

// A crewmate seen from the other seat: a helmet with a dark visor and no face, a flight suit with a harness, and
// gloves. Coordinates are seat-local, with the seat's eye at the origin and the seat facing -Z, and the body fits
// `crewSeat` in `cabin.ts` (cushion top about 0.63 m below the eye, seat back 0.33 m behind it).
//
// `client/crew-figure.ts` drives the named parts:
//   `Crew helmet`: origin at the eye, follows the head pose.
//   `Crew torso`: origin at the hips, leans toward the head.
//   `Crew legs`: fixed in the seat.
//   `Crew upper arm L/R`, `Crew forearm L/R`: unit length along +Z from the joint, stretched between joints.
//   `Crew glove L/R`: origin at the controller grip, follows the hand pose.

// Squadron kit: a tan flying suit, brown leather and a cream helmet with a red stripe. The cockpit's shadow falls on it.
// Cloth and leather are one draw a part, and the hard, shiny helmet another; each part's colour is in its corners.
const cloth = new PaintMaterial({ vertexColors: true, gloss: 0.08, shadowed: true });
const hard = new PaintMaterial({ vertexColors: true, gloss: 0.7, shadowed: true });
const suit = [cloth, 0xa8804f] as const;
const harness = [cloth, 0x33302a] as const;
const leather = [cloth, 0x4a3122] as const;
const helmetShell = [hard, 0xe9e2cc] as const;
const stripe = [hard, 0xa8322c] as const;
const visor = [hard, 0x141d24] as const;
type Kit = readonly [PaintMaterial, number];

/** A copy of a geometry with every corner in one colour. */
function dyed(geometry: BufferGeometry, hex: number) {
  const color = new Color(hex), result = geometry.clone(), { count } = result.getAttribute('position');
  result.setAttribute('color', new Float32BufferAttribute(Array.from({ length: count }, () => [color.r, color.g, color.b]).flat(), 3));
  return result;
}

/** The hip joint and each shoulder, seat-local, before the torso leans. */
export const crewHip = [0, -0.58, 0.20] as const;
export const crewShoulder = [0.19, -0.19, 0.20] as const;
export const crewUpperArm = 0.29;
export const crewForearm = 0.29;

function part(parent: Group, geometry: BufferGeometry, [material, color]: Kit, position: [number, number, number],
  scale?: [number, number, number], rotation?: [number, number, number]) {
  const mesh = new Mesh(dyed(geometry, color), material);
  mesh.position.set(...position);
  if (scale) mesh.scale.set(...scale);
  if (rotation) mesh.rotation.set(...rotation);
  parent.add(mesh);
  return mesh;
}

const sphere = new SphereGeometry(1, 16, 10);
const lowSphere = new SphereGeometry(1, 10, 7);

export const crewFigure = new Group();
crewFigure.name = 'Crew figure';

// The helmet: a shell behind and above the eye, a visor wrapping the front, and a collar over the neck.
const helmet = new Group();
helmet.name = 'Crew helmet';
part(helmet, sphere, helmetShell, [0, 0.035, 0.075], [0.135, 0.145, 0.155]);
part(helmet, new SphereGeometry(1, 16, 8, Math.PI * 1.12, Math.PI * 0.76, Math.PI * 0.32, Math.PI * 0.36), visor,
  [0, 0.025, 0.07], [0.142, 0.150, 0.162]);
// The stripe runs over the crown from the visor to the neck.
part(helmet, new TorusGeometry(1, 0.13, 4, 28, Math.PI * 1.05).rotateY(Math.PI / 2), stripe,
  [0, 0.035, 0.075], [0.105, 0.1405, 0.1505], [-0.35, 0, 0]);
part(helmet, new CylinderGeometry(0.06, 0.065, 0.16, 10), suit, [0, -0.10, 0.11]);
crewFigure.add(helmet);

// The torso from the hips, with a collar, shoulders and a dark harness over the suit.
const torso = new Group();
torso.name = 'Crew torso';
torso.position.set(...crewHip);
const height = crewShoulder[1] - crewHip[1];
part(torso, new CapsuleGeometry(0.15, 0.20, 4, 12), suit, [0, height * 0.52, 0], [1.15, 1, 0.72]);
part(torso, lowSphere, suit, [crewShoulder[0], height, 0], [0.075, 0.07, 0.075]);
part(torso, lowSphere, suit, [-crewShoulder[0], height, 0], [0.075, 0.07, 0.075]);
part(torso, new CylinderGeometry(0.075, 0.09, 0.07, 12), suit, [0, height + 0.05, -0.01]);
for (const side of [-1, 1]) {
  part(torso, new CylinderGeometry(0.018, 0.018, 0.40, 5), harness, [side * 0.09, height * 0.55, -0.11],
    undefined, [0.18, 0, side * 0.08]);
}
part(torso, new CylinderGeometry(0.03, 0.03, 0.34, 6), harness, [0, 0.10, -0.08], [1, 1, 0.5], [0, 0, Math.PI / 2]);
crewFigure.add(torso);

// Thighs along the cushion and shins down to the floor, knees slightly apart.
const legs = new Group();
legs.name = 'Crew legs';
const thigh = new CapsuleGeometry(0.075, 0.34, 4, 10).rotateX(Math.PI / 2);
const shin = new CapsuleGeometry(0.06, 0.34, 4, 10);
const boot = new CapsuleGeometry(0.055, 0.12, 4, 8).rotateX(Math.PI / 2);
for (const side of [-1, 1]) {
  part(legs, thigh, suit, [side * 0.11, crewHip[1] - 0.02, crewHip[2] - 0.24], undefined, [0.06, side * 0.04, 0]);
  part(legs, shin, suit, [side * 0.12, crewHip[1] - 0.25, crewHip[2] - 0.50], undefined, [0.25, 0, 0]);
  part(legs, boot, harness, [side * 0.12, crewHip[1] - 0.47, crewHip[2] - 0.60]);
}
crewFigure.add(legs);

// Arm segments run from z = 0 to 1 so they can be stretched between joints.
const upperArm = new CylinderGeometry(0.052, 0.045, 1, 8).rotateX(Math.PI / 2).translate(0, 0, 0.5);
const forearm = new CylinderGeometry(0.044, 0.038, 1, 8).rotateX(Math.PI / 2).translate(0, 0, 0.5);
// A gloved fist around a controller grip: knuckles forward of the grip point and a cuff behind it.
const fist = new Group();
part(fist, sphere, leather, [0, 0, -0.01], [0.045, 0.055, 0.065]);
part(fist, new CylinderGeometry(0.045, 0.05, 0.07, 10), leather, [0, -0.005, 0.07], undefined, [Math.PI / 2, 0, 0]);
part(fist, lowSphere, leather, [0, 0.025, -0.03], [0.02, 0.03, 0.035]);

for (const side of ['L', 'R'] as const) {
  const upper = new Group();
  upper.name = `Crew upper arm ${side}`;
  part(upper, upperArm, suit, [0, 0, 0]);
  const lower = new Group();
  lower.name = `Crew forearm ${side}`;
  part(lower, forearm, suit, [0, 0, 0]);
  const glove = fist.clone();
  glove.name = `Crew glove ${side}`;
  crewFigure.add(upper, lower, glove);
}
