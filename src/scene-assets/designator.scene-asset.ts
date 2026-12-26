import { CylinderGeometry, Group, Mesh, MeshBasicMaterial } from '@iwsdk/core';
import { box } from './geometry.ts';
import { stencil } from './stencil.ts';
import { PaintMaterial } from '../look/paint-material.ts';

// The gunner's handheld laser designator ([ADR 63](../../docs/adr/63-gunner-tools.md)): a pistol grip under a
// boxy body with a red lens at the front, and LASER in raised stencil letters on top so the tool names itself.
// Two lamps on the back show the missiles left. The origin is the controller's grip point, where the palm closes on
// the handle; the beam leaves the lens along -Z.
// `client/laser-view.ts` draws one in its clip or in the gunner's hand, and one for the crewmate's figure.

const housing = new PaintMaterial({ color: 0x4a5040, shadowed: true });
const grip = new PaintMaterial({ color: 0x24261f, shadowed: true });
const plate = new PaintMaterial({ color: 0xd9b84a, shadowed: true });
const ink = new PaintMaterial({ color: 0x1c1d19, shadowed: true });
const glass = new MeshBasicMaterial({ color: 0xff3326 });

/** The lens in the model's frame: where the beam starts. */
export const designatorLens = [0, 0.055, -0.155] as const;

const top = 0.083;

export const designator = new Group();
designator.name = 'Laser designator';
// The handle leans back a little, as a pistol's does, and sits under the body's rear half.
const handle = box(designator, [0.032, 0.105, 0.042], grip, [0, -0.008, 0.012]);
handle.rotation.x = 0.26;
box(designator, [0.012, 0.004, 0.05], grip, [0, -0.012, -0.04], 'Trigger guard');
box(designator, [0.062, 0.056, 0.17], housing, [0, designatorLens[1], -0.065]);
box(designator, [0.058, 0.0014, 0.115], plate, [0, top + 0.0007, -0.062]);
stencil(designator, 'LASER', 0.0085, 0.013, 0.0025, -0.055, top, ink);
const bezel = new Mesh(new CylinderGeometry(0.024, 0.026, 0.024, 16).rotateX(Math.PI / 2), grip);
bezel.position.set(designatorLens[0], designatorLens[1], designatorLens[2] + 0.012);
designator.add(bezel);
const lens = new Mesh(new CylinderGeometry(0.018, 0.018, 0.004, 16).rotateX(Math.PI / 2), glass);
lens.name = 'Designator lens';
lens.position.set(...designatorLens);
designator.add(lens);
// Each lamp has its own material so the client can light it.
for (const [index, x] of [[1, -0.014], [2, 0.014]] as const) {
  const lamp = box(designator, [0.014, 0.014, 0.004], new MeshBasicMaterial({ color: 0x2b2e27 }),
    [x, designatorLens[1] + 0.008, 0.0215], `Designator lamp ${index}`);
  lamp.userData.lamp = true;
}
