import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aircraftDefinitions, archetypes, type Vec3 } from '../src/shared/aircraft.ts';
import { spawnPoints } from '../src/shared/missions/catalog.ts';
import { fixedWing, spawnFixedWing, trimFor } from '../src/shared/fixed-wing.ts';
import { neutralFlight, rotaryWing, spawnFlight, stepFlight, STEP } from '../src/shared/flight.ts';
import {
  bankAngle, clamp, GRAVITY, KNOTS_PER_MPS, orientationFromEuler, radians, rotateVector,
} from '../src/shared/flight-math.ts';
import type { FixedWingState, FlightCommand } from '../src/shared/flight-state.ts';
import { airstrip, liftoffSpeed } from '../src/shared/runway.ts';
import { maps } from '../src/shared/maps.ts';

const trainer = aircraftDefinitions.trainer;
const fixture = (altitude = 600) => spawnFixedWing({
  id: 'blue', archetype: 'trainer' as const, heading: 0, position: [0, altitude, 0] as Vec3,
}, trainer);
const speed = (state: FixedWingState) => Math.hypot(...state.velocity);
const knots = (state: FixedWingState) => speed(state) * KNOTS_PER_MPS;
const pitch = (state: FixedWingState) => Math.asin(rotateVector(state.orientation, 0, 0, -1)[1]);
const energy = (state: FixedWingState) => GRAVITY * state.position[1] + speed(state) ** 2 / 2;

function advance(state: FixedWingState, command: FlightCommand, seconds: number) {
  for (let tick = 0; tick < Math.round(seconds / STEP); tick++) {
    assert.equal(fixedWing(state, command, trainer, STEP), false, 'unexpected ground contact');
  }
}

test('fixed wing spawns in level 85 kt trim in both modes', () => {
  for (const assist of [true, false]) {
    const state = fixture();
    state.assist = assist;
    advance(state, neutralFlight(state.throttle), 20);
    assert.ok(Math.abs(knots(state) - 85) < 0.1);
    assert.ok(Math.abs(state.position[1] - 600) < 0.1);
    assert.ok(state.position[2] < -850);
    assert.equal(state.aero.stall, 'normal');
  }
});

test('a fixed-power pull-up exchanges speed for height and a push-over does the reverse', () => {
  const climb = fixture();
  const descent = fixture();
  climb.assist = descent.assist = false;
  const cruise = neutralFlight(climb.throttle);
  advance(climb, { ...cruise, pitch: 0.3 }, 2);
  advance(descent, { ...cruise, pitch: -0.3 }, 2);
  assert.ok(climb.position[1] > 605 && knots(climb) < 81);
  assert.ok(descent.position[1] < 595 && knots(descent) > 89);
  assert.equal(climb.throttle, descent.throttle);
});

test('idle lowers the nose and settles into a roughly 65 kt, 9:1 glide', () => {
  const state = fixture(1000);
  const initialPitch = pitch(state);
  const idle = neutralFlight(0);
  advance(state, idle, 3);
  assert.ok(pitch(state) < initialPitch - radians(0.7));
  assert.ok(knots(state) < 82 && state.velocity[1] < -0.6);
  let priorEnergy = energy(state);
  for (let tick = 0; tick < 37 / STEP; tick++) {
    fixedWing(state, idle, trainer, STEP);
    assert.ok(energy(state) < priorEnergy + 1e-6);
    priorEnergy = energy(state);
  }
  const [x, y, z] = state.position;
  let accumulatedKnots = 0;
  for (let tick = 0; tick < 25 / STEP; tick++) {
    fixedWing(state, idle, trainer, STEP);
    assert.equal(state.aero.stall, 'normal');
    assert.ok(state.velocity[1] < 0);
    accumulatedKnots += knots(state);
  }
  const ratio = Math.hypot(state.position[0] - x, state.position[2] - z) / (y - state.position[1]);
  assert.ok(Math.abs(accumulatedKnots / (25 / STEP) - 65) < 3);
  assert.ok(Math.abs(ratio - 9) < 1.1, `glide ratio ${ratio}`);
});

test('a near-level deceleration stalls at about 45 kt with a preceding AoA warning', () => {
  const state = fixture();
  state.assist = false;
  const { mass, wingArea, zeroAngleLift, liftSlope } = trainer.aerodynamics;
  let correction = 0;
  let warned = false;
  // Hold near-level flight with a small feedback controller as elevator back pressure increases.
  for (let tick = 0; tick < 30 / STEP && state.aero.stall !== 'stalled'; tick++) {
    const estimatedLevelLift = mass * GRAVITY / (0.5 * 1.225 * speed(state) ** 2 * wingArea);
    const estimatedLevelAoA = (estimatedLevelLift - zeroAngleLift) / liftSlope;
    correction = clamp(correction - state.velocity[1] * STEP * 0.04, -0.2, 0.2);
    const elevator = clamp((estimatedLevelAoA - 0.066) * 2.6 - state.velocity[1] * 0.3 + correction);
    fixedWing(state, { ...neutralFlight(0), pitch: elevator }, trainer, STEP);
    warned ||= state.aero.stall === 'approaching';
  }
  assert.equal(warned, true);
  assert.equal(state.aero.stall, 'stalled');
  assert.ok(state.aero.angleOfAttack >= trainer.aerodynamics.criticalAngle);
  assert.ok(Math.abs(knots(state) - 45) < 2);
  assert.ok(Math.abs(state.velocity[1]) < 0.5 && Math.abs(state.aero.loadFactor - 1) < 0.12);
});

test('an accelerated stall exceeds the 1g stall speed and unloading recovers it', () => {
  const state = fixture();
  state.assist = false;
  const cruise = neutralFlight(state.throttle);
  for (let tick = 0; tick < 1 / STEP && state.aero.stall !== 'stalled'; tick++) {
    fixedWing(state, { ...cruise, pitch: 1 }, trainer, STEP);
  }
  assert.equal(state.aero.stall, 'stalled');
  assert.ok(state.aero.angleOfAttack >= trainer.aerodynamics.criticalAngle);
  assert.ok(knots(state) > 70 && state.aero.loadFactor > 2);
  advance(state, { ...cruise, pitch: -0.15 }, 1);
  assert.ok(state.aero.angleOfAttack < trainer.aerodynamics.criticalAngle);
  assert.equal(state.aero.stall, 'normal');
});

for (const direction of [-1, 1]) {
  test(`Direct performs a continuous ${direction > 0 ? 'right' : 'left'} 360° roll and damps the rate on release`, () => {
    const state = fixture();
    state.assist = false;
    const cruise = neutralFlight(state.throttle);
    let totalBank = 0;
    let inverted = false;
    let previousBank = bankAngle(state.orientation);
    for (let tick = 0; tick < 4 / STEP && -direction * totalBank < 2 * Math.PI; tick++) {
      fixedWing(state, { ...cruise, roll: direction }, trainer, STEP);
      inverted ||= rotateVector(state.orientation, 0, 1, 0)[1] < -0.85;
      const bank = bankAngle(state.orientation);
      const delta = Math.atan2(Math.sin(bank - previousBank), Math.cos(bank - previousBank));
      assert.ok(Math.abs(delta) < radians(10), 'discontinuous bank');
      totalBank += delta;
      previousBank = bank;
      assert.ok(Math.abs(Math.hypot(...state.orientation) - 1) < 1e-10);
    }
    assert.ok(inverted && -direction * totalBank >= 2 * Math.PI);
    assert.ok(rotateVector(state.orientation, 0, 1, 0)[1] > 0.8);
    advance(state, cruise, 1);
    assert.ok(Math.abs(state.angularVelocity[2]) < 0.12);
  });
}

test('Assist limits bank and levels its wings on release', () => {
  const state = fixture();
  const cruise = neutralFlight(state.throttle);
  for (let tick = 0; tick < 3 / STEP; tick++) {
    fixedWing(state, { ...cruise, roll: 1 }, trainer, STEP);
    assert.ok(Math.abs(bankAngle(state.orientation)) < trainer.bankLimit + radians(2));
  }
  assert.ok(bankAngle(state.orientation) < -radians(20));
  assert.ok(rotateVector(state.orientation, 0, 0, -1)[0] > 0.18);
  advance(state, cruise, 3);
  assert.ok(Math.abs(bankAngle(state.orientation)) < radians(2));
});

test('a power-off runway approach can flare, touch down and roll to a stop', () => {
  const state = fixture(30);
  const gamma = -Math.atan(1 / 9);
  const approachSpeed = 65 / KNOTS_PER_MPS;
  state.position[2] = 365;
  state.velocity = [0, approachSpeed * Math.sin(gamma), -approachSpeed * Math.cos(gamma)];
  state.orientation = orientationFromEuler(gamma + radians(6.2), 0, 0);
  state.assist = false;
  state.power = 0;
  for (let tick = 0; tick < 35 / STEP && !state.aero.onRunway; tick++) {
    const flare = state.position[1] < 5;
    assert.equal(fixedWing(state, { ...neutralFlight(0), pitch: flare ? 0.10 : 0 }, trainer, STEP), false);
  }
  assert.equal(state.aero.onRunway, true);
  assert.equal(state.position[1], airstrip.surface + trainer.aerodynamics.gearHeight);
  assert.ok(speed(state) > 20);
  const touchdownZ = state.position[2];
  advance(state, neutralFlight(0), 25);
  assert.equal(speed(state), 0);
  assert.ok(state.position[2] < touchdownZ - 40 && state.position[2] > airstrip.z - airstrip.length / 2);
  assert.equal(state.velocity[1], 0);
});

test('hard and off-runway contact request a reset', () => {
  for (const [x, sink] of [[0, -7], [22, -1.6]]) {
    const state = fixture(airstrip.surface + trainer.aerodynamics.gearHeight + 0.02);
    state.position[0] = x;
    state.velocity = [0, sink, -29];
    state.orientation = orientationFromEuler(radians(7), 0, 0);
    assert.equal(fixedWing(state, neutralFlight(0), trainer, STEP), true);
    assert.equal(state.aero.onRunway, false);
  }
});

test('all fixed-wing airframes climb away from a standing start on both island runways', () => {
  for (const archetype of archetypes) {
    const definition = aircraftDefinitions[archetype];
    if (definition.model !== 'fixed-wing') continue;
    for (const { label, runway, terrain } of Object.values(maps)) {
      const heading = label === 'Starter Island' ? Math.PI : 0;
      const z = runway.z + Math.cos(heading) * (runway.length / 2 - 30);
      const height = runway.surface + definition.aerodynamics.gearHeight;
      const state = spawnFixedWing({ id: archetype, archetype, heading, position: [runway.x, height, z] }, definition);
      state.orientation = orientationFromEuler(0, heading, 0);
      state.velocity = [0, 0, 0];
      state.power = 0;
      state.aero.onRunway = true;
      const context = `${archetype} on ${label}`;
      for (let tick = 0; tick < 36 / STEP; tick++) {
        assert.equal(stepFlight(state, neutralFlight(1), definition, STEP, runway, terrain), false, context);
      }
      assert.equal(state.aero.onRunway, false, context);
      assert.ok(state.position[1] > height + 35, context);
    }
  }
});

test('each fixed-wing airframe rotates smoothly and clears Ridge Strip before the end', () => {
  const { servicePoints, terrain } = maps['hollow-coast'];
  const ridge = servicePoints.find(point => point.label === 'Ridge Strip');
  assert.ok(ridge?.kind === 'runway');
  const { runway } = ridge;
  assert.equal(runway.length, 620);
  const threshold = runway.z + runway.length / 2 - 2;
  const departureEnd = runway.z - runway.length / 2;
  const cases = [
    { name: 'automatic rotation', assist: true, pull: 0 },
    { name: 'assisted stick rotation', assist: true, pull: 1 },
    { name: 'direct stick rotation', assist: false, pull: 1 },
  ];

  for (const archetype of archetypes) {
    const definition = aircraftDefinitions[archetype];
    if (definition.model !== 'fixed-wing') continue;
    const gearHeight = runway.surface + definition.aerodynamics.gearHeight;
    for (const { name, assist, pull } of cases) {
      const context: string = `${definition.name}, ${name}`;
      // The catalog mass is the mission flight mass. Ammunition counts do not change it.
      const state = spawnFixedWing({ id: archetype, archetype, heading: 0, position: [runway.x, gearHeight, threshold] }, definition);
      state.orientation = orientationFromEuler(0, 0, 0);
      state.velocity = [0, 0, 0];
      state.power = 0;
      state.assist = assist;
      state.aero.onRunway = true;
      const command = { ...neutralFlight(1), pitch: pull };
      const recentClimbRates = [0];
      let lifted = false;
      let cleared = false;
      let previousPitch = 0;
      for (let tick = 0; tick < 40 / STEP; tick++) {
        assert.equal(stepFlight(state, command, definition, STEP, runway, terrain), false, context);
        const currentPitch = pitch(state);
        assert.ok(Math.abs(currentPitch - previousPitch) / STEP < radians(6), `${context}: pitch rate`);
        previousPitch = currentPitch;
        for (const climbRate of recentClimbRates) {
          assert.ok(Math.abs(state.velocity[1] - climbRate) < 3, `${context}: climb rate changed abruptly`);
        }
        recentClimbRates.push(state.velocity[1]);
        if (recentClimbRates.length > Math.ceil(0.25 / STEP)) recentClimbRates.shift();
        if (!lifted && !state.aero.onRunway) {
          assert.equal(state.position[1], gearHeight, `${context}: lift-off raises the gear pose abruptly`);
          assert.equal(state.velocity[1], 0, `${context}: lift-off injects vertical velocity`);
          lifted = true;
        }
        if (lifted) assert.equal(state.aero.onRunway, false, `${context}: touched back down`);
        const height = state.position[1] - runway.surface;
        if (!cleared && height >= 15) {
          assert.ok(state.position[2] > departureEnd, `${context}: ran out of runway before reaching 15 m`);
          cleared = true;
        }
        if (height >= 30) break;
      }
      assert.ok(lifted && cleared && state.position[1] - runway.surface >= 30, context);
    }
  }
});

test('a hands-off ASSIST departure climbs past 100 m without sinking or slowing toward a stall', () => {
  const { servicePoints, terrain } = maps['hollow-coast'];
  const ridge = servicePoints.find(point => point.label === 'Ridge Strip');
  assert.ok(ridge?.kind === 'runway');
  const { runway } = ridge;
  for (const archetype of archetypes) {
    const definition = aircraftDefinitions[archetype];
    if (definition.model !== 'fixed-wing') continue;
    // The south threshold departs toward ground that rises 34 m above the runway within 400 m of its end.
    const state = spawnFixedWing({ id: archetype, archetype, heading: 0,
      position: [runway.x, runway.surface + definition.aerodynamics.gearHeight, runway.z + runway.length / 2 - 2] }, definition);
    state.orientation = orientationFromEuler(0, 0, 0);
    state.velocity = [0, 0, 0];
    state.power = 0;
    state.aero.onRunway = true;
    const command = neutralFlight(1);
    let lifted = false, peak = 0, maxPitch = 0, minSpeed = Infinity;
    for (let tick = 0; tick < 60 / STEP; tick++) {
      assert.equal(stepFlight(state, command, definition, STEP, runway, terrain), false, archetype);
      if (!state.aero.onRunway) lifted = true;
      if (!lifted) continue;
      const height = state.position[1] - runway.surface;
      peak = Math.max(peak, height);
      assert.ok(peak - height < 2, `${archetype}: sank ${(peak - height).toFixed(1)} m in the climb-out`);
      maxPitch = Math.max(maxPitch, pitch(state));
      minSpeed = Math.min(minSpeed, speed(state));
      if (height >= 100) break;
    }
    assert.ok(peak >= 100, `${archetype}: reached ${peak.toFixed(0)} m`);
    assert.ok(maxPitch < radians(22), `${archetype}: pitched to ${(maxPitch * 180 / Math.PI).toFixed(1)} degrees`);
    assert.ok(minSpeed > liftoffSpeed(definition.aerodynamics), `${archetype}: slowed to ${minSpeed.toFixed(1)} m/s`);
  }
});

test('a low full-throttle departure ends the takeoff limits once it passes cruise speed', () => {
  const { servicePoints, terrain } = maps['hollow-coast'];
  const field = servicePoints.find(point => point.label === 'North Field');
  assert.ok(field?.kind === 'runway');
  const { runway } = field;
  for (const archetype of archetypes) {
    const definition = aircraftDefinitions[archetype];
    if (definition.model !== 'fixed-wing') continue;
    const state = spawnFixedWing({ id: archetype, archetype, heading: 0,
      position: [runway.x, runway.surface + definition.aerodynamics.gearHeight, runway.z + runway.length / 2 - 2] }, definition);
    state.orientation = orientationFromEuler(0, 0, 0);
    state.velocity = [0, 0, 0];
    state.power = 0;
    state.aero.onRunway = true;
    const command = neutralFlight(1);
    let released = -1;
    // Level off 25 m above the field, over the sea beyond North Field, and stay there at full throttle.
    for (let tick = 0; tick < 60 / STEP && released < 0; tick++) {
      const height = state.position[1] - runway.surface;
      command.pitch = height < 20 && tick * STEP < 25 ? 0 : clamp(-0.08 * (height - 25) - 0.1 * state.velocity[1]);
      assert.equal(stepFlight(state, command, definition, STEP, runway, terrain), false, archetype);
      if (!state.aero.onRunway && state.takeoff === undefined) released = tick * STEP;
    }
    assert.ok(released > 0, `${archetype}: the takeoff limits never ended`);
    assert.ok(speed(state) < definition.aerodynamics.cruiseSpeed + 8, archetype);
    assert.ok(state.position[1] - runway.surface < 100, archetype);
  }
});

test('each fixed-wing airframe stops from an approach-speed touchdown within 300 m', () => {
  const { servicePoints, terrain } = maps['hollow-coast'];
  const ridge = servicePoints.find(point => point.label === 'Ridge Strip');
  assert.ok(ridge?.kind === 'runway');
  const { runway } = ridge;
  for (const archetype of archetypes) {
    const definition = aircraftDefinitions[archetype];
    if (definition.model !== 'fixed-wing') continue;
    const height = runway.surface + definition.aerodynamics.gearHeight;
    const state = spawnFixedWing({ id: archetype, archetype, heading: 0,
      position: [runway.x, height + 0.03, runway.z + runway.length / 2 - 2] }, definition);
    state.orientation = orientationFromEuler(radians(7), 0, 0);
    state.velocity = [0, -1.25, -trimFor(definition.aerodynamics).glideSpeed];
    state.power = 0;
    const idle = neutralFlight(0);
    assert.equal(stepFlight(state, idle, definition, STEP, runway, terrain), false, archetype);
    assert.equal(state.aero.onRunway, true, archetype);
    const touchdownZ = state.position[2];
    const touchdownSpeed = speed(state);
    assert.equal(stepFlight(state, idle, definition, STEP, runway, terrain), false, archetype);
    const initialDeceleration = (touchdownSpeed - speed(state)) / STEP;
    for (let tick = 1; tick < 1.5 / STEP; tick++) {
      assert.equal(stepFlight(state, idle, definition, STEP, runway, terrain), false, archetype);
    }
    const speedAfterRamp = speed(state);
    assert.equal(stepFlight(state, idle, definition, STEP, runway, terrain), false, archetype);
    assert.ok((speedAfterRamp - speed(state)) / STEP > initialDeceleration + 0.25 * GRAVITY, archetype);
    for (let tick = 0; tick < 20 / STEP && speed(state) > 0; tick++) {
      assert.equal(stepFlight(state, idle, definition, STEP, runway, terrain), false, archetype);
    }
    assert.equal(speed(state), 0, archetype);
    assert.ok(touchdownZ - state.position[2] <= 300, archetype);
  }
});

test('rotary wing still hovers at half collective, climbs, descends, yaws and translates', () => {
  const config = aircraftDefinitions.helicopter;
  const spawn = { id: 'blue', archetype: 'helicopter' as const, position: spawnPoints('flight', ['helicopter'])[0], heading: 0 };
  const state = spawnFlight(spawn, config);
  assert.equal(state.model, 'rotary-wing');
  const hover = neutralFlight(0.5);
  function fly(command: FlightCommand, seconds: number) {
    if (state.model !== 'rotary-wing') return assert.fail('expected rotary-wing state');
    for (let tick = 0; tick < Math.round(seconds / STEP); tick++) rotaryWing(state, command, config, STEP);
  }
  fly(hover, 10);
  assert.deepEqual(state.position, spawn.position);
  fly({ ...hover, throttle: 0.75 }, 3);
  assert.ok(state.position[1] > spawn.position[1] + 12);
  const climbed = state.position[1];
  fly({ ...hover, throttle: 0.25, yaw: 1 }, 3);
  assert.ok(state.position[1] < climbed - 12 && state.heading < -2);
  assert.equal(state.position[0], spawn.position[0]);
  assert.equal(state.position[2], spawn.position[2]);
  fly({ ...hover, pitch: -1, roll: 0.6 }, 2);
  assert.ok(Math.hypot(state.position[0] - spawn.position[0], state.position[2] - spawn.position[2]) > 28);
  fly(hover, 5);
  assert.ok(Math.hypot(...state.velocity) < 0.01);
  assert.ok(Math.abs(state.bank) < 0.001 && Math.abs(state.pitch) < 0.001);
});
