import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from '@iwsdk/core';
import { ShotPreview } from '../src/client/shot-preview.ts';
import { tracerStart } from '../src/shared/weapons.ts';

test('the local streak sweeps from the displayed barrel without restarting on confirmation', () => {
  const preview = new ShotPreview();
  const { mesh } = preview;
  const origin = new Vector3(12, 50, 20);
  const impact = new Vector3(-50, 50, 20);
  const end = (side: number) => new Vector3(0, side * mesh.scale.y / 2, 0).applyQuaternion(mesh.quaternion).add(mesh.position);
  preview.render(0, 10, origin, impact, 'turret', true, 6, 10, 4);
  assert.ok(mesh.visible);
  assert.ok(end(-1).distanceTo(new Vector3(12 - tracerStart, 50, 20)) < 1e-6);
  assert.equal(tracerStart, 0.30);
  const tip = end(1);
  preview.confirm({ kind: 'gun', station: 'observer', id: 1, tick: 11, aircraftId: 'blue', position: [12, 50, 20] });
  assert.equal(preview.sightAmmo('turret', 5), 5);
  origin.set(10, 25, 14);
  impact.set(10, 25, 13.5);
  preview.render(14, 11, origin, impact, 'turret', true, 5, 15, 4);
  assert.ok(mesh.visible);
  assert.ok(end(-1).distanceTo(tip) < 1e-6);
  assert.ok(end(1).x < 2, 'the next frame covers ten metres on the original cast');
  preview.render(55, 12, origin, impact, 'turret', true, 5, 15, 4);
  assert.ok(!mesh.visible);
});

test('every confirmed round lights even when the server never sends a ready snapshot', () => {
  const preview = new ShotPreview();
  const origin = new Vector3(10, 25, 14), impact = new Vector3(10, 25, 13.5);
  for (let id = 1; id <= 4; id++) {
    const tick = id * 4, ammo = 4 - id;
    preview.confirm({ kind: 'gun', station: 'observer', id, tick, aircraftId: 'blue', position: [10, 25, 14] });
    assert.equal(preview.sightAmmo('turret', ammo), ammo + 1);
    preview.render(id * 134, tick, origin, impact, 'turret', true, ammo, tick + 4, 4);
    assert.ok(preview.mesh.visible);
    assert.equal(preview.mesh.scale.y, 0.25);
    assert.equal(preview.mesh.position.z, 13.625);
    preview.render(id * 134 + 14, tick, origin, impact, 'turret', true, ammo, tick + 4, 4);
    assert.ok(!preview.mesh.visible);
  }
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
  assert.ok(!gun(110, 10, null));
  assert.ok(!gun(170, 13, null));
  assert.ok(!gun(200, 14, null), 'a cooldown alone cannot confirm a prediction');
  preview.confirm({ kind: 'gun', id: 1, tick: 33, aircraftId: 'blue', position: [0, 0, 0] });
  preview.render(900, 33, from, to, 'gun', true, null, 37, 4);
  assert.ok(!preview.mesh.visible, 'late confirmation must not replay the first round');
  assert.ok(gun(1040, 37, null));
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

test('batched confirmations light once each in firing order, including the last round', () => {
  const preview = new ShotPreview();
  const origin = new Vector3(), target = new Vector3(0, 0, -100);
  for (let id = 1; id <= 3; id++) {
    preview.confirm({ kind: 'gun', station: 'observer', id, tick: id * 4, aircraftId: 'blue', position: [0, 0, 0] });
  }
  for (let frame = 0; frame < 3; frame++) {
    assert.equal(preview.sightAmmo('turret', 0), 3 - frame);
    preview.render(frame * 16, 12, origin, target, 'turret', false, 0, 16, 4);
    assert.ok(preview.mesh.visible);
    assert.ok(Math.abs(preview.mesh.scale.y - 2) < 1e-6);
  }
  assert.equal(preview.sightAmmo('turret', 0), 0);
  preview.render(100, 15, origin, target, 'turret', true, 0, 16, 4);
  assert.ok(!preview.mesh.visible);
});
