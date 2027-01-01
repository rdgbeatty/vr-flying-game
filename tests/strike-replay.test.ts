import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Mesh, Vector3 } from '@iwsdk/core';
import { maps } from '../src/shared/maps.ts';
import { mission } from '../src/shared/missions/catalog.ts';
import type { StrikeEvent, StrikeSnapshot } from '../src/shared/strike.ts';
import type { GunTarget } from '../src/client/gun-aim.ts';
import { replayLead, StrikeReplay, vantage, watchKill, watchMiss } from '../src/client/strike-replay.ts';

// After a glide bomb hits, its gunner sees it come in again from beside the target ([ADR 100](../docs/adr/100-watch-the-bomb-hit.md)).

const { terrain } = maps[mission('strike').map];
const at = new Vector3(40, 0, -300);
at.y = terrain.heightAt(at.x, at.z);
const shot = 7, hitTick = 300, now = 5000;
const event = (id: number, kind: StrikeEvent['kind'], x = at.x): StrikeEvent =>
  ({ id, tick: hitTick, kind, position: [x, at.y, at.z], aircraftId: 'blue', station: 'observer', shot });
const strike = (health: readonly number[], events: StrikeEvent[] = []) => ({ activity: 'strike', run: 1, score: 0, complete: false, owner: null,
  targets: health.map((left, i) => ({ id: `t${i}`, health: left, active: true })), drops: [], events }) as StrikeSnapshot;
/** Targets in a row, `gap` metres from where the bomb hits. */
const row = (...gaps: number[]) => gaps.map((gap) => ({ position: { x: at.x + gap, y: at.y, z: at.z } })) as unknown as GunTarget[];

/** A bomb that flew north at 60 m/s and came down on `at`, and what the room then sent. */
function flown(before: StrikeSnapshot, after: StrikeSnapshot, targets: GunTarget[]) {
  const replay = new StrikeReplay(undefined, new Mesh());
  for (let tick = hitTick - 90; tick < hitTick; tick += 1.5) {
    const left = (hitTick - tick) * 2;
    replay.record({ id: shot, aircraftId: 'blue', position: [at.x, at.y + left * 0.5, at.z + left * 0.87], yaw: 0, pitch: -0.52, turnRate: 0, left: 100 }, tick);
  }
  return { replay, started: replay.begin(before, after, targets, terrain, now) };
}

test('the gunner learns nothing of a kill until the bomb hits in the replay, and then all of it', () => {
  const after = strike([0, 30], [event(8, 'impact'), event(9, 'destroyed')]);
  const other: StrikeEvent = { ...event(10, 'impact'), shot: 99 };
  const { replay, started } = flown(strike([40, 30]), after, row(3, 400));
  assert.ok(started && replay.killed);
  const shown = replay.hide({ ...after, targets: [after.targets[0], { ...after.targets[1], health: 12 }], events: [...after.events, other] });
  assert.deepEqual(shown.targets.map(({ health }) => health), [40, 12], 'the one it hit still stands, and the rest goes on');
  assert.deepEqual(shown.events, [other]);
  assert.equal(replay.update(now + replayLead - 1), undefined);
  assert.equal(replay.update(now + replayLead), 'hit');
  assert.deepEqual(replay.events.map(({ kind }) => kind), ['impact', 'destroyed']);
  const later = replay.hide(after);
  assert.equal(later.targets[0].health, 0, 'now it is gone');
  assert.deepEqual(later.events, [], 'and is not told twice');
  assert.equal(replay.update(now + replayLead + watchKill - 1), undefined);
  assert.equal(replay.update(now + replayLead + watchKill), 'over');
  assert.ok(replay.running, 'the smoke stays until the view is black');
  assert.equal(replay.update(now + replayLead + watchKill + 200), undefined);
  assert.ok(!replay.running);
});

test('a miss is watched too, with the target it missed in view', () => {
  const { replay, started } = flown(strike([40]), strike([40], [event(8, 'impact')]), row(40));
  assert.ok(started && !replay.killed);
  const ahead = new Vector3(0, 0, -1).applyQuaternion(replay.turn), up = new Vector3(0, 1, 0).applyQuaternion(replay.turn);
  for (const x of [at.x, at.x + 40]) {
    const way = new Vector3(x, at.y, at.z).sub(replay.eye).normalize();
    assert.ok(way.angleTo(ahead) < 0.5, `${(way.angleTo(ahead) * 57.3).toFixed(0)}° from the middle`);
  }
  assert.ok(up.y > 0.8 && Math.abs(new Vector3(1, 0, 0).applyQuaternion(replay.turn).y) < 1e-9, 'the horizon is level');
  replay.update(now + replayLead);
  assert.equal(replay.update(now + replayLead + watchMiss), 'over');
});

test('a bomb that was hit but not destroyed anything keeps its target standing', () => {
  const { replay } = flown(strike([72]), strike([36], [event(8, 'impact'), event(9, 'hit')]), row(2));
  assert.equal(replay.killed, false);
  assert.equal(replay.hide(strike([36])).targets[0].health, 72);
});

test('a bomb lost at the end of its range, or taken away, has nothing to show', () => {
  assert.equal(flown(strike([40]), strike([40], [{ ...event(8, 'impact'), shot: 6 }]), row(3)).started, false);
  assert.equal(flown(undefined as never, strike([40], [event(8, 'impact')]), row(3)).started, false);
  const { replay } = flown(strike([40]), strike([40]), row(3));
  const unchanged = strike([40]);
  assert.equal(replay.hide(unchanged), unchanged);
});

test('there is a clear, dry place to watch every target on both maps from, whichever way the bomb comes', () => {
  const start = new Vector3(), impact = new Vector3(), eye = new Vector3();
  let blocked = 0, all = 0;
  for (const activity of ['strike', 'theater-strike', 'north-field-raid', 'valley-run'] as const) {
    const { map, targets } = mission(activity), { terrain: ground } = maps[map];
    for (const { position: [x, , z], kind } of targets) for (let turn = 0; turn < 8; turn++) {
      if (kind === 'air') continue;
      impact.set(x, ground.heightAt(x, z), z);
      start.set(x + Math.sin(turn * Math.PI / 4) * 52, impact.y + 30, z + Math.cos(turn * Math.PI / 4) * 52);
      vantage(ground, start, impact, impact, eye);
      all++;
      if (ground.segmentBlocked(eye.toArray(), [x, impact.y + 4, z])) blocked++;
      assert.ok(eye.y > ground.heightAt(eye.x, eye.z) + 3, `${activity}: over the ground`);
    }
  }
  assert.ok(all > 300 && blocked < all * 0.01, `${blocked} of ${all} cannot see the target`);
});
