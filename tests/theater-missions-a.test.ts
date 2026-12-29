import assert from 'node:assert/strict';
import test from 'node:test';
import type { CrewAircraft, ObjectiveHost, Target } from '../src/server/objectives/objective.ts';
import { ScriptedObjective } from '../src/server/objectives/scripted.ts';
import type { MissionScript } from '../src/server/mission-runtime/script.ts';
import { closeSupportScript, veteranCloseSupportScript } from '../src/server/mission-runtime/scripts/close-support.ts';
import { searchScript } from '../src/server/mission-runtime/scripts/search.ts';
import { northFieldRaidScript, theaterStrikeScript } from '../src/server/mission-runtime/scripts/theater-strike.ts';
import { valleyRunScript } from '../src/server/mission-runtime/scripts/valley-run.ts';
import { SIM_HZ } from '../src/shared/flight.ts';
import type { Vec3 } from '../src/shared/flight-math.ts';
import type { FlightState } from '../src/shared/flight-state.ts';
import { maps } from '../src/shared/maps.ts';
import { mission, type Activity } from '../src/shared/missions/catalog.ts';
import {
  closeSupport, supportWaves, veteranCloseSupport, veteranSupportWaves, waveGroup,
} from '../src/shared/missions/theater/close-support.ts';
import { identifyRange, searchTheater } from '../src/shared/missions/theater/search.ts';
import { northFieldRaid, theaterStrike } from '../src/shared/missions/theater/theater-strike.ts';
import type { TheaterData, UnitKind } from '../src/shared/missions/theater/types.ts';
import { slotRim, valleyRun } from '../src/shared/missions/theater/valley-run.ts';
import { bombRadius } from '../src/shared/weapons.ts';

// Task 9.8: Hollow Coast strike, valley run, close air support and search. A scripted crew completes each mission on the
// real terrain, failure cases fail, and a simulated solo trainer times each run at Standard.

const terrain = maps['hollow-coast'].terrain;
const heightAt = (x: number, z: number) => terrain.heightAt(x, z);

function craft(position: Vec3, landed = false): CrewAircraft {
  return { health: 100, state: { model: 'rotary-wing', landed, position, velocity: [0, 0, 0], orientation: [0, 0, 0, 1],
    throttle: 0, assist: true } as unknown as FlightState };
}

function harness(data: TheaterData, script: MissionScript) {
  const targets: Target[] = data.units.map(definition => ({ definition, health: definition.health,
    position: [...definition.position], renewAt: 0, nextShot: 0 }));
  const result = { complete: false, score: 0, achieved: [] as string[], assetShots: 0 };
  const host: ObjectiveHost = { targets, complete: () => { result.complete = true; }, achieve: id => result.achieved.push(id),
    addScore: points => { result.score += points; }, clearDrops() {}, holdDrops() {}, fireAtLead() {}, fireAA() {},
    assetFire: () => { result.assetShots++; } };
  const objective = new ScriptedObjective(data, script, host, terrain);
  let tick = 0;
  const step = (aircraft: CrewAircraft[] = []) => objective.step(host, { tick: ++tick, aircraft, lead: aircraft[0]?.state,
    wingman: aircraft[1]?.state, pilotPresent: true, finished: result.complete || objective.failed });
  const units = (group: string) => data.units.flatMap((unit, i) => unit.group === group ? [i] : []);
  const kill = (...groups: string[]) => { for (const group of groups) for (const i of units(group)) targets[i].health = 0; };
  const stage = () => objective.snapshot().theater.stage;
  return { objective, targets, result, step, kill, stage, units, get tick() { return tick; } };
}

test('theater strike: the waypoints follow the standing primaries, and destroying them completes the mission', () => {
  const run = harness(theaterStrike, theaterStrikeScript);
  run.step();
  assert.equal(run.stage(), 'strike-depot-table');
  assert.ok(theaterStrike.units.length >= 15 && theaterStrike.units.length <= 30, `${theaterStrike.units.length} targets`);
  assert.equal(run.objective.snapshot().theater.groups.length, Object.keys(theaterStrike.groups).length, 'every site is live');
  run.kill('table');
  run.step();
  assert.equal(run.stage(), 'strike-depot');
  assert.deepEqual(run.result.achieved, ['table']);
  run.kill('yards');
  run.step();
  assert.equal(run.result.complete, false, 'the yards are a bonus');
  run.kill('depot');
  run.step();
  assert.equal(run.result.complete, true);
  assert.deepEqual(run.result.achieved, ['table', 'yards', 'depot']);
  assert.equal(run.result.score, 50 * 2 + 25);
});

test('north field raid: the apron is the one primary, and the Needles battery is a bonus', () => {
  const run = harness(northFieldRaid, northFieldRaidScript);
  run.step();
  assert.equal(run.stage(), 'strike-airfield');
  assert.equal(northFieldRaid.stages['strike-airfield'].text, 'Destroy the aircraft and fuel at North Field');
  run.kill('needles', 'airfield-aa');
  run.step();
  assert.equal(run.result.complete, false);
  run.kill('airfield');
  run.step();
  assert.equal(run.result.complete, true);
  assert.deepEqual(run.result.achieved, ['needles', 'airfield']);
});

test('theater strike: no unit sits inside a building or pillar, and every site is in view from above it', () => {
  for (const data of [theaterStrike, northFieldRaid, closeSupport, searchTheater, valleyRun]) {
    for (const unit of data.units) {
      if (unit.behavior.kind !== 'hold' && unit.behavior.kind !== 'aa') continue;
      const [x, , z] = unit.position;
      const ground = heightAt(x, z);
      assert.ok(!terrain.segmentBlocked([x, ground + 2.5, z], [x, ground + 400, z]), `${unit.id} has open sky above it`);
    }
  }
});

test('valley run: running the Slot below the rim reaches the relay unseen, and landing at Ridge Strip completes it', () => {
  const run = harness(valleyRun, valleyRunScript);
  const zones = valleyRun.zones;
  const at = (zone: string) => [craft([...zones[zone].center] as Vec3)];
  run.step(at('mouth'));
  run.step(at('mouth'));
  assert.equal(run.stage(), 'run-0');
  for (let bend = 0; bend < 6; bend++) {
    const [x, y, z] = zones[`bend-${bend}`].center;
    assert.ok(y < slotRim(x, z), `bend ${bend} lies below the rim`);
    for (let i = 0; i < 3; i++) run.step(at(`bend-${bend}`));
  }
  run.step(at('bowl'));
  run.step(at('bowl'));
  assert.equal(run.stage(), 'strike');
  assert.deepEqual(run.result.achieved, ['unseen']);
  run.kill('relay');
  run.step(at('bowl'));
  run.step(at('bowl'));
  assert.equal(run.stage(), 'exfil');
  run.step(at('home'));
  assert.equal(run.result.complete, false, 'flying over Ridge Strip is not landing');
  run.step([craft([...zones.home.center] as Vec3, true)]);
  run.step([craft([...zones.home.center] as Vec3, true)]);
  assert.equal(run.result.complete, true);
});

test('valley run: three seconds above the rim sends the relay off, and letting it escape fails the mission', () => {
  for (const chase of [false, true]) {
    const run = harness(valleyRun, valleyRunScript);
    const mouth = valleyRun.zones.mouth.center;
    run.step([craft([...mouth] as Vec3)]);
    run.step([craft([...mouth] as Vec3)]);
    const [x, , z] = valleyRun.zones['bend-1'].center;
    const high = [craft([x, slotRim(x, z) + 60, z])];
    for (let i = 0; i < 2 * SIM_HZ; i++) run.step(high);
    run.step([craft([x, slotRim(x, z) - 40, z])]);
    for (let i = 0; i < 2 * SIM_HZ; i++) run.step(high);
    assert.notEqual(run.stage(), 'escape', 'two seconds high, a dip, then two more is not seen');
    for (let i = 0; i < SIM_HZ + 2; i++) run.step(high);
    assert.equal(run.stage(), 'escape');
    if (chase) {
      run.kill('relay-escape');
      run.step(high);
      run.step(high);
      assert.equal(run.stage(), 'exfil');
      assert.ok(!run.result.achieved.includes('unseen'));
      continue;
    }
    for (let i = 0; i < 400 * SIM_HZ && !run.objective.failed; i++) run.step(high);
    assert.equal(run.objective.failed, true, 'the relay got away');
  }
});

const support = [[closeSupport, supportWaves, closeSupportScript], [veteranCloseSupport, veteranSupportWaves, veteranCloseSupportScript]] as const;
const overFort = () => [craft([-600, 300, 2450])], away = () => [craft([1700, 300, 2650])];

test('close air support: a wave left alone needs minutes to reach the fort, and then shoots it down', () => {
  for (const [data, waves, script] of support) {
    waves.forEach((wave, number) => {
      const run = harness(data, script);
      const fort = () => run.objective.snapshot().theater.assets![0][0];
      const until = (condition: () => boolean, limit: number) => {
        const from = run.tick;
        while (!condition()) {
          assert.ok(run.tick - from < limit * SIM_HZ, `wave ${number + 1} in ${limit} s`);
          run.step(overFort());
        }
        return (run.tick - from) / SIM_HZ;
      };
      for (let beaten = 0; beaten < number; beaten++) {
        until(() => run.stage() === `wave-${beaten + 1}`, 30);
        run.kill(...waves[beaten].groups.map(([route]) => waveGroup(beaten, route)));
      }
      until(() => run.stage() === `wave-${number + 1}`, 30);
      const arrives = until(() => fort() < 200, 330);
      assert.ok(arrives > 200, `wave ${number + 1} arrives after ${arrives.toFixed(0)} s, time to meet it on the road`);
      const falls = until(() => run.objective.failed, 120);
      assert.ok(falls > 40, `the fort holds for ${falls.toFixed(0)} s`);
      assert.ok(run.result.assetShots > 0);
    });
  }
});

test('close air support: each wave waits for the crew, and a beaten one repairs the fort', () => {
  for (const [data, waves, script] of support) {
    const run = harness(data, script);
    const seconds = (count: number, crew: () => CrewAircraft[]) => { for (let i = 0; i < count * SIM_HZ; i++) run.step(crew()); };
    const live = () => run.objective.snapshot().theater.groups;
    const beat = (wave: number) => run.kill(...waves[wave].groups.map(([route]) => waveGroup(wave, route)));
    run.step(overFort());
    run.step(overFort());
    assert.equal(run.stage(), 'wave-1');
    assert.deepEqual(live(), [waveGroup(0, waves[0].groups[0][0])], 'no gun is up yet');

    // Over the fort: a moment to read the banner and turn for the runway, then the next wave.
    run.objective.damageAsset('fort', 150);
    beat(0);
    run.step(overFort());
    assert.equal(run.stage(), 'rest-1');
    assert.equal(run.objective.assetHealth('fort'), 200);
    assert.equal(run.objective.protectedShare, 0.25, 'the bonuses remember');
    seconds(19, overFort);
    assert.equal(run.stage(), 'rest-1');
    seconds(2, overFort);
    assert.equal(run.stage(), 'wave-2');
    assert.ok(live().includes(waves[1].gun![0]), 'its gun sets up with it');

    // Landing to rearm: the wave waits on the ground with the crew, and sets out as they take off.
    beat(1);
    seconds(100, away);
    seconds(60, () => [craft([1700, 48, 2650], true)]);
    assert.equal(run.stage(), 'rest-2');
    run.step(away());
    run.step(away());
    assert.equal(run.stage(), 'wave-3');

    // It doesn't wait for ever.
    beat(2);
    seconds(295, away);
    assert.equal(run.stage(), 'rest-3');
    seconds(10, away);
    assert.equal(run.stage(), 'wave-4');
    beat(3);
    run.step(away());
    assert.equal(run.result.complete, true);
    assert.deepEqual(run.result.achieved, ['waves'], 'the fort fell below half, and the guns still stand');
  }
});

test('close air support: one bomb takes most of a tight line, and one truck of a spread one', () => {
  for (const [data, waves] of support) {
    waves.forEach(({ groups, gap = 14 }, wave) => {
      for (const [route] of groups) {
        const offsets = data.units.filter(({ group }) => group === waveGroup(wave, route))
          .map(({ behavior }) => behavior.kind === 'route' ? behavior.offset : NaN);
        offsets.forEach((offset, i) => assert.ok(Math.abs(offset + i * gap) < 1e-9));
        const best = Math.max(...offsets.map((center) => offsets.filter((offset) => Math.abs(offset - center) <= bombRadius).length));
        assert.ok(gap > 2 * bombRadius ? best === 1 : best >= 3, `${route} in wave ${wave + 1}: ${best}`);
      }
    });
    assert.ok(waves.some(({ gap = 0 }) => gap > 2 * bombRadius));
  }
});

test('search: real vehicles are revealed within 600 m in clear view, and only revealed kills score', () => {
  const run = harness(searchTheater, searchScript);
  const town = run.units('town-real'), needles = run.units('needles-real'), runners = run.units('run-real');
  assert.deepEqual([town.length, needles.length, runners.length], [6, 6, 3]);
  assert.ok(run.units('town-decoys').length + run.units('needles-decoys').length >= 24);
  const kills = mission('search').rewards.find(bucket => bucket.kind === 'kills');
  assert.ok(kills && 'perTarget' in kills);
  assert.deepEqual(Object.keys(kills.perTarget).sort(), [...town, ...needles, ...runners].map(i => searchTheater.units[i].id).sort(),
    'only real vehicles pay');
  run.step();
  assert.equal(run.stage(), 'town');
  assert.ok(!run.objective.snapshot().theater.groups.includes('needles-real'), 'the Needles group appears later');
  // Kill one real vehicle unseen: it counts toward the site but scores nothing. Decoys score nothing either.
  run.targets[town[0]].health = 0;
  for (const i of run.units('town-decoys')) run.targets[i].health = 0;
  run.step();
  assert.equal(run.result.score, 0);
  const [x, y, z] = run.targets[town[1]].position;
  for (let k = 0; k < 12; k++) run.step([craft([x + 2000, y + 200, z])]);
  assert.ok(!run.objective.revealed(town[1]), 'too far to identify');
  const sweep = (units: number[]) => {
    for (const i of units) {
      if (!run.objective.unitAlive(i)) continue;
      const [ux, , uz] = run.targets[i].position;
      const above = [craft([ux, heightAt(ux, uz) + 250, uz])];
      for (let k = 0; k < 12; k++) run.step(above);
      assert.ok(run.objective.revealed(i), `${searchTheater.units[i].id} identified from above`);
      run.targets[i].health = 0;
      run.step(above);
      run.step(above);
    }
  };
  sweep(town.slice(1));
  assert.equal(run.stage(), 'needles');
  assert.deepEqual(run.result.achieved, ['town']);
  sweep(needles);
  assert.equal(run.stage(), 'run');
  sweep(runners);
  assert.equal(run.result.complete, true);
  assert.equal(run.result.score, 25 * (town.length + needles.length + runners.length - 1));
});

// --- A simulated solo pilot at Standard, for mission length -------------------------------------------------------------

/** Seconds of firing passes to destroy each kind, the damage one load deals, and the time to land, rearm and lift off. */
const killSeconds: Record<UnitKind, number> = { unarmored: 6, vehicle: 7, armored: 12, bunker: 16, air: 6 };
const loadDamage = 640;
const rearmSeconds = 90;
const services: Vec3[] = maps['hollow-coast'].servicePoints.filter(point => point.friendly)
  .map(point => point.kind === 'runway' ? [point.runway.x, 0, point.runway.z] : [point.x, 0, point.z]);

/**
 * Flies a trainer at 44 m/s in straight lines at 150 m above the ground (below the rim in the Slot), engages the nearest
 * wanted unit within 450 m for its kill time, and lands at the nearest friendly service point when the load is spent.
 */
function timedRun(id: Activity, script: MissionScript, wanted: (run: ReturnType<typeof harness>, i: number) => boolean,
  explore?: (run: ReturnType<typeof harness>, position: Vec3) => Vec3 | undefined) {
  const data = mission(id).theater!;
  const run = harness(data, script);
  const position: Vec3 = [...mission(id).spawn.position];
  let load = loadDamage, dwell = 0, rearming = 0, landed = false;
  const speed = 44 * (1 / SIM_HZ);
  const move = (to: Vec3) => {
    const dx = to[0] - position[0], dz = to[2] - position[2], distance = Math.hypot(dx, dz);
    if (distance > speed) { position[0] += dx / distance * speed; position[2] += dz / distance * speed; }
    const ground = heightAt(position[0], position[2]);
    position[1] = id === 'valley-run' && run.stage().startsWith('run') ? Math.min(ground + 150, slotRim(position[0], position[2]) - 30) :
      Math.max(ground + 150, to[1]);
    return distance;
  };
  for (let tick = 0; tick < 40 * 60 * SIM_HZ && !run.result.complete && !run.objective.failed; tick++) {
    landed = false;
    if (rearming > 0) {
      const service = services.reduce((a, b) => Math.hypot(a[0] - position[0], a[2] - position[2]) <
        Math.hypot(b[0] - position[0], b[2] - position[2]) ? a : b);
      if (move(service) < 50 && --rearming === 0) load = loadDamage;
    } else {
      let target = -1, nearest = Infinity;
      for (let i = 0; i < data.units.length; i++) {
        if (!run.objective.unitAlive(i) || !wanted(run, i)) continue;
        const [x, , z] = run.targets[i].position;
        const distance = Math.hypot(x - position[0], z - position[2]);
        if (distance < nearest) { nearest = distance; target = i; }
      }
      if (target >= 0) {
        if (nearest > 450) move(run.targets[target].position);
        else if ((dwell += 1 / SIM_HZ) >= killSeconds[data.units[target].kind]) {
          dwell = 0;
          load -= data.units[target].health;
          run.targets[target].health = 0;
          if (load <= 0) rearming = rearmSeconds * SIM_HZ;
        }
      } else {
        const point = explore?.(run, position) ?? run.objective.snapshot().theater.waypoints[0]?.position;
        if (point && move(point) < 60 && run.stage() === 'exfil') landed = true;
      }
    }
    const aircraft = craft([...position] as Vec3, landed);
    if (landed) aircraft.state.position[1] = heightAt(position[0], position[2]);
    run.step([aircraft]);
  }
  return { ...run.result, failed: run.objective.failed, minutes: run.tick / SIM_HZ / 60 };
}

/**
 * Searching without knowing where the vehicles are: a widening spiral around the stage's waypoint, from 250 m out to
 * 1,000 m and back, as a crew would sweep the town and the badlands.
 */
function searchSweep() {
  let angle = 0, stage = '';
  return (run: ReturnType<typeof harness>, position: Vec3): Vec3 | undefined => {
    const waypoint = run.objective.snapshot().theater.waypoints[0]?.position;
    if (!waypoint) return undefined;
    if (run.stage() !== stage) { stage = run.stage(); angle = 0; }
    const radius = 250 + 750 * Math.abs(Math.sin(angle / 12));
    const target: Vec3 = [waypoint[0] + Math.cos(angle) * radius, 0, waypoint[2] + Math.sin(angle) * radius];
    if (Math.hypot(target[0] - position[0], target[2] - position[2]) < 120) angle += 0.35;
    return target;
  };
}

// ADR 65 replaced the 10–20 minute target for this crew with 10–15 minutes for a crew like the playtest's
// (`tests/mission-pacing.test.ts`). This efficient crew skips the guns and bonus sites, so it is the lower bound: a skilled
// crew raids North Field in under three minutes. Harder versions for skilled crews are task 10.9's.
test('a simulated efficient solo trainer at Standard finishes each mission in 2 to 15 minutes', () => {
  const primaries = new Set<string>([...theaterStrike.primaries, ...northFieldRaid.primaries]);
  const results = {
    'theater-strike': timedRun('theater-strike', theaterStrikeScript, (_, i) => primaries.has(theaterStrike.units[i].group)),
    'north-field-raid': timedRun('north-field-raid', northFieldRaidScript, (_, i) => primaries.has(northFieldRaid.units[i].group)),
    'valley-run': timedRun('valley-run', valleyRunScript, (run, i) => run.stage().startsWith('run') && valleyRun.units[i].group === 'posts' ||
      run.stage() === 'strike' && valleyRun.units[i].group === 'relay' ||
      run.stage() === 'escape' && valleyRun.units[i].group === 'relay-escape'),
    'close-support': timedRun('close-support', closeSupportScript, (_, i) => !closeSupport.units[i].group.endsWith('-gun')),
    search: timedRun('search', searchScript, (run, i) => run.objective.revealed(i), searchSweep()),
  };
  for (const [id, result] of Object.entries(results)) {
    console.log(`${id}: ${result.minutes.toFixed(1)} min, complete ${result.complete}, failed ${result.failed}`);
  }
  for (const [id, result] of Object.entries(results)) {
    assert.equal(result.complete, true, `${id} completes`);
    assert.ok(result.minutes >= 2 && result.minutes <= 15, `${id} takes ${result.minutes.toFixed(1)} minutes`);
  }
});
