import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Quaternion, Vector3 } from '@iwsdk/core';
import { training } from './rooms.ts';
import { wrapAngle } from '../src/shared/aircraft.ts';
import { clamp } from '../src/shared/flight.ts';
import { PROTOCOL_VERSION as v, readClientMessage, type AimCommand } from '../src/shared/protocol.ts';
import { rangeTargets } from '../src/shared/missions/range.ts';
import { stickSteering, stickTilt } from '../src/client/stick-tilt.ts';

// The glide stick ([ADR 63](../docs/adr/63-gunner-tools.md)): holding it selects the glide bomb, its trigger launches at
// the turret's lock, and tilting it steers the bomb. In VR the tool in hand is the weapon, so A/X no longer cycles.

const xAxis = new Vector3(1, 0, 0);
const yAxis = new Vector3(0, 1, 0);
const zAxis = new Vector3(0, 0, -1);
/** A stick that started at `neutral` and has since turned by `angle` about its own `axis`. */
const turned = (neutral: Quaternion, axis: Vector3, angle: number) =>
  neutral.clone().multiply(new Quaternion().setFromAxisAngle(axis, angle));

test('the glide stick steers by its tilt from launch, in its own frame, with a dead zone and full deflection', () => {
  // However the hand held it at launch: here pointing down, left and rolled.
  const neutral = new Quaternion().setFromAxisAngle(new Vector3(0.3, 0.8, -0.5).normalize(), 1.1);
  const out: AimCommand = { yaw: 0, pitch: 0 };
  assert.deepEqual(stickSteering(neutral, neutral, 1, out), { yaw: 0, pitch: 0 });
  assert.deepEqual(stickSteering(neutral, turned(neutral, xAxis, 0.03), 1, out), { yaw: 0, pitch: 0 }, 'a steady hand flies straight');
  stickSteering(neutral, turned(neutral, xAxis, -0.25), 1, out);
  assert.ok(out.pitch < -0.4 && out.pitch > -0.7 && Math.abs(out.yaw) < 1e-9, 'tipping it down dives');
  assert.equal(stickSteering(neutral, turned(neutral, xAxis, stickTilt + 0.2), 1, out).pitch, 1, 'tipping it up past full climbs');
  assert.ok(stickSteering(neutral, turned(neutral, zAxis, 0.3), 1, out).yaw > 0.4, 'leaning it right turns right');
  assert.ok(stickSteering(neutral, turned(neutral, yAxis, -0.3), 1, out).yaw > 0.4, 'pointing it right turns right');
  assert.ok(stickSteering(neutral, turned(neutral, yAxis, 0.3), 1, out).yaw < -0.4, 'pointing it left turns left');
  assert.ok(stickSteering(neutral, turned(neutral, xAxis, -0.15), 2, out).pitch <
    stickSteering(neutral, turned(neutral, xAxis, -0.15), 1, { yaw: 0, pitch: 0 }).pitch, 'sensitivity scales it');
});

test('aim messages carry the glide stick only as true, and never with a pointed tool', () => {
  const message = (tools: object) => readClientMessage(JSON.stringify({ v, type: 'aim', seq: 1, generation: 0,
    command: { yaw: 0, pitch: 0 }, ...tools }));
  const accepted = message({ stick: true });
  assert.ok(accepted?.type === 'aim' && accepted.stick === true);
  assert.equal(message({ stick: false }), null);
  assert.equal(message({ stick: true, seeker: [5, -20, -30, 0, -600, -800] }), null);
  assert.equal(message({ stick: true, laser: [5, -20, -30, 0, -600, -800] }), null);
});

test('holding the glide stick selects the glide bomb and putting it back returns to the turret; desktop G is untouched', () => {
  const { state, strike, gunner, aim, step } = training();
  aim(1, false, 0, { stick: true });
  step(3);
  assert.equal(state().crew?.weapon, 'glide');
  assert.equal(state().crew?.designation, 'east-1', 'the yoke\'s aim locks for the stick');
  aim(1, true, 0, { stick: true });
  step();
  assert.ok(!strike().events.some((event) => event.kind === 'gun' && event.station === 'observer'), 'the guns are quiet');
  aim(1);
  step();
  assert.equal(state().crew?.weapon, 'turret');
  assert.equal(state().crew?.designation, null);
  // A desktop gunner never sends the stick, so G's choice holds.
  gunner('cycle');
  aim(1);
  step(3);
  assert.equal(state().crew?.weapon, 'glide');
  assert.equal(state().crew?.designation, 'east-1');
});

test('the glide stick launches at the lock, and its tilt flies the bomb onto the target', () => {
  const { state, strike, send, gunner, aim, step, next } = training();
  aim(1, false, 0, { stick: true });
  step(3);
  gunner('launch');
  const launched = strike().glides?.[0];
  assert.ok(launched, 'the stick\'s trigger launches');
  assert.equal(state().crew?.ammo.glide, 2);
  // Letting go of the stick sends no steering, so the bomb flies straight on.
  for (let i = 0; i < 5; i++) {
    send('gunner', { v, type: 'aim', seq: next(), generation: state().generation, glide: launched.id, command: { yaw: 0, pitch: 0 } });
    step();
  }
  assert.equal(strike().glides?.[0].yaw, launched.yaw);
  // The gunner tilts the stick toward the target, from wherever the hand held it at launch.
  const neutral = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.7);
  const command: AimCommand = { yaw: 0, pitch: 0 };
  const [x, , z] = rangeTargets[1].position;
  for (let i = 0; i < 400 && strike().glides; i++) {
    const glide = strike().glides![0];
    const dx = x - glide.position[0], dz = z - glide.position[2];
    const yaw = clamp(wrapAngle(Math.atan2(dx, -dz) - glide.yaw) * 6);
    const pitch = clamp((Math.atan2(1 - glide.position[1], Math.hypot(dx, dz)) - glide.pitch) * 6);
    const stick = turned(turned(neutral, xAxis, pitch * stickTilt), yAxis, -yaw * stickTilt);
    stickSteering(neutral, stick, 1, command);
    send('gunner', { v, type: 'aim', seq: next(), generation: state().generation, glide: glide.id, command: { ...command } });
    step();
  }
  assert.equal(strike().targets[1].health, 0, 'the steered bomb hits east-1');
});
