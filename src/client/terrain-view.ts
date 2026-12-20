import { BufferAttribute, BufferGeometry, Group, Mesh, Uint8BufferAttribute, type Material, type Vector3 } from '@iwsdk/core';
import { hollowCoastArea, hollowCoastMargin, seaFloor } from '../shared/terrain/hollow-coast.ts';
import { antiDiagonal, gridSpacing } from '../shared/terrain/index.ts';
import { hollowCoastGround, hollowCoastGroundMaterial, shadeHollowCoast } from '../scene-assets/hollow-coast-ground.ts';

/** What a large terrain needs to be drawn in tiles. Heights come from the same function the simulation samples. */
export interface TerrainTileSource {
  /** The drawn region in metres, a whole number of blocks. */
  west: number; east: number; north: number; south: number;
  /** The finest vertex spacing: the simulation's grid. */
  spacing: number;
  /** Raw ground at a vertex, which `height` turns into the drawn height. */
  ground(x: number, z: number): number;
  height(ground: number): number;
  /** Writes the vertex colour as four bytes. */
  shade(x: number, z: number, ground: number, nx: number, ny: number, nz: number, out: Uint8Array, offset: number): void;
  /** True where a tile needs no more than its second level, beyond the play area. */
  coarse(x0: number, z0: number, size: number): boolean;
  /** True for open water. A tile whose samples are all open is left to the ocean. */
  open(ground: number): boolean;
  /** How far the ocean reaches beyond the tiles. */
  ocean: number;
}

/**
 * The quadtree: 4,096 m blocks split into 2,048 m blocks, which split into 1,024 m tiles. A 2,048 m block has 32
 * cells a side (64 m). A 4,096 m block has 16 cells (256 m), or 32 (128 m) nearer. A tile has 32 cells (32 m), or
 * close up 64 at the simulation's 16 m.
 */
const blockSize = 4096;
const tileSize = 1024;
const blockCells = 32;

interface Node {
  x0: number;
  z0: number;
  size: number;
  minY: number;
  maxY: number;
  /** Its coarser mesh, and the finer one it shows nearer, if it has one. */
  coarse?: Mesh;
  fine?: Mesh;
  children: Node[];
  /** Whether the node was split, or showed its fine mesh, last frame: for hysteresis. */
  split: boolean;
  detailed: boolean;
}

/** Index buffers depend only on the cells along a side, so meshes with the same count share one. */
const indexCache = new Map<number, BufferAttribute>();
function gridIndex(m: number) {
  const cached = indexCache.get(m);
  if (cached) return cached;
  const row = m + 1, skirt = row * row;
  const indices: number[] = [];
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    const a = j * row + i;
    // Alternate the diagonal so long slopes do not show a directional grain.
    if (antiDiagonal(i, j)) indices.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    else indices.push(a, a + row, a + row + 1, a, a + row + 1, a + 1);
  }
  // Skirts face outward: a crack only shows from the lower neighbour's side, looking at the higher edge's skirt.
  const edges = [(k: number) => k, (k: number) => m * row + k, (k: number) => k * row, (k: number) => k * row + m];
  edges.forEach((top, e) => {
    for (let k = 0; k < m; k++) {
      const a = top(k), b = top(k + 1), c = skirt + e * row + k, d = c + 1;
      if (e === 0 || e === 3) indices.push(a, b, c, b, d, c);
      else indices.push(a, c, b, b, c, d);
    }
  });
  const index = new BufferAttribute(skirt + 4 * row > 65535 ? new Uint32Array(indices) : new Uint16Array(indices), 1);
  indexCache.set(m, index);
  return index;
}

/**
 * A large terrain drawn as a quadtree of tiles whose detail drops with distance. Every mesh is built once (a slice at a
 * time if asked), then `update` only switches which meshes show. Skirts hang below every edge, deep enough to cover the
 * crack against any coarser neighbour.
 */
export class TerrainView {
  readonly root = new Group();
  private readonly source: TerrainTileSource;
  private readonly material: Material;
  private readonly blocks: Node[] = [];
  private readonly queue: { x0: number; z0: number; size: number; parent?: Node }[] = [];
  private readonly openWater: [number, number, number][] = [];
  /** Distances from the eye to a node's bounds at which detail changes. */
  distances: TerrainDistances;
  private processed = 0;
  /** Nodes in full quadtrees under every block: an upper bound, since open water stops splitting early. */
  private readonly expected: number;

  constructor(source: TerrainTileSource, material: Material, distances: TerrainDistances) {
    this.source = source;
    this.material = material;
    this.distances = distances;
    this.root.name = 'Terrain tiles';
    for (let z = source.north; z < source.south; z += blockSize) {
      for (let x = source.west; x < source.east; x += blockSize) this.queue.push({ x0: x, z0: z, size: blockSize });
    }
    let perBlock = 0;
    for (let size = blockSize, count = 1; size >= tileSize; size /= 2, count *= 4) perBlock += count;
    this.expected = this.queue.length * perBlock;
  }

  get built() { return this.queue.length === 0; }

  /** Roughly how much of the build is done, from 0 to 1. */
  get progress() { return this.built ? 1 : Math.min(0.99, this.processed / this.expected); }

  /** Builds nodes, coarsest first, until the deadline (a `performance.now()` time). Returns true when complete. */
  build(deadline = Infinity) {
    while (this.queue.length) {
      const { x0, z0, size, parent } = this.queue.shift()!;
      this.processed++;
      const node = this.buildNode(x0, z0, size);
      if (node) {
        (parent ? parent.children : this.blocks).push(node);
        if (size > tileSize) {
          for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
            this.queue.push({ x0: x0 + dx * size / 2, z0: z0 + dz * size / 2, size: size / 2, parent: node });
          }
        }
      } else this.openWater.push([x0, z0, size]);
      if (!this.queue.length) this.root.add(this.buildOcean());
      if (performance.now() > deadline) break;
    }
    return this.built;
  }

  /** Shows each part of the terrain at the detail its distance from the eye calls for. Allocation-free. */
  update(eye: Vector3) {
    for (const block of this.blocks) this.select(block, eye, 2);
  }

  /** Meshes drawn at each spacing, for tests and measurements: 16, 32, 64, 128 and 256 m. */
  shown() {
    const counts = [0, 0, 0, 0, 0];
    this.root.traverseVisible((object) => {
      if (!(object instanceof Mesh) || !object.userData.level) return;
      counts[object.userData.level - 1]++;
    });
    return counts;
  }

  private distance(node: Node, eye: Vector3) {
    const dx = Math.max(node.x0 - eye.x, 0, eye.x - node.x0 - node.size);
    const dy = Math.max(node.minY - eye.y, 0, eye.y - node.maxY);
    const dz = Math.max(node.z0 - eye.z, 0, eye.z - node.z0 - node.size);
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  /** `depth` 2 is a 4,096 m block, 1 a 2,048 m block and 0 a tile. */
  private select(node: Node, eye: Vector3, depth: number) {
    const distance = this.distance(node, eye);
    const { tile, block, region, far } = this.distances;
    // Retain the next finer grid farther across deep cuts. With 64 m spacing a single triangle
    // can otherwise carry the river or road halfway up the wall across from the pilot.
    const relief = Math.min(1, Math.max(0, (node.maxY - node.minY - 140) / 160));
    const splitAt = depth === 2 ? region : depth === 1 ? block * (1 + 0.55 * relief) : 0;
    const fineAt = depth === 2 ? far : depth === 0 ? tile * (1 + 0.55 * relief) : 0;
    // Refine a little inside each threshold, so a node on the boundary does not flicker between levels.
    node.split = node.children.length > 0 && distance < splitAt * (node.split ? 1 : 0.92);
    node.detailed = !node.split && node.fine !== undefined && distance < fineAt * (node.detailed ? 1 : 0.92);
    node.coarse!.visible = !node.split && !node.detailed;
    if (node.fine) node.fine.visible = node.detailed;
    for (const child of node.children) {
      if (node.split) this.select(child, eye, depth - 1);
      else this.hide(child);
    }
  }

  private hide(node: Node) {
    node.split = node.detailed = false;
    node.coarse!.visible = false;
    if (node.fine) node.fine.visible = false;
    for (const child of node.children) this.hide(child);
  }

  private buildNode(x0: number, z0: number, size: number): Node | undefined {
    const { source } = this;
    const tile = size === tileSize;
    const coarseOnly = tile && source.coarse(x0, z0, size);
    // Tiles sample the simulation's grid (or twice its spacing beyond the play area); blocks sample their own cells.
    const step = tile ? source.spacing << (coarseOnly ? 1 : 0) : size / blockCells;
    const n = size / step, side = n + 3;
    // Samples with a one-vertex border, for normals at the edges.
    const ground = new Float32Array(side * side);
    const height = new Float32Array(side * side);
    let open = true, minY = Infinity, maxY = -Infinity;
    for (let r = 0; r < side; r++) for (let c = 0; c < side; c++) {
      const g = source.ground(x0 + (c - 1) * step, z0 + (r - 1) * step);
      const i = r * side + c;
      ground[i] = g;
      height[i] = source.height(g);
      if (r && c && r < side - 1 && c < side - 1) {
        open &&= source.open(g);
        minY = Math.min(minY, height[i]);
        maxY = Math.max(maxY, height[i]);
      }
    }
    if (open) return undefined;

    const skirts = this.skirts(x0, z0, size, coarseOnly ? 12 : 1, step === source.spacing ? height : undefined);
    const node: Node = { x0, z0, size, minY, maxY, children: [], split: false, detailed: false };
    const grid = { ground, height, side, step };
    const level = Math.log2(step / source.spacing) + 1;
    if ((tile && !coarseOnly) || size === blockSize) {
      node.fine = this.mesh(x0, z0, n, 1, grid, skirts, level);
      // The coarser mesh reuses the finer mesh's colours at its own vertices, which are every other one.
      node.coarse = this.mesh(x0, z0, n >> 1, 2, grid, skirts, level + 1, node.fine.geometry.getAttribute('color').array as Uint8Array);
    } else node.coarse = this.mesh(x0, z0, n, 1, grid, skirts, level);
    return node;
  }

  /**
   * Each edge's skirt depth: twice the furthest any coarser level's edge strays from the simulation's samples along
   * it, plus a margin. Neighbours sharing the edge differ by at most that.
   */
  private skirts(x0: number, z0: number, size: number, margin: number, grid?: Float32Array) {
    const { source } = this;
    const n = size / source.spacing, side = n + 3;
    const edges: [number, number, number, number][] = [[x0, z0, 1, 0], [x0, z0 + size, 1, 0], [x0, z0, 0, 1], [x0 + size, z0, 0, 1]];
    const samples = new Float32Array(n + 1);
    return edges.map(([x, z, dx, dz]) => {
      for (let k = 0; k <= n; k++) {
        // A tile on the simulation's grid already has these samples, one row or column in from its border.
        samples[k] = grid ? grid[(1 + (z - z0) / source.spacing + dz * k) * side + 1 + (x - x0) / source.spacing + dx * k]
          : source.height(source.ground(x + dx * k * source.spacing, z + dz * k * source.spacing));
      }
      let worst = 0;
      for (let stride = 2; stride <= 256 / source.spacing; stride *= 2) {
        for (let k = 0; k <= n; k++) {
          const a = Math.floor(k / stride) * stride, b = Math.min(n, a + stride);
          const t = b === a ? 0 : (k - a) / (b - a);
          worst = Math.max(worst, Math.abs(samples[k] - (samples[a] * (1 - t) + samples[b] * t)));
        }
      }
      return 2 * worst + margin;
    });
  }

  /** A grid mesh of m cells a side, taking every `stride`th sample, with skirts. */
  private mesh(x0: number, z0: number, m: number, stride: number,
    { ground, height, side, step }: { ground: Float32Array; height: Float32Array; side: number; step: number },
    skirts: number[], level: number, fineColors?: Uint8Array) {
    const spacing = step * stride, row = m + 1;
    const count = row * row + 4 * row;
    const positions = new Float32Array(count * 3);
    const colors = new Uint8Array(count * 4);
    for (let j = 0; j <= m; j++) for (let i = 0; i <= m; i++) {
      const r = 1 + j * stride, c = 1 + i * stride, at = r * side + c;
      const left = Math.max(0, c - stride), right = Math.min(side - 1, c + stride);
      const up = Math.max(0, r - stride), down = Math.min(side - 1, r + stride);
      const slopeX = (height[r * side + right] - height[r * side + left]) / ((right - left) * step);
      const slopeZ = (height[down * side + c] - height[up * side + c]) / ((down - up) * step);
      const length = Math.hypot(slopeX, 1, slopeZ);
      const v = j * row + i;
      positions[v * 3] = i * spacing;
      positions[v * 3 + 1] = height[at];
      positions[v * 3 + 2] = j * spacing;
      if (fineColors) colors.set(fineColors.subarray((j * stride * (m * stride + 1) + i * stride) * 4, (j * stride * (m * stride + 1) + i * stride) * 4 + 4), v * 4);
      else this.source.shade(x0 + i * spacing, z0 + j * spacing, ground[at], -slopeX / length, 1 / length, -slopeZ / length,
        colors, v * 4);
    }
    // Skirt vertices: north, south, west and east edges, in the order gridIndex expects.
    const edgeVertex = [(k: number) => k, (k: number) => m * row + k, (k: number) => k * row, (k: number) => k * row + m];
    edgeVertex.forEach((top, e) => {
      for (let k = 0; k <= m; k++) {
        const from = top(k), to = row * row + e * row + k;
        positions[to * 3] = positions[from * 3];
        positions[to * 3 + 1] = positions[from * 3 + 1] - skirts[e];
        positions[to * 3 + 2] = positions[from * 3 + 2];
        colors.copyWithin(to * 4, from * 4, from * 4 + 4);
      }
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('color', new Uint8BufferAttribute(colors, 4, true));
    geometry.setIndex(gridIndex(m));
    geometry.computeBoundingSphere();
    const mesh = new Mesh(geometry, this.material);
    mesh.name = `Terrain ${x0},${z0} ${spacing} m`;
    mesh.userData.level = level;
    mesh.userData.cells = m;
    mesh.position.set(x0, 0, z0);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.visible = false;
    this.root.add(mesh);
    return mesh;
  }

  /**
   * One mesh for the sea: open-water nodes and a wide frame around the drawn region. Where it lies under a coarser
   * node's water, both draw the same colour at the same height, so their overlap cannot show.
   */
  private buildOcean() {
    const { source } = this;
    const quads: [number, number, number, number][] = this.openWater.map(([x, z, size]) => [x, z, x + size, z + size]);
    const reach = source.ocean;
    quads.push([source.west - reach, source.north - reach, source.east + reach, source.north],
      [source.west - reach, source.south, source.east + reach, source.south + reach],
      [source.west - reach, source.north, source.west, source.south],
      [source.east, source.north, source.east + reach, source.south]);
    const positions = new Float32Array(quads.length * 12);
    const colors = new Uint8Array(quads.length * 16);
    const indices: number[] = [];
    quads.forEach(([x0, z0, x1, z1], q) => {
      positions.set([x0, 0, z0, x1, 0, z0, x0, 0, z1, x1, 0, z1], q * 12);
      for (let k = 0; k < 4; k++) {
        const x = k % 2 ? x1 : x0, z = k < 2 ? z0 : z1;
        source.shade(x, z, source.ground(x, z), 0, 1, 0, colors, q * 16 + k * 4);
      }
      const a = q * 4;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('color', new Uint8BufferAttribute(colors, 4, true));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();
    const ocean = new Mesh(geometry, this.material);
    ocean.name = 'Open sea';
    return ocean;
  }
}

const snap = (value: number) => Math.sign(value) * Math.ceil(Math.abs(value) / blockSize) * blockSize;

/** Hollow Coast's tiles: full detail over the authored terrain and coarser slopes into the sea. */
export const hollowCoastTiles: TerrainTileSource = {
  west: snap(hollowCoastArea.west - hollowCoastMargin), east: snap(hollowCoastArea.east + hollowCoastMargin),
  north: snap(hollowCoastArea.north - hollowCoastMargin), south: snap(hollowCoastArea.south + hollowCoastMargin),
  spacing: gridSpacing,
  ground: hollowCoastGround,
  height: (ground) => Math.max(0, ground),
  shade: shadeHollowCoast,
  coarse(x0, z0, size) {
    const { west, east, north, south } = hollowCoastArea;
    return x0 + size <= west || x0 >= east || z0 + size <= north || z0 >= south;
  },
  open: (ground) => ground <= seaFloor + 0.01,
  ocean: 40000,
};

/**
 * Where detail changes, in metres from the eye to a node's bounds: a tile's 16 m mesh, a 2,048 m block splitting into
 * tiles, a 4,096 m block splitting, and a 4,096 m block's 128 m mesh.
 */
export interface TerrainDistances { tile: number; block: number; region: number; far: number }
// Refine at 506 m (550 × 0.92) to cover the full 480 m turret range plus cockpit offsets.
export const hollowCoastDistances: TerrainDistances = { tile: 550, block: 900, region: 2400, far: 5000 };

export function createHollowCoastTerrain() {
  return new TerrainView(hollowCoastTiles, hollowCoastGroundMaterial(), hollowCoastDistances);
}
