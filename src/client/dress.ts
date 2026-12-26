import {
  BackSide, BufferAttribute, BufferGeometry, Color, InstancedMesh, Matrix4, Mesh, Vector3, type Material, type Object3D,
} from '@iwsdk/core';
import { interiorMaterial, patterns, patternSize } from '../look/interior-material.ts';
import { stuff, type Role, type Stuff, type Trim } from '../look/trims.ts';

// Turns the parts of a cabin or cockpit that carry a role into one mesh in an aircraft's trim. Long triangles are split,
// because light and shade are worked out at their corners.

/** The longest side a triangle may keep, in metres. */
const longest = 0.13;
const polish: Record<Stuff, readonly [polish: number, metal: number]> = {
  paint: [0.55, 0], metal: [0.67, 0.85], leather: [0.38, 0], crackle: [0.52, 0], walnut: [0.78, 0], plastic: [0.70, 0],
};

export const roleOf = (material: Material | Material[]): Role | undefined => (material as Material).userData?.role;

/** One corner while a part is taken apart: position, then normal. */
type Corner = readonly [number, number, number, number, number, number];

const middle = (a: Corner, b: Corner): Corner =>
  [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, (a[3] + b[3]) / 2, (a[4] + b[4]) / 2, (a[5] + b[5]) / 2];
const apart = (a: Corner, b: Corner) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Collects corners, joining the ones that match. */
class Weave {
  private readonly seen = new Map<string, number>();
  readonly place: number[] = [];
  readonly normal: number[] = [];
  readonly grain: number[] = [];
  readonly tint: number[] = [];
  readonly finishing: number[] = [];
  readonly index: number[] = [];

  corner([x, y, z, nx, ny, nz]: Corner, u: number, v: number, sheet: number, tint: readonly number[], shine: readonly number[]) {
    const round = (value: number, steps: number) => Math.round(value * steps);
    const key = `${round(x, 4e3)},${round(y, 4e3)},${round(z, 4e3)},${round(nx, 40)},${round(ny, 40)},${round(nz, 40)},` +
      `${round(u, 2e3)},${round(v, 2e3)},${sheet},${tint[0]},${tint[1]},${tint[2]},${shine[0]}`;
    let at = this.seen.get(key);
    if (at === undefined) {
      at = this.place.length / 3;
      this.seen.set(key, at);
      this.place.push(x, y, z);
      this.normal.push(nx * 127, ny * 127, nz * 127, 0);
      this.grain.push(u, v, sheet);
      this.tint.push(...tint);
      this.finishing.push(...shine);
    }
    this.index.push(at);
  }

  geometry() {
    const geometry = new BufferGeometry(), corners = this.place.length / 3;
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.place), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Int8Array(this.normal), 4, true));
    geometry.setAttribute('grain', new BufferAttribute(new Float32Array(this.grain), 3));
    geometry.setAttribute('tint', new BufferAttribute(new Uint8Array(this.tint), 4, true));
    geometry.setAttribute('finishing', new BufferAttribute(new Uint8Array(this.finishing), 4, true));
    geometry.setAttribute('closed', new BufferAttribute(new Uint8Array(corners), 1, true));
    geometry.setIndex(new BufferAttribute(corners > 65535 ? new Uint32Array(this.index) : new Uint16Array(this.index), 1));
    return geometry;
  }
}

const relative = new Matrix4();
const each = new Matrix4();
const point = new Vector3();
const facing = new Vector3();

/**
 * A mesh of every visible part under `root` whose material has a role, in `root`'s frame. The parts themselves are
 * hidden, or removed with `take`. `eye` is where the pattern starts, so panels line up with the seat, and `skip` leaves out
 * parts that move.
 */
export function dress(root: Object3D, trim: Trim, { eye = [0, 0, 0], take = false, name = 'Interior', skip = [] }:
  { eye?: readonly [number, number, number]; take?: boolean; name?: string; skip?: readonly Object3D[] } = {}) {
  root.updateMatrixWorld(true);
  const inverse = new Matrix4().copy(root.matrixWorld).invert(), weave = new Weave(), color = new Color();
  const parts: Mesh[] = [];
  const visit = (node: Object3D) => {
    if (skip.includes(node) || (node !== root && !node.visible && !node.userData.dressed)) return;
    if (node instanceof Mesh && roleOf(node.material)) parts.push(node);
    for (const child of node.children) visit(child);
  };
  visit(root);
  for (const part of parts) {
    const role = roleOf(part.material)!, [hex, kind] = trim.parts[role];
    color.setHex(hex);
    const tint = [color.r, color.g, color.b].map((value) => Math.round(Math.sqrt(value) * 255))
      .concat(Math.round(trim.wear * (kind === 'metal' ? 0.5 : 1) * 255));
    const shine = polish[kind].map((value) => Math.round(value * 255)).concat(kind === 'paint' ? 255 : 0, 0);
    // Old paint has lost its gloss.
    if (stuff[kind] === stuff.paint || stuff[kind] === stuff.walnut) shine[0] = Math.round(shine[0] * (1.12 - 0.32 * trim.wear));
    const flat = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
    const place = flat.getAttribute('position'), normal = flat.getAttribute('normal');
    const copies = part instanceof InstancedMesh ? part.count : 1;
    for (let copy = 0; copy < copies; copy++) {
      relative.multiplyMatrices(inverse, part.matrixWorld);
      if (part instanceof InstancedMesh) {
        part.getMatrixAt(copy, each);
        relative.multiply(each);
      }
      const inward = (part.material as Material).side === BackSide, flip = (relative.determinant() < 0) !== inward;
      const turn = relative.clone().invert().transpose();
      const corner = (i: number): Corner => {
        point.fromBufferAttribute(place, i).applyMatrix4(relative);
        facing.fromBufferAttribute(normal, i).transformDirection(turn);
        if (inward) facing.negate();
        return [point.x, point.y, point.z, facing.x, facing.y, facing.z];
      };
      for (let i = 0; i < place.count; i += 3) {
        const pending: [Corner, Corner, Corner][] = [flip ? [corner(i), corner(i + 2), corner(i + 1)] : [corner(i), corner(i + 1), corner(i + 2)]];
        while (pending.length) {
          const [a, b, c] = pending.pop()!, ab = apart(a, b), bc = apart(b, c), ca = apart(c, a), most = Math.max(ab, bc, ca);
          if (most > longest) {
            if (most === ab) { const m = middle(a, b); pending.push([a, m, c], [m, b, c]); }
            else if (most === bc) { const m = middle(b, c); pending.push([a, b, m], [a, m, c]); }
            else { const m = middle(c, a); pending.push([a, b, m], [m, b, c]); }
            continue;
          }
          // The pattern lies on the plane this triangle faces most.
          const nx = Math.abs(a[3] + b[3] + c[3]), ny = Math.abs(a[4] + b[4] + c[4]), nz = Math.abs(a[5] + b[5] + c[5]);
          const sideways = nx > ny && nx > nz, sheet = kind === 'walnut' ? patterns.walnut : kind === 'leather' ? patterns.leather :
            kind === 'crackle' ? patterns.crackle : kind === 'paint' && sideways && nx > 1.8 ? patterns.riveted : patterns.plain;
          const size = patternSize[sheet];
          for (const p of [a, b, c]) {
            const x = p[0] - eye[0], y = p[1] - eye[1], z = p[2] - eye[2];
            const u = sideways ? z : x, v = sideways ? y + 0.68 : ny > nz ? z : y;
            weave.corner(p, u / size, v / size, sheet, tint, shine);
          }
        }
      }
    }
  }
  for (const part of parts) {
    if (take) part.removeFromParent();
    else {
      part.visible = false;
      part.userData.dressed = true;
    }
  }
  const mesh = new Mesh(weave.geometry(), interiorMaterial);
  mesh.name = name;
  return mesh;
}
