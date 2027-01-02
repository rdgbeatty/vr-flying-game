import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Euler, Group, Quaternion, Vector3 } from '@iwsdk/core';
import { Card, Carry, Crank, give, Hands, Key, Knob, Perched, Rail, Slide, Wheel, wrap, type HandInput, type Side } from '../src/client/lobby/desk/hands.ts';
import { gloveTip } from '../src/scene-assets/gloves.ts';

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const dt = 1 / 72, away = v(0, 1.6, .4);

/** Two scripted hands. Each move is shown to the desk for one frame, and `rest` lets time pass. */
function player() {
  const hands = new Hands(), pulses: number[] = [];
  const make = (): HandInput => ({ tracked: true, at: away.clone(), turn: new Quaternion(), closed: false, grip: false, trigger: false, release: false, pulse: (strength) => { pulses.push(strength); } });
  const input: Record<Side, HandInput> = { left: make(), right: make() };
  const frame = (count = 1) => { for (let i = 0; i < count; i++) hands.update(input, dt); };
  frame(2);
  return {
    hands, input, pulses, frame,
    rest: (seconds: number) => frame(Math.ceil(seconds / dt)),
    move(side: Side, to: Vector3, steps = 1) {
      const from = input[side].at.clone();
      for (let i = 1; i <= steps; i++) { input[side].at.lerpVectors(from, to, i / steps); frame(); }
    },
    close(side: Side, closed = true) { input[side].closed = closed; frame(); },
    /** Puts the finger rather than the grip at a point. */
    finger(side: Side, to: Vector3, steps = 1) { this.move(side, to.clone().sub(v(...gloveTip).applyQuaternion(input[side].turn)), steps); },
  };
}

test('a lever is taken only within reach, follows the hand, and finishes past halfway', () => {
  const p = player(), heard: boolean[] = [], from = v(-.37, .9, -.28), to = v(-.37, .9, -.436);
  const lever = p.hands.add(new Slide('throttle', .09, from, to, (out) => heard.push(out)));
  p.move('left', v(-.37, .9, -.28 + .1));
  p.close('left');
  p.move('left', to, 10);
  p.rest(.5);
  assert.equal(lever.travel, 0, 'closing 10 cm away and moving inside must not take it');
  p.close('left', false);

  p.move('left', v(-.37, .9, -.28 + .08));
  p.close('left');
  assert.ok(lever.held);
  p.move('left', v(-.37, .9, -.28 + .08 - .06), 10);
  p.rest(.5);
  assert.ok(Math.abs(lever.travel - .06 / .156) < .01, `it follows the hand, ${lever.travel}`);
  p.close('left', false);
  p.rest(.5);
  assert.equal(lever.travel, 0, 'let go short of halfway it goes back');
  assert.deepEqual(heard, []);

  p.move('left', from);
  p.close('left');
  p.move('left', from.clone().lerp(to, .6), 10);
  p.rest(.3);
  assert.deepEqual(heard, [], 'nothing is sent while it is held short of the end');
  p.close('left', false);
  p.rest(.5);
  assert.equal(lever.travel, 1);
  assert.deepEqual(heard, [true]);
  assert.ok(lever.at.distanceTo(to) < 1e-6, 'the handle is where it is drawn');

  lever.send(false);
  p.rest(.6);
  assert.equal(lever.travel, 0, 'the server can put it back');
  assert.deepEqual(heard, [true], 'and nothing is sent for that');
});

test('losing the controller lets go of a lever without sending anything', () => {
  const p = player(), heard: boolean[] = [], from = v(-.37, .9, -.28), to = v(-.37, .9, -.436);
  const lever = p.hands.add(new Slide('throttle', .09, from, to, (out) => heard.push(out)));
  p.move('left', from);
  p.close('left');
  p.move('left', from.clone().lerp(to, .7), 10);
  p.rest(.3);
  p.input.left.tracked = false;
  p.rest(.6);
  assert.equal(lever.travel, 0);
  assert.deepEqual(heard, []);
  p.input.left.tracked = true;
  p.rest(.1);
  assert.equal(lever.held, false, 'a hand that comes back closed must open first');
});

test('the wrist turns the knob, a sideways push does too, and either way round', () => {
  const p = player(), at = v(.15, .95, -.4), out = v(0, .3, 1).normalize();
  let turned = 0;
  p.hands.add(new Knob('dial', .07, at, out, v(1, 0, 0), (by) => { turned += by; }));
  p.move('right', at.clone().add(v(0, 0, .08)));
  p.close('right');
  p.input.right.turn.setFromAxisAngle(out, -1);
  p.frame(5);
  assert.equal(turned, 0, 'a miss turns nothing');
  p.close('right', false);
  p.input.right.turn.identity();
  p.move('right', at);
  p.close('right');
  for (let i = 1; i <= 20; i++) { p.input.right.turn.setFromAxisAngle(out, -i * .06); p.frame(); }
  assert.ok(Math.abs(turned - 1.2) < 1e-6, `clockwise is positive, ${turned}`);
  p.input.right.turn.premultiply(new Quaternion().setFromAxisAngle(v(1, 0, 0), .4));
  p.frame();
  assert.ok(Math.abs(turned - 1.2) < .1, 'tilting the hand hardly turns it');
  const before = turned;
  p.move('right', at.clone().add(v(-.06, 0, 0)), 6);
  assert.ok(Math.abs(turned - before + 1) < 1e-6, 'six centimetres to the left is a radian back');
  p.close('right', false);
  const stopped = turned;
  p.input.right.turn.identity();
  p.frame(5);
  assert.equal(turned, stopped, 'nothing turns after it is let go');
});

test('the crank buys once for each whole turn, only one way, and falls back when it is let go early', () => {
  const p = player(), middle = v(.4, .92, -.3), radius = .11;
  let sold = 0;
  const crank = p.hands.add(new Crank('crank', .08, middle, middle.clone().add(v(0, radius, 0)), v(-1, 0, 0), () => sold++));
  /** Over the top towards the player and down, as a till's crank goes. */
  const round = (turns: number) => middle.clone().add(v(0, radius * Math.cos(turns * 2 * Math.PI), radius * Math.sin(turns * 2 * Math.PI)));
  const go = (from: number, to: number) => { for (let i = 1; i <= 40; i++) p.move('right', round(from + (to - from) * i / 40)); };
  p.move('right', round(0));
  assert.ok(crank.at.distanceTo(round(0)) < 1e-6);
  p.close('right');
  go(0, -1.5);
  assert.equal(crank.round, 0, 'backwards does nothing');
  go(-1.5, -1);
  const from = crank.round;
  go(-1, -.75);
  assert.ok(crank.round > from);
  p.close('right', false);
  p.rest(1);
  assert.equal(crank.round, 0, 'it falls back');
  assert.equal(sold, 0);
  p.move('right', round(0));
  p.close('right');
  go(0, .5);
  assert.ok(crank.at.distanceTo(round(.5)) < .002, 'the knob stays in the hand');
  go(.5, 1);
  assert.equal(sold, 1);
  go(1, 3);
  assert.equal(sold, 1, 'keeping on turning does not buy again');
  p.close('right', false);
  p.move('right', round(0));
  p.close('right');
  go(0, 1);
  assert.equal(sold, 2);
});

test('a key that is switched off and on again under a finger waits for the finger to leave', () => {
  // JOIN goes off while the server answers, and comes back as LEAVE.
  const p = player(), desk = new Group(), node = new Group();
  node.position.set(-.1, .9, -.5);
  desk.add(node);
  let pushed = 0;
  const key = p.hands.add(new Key('join', .1, .05, () => { pushed++; key.on = false; }).settle(node, desk));
  const at = (out: number) => node.localToWorld(v(0, out, 0));
  p.finger('left', at(.05));
  p.finger('left', at(-.004), 5);
  assert.equal(pushed, 1);
  p.rest(.3);
  key.on = true;
  p.rest(.3);
  assert.equal(pushed, 1, 'the finger that joined must not leave');
  p.finger('left', at(.05), 5);
  p.finger('left', at(-.004), 5);
  assert.equal(pushed, 2, 'a second push works');
});

test('a key is pushed once by a finger, by a closed hand near it, and not from behind or beside it', () => {
  const p = player(), desk = new Group(), node = new Group();
  // A panel that leans back, 90 cm up, and faces the player.
  node.position.set(-.1, .9, -.5);
  node.rotation.x = Math.PI / 2 - .2;
  desk.add(node);
  let pushed = 0;
  const key = p.hands.add(new Key('host', .1, .05, () => pushed++).settle(node, desk));
  const at = (x: number, out: number, z = 0) => node.localToWorld(v(x, out, z));
  p.finger('left', at(0, .06));
  p.finger('left', at(0, .02), 5);
  assert.equal(pushed, 0, 'hovering is not a push');
  p.finger('left', at(0, .004), 4);
  assert.ok(key.depth > .5 && key.depth < .95, 'it goes in with the finger');
  assert.equal(pushed, 0);
  p.finger('left', at(0, -.004), 4);
  p.frame(20);
  assert.equal(pushed, 1, 'and is pushed once at the bottom');
  p.close('left');
  p.close('left', false);
  assert.equal(pushed, 1, 'closing the hand on a key that is already in does not push it again');
  p.finger('left', at(0, .05), 5);
  p.rest(.3);
  assert.equal(key.depth, 0);

  p.finger('left', at(.08, .02));
  p.finger('left', at(.08, -.01), 5);
  assert.equal(pushed, 1, 'a finger 3 cm beside it misses');
  p.finger('left', at(0, .04));
  p.close('left');
  assert.equal(pushed, 2, 'closing the hand 4 cm away pushes it');
  p.rest(.5);
  assert.equal(pushed, 2);
  p.close('left', false);
  p.finger('left', at(0, .09));
  p.rest(.3);
  p.close('left');
  assert.equal(pushed, 2, 'closing 9 cm away does not');
  p.close('left', false);
  key.on = false;
  p.finger('left', at(0, .02));
  p.finger('left', at(0, -.005), 5);
  assert.equal(pushed, 2, 'a key that is off cannot be pushed');
});

test('a code wheel steps with the hand, and once for a tap', () => {
  const p = player(), at = v(-.09, .9, -.45), steps: number[] = [];
  p.hands.add(new Wheel('digit-0', .035, at, v(0, 1, 0), (by) => steps.push(by)));
  p.finger('right', at);
  p.close('right');
  p.close('right', false);
  assert.deepEqual(steps, [1]);
  p.close('right');
  p.finger('right', at.clone().add(v(0, -.045, 0)), 10);
  p.close('right', false);
  assert.deepEqual(steps, [1, -1, -1, -1], 'three steps down and no tap at the end');
});

/** A desk all the way round. */
const round = { inner: .25, outer: .75, from: -180, to: 180 };

test('the desk turns with the hand, runs on, settles at a stop, and carries its parts round with it', () => {
  const p = player();
  const stops = [0, 1.3, -1.3];
  const rail = p.hands.add(new Rail(round, .82, stops));
  const heard: boolean[] = [];
  const lever = p.hands.add(new Slide('drawer', .06, v(0, .82, -.45), v(0, .82, -.3), (out) => heard.push(out)));
  const step = (count = 1) => { for (let i = 0; i < count; i++) { p.frame(); p.hands.turn = rail.turn; } };
  const edge = (angle: number, r = .25) => v(-Math.sin(angle) * r, .82, -Math.cos(angle) * r);
  p.move('right', edge(-.8, .33));
  p.close('right');
  p.move('right', edge(-.2, .33), 10);
  assert.equal(rail.turn, 0, 'eight centimetres from the rail misses');
  p.close('right', false);

  p.move('right', edge(-.8));
  p.close('right');
  for (let i = 1; i <= 40; i++) { p.input.right.at.copy(edge(-.8 + i * .02)); step(); }
  assert.ok(Math.abs(rail.turn - .8) < 1e-6, `the desk goes round with the hand, ${rail.turn}`);
  p.input.right.closed = false;
  step();
  const let_ = rail.turn;
  step(20);
  assert.ok(rail.turn > let_ + .05, 'it runs on');
  step(400);
  assert.ok(Math.abs(rail.turn - 1.3) < .01, `and settles with the drawers in front, ${rail.turn}`);

  // A part in front of the player before the turn is now to the left, where the desk carried it.
  p.move('right', away);
  step();
  p.move('right', v(0, .82, -.45));
  p.close('right');
  assert.equal(lever.held, false, 'nothing is where the drawer used to be');
  p.close('right', false);
  p.move('right', edge(rail.turn, .45));
  p.close('right');
  assert.ok(lever.held);
  p.move('right', edge(rail.turn, .34), 12);
  p.close('right', false);
  p.rest(.5);
  assert.deepEqual(heard, [true], 'a pull towards the player opens it, whichever way the desk stands');
});

test('two hands on the rail do not fight, and the last to take it leads', () => {
  const p = player(), rail = p.hands.add(new Rail(round, .82, []));
  const other = p.hands.add(new Rail(round, 2, []));
  assert.equal(other.turn, 0);
  p.move('left', v(-.25, .82, 0));
  p.close('left');
  p.move('right', v(.25, .82, 0));
  p.close('right');
  p.move('left', v(-.2, .82, -.15), 5);
  const before = rail.turn;
  p.move('right', v(.2, .82, -.15), 5);
  assert.ok(Number.isFinite(rail.turn) && Math.abs(before) < 1.2);
  p.close('left', false);
  p.close('right', false);
  p.rest(4);
  assert.ok(Number.isFinite(rail.turn));
});

test('there is no rail to take where the desk is open', () => {
  const p = player(), rail = p.hands.add(new Rail({ inner: .42, outer: .8, from: -114, to: 149 }, .82, []));
  const at = (right: number) => v(Math.sin(right * Math.PI / 180) * .42, .82, -Math.cos(right * Math.PI / 180) * .42);
  const takes = (right: number) => {
    p.move('right', at(right));
    p.close('right');
    const taken = p.hands.right.part === rail;
    p.close('right', false);
    return taken;
  };
  for (const [right, taken] of [[0, true], [-110, true], [145, true], [-130, false], [180, false], [165, false]] as const) assert.equal(takes(right), taken, `${right} degrees`);
  // Turned a quarter to the left, the opening comes round with it.
  rail.turn = Math.PI / 2;
  for (const [right, taken] of [[180, true], [90, false], [55, true]] as const) assert.equal(takes(right), taken, `${right} degrees after a turn`);
});

test('a card faces the player however the hand is held, and a comfortable turn of either wrist shows its back', () => {
  const home = v(.05, .95, -.45), eye = v(0, 1.336, .04), chest = v(.1, 1.05, -.25);
  for (const side of ['left', 'right'] as const) for (const way of [1, -1]) {
    const p = player(), { input } = p;
    p.hands.eye.copy(eye);
    const card = p.hands.add(new Card('bombs', .05, { at: v(0, 0, 0), turn: new Quaternion() }, .054, p.hands.eye, (body) => { body.at.copy(home); body.turn.identity(); },
      { taken: () => undefined, moved: () => undefined, dropped: () => undefined }));
    card.at.copy(home);
    /** The hand's roll, clockwise to the player, with its pitch and heading. */
    const hold = (roll: number, pitch = 0, yaw = 0) => input[side].turn.setFromEuler(new Euler(pitch, yaw, -roll, 'YXZ'));
    const roll = (from: number, to: number, seconds: number) => {
      const steps = Math.ceil(seconds / dt);
      for (let i = 1; i <= steps; i++) { hold(from + (to - from) * i / steps); p.frame(); }
    };
    const face = new Vector3(), up = new Vector3();
    /** Which side the player sees, if it is turned to them and the right way up. */
    const shows = (level = .99) => {
      face.set(0, 1, 0).applyQuaternion(card.body.turn);
      up.set(0, 0, -1).applyQuaternion(card.body.turn);
      const facing = face.dot(eye.clone().sub(card.body.at).normalize());
      assert.ok(Math.abs(facing) > level, `turned away from the player, ${facing}`);
      assert.ok(up.y > .5, `on its side, ${up.y}`);
      return facing > 0 ? 'front' : 'back';
    };
    // Taken from a drawer with the palm down, and turned level as the hand comes up.
    const over = side === 'left' ? 1.2 : -1.2;
    hold(over, -.6);
    p.move(side, home);
    p.close(side);
    assert.ok(card.carried);
    for (let i = 1; i <= 25; i++) { input[side].at.lerpVectors(home, chest, i / 25); hold(over * (1 - i / 25), -.6 * (1 - i / 25)); p.frame(); }
    p.rest(.4);
    assert.equal(shows(), 'front', 'lifting it does not turn it over');
    roll(0, .4 * way, .2);
    p.rest(.3);
    assert.equal(card.turned, false, 'about 20 degrees is only a wobble');
    roll(.4 * way, 0, .2);
    roll(0, .85 * way, .25);
    p.rest(.35);
    assert.equal(shows(), 'back', 'under 50 degrees of wrist is enough');
    for (const [pitch, yaw] of [[.7, 0], [-.5, .4], [0, -.6], [0, 0]]) { hold(.85 * way, pitch, yaw); p.rest(.5); assert.equal(shows(), 'back', `hand at ${pitch}, ${yaw}`); }
    p.rest(8);
    assert.equal(shows(), 'back', 'for as long as it takes to read');
    roll(.85 * way, .1 * way, .25);
    p.rest(.35);
    assert.equal(shows(.95), 'front', 'and the front again with the wrist back');
    p.rest(3);
    assert.equal(shows(), 'front', 'level once the hand has settled');
    assert.ok(card.body.at.distanceTo(chest) < .16, 'it stays in the fingers');
  }
});

test('something off its card is held like a toy', () => {
  const p = player(), home = v(.05, .95, -.45), grip = { at: v(0, .05, -.08), turn: new Quaternion() };
  const loose = p.hands.add(new Card('drum', .05, grip, .054, p.hands.eye, (body) => { body.at.copy(home); body.turn.identity(); },
    { taken: () => undefined, moved: () => undefined, dropped: () => undefined }));
  loose.at.copy(home);
  loose.loose = true;
  p.move('right', home);
  p.close('right');
  p.input.right.turn.setFromAxisAngle(v(0, 0, 1), 2);
  p.rest(.6);
  assert.ok(loose.body.turn.angleTo(p.input.right.turn) < .01, 'it turns with the hand, all the way round');
});

test('a toy leaves the shelf with the hand, sits in it the same way each time, and says where it was dropped', () => {
  const p = player(), home = v(.3, .85, -.36);
  const log: string[] = [];
  let dropped = v(0, 0, 0);
  const toy = p.hands.add(new Carry('bulwark', .08, { at: v(0, .05, -.06), turn: new Quaternion() }, (body) => { body.at.copy(home); body.turn.identity(); },
    { taken: () => log.push('taken'), moved: () => undefined, dropped: (at, lost) => { log.push(lost ? 'lost' : 'dropped'); dropped = at.clone(); } }));
  toy.at.copy(home);
  p.move('right', home.clone().add(v(0, .1, 0)));
  p.close('right');
  assert.equal(toy.carried, false, 'ten centimetres above it misses');
  p.close('right', false);
  p.move('right', home.clone().add(v(0, .07, 0)));
  p.close('right');
  assert.ok(toy.carried);
  assert.ok(toy.body.at.distanceTo(home) < .03, 'it starts from the shelf, 14 cm from where the hand will hold it');
  p.move('right', v(0, 1, -.4), 20);
  p.rest(.5);
  assert.ok(toy.body.at.distanceTo(v(0, 1.05, -.46)) < .001, 'and then it sits on the hand');
  p.close('right', false);
  assert.deepEqual(log, ['taken', 'dropped']);
  assert.ok(dropped.distanceTo(v(0, 1.05, -.46)) < .001);
  p.move('right', home);
  p.close('right');
  p.input.right.tracked = false;
  p.frame();
  assert.deepEqual(log.slice(2), ['taken', 'lost'], 'a lost controller is not a drop');
});

test('something on a stand is touched by a hand that lets go there, and carried by one that pulls', () => {
  const p = player(), home = v(.3, .85, -.36), log: string[] = [];
  let perched = true;
  const toy = p.hands.add(new Perched('bulwark', .08, { at: v(0, .05, -.06), turn: new Quaternion() }, (body) => { body.at.copy(home); body.turn.identity(); },
    { taken: () => log.push('taken'), moved: () => undefined, dropped: (_, lost) => log.push(lost ? 'lost' : 'dropped') }, () => perched, () => log.push('touched')));
  toy.at.copy(home);
  const play = (act: () => void) => {
    log.length = 0;
    p.move('right', home);
    p.close('right');
    act();
    p.close('right', false);
    p.input.right.turn.identity();
    return log.join();
  };
  assert.equal(play(() => p.rest(2)), 'touched', 'however long it is held');
  assert.equal(play(() => p.move('right', home.clone().add(v(give - .01, 0, 0)), 5)), 'touched', 'and though the hand moves a little');
  assert.equal(play(() => {
    p.move('right', home.clone().add(v(0, give + .01, 0)), 5);
    assert.ok(toy.carried);
    p.move('right', home, 5);
  }), 'taken,dropped', 'once off its stand it is carried, though it comes back to where it was');
  assert.equal(play(() => { p.input.right.turn.setFromAxisAngle(v(1, 0, 0), 1); p.frame(); }), 'taken,dropped', 'a turn of the wrist pulls it off');
  assert.equal(play(() => { p.hands.turn = .3; p.frame(); p.hands.turn = 0; }), 'taken,dropped', 'and so does turning the desk away');
  assert.equal(play(() => { p.input.right.tracked = false; p.frame(); p.input.right.tracked = true; }), '', 'a lost controller touches nothing');
  perched = false;
  assert.equal(play(() => assert.ok(toy.carried)), 'taken,dropped', 'away from its stand it comes at once');
  perched = true;
  assert.equal(play(() => { p.move('right', home.clone().add(v(0, .2, 0)), 5); p.hands.free(toy); }), 'taken,lost', 'it can be taken out of the hand');
});

test('a hand that slows as it opens still throws, and one that has stopped does not', () => {
  const p = player();
  const toy = p.hands.add(new Carry('swift', .2, { at: v(0, 0, -.085), turn: new Quaternion() }, (body) => { body.at.set(0, 1, -.3); body.turn.identity(); },
    { taken() {}, moved() {}, dropped() {} }));
  toy.at.set(0, 1, -.3);
  p.move('right', v(0, 1, -.15));
  p.close('right');
  p.rest(.1);
  assert.ok(toy.flung.length() < .01, 'coming to the hand is not being thrown');
  const { at } = p.input.right;
  for (let i = 0; i < 20; i++) { at.z -= 3 * dt; p.frame(); }
  for (const speed of [2, 1, .5]) { at.z -= speed * dt; p.frame(); }
  assert.ok(Math.abs(toy.flung.z + 3) < .1 && Math.abs(toy.flung.x) < .01, `${toy.flung.toArray()}`);
  assert.ok(toy.speed.length() < 2.5);
  p.rest(.3);
  assert.ok(toy.flung.length() < .05);
  for (let i = 1; i <= 20; i++) { p.input.right.turn.setFromAxisAngle(v(0, 0, -1), 8 * i * dt); p.frame(); }
  assert.ok(Math.abs(toy.spin - 8) < .2, `a turn to the right, ${toy.spin}`);
});

test('the nearer thing wins, glows alone, and a held one is out of the other hand', () => {
  const p = player(), seen: Record<string, string> = {};
  const make = (name: string, x: number) => {
    const part = p.hands.add(new Slide(name, .08, v(x, .9, -.4), v(x, .9, -.5), () => undefined));
    part.glow = (state) => { seen[name] = state; };
    return part;
  };
  const a = make('a', 0), b = make('b', .1);
  p.move('left', v(.04, .9, -.4));
  assert.deepEqual(seen, { a: 'near', b: 'idle' });
  p.move('left', v(.06, .9, -.4));
  assert.deepEqual(seen, { a: 'idle', b: 'near' });
  p.close('left');
  assert.equal(seen.b, 'held');
  p.move('right', v(.1, .9, -.4));
  p.close('right');
  assert.equal(a.held, false, 'ten centimetres from the free one');
  assert.ok(b.held);
  p.hands.reset();
  assert.deepEqual(seen, { a: 'idle', b: 'idle' });
  p.frame();
  assert.equal(b.held, false, 'after a reset the hands must open before they take anything');
});

test('angles wrap to half a turn each way', () => {
  for (const [from, to] of [[3.5, 3.5 - 2 * Math.PI], [-3.5, 2 * Math.PI - 3.5], [1, 1], [7, 7 - 2 * Math.PI]]) assert.ok(Math.abs(wrap(from) - to) < 1e-9);
});
