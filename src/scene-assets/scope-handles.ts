import {
  type BufferGeometry, BoxGeometry, CatmullRomCurve3, Color, CylinderGeometry, Float32BufferAttribute, Group, type Material, Mesh, type Object3D,
  TubeGeometry, Vector3,
} from '@iwsdk/core';
import type { Vec3 } from '../shared/flight-math.ts';
import { trigger } from './trigger.ts';
import { PaintMaterial } from '../look/paint-material.ts';

// The two handles of a laser scope and the crossbar behind them ([ADR 101](../../docs/adr/101-handles-show-their-push.md)).
// A push up or down tilts each arm away from the crossbar, which never moves, and a push to a side bends the rubber between its
// clamped ends, away from the straight rod behind it. `client/scope-grips.ts` moves them.

/** How far a full push tilts an arm, in radians, and bends the middle of its rubber, in metres. */
export const fullTilt = 0.50, fullBend = 0.024;
/** Half the length of the rubber that bends. */
export const bowHalf = 0.074;
/** How far each end of the crossbar slides in behind the scope while it is put away, in metres. */
export const barSlide = 0.158;
/** Where the middle of a grip is from its arm's hinge, and how high its top is over that. */
const reach = 0.084, gripTop = 0.080;

const steel = 0x8b9490, brass = 0xb8934a, cream = 0xfff3d2;
/** One material for every part that moves, so each draws once. */
const paint = new PaintMaterial({ vertexColors: true, gloss: 0.45, shadowed: true });
const rubber = new PaintMaterial({ color: 0x242725, shadowed: true });
const quarter = Math.PI / 2;
const rod = (radius: number, length: number, sides = 12) => new CylinderGeometry(radius, radius, length, sides);

function painted(parent: Object3D, geometry: BufferGeometry, hex: number, at: Vec3, turn: Vec3 = [0, 0, 0]) {
  const { r, g, b } = new Color(hex), { count } = geometry.getAttribute('position');
  geometry.setAttribute('color', new Float32BufferAttribute(Array.from({ length: count }, () => [r, g, b]).flat(), 3));
  return put(parent, geometry, paint, at, turn);
}
function put(parent: Object3D, geometry: BufferGeometry, material: Material, at: Vec3, turn: Vec3 = [0, 0, 0]) {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(...at);
  mesh.rotation.set(...turn);
  parent.add(mesh);
  return mesh;
}
function moving(parent: Object3D, name: string, at: Vec3 = [0, 0, 0]) {
  const group = new Group();
  group.name = name;
  group.userData.moving = true;
  group.position.set(...at);
  parent.add(group);
  return group;
}

export interface HandlePlace {
  /** The right arm's hinge on the scope's face, whose +Z is toward the gunner. */
  readonly hinge: Vec3;
  /** How far the crossbar is behind the hinge. It clears the finger on the trigger, whichever way the handles are pushed. */
  readonly behind: number;
  /** What the crossbar and its collars are made of, and the colour of the ends that slide out of it. */
  readonly bar: Material;
  readonly collar: Material;
  readonly tone: number;
  /**
   * Where the crossbar hangs from, above the middle of the face. Without it, the bar stands on two posts
   * from the scope's back, and `slides` in toward that by so many metres while the scope is put away.
   */
  readonly hanger?: number;
  readonly slides?: number;
}

export function scopeHandles(face: Object3D, { hinge: [x, y, z], behind, bar, collar, tone, hanger, slides = 0 }: HandlePlace) {
  const back = z - behind, sleeve = x - 0.010;
  const across = slides ? moving(face, 'Scope crossbar') : face;
  if (slides) across.userData.slides = slides;
  put(across, rod(0.0130, sleeve * 2, 14), bar, [0, y, back], [0, 0, quarter]);
  for (const side of [-1, 1] as const) {
    const name = side < 0 ? 'left' : 'right';
    put(across, rod(0.0155, 0.012, 14), collar, [side * sleeve, y, back], [0, 0, quarter]);
    if (slides) put(across, rod(0.0070, slides + 0.014), bar, [side * sleeve * 0.62, y, back + slides / 2 + 0.007], [quarter, 0, 0]);
    if (hanger !== undefined) {
      const path = [[0, hanger], [0.076, hanger - 0.032], [x + 0.006, y + 0.062], [x + 0.020, y + 0.006]].map(([u, v]) => new Vector3(side * u, v, back));
      put(face, new TubeGeometry(new CatmullRomCurve3(path), 16, 0.0070, 8), bar, [0, 0, 0]);
    }
    // The end of the crossbar, with the stripe that marks neutral.
    const end = moving(across, `Scope ${name} bar`, [0, y, back]);
    const tip = x + 0.158, inner = 0.050;
    painted(end, rod(0.0102, tip - inner), tone, [side * (tip + inner) / 2, 0, 0], [0, 0, quarter]);
    painted(end, new BoxGeometry(tip - x - 0.006, 0.0085, 0.003), cream, [side * (tip + x - 0.006) / 2, 0, 0.0100]);
    painted(end, rod(0.0140, 0.016, 14), brass, [side * tip, 0, 0], [0, 0, quarter]);

    // The arm swings in when the scope is put away, and what it carries tilts with the push.
    const arm = moving(face, `Scope ${name} arm`, [side * x, y, z]), bow = moving(arm, `Scope ${name} bow`);
    painted(bow, rod(0.0098, reach), steel, [side * reach / 2, 0, 0], [0, 0, quarter]);
    painted(bow, rod(0.0045, bowHalf * 2, 8), cream, [side * reach, 0, -0.006]);
    for (const at of [-1, 1]) {
      painted(bow, rod(0.0135, 0.012), steel, [side * reach, at * bowHalf, 0.006]);
      painted(bow, new BoxGeometry(0.016, 0.009, 0.026), steel, [side * reach, at * bowHalf, -0.004]);
    }
    const flexible = new CylinderGeometry(0.0165, 0.0165, bowHalf * 2 - 0.008, 14, 14), place = flexible.getAttribute('position');
    for (let i = 0; i < place.count; i++) {
      const fuller = 1 + 0.15 * Math.cos(place.getY(i) / bowHalf * quarter);
      place.setX(i, place.getX(i) * fuller);
      place.setZ(i, place.getZ(i) * fuller);
    }
    const grip = put(bow, flexible, rubber, [side * reach, 0, 0.010]);
    grip.name = `Scope ${name} grip`;
    grip.userData.lamp = true;
    // The trigger sits on the upper clamp, and leans on it as the rubber under it bends, to stay before the finger.
    const lean = moving(bow, `Scope ${name} lean`, [side * reach, gripTop, 0.010]);
    const pull = trigger(`Scope ${name} trigger`, ['fire'], { top: gripTop, front: 0.021, tray: 0.030, slope: 0.40 });
    pull.position.y = -gripTop;
    lean.add(pull);
  }
}
