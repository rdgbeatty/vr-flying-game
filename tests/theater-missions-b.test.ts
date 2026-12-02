import assert from 'node:assert/strict';
import test from 'node:test';
import { StrikeRange } from '../src/server/strike.ts';
import { path } from '../src/server/mission-runtime/behaviors.ts';
import { aircraftDefinitions } from '../src/shared/aircraft.ts';
import { SIM_HZ } from '../src/shared/flight.ts';
import type { Vec3 } from '../src/shared/flight-math.ts';
import { maps } from '../src/shared/maps.ts';
import { mission, missionBlocker } from '../src/shared/missions/catalog.ts';
import { coastAmbushes } from '../src/shared/missions/theater/coast-escort.ts';
import { interceptWaves } from '../src/shared/missions/theater/intercept.ts';
import { deliveryTicks, supplyDeadline, supplyStops } from '../src/shared/missions/theater/supply-run.ts';
import type { StrikeActivity } from '../src/shared/strike.ts';
import { flyingRoom } from './rooms.ts';

function sortie(id: StrikeActivity) {
  const definition = mission(id);
  const rewards: string[] = [];
  const range = new StrikeRange(id, 'standard', 0,
    { kill() {}, objective: objective => rewards.push(objective), complete: () => rewards.push('clear') });
  const targets = range['targets'];
  const snapshot = () => range.snapshot(null);
  const crew = (archetype: 'trainer' | 'helicopter', position: Vec3) => {
    const room = flyingRoom('0123456789', archetype === 'trainer' ? 'separate' : 'rotary');
    const state = room['aircraft'].get('blue')!.state;
    state.position = [...position];
    state.velocity = [0, 0, 0];
    return { spawn: { id: 'blue', archetype, position, heading: 0 }, config: aircraftDefinitions[archetype], state, health: 100 };
  };
  let tick = 0;
  const step = (pilot?: ReturnType<typeof crew>) => range.step(++tick, true, pilot?.state, pilot?.spawn.id, undefined, pilot ? [pilot] : []);
  const until = (condition: () => boolean, seconds = 21 * 60) => {
    const limit = tick + seconds * SIM_HZ;
    while (!condition() && !range['finished'] && tick < limit) step();
    assert.ok(condition(), `${id} stopped at tick ${tick}`);
  };
  const kill = (index: number) => range['damage'](targets[index], targets[index].definition.health, 'blue', tick);
  const asset = () => snapshot().theater!.assets![0];
  return { definition, targets, range, snapshot, rewards, crew, step, until, kill, asset, elapsed: () => tick / SIM_HZ };
}

for (const id of ['coast-escort', 'escort'] as const) {
  test(`${id} lets the crew destroy each ambush on the approach before it can attack`, () => {
    const { definition, targets, range, snapshot, rewards, until, step, kill, asset, elapsed } = sortie(id);
    const data = definition.theater!;
    for (const group of id === 'escort' ? ['scouts'] : coastAmbushes.map(ambush => ambush.id)) {
      const progress = () => snapshot().theater!.groups.includes(group);
      until(progress);
      const indices = targets.flatMap((_, index) => data.units[index].group === group ? [index] : []);
      const spawnDistance = (index: number) => {
        const [, x, y, z] = asset();
        const [a, b, c] = targets[index].position;
        return Math.hypot(x - a, y - b, z - c);
      };
      if (id === 'coast-escort') assert.ok(spawnDistance(indices[0]) >= 2000 && spawnDistance(indices[0]) <= 3000, group);
      const startingPosition = [...targets[indices[0]].position];
      for (let i = 0; i < 15; i++) step();
      assert.notDeepEqual(targets[indices[0]].position, startingPosition);
      for (const index of indices) {
        assert.ok(spawnDistance(index) > data.units[index].attack!.range, targets[index].definition.id);
        kill(index);
      }
      assert.equal(asset()[0], 100);
    }
    until(() => range['finished']);
    assert.equal(snapshot().complete, true);
    assert.equal(asset()[0], 100);
    assert.ok(!snapshot().events.some(event => event.kind === 'asset-fire'));
    assert.deepEqual(rewards, ['rescued', 'clear']);
    if (id === 'coast-escort') assert.ok(elapsed() >= 600 && elapsed() <= 1200);
  });

  test(`${id} fails when unopposed scouts destroy the convoy`, () => {
    const { range, snapshot, until, asset } = sortie(id);
    until(() => range['finished']);
    assert.equal(asset()[0], 0);
    assert.equal(snapshot().complete, false);
    assert.equal(snapshot().theater!.failed, true);
  });
}

test('Hollow Coast escort recovers after the crew misses a group on its approach', () => {
  const { definition, range, targets, snapshot, until, kill, asset } = sortie('coast-escort');
  until(() => asset()[0] < 100);
  assert.ok(snapshot().events.some(event => event.kind === 'asset-fire'));
  for (const { id } of coastAmbushes) {
    until(() => snapshot().theater!.groups.includes(id));
    targets.forEach((_, index) => { if (definition.theater!.units[index].group === id) kill(index); });
  }
  until(() => range['finished']);
  assert.equal(snapshot().complete, true);
  assert.ok(asset()[0] > 0 && asset()[0] < 100);
});

test('interdiction clears for either stopping the lead three or destroying eight vehicles', () => {
  for (const kills of [[0, 1, 2], [3, 4, 5, 6, 7, 8, 9, 10]]) {
    const { step, kill, snapshot, rewards } = sortie('interdiction');
    step();
    for (const index of kills) kill(index);
    step();
    assert.equal(snapshot().complete, true);
    assert.deepEqual(rewards, ['stopped', 'clear']);
  }
});

test('interdiction fails if the column reaches North Field, via the covered bridge and Needles', () => {
  const { definition, range, snapshot, until, elapsed } = sortie('interdiction');
  const terrain = maps['hollow-coast'].terrain;
  const data = definition.theater!;
  const bridge = data.stages.bridge.waypoints[0].position;
  assert.equal(terrain.obstacleAt([bridge[0], bridge[1] + 2.5, bridge[2]]), undefined);
  assert.ok(terrain.segmentBlocked([bridge[0], bridge[1] + 40, bridge[2]], [bridge[0], bridge[1] + 2.5, bridge[2]]));
  const motion = path(data.routes.north, 13, 0, false);
  const probe: Vec3 = [0, 0, 0];
  for (let tick = 0, distance = 0; distance < 1; tick += 3) {
    distance = motion(tick, probe);
    probe[1] = terrain.heightAt(probe[0], probe[2]) + 2.5;
    assert.equal(terrain.obstacleAt(probe), undefined, probe.join(','));
  }
  until(() => range['finished']);
  assert.equal(snapshot().theater!.failed, true);
  assert.ok(elapsed() >= 600 && elapsed() <= 1200);
});

test('intercept clears after four waves and escort drones fire on nearby aircraft', () => {
  const { definition, targets, range, crew, step, until, snapshot, kill, asset, rewards, elapsed } = sortie('intercept');
  for (const wave of interceptWaves) {
    until(() => snapshot().theater!.groups.includes(wave));
    const bomberIndices = definition.theater!.units.flatMap((unit, index) => unit.group.startsWith(wave) && unit.model === 'bomber' ? [index] : []);
    if (wave === interceptWaves[0]) {
      const drone = targets.find(target => target.definition.id === wave + '-drone-1')!;
      const [x, y, z] = drone.position;
      const pilot = crew('trainer', [x, y, z - 145]);
      step(pilot);
      assert.ok(snapshot().events.some(event => event.kind === 'incoming' && event.aircraftId === 'blue'));
      for (let tick = 0; tick < 20; tick++) step(pilot);
      assert.ok(pilot.health < 100);
    }
    for (const index of bomberIndices) kill(index);
    step();
    assert.ok(!snapshot().theater!.groups.includes(wave));
  }
  assert.equal(snapshot().complete, true);
  assert.equal(range.failed, false);
  assert.equal(asset()[0], 100);
  assert.deepEqual(rewards, [...interceptWaves, 'clear']);
  assert.ok(elapsed() >= 600 && elapsed() <= 1200);
});

test('a bomber that reaches Gull Field damages it once and despawns, and further leaks fail intercept', () => {
  const { definition, range, until, asset, snapshot } = sortie('intercept');
  const terrain = maps[definition.map].terrain;
  for (const points of Object.values(definition.theater!.routes)) {
    points.slice(1).forEach((point, index) => assert.equal(terrain.segmentBlocked(points[index], point), false));
  }
  until(() => asset()[0] === 75);
  assert.ok(!snapshot().theater!.groups.includes('wave-1-bomber-1'));
  until(() => asset()[0] === 25);
  until(() => range['finished']);
  assert.equal(asset()[0], 0);
  assert.equal(snapshot().theater!.failed, true);
});

test('supply run stages three helicopter deliveries and requires five continuous seconds on the ground', () => {
  assert.equal(missionBlocker('supply-run', 'trainer'), 'needs a helicopter');
  assert.equal(missionBlocker('supply-run', 'helicopter'), undefined);
  const { crew, step, snapshot, definition, rewards, kill } = sortie('supply-run');
  const data = definition.theater!;
  const pilot = crew('helicopter', [0, 1000, 0]);
  assert.equal(pilot.state.model, 'rotary-wing');
  step(pilot);
  const terrain = maps[definition.map].terrain;
  let previous = data.airfields.padSeven.position;
  for (const [index, stop] of supplyStops.entries()) {
    assert.equal(snapshot().theater!.stage, stop);
    kill(index); // The gunner clears the local battery before landing.
    const [x, y, z] = data.zones[stop].center;
    assert.equal(y, terrain.heightAt(x, z));
    assert.ok(terrain.normalAt(x, z)[1] > Math.cos(Math.PI / 18), stop);
    assert.ok(Math.hypot(x - previous[0], z - previous[2]) < 3500, stop);
    previous = [x, y, z];
    pilot.state.position = [x, y + 1.22, z];
    pilot.state.landed = true;
    for (let i = 0; i < deliveryTicks - 1; i++) step(pilot);
    assert.equal(snapshot().theater!.achieved.length, index);
    pilot.state.landed = false;
    step(pilot);
    pilot.state.landed = true;
    for (let i = 0; i < deliveryTicks - 1; i++) step(pilot);
    assert.equal(snapshot().theater!.achieved.length, index, 'lifting off resets the hold');
    step(pilot);
    assert.equal(snapshot().theater!.achieved.length, index + 1);
  }
  assert.equal(snapshot().complete, true);
  assert.deepEqual(rewards, [...supplyStops, 'clear']);
});

test('supply run fails if cargo is still undelivered at the deadline', () => {
  const { step, snapshot } = sortie('supply-run');
  for (let tick = 0; tick <= supplyDeadline; tick++) step();
  assert.equal(snapshot().complete, false);
  assert.equal(snapshot().theater!.failed, true);
  assert.deepEqual(snapshot().theater!.achieved, []);
});
