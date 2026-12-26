import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flyingRoom } from './rooms.ts';
import { plan } from './rooms.ts';
import { planProblem, readPlan } from '../src/shared/missions/plan.ts';
import { aircraftDefinitions, pitchCommand, yawCommand } from '../src/shared/aircraft.ts';
import type { CrewAction } from '../src/shared/weapons.ts';
import { convoyEnd, convoyStart, escortDuration, islandEscortTheater } from '../src/shared/missions/escort.ts';
import { neutralFlight, STEP } from '../src/shared/flight.ts';
import { orientationFromEuler, rotateVector, type Vec3 } from '../src/shared/flight-math.ts';
import { PROTOCOL_VERSION as v, readClientMessage } from '../src/shared/protocol.ts';
import { theaterTargets } from '../src/client/theater-targets.ts';
import { maps } from '../src/shared/maps.ts';
import { aimForFlight, tracerSpeed } from '../src/shared/weapons.ts';

/** A gunner aboard without a pilot gets the autopilot, so tests of an empty aircraft leave the gunner seat empty too. */
function escort(gunnerAboard = true) {
  const room = flyingRoom('0011223344', 'fortress');
  const snapshot = () => room.snapshot();
  const craft = () => snapshot().aircraft[0];
  const strike = () => {
    const strike = snapshot().strike!;
    strike.targets = theaterTargets(strike, islandEscortTheater, (x, z) => maps.island.terrain.heightAt(x, z));
    return strike;
  };
  const convoy = () => strike().theater!.assets![0];
  const send = (id: string, request: Parameters<ReturnType<typeof flyingRoom>['handle']>[1]) => room.handle(id, request, room.tick * STEP * 1000);
  room.join('pilot');
  room.join('gunner');
  if (gunnerAboard) send('gunner', { v, type: 'claim', seat: 'blue/observer' });
  let seq = 0;
  let previous: (Vec3 | undefined)[] = [];
  const claimPilot = () => send('pilot', { v, type: 'claim', seat: 'blue/pilot' });
  const step = (count = 1) => {
    for (let i = 0; i < count; i++) {
      previous = strike().targets.map((entry) => entry.position);
      room.step((room.tick + 1) * STEP * 1000);
    }
  };
  const action = (id: string, action: CrewAction) =>
    send(id, { v, type: 'crew', generation: craft().generation, seq: ++seq, action });
  const aim = (target: number, fire = false, forward = false) => {
    const mount = aircraftDefinitions.fortress.aimMount;
    const { orientation, position, velocity, generation } = craft();
    const point = strike().targets[target].position!;
    const old = previous[target] ?? point;
    const ticks = Math.hypot(point[0] - position[0], point[1] - position[1], point[2] - position[2]) / (tracerSpeed * STEP);
    const offset = rotateVector(orientation, ...mount.position);
    const [x, y, z, w] = orientation;
    const delta: Vec3 = [point[0] + (point[0] - old[0]) * ticks - position[0] - offset[0],
      point[1] + (point[1] - old[1]) * ticks + 2 - position[1] - offset[1], point[2] + (point[2] - old[2]) * ticks - position[2] - offset[2]];
    const length = Math.hypot(...delta);
    // Rounds carry the gunship's velocity, so aim off to send them along the line to the target.
    const aimed = aimForFlight(delta[0] / length, delta[1] / length, delta[2] / length, velocity, [0, 0, 0]);
    const body = rotateVector([-x, -y, -z, w], ...aimed);
    const [u, h, d] = rotateVector(orientationFromEuler(0, -mount.heading, 0), ...body);
    send('gunner', { v, type: 'aim', generation, seq: ++seq, fire, command: {
      yaw: forward ? 1 : yawCommand(mount, Math.atan2(u, -d)),
      pitch: forward ? 0 : pitchCommand(mount, Math.atan2(h, Math.hypot(u, d))),
    } });
  };
  return { room, snapshot, craft, strike, convoy, send, claimPilot, step, action, aim, seq: () => ++seq };
}

test('escort movement pauses for an empty pilot seat, can fail, and restarts cleanly', () => {
  const { craft, strike, convoy, send, claimPilot, step, seq } = escort(false);
  const initial = strike();
  step(60);
  assert.deepEqual(convoy().slice(1), convoyStart);
  assert.deepEqual(strike().targets, initial.targets);
  claimPilot();
  step(120);
  assert.ok(convoy()[3] < convoyStart[2]);
  assert.notDeepEqual(strike().targets[0].position, initial.targets[0].position);
  send('pilot', { v, type: 'release' });
  const parked = strike();
  step(65);
  assert.deepEqual(strike().theater, parked.theater);
  assert.deepEqual(strike().targets, parked.targets);
  assert.deepEqual(strike().events, [], 'no new shots while paused');
  claimPilot();
  step(escortDuration);
  assert.equal(strike().complete, false);
  assert.equal(strike().theater!.failed, true);
  assert.equal(convoy()[0], 0);
  const { generation } = craft();
  send('pilot', { v, type: 'restart', seq: seq(), run: 0 });
  assert.equal(strike().run, 1);
  assert.deepEqual(strike().theater!.assets, initial.theater!.assets);
  assert.deepEqual(strike().targets, initial.targets);
  assert.equal(craft().generation, generation + 1);
});

test('port turret and burst cannon protect the convoy while the pilot follows and overrides the route', () => {
  const { room, craft, strike, convoy, send, claimPilot, step, action, aim, seq } = escort();
  claimPilot();
  action('gunner', 'hold');
  assert.equal(craft().headingHold, false);
  action('pilot', 'hold');
  step();
  assert.equal(craft().headingHold, true);
  // The first wave has set out once the haulers are 20 m along.
  step(90);
  assert.ok(strike().targets.slice(0, 2).every(({ health, active }) => health === 24 && active));
  assert.ok(strike().targets.slice(2).every(({ active }) => !active), 'the other waves have not set out');
  const [west] = islandEscortTheater.units;
  const hit = (target: number, weapon: 'turret' | 'burst') => {
    for (let tick = 0; tick < 600 && strike().targets[target].health > 0; tick++) {
      // In bursts, so the gun never overheats on the way in.
      aim(target, weapon === 'turret' && tick % 30 < 18);
      if (weapon === 'burst') action('gunner', 'launch');
      step();
    }
    assert.equal(strike().targets[target].health, 0, `${weapon} stops ${islandEscortTheater.units[target].id}`);
  };
  assert.equal(west.model, 'gun-truck');
  hit(0, 'turret');
  assert.ok(strike().events.some((event) => event.station === 'observer' && event.kind === 'gun'));
  action('pilot', 'cycle');
  assert.equal(craft().crew?.weapon, 'turret');
  action('gunner', 'cycle');
  assert.equal(craft().crew?.weapon, 'burst');
  hit(1, 'burst');
  assert.equal(strike().score, 200);
  assert.equal(strike().complete, false);
  assert.equal(convoy()[0], 100, 'the wave went down before it was in range');

  // The north wave goes too. The east one, left alone, hurts the convoy, and the haulers still arrive.
  for (let tick = 0; tick < escortDuration && !strike().targets[2].active; tick++) step();
  assert.ok(craft().route!.leg > 4, 'the laps go on');
  for (const target of room['strike']!['targets'].slice(2, 4)) room['strike']!['damage'](target, 1e4, 'blue', room.tick);
  step(escortDuration);
  assert.equal(strike().complete, true);
  assert.equal(strike().theater!.failed, false);
  assert.ok(convoy()[0] > 0 && convoy()[0] < 100);
  assert.deepEqual(convoy().slice(1), convoyEnd);
  assert.ok(craft().position[1] > 40);
  send('pilot', { v, type: 'flight', seq: seq(), generation: craft().generation,
    command: { ...neutralFlight(craft().throttle), roll: 0.4 } });
  step();
  assert.equal(craft().headingHold, false);
  action('pilot', 'hold');
  step();
  assert.equal(craft().headingHold, true);
  send('pilot', { v, type: 'flight', seq: seq(), generation: craft().generation,
    command: { ...neutralFlight(craft().throttle), roll: 0.4 } });
  step();
  assert.equal(craft().headingHold, false);
});

test('the gunship can fly any mission its stations support', () => {
  const problem = (preset: Parameters<typeof plan>[0], activity: Parameters<typeof plan>[1]) => planProblem(plan(preset, activity), 'sandbox');
  assert.equal(problem('fortress', 'escort'), undefined);
  assert.equal(problem('fortress', 'crew'), undefined, 'the gunship has a gunner station');
  assert.equal(problem('shared', 'escort'), undefined, 'any armed aircraft can escort');
  assert.match(problem('fortress', 'defense')!, /needs a bomb mount/);
});

test('a burst cannon launch fires from the pose the gunner was shown, like the held turret', () => {
  const { room, craft, strike, send, claimPilot, step, action, seq } = escort();
  claimPilot();
  const shown = new Map<number, { position: Vec3; orientation: [number, number, number, number] }>();
  for (let i = 0; i < 20; i++) {
    step();
    const { position, orientation } = craft();
    shown.set(room.tick, { position: [...position], orientation: [...orientation] });
  }
  action('gunner', 'cycle');
  assert.equal(craft().crew?.weapon, 'burst');
  const view = room.tick - 6;
  send('gunner', { v, type: 'aim', generation: craft().generation, seq: seq(), command: { yaw: 0, pitch: -0.5 }, view });
  action('gunner', 'launch');
  const shot = strike().events.find((event) => event.kind === 'burst')!;
  assert.ok(shot, 'the burst cannon fired');
  const mount = aircraftDefinitions.fortress.aimMount;
  const pose = shown.get(view)!;
  const pivot = rotateVector(pose.orientation, ...mount.position);
  const distance = Math.hypot(...shot.position.map((value, axis) => value - pose.position[axis] - pivot[axis]));
  assert.ok(Math.abs(distance - Math.hypot(mount.muzzle, mount.muzzleOffset)) < 0.01,
    `the burst left the shown muzzle, ${distance.toFixed(2)} m from the shown pivot`);
});

test('a trigger message without a view tick keeps the gunner\'s rewind for the first round', () => {
  const { room, craft, strike, send, claimPilot, step, seq } = escort();
  claimPilot();
  step(20);
  const command = { yaw: 0, pitch: -0.5 };
  const view = room.tick - 6;
  send('gunner', { v, type: 'aim', generation: craft().generation, seq: seq(), command, view });
  send('gunner', { v, type: 'aim', generation: craft().generation, seq: seq(), command, fire: true });
  step();
  const shot = strike().events.find((event) => event.kind === 'gun' && event.station === 'observer');
  assert.ok(shot, 'the turret fired');
  assert.equal(shot.fired, view);
});
