import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flyingRoom } from './rooms.ts';
import { plan } from './rooms.ts';
import { planProblem, readPlan } from '../src/shared/missions/plan.ts';
import { aimPitch, aimYaw, aircraftDefinitions, fireBlocked, pitchCommand, yawCommand } from '../src/shared/aircraft.ts';
import type { CrewAction } from '../src/shared/weapons.ts';
const crewMounts = aircraftDefinitions.bulwark.crewMounts;
import { neutralFlight, STEP } from '../src/shared/flight.ts';
import { radians, rotateVector, type Vec3 } from '../src/shared/flight-math.ts';
import { PROTOCOL_VERSION as v, readClientMessage, type ClientMessage } from '../src/shared/protocol.ts';
import { rangeMarkerHeight as targetMarkerHeight, rangeTargets as strikeTargets } from '../src/shared/missions/range.ts';
import { loadCrew, StrikeRange } from '../src/server/strike.ts';

function training() {
  const room = flyingRoom('ABCDE12345', 'shared', 'crew');
  const state = () => room.snapshot().aircraft[0];
  const strike = () => room.snapshot().strike!;
  const time = () => room.tick * STEP * 1000;
  const send = (id: string, message: Parameters<ReturnType<typeof flyingRoom>['handle']>[1]) => room.handle(id, message, time());
  for (const [id, role] of [['pilot', 'pilot'], ['gunner', 'observer']]) {
    room.join(id);
    send(id, { v, type: 'claim', seat: 'blue/' + role });
  }
  let seq = 0;
  const gunner = (action: CrewAction, generation = state().generation) =>
    send('gunner', { v, type: 'crew', seq: ++seq, generation, action });
  const pilot = (fire = false, roll = 0) => send('pilot', { v, type: 'flight', seq: ++seq, generation: state().generation,
    command: { ...neutralFlight(0.456), roll }, weapons: { gun: fire, assist: true } });
  const step = (count = 1) => {
    for (let i = 0; i < count; i++) room.step(time() + STEP * 1000);
  };
  const aim = (index: number, fire = false, pitchOffset = 0) => {
    const { orientation, position, generation } = state();
    const mount = aircraftDefinitions.bulwark.aimMount;
    const offset = rotateVector(orientation, ...mount.position);
    const point = strikeTargets[index].position;
    const delta: Vec3 = [point[0] - position[0] - offset[0], targetMarkerHeight - position[1] - offset[1],
      point[2] - position[2] - offset[2]];
    const [x, y, z, w] = orientation;
    const [u, h, d] = rotateVector([-x, -y, -z, w], ...delta);
    send('gunner', { v, type: 'aim', seq: ++seq, generation, fire, command: {
      yaw: yawCommand(mount, Math.atan2(u, -d)), pitch: pitchCommand(mount, Math.atan2(h, Math.hypot(u, d)) + pitchOffset),
    } });
  };
  return { room, state, strike, send, gunner, pilot, aim, step, next: () => ++seq };
}

test('the bulwark turret fires traveling rounds from alternating moving muzzles', () => {
  const range = new StrikeRange('crew');
  const mount = aircraftDefinitions.bulwark.aimMount;
  const crew = loadCrew(crewMounts);
  const pose = { position: [0, 40, 0] as Vec3, velocity: [0, 0, 0] as Vec3,
    orientation: [0, 0, 0, 1] as [number, number, number, number], throttle: 0.5, assist: true };
  range.fireCrew('bulwark', pose, mount, { yaw: 0, pitch: 0 }, crewMounts, crew, 0, true);
  range.fireCrew('bulwark', pose, mount, { yaw: 0, pitch: 0 }, crewMounts, crew, crewMounts.turret.cooldown, true);
  range.fireCrew('bulwark', pose, mount, { yaw: 0.28, pitch: 0.15 }, crewMounts, crew, 2 * crewMounts.turret.cooldown, true);
  const [right, left, slewed] = range.snapshot(null).events;
  assert.deepEqual(right.position, [mount.muzzleOffset, 40 + mount.position[1], mount.position[2] - mount.muzzle]);
  assert.equal(left.position[0], -mount.muzzleOffset);
  assert.equal(left.end?.[0], left.position[0]);
  assert.ok(slewed.position[0] > right.position[0]);
  assert.ok(slewed.end![0] > slewed.position[0]);
  assert.ok(slewed.end![1] > slewed.position[1]);
});

test('one bulwark pilot and gunner fire independently with seat-authorized commands', () => {
  const { state, strike, send, gunner, pilot, aim, step, next } = training();
  send('pilot', { v, type: 'crew', seq: next(), generation: 0, action: 'cycle' });
  gunner('hold');
  send('gunner', { v, type: 'reset' });
  send('gunner', { v, type: 'flight', seq: next(), generation: 0, command: neutralFlight(1) });
  assert.equal(state().crew?.weapon, 'turret');
  assert.equal(state().crew?.designation, null);
  assert.equal(state().headingHold, false);
  assert.equal(state().generation, 0);
  assert.ok(state().throttle < 0.5);

  aim(1, true);
  step();
  assert.equal(state().crew?.ammo.turret, crewMounts.turret.ammo);
  aim(1);
  for (let i = 0; i < 45; i++) {
    aim(1, true);
    pilot(true, 0.12);
    step();
  }
  assert.ok(Math.abs(state().aim.yaw) > 0.01);
  assert.ok(state().orientation[2] !== 0);
  assert.ok(strike().events.some((event) => event.kind === 'gun' && event.station === 'observer'));
  assert.ok(strike().events.some((event) => event.kind === 'gun' && !event.station));
  assert.ok(state().crew!.ammo.turret < crewMounts.turret.ammo);
  assert.ok(state().weapons!.gun! < 80);
});

test('Pulse acquires the nearest sight angle, retains it between cones and spends nothing without a lock', () => {
  const { state, strike, gunner, aim, step } = training();
  aim(1);
  step();
  assert.equal(state().crew?.designation, null, 'the turret never locks');
  gunner('cycle');
  step(3);
  assert.equal(state().crew?.weapon, 'pulse');
  assert.equal(state().crew?.designation, 'east-1');
  aim(1, false, radians(10));
  step();
  assert.equal(state().crew?.designation, 'east-1', 'the release cone holds an acquired lock');
  aim(1, false, radians(15));
  step();
  assert.equal(state().crew?.designation, null);
  aim(1, false, radians(10));
  step();
  assert.equal(state().crew?.designation, null, 'the acquisition cone is narrower');
  gunner('launch');
  assert.equal(state().crew?.ammo.pulse, 3);
  assert.equal(state().crew?.readyAt.pulse, 0);
  assert.equal(strike().drops.length, 0);
  aim(1);
  step();
  assert.equal(state().crew?.designation, 'east-1');
  aim(1, false, radians(15));
  gunner('launch');
  assert.equal(state().crew?.ammo.pulse, 3, 'aim sent immediately before launch still releases a stale lock');
  aim(1);
  step();
  gunner('cycle');
  assert.equal(state().crew?.designation, 'east-1', 'a second guided weapon retains the lock');
  gunner('cycle');
  assert.equal(state().crew?.weapon, 'turret');
  assert.equal(state().crew?.designation, null);
});

test('locks are shared state and guided styles resolve by arrival time without double scoring', () => {
  const { state, strike, gunner, aim, step } = training();
  gunner('cycle');
  gunner('launch');
  assert.equal(state().crew!.ammo.pulse, 3);
  gunner('cycle');
  aim(0);
  step();
  assert.equal(state().crew?.designation, 'west-1');
  gunner('launch');
  gunner('launch');
  assert.equal(state().crew!.ammo.glide, 2);
  assert.equal(strike().drops[0].style, 'glide');
  assert.equal(strike().targets[0].health, 48);

  step(2);
  gunner('cycle');
  gunner('cycle');
  aim(1);
  step();
  assert.equal(state().crew?.designation, 'east-1');
  gunner('launch');
  assert.equal(strike().drops.length, 2);
  step(30);
  assert.equal(strike().targets[0].health, 48);
  assert.equal(strike().targets[1].health, 0);
  assert.equal(state().crew!.designation, 'east-2', 'a destroyed target is released and the next eligible target can lock');
  step(48);
  assert.equal(strike().score, 200);
  assert.equal(strike().drops.length, 0);
});

test('heading hold yields to the pilot and release, disconnect, and shared reset clear armed state', () => {
  const { room, state, strike, send, gunner, pilot, aim, step, next } = training();
  send('pilot', { v, type: 'crew', seq: next(), generation: 0, action: 'hold' });
  pilot();
  step();
  assert.equal(state().headingHold, true);
  pilot(false, 0.45);
  step();
  assert.equal(state().headingHold, false);

  aim(1);
  aim(1, true);
  step();
  const ammo = state().crew!.ammo.turret;
  send('gunner', { v, type: 'idle', seq: next() });
  step(12);
  assert.equal(state().crew!.ammo.turret, ammo);
  gunner('cycle');
  aim(1);
  step();
  gunner('launch');
  assert.equal(strike().drops.length, 1);
  room.leave('pilot', 0);
  assert.ok(state().autopilot, 'the autopilot takes over while the gunner is aboard');
  assert.equal(strike().drops.length, 1, 'the guided shot flies on');
  const cruising = state().position;
  step(34);
  assert.notDeepEqual(state().position, cruising);

  send('gunner', { v, type: 'release' });
  send('gunner', { v, type: 'claim', seat: 'blue/pilot' });
  send('gunner', { v, type: 'reset' });
  assert.equal(room.snapshot().aircraft.length, 1);
  assert.equal(state().generation, 1);
  assert.equal(state().crew!.weapon, 'turret');
  assert.equal(state().crew!.ammo.turret, crewMounts.turret.ammo);
  assert.equal(room.snapshot().seats[0].occupant, 'gunner');
});

test('crew actions reject aircraft without a gunner, malformed requests and stale generations', () => {
  const read = (message: object): ClientMessage | null => readClientMessage(JSON.stringify({ v, ...message }));
  assert.equal(planProblem(plan('shared', 'crew'), 'sandbox'), undefined);
  assert.equal(planProblem(plan('rotary', 'crew'), 'sandbox'), undefined, 'the helicopter has a gunner station');
  assert.match(planProblem(plan('separate', 'crew'), 'sandbox')!, /needs a gunner station/);
  assert.equal(read({ type: 'crew', seq: 1, generation: 0, action: 'pilot-reset' }), null);
  assert.equal(read({ type: 'crew', seq: 1, generation: 0, action: 'mark' }), null);
  assert.equal(read({ type: 'aim', seq: 1, generation: 0, fire: 'yes', command: { pitch: 0, yaw: 0 } }), null);
  const { send, state, gunner, aim } = training();
  aim(0);
  send('pilot', { v, type: 'reset' });
  gunner('cycle', 0);
  assert.equal(state().crew?.weapon, 'turret');
  assert.equal(state().crew?.designation, null);
});

test('the Lantern ball turns all the way round and its guns stay quiet while the airframe is in the way', () => {
  const mount = aircraftDefinitions.bomber.aimMount;
  const mounts = aircraftDefinitions.bomber.crewMounts;
  assert.equal(yawCommand(mount, Math.PI * 1.5), -0.5, 'yaw wraps past the tail');
  assert.ok(Math.abs(aimPitch(mount, 1) - radians(10)) < 1e-9 && Math.abs(aimPitch(mount, -1) + Math.PI / 2) < 1e-9);
  // Neutral yaw looks aft; yaw ±π looks over the nose, where the wing, nacelles and propellers are.
  assert.equal(fireBlocked(mount, 0, radians(5)), false, 'level and aft is clear');
  assert.equal(fireBlocked(mount, Math.PI, radians(5)), true, 'level and forward hits the propellers');
  assert.equal(fireBlocked(mount, Math.PI, radians(-20)), false, 'below the nacelles is clear');
  assert.equal(fireBlocked(mount, Math.PI / 2, 0), false, 'abeam the wing trailing edge is clear');

  const range = new StrikeRange('crew');
  const crew = loadCrew(mounts);
  const pose = { position: [0, 80, 0] as Vec3, velocity: [0, 0, 0] as Vec3,
    orientation: [0, 0, 0, 1] as [number, number, number, number], throttle: 0.5, assist: true };
  range.fireCrew('bomber', pose, mount, { yaw: Math.PI, pitch: 0 }, mounts, crew, 0, true);
  assert.equal(crew.ammo.turret, mounts.turret.ammo, 'a blocked burst spends no rounds');
  assert.equal(range.snapshot(null).events.length, 0);
  range.fireCrew('bomber', pose, mount, { yaw: Math.PI, pitch: radians(-30) }, mounts, crew, 0, true);
  assert.equal(crew.ammo.turret, mounts.turret.ammo - 1);
  const [shot] = range.snapshot(null).events;
  assert.ok(shot.end![2] < shot.position[2] && shot.end![1] < shot.position[1], 'fires forward and down');
});

test('the Bulwark nose has wider chin travel with more depression than elevation', () => {
  const mount = aircraftDefinitions.bulwark.aimMount;
  assert.ok(Math.abs(aimYaw(mount, 1) - radians(80)) < 1e-9);
  assert.ok(Math.abs(aimPitch(mount, 1) - radians(30)) < 1e-9 && Math.abs(aimPitch(mount, -1) + radians(55)) < 1e-9);
  assert.equal(yawCommand(mount, Math.PI), 1, 'a limited turret clamps instead of wrapping');
  assert.equal(pitchCommand(mount, 0), pitchCommand(mount, aimPitch(mount, pitchCommand(mount, 0))));
});
