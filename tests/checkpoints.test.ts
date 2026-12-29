import assert from 'node:assert/strict';
import test from 'node:test';
import { flightOutcomeText } from '../src/client/flight-outcome-text.ts';
import { missionBrief } from '../src/client/lobby/lobby-text.ts';
import { checkpointSpawn, clearSeconds, type CheckpointPlace } from '../src/server/checkpoint.ts';
import type { ScriptedObjective } from '../src/server/objectives/scripted.ts';
import type { Award } from '../src/server/profiles.ts';
import { StrikeRange } from '../src/server/strike.ts';
import { aircraftDefinitions, type Archetype } from '../src/shared/aircraft.ts';
import { neutralFlight, SIM_HZ, spawnFlight, STEP, stepFlight } from '../src/shared/flight.ts';
import { boundaryClearance, maps } from '../src/shared/maps.ts';
import { mission, missions, spawnPoints, type Activity } from '../src/shared/missions/catalog.ts';
import type { Unit } from '../src/shared/missions/theater/types.ts';
import type { StrikeActivity } from '../src/shared/strike.ts';
import { flyingRoom, type Preset } from './rooms.ts';

// Checkpoints in place of lives (ADR 96).

const map = maps['hollow-coast'];
const withCheckpoints = (Object.keys(missions) as StrikeActivity[]).filter((id) => mission(id).checkpoints);

function sortie(preset: Preset = 'shared', id: Activity = 'theater-strike', award?: (run: number, award: Award) => void) {
  const room = flyingRoom('0123456789', preset, id, award);
  const seats = preset === 'separate' ? ['blue/pilot', 'orange/pilot'] : ['blue/pilot', 'blue/observer'];
  seats.forEach((seat, i) => {
    room.join('player' + i);
    if (award) room.players.get('player' + i)!.profileId = 'pilot' + i;
    room.handle('player' + i, { v: 0, type: 'claim', seat } as never, 0);
  });
  const step = (ticks = 1) => { for (let i = 0; i < ticks; i++) room.step((room.tick + 1) * STEP * 1000); };
  const craft = (id = 'blue') => room['aircraft'].get(id)!;
  const strike = room['strike']!;
  const units = (group: string) => strike['targets'].filter(({ definition }) => (definition as Unit).group === group);
  const destroy = (target: typeof strike['targets'][number]) => strike['damage'](target, 9999, 'blue', room.tick);
  const clear = (group: string) => { for (const target of units(group)) destroy(target); };
  const crash = (id = 'blue') => room['loseAircraft'](craft(id), 'crash');
  /** Keeps the aircraft out of the guns' reach, so nothing but the test decides its fate. */
  const park = (id = 'blue') => { craft(id).state.position = [-4200, 700, 3600]; };
  step();
  return { room, strike, step, craft, units, destroy, clear, crash, park, theater: () => room.snapshot().strike!.theater! };
}
const wait = 5 * SIM_HZ;

test('the strikes and their Veteran versions have checkpoints', () => {
  assert.deepEqual(withCheckpoints, ['theater-strike', 'north-field-raid', 'veteran-theater-strike', 'veteran-north-field-raid']);
});

test('every checkpoint restarts level, clear of the ground, out of the guns\' reach and no nearer the next target', () => {
  let slowest = 0;
  for (const id of withCheckpoints) {
    const definition = mission(id);
    const { sites, objectives } = definition.theater!;
    const primaries = Object.keys(objectives).filter((site) => objectives[site] === 'primary');
    const places: CheckpointPlace[] = [
      ...Object.keys(objectives).map((site) => ({ kind: 'site' as const, site: sites[site] })),
      ...map.servicePoints.filter(({ friendly }) => friendly).map((point) => ({ kind: 'field' as const, point })),
    ];
    // Each set of primaries still standing, with every gun alive, which is the hardest case.
    const guns = new StrikeRange(id);
    guns.step(1, true, undefined, undefined, undefined, []);
    for (const place of places) for (const left of primaries) {
      if (place.kind === 'site' && place.site === sites[left]) continue;
      for (const archetype of ['trainer', 'swift', 'bulwark', 'fortress', 'bomber', 'helicopter'] as Archetype[]) {
        const config = aircraftDefinitions[archetype];
        if (place.kind === 'field' && place.point.kind === 'helipad' && config.model === 'fixed-wing') continue;
        const spawn = { id: 'blue', archetype, position: spawnPoints(id, [archetype])[0], heading: 0 };
        const began = performance.now();
        const restart = checkpointSpawn(spawn, place, [sites[left]], config, map, guns.liveGuns());
        slowest = Math.max(slowest, performance.now() - began);
        const name = `${id} · ${place.kind === 'site' ? place.site.label : place.kind === 'field' ? place.point.label : ''} → ${left} · ${archetype}`;
        assert.notDeepEqual(restart, spawn, `${name} found a place`);
        const [x, y, z] = restart.position;
        assert.ok(boundaryClearance(map.bounds, x, z) > 0 && y < map.bounds.ceiling, `${name} is inside the map`);
        if (place.kind === 'site') {
          const [tx, , tz] = sites[left].position, [sx, , sz] = place.site.position;
          assert.ok(Math.hypot(tx - x, tz - z) >= Math.hypot(tx - sx, tz - sz) - 1, `${name} gains no ground`);
        }
        for (const gun of guns.liveGuns()) {
          const from: [number, number, number] = [gun.position[0], gun.position[1] + 4.4, gun.position[2]];
          assert.ok(Math.hypot(from[0] - x, from[1] - y, from[2] - z) > gun.range || map.terrain.segmentBlocked(from, [x, y, z]),
            `${name} is out of reach`);
        }
        // Hands off the controls.
        const state = spawnFlight(restart, config);
        for (let tick = 0; tick < clearSeconds * SIM_HZ; tick++) {
          assert.equal(stepFlight(state, neutralFlight(state.throttle), config, STEP, undefined, map.terrain), false,
            `${name} is still flying after ${tick / SIM_HZ} s`);
        }
      }
    }
  }
  console.log(`  slowest restart search ${slowest.toFixed(1)} ms`);
});

test('a loss returns the crew to the last objective, with the targets, health and rounds of that moment', () => {
  const { room, strike, step, craft, units, destroy, clear, crash, park, theater } = sortie();
  park();
  const aircraft = craft();
  aircraft.health = 72;
  aircraft.weapons!.bomb = 1;
  aircraft.crew!.ammo.turret = 0;
  clear('depot');
  step(2);
  assert.deepEqual(theater().achieved, ['depot']);
  const score = room.snapshot().strike!.score;

  // Past the checkpoint: another load spent, more damage and two bunkers.
  park();
  aircraft.health = 10;
  aircraft.weapons!.bomb = 0;
  for (const target of units('table').slice(0, 2)) destroy(target);
  assert.ok(room.snapshot().strike!.score > score);
  crash();
  const down = room.snapshot();
  assert.deepEqual(flightOutcomeText(down, down.aircraft[0], false),
    { kind: 'respawn', title: 'You Crashed', detail: 'Back to Gorge depot in 5 s' });
  step(wait);

  const back = room.snapshot();
  assert.equal(back.phase, 'flying');
  assert.equal(back.aircraft[0].checkpoint, undefined);
  assert.deepEqual(theater().achieved, ['depot']);
  assert.equal(theater().stage, 'strike-table');
  assert.equal(back.strike!.score, score);
  assert.ok(units('depot').every(({ health }) => !health), 'the depot stays destroyed');
  assert.ok(units('table').every(({ health, definition }) => health === definition.health), 'the bunkers are back');
  assert.equal(aircraft.health, 72);
  assert.equal(aircraft.weapons!.bomb, 1);
  assert.equal(aircraft.crew!.ammo.turret, 0, 'a checkpoint never refills an empty gun');
  assert.equal(back.strike!.aircraftLosses, 1);
  assert.equal(strike.failed, false);

  // The rest of the mission still completes.
  clear('table');
  step(2);
  assert.equal(room.snapshot().strike!.complete, true);
});

test('an objective finished in a dive never restarts the crew in that dive', () => {
  const { step, craft, clear, crash } = sortie();
  const aircraft = craft();
  const ground = map.terrain.heightAt(390, -1810);
  aircraft.state.position = [390, ground + 14, -1810];
  aircraft.state.velocity = [0, -40, -30];
  clear('depot');
  step(1);
  if (aircraft.respawnAt === undefined) crash();
  step(wait);
  const [x, y, z] = aircraft.state.position;
  assert.ok(y - map.terrain.heightAt(x, z) > 60);
  assert.ok(Math.abs(aircraft.state.velocity[1]) < 1);
});

test('bombs that finish an objective after the crew goes down still count', () => {
  const { step, craft, clear, crash, park, theater } = sortie();
  park();
  craft().health = 60;
  crash();
  clear('depot');
  step(wait);
  assert.deepEqual(theater().achieved, ['depot']);
  assert.equal(craft().health, 120, 'health from the checkpoint before, the start');
});

test('a full rearm is a checkpoint, and the crew leaves the field again with that load', () => {
  const { room, step, craft, units, destroy, crash, park } = sortie();
  park();
  const [first, second] = units('table');
  destroy(first);
  const aircraft = craft();
  aircraft.weapons!.bomb = 0;
  const { runway } = map.servicePoints.find(({ label }) => label === 'Ridge Strip') as { runway: typeof map.runway };
  const { state } = aircraft;
  assert.equal(state.model, 'fixed-wing');
  if (state.model !== 'fixed-wing') return;
  state.position = [runway.x, runway.surface + 1.32, runway.z];
  state.velocity = [0, 0, 0];
  state.orientation = [0, 0, 0, 1];
  state.aero.onRunway = true;
  state.throttle = state.power = 0;
  step(10 * SIM_HZ + 2);
  assert.equal(room.snapshot().aircraft[0].service!.percent, 100);
  assert.equal(aircraft.weapons!.bomb, aircraft.service.pilotCapacity!.bomb);

  destroy(second);
  crash();
  assert.equal(room.snapshot().aircraft[0].checkpoint, 'Ridge Strip');
  step(wait);
  assert.equal(first.health, 0, 'destroyed before the rearm');
  assert.equal(second.health, second.definition.health, 'destroyed since');
  assert.equal(aircraft.weapons!.bomb, aircraft.service.pilotCapacity!.bomb);
  assert.ok(state !== aircraft.state && aircraft.state.position[1] > runway.surface + 50, 'already flying');
});

test('no number of losses ends the mission, and other missions keep three lives', () => {
  const { room, step, crash } = sortie();
  for (let loss = 1; loss <= 6; loss++) {
    crash();
    step(wait);
    assert.equal(room.snapshot().phase, 'flying');
    assert.equal(room.snapshot().strike!.aircraftLosses, loss);
  }
  const other = sortie('shared', 'close-support');
  for (let loss = 1; loss <= 3; loss++) {
    other.crash();
    other.step(wait);
  }
  assert.equal(other.room.snapshot().phase, 'debrief');
});

test('with a wingman flying, only the lost aircraft goes back, with the rounds it had left', () => {
  const { room, step, craft, units, destroy, clear, crash, park } = sortie('separate');
  const lost = craft('blue'), wingman = craft('orange');
  park('blue');
  park('orange');
  clear('depot');
  step(2);
  park('blue');
  park('orange');
  const [first] = units('table');
  destroy(first);
  lost.weapons!.bomb = 0;
  lost.weapons!.gun = 7;
  wingman.weapons!.gun = 11;
  const { generation } = wingman;
  crash('blue');
  step(wait);
  assert.equal(first.health, 0, 'the kill stands');
  assert.equal(lost.weapons!.bomb, 0);
  assert.equal(lost.weapons!.gun, 7);
  assert.equal(lost.health, lost.config.health);
  assert.equal(wingman.generation, generation, 'the wingman flies on');
  assert.equal(wingman.weapons!.gun, 11);
  assert.equal(room.snapshot().strike!.aircraftLosses, 1);

  // Both down at once: each comes back alone.
  crash('blue');
  crash('orange');
  step(wait);
  assert.equal(first.health, 0);
  assert.ok(lost.health && wingman.health);
});

test('kills made twice are counted once, and the clock and the losses keep running', () => {
  const awards: Award[] = [];
  const { room, step, clear, crash, park } = sortie('shared', 'theater-strike', (_run, award) => awards.push(award));
  park();
  clear('depot');
  step(2);
  const kills = room['kills'];
  for (let i = 0; i < 2; i++) {
    clear('table-aa');
    crash();
    step(wait);
    park();
    assert.equal(room['kills'], kills);
  }
  const before = room.tick - room['runStart'];
  assert.ok(before > 2 * wait);
  clear('table');
  step(2);
  assert.equal(room.snapshot().strike!.complete, true);
  const ids = awards.map(({ id }) => id);
  const clearAward = awards.find(({ id }) => id === 'pilot0/theater-strike/clear')!;
  assert.ok(clearAward.cleared!.seconds >= before * STEP, 'the clock never goes back');
  assert.ok(!ids.some((id) => /challenge\/no-(crash|loss)/.test(id)), 'No aircraft lost is out of reach');
});

test('Retry starts over from the beginning', () => {
  const { room, step, craft, clear, crash, park, theater } = sortie();
  park();
  clear('depot');
  step(2);
  room['retry']((room.tick + 1) * STEP * 1000);
  step();
  assert.deepEqual(theater().achieved, []);
  crash();
  assert.equal(room.snapshot().aircraft[0].checkpoint, 'the start');
  step(wait);
  const [x, y, z] = craft().spawn.position;
  const [px, py, pz] = craft().state.position;
  assert.ok(Math.hypot(px - x, py - y, pz - z) < 5);
});

test('the briefing explains the checkpoints a crew has', () => {
  const line = (id: Activity, aircraft: Archetype[]) => missionBrief({ mission: id, aircraft }).find((note) => note.includes('checkpoint'));
  assert.match(line('theater-strike', ['bulwark'])!, /returns you to the last one, with no limit/);
  assert.match(line('theater-strike', ['swift', 'swift'])!, /returns only the pilot who went down/);
  assert.equal(line('close-support', ['bulwark']), undefined);
});

test('after going back, a Veteran mission plays out as it did before, moving and hidden guns included', () => {
  for (const id of withCheckpoints.filter((activity) => mission(activity).veteran)) {
    const range = new StrikeRange(id);
    let tick = 0;
    const play = (ticks: number) => {
      for (let i = 0; i < ticks; i++) range.step(++tick, true, undefined, undefined, undefined, []);
      const { theater } = range.snapshot(null);
      return { stage: theater!.stage, groups: theater!.groups, achieved: theater!.achieved, revealed: theater!.revealed,
        units: range['targets'].map(({ health, position }) => [health, ...position]) };
    };
    const saved = play(40 * SIM_HZ);
    const restore = range.save();
    const before = play(75 * SIM_HZ);
    assert.notDeepEqual(before.units, saved.units, `${id} has guns that move`);
    for (const target of range['targets'].slice(0, 6)) range['damage'](target, 9999, 'blue', tick);
    (range['objective'] as ScriptedObjective).reveal(0);
    play(SIM_HZ);
    restore();
    assert.deepEqual(play(75 * SIM_HZ), before, id);
  }
});
