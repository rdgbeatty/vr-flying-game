import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  aircraftDefinitions, archetypes, type Archetype, type FixedWingDefinition, type Vec3,
} from '../src/shared/aircraft.ts';
import { spawnPoints } from '../src/shared/missions/catalog.ts';
import { fixedWing, spawnFixedWing, trimFor } from '../src/shared/fixed-wing.ts';
import { expoCurve, neutralFlight, rotaryWing, spawnFlight, stepFlight, STEP } from '../src/shared/flight.ts';
import {
  bankAngle, clamp, GRAVITY, KNOTS_PER_MPS, orientationFromEuler, radians, rotateVector,
} from '../src/shared/flight-math.ts';
import type { FixedWingState, FlightCommand } from '../src/shared/flight-state.ts';
import { airstrip, liftoffSpeed } from '../src/shared/runway.ts';
import { maps } from '../src/shared/maps.ts';

const trainer = aircraftDefinitions.trainer;
/** A Trainer in level cruise, in Assist unless a test turns it off. Fixed-wing aircraft spawn in Direct. */
const fixture = (altitude = 600) => ({ ...spawnFixedWing({
  id: 'blue', archetype: 'trainer' as const, heading: 0, position: [0, altitude, 0] as Vec3,
}, trainer), assist: true });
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

test('at idle in Direct the airplane slows nearly level, then settles into a roughly 65 kt, 9:1 glide', () => {
  const state = fixture(1000);
  state.assist = false;
  const idle = neutralFlight(0);
  advance(state, idle, 3);
  assert.ok(knots(state) < 83.5, `${knots(state).toFixed(1)} kt after 3 s`);
  assert.ok(Math.abs(state.velocity[1]) < 0.06 * speed(state), `vertical speed ${state.velocity[1].toFixed(2)} m/s`);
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
      state.assist = true;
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
    state.assist = true;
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
    state.assist = true;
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

// Fixed-wing handling (ADR 72). Body roll rate is positive for a left roll; a positive bank is a left bank.
type FixedWingArchetype = { [K in Archetype]: typeof aircraftDefinitions[K] extends FixedWingDefinition ? K : never }[Archetype];
const fixedWingTypes = archetypes.filter(archetype =>
  aircraftDefinitions[archetype].model === 'fixed-wing') as FixedWingArchetype[];
const definitionOf = (archetype: FixedWingArchetype) => aircraftDefinitions[archetype] as FixedWingDefinition;
const degrees = (value: number) => value * 180 / Math.PI;
const stallSpeed = (archetype: FixedWingArchetype) => trimFor(definitionOf(archetype).aerodynamics).stallSpeed;
const bankOf = (state: FixedWingState) => {
  const right = rotateVector(state.orientation, 1, 0, 0), up = rotateVector(state.orientation, 0, 1, 0);
  return Math.atan2(right[1], up[1]);
};

/** Level 1 g flight at the given airspeed and bank. */
function level(archetype: FixedWingArchetype, knotsValue: number, assist: boolean, bank = 0): FixedWingState {
  const definition = definitionOf(archetype);
  const c = definition.aerodynamics;
  const state = spawnFixedWing({ id: archetype, archetype, heading: 0, position: [0, 3000, 0] }, definition);
  const v = knotsValue / KNOTS_PER_MPS, qS = 0.5 * 1.225 * v * v * c.wingArea;
  const cl = c.mass * GRAVITY / (qS * Math.cos(bank));
  state.velocity = [0, 0, -v];
  orientationFromEuler((cl - c.zeroAngleLift) / c.liftSlope * Math.cos(bank), 0, bank, state.orientation);
  state.power = state.throttle = Math.min(1, qS * (c.parasiteDrag + c.inducedDrag * cl * cl) / c.maxThrust);
  state.assist = assist;
  return state;
}

const fullPower = (state: FixedWingState) => {
  state.power = state.throttle = 1;
  return state;
};

/** Fly for a time with a fixed or scripted command, calling `each` after every step. */
function fly(state: FixedWingState, archetype: FixedWingArchetype, command: FlightCommand | ((t: number) => FlightCommand),
  seconds: number, each?: (t: number) => void) {
  const definition = definitionOf(archetype);
  for (let tick = 0; tick < Math.round(seconds / STEP); tick++) {
    const t = tick * STEP;
    assert.equal(fixedWing(state, typeof command === 'function' ? command(t) : command, definition, STEP), false,
      `${archetype} touched the ground`);
    each?.(t + STEP);
  }
}

/** The peak full-aileron roll rate in Direct from level flight, and the time to 63% of it. */
function directRoll(archetype: FixedWingArchetype, knotsValue: number) {
  const state = level(archetype, knotsValue, false);
  const rates: number[] = [];
  fly(state, archetype, { ...neutralFlight(state.throttle), roll: 1 }, 2, () => rates.push(-state.angularVelocity[2]));
  const peak = Math.max(...rates);
  return { peak, rise: (rates.findIndex(rate => rate >= 0.63 * peak) + 1) * STEP };
}

test('a Direct roll at high AoA does not snap the nose sideways', () => {
  const state = fullPower(level('swift', 100, false));
  const pull = { ...neutralFlight(1), pitch: 0.8 };
  fly(state, 'swift', pull, 1.2);
  const startAlpha = state.aero.angleOfAttack;
  let sideslip = 0, alphaChange = 0;
  fly(state, 'swift', t => ({ ...pull, roll: t < 0.8 ? 1 : 0 }), 1.6, () => {
    sideslip = Math.max(sideslip, Math.abs(state.aero.sideslip));
    alphaChange = Math.max(alphaChange, Math.abs(state.aero.angleOfAttack - startAlpha));
  });
  assert.ok(degrees(sideslip) < 3, `sideslip ${degrees(sideslip).toFixed(1)}°`);
  assert.ok(degrees(alphaChange) <= 3, `AoA change ${degrees(alphaChange).toFixed(1)}°`);
});

test('each airframe rolls at its own rate, which grows with airspeed only up to cruise speed', () => {
  for (const archetype of fixedWingTypes) {
    const { maxRollRate, cruiseSpeed } = definitionOf(archetype).aerodynamics;
    const cruiseKnots = cruiseSpeed * KNOTS_PER_MPS;
    for (const factor of [1, 1.5]) {
      const { peak } = directRoll(archetype, factor * cruiseKnots);
      assert.ok(Math.abs(peak / maxRollRate - 1) <= 0.05,
        `${archetype} at ${factor}× cruise: ${degrees(peak).toFixed(0)}°/s`);
    }
    const slow = 1.3 * stallSpeed(archetype);
    const { peak } = directRoll(archetype, slow * KNOTS_PER_MPS);
    const expected = maxRollRate * slow / cruiseSpeed;
    assert.ok(Math.abs(peak / expected - 1) <= 0.15,
      `${archetype} at 1.3× stall: ${degrees(peak).toFixed(0)}°/s against ${degrees(expected).toFixed(0)}°/s`);
  }
});

test('the heavier airframes are slower to start and stop rolling', () => {
  const limits: Record<FixedWingArchetype, [number, number]> = {
    trainer: [0, 0.20], swift: [0, 0.23], bulwark: [0.24, 0.30], fortress: [0.30, 0.37], bomber: [0.39, 0.47],
  };
  for (const archetype of fixedWingTypes) {
    const { rise } = directRoll(archetype, definitionOf(archetype).aerodynamics.cruiseSpeed * KNOTS_PER_MPS);
    const [low, high] = limits[archetype];
    assert.ok(rise >= low - 1e-9 && rise <= high + 1e-9, `${archetype} reaches 63% in ${rise.toFixed(2)} s`);
  }
});

test('the ailerons soften near the stall', () => {
  const pulled = fullPower(level('swift', 90, false));
  fly(pulled, 'swift', { ...neutralFlight(1), pitch: 1 }, 1.5);
  assert.ok(degrees(pulled.aero.angleOfAttack) >= 15, `AoA ${degrees(pulled.aero.angleOfAttack).toFixed(1)}°`);
  let stalledPeak = 0;
  fly(pulled, 'swift', { ...neutralFlight(1), pitch: 1, roll: 1 }, 1.2, () => {
    stalledPeak = Math.max(stalledPeak, Math.abs(pulled.angularVelocity[2]));
  });
  const unloaded = fullPower(level('swift', 90, false));
  let peak = 0;
  fly(unloaded, 'swift', { ...neutralFlight(1), roll: 1 }, 1.2, () => {
    peak = Math.max(peak, Math.abs(unloaded.angularVelocity[2]));
  });
  assert.ok(stalledPeak <= 0.65 * peak, `${(100 * stalledPeak / peak).toFixed(0)}% of a 1 g roll`);
});

test('sideslip from the right raises the right wing', () => {
  const state = level('swift', 100, false);
  const [, , vz] = state.velocity;
  state.velocity = [-vz * Math.sin(radians(5)), 0, vz * Math.cos(radians(5))];
  fixedWing(state, { ...neutralFlight(state.throttle), yaw: 1 }, definitionOf('swift'), STEP);
  assert.ok(state.aero.sideslip > 0);
  assert.ok(state.angularVelocity[2] > 0, `roll rate ${state.angularVelocity[2]}`);
});

test('the automatic rudder holds the ball in the middle, and manual rudder still slips', () => {
  for (const archetype of fixedWingTypes) {
    const state = fullPower(level(archetype, definitionOf(archetype).aerodynamics.cruiseSpeed * KNOTS_PER_MPS, false));
    let sideslip = 0;
    fly(state, archetype, { ...neutralFlight(1), roll: 1, pitch: 0.7 }, 3, () => {
      sideslip = Math.max(sideslip, Math.abs(state.aero.sideslip));
    });
    assert.ok(degrees(sideslip) < 3, `${archetype} rolling turn: ${degrees(sideslip).toFixed(1)}°`);
  }
  const pulse = level('swift', 130, false);
  let opposite = 0;
  fly(pulse, 'swift', t => ({ ...neutralFlight(pulse.throttle), yaw: t < 0.5 ? 1 : 0 }), 5, t => {
    if (t > 0.5) opposite = Math.max(opposite, pulse.aero.sideslip);
  });
  assert.ok(degrees(opposite) <= 1.5, `opposite sideslip ${degrees(opposite).toFixed(1)}°`);

  const slip = level('swift', 100, false);
  let manual = 0;
  fly(slip, 'swift', { ...neutralFlight(slip.throttle), yaw: 1 }, 2, () => {
    manual = Math.max(manual, Math.abs(slip.aero.sideslip));
  });
  assert.ok(degrees(manual) >= 15, `manual sideslip ${degrees(manual).toFixed(1)}°`);
});

test('Assist does not roll through a loop or fight a climbing turn', () => {
  const loop = fullPower(level('swift', 160, true));
  let loopRoll = 0;
  fly(loop, 'swift', { ...neutralFlight(1), pitch: 1 }, 4, () => {
    loopRoll = Math.max(loopRoll, Math.abs(loop.angularVelocity[2]));
  });
  assert.ok(degrees(loopRoll) < 5, `loop roll ${degrees(loopRoll).toFixed(1)}°/s`);

  const turn = fullPower(level('swift', 130, true));
  let leftRoll = 0;
  fly(turn, 'swift', { ...neutralFlight(1), roll: 1, pitch: 1 }, 6, t => {
    if (t > 0.5) leftRoll = Math.max(leftRoll, turn.angularVelocity[2]);
  });
  assert.ok(degrees(leftRoll) <= 25, `left roll ${degrees(leftRoll).toFixed(1)}°/s`);
});

test('Assist captures its bank limit in the same time at every airspeed and levels on release', () => {
  for (const archetype of fixedWingTypes) {
    const { bankLimit, aerodynamics: { cruiseSpeed } } = definitionOf(archetype);
    const captures: number[] = [];
    for (const factor of [1, 1.5]) {
      const context = `${archetype} at ${factor}× cruise`;
      const state = level(archetype, factor * cruiseSpeed * KNOTS_PER_MPS, true);
      let capture = Infinity, peak = 0;
      fly(state, archetype, { ...neutralFlight(state.throttle), roll: 1 }, 3, t => {
        const bank = -bankOf(state);
        if (bank >= 0.9 * bankLimit) capture = Math.min(capture, t);
        peak = Math.max(peak, bank);
      });
      assert.ok(Number.isFinite(capture), `${context} never reached its bank limit`);
      assert.ok(degrees(peak - bankLimit) <= 2, `${context} overshoots by ${degrees(peak - bankLimit).toFixed(1)}°`);
      captures.push(capture);
      fly(state, archetype, neutralFlight(state.throttle), 1.2);
      assert.ok(degrees(Math.abs(bankOf(state))) < 2, `${context} is ${degrees(bankOf(state)).toFixed(1)}° from level`);
    }
    assert.ok(Math.max(...captures) <= 1.15 * Math.min(...captures),
      `${archetype} captures in ${captures.map(t => t.toFixed(2)).join(' and ')} s`);
  }
});

{
  const assist = false;
  const mode = 'Direct';
  test(`auto-trim in ${mode} relieves the stick after a level-off and holds the new speed`, () => {
    const state = fullPower(level('swift', 130, assist));
    fly(state, 'swift', neutralFlight(1), 30);
    const h0 = state.position[1] + 60;
    let throttle = 1, integral = 0, stickSum = 0, stickSamples = 0, stick = 0;
    fly(state, 'swift', () => ({ ...neutralFlight(throttle), pitch: stick }), 40, t => {
      const knotsNow = knots(state), vy = state.velocity[1];
      stick = clamp((clamp((h0 - state.position[1]) * 0.25, -15, 15) - vy) * 0.035 - state.angularVelocity[0] * 0.25);
      if (knotsNow > 155 || throttle < 1) {
        integral = clamp(integral + (160 - knotsNow) * 0.0006);
        throttle = clamp(0.45 + (160 - knotsNow) * 0.03 + integral, 0, 1);
      }
      if (t > 25) {
        stickSum += Math.abs(stick);
        stickSamples++;
      }
    });
    const meanStick = stickSum / stickSamples;
    assert.ok(meanStick < 0.015, `mean stick ${meanStick.toFixed(4)}`);
    const height = state.position[1];
    fly(state, 'swift', neutralFlight(throttle), 30);
    assert.ok(Math.abs(knots(state) - 160) <= 8, `hands-off ${knots(state).toFixed(1)} kt`);
    assert.ok(Math.abs(state.position[1] - height) <= 60, `height change ${(state.position[1] - height).toFixed(0)} m`);
  });

  test(`auto-trim in ${mode} ignores hard turns and hands-off flight, and stops short of the stall`, () => {
    const turn = fullPower(level('swift', 130, assist));
    const turnTrim = turn.trimSpeed;
    fly(turn, 'swift', { ...neutralFlight(1), roll: 1, pitch: 0.7 }, 6);
    assert.ok(Math.abs(turn.trimSpeed - turnTrim) * KNOTS_PER_MPS < 2,
      `hard turn moved the trim ${((turn.trimSpeed - turnTrim) * KNOTS_PER_MPS).toFixed(1)} kt`);

    // Hands-off, the throttle leads the trim, which stays with the airspeed as it rises.
    const handsOff = fullPower(level('swift', 130, assist));
    fly(handsOff, 'swift', neutralFlight(1), 30, () => {
      assert.ok(Math.abs(handsOff.trimSpeed - speed(handsOff)) * KNOTS_PER_MPS < 3,
        `trim ${(handsOff.trimSpeed * KNOTS_PER_MPS).toFixed(1)} kt at ${knots(handsOff).toFixed(1)} kt`);
    });
    assert.ok(knots(handsOff) > 220, `${knots(handsOff).toFixed(0)} kt after 30 s`);

    const slow = level('swift', 100, assist);
    slow.power = slow.throttle = 0.12;
    const h0 = slow.position[1];
    const floor = 1.3 * stallSpeed('swift');
    let stick = 0, seconds = 0;
    while (knots(slow) > 62) {
      assert.ok(seconds < 90, `still ${knots(slow).toFixed(1)} kt`);
      fly(slow, 'swift', () => ({ ...neutralFlight(0.12), pitch: stick }), STEP, () => {
        stick = clamp((clamp((h0 - slow.position[1]) * 0.25, -15, 15) - slow.velocity[1]) * 0.035 -
          slow.angularVelocity[0] * 0.25);
        assert.ok(slow.trimSpeed >= floor - 1e-9, 'trim below 1.3× stall speed');
      });
      seconds += STEP;
    }
    assert.ok(stick > 0, 'holding height needs back stick');
    const released = knots(slow);
    fly(slow, 'swift', neutralFlight(0.12), 3);
    assert.ok(knots(slow) > released, `${released.toFixed(1)} kt became ${knots(slow).toFixed(1)} kt`);
  });
}

test('the Swift glides hands-off near its best-glide speed', () => {
  const state = level('swift', 130, false);
  let sum = 0, samples = 0;
  fly(state, 'swift', neutralFlight(0), 150, t => {
    if (t > 120) {
      sum += knots(state);
      samples++;
    }
  });
  const glide = sum / samples;
  assert.ok(glide >= 83 && glide <= 92, `glide ${glide.toFixed(1)} kt`);
});

for (const assist of [false, true]) {
  test(`full power hands-off in ${assist ? 'Assist' : 'Direct'} flies the Swift level up to its top speed`, () => {
    // Before ADR 73 the trim held 130 kt, so full power climbed at 19° hands-off.
    const state = fullPower(level('swift', 130, assist));
    const height = state.position[1];
    let fastest = 0;
    fly(state, 'swift', neutralFlight(1), 90, () => {
      assert.ok(Math.abs(state.position[1] - height) < 20, `height change ${(state.position[1] - height).toFixed(0)} m`);
      assert.ok(knots(state) > fastest - 0.5, `slowed from ${fastest.toFixed(1)} to ${knots(state).toFixed(1)} kt`);
      fastest = Math.max(fastest, knots(state));
    });
    assert.ok(knots(state) > 240, `${knots(state).toFixed(0)} kt after 90 s`);
  });
}

test('cutting power in Direct slows the Swift nearly level, and a pull-up settles without porpoising', () => {
  const state = fullPower(level('swift', 130, false));
  fly(state, 'swift', neutralFlight(1), 60);
  const height = state.position[1];
  fly(state, 'swift', neutralFlight(0.31), 60, () => {
    assert.ok(Math.abs(state.velocity[1]) < Math.sin(radians(2)) * speed(state),
      `${degrees(Math.asin(state.velocity[1] / speed(state))).toFixed(1)}° flight path`);
  });
  assert.ok(knots(state) < 165 && height - state.position[1] < 100, `${knots(state).toFixed(0)} kt`);

  const pulled = level('swift', 130, false);
  fly(pulled, 'swift', t => ({ ...neutralFlight(pulled.throttle), pitch: t < 2 ? 0.4 : 0 }), 2);
  // The climb runs out of speed, rounds off to level and speeds up again.
  let last = 0;
  fly(pulled, 'swift', neutralFlight(pulled.throttle), 90, t => {
    if (t < 40) return;
    assert.ok(Math.abs(flightPath(pulled)) < radians(1.5), `${degrees(flightPath(pulled)).toFixed(1)}° at ${t.toFixed(0)} s`);
    assert.ok(knots(pulled) > last - 0.1, `slowed to ${knots(pulled).toFixed(1)} kt at ${t.toFixed(0)} s`);
    last = knots(pulled);
  });
});

const flightPath = (state: FixedWingState) => Math.asin(state.velocity[1] / speed(state));

function cruise(archetype: FixedWingArchetype = 'swift') {
  return spawnFixedWing({ id: archetype, archetype, heading: 0, position: [0, 3000, 0] }, definitionOf(archetype));
}

const pull = (throttle: number, pitch: number): FlightCommand => ({ ...neutralFlight(throttle), pitch });

test('an exhausted climb rounds off and stays discarded across small corrections and a power increase', () => {
  const paths = [0, 0.024, 0.026].map(pulse => {
    const state = cruise();
    const power = state.throttle;
    fly(state, 'swift', pull(power, 0.25), 2);
    let minimumLoad = 1, minimumSpeed = Infinity, downRate = 0;
    fly(state, 'swift', t => pull(power, t >= 13 && t < 13.1 ? pulse : 0), 14, t => {
      if (t < 3) return;
      minimumLoad = Math.min(minimumLoad, state.aero.loadFactor);
      minimumSpeed = Math.min(minimumSpeed, knots(state));
      downRate = Math.max(downRate, -degrees(state.angularVelocity[0]));
    });
    assert.ok(minimumLoad > 0.7 && minimumSpeed > 75 && downRate < 4, JSON.stringify({ minimumLoad, minimumSpeed, downRate }));
    const slow = knots(state);
    fly(state, 'swift', neutralFlight(1), 4);
    assert.ok(knots(state) > slow + 18 && Math.abs(degrees(flightPath(state))) < 5);
    return degrees(flightPath(state));
  });
  assert.ok(Math.max(...paths) - Math.min(...paths) < 1, paths.join(', '));
});

// 3a3b29b at the instant the pilot releases the stick after the idle stall below.
function stalledSwift(): FixedWingState {
  return {
    ...cruise(), position: [0, 2889.940734377245, -2704.6107482158695],
    velocity: [0, 9.19429937665754, -26.661246049835515],
    orientation: [0.30802699137344314, 0, 0, 0.951377618291194],
    angularVelocity: [0.08711275665697164, 0, 0], power: 3.5870836923591747e-60, throttle: 0,
    trimSpeed: 37.28349043447445,
    aero: { angleOfAttack: 0.29148144715183244, sideslip: 0, loadFactor: 0.9248465041926482,
      stall: 'stalled', onRunway: false },
  };
}

test('idle release unloads the stalled Swift without a second stall or a sustained dive', () => {
  for (const saved of [true, false]) {
    const state = saved ? stalledSwift() : cruise();
    if (!saved) {
      fly(state, 'swift', neutralFlight(0), 55);
      let warned = false;
      fly(state, 'swift', pull(0, 0.75), 4, () => {
        if (state.aero.stall === 'approaching') warned = true;
        if (state.aero.stall === 'stalled') assert.ok(warned);
      });
    }
    assert.ok(state.aero.angleOfAttack >= aircraftDefinitions.swift.aerodynamics.criticalAngle);
    const height = state.position[1];
    let cleared = false, recovered = false;
    fly(state, 'swift', neutralFlight(0), 30, t => {
      if (state.aero.stall !== 'stalled') cleared = true;
      if (cleared || t >= 1) assert.notEqual(state.aero.stall, 'stalled', `second stall at ${t}s`);
      const loss = height - state.position[1];
      if (Math.abs(t - 12) < 0.001) assert.ok(loss < 90, `lost ${loss} m at 12 s`);
      if (!recovered && knots(state) >= 78 && knots(state) <= 90 && Math.abs(degrees(flightPath(state)) + 6) <= 2) {
        assert.ok(loss < 115, `lost ${loss} m before glide`);
        recovered = true;
      }
    });
    assert.ok(recovered);
  }
});

test('a small aft correction during recovery cannot capture the descent as a commanded dive', () => {
  const state = stalledSwift();
  fly(state, 'swift', neutralFlight(0), 6);
  assert.ok(flightPath(state) < radians(-15));
  fly(state, 'swift', pull(0, 0.04), 0.3);
  fly(state, 'swift', neutralFlight(1), 10);
  assert.ok(Math.abs(degrees(flightPath(state))) < 2);
});

for (const assist of [false, true]) {
  test(`the nose stays where the stick leaves it in ${assist ? 'Assist' : 'Direct'}`, () => {
    // Before ADR 95 the hold kept the flight path instead, and the nose dropped 2° to 9° onto it.
    for (const type of ['trainer', 'swift', 'bulwark', 'fortress', 'bomber'] as const) {
      for (const stick of [0.1, 0.25, 0.6, -0.25]) {
        for (const bank of [0, 25]) {
          for (const release of [0, 0.2]) {
            const state = { ...cruise(type), assist };
            const roll = assist ? bank / degrees(definitionOf(type).bankLimit) : 0;
            state.orientation = orientationFromEuler(pitch(state), 0, radians(-bank));
            const command = (pitch: number) => ({ ...pull(1, pitch), roll });
            fly(state, type, command(0), 5);
            const goal = stick > 0.1 ? 15 : stick > 0 ? 6 : -10;
            for (let i = 0; i < 150 && (goal - degrees(pitch(state))) * stick > 0; i++) {
              fixedWing(state, command(stick), definitionOf(type), STEP);
            }
            fly(state, type, t => command(stick * (1 - (t + STEP) / release)), release);
            const left = degrees(pitch(state));
            fly(state, type, command(0), 2, t => {
              const moved = (degrees(pitch(state)) - left) * Math.sign(stick);
              // It never comes back. A dive steepens a little as speed lowers the angle of attack.
              assert.ok(moved > -0.8 && moved < (stick < 0 && t > 0.5 ? 3 : 1.6), `${type}, ${stick} stick over ${release} s, ${bank}° bank: ` +
                `${moved.toFixed(2)}° from ${left.toFixed(1)}° at ${t.toFixed(2)} s`);
            });
          }
        }
      }
    }
  });
}

test('the nose stays as well for a hand that stops a little off center, and then turns slowly the way it leans', () => {
  // The stick has no dead zone (ADR 100), so a hand that brings it back seldom leaves it at exactly 0.
  for (const type of ['trainer', 'swift', 'bulwark', 'fortress', 'bomber'] as const) for (const stick of [0.25, -0.25]) {
    for (const rest of [-0.02, -0.01, -0.003, 0.003, 0.01, 0.02]) {
      const state = { ...cruise(type), assist: false };
      fly(state, type, pull(1, 0), 5);
      for (let i = 0; i < 150 && (Math.sign(stick) * 12 - degrees(pitch(state))) * stick > 0; i++) fixedWing(state, pull(1, stick), definitionOf(type), STEP);
      const left = degrees(pitch(state));
      fly(state, type, pull(1, rest), 0.5);
      const moved = degrees(pitch(state)) - left;
      assert.ok(Math.abs(moved) < 1.5, `${type}, ${stick} stick then ${rest}: the nose jumped ${moved.toFixed(2)}°`);
    }
  }
});

test('a tiny stick movement turns the nose in proportion, the same up and down', () => {
  for (const type of ['swift', 'bulwark'] as const) {
    const rate = (stick: number) => {
      const state = { ...cruise(type), assist: false };
      fly(state, type, neutralFlight(state.throttle), 5);
      const before = degrees(pitch(state));
      fly(state, type, { ...neutralFlight(state.throttle), pitch: stick }, 2);
      return (degrees(pitch(state)) - before) / 2;
    };
    const whole = rate(0.05) / 0.05;
    for (const stick of [-0.05, -0.02, -0.01, 0.01, 0.02, 0.1]) {
      assert.ok(Math.abs(rate(stick) / stick / whole - 1) < 0.35, `${type}: ${stick} turns at ${rate(stick).toFixed(3)}°/s, against ${whole.toFixed(1)}° for all of it`);
    }
  }
});

test('expo softens the stick around center and leaves full deflection alone', () => {
  for (const expo of [0, 0.3, 0.5, 0.7]) {
    assert.equal(expoCurve(0, expo), 0);
    assert.ok(Math.abs(expoCurve(1, expo) - 1) < 1e-12 && Math.abs(expoCurve(-1, expo) + 1) < 1e-12);
    assert.ok(Math.abs(expoCurve(0.1, expo) - 0.1 * (1 - expo)) < 0.001);
    for (let stick = -1; stick < 1; stick += 0.05) assert.ok(expoCurve(stick + 0.05, expo) > expoCurve(stick, expo));
  }
});

test('a nearly level path eases onto level, and a steeper one stays', () => {
  for (const [angle, low, high] of [[0.8, 0, 0.2], [2.5, 2.2, 2.8], [-0.8, -0.2, 0], [-2.5, -2.8, -2.2]] as const) {
    const state = cruise();
    const gamma = radians(angle), v = speed(state);
    state.velocity = [0, v * Math.sin(gamma), -v * Math.cos(gamma)];
    state.orientation = orientationFromEuler(pitch(state) + gamma, 0, 0);
    fly(state, 'swift', neutralFlight(state.throttle), 8);
    const path = degrees(flightPath(state));
    assert.ok(path >= low - 0.02 && path <= high + 0.02, `${angle}° became ${path.toFixed(2)}°`);
  }
});

test('the Trainer, Swift and Bomber accelerate level, glide at idle and settle after roll-out', () => {
  for (const type of ['trainer', 'swift', 'bomber'] as const) {
    for (const mode of ['Direct', 'Assist']) {
      const start = () => ({ ...cruise(type), assist: mode === 'Assist' });
      const command = neutralFlight;
      const label = `${type} ${mode}`;
      const sprint = start(), initial = speed(sprint);
      fly(sprint, type, command(1), 10);
      assert.ok(speed(sprint) > initial + 5 && Math.abs(sprint.position[1] - 3000) < 3, label);
      const glide = start();
      fly(glide, type, command(0), 90);
      assert.ok(Math.abs(speed(glide) - trimFor(definitionOf(type).aerodynamics).glideSpeed) < 2, label);
      const turn = start();
      const controls = command(turn.throttle);
      fly(turn, type, t => ({ ...controls, roll: turn.assist ? (t < 5 ? 0.8 : 0) :
        (t < 0.5 ? 0.4 : t >= 5 && t < 5.5 ? -0.4 : 0) }), 6.5);
      fly(turn, type, controls, 10, () => assert.ok(Math.abs(degrees(turn.angularVelocity[0])) < 1, label));
      assert.ok(Math.abs(turn.position[1] - 3000) < 3, label);
      const pass = start();
      fly(pass, type, { ...controls, pitch: -0.25 }, 1.5);
      const nose = pitch(pass);
      fly(pass, type, controls, 5);
      assert.ok(flightPath(pass) < radians(-5) && Math.abs(pitch(pass) - nose) < radians(2), label);
    }
  }
});

test('small Direct corrections at full throttle build progressively from center', () => {
  let previous = 0;
  for (let percent = 0; percent <= 5; percent++) {
    const state = cruise();
    fly(state, 'swift', { ...neutralFlight(1), pitch: percent / 100 }, 10);
    const path = degrees(flightPath(state));
    assert.ok(path > previous - 0.1 && path - previous < 5, `${percent}% aft went from ${previous}° to ${path}°`);
    previous = path;
  }
});

test('North Field climb-out blends into normal pitch control without a pitch reversal', () => {
  const { servicePoints, terrain } = maps['hollow-coast'];
  const field = servicePoints.find(point => point.label === 'North Field');
  assert.ok(field?.kind === 'runway');
  const { runway } = field;
  for (const mode of ['Direct', 'Assist']) {
    const state = cruise();
    state.assist = mode === 'Assist';
    const swift = aircraftDefinitions.swift;
    state.position = [runway.x, runway.surface + swift.aerodynamics.gearHeight, runway.z + runway.length / 2 - 2];
    state.orientation = orientationFromEuler(0, 0, 0);
    state.velocity = [0, 0, 0];
    state.power = 0;
    state.aero.onRunway = true;
    let released = false;
    for (let tick = 0; tick < 40 / STEP; tick++) {
      const height = state.position[1] - runway.surface;
      const command = { ...neutralFlight(1), pitch: height < 5 ? 0.5 : height < 40 ? 0.1 : 0 };
      assert.equal(stepFlight(state, command, swift, STEP, runway, terrain), false);
      if (state.aero.onRunway || state.takeoff) continue;
      assert.equal(height >= 100, state.assist, 'Assist releases by height, Direct by speed');
      const nose = pitch(state);
      fly(state, 'swift', command, 0.5, () => {
        assert.ok(Math.abs(pitch(state) - nose) < radians(2), `nose dropped ${degrees(nose - pitch(state))}°`);
      });
      released = true;
      break;
    }
    assert.ok(released);
  }
});

test('in Direct, power changes and a fast level-off settle without a pitch buzz', () => {
  // Before ADR 75 the damper's reference switched with the trim's steady-flight gate, and the pitch rate chattered.
  const pitchRate = (state: FixedWingState) => degrees(Math.abs(state.angularVelocity[0]));
  const power = level('swift', 130, false);
  fly(power, 'swift', neutralFlight(1), 20);
  fly(power, 'swift', neutralFlight(0.31), 20);
  fly(power, 'swift', neutralFlight(1), 15, () => {
    assert.ok(pitchRate(power) < 3, `${pitchRate(power).toFixed(1)}°/s after full power while slowing`);
  });

  const fast = fullPower(level('swift', 130, false));
  fly(fast, 'swift', t => ({ ...neutralFlight(1), pitch: t > 20 && t < 23 ? 0.25 : t > 23 && t < 24.5 ? -0.25 : 0 }), 24.5);
  let reversals = 0, last = 0;
  fly(fast, 'swift', neutralFlight(1), 15, () => {
    const q = degrees(fast.angularVelocity[0]);
    if (Math.abs(q) < 0.2) return;
    if (Math.sign(q) !== Math.sign(last)) reversals++;
    last = q;
  });
  assert.ok(reversals <= 5, `${reversals} pitch-rate reversals after a full-power level-off`);
});

for (const assist of [false, true]) {
  test(`${assist ? 'Assist' : 'Direct'} holds the climb the stick leaves, and height in a bank`, () => {
    const climb = level('swift', 130, assist);
    fly(climb, 'swift', t => pull(climb.throttle, t < 1.5 ? 0.3 : 0), 3);
    const nose = pitch(climb);
    assert.ok(nose > radians(10), `${degrees(nose).toFixed(1)}° after the pull`);
    // Hold the ordinary climb before the loss of speed starts to limit support. The path sags, not the nose.
    fly(climb, 'swift', neutralFlight(climb.throttle), 3, () => {
      assert.ok(Math.abs(pitch(climb) - nose) < radians(0.5), `${degrees(pitch(climb)).toFixed(1)}°`);
    });
    assert.equal(climb.assist, assist);

    const turn = level('swift', 130, assist, radians(30));
    const height = turn.position[1];
    fly(turn, 'swift', neutralFlight(turn.throttle), 10);
    assert.ok(Math.abs(turn.position[1] - height) < 10, `height change ${(turn.position[1] - height).toFixed(1)} m in a bank`);
  });
}

test('Assist holds height hands-off in a banked turn', () => {
  const state = level('swift', 130, true);
  const height = state.position[1];
  fly(state, 'swift', { ...neutralFlight(state.throttle), roll: 1 }, 30);
  assert.ok(Math.abs(bankOf(state)) > radians(30));
  assert.ok(Math.abs(state.position[1] - height) < 10, `height change ${(state.position[1] - height).toFixed(1)} m`);
});

test('Assist gives up a held climb and level flight at idle with speed in reserve', () => {
  const glide = trimFor(definitionOf('swift').aerodynamics).glideSpeed;
  const climb = level('swift', 130, true);
  fly(climb, 'swift', t => ({ ...neutralFlight(climb.throttle), pitch: t < 2 ? 0.3 : 0 }), 2);
  fly(climb, 'swift', neutralFlight(climb.throttle), 90, () => {
    assert.ok(speed(climb) > 0.9 * glide, `${knots(climb).toFixed(1)} kt`);
  });
  const idle = level('swift', 130, true);
  fly(idle, 'swift', neutralFlight(0), 90, () => {
    assert.ok(speed(idle) > 0.9 * glide, `${knots(idle).toFixed(1)} kt`);
  });
  assert.ok(idle.velocity[1] < -2, 'still level at idle');
});

test('the server autopilot flies Assist without the flight-path hold, and a stale hold is dropped', () => {
  const state = level('swift', 130, true);
  fly(state, 'swift', neutralFlight(state.throttle), 1);
  assert.ok(Math.abs(state.pathHold!) < 1e-4);
  state.autopilot = true;
  fly(state, 'swift', t => ({ ...neutralFlight(state.throttle), pitch: t < 1 ? 0.3 : 0 }), 4);
  assert.equal(state.pathHold, undefined);
  assert.equal(state.noseHold, undefined);
});

test('a Direct bank neither diverges nor levels quickly at any speed', () => {
  for (const knotsValue of [80, 130, 180]) {
    const state = level('swift', knotsValue, false, radians(20));
    state.trimSpeed = knotsValue / KNOTS_PER_MPS;
    fly(state, 'swift', neutralFlight(state.throttle), 30);
    const bank = degrees(Math.abs(bankOf(state)));
    assert.ok(bank >= 5 && bank <= 25, `${knotsValue} kt: ${bank.toFixed(1)}° after 30 s`);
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
