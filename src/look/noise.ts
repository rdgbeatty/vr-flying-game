import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, RGBAFormat } from '@iwsdk/core';
import { sunDirection } from './light.ts';

// Two tiling textures shared by the ground, trees, aircraft and cockpits. They are made on first use, not on import.

const size = 512;

function hash(i: number, j: number, seed: number) {
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ Math.imul(seed + 3, 0x3c6ef35f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** One octave of smooth noise on a lattice that wraps at the texture's edges. */
function octave(columns: number, rows: number, seed: number) {
  const grid = new Float32Array(columns * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) grid[j * columns + i] = hash(i, j, seed);
  return (x: number, y: number) => {
    const u = x / size * columns, v = y / size * rows, i = Math.floor(u), j = Math.floor(v);
    let a = u - i, b = v - j;
    a = a * a * (3 - 2 * a);
    b = b * b * (3 - 2 * b);
    const left = ((i % columns) + columns) % columns, right = (left + 1) % columns;
    const top = (((j % rows) + rows) % rows) * columns, bottom = ((((j + 1) % rows) + rows) % rows) * columns;
    return (grid[top + left] * (1 - a) + grid[top + right] * a) * (1 - b) + (grid[bottom + left] * (1 - a) + grid[bottom + right] * a) * b;
  };
}

function fractal(cells: number, octaves: number, seed: number, stretch = 1) {
  const layers = Array.from({ length: octaves }, (_, k) => octave(cells << k, Math.round((cells << k) * stretch), seed + k));
  const weights = layers.map((_, k) => 0.55 ** k), total = weights.reduce((sum, w) => sum + w, 0);
  return (x: number, y: number) => {
    let sum = 0;
    for (let k = 0; k < layers.length; k++) sum += weights[k] * layers[k](x, y);
    return sum / total;
  };
}

function tiling(data: Uint8Array, name: string) {
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.name = name;
  texture.colorSpace = NoColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

const byte = (v: number) => 255 * Math.min(1, Math.max(0, v));
const once = <T>(make: () => T) => {
  let value: T | undefined;
  return () => value ??= make();
};

/** Red: fine grain. Green: broad patches. Blue: cells, for tree crowns and cobbles. Alpha: wind ripples on water. */
export const noiseTexture = once(() => {
  const grain = fractal(32, 4, 1), broad = fractal(5, 6, 11), bend = fractal(6, 3, 40);
  const swell = fractal(10, 4, 21, 2.4), chop = fractal(26, 3, 27, 2);
  const cells = 40, jitter = new Float32Array(cells * cells * 2);
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    jitter[(j * cells + i) * 2] = hash(i, j, 71);
    jitter[(j * cells + i) * 2 + 1] = hash(i, j, 72);
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * cells, v = y / size * cells, ci = Math.floor(u), cj = Math.floor(v);
    let nearest = 81;
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
      const at = (((j + cells) % cells) * cells + (i + cells) % cells) * 2;
      const dx = i + jitter[at] - u, dy = j + jitter[at + 1] - v;
      nearest = Math.min(nearest, dx * dx + dy * dy);
    }
    const o = (y * size + x) * 4, warp = bend(x, y) * 26;
    data[o] = byte((grain(x, y) - 0.5) * 1.9 + 0.5);
    data[o + 1] = byte((broad(x, y) - 0.5) * 1.7 + 0.5);
    data[o + 2] = byte(1 - Math.sqrt(nearest) * 1.15);
    data[o + 3] = byte((0.62 * swell(x + warp * 0.3, y + warp) + 0.38 * chop(x, y + warp) - 0.5) * 2.1 + 0.5);
  }
  return tiling(data, 'Noise');
});

/** The noise with its alpha replaced by relief: the grain embossed towards the sun, which stands in for a normal map. */
export const reliefTexture = once(() => {
  const source = noiseTexture().image.data as Uint8Array, data = new Uint8Array(source);
  const flat = Math.hypot(sunDirection.x, sunDirection.z);
  const dx = Math.round(sunDirection.x / flat * 9), dy = Math.round(sunDirection.z / flat * 9);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const towards = (((y + dy) + size) % size) * size + ((x + dx) + size) % size;
    data[(y * size + x) * 4 + 3] = Math.max(0, Math.min(255, 128 + (source[(y * size + x) * 4] - source[towards * 4]) * 0.5));
  }
  return tiling(data, 'Relief');
});
