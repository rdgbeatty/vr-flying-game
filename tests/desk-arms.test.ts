import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Quaternion, Vector3 } from '@iwsdk/core';
import { Arms } from '../src/client/lobby/desk/arms.ts';
import { solid } from '../src/client/lobby/desk/bench.ts';
import type { HandInput, Side } from '../src/client/lobby/desk/hands.ts';
import type { Thing } from '../src/client/lobby/desk/things.ts';
import { aircraft } from '../src/client/lobby/dispatch/hangar.ts';
import { archetypes, type Archetype } from '../src/shared/aircraft.ts';

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const dt = 1 / 72, eye = v(0, 1.45, .05);

/** A toy aircraft held in the right hand, pointing the way the map is unless it is turned. */
function pilot(plane: Archetype, at = v(0, 1.25, -.3)) {
  const room = new Group(), heard: string[] = [], arms = new Arms(room, (name) => heard.push(name));
  const node = new Group(), speed = v(0, 0, 0), toy = { plane, node, carry: { speed } } as unknown as Thing;
  node.add(aircraft(plane, .15));
  node.position.copy(at);
  room.add(node);
  room.updateMatrixWorld(true);
  const hand = (): HandInput => ({ tracked: true, at: v(0, 0, 0), turn: new Quaternion(), closed: true, grip: true, trigger: false, release: false, pulse() {} });
  const input: Record<Side, HandInput> = { left: hand(), right: hand() };
  const held: Record<Side, Thing | undefined> = { left: undefined, right: toy };
  const seen = () => {
    const found: Record<string, Vector3[]> = { round: [], bomb: [], rocket: [], burst: [] };
    arms.targets((name, place) => found[name].push(place.clone()));
    return found;
  };
  const frame = (count = 1) => { for (let i = 0; i < count; i++) arms.update(dt, held, input, 0, eye); };
  frame(2);
  return { arms, room, node, toy, speed, input: input.right, held, heard, seen, frame, rest: (seconds: number) => frame(Math.ceil(seconds / dt)) };
}

test('the desk, its cabinet, the map and the floor stop a round, and they turn with the desk', () => {
  const on = (angle: number, r: number, y: number, turn = 0) => solid(v(Math.sin(angle * Math.PI / 180) * r, y, -Math.cos(angle * Math.PI / 180) * r), turn * Math.PI / 180);
  assert.ok(on(0, .5, .9), 'the map');
  assert.ok(!on(0, .5, 1), 'the air over the map');
  assert.ok(on(-60, .6, .79) && !on(-60, .6, .82), 'the desk\'s top');
  assert.ok(on(80, .6, .95) && !on(80, .6, 1.03), 'the cabinet, and not the aircraft on it');
  assert.ok(!on(180, .6, .79), 'the desk is open behind the player');
  assert.ok(!on(0, .2, .79), 'and round them');
  // Turned 80 degrees to the left, the cabinet is where the map was.
  assert.ok(on(0, .6, 1, 80) && !on(80, .6, .95, 80));
  assert.ok(solid(v(0, -.01, 0), 0) && !solid(v(0, -.5, -5), 0) && solid(v(0, -.95, -5), 0), 'the floor ends at the doors, over the apron');
});

test('the trigger fires only once it is not what holds the toy, for as long as it is held', () => {
  const p = pilot('trainer');
  p.input.trigger = true;
  p.input.grip = false;
  p.held.right = undefined;
  p.frame();
  p.held.right = p.toy;
  p.rest(.3);
  p.input.grip = true;
  p.rest(.3);
  assert.equal(p.arms.flying.rounds, 0, 'the trigger took it, and still holds it');
  p.input.trigger = false;
  p.frame();
  p.input.trigger = true;
  p.frame();
  assert.equal(p.arms.flying.rounds, 1, 'the first round goes at once');
  p.rest(.5);
  const { rounds } = p.arms.flying;
  assert.ok(rounds >= 4 && rounds <= 5, `${rounds} rounds in half a second`);
  p.input.trigger = false;
  p.rest(2);
  assert.equal(p.arms.flying.rounds, 0);
  assert.deepEqual(new Set(p.heard), new Set(['gun']), 'out of the open doors, they hit nothing');
  p.held.right = undefined;
  p.input.trigger = p.input.release = true;
  p.rest(.3);
  assert.deepEqual(p.arms.flying, { rounds: 0, bombs: 0, rockets: 0, bursts: 0 }, 'an empty hand does nothing');
});

test('every toy fires from its own guns, and A does what the real one does', () => {
  for (const plane of archetypes) {
    const p = pilot(plane);
    p.input.trigger = true;
    p.frame();
    const { round } = p.seen();
    const side = plane === 'fortress';
    assert.equal(round.length, side ? 2 : 1, plane);
    for (const at of round) {
      const { x, y, z } = at.sub(p.node.position);
      assert.ok(Math.abs(y) < .09 && Math.hypot(x, z) < .15, `${plane} fires from the toy itself`);
      if (side) assert.ok(x < -.01, 'the Portside fires out of its left side');
      else assert.ok(z < -.04 && Math.abs(x) < .003, `${plane} fires from its nose`);
    }
    p.input.trigger = false;
    p.input.release = true;
    p.frame();
    const { bombs, rockets, rounds } = p.arms.flying;
    // The shot before it is still in the air.
    assert.deepEqual([bombs, rockets, rounds - round.length], plane === 'helicopter' ? [0, 2, 0] : side ? [0, 0, 1] : [1, 0, 0], plane);
    for (const at of [...p.seen().bomb, ...p.seen().rocket]) assert.ok(at.distanceTo(p.node.position) < .12, `${plane}'s leaves from the toy`);
    p.rest(.25);
    assert.deepEqual([p.arms.flying.bombs, p.arms.flying.rockets], [bombs, rockets], 'once for each press');
  }
});

test('a round strikes what it is pointed at, and a bomb falls on the map with the speed of the hand', () => {
  const p = pilot('swift');
  p.node.rotation.x = -Math.PI / 2;
  p.room.updateMatrixWorld(true);
  p.input.trigger = true;
  p.frame();
  p.input.trigger = false;
  p.rest(.3);
  assert.equal(p.arms.flying.rounds, 0);
  assert.ok(p.heard.includes('tap'), 'straight down, it hits the desk');

  p.node.rotation.x = 0;
  const land = (speed: number) => {
    p.node.position.set(0, 1.2, -.42);
    p.speed.set(speed, 0, 0);
    const from = p.node.position.x;
    p.input.release = true;
    p.frame();
    p.input.release = false;
    for (let i = 0; i < 100 && !p.arms.flying.bursts; i++) p.frame();
    const [burst] = p.seen().burst;
    assert.ok(burst.y > .85 && burst.y < 1.05, `it bursts on the map, ${burst.y}`);
    p.rest(1);
    assert.deepEqual(p.arms.flying, { rounds: 0, bombs: 0, rockets: 0, bursts: 0 });
    return burst.x - from;
  };
  assert.ok(Math.abs(land(0)) < .002, 'from a still hand it falls straight down');
  assert.ok(land(.4) > .08, 'and from a moving one it is carried on');
  assert.ok(p.heard.includes('blast'));
});

test('rockets run straight and a cannon shell goes out of the side, and both burst where they strike', () => {
  for (const [plane, at] of [['helicopter', v(0, .95, .25)], ['fortress', v(.42, .865, -.5)]] as const) {
    const p = pilot(plane, at);
    p.input.release = true;
    p.frame();
    for (let i = 0; i < 120 && !p.arms.flying.bursts; i++) p.frame();
    const [burst] = p.seen().burst;
    assert.ok(burst.z < -.25 && burst.z > -.7 && Math.abs(burst.x) < .35 && burst.y > .8, `${plane}: on the near side of the map, ${burst.toArray()}`);
    assert.ok(p.heard.includes(plane === 'fortress' ? 'cannon' : 'launch') && p.heard.includes('blast'));
  }
});
