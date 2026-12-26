import { Mesh, PlaneGeometry } from '@iwsdk/core';
import { pavingMaterial } from '../look/paving-material.ts';
import type { ServicePoint } from '../shared/maps.ts';
import type { Terrain } from '../shared/terrain/index.ts';

/** A friendly service pad: a green ring, the colour of the map's REARM marks, around an H (ADR 67). */
export function makeHelipad(point: Extract<ServicePoint, { kind: 'helipad' }>, terrain: Terrain) {
  const { size } = point;
  const mesh = new Mesh(new PlaneGeometry(size, size).rotateX(-Math.PI / 2), pavingMaterial({ width: size, length: size, friendly: true, pad: true }));
  mesh.name = point.label;
  mesh.position.set(point.x, terrain.heightAt(point.x, point.z) + 0.015, point.z);
  return mesh;
}
