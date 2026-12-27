import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Scene, Vector3 } from '@iwsdk/core';
import { holdStill, placeOnlyShown } from '../src/client/scene-walk.ts';

function world() {
  const scene = new Scene(), root = new Group(), craft = new Group(), gun = new Group(), hill = new Group(), tree = new Group();
  scene.add(root);
  root.add(craft, hill);
  craft.add(gun);
  hill.add(tree);
  gun.position.set(1, 0, 0);
  hill.position.set(0, 50, 0);
  tree.position.set(0, 0, 5);
  placeOnlyShown(root);
  holdStill(hill);
  holdStill(tree);
  scene.updateMatrixWorld();
  return { scene, craft, gun, hill, tree };
}
const at = (object: Group) => new Vector3().setFromMatrixPosition(object.matrixWorld).toArray();

test('objects on screen are placed as three.js would', () => {
  const { scene, craft, gun, tree } = world();
  craft.position.set(10, 0, 0);
  scene.updateMatrixWorld();
  assert.deepEqual(at(gun), [11, 0, 0]);
  assert.deepEqual(at(tree), [0, 50, 5]);
});

test('hidden objects rest, and catch up with every move once they show', () => {
  const { scene, craft, gun } = world();
  craft.visible = false;
  craft.position.set(10, 0, 0);
  scene.updateMatrixWorld();
  assert.deepEqual(at(gun), [1, 0, 0], 'no work while hidden');
  assert.equal(gun.getWorldPosition(new Vector3()).x, 11, 'but it can still be asked where it is');
  craft.position.set(20, 0, 0);
  craft.visible = true;
  scene.updateMatrixWorld();
  assert.deepEqual(at(gun), [21, 0, 0]);
});

test('a child hidden while its parent moves is placed with its own children when it shows', () => {
  const { scene, craft, gun } = world();
  const sight = new Group();
  sight.position.set(0, 2, 0);
  gun.add(sight);
  holdStill(gun);
  holdStill(sight);
  gun.visible = false;
  craft.position.set(10, 0, 0);
  scene.updateMatrixWorld();
  craft.position.set(20, 0, 0);
  scene.updateMatrixWorld();
  gun.visible = true;
  scene.updateMatrixWorld();
  assert.deepEqual(at(sight), [21, 2, 0]);
});

test('ground that stays put is not recalculated', () => {
  const { scene, tree } = world();
  let sums = 0;
  const { multiplyMatrices } = tree.matrixWorld;
  tree.matrixWorld.multiplyMatrices = (a, b) => { sums++; return multiplyMatrices.call(tree.matrixWorld, a, b); };
  for (let frame = 0; frame < 5; frame++) scene.updateMatrixWorld();
  assert.equal(sums, 0);
});
