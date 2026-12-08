import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flyingRoom, seekerRay } from './rooms.ts';
import { plan } from './rooms.ts';
import { planProblem, readPlan } from '../src/shared/missions/plan.ts';
import { aircraftDefinitions, pitchCommand, wrapAngle, yawCommand } from '../src/shared/aircraft.ts';
import { spawnPoints } from '../src/shared/missions/catalog.ts';
const hoverSpawn = { id: 'hover', archetype: 'helicopter' as const, position: spawnPoints('flight', ['helicopter'])[0], heading: 0 };
import { seekerFlight, type CrewAction } from '../src/shared/weapons.ts';
import { maps } from '../src/shared/maps.ts';
import { mission } from '../src/shared/missions/catalog.ts';
import { neutralFlight, rotaryWing, spawnFlight, stepFlight, STEP } from '../src/shared/flight.ts';
import { clamp, rotateVector } from '../src/shared/flight-math.ts';
import { PROTOCOL_VERSION as v, readClientMessage } from '../src/shared/protocol.ts';
import { rotorApproach, rotorMarkerHeight, rotorTargets } from '../src/shared/missions/rotor-strike.ts';
import { cycleRotaryHold, skidHeight } from '../src/shared/rotary-wing.ts';
import { Terrain } from '../src/shared/terrain/index.ts';

test('rotary hold brakes a moving helicopter and supports turning or translating at constant altitude', () => {
  const config = aircraftDefinitions.helicopter;
  const state = spawnFlight(hoverSpawn, config);
  if (state.model !== 'rotary-wing') return assert.fail('expected a rotary-wing airframe');
  const fly = (seconds: number, pitch = 0, roll = 0, yaw = 0, throttle = 0.5) => {
    for (let i = 0; i < seconds * 30; i++) {
      rotaryWing(state, { pitch, roll, yaw, throttle }, config, STEP);
      assert.ok(Math.hypot(state.velocity[0], state.velocity[2]) <= config.speed.max + 1e-6);
    }
  };
  fly(3, -1, 1);
  assert.ok(Math.abs(Math.hypot(...state.velocity) - 35) < 0.2);
  cycleRotaryHold(state);
  const anchor = [...state.position];
  fly(8, 0, 0, 0.65);
  assert.ok(Math.hypot(...state.velocity) < 0.10);
  assert.ok(Math.hypot(state.position[0] - anchor[0], state.position[2] - anchor[2]) < 0.25);
  assert.ok(Math.abs(state.heading) > 0.8);
  fly(2, -0.45, 0.3);
  assert.equal(state.hold?.anchor, undefined);
  assert.ok(state.hold);
  assert.ok(Math.hypot(state.position[0] - anchor[0], state.position[2] - anchor[2]) > 4);
  assert.ok(Math.abs(state.position[1] - anchor[1]) < 0.01);
  fly(2, 0, 0, 0, 0.73);
  assert.equal(state.hold, undefined);
  assert.ok(state.position[1] > anchor[1] + 6);
});

test('the Kestrel lands gently on unmarked terrain and lifts off with collective', () => {
  const config = aircraftDefinitions.helicopter;
  const terrain = new Terrain({ extent: 256, seaLevel: -5, elevation: (x) => 6 + x * 0.1 });
  const state = spawnFlight({ ...hoverSpawn, position: [2, 11, 3] }, config);
  assert.equal(state.model, 'rotary-wing');
  const height = terrain.heightAt(2, 3) + skidHeight;
  const fly = (throttle: number, ticks: number) => {
    for (let tick = 0; tick < ticks; tick++) {
      assert.equal(stepFlight(state, neutralFlight(throttle), config, STEP, undefined, terrain), false);
    }
  };
  fly(0.44, 120);
  assert.equal(state.landed, true);
  assert.deepEqual(state.position, [2, height, 3]);
  assert.deepEqual(state.velocity, [0, 0, 0]);
  fly(0.68, 60);
  assert.equal(state.landed, false);
  assert.ok(state.position[1] > height + 7);
});

test('the Kestrel crashes on a steep slope or hard touchdown', () => {
  const config = aircraftDefinitions.helicopter;
  for (const [slope, sink, throttle] of [[0.25, -1, 0.46], [0, -6.5, 0.25]]) {
    const terrain = new Terrain({ extent: 256, seaLevel: -5, elevation: (x) => 6 + x * slope });
    const state = spawnFlight({ ...hoverSpawn, position: [0, 6 + skidHeight + 0.02, 0] }, config);
    assert.equal(state.model, 'rotary-wing');
    state.velocity[1] = sink;
    assert.equal(stepFlight(state, neutralFlight(throttle), config, STEP, undefined, terrain), true);
    assert.equal(state.landed, false);
  }
});

function helicopterRoom(activity: 'flight' | 'rotor-strike' = 'rotor-strike') {
  const room = flyingRoom('ABCDEF0123', 'rotary', activity);
  const snapshot = () => room.snapshot();
  const craft = () => snapshot().aircraft[0];
  const strike = () => snapshot().strike!;
  const clock = () => room.tick * STEP * 1000;
  let seq = 0;
  const send = (id: string, request: Parameters<ReturnType<typeof flyingRoom>['handle']>[1]) => room.handle(id, request, clock());
  room.join('pilot');
  room.join('gunner');
  send('pilot', { v, type: 'claim', seat: 'blue/pilot' });
  send('gunner', { v, type: 'claim', seat: 'blue/observer' });
  const step = (count = 1) => {
    for (let i = 0; i < count; i++) room.step(clock() + STEP * 1000);
  };
  const action = (id: string, action: CrewAction) =>
    send(id, { v, type: 'crew', seq: ++seq, generation: craft().generation, action });
  const pilot = (gun = false, roll = 0, throttle = 0.5) => send('pilot', {
    v, type: 'flight', seq: ++seq, generation: craft().generation, command: { ...neutralFlight(throttle), roll },
    weapons: { gun, assist: true },
  });
  const aim = (index: number) => {
    const { position, orientation, generation } = craft();
    const mount = aircraftDefinitions.helicopter.aimMount;
    const offset = rotateVector(orientation, ...mount.position);
    const [x, , z] = rotorTargets[index].position;
    const [qx, qy, qz, qw] = orientation;
    const [u, h, d] = rotateVector([-qx, -qy, -qz, qw],
      x - position[0] - offset[0], rotorMarkerHeight - position[1] - offset[1], z - position[2] - offset[2]);
    send('gunner', { v, type: 'aim', seq: ++seq, generation, command: {
      yaw: yawCommand(mount, Math.atan2(u, -d)), pitch: pitchCommand(mount, Math.atan2(h, Math.hypot(u, d))),
    } });
  };
  /** The gunner holds the Seeker on a target's body. */
  const seek = (index: number) => {
    const { position, orientation, generation } = craft();
    const [x, , z] = rotorTargets[index].position;
    const point: [number, number, number] = [x, maps[mission('rotor-strike').map].terrain.heightAt(x, z) + 2, z];
    send('gunner', { v, type: 'aim', seq: ++seq, generation, command: { yaw: 0, pitch: 0 },
      seeker: seekerRay(position, orientation, aircraftDefinitions.helicopter.stations[1], point) });
  };
  const flyGlide = (index: number) => {
    for (let i = 0; i < 200; i++) {
      const glide = strike().glides?.[0];
      if (!glide) return;
      const [x, , z] = rotorTargets[index].position;
      const dx = x - glide.position[0], dz = z - glide.position[2];
      const yaw = wrapAngle(Math.atan2(dx, -dz) - glide.yaw);
      const pitch = Math.atan2(1 - glide.position[1], Math.hypot(dx, dz)) - glide.pitch;
      send('gunner', { v, type: 'aim', seq: ++seq, generation: craft().generation, glide: glide.id,
        command: { yaw: clamp(yaw * 6), pitch: clamp(pitch * 6) } });
      step();
    }
    assert.fail('The Glide should land on the range');
  };
  return { room, craft, strike, step, action, aim, seek, send, pilot, clock, flyGlide };
}

test('pilot movement and fixed guns coexist with automatic locks and both guided weapons on one helicopter', () => {
  const { room, craft, strike, step, action, aim, seek, pilot, send, flyGlide } = helicopterRoom();
  assert.deepEqual(craft().position, rotorApproach);
  action('gunner', 'hold');
  assert.equal(craft().rotaryHold, undefined);
  action('pilot', 'cycle');
  assert.equal(craft().crew?.weapon, 'turret');
  action('pilot', 'hold');
  assert.equal(craft().rotaryHold, 'hover');
  // The gunner holds the Seeker on ridge-2 for a second while the pilot hovers, then launches it.
  for (let i = 0; i <= seekerFlight.lockTicks; i++) {
    seek(1);
    step();
  }
  assert.deepEqual(craft().seeker && { target: craft().seeker!.target, locked: craft().seeker!.locked }, { target: 'ridge-2', locked: true });
  action('gunner', 'seeker');
  for (let i = 0; i < 30; i++) {
    pilot(strike().targets[0].health > 0, 0.20);
    step();
  }
  assert.equal(craft().rotaryHold, 'altitude');
  assert.ok(craft().position[0] > rotorApproach[0]);
  assert.equal(strike().targets[0].health, 48);
  assert.equal(strike().targets[1].health, 0);
  assert.ok(craft().weapons!.gun! < 80);
  assert.equal(craft().crew?.ammo.seeker, 2);

  action('gunner', 'cycle');
  for (const index of [0, 2, 3]) {
    aim(index);
    step();
    assert.equal(craft().crew?.designation, rotorTargets[index].id);
    action('gunner', 'launch');
    assert.ok(strike().glides?.length);
    flyGlide(index);
    step(Math.max(0, craft().crew!.readyAt.glide - room.tick));
    assert.equal(strike().targets[index].health, 0);
  }
  assert.equal(strike().complete, true);
  assert.equal(strike().score, 500);
  send('pilot', { v, type: 'reset' });
  assert.deepEqual(craft().position, rotorApproach);
  assert.equal(craft().rotaryHold, undefined);
  assert.equal(craft().crew?.ammo.glide, 3);
  assert.equal(strike().score, 500);
});

test('rotary flight practice brakes on stale input, parks on disconnect and resets safely on rejoin', () => {
  const { room, craft, step, pilot, action, send, clock } = helicopterRoom('flight');
  pilot(false, 0.8, 0.8);
  step(8);
  const altitude = craft().position[1];
  step(90);
  assert.ok(Math.hypot(...craft().velocity) < 0.05);
  assert.ok(craft().position[1] - altitude < 2.3);
  assert.equal(craft().throttle, 0.8);
  action('pilot', 'hold');
  step(10);
  assert.equal(craft().rotaryHold, 'hover');
  const parked = craft().position;
  // With the gunner aboard the autopilot would fly on; an empty helicopter parks.
  send('gunner', { v, type: 'release' });
  room.leave('pilot', clock());
  step(90);
  assert.deepEqual(craft().position, parked);
  assert.equal(craft().rotaryHold, undefined);
  assert.equal(craft().throttle, 0.5);
  room.join('replacement');
  send('replacement', { v, type: 'claim', seat: 'blue/pilot' });
  step(30);
  assert.deepEqual(craft().position, parked);
  send('replacement', { v, type: 'reset' });
  assert.deepEqual(craft().position, hoverSpawn.position);
  assert.equal(craft().generation, 1);
});

test('helicopter strike accepts any armed aircraft', () => {
  assert.equal(planProblem(plan('rotary', 'rotor-strike'), 'sandbox'), undefined);
  assert.equal(planProblem(plan('shared', 'rotor-strike'), 'sandbox'), undefined);
});
