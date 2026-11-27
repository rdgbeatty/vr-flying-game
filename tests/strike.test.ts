import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Room } from '../src/server/room.ts';
import { neutralFlight, STEP } from '../src/shared/flight.ts';
import { PROTOCOL_VERSION as v, readClientMessage } from '../src/shared/protocol.ts';
import { strikeMounts } from '../src/shared/strike.ts';

function setup(activity: 'strike' | 'range') {
  const room = new Room('ABCDE12345', 'separate', activity);
  for (const id of ['blue', 'orange']) {
    room.join(id);
    room.handle(id, { v, type: 'claim', seat: `${id}/pilot` }, 0);
  }
  let sequence = 0;
  const snapshot = () => room.snapshot().strike!;
  const aircraft = (id: 'blue' | 'orange') => room.snapshot().aircraft[id === 'blue' ? 0 : 1];
  const flight = (id: 'blue' | 'orange', gun = false, assist = true) => room.handle(id, {
    v, type: 'flight', seq: ++sequence, generation: aircraft(id).generation, command: neutralFlight(0.456),
    weapons: { gun, assist },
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
  while (aircraft('orange').position[2] > -147) {
    flight('blue', snapshot().targets[0].health > 0);
    flight('orange');
    step();
    assert.ok(room.tick < 180);
  }
  assert.equal(snapshot().targets[0].health, 0);
  assert.equal(snapshot().targets[1].health, 48);
  assert.equal(snapshot().score, 100);
  assert.ok(aircraft('blue').weapons!.gun! <= strikeMounts.gun.ammo - 4);
  drop('orange');
  drop('orange');
  assert.equal(aircraft('orange').weapons!.bomb, strikeMounts.bomb.ammo - 1);
  assert.equal(snapshot().drops.length, 1);
  assert.equal(snapshot().targets[1].health, 48);
  for (let i = 0; i < 35; i++) { flight('blue'); flight('orange'); step(); }
  assert.equal(snapshot().targets[1].health, 0);
  assert.equal(snapshot().score, 200);
  assert.ok(snapshot().events.some((event) => event.kind === 'impact' && event.aircraftId === 'orange'));

  for (let i = 0; i < 130 && !snapshot().complete; i++) {
    flight('blue', true);
    flight('orange', true);
    step();
  }
  assert.ok(snapshot().complete);
  assert.equal(snapshot().score, 500);
  assert.match(restart('orange', 0)!, /host/);
  assert.equal(snapshot().run, 0);
  const generation = aircraft('blue').generation;
  restart('blue', 0);
  restart('blue', 0);
  assert.equal(snapshot().run, 1);
  assert.equal(snapshot().score, 0);
  assert.equal(aircraft('blue').generation, generation + 1);
  assert.equal(aircraft('orange').weapons!.bomb, strikeMounts.bomb.ammo);
  assert.equal(snapshot().targets[1].health, 48);
  room.handle('blue', { v, type: 'drop', generation, seq: 100_000 }, 0);
  assert.equal(snapshot().drops.length, 0);
});

test('aim assist is optional and idle, stale input, and disconnect end automatic fire', () => {
  const { room, aircraft, flight, step, idle, snapshot } = setup('strike');
  flight('blue', true, false);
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
  assert.ok(snapshot().targets[0].health < 48);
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
  for (let i = 0; i < 50; i++) { flight('blue', snapshot().targets[0].health > 0); step(); }
  assert.equal(snapshot().targets[0].health, 0);
  assert.equal(aircraft('blue').weapons!.gun, null);
  assert.equal(aircraft('blue').weapons!.bomb, null);
  for (let i = 0; i < 90; i++) step();
  assert.equal(snapshot().targets[0].health, 48);
  assert.equal(snapshot().score, 100);
  assert.equal(snapshot().complete, false);
});

test('combat messages validate action flags, sequence and compatible layouts', () => {
  const read = (message: object) => readClientMessage(JSON.stringify({ v, ...message }));
  assert.ok(read({ type: 'create', layout: 'separate', activity: 'strike' }));
  assert.equal(read({ type: 'create', layout: 'shared', activity: 'range' }), null);
  assert.equal(read({ type: 'restart', seq: 0, run: -1 }), null);
  assert.equal(read({ type: 'drop', generation: 0, seq: 1.5 }), null);
  assert.equal(read({
    type: 'flight', seq: 0, generation: 0, command: neutralFlight(0.5), weapons: { gun: 1, assist: true },
  }), null);
});
