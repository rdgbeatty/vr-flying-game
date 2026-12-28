import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flyingRoom } from './rooms.ts';
import { aircraftDefinitions } from '../src/shared/aircraft.ts';
import { neutralFlight, STEP } from '../src/shared/flight.ts';
import { rotateVector, type Orientation, type Vec3 } from '../src/shared/flight-math.ts';
import { PROTOCOL_VERSION as v, readClientMessage } from '../src/shared/protocol.ts';
import { maxRewindTicks, PoseHistory } from '../src/server/pose-history.ts';
import { shotFlight } from '../src/shared/weapons.ts';

const flown = (aim: Vec3, velocity: Vec3) => {
  const direction: Vec3 = [0, 0, 0];
  shotFlight(...aim, velocity, direction);
  return direction;
};

// Clients draw aircraft a short buffer behind the server, so guns fire from the pose the player saw (ADR 53).

const near = (actual: readonly number[], expected: readonly number[], message: string) =>
  assert.ok(actual.every((value, axis) => Math.abs(value - expected[axis]) < 1e-6), `${message}: ${actual} vs ${expected}`);

test('pose history interpolates recorded ticks, caps the rewind and falls back to the current pose', () => {
  const history = new PoseHistory();
  const current = { position: [99, 99, 99] as Vec3, velocity: [0, 0, 0] as Vec3, orientation: [0, 0, 0, 1] as Orientation };
  for (let tick = 0; tick <= 20; tick++) history.record(tick, { position: [tick, 0, 0], velocity: [30, 0, 0], orientation: [0, 0, 0, 1] });
  near(history.at(20, 3, current).position, [17, 0, 0], 'whole ticks');
  near(history.at(20, 2.5, current).position, [17.5, 0, 0], 'between ticks');
  near(history.at(20, 100, current).position, [20 - maxRewindTicks, 0, 0], 'capped');
  near(history.at(20, -4, current).position, [20, 0, 0], 'never ahead of the server');
  history.clear();
  assert.equal(history.at(20, 3, current), current);
});

test('the view tick survives message validation', () => {
  const read = (view: unknown) => readClientMessage(JSON.stringify({
    v, type: 'flight', seq: 1, generation: 0, command: neutralFlight(0.5), view,
  }));
  assert.equal((read(41.25) as { view?: number }).view, 41.25);
  assert.equal(read(-1), null);
  assert.equal(read('soon'), null);
});

test('a turning pilot gun fires from the pose the client showed, not the server pose', () => {
  const room = flyingRoom('ABCDE12345', 'shared', 'crew');
  const time = () => room.tick * STEP * 1000;
  room.join('pilot');
  room.handle('pilot', { v, type: 'claim', seat: 'blue/pilot' }, time());
  const shown = new Map<number, { position: Vec3; velocity: Vec3; orientation: Orientation }>();
  let seq = 0;
  const fly = (gun: boolean, view?: number) => room.handle('pilot', {
    v, type: 'flight', seq: ++seq, generation: room.snapshot().aircraft[0].generation,
    command: { ...neutralFlight(0.6), roll: 0.8, pitch: 0.5 }, weapons: { gun, assist: false }, ...(view === undefined ? {} : { view }),
  }, time());
  for (let i = 0; i < 40; i++) {
    fly(false);
    room.step(time() + STEP * 1000);
    const { position, velocity, orientation } = room.snapshot().aircraft[0];
    shown.set(room.tick, { position: [...position], velocity: [...velocity], orientation: [...orientation] });
  }
  const view = room.tick - 5;
  fly(true, view);
  room.step(time() + STEP * 1000);
  const shot = room.snapshot().strike!.events.find((event) => event.kind === 'gun')!;
  assert.ok(shot, 'the gun fired');
  const pose = shown.get(view)!;
  const muzzle = rotateVector(pose.orientation, ...aircraftDefinitions.bulwark.weaponMounts.gun.position);
  near(shot.position, pose.position.map((value, axis) => value + muzzle[axis]), 'fired from the shown muzzle');
  const nose = rotateVector(pose.orientation, 0, 0, -1);
  const direction = shot.end!.map((value, axis) => value - shot.position[axis]);
  const length = Math.hypot(...direction);
  near(direction.map((value) => value / length), flown(nose, pose.velocity),
    'along the shown nose, carrying the shown velocity');
  assert.ok(Math.abs(shot.speed! - shotFlight(...nose, pose.velocity, [0, 0, 0])) < 1e-9);
  assert.equal(shot.fired, view, 'the event names the pose it was fired from');
  const server = room.snapshot().aircraft[0].orientation;
  const serverNose = rotateVector(server, 0, 0, -1);
  assert.ok(Math.acos(nose[0] * serverNose[0] + nose[1] * serverNose[1] + nose[2] * serverNose[2]) > 0.02,
    'the turn moved the server nose well away from the shown one');
});
