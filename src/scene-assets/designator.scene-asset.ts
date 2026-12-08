import { CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial } from '@iwsdk/core';
import { box } from './geometry.ts';

// The gunner's handheld laser designator ([ADR 63](../../docs/adr/63-gunner-tools.md)): a pistol grip under a
// boxy body with a red lens at the front, and LASER in raised stencil letters on top so the tool names itself.
// Two lamps on the back show the missiles left. The origin is the controller's grip point, where the palm closes on
// the handle; the beam leaves the lens along -Z.
// `client/laser-view.ts` draws one in its clip or in the gunner's hand, and one for the crewmate's figure.

const housing = new MeshLambertMaterial({ color: 0x4a5040 });
const grip = new MeshLambertMaterial({ color: 0x24261f });
const plate = new MeshLambertMaterial({ color: 0xd9b84a });
const ink = new MeshLambertMaterial({ color: 0x1c1d19 });
const glass = new MeshBasicMaterial({ color: 0xff3326 });

/** The lens in the model's frame: where the beam starts. */
export const designatorLens = [0, 0.055, -0.155] as const;

const top = 0.083;
type Stroke = readonly [x1: number, y1: number, x2: number, y2: number];
/** Stencil strokes for each letter in a unit box, x across and y up. */
const letters: Record<string, readonly Stroke[]> = {
  L: [[0, 0, 0, 1], [0, 0, 1, 0]],
  A: [[0, 0, 0, 1], [1, 0, 1, 1], [0, 1, 1, 1], [0, 0.5, 1, 0.5]],
  S: [[0, 1, 1, 1], [0, 0.5, 0, 1], [0, 0.5, 1, 0.5], [1, 0, 1, 0.5], [0, 0, 1, 0]],
  E: [[0, 0, 0, 1], [0, 1, 1, 1], [0, 0.5, 0.8, 0.5], [0, 0, 1, 0]],
  R: [[0, 0, 0, 1], [0, 1, 1, 1], [1, 0.5, 1, 1], [0, 0.5, 1, 0.5], [0.35, 0.5, 1, 0]],
};

/**
 * Lays `word` flat on top of the body, read from behind the tool with the tops of the letters toward the lens,
 * as the gunner sees it in their hand.
 */
function stencil(parent: Group, word: string, width: number, height: number, gap: number, z: number) {
  const stroke = width * 0.2;
  const start = -(word.length * width + (word.length - 1) * gap) / 2;
  for (let i = 0; i < word.length; i++) {
    const left = start + i * (width + gap);
    for (const [x1, y1, x2, y2] of letters[word[i]]) {
      const ax = left + x1 * width, az = z - y1 * height, bx = left + x2 * width, bz = z - y2 * height;
      const length = Math.hypot(bx - ax, bz - az) + stroke;
      const part = box(parent, [stroke, 0.0012, length], ink, [(ax + bx) / 2, top + 0.0016, (az + bz) / 2]);
      part.rotation.y = Math.atan2(ax - bx, az - bz);
    }
  }
}

export const designator = new Group();
designator.name = 'Laser designator';
// The handle leans back a little, as a pistol's does, and sits under the body's rear half.
const handle = box(designator, [0.032, 0.105, 0.042], grip, [0, -0.008, 0.012]);
handle.rotation.x = 0.26;
box(designator, [0.012, 0.004, 0.05], grip, [0, -0.012, -0.04], 'Trigger guard');
box(designator, [0.062, 0.056, 0.17], housing, [0, designatorLens[1], -0.065]);
box(designator, [0.058, 0.0014, 0.115], plate, [0, top + 0.0007, -0.062]);
stencil(designator, 'LASER', 0.0085, 0.013, 0.0025, -0.055);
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
