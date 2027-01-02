import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Object3D, Quaternion, Vector3 } from '@iwsdk/core';
import { Arms } from '../src/client/lobby/desk/arms.ts';
import type { HandInput, Side } from '../src/client/lobby/desk/hands.ts';
import type { Thing } from '../src/client/lobby/desk/things.ts';
import { aircraft } from '../src/client/lobby/dispatch/hangar.ts';
import { archetypes, type Archetype } from '../src/shared/aircraft.ts';
import { hangarRoom } from './desk-room.ts';

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const dt = 1 / 72, eye = v(0, 1.45, .05);

const { desk, solids, scene } = await hangarRoom(), room = desk.root;
/** Places everything again after something has been moved. */
const settle = () => { scene.updateMatrixWorld(true); solids.moved(); };

let last: Object3D | undefined;
/** A toy aircraft held in the right hand, pointing the way the map is unless it is turned. */
function pilot(plane: Archetype, at = v(0, 1.25, -.3)) {
  last?.removeFromParent();
  const heard: string[] = [], arms = new Arms(room, solids, (name) => heard.push(name));
  const node = new Group(), speed = v(0, 0, 0), toy = { plane, node, carry: { speed } } as unknown as Thing;
  node.add(aircraft(plane, .15));
  node.position.copy(at);
  room.add(last = node);
  settle();
  const hand = (): HandInput => ({ tracked: true, at: v(0, 0, 0), turn: new Quaternion(), closed: true, grip: true, trigger: false, release: false, pulse() {} });
  const input: Record<Side, HandInput> = { left: hand(), right: hand() };
  const held: Record<Side, Thing | undefined> = { left: undefined, right: toy };
  const seen = () => {
    const found: Record<string, Vector3[]> = { round: [], bomb: [], rocket: [], burst: [] };
    arms.targets((name, place) => found[name].push(place.clone()));
    return found;
  };
  const frame = (count = 1) => { for (let i = 0; i < count; i++) arms.update(dt, held, input, eye); };
  frame(2);
  return { arms, node, toy, speed, input: input.right, held, heard, seen, frame, rest: (seconds: number) => frame(Math.ceil(seconds / dt)) };
}

/** What a path from `from` meets, `far` metres on towards `to` at the most. */
const meets = (from: Vector3, to: Vector3, far = 20) => solids.hit(from, to.clone().sub(from).setLength(far).add(from))?.at.clone();

test('what can be seen stops a round, and what can be seen through does not', () => {
  const on = (angle: number, r: number, y: number) => v(Math.sin(angle * Math.PI / 180) * r, y, -Math.cos(angle * Math.PI / 180) * r);
  /** How high the first thing below a place round the desk is. */
  const below = (angle: number, r: number) => meets(on(angle, r, 1.6), on(angle, r, 0))!.y;
  const near = (got: number, want: number, off: number, what: string) => assert.ok(Math.abs(got - want) < off, `${what} at ${got}`);
  near(below(-60, .6), .8, .01, 'the desk');
  near(below(0, .5), .93, .05, 'the map');
  near(below(79, .6), 1.014, .01, 'the cabinet');
  near(below(180, .6), 0, .02, 'the floor, open behind the player');
  near(below(-89, .61), 1.05, .2, 'the radio');
  near(below(133.5, .6), 1.1, .15, 'the till');
  near(below(48.25, .681), 1.06, .04, 'a toy on its stand');
  assert.equal(meets(on(-60, .6, .5), on(-60, .6, 1.5), .1), undefined, 'the air under the desk');
  // The hangar, from the player's seat.
  const from = v(0, 1.4, 0);
  near(meets(from, v(1.65, 1.4, -2.32))!.z, -2.26, .03, 'a door post');
  near(meets(v(0, .7, -1), v(0, .2, -2.3))!.z, -2.2, .1, 'the sill');
  near(meets(from, v(0, 2.46, -2.32))!.z, -2.22, .03, 'the bar over the doors');
  near(meets(from, v(2.99, 1.4, -.09))!.x, 2.82, .03, 'a pillar');
  near(meets(from, v(2.99, .3, 1))!.x, 2.87, .03, 'the low wall');
  near(meets(from, v(0, 1.4, 4.8))!.z, 4.7, .01, 'the back wall');
  for (const open of [v(0, 1.2, -2.32), v(1.2, 2, -2.32), v(2.99, 1.4, 1), v(-2.99, 1.6, 3.2)]) {
    const met = meets(from, open);
    assert.ok(!met || met.distanceTo(from) > open.distanceTo(from) + 1, `open at ${open.toArray()}, and not ${met?.toArray()}`);
  }
  const plane = meets(from, v(0, .6, -11), 30)!;
  assert.ok(plane.z < -4 && plane.y > -.9, `the aircraft on the apron, at ${plane.toArray()}`);
});

test('things stop a round where they are now, and a toy is not in the way of its own', () => {
  const at = (angle: number) => { const a = angle * Math.PI / 180; return v(Math.sin(a) * .5, 1.6, -Math.cos(a) * .5); };
  const high = () => meets(at(-60), at(-60).setY(0))!.y;
  assert.ok(high() < .81);
  // The cabinet, turned to where the bare desk was.
  desk.ring.rotation.y = 140 * Math.PI / 180;
  settle();
  assert.ok(high() > 1, `${high()}`);
  desk.ring.rotation.y = 0;
  const p = pilot('bomber', v(0, 1.5, 0)), above = v(0, 2, 0), under = v(0, 1.2, 0);
  assert.ok(solids.hit(above, under)!.at.y > 1.45);
  assert.equal(solids.hit(above, under, p.node), undefined);
  p.node.visible = false;
  settle();
  assert.equal(solids.hit(above, under), undefined, 'nor is anything hidden');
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
  settle();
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
