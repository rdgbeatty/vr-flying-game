import { DataTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from '@iwsdk/core';
import type { ServicePoint } from '../shared/maps.ts';
import type { Terrain } from '../shared/terrain/index.ts';

const pixels = 64;
const texels = new Uint8Array(pixels * pixels * 4);
for (let row = 0; row < pixels; row++) for (let col = 0; col < pixels; col++) {
  const x = Math.abs(col + 0.5 - pixels / 2), z = Math.abs(row + 0.5 - pixels / 2);
  const edge = Math.max(x, z);
  const border = edge >= 26 && edge < 29;
  const letter = (Math.abs(x - 8) < 2.5 && z < 13) || (x < 9 && z < 2.5);
  const color = border || letter ? 227 : 69;
  const i = (row * pixels + col) * 4;
  texels[i] = color;
  texels[i + 1] = border || letter ? 219 : 77;
  texels[i + 2] = border || letter ? 190 : 76;
  texels[i + 3] = 255;
}
const map = new DataTexture(texels, pixels, pixels);
map.colorSpace = SRGBColorSpace;
map.needsUpdate = true;
const material = new MeshBasicMaterial({ map, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
const plane = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

export function makeHelipad(point: Extract<ServicePoint, { kind: 'helipad' }>, terrain: Terrain) {
  const mesh = new Mesh(plane, material);
  mesh.name = point.label;
  mesh.position.set(point.x, terrain.heightAt(point.x, point.z) + 0.015, point.z);
  mesh.scale.set(point.size, 1, point.size);
  return mesh;
}
