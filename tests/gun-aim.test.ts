import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GunAim, type GunTarget } from '../src/client/gun-aim.ts';
import type { Vec3 } from '../src/shared/flight-math.ts';
import { targetHitVolume } from '../src/shared/target-hit-volume.ts';
import { Terrain } from '../src/shared/terrain/index.ts';
import { gunRange } from '../src/shared/weapons.ts';

const ground = new Terrain({ extent: 1024, seaLevel: 0, elevation: () => 0 });
const from: Vec3 = [0, 2, 0];
const aim: Vec3 = [0, 0, -1];
const still: Vec3 = [0, 0, 0];

function enemy(x: number, z: number, velocity = still): GunTarget {
  return { volume: targetHitVolume({ kind: 'armored' }, false), position: { x, y: 0, z }, velocity, live: true };
}

test('gun sight follows the round carrying the firing aircraft’s velocity', () => {
  const cast = new GunAim();
  const point: Vec3 = [0, 0, 0];
  const targets = [enemy(24, -240)];
  assert.equal(cast.cast(from, aim, still, gunRange.pilot, ground, targets, point), 'range');
  assert.equal(cast.cast(from, aim, [72, 0, 0], gunRange.pilot, ground, targets, point), 'target');
  assert.ok(Math.abs(point[0] - 23.6) < 1e-9 && Math.abs(point[2] + 236) < 1e-9);
});

test('gun sight leads a crossing target and stops lighting once it will cross too late', () => {
  const cast = new GunAim();
  const point: Vec3 = [0, 0, 0];
  assert.equal(cast.cast(from, aim, still, gunRange.pilot, ground, [enemy(-40, -240)], point), 'range');
  assert.equal(cast.cast(from, aim, still, gunRange.pilot, ground, [enemy(-40, -240, [120, 0, 0])], point), 'target');
  assert.deepEqual(point, [0, 2, -236]);
  assert.equal(cast.cast(from, aim, still, gunRange.pilot, ground, [enemy(-60, -240, [120, 0, 0])], point), 'range');
  assert.equal(cast.cast(from, aim, still, gunRange.pilot, ground, [enemy(0, -240, [120, 0, 0])], point), 'range');
});

test('terrain cuts the prediction short and the sight selects the nearest live target before it', () => {
  const ridge = new Terrain({ extent: 1024, seaLevel: 0, elevation: (_, z) => z === -96 ? 8 : 0 });
  const cast = new GunAim();
  const point: Vec3 = [0, 0, 0];
  const behind = enemy(0, -160);
  const destroyed = { ...enemy(0, -28), live: false };
  assert.equal(cast.cast(from, aim, still, gunRange.pilot, ridge, [behind, destroyed], point), 'terrain');
  assert.ok(Math.abs(point[2] + 84) < 1e-9);
  assert.equal(cast.cast(from, aim, still, gunRange.pilot, ridge, [behind, enemy(0, -72), destroyed, enemy(0, -55)], point), 'target');
  assert.deepEqual(point, [0, 2, -51]);
});

test('the gun sight includes a target at maximum range and respects the pilot and turret ranges', () => {
  const cast = new GunAim();
  const point: Vec3 = [0, 0, 0];
  assert.equal(cast.cast(from, aim, still, gunRange.pilot, ground, [enemy(0, -364)], point), 'target');
  assert.deepEqual(point, [0, 2, -360]);
  assert.equal(cast.cast(from, aim, still, gunRange.pilot, ground, [enemy(0, -400)], point), 'range');
  assert.equal(cast.cast(from, aim, still, gunRange.observer, ground, [enemy(0, -400)], point), 'target');
  assert.deepEqual(point, [0, 2, -396]);
});
