import { BufferGeometry, Color, Float32BufferAttribute } from '@iwsdk/core';
import { surface, type Surface } from '../look/structure-material.ts';

type Point = readonly [number, number, number];
type Pair = readonly [number, number];

/** Collects the faces of many buildings into one geometry for `structureMaterial`. Faces wind anticlockwise from outside. */
export class StructureMesh {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];
  private readonly places: number[] = [];
  private readonly surfaces: number[] = [];

  get corners() { return this.positions.length / 3; }

  /** `open` is how open each corner is to the sky, from 0 to 1. */
  triangle(points: readonly Point[], uv: readonly Pair[], color: Color, kind: Surface, open: readonly number[] = [1, 1, 1], normals?: readonly Point[]) {
    const [a, b, c] = points;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], length = Math.hypot(...n) || 1;
    for (let i = 0; i < 3; i++) {
      this.positions.push(...points[i]);
      this.normals.push(...(normals?.[i] ?? n.map((value) => value / length)));
      this.colors.push(color.r, color.g, color.b);
      this.places.push(...uv[i]);
      this.surfaces.push(kind, open[i]);
    }
  }

  /** Two triangles from the lower left corner round. `width` and `height` are the face's size in metres. */
  face(corners: readonly [Point, Point, Point, Point], width: number, height: number, color: Color, kind: Surface,
    open: Pair = [1, 1], normals?: readonly [Point, Point, Point, Point], start = 0) {
    const [a, b, c, d] = corners, end = start + width;
    this.triangle([a, b, c], [[start, 0], [end, 0], [end, height]], color, kind, [open[0], open[0], open[1]], normals && [normals[0], normals[1], normals[2]]);
    this.triangle([a, c, d], [[start, 0], [end, height], [start, height]], color, kind, [open[0], open[1], open[1]], normals && [normals[0], normals[2], normals[3]]);
  }

  /** Four walls, darker at the foot, and a flat top. */
  box([x0, x1]: Pair, [y0, y1]: Pair, [z0, z1]: Pair, wall: Color, top: Color, kind: Surface = surface.plain, topKind: Surface = surface.plain) {
    const width = x1 - x0, height = y1 - y0, length = z1 - z0, foot = [0.55, 1] as const;
    this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], width, height, wall, kind, foot);
    this.face([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], width, height, wall, kind, foot);
    this.face([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], length, height, wall, kind, foot);
    this.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], length, height, wall, kind, foot);
    this.face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], width, length, top, topKind);
  }

  /** An upright cylinder or cone frustum, with a lid if `cap` is given. */
  column(x: number, z: number, [y0, y1]: Pair, [low, high]: Pair, sides: number, color: Color, kind: Surface, cap?: Color, capKind: Surface = surface.plain) {
    for (let i = 0; i < sides; i++) {
      const a = i / sides * Math.PI * 2, b = (i + 1) / sides * Math.PI * 2;
      const na: Point = [Math.cos(a), 0, Math.sin(a)], nb: Point = [Math.cos(b), 0, Math.sin(b)];
      const at = (n: Point, radius: number, y: number): Point => [x + n[0] * radius, y, z + n[2] * radius];
      this.face([at(nb, low, y0), at(na, low, y0), at(na, high, y1), at(nb, high, y1)], low * (b - a), y1 - y0, color, kind, [0.6, 1], [nb, na, na, nb], low * a);
      if (cap) this.triangle([[x, y1, z], at(nb, high, y1), at(na, high, y1)], [[0, 0], [1, 0], [1, 1]], cap, capKind);
    }
  }

  build() {
    const geometry = new BufferGeometry();
    const set = (name: string, values: number[], size: number) => geometry.setAttribute(name, new Float32BufferAttribute(values, size));
    set('position', this.positions, 3);
    set('normal', this.normals, 3);
    set('color', this.colors, 3);
    set('uv', this.places, 2);
    set('surface', this.surfaces, 2);
    geometry.computeBoundingSphere();
    return geometry;
  }
}
