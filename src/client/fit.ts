import { type Object3D } from '@iwsdk/core';
import type { Trim } from '../look/trims.ts';
import { mergeByMaterial } from '../scene-assets/cabin.ts';
import { dress } from './dress.ts';

/**
 * Puts a gunner's fitting in an aircraft's trim and joins its parts ([ADR 85](../../docs/adr/85-gunner-stations.md)): one
 * mesh for the trim and one for each other material, in the root and in each node marked `userData.moving`. Parts marked
 * `userData.lamp` stay as they are, so the client can light them.
 */
export function fit(root: Object3D, trim: Trim) {
  const moving: Object3D[] = [];
  root.traverse((node) => { if (node !== root && node.userData.moving) moving.push(node); });
  for (const node of [...moving, root]) {
    if (!node.children.length) continue;
    const others = moving.filter((other) => other !== node);
    const dressed = dress(node, trim, { take: true, name: `${node.name} interior`, skip: others });
    mergeByMaterial(node, (part) => Boolean(part.userData.moving || part.userData.lamp));
    if (dressed.geometry.index!.count) node.add(dressed);
  }
}
