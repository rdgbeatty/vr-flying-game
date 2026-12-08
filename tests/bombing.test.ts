import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Terrain } from '../src/shared/terrain/index.ts';
import { STEP } from '../src/shared/flight.ts';
import type { Vec3 } from '../src/shared/flight-math.ts';
import { bombFlight, bombHeight, bombLanding } from '../src/shared/weapons.ts';

// Pilot bombs keep the aircraft's velocity and fall under gravity (ADR 62).
const flat = new Terrain({ extent: 4096, seaLevel: 0, elevation: () => 0 });
const degrees = (radians: number) => radians * 180 / Math.PI;
/** Angle below the horizon from the release point to the impact. */
const depression = (from: Vec3, to: Vec3) => degrees(Math.atan2(from[1] - to[1], Math.hypot(to[0] - from[0], to[2] - from[2])));

test('bombs step once per simulation tick', () => {
  assert.equal(bombFlight.step, STEP);
});

test('a level drop carries the aircraft speed for the whole fall', () => {
  const from: Vec3 = [0, 100, 0];
  const { to, ticks } = bombLanding(from, [0, 0, -70], flat);
  const seconds = Math.sqrt(2 * 100 / bombFlight.gravity);
  assert.ok(Math.abs(ticks * STEP - seconds) <= STEP, `${ticks} ticks`);
  assert.ok(Math.abs(-to[2] - 70 * seconds) < 0.5, `lands ${-to[2]} m ahead`);
  assert.ok(Math.abs(to[1]) < 1e-6);
  assert.equal(to[0], 0);
});

test('in a 30–40° dive from 100 m or lower the impact point sits within 4° below the flight path', () => {
  for (const dive of [30, 40]) for (const height of [60, 100]) for (const speed of [70, 80]) {
    const pitch = dive * Math.PI / 180;
    const from: Vec3 = [0, height, 0];
    const { to } = bombLanding(from, [0, -speed * Math.sin(pitch), -speed * Math.cos(pitch)], flat);
    const below = depression(from, to) - dive;
    // The Bulwark pilot sees about 3° below the line of sight over the objective strip (ADR 55, ADR 62).
    assert.ok(below > 0 && below < 4, `${dive}° from ${height} m at ${speed} m/s: ${below.toFixed(1)}° below the flight path`);
  }
});

test('a level drop from 100 m lands under the nose, out of the forward view', () => {
  const from: Vec3 = [0, 100, 0];
  assert.ok(depression(from, bombLanding(from, [0, 0, -70], flat).to) > 8);
});

test('a hovering drop falls straight down', () => {
  const { to } = bombLanding([10, 40, 20], [0, 0, 0], flat);
  assert.deepEqual([to[0], to[2]], [10, 20]);
});

test('the client rebuilds the fall from the drop\'s ends and flight time', () => {
  const from: Vec3 = [0, 120, 0], velocity: Vec3 = [5, -20, -60];
  const { to, ticks } = bombLanding(from, velocity, flat);
  const seconds = ticks * STEP;
  assert.ok(Math.abs(bombHeight(from, to, seconds, 0) - from[1]) < 1e-9);
  assert.ok(Math.abs(bombHeight(from, to, seconds, seconds) - to[1]) < 1e-9);
  // Partway, it matches the true fall closely: the impact is the first contact inside the last tick.
  const t = seconds / 2;
  const actual = from[1] + velocity[1] * t - 0.5 * bombFlight.gravity * t * t;
  assert.ok(Math.abs(bombHeight(from, to, seconds, t) - actual) < 1, `${bombHeight(from, to, seconds, t)} against ${actual}`);
});

test('a bomb released too high to land within the fall limit still lands on the ground', () => {
  const { to, ticks } = bombLanding([0, 2000, 0], [0, 0, -50], flat);
  assert.equal(ticks, bombFlight.maxTicks);
  assert.equal(to[1], 0);
});
