import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from '@iwsdk/core';
import { ShotPreview } from '../src/client/shot-preview.ts';
import { tracerStart } from '../src/shared/weapons.ts';

test('first light follows the current sight cast, clips at short impacts and hands off to the server', () => {
  const preview = new ShotPreview();
  const { mesh } = preview;
  const origin = new Vector3(12, 50, 20);
  const impact = new Vector3(-50, 50, 20);
  const end = (side: number) => new Vector3(0, side * mesh.scale.y / 2, 0).applyQuaternion(mesh.quaternion).add(mesh.position);
  preview.render(0, 10, origin, impact, 'turret', true, 6, 10, 4);
  assert.ok(mesh.visible);
  assert.ok(end(-1).distanceTo(new Vector3(12 - tracerStart, 50, 20)) < 1e-6);
  origin.set(10, 25, 14);
  impact.set(10, 25, 13.5);
  preview.render(14, 10, origin, impact, 'turret', false, 6, 10, 4);
  assert.ok(mesh.visible);
  assert.ok(end(-1).distanceTo(new Vector3(10, 25, 13.75)) < 1e-6);
  assert.ok(end(1).distanceTo(impact) < 1e-6);
  preview.confirm({ kind: 'gun', station: 'observer', id: 1, tick: 11, aircraftId: 'blue', position: [12, 50, 20] });
  preview.render(18, 11, origin, impact, 'turret', true, 5, 15, 4);
  assert.ok(!mesh.visible);
});

test('preview obeys ammunition, server readiness and local cooldown during delayed snapshots', () => {
  const preview = new ShotPreview();
  const from = new Vector3(), to = new Vector3(0, 0, -100);
  const gun = (now: number, tick: number, ammo: number | null) => {
    preview.render(now, tick, from, to, 'gun', true, ammo, 10, 4);
    return preview.mesh.visible;
  };
  assert.ok(!gun(0, 8, 20));
  assert.ok(!gun(60, 10, 0));
  assert.ok(gun(61, 10, null));
  assert.ok(!gun(90, 10, null));
  assert.ok(!gun(170, 13, null));
  assert.ok(gun(200, 14, null));
  preview.clear();
  assert.ok(!preview.mesh.visible);
  assert.ok(gun(210, 10, 1));
  preview.render(220, 10, from, to, 'burst', false, 7, 10, 28);
  assert.ok(!preview.mesh.visible);
  preview.render(221, 10, from, to, 'burst', true, 7, 10, 28);
  assert.ok(preview.mesh.visible);
  preview.render(300, 12, from, to, 'burst', true, 7, 10, 28);
  assert.ok(!preview.mesh.visible);
});
