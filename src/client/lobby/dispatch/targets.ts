import { Box3, Matrix4, Ray, Vector3, type Object3D } from '@iwsdk/core';
import type { Action } from './model.ts';
import { gestureTargets } from '../../gesture-targets.ts';

interface Target { action: Action; node: Object3D; box: Box3; inverse: Matrix4; on: boolean }

/** What a mouse or a controller can point at. Boxes, so a small model or a thin key is easy to hit, and nothing is allocated a frame. */
export class Targets {
  private readonly list: Target[] = [];
  private readonly ray = new Ray();
  private readonly point = new Vector3();
  /** How far along the last ray the hit was, in metres. */
  distance = Infinity;

  /** A box `size` around `at`, in the node's own space. */
  add(action: Action, node: Object3D, size: readonly [number, number, number], at: readonly [number, number, number] = [0, 0, 0]) {
    const half = new Vector3(...size).multiplyScalar(.5), middle = new Vector3(...at);
    // The browser regression finds what to press by this.
    (node.userData.press ??= {})[action] = at;
    const target = { action, node, box: new Box3(middle.clone().sub(half), middle.clone().add(half)), inverse: new Matrix4(), on: true };
    this.list.push(target);
    if (import.meta.env.DEV) gestureTargets(node, add => { if (target.on) add(`ray/${action}`, middle); });
  }

  enable(action: Action, on: boolean) {
    for (const target of this.list) if (target.action === action) target.on = on;
  }

  /** Call after any node moves. */
  refresh() {
    for (const { node, inverse } of this.list) {
      node.updateWorldMatrix(true, false);
      inverse.copy(node.matrixWorld).invert();
    }
  }

  pick(ray: Ray): Action | undefined {
    let found: Action | undefined;
    this.distance = Infinity;
    for (const { action, box, inverse, node, on } of this.list) {
      if (!on) continue;
      this.ray.copy(ray).applyMatrix4(inverse);
      if (!this.ray.intersectBox(box, this.point)) continue;
      const distance = this.point.applyMatrix4(node.matrixWorld).distanceTo(ray.origin);
      if (distance < this.distance) { this.distance = distance; found = action; }
    }
    return found;
  }
}
