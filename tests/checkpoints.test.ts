import assert from 'node:assert/strict';
import test from 'node:test';
import { flightOutcomeText } from '../src/client/flight-outcome-text.ts';
import { missionBrief } from '../src/client/lobby/lobby-text.ts';
import { checkpointSpawn, clearSeconds, type CheckpointPlace } from '../src/server/checkpoint.ts';
import type { ScriptedObjective } from '../src/server/objectives/scripted.ts';
import type { Award } from '../src/server/profiles.ts';
import { StrikeRange } from '../src/server/strike.ts';
import type { Vec3 } from '../src/shared/flight-math.ts';
import type { FlightState } from '../src/shared/flight-state.ts';
import { aircraftDefinitions, type Archetype } from '../src/shared/aircraft.ts';
import { neutralFlight, SIM_HZ, spawnFlight, STEP, stepFlight } from '../src/shared/flight.ts';
import { boundaryClearance, maps } from '../src/shared/maps.ts';
import { mission, missions, spawnPoints, type Activity } from '../src/shared/missions/catalog.ts';
import type { Unit, Waypoint } from '../src/shared/missions/theater/types.ts';
import { deliveryTicks } from '../src/shared/missions/theater/supply-run.ts';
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

test('every Hollow Coast mission has checkpoints, and practice keeps three lives', () => {
  const coast = (Object.keys(missions) as Activity[]).filter((id) => mission(id).map === 'hollow-coast' && mission(id).theater);
  assert.equal(coast.length, 18);
  assert.deepEqual(withCheckpoints, coast);
  assert.equal(mission('runtime-practice').checkpoints, undefined);
});

/** What the flak needs to know about an aircraft. */
const stand = { spawn: { id: 'blue', archetype: 'helicopter', position: [0, 0, 0] as Vec3, heading: 0 } as const, config: aircraftDefinitions.helicopter };

/** Ground units that shoot at the crew. The crew below leaves them alone, which makes every restart as hard as it gets. */
const isGun = (unit: Unit) => /(^|-)(aa|guns|pickets)$/.test(unit.group) || unit.behavior.kind === 'aa' || unit.behavior.kind === 'mobile';

/**
 * Plays a whole mission with a crew that is always where the mission sends it, on the ground and stopped, and destroys
 * one target every `pace` seconds. `pilot.wild` destroys everything at once.
 */
function playthrough(id: StrikeActivity, pace = 5) {
  const range = new StrikeRange(id);
  const objective = range['objective'] as ScriptedObjective;
  const pilot = { tick: 0, wild: false };
  const craft = { ...stand, health: 100, state: { model: 'rotary-wing', landed: true, position: [0, 0, 0] as Vec3, velocity: [0, 0, 0] as Vec3,
    orientation: [0, 0, 0, 1], throttle: 0, assist: true } as unknown as FlightState };
  // Two bombers get through, so a checkpoint has to remember them.
  const spared = (unit: Unit) => isGun(unit) || /^wave-[12]-bomber-3$/.test(unit.group);
  const step = () => {
    const live = range['targets'].filter(({ definition, active, health }) => active && health && !spared(definition as Unit));
    // North Field raid ends at its one required site, so the optional one goes first.
    if (id.endsWith('north-field-raid')) live.reverse();
    if (pilot.wild) for (const target of live) range['damage'](target, 9999, 'blue', pilot.tick);
    else if (live.length && objective.tick % (pace * SIM_HZ) === 0) range['damage'](live[0], 9999, 'blue', pilot.tick);
    const [x, y, z] = id.endsWith('search') && live.length ? live[0].position : range.waypoints[0]?.position ?? mission(id).spawn.position;
    craft.state.position = [x, id.endsWith('search') ? y + 150 : y, z];
    craft.health = 100;
    range.step(++pilot.tick, true, craft.state, 'blue', undefined, [craft]);
  };
  const state = () => {
    const { theater, score } = range.snapshot(null);
    const { stage, groups, achieved, revealed, assets, checkpoint } = theater!;
    return { tick: objective.tick, stage, score, groups, achieved, revealed, assets, checkpoint,
      units: range['targets'].map(({ health, active, position }) => active ? [health, ...position] : null) };
  };
  return { range, objective, pilot, step, state };
}

test('every checkpoint restarts level, clear of the ground, out of the guns\' reach and no nearer the next target', (t) => {
  const flown = new Set<string>();
  let restarts = 0, slowest = 0;
  for (const id of withCheckpoints) {
    const definition = mission(id);
    const { range, step } = playthrough(id);
    const places: { place: CheckpointPlace; waypoints: readonly Waypoint[]; guns: ReturnType<StrikeRange['liveGuns']> }[] = [];
    let saves = 0, stage = '';
    for (let tick = 0; tick < 30 * 60 * SIM_HZ && !range.succeeded; tick++) {
      step();
      const now = { waypoints: range.waypoints, guns: range.liveGuns() };
      const reached = range.takeCheckpoint();
      if (reached && !range.succeeded) {
        places.push({ ...now, place: { kind: 'site', site: reached.place, toward: reached.toward } });
        saves++;
      }
      const next = range.snapshot(null).theater!.stage;
      if (next === stage) continue;
      stage = next;
      for (const point of map.servicePoints) if (point.friendly) places.push({ ...now, place: { kind: 'field', point } });
    }
    assert.ok(range.succeeded, `${id} can be completed`);
    assert.ok(saves, `${id} saves a checkpoint along the way`);
    const archetypes: Archetype[] = definition.needs.rotary ? ['helicopter'] :
      ['trainer', 'swift', 'bulwark', 'fortress', 'bomber', 'helicopter'];
    for (const { place, waypoints, guns } of places) for (const archetype of archetypes) {
      if (place.kind === 'start') continue;
      const config = aircraftDefinitions[archetype];
      if (place.kind === 'field' && place.point.kind === 'helipad' && config.model === 'fixed-wing') continue;
      const spawn = { id: 'blue', archetype, position: spawnPoints(id, [archetype])[0], heading: 0 };
      const began = performance.now();
      const restart = checkpointSpawn(spawn, place, waypoints, config, map, guns);
      slowest = Math.max(slowest, performance.now() - began);
      restarts++;
      const name = `${id} · ${place.kind === 'site' ? place.site.label : place.point.label} · ${archetype}`;
      assert.notDeepEqual(restart, spawn, `${name} found a place`);
      const [x, y, z] = restart.position;
      assert.ok(boundaryClearance(map.bounds, x, z) > 0 && y < map.bounds.ceiling, `${name} is inside the map`);
      if (place.kind === 'site') {
        const [sx, , sz] = place.site.position;
        const from = (px: number, pz: number) => Math.min(...(place.toward ? [place.toward] : waypoints)
          .filter(({ position }) => Math.hypot(position[0] - sx, position[2] - sz) >= 100)
          .map(({ position }) => Math.hypot(position[0] - px, position[2] - pz)));
        assert.ok(from(x, z) >= from(sx, sz) - 1 || place.toward === undefined && waypoints.length > 1, `${name} gains no ground`);
      }
      for (const gun of guns) {
        const from: Vec3 = [gun.position[0], gun.position[1] + 4.4, gun.position[2]];
        assert.ok(Math.hypot(from[0] - x, from[1] - y, from[2] - z) > gun.range || map.terrain.segmentBlocked(from, [x, y, z]),
          `${name} is out of reach`);
      }
      // Hands off the controls. Many restarts are the same, so each is flown once.
      const key = JSON.stringify([archetype, restart.position, restart.heading]);
      if (flown.has(key)) continue;
      flown.add(key);
      const state = spawnFlight(restart, config);
      for (let tick = 0; tick < clearSeconds * SIM_HZ; tick++) {
        assert.equal(stepFlight(state, neutralFlight(state.throttle), config, STEP, undefined, map.terrain), false,
          `${name} is still flying after ${tick / SIM_HZ} s`);
      }
    }
  }
  t.diagnostic(`${restarts} restarts, ${flown.size} flown, slowest search ${slowest.toFixed(1)} ms`);
});

test('a mission that goes back again and again plays out exactly as one that never did', () => {
  // Supply run is below: a crew that goes back has to land again, so its five seconds start over.
  for (const id of withCheckpoints.filter((activity) => !activity.endsWith('supply-run'))) {
    const straight = playthrough(id, 14), rewound = playthrough(id, 14);
    const trace = new Map<number, ReturnType<typeof straight.state>>();
    for (let tick = 0; tick < 30 * 60 * SIM_HZ && !straight.range.succeeded; tick++) {
      straight.step();
      if (straight.objective.tick % 97 === 0) trace.set(straight.objective.tick, straight.state());
    }
    assert.ok(straight.range.succeeded, `${id} can be completed`);
    const end = straight.state();
    let rewinds = 0, next = 7 * SIM_HZ;
    while (!rewound.range.succeeded && rewound.objective.tick <= end.tick) {
      rewound.step();
      if (rewound.objective.tick % 97 === 0) assert.deepEqual(rewound.state(), trace.get(rewound.objective.tick), `${id} after ${rewinds} rewinds`);
      if (rewound.objective.tick < next || rewound.range.succeeded) continue;
      // Any moment can be saved, because a rearm can finish at any moment. Then the crew does something else entirely.
      next += 19 * SIM_HZ;
      const restore = rewound.range.save();
      rewound.pilot.wild = rewinds++ % 2 === 0;
      for (let i = 0; i < 12 * SIM_HZ && !rewound.range.succeeded; i++) rewound.step();
      rewound.pilot.wild = false;
      restore();
    }
    assert.ok(rewinds, id);
    assert.deepEqual(rewound.state(), end, id);
  }
});

test('a bomber that got through never flies in twice', () => {
  const range = new StrikeRange('intercept');
  let tick = 0;
  const field = () => range.snapshot(null).theater!.assets![0][0];
  const until = (condition: () => boolean) => {
    for (let i = 0; i < 5 * 60 * SIM_HZ && !condition(); i++) range.step(++tick, true, undefined, undefined, undefined, []);
    assert.ok(condition());
  };
  // The three bombers come about a second apart, and the crew's rearm finishes between the first and the second.
  until(() => field() === 75);
  const restore = range.save();
  until(() => field() === 25);
  restore();
  assert.equal(field(), 75);
  until(() => range.snapshot(null).theater!.stage === 'wave-1-clear');
  assert.equal(field(), 25);
});

test('going back on a Supply run keeps the deliveries made and starts the landing again', () => {
  for (const id of ['supply-run', 'veteran-supply-run'] as const) {
    const { range, objective, step, state } = playthrough(id);
    let restore: (() => void) | undefined;
    while (!range.succeeded) {
      step();
      if (state().achieved.length === 2 && objective.tick % 60 === 0) restore ??= range.save();
    }
    restore!();
    const { stage } = state();
    assert.equal(state().achieved.length, 2, id);
    for (let tick = 0; tick < deliveryTicks - 1; tick++) step();
    assert.equal(state().stage, stage);
    step();
    assert.equal(state().achieved.length, 3);
    while (!range.succeeded) step();
    assert.equal(state().achieved.length, 5);
  }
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

test('no number of losses ends the mission, and practice keeps three lives', () => {
  const { room, step, crash } = sortie();
  for (let loss = 1; loss <= 6; loss++) {
    crash();
    step(wait);
    assert.equal(room.snapshot().phase, 'flying');
    assert.equal(room.snapshot().strike!.aircraftLosses, loss);
  }
  const practice = sortie('shared', 'runtime-practice');
  for (let loss = 1; loss <= 3; loss++) {
    practice.crash();
    practice.step(wait);
  }
  assert.equal(practice.room.snapshot().phase, 'debrief');
});

test('losing the fort sends every aircraft back, without counting a loss', () => {
  for (const preset of ['shared', 'separate'] as const) {
    const { room, strike, step, craft, units, destroy, clear, crash, theater } = sortie(preset, 'close-support');
    const objective = strike['objective'] as ScriptedObjective;
    const crew = [...room['aircraft'].values()];
    const overFort = () => crew.forEach(({ state }, i) => { state.position = [-600 + 60 * i, 600, 2450]; });
    overFort();
    step(2);
    assert.equal(theater().stage, 'wave-1');
    objective.damageAsset('fort', 150);
    clear('w1-valley');
    step(3);
    assert.equal(theater().stage, 'rest-1');
    assert.deepEqual(theater().checkpoint![1], 'Fort Lowen');
    for (let i = 0; i < 20 * SIM_HZ; i++) { overFort(); step(); }
    assert.equal(theater().stage, 'wave-2');
    destroy(units('w2-gully')[0]);
    overFort();
    step(1);
    objective.damageAsset('fort', 200);
    const generations = crew.map(({ generation }) => generation);
    step(2);

    const lost = room.snapshot();
    assert.equal(lost.phase, 'flying');
    assert.equal(lost.strike!.theater!.failed, false, 'the mission is not over');
    for (const flight of lost.aircraft) {
      assert.deepEqual(flightOutcomeText(lost, flight, false),
        { kind: 'respawn', title: 'Fort Lowen Lost', detail: 'Back to Fort Lowen in 5 s' });
    }
    // Nothing happens to anyone while they wait.
    const before = crew.map(({ state }) => [...state.position]);
    step(60);
    assert.deepEqual(crew.map(({ state }) => [...state.position]), before);
    step(wait);

    assert.equal(theater().stage, 'rest-1');
    assert.equal(theater().assets![0][0], 200, 'the fort is whole, as it was after the wave');
    assert.deepEqual(theater().groups, ['w1-valley'], 'the next wave waits again');
    assert.ok(units('w2-gully').every(({ health, definition }) => health === definition.health));
    assert.equal(strike.failed, false);
    crew.forEach(({ generation, health, config }, i) => {
      assert.ok(generation > generations[i]);
      assert.equal(health, config.health);
    });
    assert.equal(room.snapshot().strike!.aircraftLosses, 0);
    // The mission runs on, and an aircraft can still be lost.
    crash();
    step(wait);
    assert.ok(craft().health > 0);
    assert.equal(room.snapshot().strike!.aircraftLosses, 1);
  }
});

test('a rearm finished just before the fort falls is not where the crew goes back to', () => {
  for (const preset of ['shared', 'separate'] as const) {
    const { room, strike, step, craft, clear, crash, theater } = sortie(preset, 'close-support');
    const objective = strike['objective'] as ScriptedObjective;
    const hold = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        for (const { state } of room['aircraft'].values()) state.position = [-600, 600, 2450];
        step();
      }
    };
    hold(2);
    clear('w1-valley');
    hold(21 * SIM_HZ);
    assert.equal(theater().stage, 'wave-2');
    objective.damageAsset('fort', 190);
    const point = map.servicePoints.find(({ label }) => label === 'Ridge Strip')!;
    room['saveCheckpoint']({ kind: 'field', point }, craft());
    // Losing the aircraft goes back to the rearm, with the fort about to fall.
    crash();
    assert.equal(room.snapshot().aircraft[0].checkpoint, 'Ridge Strip');
    step(wait);
    assert.equal(theater().assets![0][0], 10);
    // Losing the fort goes back to the last wave that was beaten, for everyone.
    objective.damageAsset('fort', 10);
    step(2);
    for (const flight of room.snapshot().aircraft) assert.equal(flight.checkpoint, 'Fort Lowen');
    step(wait);
    assert.equal(theater().assets![0][0], 200);
    assert.equal(theater().stage, 'rest-1');
    // And from then on a crash goes there too.
    crash();
    assert.equal(room.snapshot().aircraft[0].checkpoint, 'Fort Lowen');
  }
});

test('a crew shot down as the fort falls goes back once', () => {
  const { room, strike, step, craft, crash, theater } = sortie('shared', 'close-support');
  craft().state.position = [-600, 600, 2450];
  step(2);
  crash();
  step(60);
  (strike['objective'] as ScriptedObjective).damageAsset('fort', 200);
  step(2);
  assert.equal(room.snapshot().aircraft[0].respawnAt, room['rewindAt']);
  step(wait);
  assert.equal(craft().respawnAt, undefined);
  assert.equal(theater().assets![0][0], 200);
  assert.equal(room.snapshot().strike!.aircraftLosses, 1);
});

test('only an aircraft that has been near the Slot can give the crew away', () => {
  const spotted = (x: number, y: number, z: number) => {
    const range = new StrikeRange('valley-run');
    const fly = (position: Vec3) => ({ ...stand, health: 100, state: { model: 'rotary-wing', landed: false, position, velocity: [0, 0, 0] } as unknown as FlightState });
    const runner = fly([3050, 170, 2150]), wingman = fly([x, y, z]);
    for (let tick = 1; tick < 6 * SIM_HZ; tick++) range.step(tick, true, runner.state, 'blue', wingman.state, [runner, wingman]);
    return range.snapshot(null).theater!.stage === 'escape';
  };
  assert.equal(spotted(-4200, 900, 4300), false, 'back at the start, on the way to the Slot');
  assert.equal(spotted(3100, 900, 1200), true, 'high over the canyon');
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
  const line = (id: Activity, aircraft: Archetype[]) => missionBrief({ mission: id, aircraft }).find((note) => note.includes('Checkpoints'));
  assert.match(line('theater-strike', ['bulwark'])!, /returns you to the last one, with no limit/);
  assert.match(line('theater-strike', ['swift', 'swift'])!, /returns only the pilot who went down/);
  for (const id of withCheckpoints) assert.doesNotMatch(line(id, ['bulwark'])!, /undefined/, id);
  assert.equal(line('runtime-practice', ['trainer']), undefined);
});
