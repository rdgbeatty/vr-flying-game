import { InstancedMesh, Matrix4, Mesh, Raycaster, Vector3, type BufferGeometry, type Intersection, type Material, type Object3D } from '@iwsdk/core';

// What stops a round, a bomb or a thrown toy (ADR 105): whatever is drawn. A path is tested against the triangles of every
// opaque part in the hangar, so a new part of the desk stops things without being listed anywhere, and an opening that can be
// seen through can be thrown through. Nothing allocates per frame except a hit.

/** Where a path first meets something. Everything is in the room, and the next path overwrites it. */
export interface Struck { readonly at: Vector3; readonly normal: Vector3; /** Metres along the path. */ along: number }
/** What is in the way from one place to another, if anything is. */
export type Probe = (from: Vector3, to: Vector3) => Struck | undefined;

/** Says what stands in for `part` and everything under it: simpler meshes in its own space, or nothing. */
export function stand<T extends Object3D>(part: T, solid: readonly Mesh[] = []) {
  part.userData.solid = solid;
  return part;
}

/** IWSDK adds these to three.js, and uses the tree in `Mesh.raycast`. */
type Searchable = BufferGeometry & { boundsTree?: unknown; computeBoundsTree(options: { indirect: boolean }): void };
/** Sorts the triangles of a shape for quick searching. Its own order is left alone, because it may be on the graphics chip already. */
function sorted(mesh: Mesh) {
  const shape = mesh.geometry as Searchable;
  if (shape.boundsTree || !shape.getAttribute('position')?.count) return false;
  shape.computeBoundsTree({ indirect: true });
  return true;
}
const opaque = ({ material }: Mesh) => {
  const { transparent, visible } = (Array.isArray(material) ? material[0] : material) as Material;
  return visible && !transparent;
};

export class Solids {
  private readonly room: Object3D;
  private readonly scene: Object3D;
  /** Every part that is drawn now, and the ball round each in the world: its middle and its radius. */
  private readonly parts: Mesh[] = [];
  private balls = new Float64Array(0);
  private stale = true;
  private readonly ray = Object.assign(new Raycaster(), { firstHitOnly: true });
  private readonly found: Intersection[] = [];
  private readonly inverse = new Matrix4();
  private readonly middle = new Vector3();
  private readonly struck: Struck = { at: new Vector3(), normal: new Vector3(), along: 0 };
  private waiting?: Mesh[];

  /** Paths are in `room`, and everything under `scene` can stop them. */
  constructor(room: Object3D, scene: Object3D = room) {
    this.room = room;
    this.scene = scene;
  }

  /** Things have moved. Call every frame. It costs nothing until something flies. */
  moved() {
    this.stale = true;
  }

  /** Sorts the next shape before it is wanted. Says whether there are others. */
  prepare() {
    if (!this.waiting) {
      const all = (this.waiting = [] as Mesh[]);
      this.walk(this.scene, (mesh) => all.push(mesh), true);
    }
    for (let next = this.waiting.pop(); next; next = this.waiting.pop()) if (sorted(next)) return true;
    return false;
  }

  /** What is first in the way from `from` to `to`. `own` is what the thing came out of, which does not stop it. */
  hit(from: Vector3, to: Vector3, own?: Object3D): Struck | undefined {
    if (this.stale) this.gather();
    const { ray: caster, found, parts, balls, struck, room } = this, { ray } = caster;
    ray.origin.copy(from).applyMatrix4(room.matrixWorld);
    ray.direction.copy(to).applyMatrix4(room.matrixWorld).sub(ray.origin);
    caster.far = ray.direction.length();
    if (caster.far < 1e-9) return;
    ray.direction.divideScalar(caster.far);
    const { origin: o, direction: d } = ray;
    let first: Intersection | undefined;
    for (let i = 0, b = 0; i < parts.length; i++, b += 4) {
      const x = balls[b] - o.x, y = balls[b + 1] - o.y, z = balls[b + 2] - o.z, r = balls[b + 3];
      const along = Math.max(0, Math.min(caster.far, x * d.x + y * d.y + z * d.z));
      if ((x - along * d.x) ** 2 + (y - along * d.y) ** 2 + (z - along * d.z) ** 2 > r * r) continue;
      const mesh = parts[i];
      if (own && under(mesh, own)) continue;
      sorted(mesh);
      mesh.raycast(caster, found);
      for (const hit of found) if (!first || hit.distance < first.distance) first = hit;
      found.length = 0;
      if (first) caster.far = first.distance;
    }
    if (!first) return;
    struck.along = first.distance;
    struck.at.copy(first.point).applyMatrix4(this.inverse);
    struck.normal.copy(first.face!.normal).transformDirection(first.object.matrixWorld);
    // A part that is drawn from both sides is struck on the side that faces the path.
    if (struck.normal.dot(d) > 0) struck.normal.negate();
    struck.normal.transformDirection(this.inverse);
    return struck;
  }

  private gather() {
    this.stale = false;
    this.inverse.copy(this.room.matrixWorld).invert();
    const { parts, middle } = this;
    parts.length = 0;
    this.walk(this.scene, this.add, false);
    if (this.balls.length < 4 * parts.length) this.balls = new Float64Array(8 * parts.length);
    for (let i = 0, b = 0; i < parts.length; i++, b += 4) {
      const { geometry, matrixWorld } = parts[i];
      if (!geometry.boundingSphere) geometry.computeBoundingSphere();
      const { center, radius } = geometry.boundingSphere!;
      middle.copy(center).applyMatrix4(matrixWorld).toArray(this.balls, b);
      this.balls[b + 3] = radius * matrixWorld.getMaxScaleOnAxis();
    }
  }
  private readonly add = (mesh: Mesh) => { this.parts.push(mesh); };

  /** Hidden parts too if `all`. */
  private walk(part: Object3D, each: (mesh: Mesh) => void, all: boolean) {
    if (!part.visible && !all) return;
    const solid = part.userData.solid as readonly Mesh[] | undefined;
    if (solid) {
      for (const mesh of solid) {
        mesh.matrixWorld.copy(part.matrixWorld);
        each(mesh);
      }
      return;
    }
    if (part instanceof Mesh && !(part instanceof InstancedMesh) && opaque(part)) each(part);
    for (const child of part.children) this.walk(child, each, all);
  }
}

function under(part: Object3D, root: Object3D) {
  for (let at: Object3D | null = part; at; at = at.parent) if (at === root) return true;
  return false;
}
