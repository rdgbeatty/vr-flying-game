import {
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  RepeatWrapping,
  Vector3,
} from '@iwsdk/core';
import type { Archetype } from '../../../shared/aircraft.ts';
import { handMaterial, type HandState } from '../../hand-state.ts';
import { aircraft, thinned } from '../dispatch/hangar.ts';
import { beam, box, brass, dark, drum, fuse, group, matte, metal, moving, pi, slab, texture } from '../dispatch/parts.ts';
import type { Who } from './state.ts';
import { orange, peg, socket, yellow } from './toys.ts';

// Shared pieces of the two desks (ADR 98): printed words, keys, number wheels, and toy aircraft with their crew.

export const ink = '#17333a',
  navy = 0x12343a,
  amber = 0xffb02e,
  green = 0x63ee8a;

/** One centred line in `size` pixel letters, narrowed to fit `room`. */
export function letters(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, room: number) {
  c.save();
  c.font = `900 ${size}px "DejaVu Sans", Arial, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = color;
  c.translate(x, y);
  c.scale(Math.min(0.88, room / c.measureText(text).width), 1);
  c.fillText(text, 0, 0);
  c.restore();
}

const printed = new Map<string, MeshBasicMaterial>();
/** A word that never changes, lying face up. The same word in the same shape is drawn once and shared. */
export function word(p: Object3D, text: string, w: number, d: number, color: string, x = 0, y = 0, z = 0) {
  const key = `${text}/${(w / d).toFixed(2)}/${color}`,
    tall = 96;
  let material = printed.get(key);
  if (!material) {
    const wide = Math.round((tall * w) / d);
    material = new MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      map: texture(wide, tall, (c) => letters(c, text, wide / 2, tall * 0.54, tall * 0.92, color, wide * 0.98)),
    });
    printed.set(key, material);
  }
  const mesh = new Mesh(new PlaneGeometry(w, d), material);
  mesh.rotation.x = -pi / 2;
  mesh.position.set(x, y, z);
  p.add(mesh);
  return moving(mesh);
}

/** Where `node` is in `frame`, for a hand to find. */
export function spot(node: Object3D, frame: Object3D, x = 0, y = 0, z = 0) {
  node.updateWorldMatrix(true, false);
  frame.updateWorldMatrix(true, false);
  return frame.worldToLocal(node.localToWorld(new Vector3(x, y, z)));
}

/** The parts of a node that light up under a hand, and go back to their own paint after it. */
export function glows(...nodes: Object3D[]) {
  const meshes: { mesh: Mesh; own: Mesh['material'] }[] = [];
  let was: HandState = 'idle';
  for (const node of nodes)
    node.traverse((part) => {
      if (part instanceof Mesh && !part.userData.quiet) meshes.push({ mesh: part, own: part.material });
    });
  return (state: HandState) => {
    if (state === was) return;
    was = state;
    for (const { mesh, own } of meshes) mesh.material = handMaterial(state, own);
  };
}

/** The cap of a push key, with the words it can carry. It sinks by `travel` as it is pushed. */
export class Cap {
  readonly root: Group;
  private readonly cap: Group;
  private readonly face: MeshBasicMaterial;
  private readonly words = new Map<string, Mesh>();
  private readonly dull = new Color();
  private lit = false;
  private near: HandState = 'idle';
  private readonly color = new Color();
  static readonly high = 0.022;

  constructor(face: Object3D, x: number, z: number, w: number, h: number, words: readonly string[]) {
    this.root = moving(group(face, x, 0, z));
    slab(this.root, w + 0.012, 0.008, h + 0.012, 0.008, 0x2a2320, 0, 0.003, 0);
    this.cap = moving(group(this.root));
    this.face = new MeshBasicMaterial();
    slab(this.cap, w, 0.016, h, 0.008, this.face, 0, Cap.high - 0.008, 0);
    for (const text of words) this.words.set(text, word(this.cap, text, w * 0.86, h * 0.56, ink, 0, Cap.high + 0.0004, 0));
  }

  show(text: string, color: number, lit: boolean) {
    for (const [name, mesh] of this.words) mesh.visible = name === text;
    this.color.set(color);
    this.dull.set(color).multiplyScalar(0.62);
    this.lit = lit;
    this.tint();
  }

  private tint() {
    this.face.color.copy(this.lit ? this.color : this.dull);
    if (this.near !== 'idle') this.face.color.lerp(white, this.near === 'held' ? 0.55 : 0.3);
  }

  readonly glow = (state: HandState) => {
    if (state === this.near) return;
    this.near = state;
    this.tint();
  };

  /** `depth` runs from 0 to 1. */
  press(depth: number, travel: number) {
    this.cap.position.y = -depth * travel;
  }
}
const white = new Color(0xffffff);

let strip: CanvasTexture | undefined;
/** The figures 0 to 9 down one strip. Each wheel shows half of it at a time, so the figures can be large on a small wheel. */
function figures() {
  strip ??= texture(96, 1280, (c) => {
    c.fillStyle = '#fff1cf';
    c.fillRect(0, 0, 96, 1280);
    for (let i = 0; i < 10; i++) {
      letters(c, String(i), 48, i * 128 + 68, 118, '#1a2b2e', 88);
      c.fillStyle = '#d9c08a';
      c.fillRect(0, i * 128 - 2, 96, 4);
    }
  });
  strip.wrapT = RepeatWrapping;
  return strip.clone();
}

/** A row of number wheels that roll to their figures. */
export class Figures {
  private readonly wheels: { at: number; goal: number; map: CanvasTexture }[] = [];

  /** The row's middle is at the parent's origin, `pitch` metres from wheel to wheel, and it faces up. */
  constructor(p: Object3D, count: number, pitch: number, r: number, wide = pitch * 0.84) {
    const shape = new CylinderGeometry(r, r, wide, 40, 1, true),
      { uv } = shape.attributes;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 1 - uv.getY(i), uv.getX(i) / 2);
    for (let i = 0; i < count; i++) {
      const map = figures() as CanvasTexture,
        wheel = moving(new Mesh(shape, new MeshBasicMaterial({ map })));
      wheel.rotation.z = pi / 2;
      wheel.position.set((i - (count - 1) / 2) * pitch, -r, 0);
      p.add(wheel);
      this.wheels.push({ at: 0, goal: 0, map });
      map.offset.y = front;
    }
  }

  set(text: string) {
    const shown = text.padStart(this.wheels.length, '0');
    this.wheels.forEach((wheel, i) => {
      wheel.goal = Number(shown[i]);
    });
  }
  /** Goes there without rolling. */
  settle() {
    for (const wheel of this.wheels) {
      wheel.at = wheel.goal;
      wheel.map.offset.y = front - wheel.at / 10;
    }
  }

  update(dt: number) {
    for (const wheel of this.wheels) {
      let way = (wheel.goal - wheel.at) % 10;
      if (way > 5) way -= 10;
      else if (way < -5) way += 10;
      if (!way) continue;
      wheel.at = Math.abs(way) < 0.02 ? wheel.goal : wheel.at + way * (1 - Math.exp(-16 * dt));
      wheel.map.offset.y = front - wheel.at / 10;
    }
  }
}
/** Where on the strip the top of a wheel is while it shows 0. The figure leans up a little, to face a player looking down at it. */
const front = 0.795;

const fleet = new Map<string, Group>();
/** A toy aircraft `span` metres across, standing on its wheels. Copies share one set of shapes, with fewer corners on the far desk. */
export function plane(kind: Archetype, span: number, far = false) {
  const key = `${kind}/${far}`;
  if (!fleet.has(key)) {
    const model = aircraft(kind as Parameters<typeof aircraft>[0], 1);
    coarser(model, far ? 17 : 46);
    fleet.set(key, model);
  }
  const copy = fleet.get(key)!.clone();
  copy.scale.multiplyScalar(span);
  return moving(copy);
}

/** Joins corners that are closer together than a part of each shape's own width. */
export function coarser(root: Object3D, parts: number) {
  let widest = 0;
  const size = new Vector3(),
    meshes: Mesh[] = [];
  root.traverse((part) => {
    if (!(part instanceof Mesh) || !part.geometry.index) return;
    meshes.push(part);
    part.geometry.computeBoundingBox();
    part.geometry.boundingBox!.getSize(size);
    widest = Math.max(widest, size.x, size.z);
  });
  for (const mesh of meshes) {
    const geometry = new BufferGeometry();
    for (const [name, attribute] of Object.entries((mesh.geometry as BufferGeometry).attributes)) geometry.setAttribute(name, attribute);
    geometry.setIndex(mesh.geometry.index);
    mesh.geometry = thinned(geometry, widest / parts);
  }
}

/** Where each little pilot sits, for a toy one metre across: across, up, and towards the tail. */
export const seats: Record<Archetype, readonly (readonly [number, number, number])[]> = {
  trainer: [[0, 0.2, 0.02]],
  swift: [[0, 0.19, 0.02]],
  bulwark: [
    [0, 0.19, -0.18],
    [0, 0.125, -0.375],
  ],
  helicopter: [
    [0.06, 0.24, -0.16],
    [-0.06, 0.24, -0.16],
  ],
  fortress: [
    [0, 0.2, -0.27],
    [-0.05, 0.19, 0.08],
  ],
  bomber: [
    [0, 0.2, -0.3],
    [0, 0.2, 0.02],
  ],
};
const ghosts = { me: glass(0xffc93a), friend: glass(0xff8a3c) };
function glass(color: number) {
  return new MeshBasicMaterial({ color, transparent: true, opacity: 0.5, depthWrite: false });
}
const crewColor = (who: Who) => (who === 'me' ? yellow : orange);

/**
 * An aircraft with its crew aboard, or two one-seaters joined by a rod. The origin is under the first one's wheels.
 * A suggestion is made of coloured glass. With `only`, just that one of two, where it stands beside the other.
 */
export function crewed(toys: readonly { plane: Archetype; crew: readonly (Who | undefined)[] }[], span: number, ghost?: 'me' | 'friend', only?: number) {
  const root = new Group(),
    gap = span * 0.62;
  toys.forEach(({ plane: kind, crew }, i) => {
    if (only !== undefined && i !== only) return;
    const side = toys.length < 2 ? 0 : i ? 1 : -1,
      g = group(root, side * gap * 0.6, 0, side * gap * 0.22);
    g.add(plane(kind, span));
    const seated = group(g);
    seats[kind].forEach(([x, y, z], seat) => {
      const who = crew[seat];
      if (who === 'open') socket(seated, x * span, (y - 0.03) * span, z * span, span * 5.4);
      else if (who) peg(seated, crewColor(who), x * span, (y - 0.05) * span, z * span, span * 5.4);
    });
  });
  // The bar between the two goes with the one that is not this player's, which stays where it is.
  if (toys.length > 1 && !(only !== undefined && toys[only].crew.includes('me'))) beam(root, new Vector3(-gap * 0.6, 0.004, -gap * 0.22), new Vector3(gap * 0.6, 0.004, gap * 0.22), 0.004, brass);
  fuse(root);
  if (ghost)
    root.traverse((part) => {
      if (part instanceof Mesh) part.material = ghosts[ghost];
    });
  return moving(root);
}

/** A round stand with a dark top, for a toy. */
export function plinth(p: Object3D, r: number) {
  drum(p, r, 0.006, brass, 0, 0.002, 0, r, 32);
  drum(p, r * 0.92, 0.007, 0x1b474b, 0, 0.003, 0, r * 0.92, 32);
}

/** An upright sign facing +z that can say several things. */
export function signboard(p: Object3D, w: number, h: number) {
  const edge = Math.min(0.03, h * 0.25),
    f = group(p);
  f.rotation.x = pi / 2;
  slab(f, w + edge, 0.02, h + edge, Math.min(0.012, h * 0.2), 0x33251c);
  const board = new MeshBasicMaterial();
  moving(slab(f, w, 0.012, h, Math.min(0.008, h * 0.15), board, 0, 0.008, 0));
  return { face: f, board };
}

/** A sloping or upright panel: across is +x, down is +z, and out towards the player is +y. */
export function panel(p: Object3D, x: number, y: number, z: number, back = 0) {
  const f = group(p, x, y, z);
  f.rotation.x = pi / 2 - back;
  return f;
}

/** A small printed label on a dark plate. */
export function label(f: Object3D, text: string, w: number, h: number, x: number, z: number, color = '#ffd35c', plate: number | undefined = navy) {
  if (plate !== undefined) slab(f, w, 0.004, h, Math.min(0.005, h * 0.3), matte(plate), x, 0.002, z);
  return word(f, text, w * 0.92, h * 0.74, color, x, plate === undefined ? 0.0012 : 0.0046, z);
}
export const steelish = metal(0x8fa0a3, 0.5);
export { box, dark };
