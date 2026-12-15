import type { Vec3 } from '../flight-math.ts';
import { ObstacleIndex, type Obstacle } from './obstacles.ts';

export type { Obstacle };
export interface TerrainDefinition {
  /** Match the alternating diagonals of a tiled mesh. Other maps use bilinear interpolation. */
  triangulated?: boolean;
  /** Sample the authored landscape at grid vertices (absolute metres). Outside the square extent use seaLevel. */
  elevation(x: number, z: number): number;
  extent: number;
  seaLevel: number;
}

export const gridSpacing = 16;
/** The mesh starts every even-sized tile on a NW–SE diagonal, alternating with NE–SW. */
export const antiDiagonal = (col: number, row: number) => ((col + row) & 1) !== 0;

const tileCells = 16;
const stride = tileCells + 1;
const tileSize = gridSpacing * tileCells;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const nextEdge = (origin: number, delta: number) =>
  delta > 0 ? Math.floor(origin / gridSpacing) + 1 : Math.ceil(origin / gridSpacing) - 1;

/** A deterministic, lazily sampled heightfield. Share one instance across rooms for each map. */
export class Terrain {
  private readonly definition: TerrainDefinition;
  private readonly obstacles: ObstacleIndex;
  private readonly tiles = new Map<number, Float32Array>();
  private readonly ocean: Float32Array;
  private readonly radius: number;

  constructor(definition: TerrainDefinition, obstacles: readonly Obstacle[] = []) {
    this.definition = definition;
    this.obstacles = new ObstacleIndex(obstacles);
    this.radius = Math.ceil(definition.extent / tileSize);
    this.ocean = new Float32Array(stride * stride).fill(definition.seaLevel);
  }

  private tile(x: number, z: number) {
    if (x < -this.radius || z < -this.radius || x >= this.radius || z >= this.radius) return this.ocean;
    const key = (z + this.radius) * 2 * this.radius + x + this.radius;
    const cached = this.tiles.get(key);
    if (cached) return cached;
    const heights = new Float32Array(stride * stride);
    for (let row = 0; row < stride; row++) for (let col = 0; col < stride; col++) {
      const east = x * tileSize + col * gridSpacing, south = z * tileSize + row * gridSpacing;
      heights[row * stride + col] = Math.max(Math.abs(east), Math.abs(south)) >= this.definition.extent
        ? this.definition.seaLevel : this.definition.elevation(east, south);
    }
    this.tiles.set(key, heights);
    return heights;
  }

  /** Half the side of the authored square, centred on the origin, in metres. Outside it is open sea. */
  get extent() { return this.definition.extent; }
  get seaLevel() { return this.definition.seaLevel; }

  /** Absolute surface elevation in metres, including water. */
  heightAt(x: number, z: number) { return this.sample(x, z); }

  /** Upward unit normal. Supply out in a hot loop. */
  normalAt(x: number, z: number, out: Vec3 = [0, 0, 0]): Vec3 {
    this.sample(x, z, out);
    return out;
  }

  private sample(x: number, z: number, normal?: Vec3) {
    const tx = Math.floor(x / tileSize), tz = Math.floor(z / tileSize);
    const tile = this.tile(tx, tz);
    const gx = x/gridSpacing - tx*tileCells, gz = z/gridSpacing - tz*tileCells;
    const col = Math.min(tileCells-1, Math.floor(gx)), row = Math.min(tileCells-1, Math.floor(gz)), i = row*stride + col;
    const u = gx-col, v = gz-row;
    const nw = tile[i], ne = tile[i+1], sw = tile[i+stride], se = tile[i+stride+1];
    let height: number, east: number, south: number;
    if (this.definition.triangulated) {
      // Each triangle's two axis-aligned edges give the slopes of its plane.
      const anti = antiDiagonal(col, row);
      const north = anti ? u+v <= 1 : v <= u;
      const west = anti ? north : !north;
      east = north ? ne-nw : se-sw;
      south = west ? sw-nw : se-ne;
      height = (north ? nw + u*east : sw + u*east) + (north ? v : v-1)*south;
    } else {
      height = mix(mix(nw, ne, u), mix(sw, se, u), v);
      if (!normal) return height;
      east = mix(ne-nw, se-sw, v);
      south = mix(sw-nw, se-ne, u);
    }
    if (normal) {
      const length = Math.hypot(east, gridSpacing, south);
      normal[0] = -east/length; normal[1] = gridSpacing/length; normal[2] = -south/length;
    }
    return height;
  }

  /** Static solid containing the world-space point, including its boundary. */
  obstacleAt(point: Vec3) { return this.obstacles.at(point); }

  /** True on first contact anywhere on the closed segment. The optional hit point can alias an endpoint. */
  segmentBlocked(a: Vec3, b: Vec3, hit?: Vec3): boolean {
    const dx = b[0]-a[0], dy = b[1]-a[1], dz = b[2]-a[2];
    let first = this.obstacles.firstHit(a, b);
    const limit = Math.min(1, first);
    const stepX = dx ? Math.abs(gridSpacing/dx) : Infinity;
    const stepZ = dz ? Math.abs(gridSpacing/dz) : Infinity;
    let edgeX = dx ? (nextEdge(a[0], dx)*gridSpacing-a[0])/dx : Infinity;
    let edgeZ = dz ? (nextEdge(a[2], dz)*gridSpacing-a[2])/dz : Infinity;
    let t = 0;
    let above = a[1] - this.heightAt(a[0], a[2]);
    if (above <= 0) first = 0;
    while (t < limit && first !== 0) {
      const end = Math.min(limit, edgeX, edgeZ);
      const mid = (t+end)/2;
      const last = a[1]+dy*end - this.heightAt(a[0]+dx*end, a[2]+dz*end);
      if (this.definition.triangulated) {
        // Clearance is linear on either side of the cell diagonal. Split there even
        // when both ends are clear, since the diagonal can be a sharp ridge.
        const col = Math.floor((a[0]+dx*mid)/gridSpacing), row = Math.floor((a[2]+dz*mid)/gridSpacing);
        const anti = antiDiagonal(col, row);
        const delta = anti ? dx+dz : dx-dz;
        const cross = delta ? (anti
          ? (col+row+1)*gridSpacing - a[0]-a[2]
          : (col-row)*gridSpacing - a[0]+a[2]) / delta : Infinity;
        if (cross > t && cross < end) {
          const gap = a[1]+dy*cross - this.heightAt(a[0]+dx*cross, a[2]+dz*cross);
          if (gap <= 0) {
            first = mix(t, cross, above/(above-gap));
            break;
          }
          t = cross;
          above = gap;
        }
        if (last <= 0) {
          first = mix(t, end, above/(above-last));
          break;
        }
      } else {
        const middle = a[1]+dy*mid - this.heightAt(a[0]+dx*mid, a[2]+dz*mid);
        // Along a line within one bilinear cell the clearance is exactly A*u²+B*u+C.
        // Check the minimum as well as the ends, so even a grazing ridge cannot be skipped.
        const A = 2*(above + last - 2*middle), B = last-above-A;
        const min = A > 0 ? Math.min(1, Math.max(0, -B/(2*A))) : 1;
        if (last <= 0 || (A*min + B)*min + above <= 0) {
          let lo = 0, hi = last <= 0 ? 1 : min;
          for (let i = 0; i < 42; i++) {
            const u = (lo+hi)/2;
            if ((A*u+B)*u + above > 0) lo = u;
            else hi = u;
          }
          first = mix(t, end, hi);
          break;
        }
      }
      t = end;
      above = last;
      if (end === edgeX) edgeX += stepX;
      if (end === edgeZ) edgeZ += stepZ;
    }
    if (first === Infinity) return false;
    if (hit) {
      hit[0] = a[0]+dx*first; hit[1] = a[1]+dy*first; hit[2] = a[2]+dz*first;
    }
    return true;
  }

  /** Resident sample storage, including duplicated border vertices and the shared ocean tile. */
  get gridBytes() { return (this.tiles.size+1)*this.ocean.byteLength; }
}
