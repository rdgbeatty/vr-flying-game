import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventCursor, TracerPlayback } from '../src/client/tracer-playback.ts';
import type { StrikeEvent, StrikeSnapshot } from '../src/shared/strike.ts';
import { SIM_HZ } from '../src/shared/flight.ts';

const shot: StrikeEvent = { aircraftId: 'blue', station: 'observer', id: 1, kind: 'gun',
  tick: 20, fired: 17.5, position: [0, 30, 0], end: [-480, 30, 0], speed: 750 };

test('Fly next accepts the first gunner event despite a larger event ID last mission', () => {
  const cursor = new EventCursor();
  const old: StrikeSnapshot = { activity: 'escort', run: 1, events: [{ ...shot, id: 250 }],
    complete: true, owner: null, targets: [], drops: [], score: 0 };
  cursor.begin(undefined, old);
  assert.equal(cursor.accept(old.events[0], 20), false);
  const next = { ...old, run: 2, events: [shot] };
  cursor.begin(old, next);
  assert.ok(cursor.accept(shot, 20));
  cursor.begin(next, next);
  assert.equal(cursor.accept(shot, 21), false);
});

test('late shot stays on the aircraft playback clock at the server speed', () => {
  const tracer = new TracerPlayback();
  tracer.launch(shot, 480);
  assert.ok(tracer.sample(24, 20.5));
  assert.equal(tracer.front, 3 * shot.speed! / SIM_HZ);
  assert.equal(tracer.tail, tracer.front - 5);
  assert.ok(tracer.sample(25, 21.5));
  assert.equal(tracer.front, 4 * shot.speed! / SIM_HZ);
  tracer.finish(101);
  assert.equal(tracer.sample(26, 22), false);
});

test('same-batch hits light once, clipped to the hit, even at sub-metre distances', () => {
  const tracer = new TracerPlayback();
  for (const distance of [0.5, 7, 21]) {
    tracer.launch(shot, 480);
    tracer.finish(distance);
    assert.ok(tracer.sample(20, 17));
    assert.equal(tracer.front, distance);
    assert.ok(tracer.tail >= Math.min(0.30, distance / 2) && tracer.tail < tracer.front);
    assert.equal(tracer.sample(20, 17.5), false);
  }
  tracer.launch(shot, 20);
  assert.ok(tracer.sample(24, 21));
  assert.equal(tracer.front, 20);
  assert.equal(tracer.sample(25, 22), false);
});
