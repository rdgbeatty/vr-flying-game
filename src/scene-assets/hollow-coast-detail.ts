import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from '@iwsdk/core';
import { smoothstep, terrainSeed } from '../shared/terrain/shapes.ts';

const size = 384;
export const detailMetres = 256;

// Wrap the lattice itself so both the value and the slope meet at the tile boundary.
// Precompute the seeds once per lattice point to keep map selection quick.
function noise(columns: number, rows: number, seed: number) {
  const grid = new Float32Array(columns * rows);
  for (let i = 0; i < grid.length; i++) grid[i] = 2 * terrainSeed(i, seed) - 1;
  return (x: number, z: number) => {
    const u = x * columns / size, v = z * rows / size;
    const i = Math.floor(u), j = Math.floor(v);
    const tx = smoothstep(0, 1, u - i), tz = smoothstep(0, 1, v - j);
    const left = i % columns, right = (i + 1) % columns;
    const top = (j % rows) * columns, bottom = ((j + 1) % rows) * columns;
    return (1 - tz) * ((1 - tx) * grid[top + left] + tx * grid[top + right])
      + tz * ((1 - tx) * grid[bottom + left] + tx * grid[bottom + right]);
  };
}

/** One linear sample supplies ground grain, larger patches, planted rows and wind ripples. */
export function makeCoastDetail() {
  const patches = noise(12, 12, 1), clumps = noise(43, 43, 2), grit = noise(139, 139, 3);
  const swell = noise(15, 49, 4), chop = noise(52, 157, 5);
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
    const i = (z * size + x) * 4;
    const fine = grit(x, z), mid = clumps(x, z);
    const broad = patches(x, z);
    const grain = terrainSeed(x, z) - 0.5;
    pixels[i] = 128 + 72 * fine + 62 * mid + 78 * grain;
    pixels[i + 1] = 128 + 92 * broad + 45 * mid + 20 * fine;
    // Four-metre cultivation strips with a little wander and occasional broken edges.
    pixels[i + 2] = 128 + 86 * Math.sin(2 * Math.PI * (x * 64 + z * 5) / size + broad + 0.3 * mid) + 28 * fine;
    // Bend the ripples with the larger patches and catch light on broken crests.
    const wave = swell(x, z + 8 + 7 * broad) * 0.58 + chop(x, z + 4 + 3 * mid) * 0.75;
    pixels[i + 3] = 124 + 85 * wave + 112 * smoothstep(0.45, 0.9, wave) + 34 * grain;
  }
  const map = new DataTexture(new Uint8Array(pixels.buffer), size, size, RGBAFormat);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}
