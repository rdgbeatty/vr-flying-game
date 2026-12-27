import { Object3D } from '@iwsdk/core';

const usual = Object3D.prototype.updateMatrixWorld;

/**
 * Places the scene under `root` for drawing, without the hidden parts. three.js recalculates every object each frame,
 * hidden or not, and everything under a parent that rebuilds its own matrix. That was 1,750 objects for 260 on screen,
 * and a third of the garbage that made the headset pause (ADR 92). `root` and its ancestors must never move.
 *
 * A hidden object keeps an old `matrixWorld`. Call `updateWorldMatrix(true, false)` or `getWorldPosition` to read one.
 */
export function placeOnlyShown(root: Object3D) {
  for (let object: Object3D | null = root; object; object = object.parent) holdStill(object);
  root.updateMatrixWorld = function (force) { place(this, Boolean(force)); };
}

/** For an object that stays where it is. Its children may still move. */
export function holdStill(object: Object3D) {
  object.updateMatrix();
  object.matrixAutoUpdate = false;
}

function place(object: Object3D, force: boolean) {
  if (object.matrixAutoUpdate) object.updateMatrix();
  if (object.matrixWorldNeedsUpdate || force) {
    if (object.matrixWorldAutoUpdate) {
      if (object.parent) object.matrixWorld.multiplyMatrices(object.parent.matrixWorld, object.matrix);
      else object.matrixWorld.copy(object.matrix);
    }
    object.matrixWorldNeedsUpdate = false;
    force = true;
  }
  const { children } = object;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    // It may miss a move while hidden, so it is placed with all its children once it shows.
    if (!child.visible) child.matrixWorldNeedsUpdate = true;
    // Skinned meshes and cameras do more than this.
    else if (child.updateMatrixWorld !== usual) child.updateMatrixWorld(force);
    else place(child, force);
  }
}
