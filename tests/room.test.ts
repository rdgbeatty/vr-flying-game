import assert from 'node:assert/strict';
import { test } from 'node:test';
import { neutralFlight, INPUT_TIMEOUT_MS, SIM_HZ, STEP } from '../src/shared/flight.ts';
import { PROTOCOL_VERSION as v, readClientMessage } from '../src/shared/protocol.ts';
import { bankAngle } from '../src/shared/flight-math.ts';
import { Room } from '../src/server/room.ts';
import { flyingRoom, plan } from './rooms.ts';
import { headingOf } from '../src/server/straight-level.ts';
import { aimPitch, aimYaw, aircraftDefinitions } from '../src/shared/aircraft.ts';

test('seat claims are exclusive, membership is limited, and role permissions are enforced', () => {
  const room = flyingRoom('0123456789', 'shared');
  assert.equal(room.join('pilot'), true);
  assert.equal(room.join('observer'), true);
  assert.equal(room.join('third'), false);
  const initialThrottle = room.snapshot().aircraft[0].throttle;
  const claim = { v, type: 'claim', seat: 'blue/pilot' } as const;
  assert.equal(room.handle('pilot', claim, 0), undefined);
  assert.match(room.handle('observer', claim, 0)!, /occupied/);
  room.handle('observer', { ...claim, seat: 'blue/observer' }, 0);
  assert.match(room.handle('pilot', { ...claim, seat: 'blue/observer' }, 0)!, /occupied/);
  room.handle('observer', { v, type: 'flight', seq: 1, generation: 0, command: { ...neutralFlight(1), roll: 1 } }, 0);
  room.handle('observer', { v, type: 'reset' }, 0);
  room.handle('observer', { v, type: 'assist' }, 0);
  room.handle('observer', { v, type: 'aim', seq: 2, generation: 0, command: { yaw: 1, pitch: 0.5 } }, 0);
  room.handle('pilot', { v, type: 'aim', seq: 1, generation: 0, command: { yaw: 0, pitch: 0 } }, 0);
  room.step(33);
  const [aircraft] = room.snapshot().aircraft;
  assert.equal(aircraft.generation, 0);
  // Fixed-wing aircraft start in Direct, and the observer cannot switch it.
  assert.equal(aircraft.assist, false);
  assert.ok(Math.abs(bankAngle(aircraft.orientation)) < 1e-9);
  assert.equal(aircraft.throttle, initialThrottle);
  const mount = aircraftDefinitions.bulwark.aimMount;
  assert.deepEqual(aircraft.aim, { yaw: aimYaw(mount, 1), pitch: aimPitch(mount, 0.5) });
});

test('late and stale input, reset, pilot departure and rejoin keep one aircraft in a safe state', () => {
  const room = flyingRoom('0123456789', 'shared');
  room.join('pilot');
  room.handle('pilot', { v, type: 'claim', seat: 'blue/pilot' }, 0);
  const initialThrottle = room.snapshot().aircraft[0].throttle;
  const command = { ...neutralFlight(0.8), roll: 1, yaw: 1 };
  room.handle('pilot', { v, type: 'flight', seq: 2, generation: 0, command }, 0);
  room.handle('pilot', { v, type: 'flight', seq: 1, generation: 0, command: neutralFlight(0) }, 0);
  for (let now = 0; now < INPUT_TIMEOUT_MS; now += STEP * 1000) room.step(now);
  const turning = room.snapshot().aircraft[0];
  assert.ok(bankAngle(turning.orientation) < -0.15);
  for (let now = INPUT_TIMEOUT_MS; now < 3000; now += STEP * 1000) room.step(now);
  const level = room.snapshot().aircraft[0];
  assert.equal(level.throttle, 0.8);
  assert.ok(Math.abs(bankAngle(level.orientation)) < 0.025);
  room.handle('pilot', { v, type: 'reset' }, 3100);
  room.handle('pilot', { v, type: 'flight', seq: 3, generation: 0, command }, 3120);
  room.step(3133);
  const reset = room.snapshot().aircraft[0];
  assert.equal(reset.generation, 1);
  assert.equal(reset.throttle, initialThrottle);
  assert.ok(Math.abs(bankAngle(reset.orientation)) < 1e-9);

  room.leave('pilot', 3200);
  room.step(3300);
  assert.deepEqual(room.snapshot().aircraft[0].position, reset.position);
  assert.deepEqual(room.snapshot().aircraft[0].velocity, reset.velocity);
  assert.equal(room.seats.get('blue/pilot')!.occupant, null);
  room.join('new connection');
  room.handle('new connection', { v, type: 'claim', seat: 'blue/pilot' }, 3400);
  room.step(3433);
  assert.deepEqual(room.snapshot().aircraft.map((entry) => entry.id), ['blue']);
  assert.ok(Math.abs(bankAngle(room.snapshot().aircraft[0].orientation)) < 1e-9);
});

test('protocol validates layout, version, sequence and bounded inputs', () => {
  const parse = (body: object) => readClientMessage(JSON.stringify(body));
  assert.equal(parse({ v: v - 1, type: 'join', code: '0123456789' }), null);
  assert.equal(parse({ v, type: 'create', layout: 'toString' }), null);
  assert.equal(parse({ v, type: 'idle', seq: -1 }), null);
  assert.equal(parse({ v, type: 'request-seat-swap', from: 'blue/pilot', seat: 'blue/observer', seq: 0 }), null);
  assert.equal(parse({ v, type: 'accept-seat-swap', request: -1, seq: 0 }), null);
  assert.equal(parse({ v, type: 'aim', seq: 0, generation: 0, command: { yaw: 'right', pitch: 0 } }), null);
  assert.deepEqual(parse({ v, type: 'flight', seq: 0, generation: 0,
    command: { yaw: 10, pitch: -100, roll: 0, throttle: 10 } }), {
    v, type: 'flight', seq: 0, generation: 0,
    command: { yaw: 1, pitch: -1, roll: 0, throttle: 1 },
  });
});

test('a solo observer gets a straight flight pass and a takeover warning near the edge', () => {
  const room = flyingRoom('0123456789', 'fortress', 'escort');
  room.join('solo');
  room.handle('solo', { v, type: 'claim', seat: 'blue/observer' }, 0);
  const startStrike = room.snapshot().strike!;
  const start = room.snapshot().aircraft[0];
  assert.equal(start.autopilot, 'active');
  assert.equal(room.snapshot().seats[0].occupant, null);
  const turretAmmo = start.crew!.ammo.turret;
  room.handle('solo', { v, type: 'aim', seq: 1, generation: 0, command: { pitch: 0, yaw: 0 } }, 0);
  room.handle('solo', { v, type: 'aim', seq: 2, generation: 0, command: { pitch: 0, yaw: 0 }, fire: true }, 0);
  for (let tick = 1; tick <= 30; tick++) room.step(tick * STEP * 1000);
  const running = room.snapshot();
  assert.ok(running.aircraft[0].crew!.ammo.turret < turretAmmo);
  assert.notDeepEqual(running.strike!.theater!.assets, startStrike.theater!.assets);
  assert.ok(running.aircraft[0].position[2] < start.position[2] - 30);

  let nearEdge = running.aircraft[0];
  for (let tick = 31; tick < 2500 && nearEdge.autopilot !== 'take-controls'; tick++) {
    room.step(tick * STEP * 1000);
    nearEdge = room.snapshot().aircraft[0];
  }
  assert.equal(nearEdge.autopilot, 'take-controls');
  assert.equal(nearEdge.generation, start.generation);
  assert.equal(nearEdge.route?.leg, start.route?.leg);
  assert.ok(Math.abs(headingOf(nearEdge.orientation) - headingOf(start.orientation)) < 0.02);
  assert.ok(Math.abs(nearEdge.position[1] - start.position[1]) < 1);
});

test('a fixed wing starts in Direct, and the pilot\'s Assist choice survives a reset', () => {
  const room = flyingRoom('0123456789', 'shared');
  room.join('pilot');
  room.handle('pilot', { v, type: 'claim', seat: 'blue/pilot' }, 0);
  assert.equal(room.snapshot().aircraft[0].assist, false);
  room.handle('pilot', { v, type: 'assist' }, 0);
  room.step(33);
  assert.equal(room.snapshot().aircraft[0].assist, true);
  room.handle('pilot', { v, type: 'reset' }, 40);
  room.step(66);
  assert.equal(room.snapshot().aircraft[0].generation, 1, 'reset');
  assert.equal(room.snapshot().aircraft[0].assist, true);
});

test('assisted seat handoff is atomic and preserves a maneuvering bomber and its mission', () => {
  const room = flyingRoom('0123456789', 'bomber', 'endless');
  room.join('solo');
  room.handle('solo', { v, type: 'claim', seat: 'blue/pilot' }, 0);
  const { throttle } = room.snapshot().aircraft[0];
  for (let seq = 0; seq < 90; seq++) {
    const now = seq * STEP * 1000;
    room.handle('solo', { v, type: 'flight', seq, generation: 0, command: { ...neutralFlight(throttle), pitch: 0.06, roll: 0.32 } }, now);
    room.step(now);
  }
  const before = room.snapshot();
  const toGunner = { v, type: 'switch-seat', seq: 90, from: 'blue/pilot', seat: 'blue/observer' } as const;
  assert.equal(room.handle('solo', toGunner, 3000), undefined);
  const handoff = room.snapshot();
  assert.equal(handoff.seats[0].occupant, null);
  assert.equal(handoff.seats[1].occupant, 'solo');
  assert.deepEqual(handoff.strike, before.strike);
  assert.deepEqual(handoff.aircraft[0], { ...before.aircraft[0], autopilot: 'active' });
  assert.match(room.handle('solo', { ...toGunner, seq: 91 }, 3001)!, /unavailable/);

  for (let tick = 90; tick < 540; tick++) room.step(tick * STEP * 1000);
  const settled = room.snapshot().aircraft[0];
  assert.ok(Math.abs(bankAngle(settled.orientation)) < 0.03);
  assert.ok(Math.abs(headingOf(settled.orientation) - headingOf(handoff.aircraft[0].orientation)) < 0.03);
  assert.ok(Math.abs(settled.position[1] - handoff.aircraft[0].position[1]) < 2);

  room.join('peer');
  room.handle('peer', { v, type: 'claim', seat: 'blue/pilot' }, 18_000);
  assert.equal(room.snapshot().aircraft[0].autopilot, undefined);
  assert.deepEqual(room.snapshot().aircraft[0].position, settled.position);
  const toPilot = { ...toGunner, seq: 92, from: 'blue/observer', seat: 'blue/pilot' };
  assert.match(room.handle('solo', toPilot, 18_001)!, /occupied/);
  assert.equal(room.snapshot().seats[1].occupant, 'solo');
  room.leave('peer', 18_002);
  assert.equal(room.snapshot().aircraft[0].autopilot, 'active');
  assert.equal(room.handle('solo', { ...toPilot, seq: 93 }, 18_003), undefined);
  assert.equal(room.snapshot().seats[0].occupant, 'solo');
  assert.equal(room.snapshot().aircraft[0].autopilot, undefined);
  assert.equal(room.snapshot().aircraft[0].generation, 0);
});

test('co-op swaps require acceptance from the seated crewmate and preserve the aircraft and mission', () => {
  const room = flyingRoom('0123456789', 'shared', 'crew');
  room.join('host');
  room.join('guest');
  room.handle('host', { v, type: 'claim', seat: 'blue/pilot' }, 0);
  room.handle('guest', { v, type: 'claim', seat: 'blue/observer' }, 0);
  const proposal = { v, type: 'request-seat-swap', seq: 1, from: 'blue/observer', seat: 'blue/pilot', peer: 'host' } as const;
  assert.equal(room.handle('guest', proposal, 0), undefined);
  const request = room.snapshot().seatSwap!;
  assert.deepEqual(request, { id: 0, by: 'guest', to: 'host' });
  // A second request can cross the first on the wire. Acceptance is a separate action.
  assert.equal(room.handle('host', { ...proposal, from: 'blue/pilot', seat: 'blue/observer', peer: 'guest' }, 0), undefined);
  const accept = { v, type: 'accept-seat-swap', seq: 2, request: request.id } as const;
  assert.match(room.handle('guest', accept, 0)!, /no longer available/);
  assert.deepEqual(room.snapshot().seats.map((seat) => seat.occupant), ['host', 'guest']);
  assert.deepEqual(room.snapshot().seatSwap, request);

  room.handle('host', { v, type: 'flight', seq: 2, generation: 0, command: { ...neutralFlight(0.6), roll: 0.25 } }, 0);
  room.step(33);
  const before = room.snapshot();
  assert.equal(before.aircraft[0].throttle, 0.6);
  assert.equal(room.handle('host', { ...accept, seq: 3 }, 33), undefined);
  const after = room.snapshot();
  assert.deepEqual(after.seats.map((seat) => seat.occupant), ['guest', 'host']);
  assert.equal(after.host, 'host');
  assert.deepEqual(after.aircraft, before.aircraft);
  assert.deepEqual(after.strike, before.strike);
  assert.equal(after.seatSwap, undefined);
  assert.match(room.handle('host', { ...accept, seq: 4 }, 33)!, /no longer available/);

  room.handle('host', { v, type: 'flight', seq: 5, generation: 0, command: neutralFlight(1) }, 33);
  assert.equal(room.snapshot().aircraft[0].throttle, 0.6, 'only the new pilot can fly');
  room.handle('guest', { v, type: 'flight', seq: 3, generation: 0, command: neutralFlight(0.5) }, 33);
  assert.equal(room.snapshot().aircraft[0].throttle, 0.5);

  const swapBack = { ...proposal, from: 'blue/pilot', seat: 'blue/observer', seq: 4 };
  assert.equal(room.handle('guest', swapBack, 33), undefined);
  const stale = room.snapshot().seatSwap!.id;
  room.handle('host', { v, type: 'release' }, 33);
  assert.equal(room.snapshot().seatSwap, undefined);
  room.handle('host', { v, type: 'claim', seat: 'blue/observer' }, 33);
  assert.equal(room.handle('guest', { ...swapBack, seq: 5 }, 33), undefined);
  assert.match(room.handle('host', { ...accept, seq: 6, request: stale }, 33)!, /no longer available/);
  assert.equal(room.handle('host', { ...accept, seq: 7, request: room.snapshot().seatSwap!.id }, 33), undefined);
  assert.deepEqual(room.snapshot().seats.map((seat) => seat.occupant), ['host', 'guest']);
  assert.equal(room.snapshot().aircraft[0].autopilot, undefined);
});

test('assisted helicopter holds a hover and stops the assist when the observer leaves', () => {
  const room = flyingRoom('0123456789', 'rotary', 'rotor-strike');
  room.join('solo');
  room.handle('solo', { v, type: 'claim', seat: 'blue/observer' }, 0);
  const start = room.snapshot().aircraft[0];
  for (let tick = 1; tick <= 300; tick++) room.step(tick * STEP * 1000);
  assert.equal(room.snapshot().aircraft[0].autopilot, 'active');
  assert.deepEqual(room.snapshot().aircraft[0].position, start.position);
  room.handle('solo', { v, type: 'release' }, 10_100);
  assert.equal(room.snapshot().aircraft[0].autopilot, undefined);
});

test('hard ground contact respawns only the affected fixed-wing aircraft', () => {
  const room = flyingRoom('0123456789', 'separate');
  room.join('blue');
  room.join('orange');
  room.handle('blue', { v, type: 'claim', seat: 'blue/pilot' }, 0);
  room.handle('orange', { v, type: 'claim', seat: 'orange/pilot' }, 0);
  const [spawn] = room.snapshot().aircraft;
  room.handle('blue', { v, type: 'assist' }, 0);
  let blue = spawn;
  for (let seq = 0; seq < 360 && blue.generation === 0; seq++) {
    const now = seq * STEP * 1000;
    room.handle('blue', { v, type: 'flight', seq, generation: 0, command: { ...neutralFlight(0), pitch: -0.7 } }, now);
    room.step(now);
    [blue] = room.snapshot().aircraft;
  }
  assert.equal(blue.generation, 1);
  assert.deepEqual(blue.position, spawn.position);
  assert.deepEqual(blue.orientation, spawn.orientation);
  assert.equal(blue.aero?.onRunway, false);
  const orange = room.snapshot().aircraft[1];
  assert.equal(orange.generation, 0);
  assert.ok(orange.position[2] < 195);
});

const ready = { v, type: 'ready', ready: true } as const;
const ticks = (room: Room, count = 2 * SIM_HZ) => {
  for (let i = 0; i < count; i++) room.step(0);
};

function deskRoom(...ids: string[]) {
  const room = new Room('0123456789', { plan: plan('shared') });
  for (const id of ids) room.join(id);
  return room;
}

test('solo and either ready order launch on the sixtieth tick and return unready', () => {
  for (const order of [['host'], ['host', 'guest'], ['guest', 'host']]) {
    const room = order.length === 1 ? deskRoom('host') : deskRoom('host', 'guest');
    for (const id of order) {
      assert.equal(room.snapshot().starting, undefined);
      assert.equal(room.handle(id, ready, 0), undefined);
    }
    assert.equal(room.snapshot().starting, true);
    ticks(room, 2 * SIM_HZ - 1);
    assert.equal(room.phase, 'briefing');
    room.handle('host', ready, 0);
    room.step(0);
    assert.equal(room.phase, 'flying');
    assert.equal(room.snapshot().starting, undefined);
    room.handle('host', { v, type: 'briefing' }, 0);
    ticks(room);
    assert.equal(room.phase, 'briefing');
    assert.ok(room.snapshot().seats.every((seat) => !seat.ready));
  }
});

test('crew, readiness, seat and plan changes cancel the countdown', () => {
  for (const change of ['host', 'guest', 'leave', 'join', 'swap', 'release', 'plan']) {
    const room = deskRoom('host');
    if (change !== 'join') room.join('guest');
    for (const id of room.players.keys()) room.handle(id, ready, 0);
    ticks(room, 30);
    assert.ok(room.snapshot().starting);
    switch (change) {
      case 'leave': room.leave('guest', 0); break;
      case 'join': room.join('guest'); break;
      case 'swap': room.handle('host', { v, type: 'claim', seat: 'blue/observer' }, 0); break;
      case 'release': room.handle('guest', { v, type: 'release' }, 0); break;
      case 'plan': room.handle('host', { v, type: 'plan', plan: plan('shared', 'crew') }, 0); break;
      default: room.handle(change, { ...ready, ready: false }, 0);
    }
    assert.equal(room.snapshot().starting, undefined, change);
    ticks(room);
    assert.equal(room.phase, 'briefing', change);
  }
});

test('a ready guest does not launch alone when the host leaves', () => {
  for (const aircraft of ['bulwark', 'trainer'] as const) {
    const room = new Room('0123456789', { channel: '12345', plan: { mission: 'range', aircraft: [aircraft] } });
    room.join('host');
    room.join('guest');
    room.handle('guest', { v, type: 'ready', ready: true }, 0);
    room.step(0);
    room.leave('host', 10);
    for (let tick = 0; tick < 3 * SIM_HZ; tick++) room.step(10 + tick * STEP * 1000);
    assert.equal(room.phase, 'briefing', aircraft);
    room.handle('guest', { v, type: 'ready', ready: true }, 0);
    assert.ok(room.snapshot().starting, 'they can still choose to fly alone');
  }
});

test('browser launch works with a ready guest and can also skip a countdown', () => {
  for (const hostReady of [false, true]) {
    const room = deskRoom('host', 'guest');
    room.handle('guest', ready, 0);
    ticks(room);
    assert.equal(room.phase, 'briefing');
    if (hostReady) room.handle('host', ready, 0);
    assert.equal(room.handle('host', { v, type: 'launch' }, 0), undefined);
    assert.equal(room.phase, 'flying');
    assert.equal(room.snapshot().starting, undefined);
  }
});

test('pending awards, buyers and lost mission access stop a launch and reset the full delay', () => {
  let pending = false;
  const room = new Room('0123456789', { mode: 'arcade', awardsPending: () => pending,
    plan: { mission: 'first-bombs', aircraft: ['trainer'] } });
  room.join('host');
  const profile = { balance: 0, owned: [], cleared: { 'time-on-target': 100 } };
  room.setProfile('host', 'id', profile);
  room.handle('host', ready, 0);
  for (const blocker of ['awards', 'buyers', 'access']) {
    ticks(room, 40);
    assert.ok(room.snapshot().starting);
    pending = blocker === 'awards';
    if (!pending) room.setProfile('host', 'id', blocker === 'buyers' ? { ...profile, balance: 100 } : { ...profile, cleared: {} });
    ticks(room);
    assert.equal(room.snapshot().starting, undefined);
    assert.ok(room.handle('host', { v, type: 'launch' }, 0));
    pending = false;
    room.setProfile('host', 'id', profile);
  }
  ticks(room);
  assert.equal(room.phase, 'flying');
});
