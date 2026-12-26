import {
  BufferGeometry, Color, Float32BufferAttribute, IcosahedronGeometry, InstancedMesh, Mesh, Object3D, Path, Shape, ShapeGeometry, Vector2,
} from '@iwsdk/core';
import { seaMaterial } from '../look/island-materials.ts';
import { PaintMaterial } from '../look/paint-material.ts';
import { seaLevel } from '../shared/terrain/islands.ts';

// Sea and trees for the training islands.

/** How far out along the shelf, and how shallow the water still is there. */
const shelf = [[0, 1], [0.035, 0.93], [0.17, 0.66], [0.5, 0.36], [1, 0]] as const;
/** Metres from a beach to deep water. */
const shelfWidth = 260;
const water = seaMaterial();

/** The sea out to `radius`, with a hole and a shallow shelf for every shoreline. A shoreline is in plan, x and −z. */
export function makeOcean(radius: number, z: number, shorelines: readonly (readonly Vector2[])[]) {
  const positions: number[] = [], shoal: number[] = [];
  const corner = (p: Vector2, depth: number) => {
    positions.push(p.x, p.y, 0);
    shoal.push(depth);
  };
  const holes: Path[] = [];
  for (const shore of shorelines) {
    const centre = shore.reduce((sum, p) => sum.add(p), new Vector2()).divideScalar(shore.length);
    // Between two islands each shelf stops short of the middle, so they can't cross.
    const others = shorelines.filter((other) => other !== shore).flat();
    const widths = shore.map((p) => Math.min(shelfWidth, ...others.map((q) => p.distanceTo(q) * 0.45)));
    const rings = shelf.map(([out]) => shore.map((p, i) => {
      const away = p.clone().sub(centre);
      return away.setLength(away.length() + out * widths[i]).add(centre);
    }));
    const inside = Math.sign(shore.reduce((area, p, i) => area + p.cross(shore[(i + 1) % shore.length]), 0));
    for (let ring = 0; ring + 1 < rings.length; ring++) for (let i = 0; i < shore.length; i++) {
      const next = (i + 1) % shore.length, near = shelf[ring][1], far = shelf[ring + 1][1];
      const [a, b, c, d] = [rings[ring][i], rings[ring][next], rings[ring + 1][i], rings[ring + 1][next]];
      const face: [Vector2, number][] = [[a, near], [c, far], [b, near], [b, near], [c, far], [d, far]];
      for (let k = 0; k < 6; k += 3) for (const j of inside > 0 ? [0, 1, 2] : [0, 2, 1]) corner(...face[k + j]);
    }
    holes.push(new Path(rings[rings.length - 1]));
  }
  const outline = new Shape(Array.from({ length: 72 }, (_, step) => {
    const angle = step * Math.PI / 36;
    return new Vector2(Math.cos(angle) * radius, Math.sin(angle) * radius);
  }));
  outline.holes = holes;
  const open = new ShapeGeometry(outline).toNonIndexed().getAttribute('position');
  for (let i = 0; i < open.count; i++) corner(new Vector2(open.getX(i), open.getY(i)), 0);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('shoal', new Float32BufferAttribute(shoal, 1));
  const sea = new Mesh(geometry, water);
  sea.name = 'Open water with swell and surface ripples';
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(0, seaLevel, z);
  sea.renderOrder = 2;
  return sea;
}

/** A crown, half a metre across each way from its middle: round, or tapered as a pine is. Darker underneath. */
function crown(round: boolean) {
  const geometry = new IcosahedronGeometry(0.5, 1), place = geometry.getAttribute('position'), shade: number[] = [], normals: number[] = [];
  for (let i = 0; i < place.count; i++) {
    const up = place.getY(i) + 0.5, taper = round ? 1 : 1.25 * (1 - up * 0.85), light = 0.5 + 0.5 * up;
    normals.push(place.getX(i) * 2, place.getY(i) * 2, place.getZ(i) * 2);
    place.setX(i, place.getX(i) * taper);
    place.setZ(i, place.getZ(i) * taper);
    shade.push(light, light, light);
  }
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(shade, 3));
  geometry.deleteAttribute('uv');
  return geometry;
}
const leaves = new PaintMaterial({ vertexColors: true, gloss: 0 });

export interface IslandTree { x: number; y: number; z: number; height: number; width: number; turn: number; color: Color }

export function makeTrees(name: string, trees: readonly IslandTree[], round: boolean) {
  const mesh = new InstancedMesh(crown(round), leaves, trees.length), placement = new Object3D();
  mesh.name = name;
  trees.forEach(({ x, y, z, height, width, turn, color }, i) => {
    placement.position.set(x, y + height * 0.52, z);
    placement.rotation.y = turn;
    placement.scale.set(width, height, width);
    placement.updateMatrix();
    mesh.setMatrixAt(i, placement.matrix);
    mesh.setColorAt(i, color);
  });
  return mesh;
}
