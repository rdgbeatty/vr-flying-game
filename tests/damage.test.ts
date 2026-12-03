import assert from 'node:assert/strict';
import test from 'node:test';
import { approachSpawn, updateBoundary, type BoundaryRecovery } from '../src/server/aircraft-recovery.ts';
import { flightOutcomeText } from '../src/client/flight-outcome-text.ts';
import { StrikeRange } from '../src/server/strike.ts';
import { aircraftDefinitions, type Spawn } from '../src/shared/aircraft.ts';
import { neutralFlight, SIM_HZ, spawnFlight, STEP } from '../src/shared/flight.ts';
import { orientationFromEuler } from '../src/shared/flight-math.ts';
import { maps, starterHelipad, type MapDefinition } from '../src/shared/maps.ts';
import { defenseIntensities, type DefenseIntensity } from '../src/shared/missions/defense.ts';
import { aaTuning } from '../src/shared/missions/theater/damage.ts';
import { PROTOCOL_VERSION as v } from '../src/shared/protocol.ts';
import { Terrain } from '../src/shared/terrain/index.ts';
import { hollowCoastArea, hollowCoastGround } from '../src/shared/terrain/hollow-coast.ts';
import { flyingRoom } from './rooms.ts';

const config = aircraftDefinitions.helicopter;
const spawn: Spawn = { id: 'blue', archetype: 'helicopter', position: [-122, 40, 106], heading: 0 };

function practice(intensity: DefenseIntensity = 'standard') {
  const room = flyingRoom('0123456789', 'rotary', 'runtime-practice', intensity);
  room.join('pilot');
  assert.equal(room.handle('pilot', { v, type: 'claim', seat: 'blue/pilot' }, 0), undefined);
  return room;
}

function advanceUntil(room: ReturnType<typeof practice>, condition: () => boolean, ticks: number) {
  for (let i = 0; i < ticks && !condition(); i++) room.step((room.tick + 1) * STEP * 1000);
  assert.ok(condition(), 'condition reached within the allotted ticks');
}

test('AA fires a traveling shell in the open, and a ridge shields the aircraft', () => {
  for (const blocked of [false, true]) {
    const terrain = new Terrain({ extent: 1024, seaLevel: 0,
      elevation: (_x, z) => blocked ? Math.max(0, 70 - Math.abs(z + 16) * 2) : 0 });
    const strike = new StrikeRange('runtime-practice', 'standard', 0, undefined, terrain);
    const state = spawnFlight(spawn, config);
    const craft = { spawn, state, config, health: config.health };
    for (let tick = 1; tick <= 65; tick++) {
      strike.step(tick, true, state, spawn.id, undefined, [craft]);
      const snapshot = strike.snapshot(null);
      if (tick === 2) {
        assert.equal(craft.health, config.health, 'no damage when the gun fires');
        assert.equal(Boolean(snapshot.flak?.length), !blocked);
        assert.equal(snapshot.events.some(event => event.kind === 'aa-fire'), !blocked);
      }
      if (blocked) assert.equal(snapshot.flak, undefined, 'gun never fires through the ridge');
    }
    assert.equal(craft.health, config.health - (blocked ? 0 : aaTuning.standard.damage));
  }
});

test('selects the nearest runway for an airborne approach and the nearest available helipad to hover over', () => {
  const runway = { ...maps.island.runway, x: 420, z: 230 };
  const wreck: Spawn['position'] = [410, 50, 320];
  const map: MapDefinition = { ...maps.island, servicePoints: [
    ...maps.island.servicePoints,
    { kind: 'runway', label: 'Near runway', friendly: true, runway },
    { kind: 'runway', label: 'Enemy runway', friendly: false, runway: { ...runway, x: 410, z: 320 } },
    { kind: 'helipad', label: 'Near pad', friendly: true, x: 400, z: 240, size: 24 },
    { kind: 'helipad', label: 'Enemy pad', friendly: false, x: 410, z: 320, size: 24 },
  ] };
  const trainer = aircraftDefinitions.trainer;
  const approach = approachSpawn({ ...spawn, archetype: 'trainer' }, wreck, trainer, map);
  const aircraft = spawnFlight(approach, trainer);
  assert.equal(aircraft.position[0], runway.x);
  assert.ok(aircraft.position[2] > runway.z + runway.length / 2);
  assert.ok(aircraft.velocity[2] < 0, 'already flying toward the runway');
  assert.deepEqual(spawnFlight(approachSpawn(spawn, wreck, config, map), config).position,
    [400, map.terrain.heightAt(400, 240) + 16, 240]);
});

test('a shootdown respawns both seats over the airfield after five seconds with their starting loadout', () => {
  const room = practice();
  room.join('gunner');
  assert.equal(room.handle('gunner', { v, type: 'claim', seat: 'blue/observer' }, 0), undefined);
  const start = room.snapshot();
  const initial = start.aircraft[0];
  const aim = { yaw: 0, pitch: 0 };
  for (const [seq, fire] of [[1, false], [2, true]] as const) {
    room.handle('gunner', { v, type: 'aim', seq, generation: initial.generation, command: aim, fire }, 0);
  }
  room.step(STEP * 1000);
  assert.ok(room.snapshot().aircraft[0].crew!.ammo.turret < initial.crew!.ammo.turret);
  advanceUntil(room, () => room.snapshot().aircraft[0].health === 0, 450);
  const wreck = room.snapshot();
  assert.equal(wreck.phase, 'flying');
  assert.equal(wreck.strike!.aircraftLosses, 1);
  assert.equal(wreck.aircraft[0].respawnAt, wreck.tick + 5 * SIM_HZ);
  assert.deepEqual(flightOutcomeText(wreck, wreck.aircraft[0], false), {
    kind: 'respawn', title: 'Aircraft Lost', detail: 'Respawning in 5 s',
  });
  room.handle('pilot', { v, type: 'reset' }, room.tick * STEP * 1000);
  assert.equal(room.snapshot().aircraft[0].health, 0);
  advanceUntil(room, () => room.tick === wreck.tick + 5 * SIM_HZ - 1, 5 * SIM_HZ);
  assert.equal(room.snapshot().aircraft[0].health, 0);
  room.step((room.tick + 1) * STEP * 1000);
  const recovered = room.snapshot();
  const aircraft = recovered.aircraft[0];
  assert.equal(recovered.phase, 'flying');
  assert.equal(recovered.strike!.run, wreck.strike!.run);
  assert.equal(recovered.strike!.theater!.stage, wreck.strike!.theater!.stage);
  assert.equal(aircraft.generation, initial.generation + 1);
  assert.equal(aircraft.respawnAt, undefined);
  assert.equal(aircraft.lossCause, undefined);
  assert.equal(aircraft.health, config.health);
  const { x, z } = starterHelipad;
  assert.deepEqual(aircraft.position, [x, maps.island.terrain.heightAt(x, z) + 16, z]);
  assert.deepEqual(aircraft.velocity, [0, 0, 0]);
  assert.deepEqual(aircraft.weapons, initial.weapons);
  assert.deepEqual(aircraft.crew, initial.crew);
  assert.deepEqual(recovered.seats, wreck.seats);
});

test('a theater mission stays complete through a free-flight crash and respawn', () => {
  const room = practice('hard');
  const strike = room['strike']!;
  strike['host'].complete();
  room.step(STEP * 1000);
  const cleared = room.snapshot();
  assert.equal(cleared.phase, 'debrief');
  assert.equal(flightOutcomeText(cleared, cleared.aircraft[0], false)?.kind, 'complete');
  assert.equal(flightOutcomeText(cleared, cleared.aircraft[0], true), undefined);

  const aircraft = room['aircraft'].get('blue')!;
  const { state, generation } = aircraft;
  state.position = [400, 600, 500];
  state.velocity = [0, 0, -25];
  const position = [...state.position];
  room.handle('pilot', { v, type: 'flight', seq: 1, generation, command: neutralFlight(0.75) }, STEP * 1000);
  assert.ok(room['players'].get('pilot')!.flight);
  room.step(2 * STEP * 1000);
  assert.notDeepEqual(state.position, position);

  state.position = [400, 2, 500];
  state.velocity = [0, -45, -25];
  advanceUntil(room, () => aircraft.health === 0, 10);
  const wreck = room.snapshot();
  assert.equal(wreck.phase, 'debrief');
  assert.equal(wreck.strike!.aircraftLosses, 0);
  assert.deepEqual(flightOutcomeText(wreck, wreck.aircraft[0], true), {
    kind: 'respawn', title: 'You Crashed', detail: 'Respawning in 5 s',
  });
  advanceUntil(room, () => room.tick === wreck.aircraft[0].respawnAt! - SIM_HZ, 5 * SIM_HZ);
  const waiting = room.snapshot();
  assert.deepEqual(waiting.aircraft[0].position, wreck.aircraft[0].position);
  assert.equal(flightOutcomeText(waiting, waiting.aircraft[0], true)?.detail, 'Respawning in 1 s');
  advanceUntil(room, () => aircraft.generation !== generation, SIM_HZ);
  const recovered = room.snapshot();
  assert.equal(recovered.strike?.complete, true);
  assert.equal(flightOutcomeText(recovered, recovered.aircraft[0], true), undefined);
});

for (const [intensity, losses] of defenseIntensities.map((id, i) => [id, [4, 3, 2][i]] as const)) {
  test(`${intensity} counts every shootdown and applies its debrief loss limit`, () => {
    const room = practice(intensity);
    let damage: number | undefined;
    for (let loss = 1; loss <= losses; loss++) {
      advanceUntil(room, () => {
        const snapshot = room.snapshot();
        if (damage === undefined && snapshot.aircraft[0].health! < config.health) {
          damage = config.health - snapshot.aircraft[0].health!;
        }
        return snapshot.strike!.aircraftLosses === loss;
      }, 950);
      assert.equal(room.snapshot().phase, loss === losses && intensity !== 'relaxed' ? 'debrief' : 'flying');
    }
    assert.equal(damage, aaTuning[intensity].damage);
    const snapshot = room.snapshot();
    assert.equal(snapshot.strike!.theater!.failed, intensity !== 'relaxed');
    assert.equal(snapshot.aircraft[0].respawnAt !== undefined, intensity === 'relaxed');
    if (intensity !== 'relaxed') assert.deepEqual(flightOutcomeText(snapshot, snapshot.aircraft[0], false), {
      kind: 'failed', title: 'Mission Failed', detail: 'Aircraft Lost',
    });
    assert.equal(room.handle('pilot', { v, type: 'restart', seq: 1, run: snapshot.strike!.run }, room.tick * STEP * 1000), undefined);
    assert.equal(room.snapshot().strike!.aircraftLosses, 0);
    assert.equal(room.snapshot().aircraft[0].health, config.health);
  });
}

for (const edge of ['horizontal edge', 'ceiling', 'Hollow Coast east edge']) {
  test(`the ${edge} warns before Assisted Crew turns the aircraft back without a loss`, () => {
    const ceiling = edge === 'ceiling';
    const room = ceiling ? practice() : flyingRoom('0123456789', 'separate', 'runtime-practice');
    if (!ceiling) {
      room.join('pilot');
      assert.equal(room.handle('pilot', { v, type: 'claim', seat: 'blue/pilot' }, 0), undefined);
    }
    const state = room['aircraft'].get('blue')!.state;
    if (edge === 'Hollow Coast east edge') {
      // Run the real theater room at the coastal boundary, away from the mission's AA.
      room['definition'] = { ...room['definition'], map: 'hollow-coast' };
      state.position = [hollowCoastArea.east, 900, 0];
      state.velocity = [55, 0, 0];
      state.orientation = orientationFromEuler(0, -Math.PI / 2, 0);
    } else {
      const bounds = maps.island.bounds;
      state.position = ceiling ? [0, bounds.ceiling - 70, 400] : [0, 150, 310 - bounds.radius];
    }
    let warningAt = 0, returning = false, restored = false;
    for (let i = 0; i < 2400 && !restored; i++) {
      const command = neutralFlight(ceiling && !returning ? 1 : state.throttle);
      room.handle('pilot', { v, type: 'flight', seq: i + 1, generation: 0, command }, i * STEP * 1000);
      room.step(i * STEP * 1000);
      const next = room.snapshot().aircraft[0];
      if (next.boundary === 'warning') warningAt ||= room.tick;
      if (next.boundary === 'returning') {
        assert.ok(warningAt && room.tick - warningAt >= SIM_HZ);
        if (!returning && edge === 'Hollow Coast east edge') {
          assert.ok(hollowCoastGround(next.position[0], next.position[2]) < 0, 'the turn starts over water');
        }
        returning = true;
      }
      if (returning && !next.boundary) restored = true;
    }
    assert.ok(warningAt && returning && restored);
    assert.equal(room.snapshot().strike!.aircraftLosses, 0);
    assert.equal(room.snapshot().aircraft[0].generation, 0);
    if (edge === 'Hollow Coast east edge') {
      assert.ok(state.position[0] < maps['hollow-coast'].bounds.area.east - 130);
      assert.ok(state.velocity[0] < 0);
    }
  });
}

test('Hollow Coast warns of a fast approach while the pilot still has control over land', () => {
  const { bounds } = maps['hollow-coast'];
  const trainer = aircraftDefinitions.trainer;
  const state = spawnFlight({ ...spawn, archetype: 'trainer', position: [hollowCoastArea.east, 900, 0] }, trainer);
  state.velocity = [150, 0, 0];
  assert.ok(hollowCoastGround(state.position[0], state.position[2]) > 0);
  const craft: BoundaryRecovery = { warningSince: 0 };
  updateBoundary(craft, state, trainer, bounds, SIM_HZ);
  assert.equal(craft.boundary, 'warning');
  state.position[0] = bounds.area.east - 1000;
  updateBoundary(craft, state, trainer, bounds, SIM_HZ + 1);
  assert.equal(craft.boundary, 'returning');
});

test('Hollow Coast free flight detects takeover and reset at the east edge', () => {
  const room = flyingRoom('0123456789', 'shared', 'coast-flight');
  room.join('gunner');
  assert.equal(room.handle('gunner', { v, type: 'claim', seat: 'blue/observer' }, 0), undefined);
  const { east } = maps['hollow-coast'].bounds.area;
  const { state } = room['aircraft'].get('blue')!;
  state.position = [east - 300, 900, 0];
  state.velocity = [55, 0, 0];
  assert.equal(room.snapshot().aircraft[0].autopilot, 'take-controls');
  state.position[0] = east + 15;
  room.step(STEP * 1000);
  assert.equal(room.snapshot().aircraft[0].generation, 1);
});

test('training has no AA or aircraft damage and keeps immediate resets', () => {
  const room = flyingRoom('0123456789', 'rotary', 'range');
  room.join('pilot');
  assert.equal(room.handle('pilot', { v, type: 'claim', seat: 'blue/pilot' }, 0), undefined);
  const initial = room.snapshot().aircraft[0];
  for (let i = 1; i <= 250; i++) room.step(i * STEP * 1000);
  const snapshot = room.snapshot();
  assert.equal(snapshot.aircraft[0].health, undefined);
  assert.equal(snapshot.strike!.flak, undefined);
  assert.equal(snapshot.strike!.aircraftLosses, undefined);
  room.handle('pilot', { v, type: 'reset' }, room.tick * STEP * 1000);
  const reset = room.snapshot().aircraft[0];
  assert.equal(reset.generation, initial.generation + 1);
  assert.deepEqual(reset.position, initial.position);
});
