import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flyingRoom } from './rooms.ts';
import { plan } from './rooms.ts';
import { planProblem, readPlan } from '../src/shared/missions/plan.ts';
import { neutralFlight, STEP } from '../src/shared/flight.ts';
import { PROTOCOL_VERSION as v, readClientMessage } from '../src/shared/protocol.ts';
import { rangeMarkerHeight as targetMarkerHeight, rangeTargets as strikeTargets } from '../src/shared/missions/range.ts';
import { aircraftDefinitions } from '../src/shared/aircraft.ts';
const strikeMounts = aircraftDefinitions.trainer.weaponMounts!;
import { orientationFromEuler, type Vec3 } from '../src/shared/flight-math.ts';
import { StrikeRange, loadWeapons } from '../src/server/strike.ts';
import { trainerAim } from './trainer-aim.ts';

function setup(activity: 'strike' | 'range') {
  const room = flyingRoom('ABCDE12345', 'separate', activity);
  for (const id of ['blue', 'orange']) {
    room.join(id);
    room.handle(id, { v, type: 'claim', seat: `${id}/pilot` }, 0);
  }
  let sequence = 0;
  const snapshot = () => room.snapshot().strike!;
  const aircraft = (id: 'blue' | 'orange') => room.snapshot().aircraft[id === 'blue' ? 0 : 1];
  const flight = (id: 'blue' | 'orange', gun = false, target?: number) => room.handle(id, {
    v, type: 'flight', seq: ++sequence, generation: aircraft(id).generation, command: neutralFlight(0.456),
    weapons: { gun, assist: true },
    ...(target === undefined ? {} : trainerAim(aircraft(id), strikeTargets[target].position)),
  }, room.tick * STEP * 1000);
  const drop = (id: 'blue' | 'orange') => room.handle(id, {
    v, type: 'drop', seq: ++sequence, generation: aircraft(id).generation,
  }, room.tick * STEP * 1000);
  const step = () => room.step((room.tick + 1) * STEP * 1000);
  const idle = (id: 'blue' | 'orange') => room.handle(id, { v, type: 'idle', seq: ++sequence }, room.tick * STEP * 1000);
  const restart = (id: 'blue' | 'orange', run: number) =>
    room.handle(id, { v, type: 'restart', seq: ++sequence, run }, room.tick * STEP * 1000);
  return { room, snapshot, aircraft, flight, drop, step, idle, restart };
}

test('strike applies damage and score once, completes, and resets only on a current host request', () => {
  const { room, snapshot, aircraft, flight, drop, step, restart } = setup('strike');
  // A level drop from about 43 m at 44 m/s falls for about 4.6 s and lands about 200 m ahead, on east-2 (ADR 62).
  while (aircraft('orange').position[2] > -150) {
    if (snapshot().targets[0].health > 0) flight('blue', true, 0);
    flight('orange');
    step();
    assert.ok(room.tick < 180);
  }
  assert.equal(snapshot().targets[0].health, 0);
  assert.equal(snapshot().targets[3].health, 72);
  assert.equal(snapshot().score, 100);
  assert.ok(aircraft('blue').weapons!.gun! <= strikeMounts.gun.ammo - 4);
  drop('orange');
  drop('orange');
  assert.equal(aircraft('orange').weapons!.bomb, strikeMounts.bomb.ammo - 1);
  assert.equal(snapshot().drops.length, 1);
  assert.equal(snapshot().targets[3].health, 72);
  for (let i = 0; i < 200 && snapshot().drops.length; i++) { flight('blue'); flight('orange'); step(); }
  assert.equal(snapshot().targets[3].health, 0);
  assert.equal(snapshot().score, 250);
  assert.ok(snapshot().events.some((event) => event.kind === 'impact' && event.aircraftId === 'orange'));

  restart('blue', 0);
  for (let i = 0; i < 200 && !snapshot().complete; i++) {
    flight('blue', true, snapshot().targets[0].health ? 0 : 2);
    flight('orange', true, snapshot().targets[1].health ? 1 : 3);
    step();
  }
  assert.ok(snapshot().complete);
  assert.equal(snapshot().score, 500);
  assert.match(restart('orange', 1)!, /host/);
  assert.equal(snapshot().run, 1);
  const generation = aircraft('blue').generation;
  restart('blue', 1);
  restart('blue', 1);
  assert.equal(snapshot().run, 2);
  assert.equal(snapshot().score, 0);
  assert.equal(aircraft('blue').generation, generation + 1);
  assert.equal(aircraft('orange').weapons!.bomb, strikeMounts.bomb.ammo);
  assert.equal(snapshot().targets[1].health, 48);
  room.handle('blue', { v, type: 'drop', generation, seq: 100_000 }, 0);
  assert.equal(snapshot().drops.length, 0);
});

test('legacy aim-assist flag cannot redirect shots, and stale input or disconnect stop firing', () => {
  const { room, aircraft, flight, step, idle, snapshot } = setup('strike');
  flight('blue', true);
  step();
  assert.equal(snapshot().targets[0].health, 48);
  const spent = aircraft('blue').weapons!.gun!;
  for (let i = 0; i < 24; i++) step();
  const expired = aircraft('blue').weapons!.gun!;
  assert.ok(spent - expired < 3);
  for (let i = 0; i < 10; i++) step();
  assert.equal(aircraft('blue').weapons!.gun, expired);
  flight('blue', true);
  step();
  assert.equal(snapshot().targets[0].health, 48);
  idle('blue');
  for (let i = 0; i < 12; i++) step();
  assert.equal(aircraft('blue').weapons!.gun, expired - 1);
  flight('blue', true);
  room.leave('blue', 0);
  for (let i = 0; i < 12; i++) step();
  assert.equal(aircraft('blue').weapons!.gun, expired - 1);
  assert.equal(snapshot().owner, 'orange');
  room.join('visitor');
  room.handle('visitor', { v, type: 'drop', seq: 0, generation: 0 }, 0);
  assert.equal(aircraft('orange').weapons!.bomb, strikeMounts.bomb.ammo);
});

test('free play has unlimited ammo and destroyed targets return without mission completion', () => {
  const { aircraft, flight, step, snapshot } = setup('range');
  for (let i = 0; i < 160 && snapshot().targets[0].health; i++) { flight('blue', true, 0); step(); }
  assert.equal(snapshot().targets[0].health, 0);
  assert.equal(aircraft('blue').weapons!.gun, null);
  assert.equal(aircraft('blue').weapons!.bomb, null);
  for (let i = 0; i < 90; i++) step();
  assert.equal(snapshot().targets[0].health, 48);
  assert.equal(snapshot().score, 100);
  assert.equal(snapshot().complete, false);
});

test('a round through the marker misses, while a round through the hull hits after travel', () => {
  const strike = new StrikeRange('strike');
  const weapons = loadWeapons(strikeMounts, 'strike');
  const fire = (tick: number, height: number) => {
    const position: Vec3 = [-81, height, -157];
    strike.fire('gun', 'blue', { position, velocity: [0, 0, 0], orientation: orientationFromEuler(0, 0, 0) },
      strikeMounts, weapons, tick);
  };
  fire(0, targetMarkerHeight);
  for (let tick = 1; tick <= 15; tick++) strike.step(tick);
  assert.equal(strike.snapshot(null).targets[0].health, 48);
  fire(16, 2);
  for (let tick = 17; tick <= 19; tick++) strike.step(tick);
  assert.equal(strike.snapshot(null).targets[0].health, 48);
  strike.step(20);
  const hit = strike.snapshot(null);
  assert.equal(hit.targets[0].health, 36);
  assert.ok(hit.events.some((event) => event.kind === 'hit' && event.shot && event.position[1] < 3));
});

test('combat messages validate action flags, sequence and compatible layouts', () => {
  const read = (message: object) => readClientMessage(JSON.stringify({ v, ...message }));
  assert.equal(planProblem(plan('separate', 'strike'), 'sandbox'), undefined);
  assert.equal(planProblem(plan('shared', 'range'), 'sandbox'), undefined);
  assert.equal(planProblem(plan('separate', 'endless'), 'sandbox'), undefined, 'a wingman escorts the lead');
  assert.equal(read({ type: 'restart', seq: 0, run: -1 }), null);
  assert.equal(read({ type: 'drop', generation: 0, seq: 1.5 }), null);
  assert.equal(read({
    type: 'flight', seq: 0, generation: 0, command: neutralFlight(0.5), weapons: { gun: 1, assist: true },
  }), null);
});
