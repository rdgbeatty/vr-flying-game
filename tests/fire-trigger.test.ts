import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, type Group, type Mesh, type Object3D, Vector3 } from '@iwsdk/core';
import { FireTrigger } from '../src/client/fire-trigger.ts';
import { fit } from '../src/client/fit.ts';
import { trims } from '../src/look/trims.ts';
import { bombStation } from '../src/scene-assets/bomb-station.scene-asset.ts';
import { dashScope } from '../src/scene-assets/dash-scope.scene-asset.ts';
import { gunshipEye } from '../src/scene-assets/gunship-eye.scene-asset.ts';
import { laserScope } from '../src/scene-assets/laser-scope.scene-asset.ts';
import { poweredYoke } from '../src/scene-assets/powered-nose.scene-asset.ts';
import { trigger, triggerLit, triggerPaint, triggerRise, wordDark, wordLit } from '../src/scene-assets/trigger.ts';
import { windowGun } from '../src/scene-assets/window-gun.scene-asset.ts';

// The red trigger on top of every grip ([ADR 106](../docs/adr/106-triggers-stand-up.md)).

const frame = 1 / 72;
const lever = () => {
  const model = trigger('Pull', ['guns', 'cannon'], { top: 0.066, front: 0.026 }), pull = new FireTrigger(model, 'Pull');
  const moved = model.getObjectByName('Pull')!, red = moved.getObjectByName('Trigger lever') as Mesh;
  const show = (frames: number, ...[pulled, ready, fires, automatic]: [boolean, boolean, 'guns' | 'cannon', boolean?]) => {
    for (let i = 0; i < frames; i++) pull.show(frame, pulled, ready, fires, automatic);
  };
  const sign = (word: string) => moved.getObjectByName(`Trigger word ${word}`) as Mesh;
  return { moved, red, show, sign };
};

test('a trigger lies flat and dark until it will fire, then stands up and lights', () => {
  const { moved, red, show, sign } = lever();
  show(20, false, false, 'guns');
  assert.equal(moved.rotation.x, 0);
  assert.deepEqual([red.material, sign('guns').material], [triggerPaint, wordDark]);
  show(1, false, true, 'guns');
  assert.deepEqual([red.material, sign('guns').material], [triggerLit, wordLit], 'at once');
  show(40, false, true, 'guns');
  assert.ok(moved.rotation.x > triggerRise * 0.98);
  show(40, false, false, 'guns');
  assert.ok(moved.rotation.x < 0.001);
  assert.equal(red.material, triggerPaint);
});

test('the finger pulls it flat within a tenth of a second, and it chatters only under guns that fire', () => {
  const { moved, show } = lever();
  show(60, false, true, 'cannon');
  show(7, true, true, 'cannon');
  assert.ok(moved.rotation.x < triggerRise * 0.02, `${moved.rotation.x}`);
  let highest = 0;
  const firing = (ready: boolean) => {
    highest = 0;
    for (let i = 0; i < 72; i++) { show(1, true, ready, 'guns', true); if (i > 10) highest = Math.max(highest, moved.rotation.x); }
  };
  firing(true);
  assert.ok(highest > triggerRise * 0.15 && highest < triggerRise * 0.45, `it jumps to ${highest}`);
  firing(false);
  assert.ok(highest < 0.01, 'empty guns are still');
});

test('its word says what it fires', () => {
  const { show, sign } = lever();
  show(1, false, true, 'guns');
  assert.deepEqual([sign('guns').visible, sign('cannon').visible], [true, false]);
  show(1, false, true, 'cannon');
  assert.deepEqual([sign('guns').visible, sign('cannon').visible], [false, true]);
});

test('every trigger is on top of its grip, hangs away from the player, and can move once the fitting is joined up', () => {
  const grips: readonly (readonly [Group, string, string])[] = [
    [poweredYoke, 'Nose left trigger', 'Nose left grip'], [poweredYoke, 'Nose right trigger', 'Nose right grip'],
    [windowGun, 'Gun left trigger', 'Gun left grip'], [windowGun, 'Gun right trigger', 'Gun right grip'],
    [laserScope, 'Scope left trigger', 'Scope left grip'], [dashScope, 'Scope right trigger', 'Scope right grip'],
    [gunshipEye, 'Scope right trigger', 'Scope right grip'], [bombStation, 'Glide trigger', 'Glide grip'],
  ];
  const at = new Vector3();
  const bounds = (of: Object3D, seen: Object3D) => {
    const box = new Box3();
    of.traverse((node) => {
      const place = (node as Mesh).isMesh && (node as Mesh).geometry.getAttribute('position');
      if (place) for (let i = 0; i < place.count; i++) box.expandByPoint(seen.worldToLocal(at.fromBufferAttribute(place as never, i).applyMatrix4(node.matrixWorld)));
    });
    return box;
  };
  for (const [asset, name, grip] of grips) {
    const model = asset.clone(true);
    if (asset !== poweredYoke) fit(model, trims.bulwark);
    model.updateMatrixWorld(true);
    const moved = model.getObjectByName(name)!, held = model.getObjectByName(grip)!, red = moved.getObjectByName('Trigger lever')!;
    const { min, max } = bounds(red, held);
    assert.ok(max.y > 0.05, `${name}: over the fist, at ${max.y.toFixed(3)} m`);
    assert.ok(min.z < -0.025 && min.y < 0.025, `${name}: and down before the first finger`);
    assert.ok(Math.abs(min.x + max.x) < 0.006, `${name}: in the middle`);
  }
});
