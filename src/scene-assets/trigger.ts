import {
  BoxGeometry, type BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, BufferGeometry as Geometry,
  Group, Mesh, MeshBasicMaterial, Shape, Vector2, Vector3,
} from '@iwsdk/core';
import { PaintMaterial } from '../look/paint-material.ts';
import { joinGeometry } from './cabin.ts';
import { onSign, placardSheet, type Placard } from './placards.ts';

// The red trigger of every grip ([ADR 106](../../docs/adr/106-triggers-stand-up.md)): one lever, hinged at its back edge on top of
// the grip, that bends over the front and hangs before the first finger. It lies flat and dark until a pull would fire. Then its
// front stands up, and the word on top says what goes. The finger pulls it down flat. The top of the grip is what its player
// sees, over the hand, so nothing else goes there. `client/fire-trigger.ts` moves and lights it.

/** What a trigger fires. */
export type TriggerWord = 'guns' | 'cannon' | 'bomb' | 'fire';

/** A lever that would fire nothing, and one that would. */
export const triggerPaint = new PaintMaterial({ color: 0x7c2a1f, gloss: 0.6, shadowed: true });
export const triggerLit = new PaintMaterial({ color: 0xff3d20, emissive: 0xff3214, emissiveIntensity: 0.55, gloss: 0.4, shadowed: true });
/** The word and the pale sides of the lever, the same two ways. */
const words = (color: number) =>
  new MeshBasicMaterial({ map: placardSheet, color, toneMapped: false, transparent: true, depthWrite: false, fog: false });
export const wordDark = words(0x3a1a14), wordLit = words(0xfff6dc);
const mountPaint = new PaintMaterial({ vertexColors: true, gloss: 0.6, shadowed: true });

/** How far a lever stands up, in radians. */
export const triggerRise = 0.38;

const quarter = Math.PI / 2, thick = 0.0052, wide = 0.032;
/** How far behind the middle of the grip the hinge is. */
const back = 0.024;
type Line = readonly (readonly [ahead: number, up: number])[];
const curve = (line: Line) => new CatmullRomCurve3(line.map(([x, y]) => new Vector3(x, y, 0)));

/** A shape drawn from the side, as ahead and up, `across` from one side to the other. */
function sideways(shape: Shape, across: number, bevel = 0.001) {
  return new ExtrudeGeometry(shape, { depth: across - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 })
    .translate(0, 0, bevel - across / 2).rotateY(quarter);
}
function strip(line: Line) {
  const path = curve(line), over: Vector2[] = [], under: Vector2[] = [], steps = 20;
  for (let i = 0; i <= steps; i++) {
    const p = path.getPoint(i / steps), t = path.getTangent(i / steps), x = t.y * thick / 2, y = t.x * thick / 2;
    over.push(new Vector2(p.x - x, p.y + y));
    under.push(new Vector2(p.x + x, p.y - y));
  }
  return sideways(new Shape([...over, ...under.reverse()]), wide);
}
/** A sign that follows the top of a strip round its bend. */
function onStrip(line: Line, sign: Placard) {
  const path = curve(line), total = path.getLength(), steps = 16, place: number[] = [], uv: number[] = [], index: number[] = [];
  const from = 0.0022, long = 0.0375, half = 0.01425, out = thick / 2 + 0.0015;
  for (let i = 0; i <= steps; i++) {
    const t = (from + long * i / steps) / total, p = path.getPointAt(t), d = path.getTangentAt(t), y = p.y + d.x * out, z = d.y * out - p.x;
    place.push(-half, y, z, half, y, z);
    uv.push(0, i / steps, 1, i / steps);
    const a = i * 2;
    if (i < steps) index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geometry = new Geometry();
  geometry.setAttribute('position', new Float32BufferAttribute(place, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return onSign(geometry, sign).toNonIndexed();
}
function plain(geometry: BufferGeometry, hex: number) {
  const part = geometry.index ? geometry.toNonIndexed() : geometry, { r, g, b } = new Color(hex), { count } = part.getAttribute('position');
  part.setAttribute('color', new Float32BufferAttribute(Array.from({ length: count }, () => [r, g, b]).flat(), 3));
  return part;
}

export interface GripShape {
  /** How high the top of the grip is over the middle of the fist, and how far its front is ahead. */
  readonly top: number;
  readonly front: number;
  /** How wide the tray is that the lever lies in. */
  readonly tray?: number;
  /** How far the top tips toward a player who sees it from nearly level, in radians. The blade hangs straight all the same. */
  readonly slope?: number;
}

/**
 * The trigger of an upright grip, whose middle is the origin, with the way ahead along -Z. Its moving part has the `name`, and
 * there is a word for everything it can fire, of which the client shows one.
 */
export function trigger(name: string, fires: readonly TriggerWord[], { top, front, tray = 0.034, slope = 0 }: GripShape) {
  const root = new Group(), head = new Group(), lever = new Group();
  root.add(head);
  head.position.y = top;
  head.rotation.x = slope;
  const long = back + front * 0.72, face = front + 0.011, down = (y: number) => y - top - 0.004;
  const cos = Math.cos(slope), sin = Math.sin(slope);
  const hanging = ([[face - 0.001, -0.006], [face, down(0.046)], [face - 0.002, down(0.030)], [face + 0.006, down(0.010)]] as const)
    .map(([u, v]) => [u * cos + (v + 0.004) * sin + back, (v + 0.004) * cos - u * sin - 0.005] as const);
  const line: Line = [[0, 0.0035], [back * 0.7, 0.0035], [back + front * 0.55, 0.0035], ...hanging];

  const mount = new Mesh(joinGeometry([
    plain(new BoxGeometry(Math.max(tray, wide + 0.004), 0.006, long + 0.004).translate(0, 0.0005, back - long / 2), 0x34393b),
    plain(new CylinderGeometry(0.0038, 0.0038, wide + 0.006, 12).rotateZ(quarter).translate(0, 0.005, back + 0.001), 0xb8934a),
  ]), mountPaint);
  mount.name = 'Trigger tray';
  head.add(mount, lever);

  lever.name = name;
  lever.userData.moving = true;
  lever.position.set(0, 0.005, back);
  const red = new Mesh(strip(line), triggerPaint);
  red.name = 'Trigger lever';
  red.userData.lamp = true;
  lever.add(red);
  // Its sides are pale, so it shows from the side when it stands up.
  const side = new Shape([[0.004, 0], [long - 0.006, 0], [long - 0.006, -0.015], [0.004, -0.001]].map(([x, y]) => new Vector2(x, y)));
  const sides = [-1, 1].map((way) => onSign(sideways(side, 0.002, 0), 'blank').translate(way * (wide / 2 - 0.0025), 0.001, 0));
  for (const word of fires) {
    const parts = [...sides, onStrip(line, `trigger-${word}`)].map((part) => {
      const copy = part.index ? part.toNonIndexed() : part.clone();
      copy.deleteAttribute('normal');
      return copy;
    });
    const sign = new Mesh(joinGeometry(parts), wordDark);
    sign.name = `Trigger word ${word}`;
    sign.userData.lamp = true;
    sign.renderOrder = 2;
    sign.visible = word === fires[0];
    lever.add(sign);
  }
  return root;
}
