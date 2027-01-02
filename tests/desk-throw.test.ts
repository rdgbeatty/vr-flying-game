import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Quaternion, Vector3 } from '@iwsdk/core';
import { deck, berth } from '../src/client/lobby/desk/bench.ts';
import { Hands } from '../src/client/lobby/desk/hands.ts';
import { Thing, toyGrip, type Bench } from '../src/client/lobby/desk/things.ts';
import { Flight } from '../src/client/lobby/desk/throw.ts';
import { hangarRoom } from './desk-room.ts';

const { solids } = await hangarRoom();
const probe = (from: Vector3, to: Vector3) => solids.hit(from, to);

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const dt = 1 / 72, eye = v(0, 1.45, .05), hand = v(.15, 1.3, -.35);
const stand = (i: number) => { const a = berth(i) * Math.PI / 180; return v(Math.sin(a) * deck.stand, deck.high + .012, -Math.cos(a) * deck.stand); };

function toss(speed: Vector3, home = stand(2), spin = 0) {
  const flight = new Flight(), path: Vector3[] = [], turns: Quaternion[] = [];
  flight.launch({ at: hand.clone(), turn: new Quaternion() }, speed, spin);
  let end: string = 'flying';
  for (let i = 0; end === 'flying'; i++) {
    assert.ok(i < 9 / dt, 'it is always brought home');
    end = flight.step(dt, home, eye, probe);
    path.push(flight.at.clone());
    turns.push(flight.turn.clone());
  }
  return { end, path, turns, seconds: path.length * dt, far: Math.max(...path.map((at) => at.distanceTo(hand))) };
}

test('thrown out of the doors it goes past them, points the way it flies, and comes back over its stand', () => {
  const { end, path, turns, seconds, far } = toss(v(0, .8, -4));
  assert.equal(end, 'home');
  assert.ok(far > 2.5, `${far} m`);
  assert.ok(seconds > 1.5 && seconds < 4.5, `${seconds} s`);
  assert.ok(path.at(-1)!.distanceTo(stand(2)) < .28 && path.at(-1)!.y > stand(2).y);
  for (let i = 40; i < path.length - 10; i++) {
    const way = path[i].clone().sub(path[i - 1]), nose = v(0, 0, -1).applyQuaternion(turns[i]);
    assert.ok(way.normalize().angleTo(nose) < 1, `frame ${i} flies sideways by ${way.angleTo(nose)}`);
  }
  // No jumps: a step is never longer than the fastest it goes.
  for (let i = 1; i < path.length; i++) assert.ok(path[i].distanceTo(path[i - 1]) < 6.5 * dt);
});

test('a harder throw goes farther, and a twist of the wrist rolls it right round', () => {
  assert.ok(toss(v(0, .8, -5.5)).far > toss(v(0, .5, -2)).far + 1);
  const rolls = (spin: number) => {
    const { turns } = toss(v(0, .8, -4), stand(2), spin);
    return turns.slice(0, Math.round(1 / dt)).filter((turn) => v(0, 1, 0).applyQuaternion(turn).y < -.5).length;
  };
  assert.equal(rolls(0), 0);
  assert.ok(rolls(9) > 8, 'upside down on the way round');
});

test('any throw comes home or hits something, soon, and misses the player\'s face', () => {
  const ends = { home: 0, crashed: 0 } as Record<string, number>;
  let longest = 0, nearest = 9, through = 0;
  for (let i = 0; i < 400; i++) {
    const a = i * 2.399963, y = 1 - 2 * (i + .5) / 400, r = Math.sqrt(1 - y * y), speed = 1.4 + (i * 7 % 23) / 5;
    const { end, seconds, path } = toss(v(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(speed), stand(i % 6));
    ends[end]++;
    longest = Math.max(longest, seconds);
    // It turns for home after 0.75 s, unless it is about to hit a wall.
    const back = end === 'home' ? path.slice(Math.round(.75 / dt) + 1) : [];
    for (const at of back) nearest = Math.min(nearest, at.distanceTo(eye));
    if (back.some((at, i) => i && probe(back[i - 1], at))) through++;
    assert.ok(end === 'home' || seconds < 1.2, `it only crashes on the way out, ${seconds} s`);
  }
  console.log(`# ${ends.home} home, ${ends.crashed} crashed, the longest ${longest.toFixed(1)} s, ${(nearest * 100).toFixed(0)} cm from the eyes, ${through} went through something on the way back`);
  assert.ok(ends.home > 200, 'half of these are thrown at the floor');
  assert.equal(through, 0);
  assert.ok(longest < 6, `${longest} s`);
  // Some of these are thrown back at the player. The nearest that a throw forwards comes is 65 cm.
  assert.ok(nearest > .35, `${nearest} m`);
});

test('thrown down at the desk it crashes', () => assert.equal(toss(v(0, -3, -.5)).end, 'crashed'));

test('thrown out of an open side it goes out and comes back in, and at a pillar it crashes', () => {
  for (const side of [-1, 1]) {
    const out = toss(v(5 * side, 1, 2.3));
    assert.equal(out.end, 'home');
    assert.ok(Math.max(...out.path.map(({ x }) => side * x)) > 3.1, 'past the wall');
    const post = v(2.99 * side, 1.6, -.09).sub(hand), hit = toss(post.setLength(5).setY(.9));
    assert.equal(hit.end, 'crashed');
    assert.ok(Math.abs(hit.path.at(-1)!.x) > 2.6, `${hit.path.at(-1)!.toArray()}`);
  }
});

/** A toy on a stand, a hand beside it, and a record of what happened to it. */
function desk() {
  const room = new Group(), ring = new Group(), home = new Group(), hands = new Hands(), log: string[] = [];
  room.add(ring);
  ring.add(home);
  home.position.copy(stand(2));
  hands.eye.copy(eye);
  const bench = { room, ring, hands, solids: { hit: probe }, sound() {}, crash: () => log.push('crash') } as unknown as Bench;
  const toy = new Thing(bench, 'swift', .075, toyGrip, home, {
    dropped: () => { log.push('dropped'); return undefined; }, thrown: () => log.push('thrown'), over: (at) => at.x > .3,
  });
  const side = () => ({ tracked: true, at: v(0, 1, 0), turn: new Quaternion(), closed: false, grip: false, trigger: false, release: false, pulse() {} });
  const input = { left: side(), right: side() }, hold = input.right;
  const frame = () => { hands.update(input, dt); toy.update(dt); room.updateMatrixWorld(true); };
  const where = () => toy.node.getWorldPosition(v(0, 0, 0));
  const grab = (at: Vector3) => { hold.at.copy(at).sub(toyGrip.at); frame(); hold.closed = true; frame(); };
  const swing = (speed: Vector3) => { for (let i = 0; i < 18; i++) { hold.at.addScaledVector(speed, dt); frame(); } hold.closed = false; frame(); };
  room.updateMatrixWorld(true);
  frame();
  return { toy, log, hold, frame, where, grab, swing };
}

test('a toy can be caught as it flies, and it comes back to its stand when it is not', () => {
  const d = desk();
  d.grab(stand(2));
  d.swing(v(-.3, .8, -3));
  assert.deepEqual(d.log, ['thrown']);
  for (let i = 0; i < 90; i++) d.frame();
  assert.ok(d.where().distanceTo(stand(2)) > 1);
  // A little beside it, where it could not be picked up from a stand.
  d.grab(d.where().add(v(.11, 0, 0)));
  assert.ok(d.toy.carry.carried, 'caught');
  d.swing(v(0, .5, -3));
  for (let i = 0; i < 6 / dt && !d.toy.resting; i++) d.frame();
  assert.ok(d.toy.resting && d.where().distanceTo(stand(2)) < .001);
  assert.deepEqual(d.log, ['thrown', 'thrown']);
});

test('a slow hand puts it down, a brisk one still does over a mission, and one thrown at the desk bursts', () => {
  const d = desk();
  d.grab(stand(2));
  d.hold.at.set(-.3, 1.3, -.2);
  for (let i = 0; i < 40; i++) d.frame();
  d.swing(v(.5, 0, 0));
  assert.deepEqual(d.log.splice(0), ['dropped']);
  for (const [x, speed, as] of [[0, 1.8, 'thrown'], [.6, 1.8, 'dropped'], [.6, 2.8, 'thrown']] as const) {
    for (let i = 0; i < 6 / dt && !d.toy.resting; i++) d.frame();
    d.log.length = 0;
    d.grab(stand(2));
    d.hold.at.set(x, 1.3, -.2);
    for (let i = 0; i < 40; i++) d.frame();
    d.swing(v(0, 0, -speed));
    assert.equal(d.log[0], as, `${speed} m/s at ${x}`);
  }
  for (let i = 0; i < 6 / dt && !d.toy.resting; i++) d.frame();
  d.log.length = 0;
  d.grab(stand(2));
  d.hold.at.set(0, 1.5, -.5);
  for (let i = 0; i < 40; i++) d.frame();
  d.swing(v(0, -2.4, 0));
  for (let i = 0; i < 40; i++) d.frame();
  assert.deepEqual(d.log, ['thrown', 'crash']);
  assert.ok(d.toy.resting && d.where().distanceTo(stand(2)) < .001);
});
