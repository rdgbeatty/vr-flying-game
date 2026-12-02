import assert from 'node:assert/strict';
import test from 'node:test';
import { holdFor, type MissionApi, type MissionScript } from '../src/server/mission-runtime/script.ts';
import { ScriptedObjective } from '../src/server/objectives/scripted.ts';
import type { CrewAircraft, ObjectiveHost, Target } from '../src/server/objectives/objective.ts';
import type { Vec3 } from '../src/shared/flight-math.ts';
import type { FlightState } from '../src/shared/flight-state.ts';
import { STEP } from '../src/shared/flight.ts';
import type { TheaterData, Unit } from '../src/shared/missions/theater/types.ts';

// The shared runtime primitives that the Phase 9 wave 3 missions build on: friendly assets, attacks on them,
// line-of-sight checks and held landings.

const ridgeX = 500;
const data: TheaterData = {
  units: [
    { id: 'raider-0', group: 'raiders', kind: 'vehicle', position: [0, 0, -400], health: 10, points: 5,
      behavior: { kind: 'route', route: 'raid', speed: 20, offset: 0 }, attack: { asset: 'fort', range: 150, damage: 7, interval: 10 } },
    { id: 'hidden-0', group: 'hidden', kind: 'vehicle', position: [800, 0, 0], health: 10, points: 5, behavior: { kind: 'hold' } },
  ] satisfies Unit[],
  groups: { raiders: { site: 'fort' }, hidden: { site: 'fort' } },
  sites: { fort: { label: 'Fort', position: [0, 0, 0] } },
  routes: { raid: [[0, 0, -400], [0, 0, -100]], road: [[0, 0, 300], [0, 0, 900]] },
  zones: { pad: { center: [200, 0, 200], radius: 20 } },
  airfields: {},
  stages: { hold: { text: 'Hold', waypoints: [] } },
  objectives: { hold: 'primary' },
  assets: {
    fort: { label: 'Fort', health: 100, position: [0, 0, 0] },
    column: { label: 'Column', health: 50, position: [0, 0, 300], route: { route: 'road', speed: 10 } },
  },
};

/** A wall along x = ridgeX that blocks any segment crossing it. Ground is 5 m everywhere. */
const terrain = {
  heightAt: () => 5,
  segmentBlocked: (a: Readonly<Vec3>, b: Readonly<Vec3>) => (a[0] - ridgeX) * (b[0] - ridgeX) < 0,
};

function setup(script: MissionScript) {
  const targets: Target[] = data.units.map(definition => ({ definition, health: definition.health,
    position: [...definition.position], renewAt: 0, nextShot: 0 }));
  const shots: [Vec3, Vec3][] = [];
  const host: ObjectiveHost = { targets, complete() {}, achieve() {}, addScore() {}, clearDrops() {}, holdDrops() {}, fireAtLead() {},
    assetFire: (from, to) => shots.push([from, to]) };
  const objective = new ScriptedObjective(data, script, host, terrain);
  let tick = 0;
  const step = (aircraft: readonly CrewAircraft[] = []) =>
    objective.step(host, { tick: ++tick, aircraft, lead: aircraft[0]?.state, pilotPresent: true, finished: false });
  return { objective, targets, shots, step };
}

function craft(position: Vec3, landed: boolean, speed = 0): CrewAircraft {
  return { health: 100, state: { model: 'rotary-wing', landed, position, velocity: [speed, 0, 0],
    orientation: [0, 0, 0, 1], throttle: 0, assist: true } as unknown as FlightState };
}

test('a route asset waits for moveAsset, follows the ground, and reports progress', () => {
  let api!: MissionApi;
  const { objective, step } = setup(function* (a) { api = a; yield; a.moveAsset('column'); yield* holdFor(() => false, 1e9); });
  step();
  assert.deepEqual(objective.snapshot().theater.assets?.[1], [50, 0, 5, 300], 'starts at the route start on the ground');
  step();
  assert.equal(api.assetProgress('column'), 0, 'moves from the next tick');
  for (let i = 0; i < 20; i++) step();
  const [, x, y, z] = objective.snapshot().theater.assets![1];
  assert.equal(y, 5);
  assert.equal(x, 0);
  assert.ok(Math.abs(z - (300 + 20 * STEP * 10)) < 1e-9, 'moves at its speed: ' + z);
  assert.ok(api.assetProgress('column') > 0 && api.assetProgress('column') < 1);
  assert.equal(api.assetHealth('fort'), 100, 'a static asset starts at full health');
});

test('attackers fire at an asset only within range, at their interval, and leave tracers', () => {
  let api!: MissionApi;
  const { objective, shots, step, targets } = setup(function* (a) { api = a; a.spawn('raiders'); yield* holdFor(() => false, 1e9); });
  let firstShot = -1;
  for (let tick = 1; tick <= 1000 && api?.assetHealth('fort') !== 0; tick++) {
    step();
    if (firstShot < 0 && shots.length) {
      firstShot = tick;
      const distance = Math.hypot(targets[0].position[0], targets[0].position[2]);
      assert.ok(distance <= 150, 'first shot within range: ' + distance);
      assert.ok(distance > 150 - 20 * STEP * 2, 'and as soon as it is in range');
      assert.deepEqual(shots[0][1], [0, 7.5, 0], 'aimed at the asset above the ground');
    }
  }
  assert.equal(api.assetHealth('fort'), 0, 'repeated hits destroy the asset');
  assert.equal(shots.length, Math.ceil(100 / 7));
  const before = shots.length;
  step();
  assert.equal(shots.length, before, 'nothing fires at a lost asset');
  assert.equal(objective.snapshot().theater.assets?.[0][0], 0);

  objective.restart();
  assert.equal(api.assetHealth('fort'), 100, 'restart restores assets');
});

test('a destroyed attacker stops firing', () => {
  const { shots, step, targets } = setup(function* (a) { a.spawn('raiders'); yield* holdFor(() => false, 1e9); });
  for (let tick = 0; tick < 1000 && !shots.length; tick++) step();
  assert.equal(shots.length, 1);
  targets[0].health = 0;
  const count = shots.length;
  for (let tick = 0; tick < 50; tick++) step();
  assert.equal(shots.length, count);
});

test('inSight needs range, a clear line and a live spawned unit', () => {
  let api!: MissionApi;
  const { step, targets } = setup(function* (a) { api = a; yield; a.spawn('hidden'); yield* holdFor(() => false, 1e9); });
  const near = [craft([700, 100, 0], false)];
  step(near);
  assert.equal(api.inSight(1, 600), false, 'not spawned yet');
  step(near);
  assert.equal(api.inSight(1, 600), true);
  assert.equal(api.inSight(1, 50), false, 'out of range');
  step([craft([400, 100, 0], false)]);
  assert.equal(api.inSight(1, 600), false, 'the ridge blocks the line');
  step([craft([400, 100, 0], false), craft([900, 100, 0], false)]);
  assert.equal(api.inSight(1, 600), true, 'any aircraft can see it');
  targets[1].health = 0;
  assert.equal(api.inSight(1, 600), false, 'destroyed');
  assert.deepEqual(api.members('hidden'), [1]);
});

test('landedIn with holdFor counts only a continuous landing inside the zone', () => {
  let delivered = -1, tick = 0;
  const { step } = setup(function* (a) {
    yield* holdFor(() => a.landedIn('pad'), 10);
    delivered = tick;
    yield* holdFor(() => false, 1e9);
  });
  const sequence = [
    ...Array(5).fill(craft([205, 5, 200], true)),
    craft([205, 5, 200], false),
    ...Array(4).fill(craft([205, 5, 200], true, 5)),
    ...Array(4).fill(craft([260, 5, 200], true)),
    ...Array(12).fill(craft([205, 5, 200], true)),
  ];
  for (const aircraft of sequence) {
    tick++;
    step([aircraft]);
  }
  assert.equal(delivered, 5 + 1 + 4 + 4 + 10, 'interrupted by lifting off, rolling and leaving the zone');
});
